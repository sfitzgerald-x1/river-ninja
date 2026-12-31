import * as T from 'three';
import type { CharacterView } from '../../core/contract';

// Published by Characters after posing. The vectors are borrowed for the current frame only.
interface Socket { time: number; weapon: number; grip: T.Vector3; tip: T.Vector3 }
interface Cut {
  id: number; pos: T.Vector3; normal: T.Vector3; dir: T.Vector3; radius: number; arc: number;
  from: T.Vector3; count: number; age: number; life: number;
}

const samples = 16, arcSamples = 9, history = 0.23;
const maxGap = 0.135; // Includes a 100 ms catch-up frame, plus rounding and a missed pose.
export const enemyCutLife = 0.265;
const ink = new T.Color('#0d0e12'), coldInk = new T.Color('#2b3a50'), frost = new T.Color('#b8e6f2');
const vermilion = new T.Color('#ff5034'), amber = new T.Color('#efa34a'), steel = new T.Color('#89caff');
const violet = new T.Color('#b694ef'), flame = new T.Color('#ff8121');

class Path {
  points = Array.from({ length: samples }, () => new T.Vector3());
  times = new Float64Array(samples);
  grip = new T.Vector3();
  count = 0;
  weapon = 0;

  sample(socket: Socket) {
    const { time, tip, weapon } = socket;
    // The King and Empress alternate hands. The new edge starts its own path, even if
    // the two tips occupy almost the same point. Never sweep between them.
    if (weapon !== this.weapon || socket.grip.distanceToSquared(this.grip) > 4) this.count = 0;
    this.weapon = weapon;
    this.grip.copy(socket.grip);
    // At high refresh rates replace the live endpoint rather than losing the tail.
    const keepHead = this.count < 2 || this.times[0] - this.times[1] >= history / samples;
    if (!this.count || (time > this.times[0] && keepHead)) {
      this.count = Math.min(samples, this.count + 1);
      for (let i = this.count - 1; i > 0; i--) {
        this.points[i].copy(this.points[i - 1]); this.times[i] = this.times[i - 1];
      }
    }
    this.points[0].copy(tip); this.times[0] = time;
    while (this.count > 1 && time - this.times[this.count - 1] > history) this.count--;
  }

  // A fast return to idle (e.g. the heavy landing a killing blow) can snap the tip
  // over two metres in one tick. Keep the real tail but don't paint the snap. A
  // 100 ms catch-up can legitimately cover a much larger part of the same swing.
  linked(i: number) {
    return i >= 0 && i + 1 < this.count && (this.times[i] - this.times[i + 1] >= 0.08 ||
      this.points[i].distanceToSquared(this.points[i + 1]) <= 4);
  }

  /** Hosts without a posed weapon: only the trailing part of the signed damage arc. A bow jab
   * advances along its bearing instead of sweeping sideways. Never forecast a full attack volume. */
  approximate(s: Cut, jab: boolean, time: number) {
    this.count = arcSamples;
    for (let i = 0; i < arcSamples; i++) {
      const u = i / (arcSamples - 1), travel = Math.min(1, s.age / 0.14);
      const p = this.points[i].copy(s.dir);
      if (jab) p.multiplyScalar(s.radius * (1 - 0.5 * u));
      else p.applyAxisAngle(s.normal, s.arc * (0.45 * travel - 0.46 * u)).multiplyScalar(s.radius * 0.98);
      p.add(s.pos); this.times[i] = time - u * history;
    }
  }
}

/** All simultaneous enemy cuts share one draw. Each quad carries its own weapon protection in
 * camera space; the player's screen-space capsule is common to the entire batch. */
export class EnemySwipes {
  private paths = new Map<number, Path>();
  private fallback = new Path();
  // Before the swipe event: the planted wraith's chest and unpadded WISP.charge sector.
  private plant = { pos: new T.Vector3(), dir: new T.Vector3(), radius: 1.5, arc: T.MathUtils.degToRad(40) };
  private sockets?: Map<number, Socket>;
  private grip = new T.Vector3();
  private tip = new T.Vector3();
  private p = new T.Vector3();
  private across = new T.Vector3();
  private eye = new T.Vector3();
  private mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  private cursor = 0;
  private time = 0;
  private data: T.InterleavedBuffer;
  private dirty = { start: 0, count: 0 };

