import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import type { Stem } from './stems';

// In the cane batches the two shear components of the Y column carry a
// displacement in metres. Cancel the linear shear, replacing it with a
// flexible lower section and a translated leader. The same curve is used in
// the light pass. World sinks trunk bases 60 cm under the soil.
export const caneCurve = `
  vec3 caneCurve() {
    // The first ring above the base always lies at the soil, regardless
    // of scale. Centre the other rings on the section which actually arcs.
    float height = instanceMatrix[1].y;
    float y = min(height, position.y * 6.);
    if (position.y > .99) y = height;
    float t = clamp((y - .6) / 2.45, 0., 1.);
    float localY = y / height;
    vec2 diameter = vec2(instanceMatrix[0].x, instanceMatrix[2].z);
    vec2 offset = instanceMatrix[1].xz * (t * (2. - t) - localY) / diameter;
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

  constructor(private readonly stem: Stem, private readonly crown?: T.Matrix4) {
    this.rest = crown?.clone();
    this.x = stem.transform.elements[12];
    this.z = stem.transform.elements[14];
    // Include displacement and flutter at frustum and shadow edges.
    stem.bounds.radius += 1.45;
  }

  update(actors: readonly Body[], dt: number) {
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
    let x = shaft[4], z = shaft[6], tx = 0, tz = 0;
    if (!driver && !x && !z && !this.vx && !this.vz) return false;
    if (driver) {
      const {pos,vel} = driver;
      const speed = Math.sqrt(vel.x*vel.x + vel.z*vel.z);
      const distance = Math.sqrt(best);
      const push = (.62 + .52*Math.min(1,speed/7)) * (1-T.MathUtils.smoothstep(distance,.21,reach));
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
    if (x===tx && z===tz && !this.vx && !this.vz) return false;
    // Quick sustained contact; a softer underdamped release. Substeps keep
    // the same response at 30/60/120 Hz and bound work after a paused tab.
    const loaded = !!driver && best < 1.1 ** 2;
    const k = loaded ? 1600 : 185, damping = loaded ? 57 : 11;
    const elapsed = Math.min(dt,.1), steps = Math.ceil(elapsed*120);
    if (!steps) return false;
    const h = elapsed/steps;
    for (let j=0; j<steps; j++) {
      this.vx += ((tx-x)*k - damping*this.vx)*h;
      this.vz += ((tz-z)*k - damping*this.vz)*h;
      x += this.vx*h; z += this.vz*h;
    }
    if ((x-tx)**2+(z-tz)**2 < 1e-6 && this.vx**2+this.vz**2 < .0002) {
      x = tx; z = tz; this.vx = this.vz = 0;
    }
    shaft[4] = x; shaft[6] = z;
    if (this.crown && this.rest) {
      // Flutter the leader about its first node; keep that node joined to
      // the displaced shaft. Never compound rotations or alter the rest pose.
      const m = this.crown.copy(this.rest).elements;
      this.phase += elapsed*31;
      const ripple = Math.min(.046, (Math.abs(this.vx)+Math.abs(this.vz))*.005);
      const rx = Math.sin(this.phase)*ripple, rz = Math.cos(this.phase)*ripple;
      m[4] += rx; m[6] += rz;
      m[12] += x - 4.1*rx; m[14] += z - 4.1*rz;
    }
    return true;
  }
}
