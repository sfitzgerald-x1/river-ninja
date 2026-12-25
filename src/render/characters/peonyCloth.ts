import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp } from '../../core/math';
import type { Joint } from './model';

// Everything loose on the Peony Fan: eight seams of the coat, two split tails,
// the plume, its ribbon, the trailing sleeve and the tassel under the fan.
// Four links each. The rest shape is modelled in the socket; only the
// difference is streamed, so a still figure costs a uniform upload of zeros.
const links = 4,
  rows = links + 1,
  seams = 8;
const tau = 2 * Math.PI;
type Point = readonly [number, number, number];
export type Socket = Extract<Joint, 'topString' | 'hood' | 'bottomString' | 'arrow'>;

const belt = 0.06;
const across = (t: number) => 0.132 + 0.315 * t;
const through = (t: number) => 0.106 + 0.205 * t;
const drop = (a: number) => 0.29 + 0.10 * Math.cos(a) ** 2;
/** The flared coat about the hips: `a` turns from the front toward her left, `t` runs from sash to hem. */
export function coat(a: number, t: number, out = 0): [number, number, number] {
  return [(across(t) + out) * Math.sin(a), belt - drop(a) * t, (through(t) + out) * Math.cos(a)];
}

interface Cut {
  socket: Socket;
  nodes: Point[];
  /** How far it answers the wind, its spring and its damping. */
  loft: number;
  spring: number;
  drag: number;
  /** The way it may always swing, and how far it may swing against it: away from legs, face and ribs. */
  open: Point;
  give: number;
}
const cuts: Cut[] = Array.from({ length: seams }, (_, i): Cut => {
  const a = (i * tau) / seams;
  return {
    socket: 'topString',
    nodes: Array.from({ length: rows }, (__, j) => coat(a, j / links)),
    loft: 0.52,
    spring: 300,
    drag: 20,
    open: [Math.sin(a), 0, Math.cos(a)],
    give: 0.09,
  };
});
export const tails = [seams, seams + 1] as const,
  plume = seams + 2,
  ribbon = seams + 3,
  sleeve = seams + 4,
  tassel = seams + 5;
for (const s of [-1, 1])
  cuts.push({
    socket: 'topString',
    nodes: [
      [s * 0.07, 0.04, -0.118],
      [s * 0.115 - 0.02, -0.19, -0.245],
      [s * 0.225 - 0.09, -0.42, -0.355],
      [s * 0.335 - 0.17, -0.64, -0.47],
      [s * 0.465 - 0.29, -0.78, -0.63],
    ],
    loft: 0.95,
    spring: 170,
    drag: 13,
    open: [0, 0, -1],
    give: 0.1,
  });
cuts.push(
  {
    // Up over the crown, down behind the free shoulder and out at the tips.
    socket: 'hood',
    nodes: [
      [-0.105, 0.14, -0.055],
      [-0.31, 0.335, -0.11],
      [-0.54, 0.27, -0.18],
      [-0.72, 0.075, -0.24],
      [-0.94, 0.075, -0.3],
    ],
    loft: 0.72,
    spring: 150,
    drag: 13,
    open: [-1, 0, 0],
    give: 0.4,
  },
  {
    socket: 'hood',
    nodes: [
      [-0.115, 0.115, -0.06],
      [-0.28, 0.085, -0.1],
      [-0.46, 0.0, -0.16],
      [-0.62, -0.075, -0.22],
      [-0.8, -0.06, -0.3],
    ],
    loft: 1,
    spring: 130,
    drag: 10,
    open: [-1, 0, 0],
    give: 0.35,
  },
  {
    // +Z runs out along the forearm, +X is the front of the sleeve.
    socket: 'bottomString',
    nodes: [
      [0, -0.02, 0.07],
      [-0.02, -0.17, 0.09],
      [-0.06, -0.32, 0.12],
      [-0.11, -0.47, 0.16],
      [-0.18, -0.62, 0.22],
    ],
    loft: 0.8,
    spring: 180,
    drag: 14,
    open: [0, 0, 1],
    give: 0.3,
  },
  {
    socket: 'arrow',
    nodes: [
      [0, 0, 0],
      [0, -0.065, 0],
      [0, -0.13, 0],
      [0, -0.195, 0],
      [0, -0.26, 0],
    ],
    loft: 0.6,
    spring: 210,
    drag: 9,
    open: [0, 0, 1],
    give: 1,
  },
);
export const drapePoints = cuts.length * rows;
export const nodesOf = (strand: number): readonly Point[] => cuts[strand].nodes;

