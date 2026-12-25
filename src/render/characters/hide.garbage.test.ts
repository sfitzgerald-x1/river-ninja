import { it } from 'vitest';
import { Hide } from './hide';
import { Matrix4, Object3D, Vector3, type BufferGeometry } from 'three';
import { joints, model } from './model';
import type { Rig } from './pose';

// The two front strips part sideways; the tails can only trail behind.
// These unused channels are local to the lieutenant (bow carries the mane).
const hideSockets = ['topString', 'bottomString', 'arrow', 'offhand'] as const;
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

class OriginalHide {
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
      if (!panel) continue;
      rolled.copy(p).applyMatrix4(drape(this.local, panel.front, panel.side, 1));
      opened.copy(p).applyMatrix4(drape(this.local, panel.front, panel.side, panel.limit));
      for (const plane of panel.planes) {
        plane.d = Math.min(plane.d, p.dot(plane.n));
        plane.roll = Math.min(plane.roll, rolled.dot(plane.n));
        plane.open = Math.min(plane.open, opened.dot(plane.n));
      }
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
      let required = 0;
      for (const leg of this.legs) {
        let least = Infinity;
        for (const { n, d, roll, open } of panel.planes) {
          if (open <= d) continue;
          let outside = -Infinity;
          for (const p of leg.posed) outside = Math.max(outside, p.dot(n));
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

function skeleton() {
  const parts = {} as Rig['parts'];
  for (const joint of [...joints, 'handL', 'handR'] as const) parts[joint] = new Object3D();
  return parts;
}

// Frozen reference from before the allocation changes.
const intervals = [1 / 60, 1 / 120, .033];
function interval(i: number) {
  return i % 151 === 150 ? .2 : i % 17 === 16 ? 0 : intervals[i % 3];
}

function move(parts: Rig['parts'], time: number, jump: number) {
  const hips = parts.hips.matrixWorld;
  hips.makeRotationY(time * 1.7).setPosition(jump + Math.sin(time), 1 + .2 * Math.cos(time), time);
  for (let j = 0; j < limbs.length; j++) {
    const side = j % 2 ? -1 : 1;
    parts[limbs[j]].matrixWorld.makeRotationX(side * Math.sin(time * 6) * 1.4)
      .setPosition(side * .13, j < 2 ? 0 : -.35, .18 * side * Math.cos(time * 6)).premultiply(hips);
  }
}

it('matches every hide socket matrix through strides, turns and jumps', () => {
  const g = model('ninja', 'lieutenant');
  const old = new OriginalHide(g), current = new Hide(g);
  const a = skeleton(), b = skeleton();
  let time = 0;
  for (let i = 0; i < 2000; i++) {
    const dt = interval(i);
    time += dt;
    move(a, time, i >= 801 ? 4 : 0);
    move(b, time, i >= 801 ? 4 : 0);
    old.update(a, dt);
    current.update(b, dt);
    for (const joint of hideSockets)
      for (let k = 0; k < 16; k++)
        if (!Object.is(a[joint].matrixWorld.elements[k], b[joint].matrixWorld.elements[k]))
          throw new Error(`frame ${i} ${joint}[${k}]`);
  }
  g.dispose();
}, 30000);
