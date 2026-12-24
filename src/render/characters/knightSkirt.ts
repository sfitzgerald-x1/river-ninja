import { Matrix4 } from 'three';
import type { Brush } from './model';
import type { Rig } from './pose';

// Unused on the knight. Local +Z points out, +X runs along the belt.
// [socket, yaw, belt radius, centre along belt, half width, splay]
export const panels = [
  ['bow', 0, .19, .112, .114, .24],
  ['arrow', 0, .19, -.112, .114, .24],
  ['topString', Math.PI / 2, .243, 0, .162, .37],
  ['bottomString', -Math.PI / 2, .243, 0, .162, .37],
  ['sash', Math.PI, .19, 0, .224, .24],
] as const;
const waist = .043;

export function knightSkirt(b: Brush, edge: number, lacquer: number, stud: number) {
  for (const [socket, , , centre, width] of panels) {
    b.joint = socket;
    for (let i = 0; i < 4; i++) {
      const hem = .077 + i * .066;
      // Slight crown and a turned-under black lip. All four courses
      // share one hinge, including the little brass lacing heads.
      for (const trim of [false, true]) {
        b.lame(trim ? edge : lacquer, 6, (u, v, lip) => {
          const down = hem - v * (trim ? .014 : .076);
          const x = centre + width * (2 * u - 1);
          return [x * (1 + down * 1.38), -down,
            .013 * (1 - (x / (width + Math.abs(centre))) ** 2) + .009 * (1 - v) +
            (trim ? .004 : 0) - lip * .16];
        });
      }
      for (const s of [-1, 1]) {
        const x = centre + width * s * .57;
        b.oval(stud, x * (1 + (hem - .029) * 1.38), .029 - hem,
          .019 - .013 * (x / (width + Math.abs(centre))) ** 2, .008, .011, .005, 0, 5);
      }
    }
  }
}

// Outermost point of the thigh ellipsoid and the first two courses of
// greave, projected on the plate normal. Test in hip space, so the hinge
// follows the crouch, guard break and fall without special cases.
function reach(thigh: Matrix4, shin: Matrix4, x: number, y: number, z: number) {
  const t = thigh.elements, s = shin.elements;
  const a = x * t[4] + y * t[5] + z * t[6];
  const b = x * s[4] + y * s[5] + z * s[6];
  const length2 = x * x + y * y + z * z;
  return Math.max(
    x * t[12] + y * t[13] + z * t[14] + .193 * a +
      Math.sqrt(.145 ** 2 * length2 + (.225 ** 2 - .145 ** 2) * a * a),
    x * s[12] + y * s[13] + z * s[14] + Math.max(.029 * b, .195 * b) +
      .109 * Math.sqrt(Math.max(0, length2 - b * b)),
  );
}

export class KnightSkirt {
  private inverse = new Matrix4();
  private legs = [new Matrix4(), new Matrix4(), new Matrix4(), new Matrix4()];
  private angles = new Float64Array(panels.length);
  private closing = new Float64Array(panels.length);
  private kick = new Float64Array(2);
  private turn = new Matrix4();

  private gap(i: number, angle: number, x: number, z: number) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const l = this.legs;
    let left = reach(l[0], l[2], x * c, s, z * c);
    let right = reach(l[1], l[3], x * c, s, z * c);
    // Each front half stops at the middle seam. An oblique separating
    // plane lets one knee rise without lifting its neighbour's laces.
    if (i === 0) right = Math.min(right, reach(l[1], l[3], 1, s, c) + .003);
    if (i === 1) left = Math.min(left, reach(l[0], l[2], -1, s, c) + .003);
    return panels[i][2] * c + waist * s - Math.max(left, right) - .003;
  }

  update(parts: Rig['parts'], dt: number, stomp = 0) {
    const hips = parts.hips.matrixWorld;
    const inv = this.inverse.copy(hips).invert();
    const legs = this.legs;
    legs[0].multiplyMatrices(inv, parts.thighL.matrixWorld);
    legs[1].multiplyMatrices(inv, parts.thighR.matrixWorld);
    legs[2].multiplyMatrices(inv, parts.shinL.matrixWorld);
    legs[3].multiplyMatrices(inv, parts.shinR.matrixWorld);
    for (let i = 0; i < panels.length; i++) {
      const [joint, yaw, belt, , , rest] = panels[i];
      const x = Math.sin(yaw), z = Math.cos(yaw);
      let target: number = rest;
      // Two short corrections around the effective lever arm give a
      // continuous response. Never let the plates flip over the belt.
      for (let j = 0; j < 2; j++) {
        const gap = this.gap(i, target, x, z);
        if (gap >= 0) break;
        target = Math.min(1.33, target - gap / .28);
      }
      // A rising knee takes the weight immediately. Keep the closing
      // speed on release so a dropped knee takes 100 ms to catch up.
      const old = this.angles[i];
      const speed = Math.max(this.closing[i], (old - target) * 10);
      let angle = Math.max(target, old - dt * speed);
      this.closing[i] = angle > target + 1e-6 ? speed : 0;
      this.angles[i] = angle;
      if (i < 2) {
        // A short kick only on the side that actually struck stone.
        const t = this.kick[i] = stomp === (i ? 1 : -1) ? 1 : Math.max(0, this.kick[i] - dt * 12);
        angle += .055 * 4 * t * (1 - t);
      }
      const m = parts[joint].matrixWorld;
      // When a knee rises above its pivot the laces lift too. Do this
      // after the delayed return so the entire rigid group stays outside.
      const lift = Math.max(0, -this.gap(i, angle, x, z));
      const radius = belt + lift * Math.cos(angle);
      m.makeRotationY(yaw).setPosition(x * radius, waist + lift * Math.sin(angle), z * radius);
      m.multiply(this.turn.makeRotationX(-angle)).premultiply(hips);
    }
  }
}
