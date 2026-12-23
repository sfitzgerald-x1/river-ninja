// M-WATER: water-run trials on a real level (the ascent's A2 river below the falls, the pond ↔ river seam), each
// classified — did the run reach the target, or what ended it — so a level test can tell the MOTOR's failures (a footing
// loss or a stop on continuous water, an airborne tick at a join within tolerance) from the LEVEL's (a boundary-water
// return, a bank) and from the run's own design limits (its time / speed budget).
//
// M-WATER.1 (review B2): every verdict comes from a snapshot taken BEFORE the step that changed things (mode, speed,
// water-run timer, water record), progress is measured along the intended heading to a target plane with a bound on the
// lateral deviation, a timeout is never 'crossed', and the harness is proven able to fail (waterRuns.test.ts forces the
// join allowance to 0 and expects the seam controls to fail).
import type { Level, River } from '../../core/contract';
import { Sim } from '../../core/sim';
import { MOVE } from '../shared/tuning';
import { createPlayer } from './index';
import { inp } from './testkit';

export type WaterRunEnd =
  | 'crossed' // reached the target plane (on the water or on dry support) without a motor failure
  | 'bank' // dry support (verified) before the target plane
  | 'budget' // the run's own timer or speed ran out (MOVE.skimTime / skimMinSpeed)
  | 'zoneReturn' // a boundary-water zone returned him (the LEVEL)
  | 'footing' // the run ended on continuous water with time and speed left (sank / went airborne and did not resume)
  | 'stop' // an abrupt loss of speed while running (an obstruction)
  | 'offLine' // drifted more than LATERAL_MAX off the intended line
  | 'timeout' // neither reached the target nor ended
  | 'noEntry'; // never started a water run
export const MOTOR_FAILURES: readonly WaterRunEnd[] = ['footing', 'stop', 'noEntry', 'offLine', 'timeout'];

export interface WaterTrial {
  name: string;
  /** A point at (or just inside) the water's edge on the line; the run starts 5 m behind its dry side unless `start`. */
  from: { x: number; z: number };
  /** The target: the trial succeeds when the body passes the plane through it, normal to the heading. */
  to: { x: number; z: number };
  /** An exact start (dry ground), instead of the derived one. */
  start?: { x: number; z: number };
}
export interface WaterJoin {
  tick: number;
  from: number; // the level's river index before the step
  to: number; // …and after
  dy: number; // surface change (m)
  skimmedThrough: boolean; // skimming on both sides of the step
}
export interface WaterTrialResult {
  name: string;
  end: WaterRunEnd;
  detail: string;
  /** Every change of water record while running (in order). */
  joins: WaterJoin[];
  /** Airborne ticks at a join whose step was within the join tolerance (a motor failure even if the run resumed). */
  airAtJoin: number;
  /** The run resumed after an airborne interval over water (a cascade) this many times. */
  cascades: number;
}

const LATERAL_MAX = 2.5;

/** A dry start on the line from `to` back through `from`: the first dry point behind the waterline, then 5 m more. */
function dryStart(sim: Sim, from: { x: number; z: number }, to: { x: number; z: number }) {
  const ph = sim.physics;
  const L = Math.hypot(to.x - from.x, to.z - from.z);
  const u = { x: (to.x - from.x) / L, z: (to.z - from.z) / L };
  let p = { ...from };
  for (let k = 0; k < 200 && ph.waterAt(p.x, p.z); k++) p = { x: p.x - u.x * 0.25, z: p.z - u.z * 0.25 };
  return { x: p.x - u.x * 5, z: p.z - u.z * 5 };
}

interface Snap {
  skimming: boolean;
  mode: string;
  speed: number;
  skimT: number;
  river: River | null;
  surfaceY: number;
}

