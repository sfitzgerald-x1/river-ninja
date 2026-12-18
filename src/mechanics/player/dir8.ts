// M-8DIR measurement kit (keyboard input scripts at 60 Hz on flat ground). Shared by the before / after report and the tests.
import type { Action } from '../../core/contract';
import { flatLevel } from './kickkit';
import { rig, type InputSpec, type Rig } from './testkit';

export type Gait = 'walk' | 'run' | 'sprint';
const DEG = 180 / Math.PI;
export const yawOfVel = (r: Rig) => Math.atan2(r.p.vel.x, r.p.vel.z);
export const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * DEG;
/** Keys → a spec (camera yaw 0: W = +z, D = −x). Walk: sneak? no — walk is the keyboard walk modifier-free half stick, so
 *  keyboard tests use run / sprint; "walk" = sneak held (the keyboard's slow gait). */
export function keys(k: string, gait: Gait): InputSpec {
  const down: Action[] = [];
  if (k.includes('W')) down.push('forward');
  if (k.includes('S')) down.push('back');
  if (k.includes('A')) down.push('left');
  if (k.includes('D')) down.push('right');
  if (gait === 'sprint') down.push('sprint');
  if (gait === 'walk') down.push('sneak');
  return { down };
}
export const yawFor = (k: string) => {
  const x = (k.includes('D') ? 1 : 0) - (k.includes('A') ? 1 : 0);
  const y = (k.includes('W') ? 1 : 0) - (k.includes('S') ? 1 : 0);
  return Math.atan2(-x, y); // moveDirWorld with camera yaw 0: (−x, y)
};
export const fresh = () => rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });

/** (a)+(b): from `from` keys held 60 ticks (or rest), switch to `to`: ticks until facing AND velocity within 5° of the target, speed min / max / steady. */
export function turnTo(from: string | null, to: string, gait: Gait) {
  const r = fresh();
  if (from) r.run(60, keys(from, gait));
  const target = yawFor(to);
  const steady0 = r.p.body.speedXZ();
  let t = -1;
  let minS = Infinity;
  let maxS = 0;
  for (let i = 0; i < 90; i++) {
    r.step(keys(to, gait));
    const sp = r.p.body.speedXZ();
    if (i >= 2) {
      minS = Math.min(minS, sp);
      maxS = Math.max(maxS, sp);
    }
    if (t < 0 && angDiff(r.p.yaw, target) < 5 && sp > 0.3 && angDiff(yawOfVel(r), target) < 5) t = i + 1;
  }
  const steady = r.p.body.speedXZ();
  return { ticks: t, steady, from: steady0, min: minS / steady, max: maxS / steady };
}
/** (c)+(d): run / sprint on W+D, then release W and D `gap` ticks apart (first = the key released first): the largest
 *  facing change and velocity-direction change from the diagonal before rest; the stop distance and time. */
export function releaseGap(first: 'W' | 'D', gap: number, gait: Gait) {
  const r = fresh();
  r.run(60, keys('WD', gait));
  const diag = yawFor('WD');
  const rem = first === 'W' ? 'D' : 'W';
  let maxFace = 0;
  let maxVel = 0;
  const p0 = { ...r.p.pos };
  let t = 0;
  for (let i = 0; i < 180; i++) {
    const k = i < gap ? rem : '';
    r.step(k ? keys(k, gait) : {});
    if (r.p.body.speedXZ() > 0.3) maxVel = Math.max(maxVel, angDiff(yawOfVel(r), diag));
    maxFace = Math.max(maxFace, angDiff(r.p.yaw, diag));
    if (r.p.body.speedXZ() < 0.05) {
      t = i + 1;
      break;
    }
  }
  return { face: maxFace, vel: maxVel, dist: Math.hypot(r.p.pos.x - p0.x, r.p.pos.z - p0.z), ticks: t };
}
/** (e): release one key, keep the other held `hold` ticks: does it end facing the cardinal? */
export function oneHeld(hold: number, gait: Gait) {
  const r = fresh();
  r.run(60, keys('WD', gait));
  for (let i = 0; i < hold; i++) r.step(keys('W', gait));
  return { face: angDiff(r.p.yaw, yawFor('W')), vel: angDiff(yawOfVel(r), yawFor('W')) };
}
/** (f): W+D ↔ W every 20 ticks for 2 s: the number of facing direction reversals inside single turns. */
export function alternate(gait: Gait) {
  const r = fresh();
  r.run(30, keys('W', gait));
  let wobble = 0;
  let prevYaw = r.p.yaw;
  let prevSign = 0;
  for (let i = 0; i < 120; i++) {
    const seg = Math.floor(i / 20);
    if (i % 20 === 0) prevSign = 0;
    r.step(keys(seg % 2 === 0 ? 'WD' : 'W', gait));
    const d = Math.atan2(Math.sin(r.p.yaw - prevYaw), Math.cos(r.p.yaw - prevYaw));
    const sign = Math.abs(d) < 1e-6 ? 0 : Math.sign(d);
    if (sign !== 0) {
      if (prevSign !== 0 && sign !== prevSign) wobble++;
      prevSign = sign;
    }
    prevYaw = r.p.yaw;
  }
  return wobble;
}
/** (g): an analog stick sweep — the position trace. */
export function analogTrace(): string {
  const r = fresh();
  const out: string[] = [];
  for (let i = 0; i < 180; i++) {
    const a = i * 0.05;
    r.step({ move: { x: Math.sin(a) * 0.8, y: Math.cos(a) * 0.9 } });
    out.push(`${r.p.pos.x.toFixed(6)},${r.p.pos.z.toFixed(6)}`);
  }
  return out.join(';');
}
