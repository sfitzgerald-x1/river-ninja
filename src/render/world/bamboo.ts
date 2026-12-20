import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import type { Stem } from './stems';

// Integrate a gently increasing slope, reaching the leader's tangent two
// rings before the first fork. The integral through 8 must stay exactly 1:
// give the shoulders more room without making the tip travel farther.
const joint = 4.1, tip = 8, tangentAt = 3.5, rootSlope = .082;
const leaderSlope = rootSlope + (1 - tip*rootSlope)/(tip - tangentAt/2);
function flexAt(y: number) {
  const u = Math.min(y, tangentAt);
  return rootSlope*u + (leaderSlope-rootSlope)*u*u/(2*tangentAt) + leaderSlope*(y-u);
}
const jointFlex = flexAt(joint);

// On the unwalkable slope, use the same curve and tangent as the live
// spring, but bake the downhill lean once instead of polling actors.
export function leanCane(stem:Stem, crown:T.Matrix4, x:number, z:number) {
  const shaft=stem.transform.elements, m=crown.elements;
  shaft[4]=x; shaft[6]=z;
  m[4]+=x*leaderSlope; m[6]+=z*leaderSlope;
  m[12]+=x*(jointFlex-joint*leaderSlope); m[14]+=z*(jointFlex-joint*leaderSlope);
  stem.bounds.radius+=Math.hypot(x,z);
}

// Bake the profile once into the shared bark and shadow template. Below
// the fork U stores crown-space height, above it the remaining fraction
// of the shaft (whose actual length varies per instance). V is tip weight.
export function caneProfile(geometry: T.BufferGeometry) {
  const p = geometry.attributes.position;
  const uv = new T.BufferAttribute(new Float32Array(p.count*2),2);
  for (let i=0; i<p.count; i++) {
    const ring = Math.round(p.getY(i)*100);
    const y = T.MathUtils.clamp((ring-10)/10,0,joint);
    uv.setXY(i,ring > 51 ? (ring-51)/49 : y, flexAt(y));
  }
  geometry.setAttribute('uv',uv);
}

// Both passes carry the dynamic tip displacement (metres) in the Y column.
export const caneCurve = `
  vec3 caneCurve() {
    // Mirror Grove's crown scaling. Pin the buried ring and soil ring,
    // then distribute the remaining nodes up to the first branch.
    float height = instanceMatrix[1].y;
    float scale = clamp((height-.6)/.85, 6., 12.) / 8.;
    // The minimum crown scale puts its first joint 3.075 m above soil.
    // Young shafts can be shorter: run to the joint and overlap the leader
    // by at least 5 cm, even under spring deflection. Keep the original
    // height for the instance transform (and its inverse below).
    float y = position.y < .05 ? 0. : .6+uv.x*scale;
    float flex = uv.y;
    if (position.y > .515) {
      float fork = .6+${joint}*scale;
      y = mix(fork,max(height,fork+.05),uv.x);
      flex += (y-fork)/scale * ${leaderSlope};
    }
    float localY = y / height;
    vec2 diameter = vec2(instanceMatrix[0].x, instanceMatrix[2].z);
    vec2 offset = instanceMatrix[1].xz * (flex - localY) / diameter;
    return vec3(position.x + offset.x, localY, position.z + offset.y);
  }`;