/** Sprint from (a dry point behind) `from` toward `to` and classify the water run. */
export function waterTrial(level: Level, t: WaterTrial, opts: { hz?: number; maxTicks?: number } = {}): WaterTrialResult {
  const hz = opts.hz ?? 60;
  const dt = 1 / hz;
  const sim = new Sim(level);
  const ph = sim.physics;
  const s = t.start ?? dryStart(sim, t.from, t.to);
  const yaw = Math.atan2(t.to.x - s.x, t.to.z - s.z);
  const u = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const target = (t.to.x - s.x) * u.x + (t.to.z - s.z) * u.z;
  const p = createPlayer({ spawn: { x: s.x, y: ph.groundHeight(s.x, s.z, 400).y + 0.02, z: s.z }, yaw });
  sim.add(p);
  const pr = p as unknown as { hazardReturns: number; body: { skimming: boolean; mode: string; grounded: boolean; skimT: number } };
  const r0 = pr.hazardReturns;
  const joins: WaterJoin[] = [];
  let airAtJoin = 0;
  let cascades = 0;
  let entered = false;
  let pendingAir: { snap: Snap; join: boolean } | null = null;
  const idx = (r: River | null) => (r ? level.rivers.indexOf(r) : -1);
  const snap = (): Snap => {
    const w = ph.waterAt(p.pos.x, p.pos.z);
    return { skimming: pr.body.skimming, mode: pr.body.mode, speed: Math.hypot(p.vel.x, p.vel.z), skimT: pr.body.skimT, river: w?.river ?? null, surfaceY: w?.surfaceY ?? NaN };
  };
  const where = () => `(${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}) ${pr.body.mode}`;
  const out = (end: WaterRunEnd, detail: string): WaterTrialResult => ({ name: t.name, end, detail, joins, airAtJoin, cascades });
  /** Did the run end by its own design limits (judged from the snapshot BEFORE the loss)? */
  const exhausted = (b: Snap) => b.skimT >= MOVE.skimTime - dt - 1e-6 || b.speed - MOVE.skimDecel * dt < MOVE.skimMinSpeed + 1e-3;
  /** Dry support: grounded, and not standing in water (or above its surface). */
  const dry = () => {
    const w = ph.waterAt(p.pos.x, p.pos.z);
    return pr.body.grounded && !pr.body.skimming && (!w || p.pos.y > w.surfaceY + 0.01);
  };
  const maxTicks = opts.maxTicks ?? Math.round(4.5 * hz);
  for (let i = 0; i < maxTicks; i++) {
    const b = snap();
    sim.step(inp({ yaw, down: ['forward', 'sprint'] }), dt);
    const a = snap();
    const along = (p.pos.x - s.x) * u.x + (p.pos.z - s.z) * u.z;
    const lateral = Math.abs((p.pos.x - s.x) * u.z - (p.pos.z - s.z) * u.x);
    if (pr.hazardReturns > r0) return out('zoneReturn', `tick ${i} from ${where()}`);
    if (lateral > LATERAL_MAX) return out('offLine', `${lateral.toFixed(2)} m off the line at ${where()}`);
    // a change of water record while (or just after) running
    if (entered && b.river && a.river && a.river !== b.river && (b.skimming || pendingAir))
      joins.push({ tick: i, from: idx(b.river), to: idx(a.river), dy: a.surfaceY - b.surfaceY, skimmedThrough: b.skimming && a.skimming });
    if (!entered) {
      if (a.skimming) entered = true;
      else if (along >= target) return out('noEntry', `passed the target without a water run at ${where()}`);
      continue;
    }
    if (along >= target && (a.skimming || dry() || pendingAir)) return out('crossed', where());
    if (b.skimming && a.skimming) {
      // running: an abrupt loss of speed is an obstruction
      if (a.speed < b.speed - MOVE.skimDecel * dt - 0.3) return out('stop', `${b.speed.toFixed(2)} → ${a.speed.toFixed(2)} m/s at ${where()}`);
      continue;
    }
    if (pendingAir) {
      // airborne over water after a run: resumed (a cascade, or a footing loss at a join), sank, or reached dry ground
      if (a.skimming) {
        if (!pendingAir.join) cascades++;
        pendingAir = null;
        continue;
      }
      if (dry()) return out('bank', `after an airborne interval, at ${where()}`);
      if (a.mode === 'swim') return out(exhausted(pendingAir.snap) ? 'budget' : 'footing', `sank after an airborne interval at ${where()}`);
      continue;
    }
    if (b.skimming && !a.skimming) {
      // the run ended this step: judge from the snapshot before the loss
      if (dry()) return out(along >= target ? 'crossed' : 'bank', where());
      if (exhausted(b)) return out('budget', `timer ${b.skimT.toFixed(2)} s, speed ${b.speed.toFixed(2)} m/s, at ${where()}`);
      if (a.speed < b.speed - MOVE.skimDecel * dt - 0.3) return out('stop', `${b.speed.toFixed(2)} → ${a.speed.toFixed(2)} m/s at ${where()}`);
      if (a.mode === 'swim') return out('footing', `swimming with ${(MOVE.skimTime - b.skimT).toFixed(2)} s and ${b.speed.toFixed(2)} m/s left, at ${where()}`);
      // airborne over water: a join within tolerance must never do this; a bigger drop (a cascade) may
      const join = !!(b.river && a.river && a.river !== b.river && Math.abs(a.surfaceY - b.surfaceY) <= 0.15 + 1e-3);
      const overWater = !!a.river;
      if (!overWater && !pr.body.grounded) {
        // left the water's footprint in the air: wait for the landing
        pendingAir = { snap: b, join: false };
        continue;
      }
      pendingAir = { snap: b, join: join || (!!a.river && a.river === b.river && Math.abs(a.surfaceY - b.surfaceY) < MOVE.skimFollowSlope * MOVE.sprintSpeed * dt) };
      // (review: recorded ONCE, the moment the airborne loss is observed — not when the interval resolves, so a later
      // bank, return zone or timeout cannot erase it; a grounded transition is a real bank, not an airborne failure)
      if (pendingAir.join && !pr.body.grounded) airAtJoin++;
      continue;
    }
  }
  return out(entered ? 'timeout' : 'noEntry', `after ${maxTicks} ticks at ${where()}`);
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
      out.push({ name: `falls +${s} m, from the ${side > 0 ? 'east' : 'west'} bank`, from: { x: c.x + n.x * side * 4.9, z: c.z + n.z * side * 4.9 }, to: { x: c.x - n.x * side * 5.5, z: c.z - n.z * side * 5.5 } });
    }
  out.push(
    { name: "pond → river mouth (from the pond's east bank, up the mouth)", from: { x: 3, z: -42 }, to: { x: -2, z: -30 } },
    { name: 'pond, across the seam (S → N)', from: { x: 2, z: -42 }, to: { x: -7, z: -29 } },
    { name: 'pond, across the seam (W → E)', from: { x: -14, z: -37 }, to: { x: -4, z: -35.5 } },
  );
  return out;
}

/** The seam's positive controls (review B2): launches from the dry ground north of the mouth toward −Z, which cross
 *  from the pond onto the raised river ribbon (+0.140 m and +0.109 m on the authored seed-1 level). */
export function a2SeamControls(): WaterTrial[] {
  return [
    { name: 'seam control: (−2, −27.8) toward −Z', start: { x: -2, z: -27.8 }, from: { x: -2, z: -28.5 }, to: { x: -2, z: -33 } },
    { name: 'seam control: (−2.8, −23.75) toward −Z', start: { x: -2.8, z: -23.75 }, from: { x: -2.8, z: -26 }, to: { x: -2.8, z: -33.5 } },
  ];
}
