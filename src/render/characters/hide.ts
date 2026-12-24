import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { joints } from './model';
import type { Rig } from './pose';

// The two front strips part sideways; the tails can only trail behind.
// These unused channels are local to the lieutenant (bow carries the mane).
export const hideSockets = ['topString', 'bottomString', 'arrow', 'offhand'] as const;
const limbs = ['thighL', 'thighR', 'shinL', 'shinR'] as const;
const seam = .112; // pivot under the braid; the visible root slides along its lower edge

export class Hide {
  private readonly panels;
  private readonly legs;
  private readonly local = new Matrix4();
  private readonly inverse = new Matrix4();

  constructor(g: BufferGeometry) {
    const { position, swatch } = g.attributes;
    const p = new Vector3();
    this.panels = hideSockets.map((socket, i) => {
      const side = i % 2 ? -1 : 1;
      const planes = (i < 2 ? [-.55, -.25, 0, .16, .35] : [0, .35]).map(q => ({
        n: new Vector3(i < 2 ? side : q * side, .11, i < 2 ? q : -1), d: Infinity,
      }));
      return { socket, planes, side, front: i < 2, slope: 0 };
    });
    this.legs = limbs.map(joint => ({ joint, rest: [] as Vector3[], posed: [] as Vector3[] }));
    for (let i = 0; i < position.count; i++) {
      const joint = joints[swatch.getX(i)];
      p.fromBufferAttribute(position, i);
      const leg = this.legs.find(l => l.joint === joint);
      if (leg && (!joint.startsWith('shin') || p.y <= .23)) {
        leg.rest.push(p.clone());
        leg.posed.push(new Vector3());
      }
      const panel = this.panels.find(a => a.socket === joint);
      if (panel) for (const plane of panel.planes) plane.d = Math.min(plane.d, p.dot(plane.n));
    }
  }

  update(parts: Rig['parts'], dt: number) {
    const hips = parts.hips.matrixWorld;
    this.inverse.copy(hips).invert();
    for (const leg of this.legs) {
      this.local.multiplyMatrices(this.inverse, parts[leg.joint].matrixWorld);
      for (let i = 0; i < leg.rest.length; i++) leg.posed[i].copy(leg.rest[i]).applyMatrix4(this.local);
    }
    for (const panel of this.panels) {
      let slope = 0;
      for (const leg of this.legs) {
        let least = Infinity;
        for (const { n, d } of panel.planes) {
          let need = 0;
          for (const p of leg.posed) need = Math.max(need, (p.dot(n) + .003 - d) / Math.max(.005, seam - p.y));
          least = Math.min(least, need);
        }
        slope = Math.max(slope, least);
      }
      // A shear, not a rotation: the seam stays sewn, and neither the
      // upper edge nor the hem ever rises. The hide falls back under its own weight.
      panel.slope = Math.min(panel.front ? .76 : .56, Math.max(slope, panel.slope - dt * 3));
      const x = panel.front ? panel.side * panel.slope : 0, z = panel.front ? 0 : -panel.slope;
      this.local.set(1, -x, 0, seam * x, 0, 1, 0, 0, 0, -z, 1, seam * z, 0, 0, 0, 1);
      parts[panel.socket].matrixWorld.multiplyMatrices(hips, this.local);
    }
  }
}