export function caneDepth() {
  const depth = new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking});
  depth.onBeforeCompile = shader => {
    // project_vertex applies the instance transform just as in the wash pass.
    shader.vertexShader = caneCurve + '\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      transformed = caneCurve();
    `);
  };
  return depth;
}

type Body = Pick<CharacterView, 'id' | 'pos' | 'vel' | 'height' | 'hp' | 'presence'>;
const reach = 1.48, takeoverMargin = .1, sideDeadband = .1;

/** One spring per stalk, not per actor. A moving body parts canes to either
 * side of its line of travel instead of flipping them through itself as it
 * crosses the root. A resting body holds them radially away. */
export class CaneSpring {
  private readonly rest: T.Matrix4 | undefined;
  private readonly x: number;
  private readonly z: number;
  private vx = 0;
  private vz = 0;
  private phase = 0;
  private driverId?: number;
  private side = 0;
  private readonly shake = {age:0, duration:0, force:0, angle:0, x:0, z:0};

  constructor(private readonly stem: Stem, private readonly crown?: T.Matrix4) {
    this.rest = crown?.clone();
    this.x = stem.transform.elements[12];
    this.z = stem.transform.elements[14];
    // Include displacement and flutter at frustum and shadow edges.
    this.shake.angle=this.x*7.8+this.z*4.5;
    stem.bounds.radius += 1.55; // Combined reach of pressure and an ambush pulse.
  }

  // Keep the short ambush signal separate from body pressure. The next
  // spring step must never inherit the signal's position or velocity.
  rustle(pos: {x:number;y:number;z:number}, duration:number) {
    const dist=Math.hypot(this.x-pos.x,this.z-pos.z);
    if(dist>=4.5 || Math.abs(this.stem.box.min.y+.6-pos.y)>3 || !(duration>0)) return;
    const s=this.shake;
    if(!s.duration) {
      const shaft=this.stem.transform.elements;
      s.x=shaft[4]; s.z=shaft[6];
    }
    s.age=0; s.duration=duration;
    s.force=1.04*(1-T.MathUtils.smoothstep(dist,1.65,4.5));
  }

  update(actors: readonly Body[], dt: number, simDt=dt) {
    // Views may be rebuilt or reordered. Track only the id across frames;
    // the incumbent must still pass every live/range check this frame.
    let current: Body | undefined, currentD2 = Infinity;
    let driver: Body | undefined, best = reach ** 2;
    for (let i=0; i<actors.length; i++) {
      const a = actors[i];
      const d2 = (this.x-a.pos.x)**2 + (this.z-a.pos.z)**2;
      if (d2 >= reach ** 2 || a.hp <= 0 || a.presence === 0 || a.pos.y > this.stem.box.max.y ||
        a.pos.y + a.height < this.stem.box.min.y + .6) continue;
      if (a.id === this.driverId) { current = a; currentD2 = d2; }
      if (d2 < best) { driver = a; best = d2; }
    }
    if (current && current !== driver && Math.sqrt(best) + takeoverMargin > Math.sqrt(currentD2) + 1e-9) {
      driver = current; best = currentD2;
    }
    if (driver?.id !== this.driverId) {
      this.driverId = driver?.id;
      this.side = 0;
    }
    const shaft = this.stem.transform.elements;
    const shake=this.shake.duration ? this.shake : undefined;
    let x = shake?.x??shaft[4], z = shake?.z??shaft[6], tx = 0, tz = 0;
    if (!shake && !driver && !x && !z && !this.vx && !this.vz) return false;
    if (driver) {
      const {pos,vel} = driver;
      const speed = Math.sqrt(vel.x*vel.x + vel.z*vel.z);
      const distance = Math.sqrt(best);
      // Keep the driver's full hysteresis range, but don't visibly load
      // the shaft until the body is nearer. Sprint adds a little pressure.
      const push = (.19 + .23*Math.min(1,speed/7)) * (1-T.MathUtils.smoothstep(distance,.19,1.24));
      const dx = this.x-pos.x, dz = this.z-pos.z;
      if (speed > .25) {
        const crossTrack = (dx*vel.z - dz*vel.x) / speed;
        if (!this.side || Math.abs(crossTrack) > sideDeadband) this.side = crossTrack < 0 ? -1 : 1;
        // A little radial pressure ahead of and behind the shoulders.
        tx = this.side*vel.z/speed + .38*dx;
        tz = -this.side*vel.x/speed + .38*dz;
      } else if (distance > .001) {
        tx = dx; tz = dz;
      } else {
        tx = x || z ? x : 1; tz = z;
      }
      const force = push / Math.sqrt(tx*tx + tz*tz);
      tx *= force; tz *= force;
    }
    if (!shake && x===tx && z===tz && !this.vx && !this.vz) return false;
    // Exact critically damped response to this frame's load. A ~100 ms
    // lag under a moving hand, with no separate spring kick on release.
    const elapsed = Math.min(dt,.1);
    if (!(elapsed>0)) return false;
    const omega = 20, decay = Math.exp(-omega*elapsed);
    // Critical damping alone cannot stop a handoff's residual velocity
    // crossing rest. On unload each axis follows (x + (v + ωx)t)e^-ωt;
    // constrain v between zero and -ωx for a monotone, same-side return.
    const unloaded = !tx && !tz;
    if (unloaded) {
      this.vx = T.MathUtils.clamp(this.vx,Math.min(0,-omega*x),Math.max(0,-omega*x));
      this.vz = T.MathUtils.clamp(this.vz,Math.min(0,-omega*z),Math.max(0,-omega*z));
    }
    const ax = (this.vx + omega*(x-tx))*elapsed;
    const az = (this.vz + omega*(z-tz))*elapsed;
    x = tx + (x-tx+ax)*decay;
    z = tz + (z-tz+az)*decay;
    this.vx = (this.vx-omega*ax)*decay;
    this.vz = (this.vz-omega*az)*decay;
    if ((x-tx)**2+(z-tz)**2 < 1e-6 && this.vx**2+this.vz**2 < .0002) {
      x = tx; z = tz; this.vx = this.vz = 0;
    }
    if(shake) {
      shake.x=x; shake.z=z;
      const u=(shake.age+=simDt)/shake.duration;
      if(u>=1-1e-8) shake.duration=0;
      else {
        const phase=shake.age*33+shake.angle;
        const pulse=shake.force*T.MathUtils.smoothstep(u,0,.095)*(1-T.MathUtils.smoothstep(u,.67,1));
        x+=pulse*Math.sin(phase); z+=pulse*.72*Math.cos(phase);
      }
    }
    shaft[4] = x; shaft[6] = z;
    if (this.crown && this.rest) {
      // Flutter the leader about its first node; keep that node joined to
      // the displaced shaft. Never compound rotations or alter the rest pose.
      const m = this.crown.copy(this.rest).elements;
      this.phase += elapsed*38;
      // A brief leaf tremor only at speed, under 8 mm at the tip.
      const ripple = unloaded ? 0 : Math.min(.002, Math.max(0, this.vx**2+this.vz**2-.36)*.0004);
      const rx = x*leaderSlope + Math.sin(this.phase)*ripple;
      const rz = z*leaderSlope + Math.cos(this.phase)*ripple;
      m[4] += rx; m[6] += rz;
      m[12] += x*jointFlex - joint*rx; m[14] += z*jointFlex - joint*rz;
    }
    return true;
  }
}
