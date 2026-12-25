import * as T from 'three';
import { BODY_SIZE, type CharacterView } from '../../core/contract';
import { angleDiff, clamp, damp, smoothstep } from '../../core/math';
import { windAt } from '../vfx/wind';
import { common, peel, type Washes } from './paint';
import { bodyRadius, masterScale } from './dimensions';

// Shared scratch only: sampling at time zero on each new spawn would
// rewind VFX's bounded wind history during a long run.
const airSample = { x: 0, z: 0, speed: 0, gust: 0, driftX: 0, driftZ: 0 };
const count = 27;
const ribbonCount = 2 * count - 1;
const nodes = () => Array.from({ length: count }, () => new T.Vector3());

/** World-space Verlet chain. Drag toward a travelling gust keeps a readable S
 * curve even when the camera looks down the length of the sprinting scarf. */
export class Scarf {
  // Offset apparent wind for a turn without rotating the actor root.
  turnLag = 0;
  still = false;
  private quietTime = 0;
  private lastYaw = 0;
  private drift = new T.Vector3();
  private parkedDrift = new T.Vector3();
  readonly points = nodes();
  private old = nodes();
  private delta = new T.Vector3();
  private goal = new T.Vector3();
  private start = new T.Vector3();
  private facing = new T.Quaternion();
  private fw = new T.Vector3();
  private right = new T.Vector3();
  private capeFront = new T.Vector3();
  private capeBack: number | undefined;
  private slipstream = 0;
  private fresh = true;
  private spacing = 0;
  private wallPlane = 0;
  private wall = new T.Vector3();
  private wallHold = 0;
  private wallY = 0;
  private wallAlong = 0;
  private wallExtent = 0;
  private sweep = 1;
  private windYaw = 0;
  private gustPhase = 0;
  private rage = 0;
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  constructor(
    u: Washes,
    red: boolean,
    boss: boolean,
    private cape = false,
  ) {
    const g = new T.BufferGeometry();
    const indices: number[] = [],
      uv: number[] = [];
    // Extra weft samples on the broad mantle keep UVs continuous through
    // the flare. A single diagonal across the whole width kinks the stripe.
    const columns = cape ? 7 : 2;
    for (let i = 0; i < ribbonCount; i++) {
      for (let c = 0; c < columns; c++) {
        const j = i * columns + c;
        uv.push(i / (ribbonCount - 1), (2 * c) / (columns - 1) - 1);
        if (i && c) indices.push(j - columns - 1, j - columns, j - 1, j - 1, j - columns, j);
      }
    }
    g.setIndex(indices);
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    for (const k of ['position', 'along'])
      g.setAttribute(
        k,
        new T.BufferAttribute(new Float32Array(ribbonCount * columns * 3), 3).setUsage(T.DynamicDrawUsage),
      );
    g.boundingSphere = new T.Sphere(new T.Vector3(), 5);
    const mat = new T.ShaderMaterial({
      uniforms: { ...u, unfurl: { value: 1 }, width: { value: boss ? 0.148 : 0.106 }, red: { value: red ? 1 : 0 } },
      fog: true,
      side: T.DoubleSide,
      forceSinglePass: true,
      defines: cape ? { SILK: 1, MANTLE: 1 } : { SILK: 1 },
      vertexShader: `
        #include <fog_pars_vertex>
        varying vec2 st;
        attribute vec3 along;
        uniform float width;
        ${peel}
        void main(){
          vec4 mvPosition=dissolve(modelViewMatrix*vec4(position,1.));
          vec3 tangent=mat3(modelViewMatrix)*along;
          vec3 normal=normalize(cross(tangent,mvPosition.xyz)+vec3(.00001,0.,0.));
          float taper=(.76+.21*sin(uv.x*10.))*(1.-.73*smoothstep(.56,1.,uv.x));
          #ifdef MANTLE
            float spread=smoothstep(0.,.24,uv.x)*(1.-.78*smoothstep(.58,1.,uv.x));
            // Vertical sections keep the two hems ordered even in tight
            // bends; a rotating ribbon normal folds the gold seam over itself.
            #ifdef TEMPLE
              mvPosition.xyz+=viewMatrix[1].xyz*(uv.y*(.15+.23*spread)-.079)*presence*(width/.148);
            #else
              mvPosition.xyz+=viewMatrix[1].xyz*(uv.y*(.22+.345*spread)-.207-.16*spread)*presence*(width/.148);
            #endif
          #else
            // A fold coming straight at the lens turns edge-on over the
            // wearer's silhouette. Measure across the ray to the knot, not
            // the screen centre (enemy warnings are rarely centred).
            vec3 knot=modelViewMatrix[3].xyz;
            float across=abs(mvPosition.x-knot.x*mvPosition.z/min(-.01,knot.z));
            float nearFold=smoothstep(.06,.36,mvPosition.z-knot.z);
            taper*=mix(1.,smoothstep(.08,.38,across),nearFold);
            mvPosition.xyz+=normal*uv.y*width*taper;
          #endif
          gl_Position=projectionMatrix*mvPosition;
          st=uv;
          #include <fog_vertex>
        }`,
      fragmentShader:
        common +
        `
        uniform float red,unfurl;
        #ifdef TEMPLE
          uniform vec3 omen;
        #endif
        void main(){
          if(unfurl<1.){
            float bristles=texture2D(brush,vec2(st.x*.5,st.y*.4)).a;
            if(st.x>unfurl-min(.13,1.-unfurl)*(.6*abs(st.y)+.4*bristles)) discard;
          }
          float v=st.y+.124*sin(st.x*13.+st.y*2.);
          float grain=texture2D(brush,vec2(.41*v,st.x*2.4)).r + .23*texture2D(brush,vec2(st.x*4.,v)).r;
          float wet=texture2D(brush,vec2(.11*v+.055*sin(st.x*10.),st.x*.67)).b;
          #ifdef MANTLE
            // A broad gilt stripe passes through the folds; split dry tips
            // at different lengths, peeling back toward the clasp on blink.
            float w=st.y+.12*sin(st.x*9.+st.y*2.);
            float trim=abs(w+.284)+.015*(grain-.37);
            float aa=max(.003,.74*fwidth(trim));
            float end=.834+.095*sin(w*8.)+.096*sin(w*15.)+.041*sin(w*40.)+.14*(wet-.47);
            if(st.x>.62 && grain+.36*wet+.56*st.x>1.16) discard;
            if(st.x>end*presence+.05*(.5-grain)||abs(w)+grain*.12>1.02) discard;
            float shade=.51+.41*sin(9.*w+3.*st.x)+.79*(wet-.61)+.74*(grain-.4);
            vec3 silk=vec3(.029,.019,.026)+vec3(.126,.123,.135)*shade;
            vec3 gilt=mix(vec3(.81,.447,.07),vec3(1.,.828,.269),shade+.15)+charge*vec3(.24,.21,.25);
            #ifdef TEMPLE
              // One simulated spine, two torn streamers. Keep a black edge
              // around the scraped leaf, even during the ember cast.
              float split=abs(w+.42+.14*sin(8.*st.x)+.028*(grain-.5));
              if(split<.14*smoothstep(.28,.75,st.x)) discard;
              float dye=abs(w-.43)+.06*(grain-.37);
              silk=mix(silk,gilt,(1.-smoothstep(.035,.064+aa,dye))*smoothstep(.30,.65,wet));
              silk+=vec3(.78,.026,.008)*omen.z*smoothstep(.14,.58,st.x)*smoothstep(.18,.53,grain);
            #else
              silk=mix(gilt,silk,smoothstep(.145-aa,.145+aa,trim));
            #endif
            finishInk(silk);
          #else
          float edge=abs(st.y)+.31*grain+.123*sin(15.*st.x+3.*v)-.06+.22*st.x*wet;
          float torn=smoothstep(.65,1.,st.x);
          if(edge>1.02 || (torn>.03 && grain+torn*.78+.26*edge>1.135)) discard;
          if(st.x>.94 && grain>.32 && abs(st.y+.4)>.087) discard;
          float fold=.23+.43*wet+.22*sin(st.x*17.+v*3.);
          vec3 ink=vec3(.024,.017,.024)+vec3(.32,.311,.321)*(fold+.58*(grain-.36));
          vec3 vermilion=vec3(.59,.018,.014)+vec3(.65,.133,.085)*(fold+.86*(grain-.31));
          float tooth=texture2D(brush,vec2(v*.17,st.x*.79),-1.).a;
          float pool=smoothstep(.29,.78,1.-wet+.22*v+.11*sin(st.x*21.));
          vermilion=mix(vermilion,vec3(.238,.012,.026),pool*.82);
          vec3 silk=mix(ink,vermilion,red);
          if(snowAssassin>0.) {
            // The same two-sided ribbon carries both the pale fold and
            // the dry ink border that separates it from snow on the road.
            vec3 frost=mix(vec3(.49,.60,.69),vec3(.99,.985,.95),clamp(fold+.24*grain,0.,1.));
            silk=mix(frost,ink,smoothstep(.53,.75,edge));
          }
          if(echo>0.) {
            // A broken line of old gold feathers out along a black trail.
            float drift=smoothstep(.18,.95,st.x);
            if(grain+.58*wet<drift*(.39+.26*abs(st.y))) discard;
            silk+=vec3(.64,.53,.31)*smoothstep(.39,.81,edge)*smoothstep(.13,.49,wet);
          }
          silk=mix(silk,vec3(.17,.36,.51)+vec3(.54,.71,.82)*fold,spectral);
          finishInk(silk+.082*step(.87,st.y)+.088*(tooth-.5));
          #endif
        }`,
    });
    this.mesh = new T.Mesh(g, mat);
  }
  // A different wearer, not a blink. Seed BOTH Verlet samples from the
  // new collar on first display, even for dt=0 or two spawns centimetres apart.
  reset() {
    this.fresh = true;
    this.still = false;
    this.turnLag = this.quietTime = this.wallHold = this.slipstream = this.gustPhase = this.rage = 0;
    this.mesh.position.setScalar(0);
    for (const p of this.points) p.setScalar(0);
    for (const p of this.old) p.setScalar(0);
  }
  // Even a shortened blink is a cut, never a tug on the departing tail.
  detach() {
    this.fresh = true;
  }
  // The boss can bow below head height on impact. Ramp the cloth up from
  // the collar, leaving room for the camera-facing strip before body contact.
  private liftTail(p: T.Vector3, v: CharacterView, halfWidth: number, reach: number) {
    const dx = p.x - v.pos.x,
      dz = p.z - v.pos.z;
    const radius = Math.sqrt(dx * dx + dz * dz);
    const head = v.pos.y + BODY_SIZE.player.height + halfWidth;
    const collar = Math.min(head - 0.12, this.points[0].y);
    const rise = smoothstep(0, reach, radius);
    return Math.max(0, collar + (head + 0.04 - collar) * rise - p.y);
  }
  // The view gives us a normal but no solid bounds. Keep only the last
  // observed contact patch, expanded by one ribbon reach in the face plane.
  private onPatch(p: T.Vector3) {
    return (
      Math.abs(p.y - this.wallY) <= this.wallExtent &&
      Math.abs(p.z * this.wall.x - p.x * this.wall.z - this.wallAlong) <= this.wallExtent
    );
  }
  update(
    v: CharacterView,
    neck: T.Vector3,
    yaw: number,
    dt: number,
    time: number,
    floor?: T.Plane,
    roarAge = Infinity,
  ) {
    // Cloth lags turns, but the back of the armour follows the actor.
    this.capeBack = undefined;
    const size = masterScale(v);
    if (this.cape && v.boss === 'shogun') {
      this.mesh.material.uniforms.width.value = 0.148 * size;
      this.capeFront.set(Math.sin(yaw), 0, Math.cos(yaw));
      // The airborne wrist trails the shoulder before the spawn salute.
      this.capeBack =
        this.delta.subVectors(v.pos, neck).dot(this.capeFront) - (v.anim === 'fall' ? 0.35 : 0.204) * size;
      this.slipstream = damp(this.slipstream, v.anim === 'rush' ? 1 : 0, v.anim === 'rush' ? 28 : 6, dt);
    }
    yaw += this.turnLag;
    const pts = this.points,
      prev = this.old;
    const len =
      v.boss === 'dragonEmpress'
        ? 3.34
        : v.boss
          ? 2.53 * size
          : v.kind === 'shogun'
            ? 2.96
            : v.kind === 'player'
              ? 3.04
              : v.ninjaClass === 'phantom'
                ? 3.37
                : 2.53;
    this.spacing = len / (count - 1);
    const speed = Math.sqrt(v.vel.x * v.vel.x + v.vel.z * v.vel.z);
    const settle = floor
      ? smoothstep(0.44, 1.52, v.animTime)
      : v.anim === 'chargeWindup'
        ? smoothstep(0.15, 0.93, v.charge)
        : 0;
    const wind = clamp(speed / 8, 0, 1) * (1 - 0.74 * settle);
    const surface = v.anim === 'swim' ? v.pos.y + 0.45 : null;
    const stream = v.kind !== 'shogun' && surface === null ? smoothstep(4, v.kind === 'player' ? 11 : 7.5, speed) : 0;
    // Preserve the chase-camera fold in motion. At rest use world air
    // instead, except during authored attacks, on the floor or in water.
    const resting = v.anim === 'idle' || v.anim === 'walk' || v.anim === 'sneak' || v.anim === 'crouch' || v.anim === 'sit';
    const follow = resting && !this.cape && v.grounded && !floor && !v.wallNormal && !v.telegraph && !v.berserk
      ? 1 - smoothstep(0, 4.5, speed)
      : 0;
    const drift = this.drift.set(0, 0, 0);
    if (follow) {
      const air = windAt(time, airSample);
      // Resolve the air against the wearer's back. Wind from behind
      // slides off the shoulder, never through the face or drawing arm.
      // Directly behind, let it drape instead of snapping between sides.
      const x = Math.sin(yaw), z = Math.cos(yaw);
      const forward = (air.x * x + air.z * z) / air.speed;
      const spill = Math.max(0, forward + 0.2);
      const reach = len * (0.76 + 0.18 * air.speed);
      drift.set((air.x / air.speed - x * spill) * reach, 0, (air.z / air.speed - z * spill) * reach);
      drift.y = 0.43 * air.gust - 0.64 * smoothstep(0.25, 1, forward);
    }
    const breeze = v.kind === 'player' && v.grounded && surface === null ? (1 - wind) * (1 - 0.58 * settle) : 0;
    // Keep the whole camera-facing strip, not just its centreline, on the
    // playable side of the contact plane. The spline uses convex weights.
    const clearPlayer = v.kind === 'shogun' && v.grounded && !this.cape;
    const halfWidth = this.mesh.material.uniforms.width.value;
    const tailReach = clearPlayer ? bodyRadius(v) - halfWidth : 0;
    const reset = this.fresh || pts[0].distanceToSquared(neck) > 3.24;
    const step = clamp(dt, 0, 0.067);
    // Park the actual settled ribbon, not a canned pose. Keep its local
    // vertices on the GPU; move the knot and history together so walking
    // and waking never yank the tail back to an old world position.
    // Even a distant idle needs a new pose when the wind has moved its
    // target by a visible amount. Keep the usual walk and yaw budget.
    if (
      !this.still || reset || Math.abs(angleDiff(yaw, this.lastYaw)) > 0.04 ||
      this.parkedDrift.distanceToSquared(drift) > 0.1
    ) this.quietTime = 0;
    if (this.quietTime >= 0.32) return this.park(neck);
    this.parkedDrift.copy(drift);
    this.lastYaw = yaw;
    if (this.still) this.quietTime += step;
    const player = v.kind === 'player';
    const n = v.wallNormal;
    // The feet leave first. Keep the last wall fixed in world space while
    // the trailing cloth clears it; never drag the plane along with the jump.
    if (n) {
      this.wall.copy(n);
      this.wallPlane = n.x * v.pos.x + n.z * v.pos.z - bodyRadius(v) + halfWidth;
      this.wallHold = player ? 1 : 0;
      this.wallY = neck.y;
      this.wallAlong = neck.z * n.x - neck.x * n.z;
      this.wallExtent = len + halfWidth;
    } else if (this.wallHold > 0) {
      // Even a fully extended ribbon must clear the plane before release:
      // a kick-turn can swing the tip back after a momentary gap. The plane
      // already includes half-width. One second caps stale contact at corners.
      const gap = neck.dot(this.wall) - this.wallPlane;
      // If the knot crosses behind the contact plane the player has passed
      // an edge. Pulling the first link back to the face would stretch it.
      const detached = reset || v.grounded || v.anim === 'mantle' || surface !== null;
      let overlap = this.onPatch(neck);
      for (let i = 1; !overlap && i < count; i++) overlap = this.onPatch(pts[i]);
      this.wallHold = detached || gap < 0 || gap > len + 0.05 || !overlap ? 0 : Math.max(0, this.wallHold - step);
    }
    this.facing.setFromAxisAngle(T.Object3D.DEFAULT_UP, yaw);
    const fw = this.fw.set(0, 0, 1).applyQuaternion(this.facing),
      right = this.right.set(-1, 0, 0).applyQuaternion(this.facing);
    // In the chase view straight slipstream points into the lens. Carry the
    // player's crosswind through the stride, away from the contact wall.
    let dx = -(fw.x * 0.65 + v.vel.x * 0.083),
      dz = -(fw.z * 0.65 + v.vel.z * 0.083);
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    if (player) {
      const side = this.wallHold > 0 && right.dot(this.wall) < -0.5 ? -1 : 1;
      // Cross to the other shoulder in ~0.22 s without switching sides in one tick.
      this.sweep = reset ? side : this.sweep + clamp(side - this.sweep, -9 * step, 9 * step);
      // A reversal should swing the wind around the neck rather than pull
      // the entire ribbon through it. Ordinary steering tracks exactly.
      const heading = Math.atan2(dx, dz);
      const delta = reset ? 0 : angleDiff(this.windYaw, heading);
      const lag = clamp(delta, -9 * step, 9 * step) - delta;
      this.windYaw = heading + lag;
      if (lag) {
        dx = Math.sin(this.windYaw) * d;
        dz = Math.cos(this.windYaw) * d;
        right.set(-Math.cos(yaw + lag), 0, Math.sin(yaw + lag));
      }
    }
    // A sudden turn to shoot can leave the old downwind side in front
    // of the new attack. Clip both Verlet samples to the back of the knot.
    if (v.telegraph && !this.cape && !reset && step > 0) {
      const back = neck.dot(fw);
      for (let i = 1; i < count; i++) {
        pts[i].addScaledVector(fw, Math.min(0, back - pts[i].dot(fw)));
        prev[i].addScaledVector(fw, Math.min(0, back - prev[i].dot(fw)));
      }
    }
    if (reset) {
      for (let i = 0; i < count; i++) {
        const f = i / (count - 1);
        const side = this.cape ? -1.83 * f : breeze * f * (1.72 + 0.23 * Math.sin(f * 7));
        const trail = len * f * (this.cape ? 0.54 : 1 - 0.34 * breeze);
        pts[i].set(
          neck.x - fw.x * trail + right.x * side,
          surface !== null
            ? neck.y + (surface + 0.095 - neck.y) * f
            : neck.y - 0.31 * f + breeze * 0.14 * Math.sin(f * 8),
          neck.z - fw.z * trail + right.z * side,
        );
        if (follow) pts[i].lerp(this.goal.copy(neck).addScaledVector(drift, f), follow);
        if (clearPlayer && i > 0) pts[i].y += this.liftTail(pts[i], v, halfWidth, tailReach);
        prev[i].copy(pts[i]);
      }
      this.fresh = false;
    }
    if (floor && reset) {
      pts[0].copy(neck);
      for (let i = 1; i < count; i++) {
        pts[i].addScaledVector(floor.normal, Math.max(0, halfWidth - floor.distanceToPoint(pts[i])));
        prev[i].addScaledVector(floor.normal, Math.max(0, halfWidth - floor.distanceToPoint(prev[i])));
      }
    }
    this.start.copy(pts[0]);
    const iterations = Math.max(1, Math.ceil(step * 90));
    const h = step / iterations;
    const berserk = v.kind === 'player' && v.berserk;
    // Stop forcing the cloth immediately, retaining its simulated momentum.
    if (!berserk) this.rage = 0;
    for (let j = 1; j <= iterations && step > 0; j++) {
      pts[0].lerpVectors(this.start, neck, j / iterations);
      const drag = Math.exp(-h * 14);
      const age = roarAge - (iterations - j) * h;
      const whip = berserk && age >= 0 && age < 0.3;
      // Integrate rather than multiplying global time by a changing speed.
      if (berserk) this.rage = damp(this.rage, 1, 15, h);
      this.gustPhase += (wind * 4.8 + this.rage * 14) * h;
      for (let i = 1; i < count; i++) {
        const p = pts[i],
          f = i / (count - 1);
        const wave = time * 3.25 + this.gustPhase - f * 8.7 + v.id;
        const lateral =
          this.rage * 0.89 * f * Math.cos(wave) +
          (0.136 + 0.33 * wind) * (1 - 0.68 * settle) * Math.sin(wave * 0.71) * f +
          (v.kind === 'shogun' ? -0.84 : 0.42 + 1.22 * wind) * f +
          breeze * (1.42 * f + 0.12 * Math.sin(wave + 1.2) * Math.min(1, 2 * f));
        const trail = len * f * (0.943 + 0.012 * wind - 0.32 * breeze);
        this.goal.set(
          pts[0].x + (dx / d) * trail + right.x * lateral,
          pts[0].y +
            ((0.142 + 0.119 * wind + 0.11 * breeze) * (1 - 0.77 * settle) + 0.74 * this.rage) *
              Math.sin(wave) *
              Math.min(f * 3, 1) +
            f *
              ((v.anim === 'levitate' || v.anim === 'cast'
                ? -0.35
                : v.kind === 'shogun'
                  ? v.boss
                    ? 0.98
                    : 1.14
                  : 0.38) +
                wind * 0.21 +
                0.4 * breeze -
                0.81 * settle -
                v.vel.y * 0.105),
          pts[0].z + (dz / d) * trail + right.z * lateral,
        );
        if (follow) {
          // Keep the travelling vertical fold. Only the breeze and the
          // cloth's inertia steer it laterally, not a periodic side force.
          this.goal.x += follow * (pts[0].x + drift.x * f - this.goal.x);
          this.goal.z += follow * (pts[0].z + drift.z * f - this.goal.z);
          this.goal.y += follow * drift.y * f;
        }
        if (this.cape) {
          const snap = v.anim === 'rush' ? 1 : wind * 0.67;
          const side = size * f * (-2.11 + snap * 1.55 + 0.09 * Math.sin(wave));
          const length = len * f * (0.58 + snap * 0.41);
          this.goal.set(
            pts[0].x + (dx * length) / d + right.x * side,
            pts[0].y + (0.13 + f * 0.13) * Math.sin(wave) * Math.min(1, f * 4) + f * (0.24 + 0.23 * snap),
            pts[0].z + (dz * length) / d + right.z * side,
          );
        }
        if (stream) {
          // Tie the fast ribbon to the apparent wind instead of dragging its
          // idle folds forward. A short wave travels outwards from the knot.
          const flap = Math.sin(time * 23 - f * 13 + v.id) * (1 + 2.2 * this.rage);
          const trailing = len * f * (player ? 0.91 : 0.972);
          const side = f * (player ? this.sweep * (1.19 + 0.35 * this.rage + 0.14 * flap) : 0.24 + 0.14 * flap);
          this.goal.x += stream * (pts[0].x + (dx / d) * trailing + right.x * side - this.goal.x);
          this.goal.z += stream * (pts[0].z + (dz / d) * trailing + right.z * side - this.goal.z);
          this.goal.y += stream * (pts[0].y + f * (0.12 - 0.056 * v.vel.y) + (0.05 + 0.077 * f) * flap - this.goal.y);
        }
        // A single travelling gust: throw the knot out ahead of the
        // +150 ms hit and let the loose end crack back under inertia.
        if (whip) {
          const t = age - (0.02 + 0.044 * wind) * f;
          const pulse = smoothstep(0, 0.045, t) * (1 - smoothstep(0.072, 0.158, t));
          const kick = pulse * f * (1.18 + 4.6 * (1 - wind));
          this.goal.addScaledVector(right, this.sweep * kick);
          this.goal.y += kick * (1.24 - 0.9 * f);
        }
        if (surface !== null) this.goal.y = surface + 0.095 + 0.052 * Math.sin(wave);
        this.delta.subVectors(p, prev[i]).multiplyScalar(drag);
        prev[i].copy(p);
        p.add(this.delta).lerp(this.goal, (56 + 92 * wind + 380 * stream) * h * h);
        if (surface === null) p.y -= h * h * (8 + f * 30 * (1 - wind));
      }
      this.relax(v, surface, floor, tailReach);
    }
    this.mesh.position.copy(neck);
    this.writeSpline(size !== 1);
  }
  private park(neck: T.Vector3) {
    this.delta.subVectors(neck, this.points[0]);
    for (let i = 0; i < count; i++) this.old[i].copy(this.points[i].add(this.delta));
    this.mesh.position.copy(neck);
  }
  // Keep the hot constraint loop separate from wind and spline work so V8
  // can inline the vector operations without boxing their numeric results.
  private relax(v: CharacterView, surface: number | null, floor: T.Plane | undefined, tailReach: number) {
    const pts = this.points,
      prev = this.old,
      n = this.wallHold > 0 ? this.wall : v.wallNormal;
    const rest = this.spacing,
      plane = this.wallPlane,
      halfWidth = this.mesh.material.uniforms.width.value;
    for (let pass = 0; pass < 5; pass++)
      for (let i = 1; i < count; i++) {
        const a = pts[i - 1],
          b = pts[i];
        this.delta.subVectors(b, a);
        // Cloth goes slack rather than buckling into a sawtooth when compressed.
        const strain = Math.max(0, 1 - rest / Math.max(0.00001, this.delta.length()));
        if (i > 1 && pass < 4) a.addScaledVector(this.delta, strain * 0.5);
        b.addScaledVector(this.delta, -strain * (i === 1 || pass === 4 ? 1 : 0.5));
        // Project history too: a contact correction is not a launch impulse.
        if (surface !== null) {
          b.y = Math.max(b.y, surface + 0.04);
          if (pass === 4) prev[i].y = Math.max(prev[i].y, surface + 0.04);
        } else if (floor) {
          // Match the strip's taper so its narrow end can lie on the dirt.
          const edge = halfWidth * (1 - 0.73 * smoothstep(0.6, 1, i / (count - 1)));
          b.addScaledVector(floor.normal, Math.max(0, edge - floor.distanceToPoint(b)));
          if (pass === 4) prev[i].addScaledVector(floor.normal, Math.max(0, edge - floor.distanceToPoint(prev[i])));
        } else if (v.grounded) b.y = Math.max(b.y, v.pos.y + 0.105);
        if (n && (v.wallNormal || this.onPatch(b))) {
          // At a patch edge the preceding link can be behind the wall. On
          // the final forward pass never stretch it to enforce a stale face.
          const limit = !v.wallNormal && pass === 4 ? Math.min(plane, a.dot(n)) : plane;
          b.addScaledVector(n, Math.max(0, limit - b.dot(n)));
          if (pass === 4 && (v.wallNormal || this.onPatch(prev[i]))) {
            prev[i].addScaledVector(n, Math.max(0, limit - prev[i].dot(n)));
          }
        }
        if (tailReach > 0) {
          b.y += this.liftTail(b, v, halfWidth, tailReach);
          if (pass === 4) prev[i].y += this.liftTail(prev[i], v, halfWidth, tailReach);
        }
      }
  }
  private writeSpline(scaledMaster: boolean) {
    const pts = this.points;
    const { position, along } = this.mesh.geometry.attributes;
    const columns = position.count / ribbonCount;
    // Quadratic spline through the simulated chain; preserve both endpoints.
    for (let i = 0; i < ribbonCount; i++) {
      const k = i >> 1;
      const a = pts[Math.max(0, k - 1)],
        b = pts[k],
        c = pts[Math.min(k + 1, count - 1)];
      const p = this.goal.copy(b),
        t = this.delta;
      if (i % 2) {
        p.lerp(c, 0.5);
        t.subVectors(c, b);
      } else {
        if (k > 0 && k < count - 1) p.multiplyScalar(0.75).addScaledVector(a, 0.125).addScaledVector(c, 0.125);
        t.subVectors(c, a);
      }
      p.sub(pts[0]);
      if (this.cape) {
        // Span the back of both shoulders before joining the wind chain.
        const u = i / (ribbonCount - 1);
        const pinned = 1 - smoothstep(0, 0.34, u);
        // Let the wind turn the free end, not the clasp. A hard bank can
        // otherwise open a paper gap between the mantle and shoulder.
        const span = scaledMaster ? 0.247 : 0.392;
        p.addScaledVector(this.right, pinned * (span - 0.96 * u)).addScaledVector(this.fw, -0.108 * pinned);
        p.y -= 0.037 * pinned;
        // Braking a rush can send the free end past the hilt. Keep each
        // vertical section behind the cuirass, with room for the folds to
        // trail instead of piling every section onto the same plane.
        if (this.capeBack !== undefined) {
          const clearance = this.capeBack - u * (1.24 + 1.02 * this.slipstream);
          p.addScaledVector(this.capeFront, Math.min(0, clearance - p.dot(this.capeFront)));
          p.y = clamp(p.y, -0.14 - u * 0.52, 0.14 + u * 0.47);
        }
      }
      for (let j = columns * i; j < columns * (i + 1); j++) {
        position.setXYZ(j, p.x, p.y, p.z);
        along.setXYZ(j, t.x, t.y, t.z);
      }
    }
    position.needsUpdate = along.needsUpdate = true;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.material.dispose();
    this.mesh.geometry.dispose();
  }
}
