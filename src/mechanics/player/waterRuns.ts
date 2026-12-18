// M-WATER: water-run trials on a real level (the ascent's A2 river below the falls, the pond ↔ river seam), each
// classified: did the run cross, or what ended it — a bank (fine), its own budget / speed (by design), a boundary-water
// return (the LEVEL: a 'deepWater' zone over runnable water), or a FOOTING LOSS / STOP on continuous water (the MOTOR).
import type { Level } from '../../core/contract';
import { Sim } from '../../core/sim';
import { MOVE } from '../shared/tuning';
import { createPlayer } from './index';
import { inp } from './testkit';

export type WaterRunEnd = 'crossed' | 'bank' | 'budget' | 'zoneReturn' | 'footing' | 'stop' | 'noEntry';
export interface WaterTrial {
  name: string;
  from: { x: number; z: number };
  to: { x: number; z: number };
}
export interface WaterTrialResult {
  name: string;
  end: WaterRunEnd;
  detail: string;
}

/** A dry start on the line from `to` back through `from`: the first dry point ≥ `back` m behind the waterline. */
function dryStart(sim: Sim, from: { x: number; z: number }, to: { x: number; z: number }) {
  const ph = sim.physics;
  const L = Math.hypot(to.x - from.x, to.z - from.z);
  const u = { x: (to.x - from.x) / L, z: (to.z - from.z) / L };
  let p = { ...from };
  for (let k = 0; k < 200 && ph.waterAt(p.x, p.z); k++) p = { x: p.x - u.x * 0.25, z: p.z - u.z * 0.25 };
  // 5 m of run-up behind the waterline (sprint reaches full speed in ≈ 3 m)
  return { x: p.x - u.x * 5, z: p.z - u.z * 5 };
}

/** Sprint from (a dry point behind) `from` toward `to` and classify the water run. */
export function waterTrial(level: Level, t: WaterTrial): WaterTrialResult {
  const sim = new Sim(level);
  const ph = sim.physics;
  const s = dryStart(sim, t.from, t.to);
  const yaw = Math.atan2(t.to.x - s.x, t.to.z - s.z);
  const p = createPlayer({ spawn: { x: s.x, y: ph.groundHeight(s.x, s.z, 400).y + 0.02, z: s.z }, yaw });
  sim.add(p);
  const pr = p as unknown as { hazardReturns: number; body: { skimming: boolean; mode: string; grounded: boolean } };
  const r0 = pr.hazardReturns;
  let entered = false;
  let entry = 0;
  const reach = Math.hypot(t.to.x - s.x, t.to.z - s.z);
  for (let i = 0; i < 260; i++) {
    sim.step(inp({ yaw, down: ['forward', 'sprint'] }), 1 / 60);
    const m = pr.body;
    const sp = Math.hypot(p.vel.x, p.vel.z);
    if (pr.hazardReturns > r0) return { name: t.name, end: 'zoneReturn', detail: `at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})` };
    if (!entered) {
      if (m.skimming) {
        entered = true;
        entry = sp;
      }
      continue;
    }
    if (m.skimming) {
      if (sp < 0.8 * entry) return { name: t.name, end: 'stop', detail: `${sp.toFixed(1)} of ${entry.toFixed(1)} m/s at (${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})` };
      continue;
    }
    // the run ended this step: why?
    const w = ph.waterAt(p.pos.x, p.pos.z);
    const where = `(${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)}) ${m.mode}`;
    const done = Math.hypot(p.pos.x - s.x, p.pos.z - s.z) >= reach - 1;
    if (!w || p.pos.y > w.surfaceY + 0.01) return { name: t.name, end: done ? 'crossed' : 'bank', detail: where };
    if (sp < MOVE.skimMinSpeed + 0.05) return { name: t.name, end: 'budget', detail: `${where} speed ${sp.toFixed(1)}` };
    // airborne / sunk on water at speed: a cascade resumes the run on landing — wait for it
    let resumed = false;
    for (let j = 0; j < 40 && !resumed; j++) {
      sim.step(inp({ yaw, down: ['forward', 'sprint'] }), 1 / 60);
      if (pr.hazardReturns > r0) return { name: t.name, end: 'zoneReturn', detail: where };
      if (pr.body.skimming) resumed = true;
      else if (pr.body.grounded && !pr.body.skimming) break;
    }
    if (resumed) continue;
    const w2 = ph.waterAt(p.pos.x, p.pos.z);
    if (!w2 || p.pos.y > w2.surfaceY + 0.01) return { name: t.name, end: 'bank', detail: where };
    return { name: t.name, end: m.mode === 'swim' || pr.body.mode === 'swim' ? 'budget' : 'footing', detail: `${where} → ${pr.body.mode}` };
  }
  return { name: t.name, end: entered ? 'crossed' : 'noEntry', detail: `(${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})` };
}

/** The A2 trials: across the river just below the falls (five points, both banks) and the pond ↔ river seam. */
export function a2Trials(): WaterTrial[] {
  const top = { x: 49.5, z: 53.1 };
  const L = Math.hypot(3.5, 7.1);
  const d = { x: -3.5 / L, z: -7.1 / L };
  const n = { x: -d.z, z: d.x };
  const out: WaterTrial[] = [];
  for (const s of [1, 3, 5, 8, 12])
    for (const side of [1, -1]) {
      const c = { x: top.x + d.x * s, z: top.z + d.z * s };
      out.push({ name: `falls +${s} m, from the ${side > 0 ? 'east' : 'west'} bank`, from: { x: c.x + n.x * side * 4.9, z: c.z + n.z * side * 4.9 }, to: { x: c.x - n.x * side * 7, z: c.z - n.z * side * 7 } });
    }
  out.push(
    { name: 'pond → river mouth (from the pond\'s east bank, up the mouth)', from: { x: 3, z: -42 }, to: { x: -2, z: -28 } },
    { name: 'river → pond (along)', from: { x: 10, z: -22 }, to: { x: -6, z: -42 } },
    { name: 'pond, across the seam (S → N)', from: { x: 2, z: -42 }, to: { x: -8, z: -27 } },
    { name: 'pond, across the seam (W → E)', from: { x: -14, z: -37 }, to: { x: 6, z: -34 } },
  );
  return out;
}
