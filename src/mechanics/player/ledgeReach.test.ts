// LEDGE REACH (Mechanics Lead level-rules §1): real-player standing jump + catch and jump + double-jump + catch
// measured from 20 foot positions beside a flat wall (0.02..0.97 m from the face), plus stepping h up by 0.1 m to
// find the true motor ceiling.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const wall = (top: number): Solid => ({ id: 9600, box: box3(-5, -0.5, 0, 5, top, 2), material: 'stone', tag: 'test-wall' });

/** 20 starting distances from the wall's face (BODY_R = 0.35, so z = -(0.35 + d), d = 0.02..0.97 m). */
const FOOT_DISTANCES = Array.from({ length: 20 }, (_, i) => +(0.02 + i * 0.05).toFixed(2));

/** Stand at distance `d` from the face, jump holding forward (single jump, or jump + double jump at `djTick`).
 *  Returns whether the player caught and mantled onto the ledge, plus peak Y and whether wallRun was used. */
function tryCatch(top: number, d: number, djTick: number | null): { caught: boolean; stoodOnTop: boolean; usedWallRun: boolean; peakY: number } {
  const r = rig({ x: 0, y: 0, z: -(0.35 + d) }, { yaw: 0, level: flatLevel([wall(top)]) });
  let caught = false, stoodOnTop = false, usedWallRun = false, peakY = 0;
  for (let k = 0; k < 140; k++) {
    const pressJump = k === 0 || (djTick !== null && k === djTick);
    r.step(inp({ yaw: 0, down: ['forward', 'jump'], pressed: pressJump ? ['jump'] : [] }));
    const m = r.p.body.mode;
    if (m === 'ledgeHang' || m === 'mantle') caught = true;
    if (m === 'wallRun') usedWallRun = true;
    if (r.p.pos.y > peakY) peakY = r.p.pos.y;
    if (r.p.body.grounded && r.p.pos.y >= top - 0.05) { stoodOnTop = true; break; }
  }
  return { caught, stoodOnTop, usedWallRun, peakY };
}

describe('level-rules §1: standing jump + catch and jump + double-jump + catch', () => {
  it('h = 3.0 m with a single jump: caught and climbed 20/20 from the foot, and measures the single-jump limit by 0.1 m steps', () => {
    const res30 = FOOT_DISTANCES.map((d) => ({ d, ...tryCatch(3.0, d, null) }));
    const ok30 = res30.filter((x) => x.caught && x.stoodOnTop).length;
    const wr30 = res30.filter((x) => x.usedWallRun).length;
    let limitAll20 = 3.0, limitAny = 3.0, limitNoWR = 0;
    for (let h = 3.0; h <= 5.5; h = +(h + 0.1).toFixed(1)) {
      const trials = FOOT_DISTANCES.map((d) => tryCatch(h, d, null));
      const ok = trials.filter((x) => x.caught && x.stoodOnTop).length;
      const okNoWR = trials.filter((x) => x.caught && x.stoodOnTop && !x.usedWallRun).length;
      if (ok === 20) limitAll20 = h;
      if (ok > 0) limitAny = h;
      if (okNoWR > 0) limitNoWR = h;
      if (ok === 0) break;
    }
    console.log(`LEDGE_REACH single-jump: h=3.0m => ${ok30}/20 (wallRun used in ${wr30}/20); limit 20/20=${limitAll20.toFixed(1)}m, limit >=1/20=${limitAny.toFixed(1)}m, pure-no-wallRun=${limitNoWR.toFixed(1)}m`);
    expect(ok30, `failed at d=${res30.filter((x) => !(x.caught && x.stoodOnTop)).map((x) => x.d).join(',')}`).toBe(20);
  });

  it('h = 4.5 m with jump + double jump: caught and climbed 20/20 from the foot, and measures the double-jump limit by 0.1 m steps', () => {
    const bestDj = (top: number, d: number) => {
      for (const dj of [18, 22, 26, 30, 34]) {
        const res = tryCatch(top, d, dj);
        if (res.caught && res.stoodOnTop) return res;
      }
      return tryCatch(top, d, 24);
    };
    const res45 = FOOT_DISTANCES.map((d) => ({ d, ...bestDj(4.5, d) }));
    const ok45 = res45.filter((x) => x.caught && x.stoodOnTop).length;
    const wr45 = res45.filter((x) => x.usedWallRun).length;
    let limitAll20 = 4.5, limitAny = 4.5, limitNoWR = 0;
    for (let h = 4.5; h <= 7.0; h = +(h + 0.1).toFixed(1)) {
      const trials = FOOT_DISTANCES.map((d) => bestDj(h, d));
      const ok = trials.filter((x) => x.caught && x.stoodOnTop).length;
      const okNoWR = trials.filter((x) => x.caught && x.stoodOnTop && !x.usedWallRun).length;
      if (ok === 20) limitAll20 = h;
      if (ok > 0) limitAny = h;
      if (okNoWR > 0) limitNoWR = h;
      if (ok === 0) break;
    }
    console.log(`LEDGE_REACH jump+DJ: h=4.5m => ${ok45}/20 (wallRun used in ${wr45}/20); limit 20/20=${limitAll20.toFixed(1)}m, limit >=1/20=${limitAny.toFixed(1)}m, pure-no-wallRun=${limitNoWR.toFixed(1)}m`);
    expect(ok45, `failed at d=${res45.filter((x) => !(x.caught && x.stoodOnTop)).map((x) => x.d).join(',')}`).toBe(20);
  });
});
