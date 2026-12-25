import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { joints } from './model';
import type { Rig } from './pose';

// The two front strips part sideways; the tails can only trail behind.
// These unused channels are local to the lieutenant (bow carries the mane).
export const hideSockets = ['topString', 'bottomString', 'arrow', 'offhand'] as const;
const limbs = ['thighL', 'thighR', 'shinL', 'shinR'] as const;
const seam = .112; // pivot under the braid

// Two linear stages in pelvis space. 0 → 1 wraps the broad face onto
// the outer thigh. On a high knee (1 → 2) turn the tip back and gather
// the hide towards its fastener at y = .04 instead of flaring outward.
function drape(m: Matrix4, front: boolean, side: number, amount: number) {
  if (!front) return m.makeShear(0, 0, 0, amount, 0, 0).setPosition(0, 0, -seam * amount);
  const roll = Math.min(1, amount), bend = Math.max(0, amount - 1);
  return m.set(
    1 - .37 * roll - .51 * bend, side * (.06 * roll - .58 * bend), 0, side * (.155 * roll + .138 * bend),
    0, 1 - .30 * bend, 0, .012 * bend,
    side * (-.12 * roll + .55 * bend), 0, 1 - .44 * roll + .12 * bend, .056 * roll - .131 * bend,
    0, 0, 0, 1,
  );
}

export class Hide {
  private readonly panels;
  private readonly legs;
  private readonly local = new Matrix4();
  private readonly inverse = new Matrix4();

  constructor(g: BufferGeometry) {
    const { position, swatch } = g.attributes;
    const p = new Vector3(), rolled = new Vector3(), opened = new Vector3();
    this.panels = hideSockets.map((socket, i) => {
      const side = i % 2 ? -1 : 1;
      const front = i < 2, limit = front ? 2 : .56;
      const planes = (front ? [2, 1, .35, 0, -.25, -.55] : [0, .35]).flatMap(q =>
        (front ? [.11, .4, .67, .87] : [.11, .4, .67]).map(y => ({
          n: new Vector3(front ? side : q * side, y, front ? q : -1).normalize(), d: Infinity, roll: Infinity, open: Infinity,
        })));
      return { socket, planes, side, front, limit, amount: 0 };
    });
    const legs = limbs.map(joint => ({ joint, rest: [] as number[] }));
    for (let i = 0; i < position.count; i++) {
      const joint = joints[swatch.getX(i)];
      p.fromBufferAttribute(position, i);
      const leg = legs.find(l => l.joint === joint);
      if (leg && (!joint.startsWith('shin') || p.y <= .23)) {
        leg.rest.push(p.x, p.y, p.z);
      }
      const panel = this.panels.find(a => a.socket === joint);
      if (!panel) continue;
      rolled.copy(p).applyMatrix4(drape(this.local, panel.front, panel.side, 1));
      opened.copy(p).applyMatrix4(drape(this.local, panel.front, panel.side, panel.limit));
      for (const plane of panel.planes) {
        plane.d = Math.min(plane.d, p.dot(plane.n));
        plane.roll = Math.min(plane.roll, rolled.dot(plane.n));
        plane.open = Math.min(plane.open, opened.dot(plane.n));
      }
    }
    this.legs = legs.map(({ joint, rest }) => ({
      joint, rest: new Float64Array(rest), posed: new Float64Array(rest.length),
    }));
  }

  reset() {
    for (const panel of this.panels) panel.amount = 0;
  }
  update(parts: Rig['parts'], dt: number) {
    const hips = parts.hips.matrixWorld;
    this.inverse.copy(hips).invert();
    for (let l = 0; l < this.legs.length; l++) {
      const { joint, rest, posed } = this.legs[l];
      const e = this.local.multiplyMatrices(this.inverse, parts[joint].matrixWorld).elements;
      // Same homogeneous transform as Vector3.applyMatrix4, in packed doubles.
      for (let i = 0; i < rest.length; i += 3) {
        const x = rest[i], y = rest[i + 1], z = rest[i + 2];
        const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
        posed[i] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
        posed[i + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
        posed[i + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      }
    }
    for (let j = 0; j < this.panels.length; j++) {
      const panel = this.panels[j];
      let required = 0;
      for (let l = 0; l < this.legs.length; l++) {
        const p = this.legs[l].posed;
        let least = Infinity;
        for (let k = 0; k < panel.planes.length; k++) {
          const { n, d, roll, open } = panel.planes[k];
          if (open <= d) continue;
          let outside = -Infinity;
          for (let i = 0; i < p.length; i += 3)
            outside = Math.max(outside, p[i] * n.x + p[i + 1] * n.y + p[i + 2] * n.z);
          // Every vertex moves linearly within a stage. Interpolating
          // the two inner supports bounds the entire strip, even when
          // different vertices provide those supports.
          const target = outside + .003;
          if (target > open) continue;
          const need = !panel.front ? panel.limit * (target - d) / (open - d)
            : target > roll ? 1 + (target - roll) / (open - roll)
            : target <= d ? 0 : (target - d) / (roll - d);
          least = Math.min(least, need);
          if (least <= required) break;
        }
        required = Math.max(required, least);
      }
      const fall = panel.front ? 12 : 3;
      panel.amount = Math.min(panel.limit, Math.max(required, panel.amount - dt * fall));
      parts[panel.socket].matrixWorld.multiplyMatrices(hips, drape(this.local, panel.front, panel.side, panel.amount));
    }
  }
}