export interface Span {
  /** A strand, or the whole ring of coat seams. */
  strand: number | 'coat';
  from: number;
  to: number;
}

/** Bake each vertex's pair of strands, the mix between them and its depth along them. */
export function weave(g: T.BufferGeometry, spans: readonly Span[]) {
  const { position } = g.attributes;
  const bound = new T.BufferAttribute(new Float32Array(position.count * 4), 4);
  const p = new T.Vector3(),
    a = new T.Vector3(),
    b = new T.Vector3();
  for (const { strand, from, to } of spans)
    for (let i = from; i < to; i++) {
      p.fromBufferAttribute(position, i);
      if (strand === 'coat') {
        let t = 0.5,
          turn = 0;
        for (let n = 0; n < 4; n++) {
          turn = Math.atan2(p.x / across(t), p.z / through(t));
          t = clamp((belt - p.y) / drop(turn), 0, 1);
        }
        const u = (turn / tau + 1) * seams,
          j = Math.floor(u);
        bound.setXYZW(i, (j % seams) * rows, ((j + 1) % seams) * rows, u - j, t * links);
        continue;
      }
      let nearest = Infinity,
        depth = 0;
      const { nodes } = cuts[strand];
      for (let j = 0; j < links; j++) {
        a.set(...nodes[j]);
        b.set(...nodes[j + 1]).sub(a);
        const t = clamp(a.subVectors(p, a).dot(b) / b.lengthSq(), 0, 1);
        const d = a.addScaledVector(b, -t).lengthSq();
        if (d < nearest) {
          nearest = d;
          depth = j + t;
        }
      }
      bound.setXYZW(i, strand * rows, strand * rows, 0, depth);
    }
  return g.setAttribute('weave', bound);
}

export const bendDrape = `
  if(weave.w>0.) {
    int row=min(int(weave.w),${links - 1});
    int a=int(weave.x)+row, b=int(weave.y)+row;
    vec3 near=mix(drape[a],drape[b],weave.z);
    vec3 far=mix(drape[a+1],drape[b+1],weave.z);
    point+=mix(near,far,weave.w-float(row));
  }
`;

// Each link leans off its rest direction and is then restored to its own
// length, so no strand can stretch, however hard the wind or late the frame.
class Strand {
  readonly points: T.Vector3[];
  readonly middle: T.Vector3;
  readonly lengths: number[];
  private readonly rest: T.Vector3[];
  private readonly dirs: T.Vector3[];
  private readonly lean = Array.from({ length: links }, () => new T.Vector3());
  private readonly rate = Array.from({ length: links }, () => new T.Vector3());
  private readonly open: T.Vector3;
  private readonly dir = new T.Vector3();

  constructor(
    readonly cut: Cut,
    private readonly offsets: T.Vector3[],
  ) {
    this.rest = cut.nodes.map((n) => new T.Vector3(...n));
    this.points = this.rest.map((n) => n.clone());
    this.middle = this.rest[2].clone();
    this.dirs = this.lean.map((_, i) => this.rest[i + 1].clone().sub(this.rest[i]));
    this.lengths = this.dirs.map((d) => d.length());
    for (const d of this.dirs) d.normalize();
    this.open = new T.Vector3(...cut.open);
  }