  constructor(private scene: T.Scene, private camera: T.PerspectiveCamera, capacity: number) {
    const geometry = new T.BufferGeometry();
    const quads = capacity * samples; // one spark and up to samples - 1 brush segments per cut
    this.data = new T.InterleavedBuffer(new Float32Array(quads * 4 * 19), 19).setUsage(T.DynamicDrawUsage);
    const attr = (name: string, size: number, offset: number) => geometry.setAttribute(name, new T.InterleavedBufferAttribute(this.data, size, offset));
    attr('position', 3, 0); attr('brush', 3, 3); attr('body', 3, 6); attr('edge', 3, 9);
    attr('grip', 4, 12); attr('tip', 3, 16);
    const indices: number[] = [];
    for (let i = 0; i < quads * 4; i += 4) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    geometry.setIndex(indices);
    const varyings = `varying vec3 eye, paint, wash, rim, point; varying vec4 hand;`;
    const material = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
      uniforms: { feet: { value: new T.Vector3() }, head: { value: new T.Vector3() } },
      vertexShader: `${varyings}
        attribute vec3 brush, body, edge, tip;
        attribute vec4 grip;
        void main() {
          eye = (modelViewMatrix * vec4(position,1.)).xyz;
          paint = brush; wash = body; rim = edge; hand = grip; point = tip;
          gl_Position = projectionMatrix * vec4(eye,1.);
        }`,
      fragmentShader: `${varyings}
        uniform vec3 feet, head;
        // Compare on the near endpoint's depth plane. Even a returning trail in front of
        // the character must leave the weapon and the player unobscured.
        float clearance(vec3 a, vec3 b, float radius, float handle) {
          float z = max(a.z, b.z);
          vec2 p = eye.xy * (z / eye.z) - a.xy * (z / a.z);
          vec2 d = b.xy * (z / b.z) - a.xy * (z / a.z);
          float t = clamp(dot(p,d) / max(.000001, dot(d,d)), -handle, 1.);
          return length(p - t*d) - radius;
        }
        void main() {
          float handle = paint.x < 0. ? .09 : (distance(hand.xyz,point) < .35 ? .20 : .31);
          float gap = hand.w < 0. ? 1. : min(clearance(hand.xyz, point, hand.w, .38), clearance(hand.xyz,hand.xyz,handle,0.));
          if (feet.z < -.1) gap = min(gap, clearance(feet,head,.47,0.));
          if (gap <= 0.) discard;
          float alpha; vec3 color;
          if (paint.x < 0.) {
            // Three separate nibs on the same strip. Stagger their points and leave air between them.
            float u = -paint.x - 1.;
            float y = paint.y * 3.;
            float lane = clamp(floor(y + .5), -1., 1.);
            float d = y - lane;
            float taper = smoothstep(.02, .33, u - .06*lane) * (1.-smoothstep(.68,1.,u - .04*lane));
            float w = (.56 - .12*abs(lane)) * taper;
            alpha = 1.-smoothstep(.55*w,w+.035,abs(d));
            color = mix(wash, rim, 1.-smoothstep(.12,.4,abs(d-.14)));
          } else if (paint.x > 4.5) {
            // A pulled brush: fine split tail, coloured belly, sharp glint at the leading end.
            float u = .5 * (paint.x - 5.);
            float width = min(.05 + .84*u, 4.2*(1.-u));
            float y = (paint.y + 1.32*(u-.5)*(u-.5)) / max(.01,width);
            float split = smoothstep(.04,.15,abs(y+.39)) + smoothstep(.28,.65,u);
            alpha = (1.-smoothstep(.80,1.,abs(y))) * min(1.,split) * smoothstep(0.,.28,u);
            color = mix(wash, rim, 1.-smoothstep(.26,.63,abs(y-.22)));
            color = mix(color, vec3(1.,.99,.92), smoothstep(.08,.80,u)*(1.-smoothstep(.08,.28,abs(y-.24))));
          } else if (paint.x > 1.5) {
            vec2 q = abs(paint.xy - vec2(3.,0.));
            float ray = min(q.x + 5.*q.y, 5.*q.x + q.y);
            alpha = 1. - smoothstep(.15,1.,ray);
            color = mix(rim, vec3(1.,.96,.8), 1.-smoothstep(0.,.36,ray));
          } else {
            float u = paint.x, y = paint.y + .07*sin(19.*u) + .035*sin(49.*u);
            float grain = .93 + .05*sin(36.*y + u*6.) + .02*sin(76.*y);
            alpha = (1.-smoothstep(.53,1.,u)) * grain * (1.-smoothstep(.64,.99,abs(y)));
            color = mix(wash, rim, smoothstep(.10,.34,y));
          }
          gl_FragColor = vec4(color, alpha * paint.z * smoothstep(0.,.08,gap) * smoothstep(.4,1.2,-eye.z));
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new T.Mesh(geometry, material);
    this.mesh.name = 'Enemy tip trails'; this.mesh.renderOrder = 6;
    this.mesh.visible = this.mesh.frustumCulled = false;
  }

  // Briefly hold the last real stroke through a missing socket. Don't project an arc
  // across the screen, or connect stale weapons after holstering / a clock reset.
  private retire = (path: Path, id: number) => {
    const gap = this.time - path.times[0];
    if (gap < 0 || gap > maxGap) this.paths.delete(id);
  };
  private capture = (socket: Socket, id: number) => {
    if (socket.time !== this.time) return;
    let path = this.paths.get(id);
    if (!path) this.paths.set(id, path = new Path());
    path.sample(socket);
  };

  begin(time: number, player?: CharacterView) {
    this.cursor = 0; this.time = time;
    this.sockets = this.scene.userData.weaponTips;
    this.paths.forEach(this.retire);
    this.sockets?.forEach(this.capture);
    const { feet, head } = this.mesh.material.uniforms;
    feet.value.z = 0;
    if (player) {
      feet.value.copy(player.pos); feet.value.y += 0.25;
      head.value.copy(player.pos); head.value.y += player.height - 0.15;
      feet.value.applyMatrix4(this.camera.matrixWorldInverse); head.value.applyMatrix4(this.camera.matrixWorldInverse);
      if (head.value.z >= -0.1) feet.value.z = 0;
    }
  }

  // Tick 4 already has a short piece of real travel (3 → 4). Paint only that,
  // never the wind-up, and give all event-driven cuts first claim on the batch.
  plantRake(actor: CharacterView) {
    const path = this.paths.get(actor.id);
    if (!path || path.times[0] !== this.time || this.cursor + samples * 4 * this.data.stride > this.data.array.length) return;
    const s = this.plant;
    s.pos.copy(actor.pos); s.pos.y += 1.1;
    s.dir.set(Math.sin(actor.yaw), 0, Math.cos(actor.yaw));
    this.rake(s, path, 1);
  }

  private rake(s: Pick<Cut, 'pos' | 'dir' | 'radius' | 'arc'>, path: Path, strength: number) {
    if (path.count < 2 || strength <= 0) return;
    const view = this.camera.matrixWorldInverse;
    this.grip.copy(path.grip).applyMatrix4(view);
    this.tip.copy(path.points[0]).applyMatrix4(view);
    if (this.grip.z >= -.1 || this.tip.z >= -.1) return;
    // The hand withdraws after tick 7. Don't mask a phantom blade across the lingering tips.
    const guard = path.times[0] === this.time ? .025 : -1;
    const slope = Math.tan(Math.abs(s.arc) * .5);
    // At 30 Hz we may see just ticks 4 and 6. Fit both tapered ends to the
    // observed travel instead of extrapolating either end of the sweep.
    const start = path.points[path.count - 1];
    const travel = this.across.subVectors(start, path.points[0]);
    const span = travel.x * s.dir.z - travel.z * s.dir.x;
    if (span < .001) return;
    for (let i = 0; i + 1 < path.count; i++) {
      if (!path.linked(i)) continue;
      for (let j = i; j <= i + 1; j++) {
        const point = path.points[j];
        const x = point.x - s.pos.x, z = point.z - s.pos.z;
        const forward = Math.max(0, x * s.dir.x + z * s.dir.z);
        const limit = forward * slope;
        const side = T.MathUtils.clamp(x * s.dir.z - z * s.dir.x, -limit, limit);
        const u = T.MathUtils.clamp(((start.x - point.x) * s.dir.z - (start.z - point.z) * s.dir.x) / span, 0, 1);
        // Vertical spread keeps every nib on the sampled XZ bearing. The sector
        // is convex: clipping the four corners also bounds the interpolated strip.
        for (let v = -1; v <= 1; v += 2) {
          this.p.set(s.pos.x + forward * s.dir.x + side * s.dir.z, point.y + v * .21, s.pos.z + forward * s.dir.z - side * s.dir.x);
          this.vertex(s, -1 - u, v, strength, coldInk, frost, guard);
        }
      }
    }
  }

  draw(s: Cut, actor: CharacterView, spirit: boolean) {
    const sampled = this.paths.get(s.id);
    // A dropped pose can extend a bound stroke, but it must not bind a fresh
    // event to the previous hand. Use the event bearing until its pose arrives.
    const path = sampled && (sampled.times[0] === this.time || s.count >= 2) ? sampled : this.fallback;
    if (actor.ninjaClass === 'wisp' && actor.maxHp === 3) {
      // No signed-arc fallback: the palm crosses in the opposite direction.
      if (sampled) this.rake(s, sampled, 1 - T.MathUtils.smoothstep(s.age, .065, .17));
      return;
    }
    const jab = actor.ninjaClass === 'archer';
    if (path === this.fallback) {
      if (s.count >= 2) { s.life = 0; return; } // beyond the hold window
      path.approximate(s, jab, this.time);
      this.grip.copy(s.pos); this.tip.copy(path.points[0]);
      // Without a socket the jab has no long blade to mask. Protect the fist at
      // the head of its path, not the entire straight wake back to the chest.
      if (jab) this.grip.copy(this.tip);
    } else {
      // Pooled stroke tag: 0 new, 1 approximate, 2 + weapon once bound to steel.
      if (s.count >= 2 && s.count !== 2 + path.weapon) { s.life = 0; return; }
      this.grip.copy(path.grip); this.tip.copy(path.points[0]);
    }
    const camera = this.camera;
    this.grip.applyMatrix4(camera.matrixWorldInverse); this.tip.applyMatrix4(camera.matrixWorldInverse);
    const first = !s.count || (s.count === 1 && path !== this.fallback);
    s.count = path === this.fallback ? 1 : 2 + path.weapon;
    if (this.grip.z >= -0.1 || this.tip.z >= -0.1) { s.life = 0; return; }
    const cleaver = actor.boss === 'banditKing' || actor.ninjaClass === 'bandit';
    const body = spirit ? coldInk : ink;
    const edge = spirit ? frost : cleaver ? amber : actor.ninjaClass === 'heavy' ? steel :
      actor.boss === 'dragonEmpress' ? flame : actor.ninjaClass === 'phantom' ? violet : vermilion;
    const guard = cleaver ? 0.21 : 0.105;
    const strength = 0.93 * (1 - T.MathUtils.smoothstep(s.age, 0.10, enemyCutLife));
    const claw = actor.boss === 'dragonEmpress';
    const accent = path !== this.fallback && (claw || actor.boss === 'hollowRonin');
    const spark = 1 - (accent ? T.MathUtils.smoothstep(s.age, 0.045, 0.18) : T.MathUtils.smoothstep(s.age, 0, 0.078));
    if (spark && accent) {
      // Reuse the spark quad. Once bound, this stroke never falls back to an event
      // arc again. Freeze its impact frame in the pooled vectors so a camera
      // turn or a returning wrist can't reverse the flash.
      if (first) {
        s.from.copy(path.points[0]);
        let tail = 0;
        while (path.linked(tail)) tail++;
        this.p.subVectors(s.from, path.points[tail]);
        this.eye.subVectors(camera.position, s.from).normalize();
        this.p.projectOnPlane(this.eye);
        // The Empress switches hands at contact. Use the signed cut tangent
        // when there's no visible travel, never the previous hand's tip.
        if (this.p.lengthSq() > 0.04) s.dir.copy(this.p).normalize();
        else s.dir.crossVectors(s.normal, s.dir).multiplyScalar(Math.sign(s.arc)).projectOnPlane(this.eye).normalize();
        s.normal.crossVectors(s.dir, this.eye);
        // Run below the Ronin's blade and above the Empress's knuckles.
        if (claw ? s.normal.y < 0 : s.normal.y > 0) s.normal.negate();
      }
      const head = (claw ? 0.41 : -0.49) + 0.51 * T.MathUtils.smoothstep(s.age, 0, 0.14);
      for (let i = 0; i < 4; i++) {
        const u = i < 2 ? 0 : 1, y = i % 2 ? -1 : 1;
        this.p.copy(s.from).addScaledVector(s.dir, head - (1 - u) * 1.48)
          .addScaledVector(s.normal, (claw ? 0.35 : 0.23) + y * (claw ? 0.36 : 0.28));
        this.vertex(s, 5 + 2 * u, y, spark, body, edge, guard);
      }
    } else if (spark) {
      // Anchor once beside the striking edge, outside the protected steel or knuckles.
      if (first) {
        const dx = this.tip.x - this.grip.x * this.tip.z / this.grip.z;
        const dy = this.tip.y - this.grip.y * this.tip.z / this.grip.z;
        this.across.set(-dy, dx, 0);
        if (this.across.lengthSq() < 1e-5) this.across.set(0, 1, 0);
        if (this.across.y < 0) this.across.negate();
        this.across.setLength(Math.max(0.24, guard + 0.10)).applyQuaternion(camera.quaternion);
        s.from.copy(path.points[0]).add(this.across);
      }
      for (let i = 0; i < 4; i++) {
        const x = i < 2 ? -1 : 1, y = i % 2 ? -1 : 1;
        this.p.set(x * 0.19, y * 0.15, 0);
        this.p.applyQuaternion(camera.quaternion).add(s.from);
        this.vertex(s, 3 + x, y, spark, body, edge, guard);
      }
    }
    const width = jab ? 0.085 : cleaver ? 0.17 : spirit ? 0.225 : 0.145;
    for (let i = 0; i < path.count - 1; i++) {
      if (!path.linked(i)) continue;
      for (let j = i; j <= i + 1; j++) {
        const point = path.points[j], u = (path.times[0] - path.times[j]) / history;
        this.eye.subVectors(camera.position, point);
        const prev = path.linked(j - 1) ? j - 1 : j, next = path.linked(j) ? j + 1 : j;
        const taper = spirit ? 1 - u ** 4 : 1 - u * u;
        this.across.subVectors(path.points[prev], path.points[next]).cross(this.eye).setLength(width * taper);
        this.p.copy(point).sub(this.across); this.vertex(s, u, -1, strength, body, edge, guard);
        this.p.copy(point).add(this.across); this.vertex(s, u, 1, strength, body, edge, guard);
      }
    }
  }

  private vertex(s: Pick<Cut, 'pos' | 'radius'>, u: number, v: number, opacity: number, body: T.Color, edge: T.Color, guard: number) {
    // Clamp all four corners, including the spark, to the emitted reach from the fixed event centre.
    this.p.sub(s.pos).clampLength(0, Math.max(0, s.radius - 0.0001)).add(s.pos);
    const a = this.data.array, i = this.cursor;
    this.p.toArray(a, i); a[i + 3] = u; a[i + 4] = v; a[i + 5] = opacity;
    body.toArray(a, i + 6); edge.toArray(a, i + 9);
    this.grip.toArray(a, i + 12); a[i + 15] = guard; this.tip.toArray(a, i + 16);
    this.cursor += this.data.stride;
  }

  end() {
    this.mesh.visible = this.cursor > 0;
    this.mesh.geometry.setDrawRange(0, this.cursor / this.data.stride / 4 * 6);
    if (this.cursor) {
      // Don't add a batch to scenes that never render a hostile swipe.
      if (!this.mesh.parent) this.scene.add(this.mesh);
      // Three clears updateRanges after upload; reinsert the same record, not a new object.
      this.dirty.count = this.cursor;
      this.data.updateRanges[0] = this.dirty;
      this.data.needsUpdate = true;
    }
  }
  clear() { this.paths.clear(); this.sockets = undefined; this.cursor = 0; this.end(); }
  /** For the load-time GPU warm-up only: put the (hidden, empty) batch in the scene for one warm draw so its program is
   *  built before play; returns the undo. (It otherwise joins the scene on the first hostile cut, and its first draw
   *  compiled mid-fight.) */
  warmIn(): () => void {
    if (this.mesh.parent) return () => undefined;
    this.scene.add(this.mesh);
    return () => this.mesh.removeFromParent();
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
