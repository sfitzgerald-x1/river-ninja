import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';

export function towerTime(v: CharacterView & { towerEntranceS?: number }) {
  const t = v.towerEntranceS;
  if (t === undefined || !(t >= 0 && t <= 4) || v.kind !== 'ninja' ||
      (v.anim !== 'idle' && v.anim !== 'run')) return;
  if (v.id === 3110 && v.ninjaClass === 'heavy') return t;
  if ((v.id === 3222 || v.id === 3223) && (v.ninjaClass ?? 'blade') === 'blade') return t;
}

// Shoulder-relative keys. Leave the live carry and breath underneath
// so both ends of the performance meet the ordinary pose.
const rush = [-0.4, -0.32, 0.265, -2.61, -0.23, -0.86, 0.51, 0.07, 0.075];
const high = [-0.43, 0.12, 0.27, -2.12, 0.43, -1.22, 0.14, -0.09, 0.08];
const roar = [0.36, -0.12, 0.34, 1.81, 0.09, 1.04, -0.16, 0.08, 0.085];
const hold = [0.33, -0.24, 0.36, 1.71, -0.08, 0.73, 0.13, 0.02, 0.06];

export function towerPose(frame: number[], t: number) {
  const start = smoothstep(0.9, 1.08, t);
  const draw = smoothstep(1.55, 1.85, t);
  const cut = smoothstep(1.85, 2.30, t);
  const settle = smoothstep(2.36, 2.92, t);
  const back = smoothstep(3.2, 4, t);
  for (let i = 0; i < frame.length; i++) {
    let x = rush[i] + (high[i] - rush[i]) * draw;
    x += (roar[i] - x) * cut;
    x += (hold[i] - x) * settle;
    frame[i] += (x - frame[i]) * start * (1 - back);
  }
  // Clear the breastplate with the guard as the shoulders gather.
  frame[2] += 0.016 * (1 - start);
  const arc = Math.sin(Math.PI * cut);
  frame[2] += 0.2 * arc + 0.246 * Math.sin(Math.PI * back);
  frame[7] += 0.13 * arc;
  frame[8] += 0.075 * Math.sin(Math.PI * draw);
  // Gather over vertical on recovery to avoid a second chest-high cut.
  frame[4] += 1.19 * Math.sin(Math.PI * back) - 0.2 * arc;
  return -Math.PI / 2 * draw * (1 - back);
}

export function towerNod(t: number) {
  const roar = smoothstep(1.86, 2.16, t) * (1 - smoothstep(2.36, 2.9, t));
  return -0.36 * roar + 0.24 * smoothstep(2.38, 2.9, t) * (1 - smoothstep(3.2, 4, t));
}

const up = new T.Vector3(0, 1, 0);
export function towerStride(v: CharacterView, t: number, yaw: number,
  boots: { point: T.Vector3; angle: number; lifted: boolean }[]) {
  const phase = 3 * clamp((t - 0.9) / 0.65, 0, 1);
  for (let i = 0; i < 2; i++) {
    const b = boots[i], s = i ? 1 : -1;
    const local = phase - i - 2 * Math.round((phase - i) / 2);
    // Subtract the linear advance during each support interval.
    const away = smoothstep(0.11, 0.56, Math.abs(local));
    const swing = Math.sin(Math.PI * local);
    const running = smoothstep(i ? 0 : 0.11, 0.72, phase) *
      (1 - smoothstep(2.26, i ? 2.89 : 3, phase));
    const travel = ((1 - away) * local + away * 0.15 * swing) / 3;
    const x = s * (0.235 - 0.085 * running);
    const z = (0.034 + s * 0.251) * (1 - running);
    b.point.set(x, (0.34 + 0.09 * swing) * away * running, z).applyAxisAngle(up, yaw);
    b.point.x += v.pos.x + 7.1 * travel;
    b.point.z += v.pos.z - 4.4 * travel;
    b.angle = yaw + s * (0.19 - 0.155 * running);
    // The trailing boot gathers quietly under the last left-foot stomp.
    if (b.point.y > 0.05) b.lifted = i === 1 || phase < 2;
  }
  return -0.13 * Math.sin(Math.PI * phase) ** 2;
}

const point = new T.Vector3(), diff = new T.Vector3(), pole = new T.Vector3();
const rotation = new T.Quaternion();
// Only the two upper sentries receive the tower clock. Snap out of
// the low carry together on the keeper's follow-through, then stow.
export function drawTowerGuard(rig: Rig, contacts: Contacts, t: number) {
  const draw = smoothstep(2.30, 2.49, t) * (1 - smoothstep(3.38, 3.86, t));
  if (!draw) return;
  const { handR, sword } = rig.parts;
  point.setFromMatrixPosition(handR.matrixWorld).lerp(diff.set(-0.44, 1.14, 0.37), draw);
  // Ease from the idle elbow plane so the shoulder doesn't snap on draw.
  pole.setFromMatrixPosition(rig.parts.armR.matrixWorld)
    .sub(diff.setFromMatrixPosition(rig.parts.upperR.matrixWorld))
    .lerp(diff.set(-0.35, -0.18, -0.13), draw);
  contacts.solve(handR, point, false, pole);
  const grip = point.set(0, 0.074, 0).applyMatrix4(handR.matrixWorld);
  const dir = diff.set(-0.63 + 0.41 * draw, -0.46 + 1.21 * draw, -0.76 + 1.52 * draw).normalize();
  sword.matrixWorld.compose(grip, rotation.setFromUnitVectors(pole.set(0, 0, 1), dir),
    diff.setScalar(smoothstep(0, 0.44, draw)));
}