  update(force: T.Vector3, dt: number, fresh: boolean) {
    const { spring, drag, give } = this.cut;
    const n = Math.max(1, Math.ceil(dt * 60 - 0.01)),
      h = dt / n;
    for (let step = 0; step < n; step++)
      for (let i = 0; i < links; i++) {
        const q = this.lean[i],
          dq = this.rate[i];
        // Follow the link above, not the wind: a change runs root to tip.
        const lead = i ? this.lean[i - 1] : force;
        const gain = i === 0 ? 0.35 : i === 1 ? 1.86 : i === 2 ? 1.38 : 1.22;
        if (fresh) {
          q.copy(lead).multiplyScalar(gain);
          dq.setScalar(0);
          continue;
        }
        const k = spring * (1 - 0.13 * i),
          c = drag * (1 - 0.1 * i);
        dq.x += ((lead.x * gain - q.x) * k - dq.x * c) * h;
        dq.y += ((lead.y * gain - q.y) * k - dq.y * c) * h;
        dq.z += ((lead.z * gain - q.z) * k - dq.z * c) * h;
        q.addScaledVector(dq, h);
      }
    for (let i = 0; i < links; i++) {
      // Under one, so the sum with a unit direction can never vanish.
      const dir = this.dir.copy(this.lean[i]);
      const size = dir.length();
      if (size > 0.8) dir.multiplyScalar(0.8 / size);
      const against = dir.dot(this.open) + give;
      if (against < 0) dir.addScaledVector(this.open, -against);
      dir.add(this.dirs[i]).normalize();
      const p = this.points[i + 1].copy(this.points[i]).addScaledVector(dir, this.lengths[i]);
      this.offsets[i + 1].subVectors(p, this.rest[i + 1]);
    }
  }
}

export class PeonyCloth {
  readonly offsets = Array.from({ length: drapePoints }, () => new T.Vector3());
  readonly strands = cuts.map((cut, i) => new Strand(cut, this.offsets.slice(i * rows, (i + 1) * rows)));
  private readonly origin = new T.Vector3();
  private readonly expected = new T.Vector3();
  private readonly wind = new T.Vector3();
  private readonly air = new T.Vector3();
  private readonly force = new T.Vector3();
  private readonly at = new T.Vector3();
  private yaw = 0;
  private fresh = true;

  reset() {
    this.fresh = true;
  }

  /** `gust` blows out from the body (the burst), or draws in when negative. */
  advance(
    v: CharacterView,
    parts: Readonly<Record<Socket, T.Object3D>>,
    dt: number,
    clock: number,
    flight: number,
    gust: number,
    velocity = v.vel,
  ) {
    // Travel the velocity cannot explain is a teleport, not a gale.
    const jump = this.expected.copy(this.origin).addScaledVector(this.at.copy(velocity), dt).distanceToSquared(v.pos);
    const fresh = this.fresh || dt > 0.12 || jump > 1;
    if (!fresh && !dt) return;
    const turn = fresh ? 0 : clamp(angleDiff(this.yaw, v.yaw) / dt, -6, 6);
    this.fresh = false;
    this.yaw = v.yaw;
    this.origin.copy(v.pos);
    const sin = Math.sin(v.yaw),
      cos = Math.cos(v.yaw);
    const x = velocity.x * cos - velocity.z * sin,
      z = velocity.z * cos + velocity.x * sin,
      y = velocity.y;
    const drag = 1 / (3.5 + 0.55 * Math.sqrt(x * x + y * y + z * z));
    this.wind.set(-x * drag, -y * drag * 0.85, -z * drag);
    const flutter = 0.035 + 0.085 * flight,
      beat = clock * 3.1 + v.id;
    for (let i = 0; i < this.strands.length; i++) {
      const strand = this.strands[i];
      const { socket, loft } = strand.cut;
      const matrix = parts[socket].matrixWorld,
        e = matrix.elements;
      const at = this.at.copy(strand.middle).applyMatrix4(matrix);
      const air = this.air.copy(this.wind);
      air.x += flutter * Math.sin(beat + i * 1.7) - turn * at.z * 0.17;
      air.y += flutter * 0.6 * Math.sin(beat * 1.37 + i * 2.3);
      air.z += flutter * Math.sin(beat * 0.83 + i * 0.9) + turn * at.x * 0.17;
      if (gust) {
        const out = gust / Math.max(0.1, Math.sqrt(at.x * at.x + at.z * at.z));
        air.x += at.x * out;
        air.z += at.z * out;
        air.y += 0.2 * gust;
      }
      air.multiplyScalar(loft);
      // Into the socket, then let it hang from there: a banked or reeling
      // body carries the root while the length still finds straight down.
      this.force.set(
        air.x * e[0] + air.y * e[1] + air.z * e[2] - 0.7 * e[1],
        air.x * e[4] + air.y * e[5] + air.z * e[6] + 0.7 * (1 - e[5]),
        air.x * e[8] + air.y * e[9] + air.z * e[10] - 0.7 * e[9],
      );
      strand.update(this.force, fresh ? 0 : dt, fresh);
    }
  }
}
