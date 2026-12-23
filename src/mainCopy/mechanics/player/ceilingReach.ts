// CEILING GORGE (lead request): can a ceiling make a wall run REQUIRED? A gap under a flat ceiling slab at clearance H
// above the take-off deck: the jump kit's reach (airReach's 400 scripts, run-ups 0 / 2 / 6 m) against the wall run's
// (wallReach's gorge, a runnable face along one side, top at the ceiling). Measurement only — no motor change.
import type { Action, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { MOVE } from '../shared/tuning';
import { airLevel, AIR_DECK, predict, scripts, type AirScript } from './airReach';
import { wallRun, type Jitter } from './jumpkit';
import { rig, type Rig } from './testkit';
import { level, W } from './wallReach';

const B = AIR_DECK;
const R = 0.35;
let ids = 48_000;
const slab = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id: ids++, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone' }) as Solid;

// ============================================================================================ 1. the jump kit alone
/** airReach's fixture (take-off deck top B, edge at z 0) with a ceiling slab at B + H from z −3 to G + 3 (40 m with no
 *  landing) — over the take-off deck's last 3 m, the whole gap and 3 m of the far deck. */
function ceilLevel(runUp: number, onto: 'solid' | 'none', rise: number, G: number, H: number) {
  const base = airLevel(runUp, onto, rise, G);
  return (l: Level) => {
    base(l);
    l.solids.push(slab(-4, B + H, -3, 4, B + H + 1, onto === 'none' ? 40 : G + 3));
  };
}
/** Fly one script under the ceiling (airReach.fly's driver); with a landing, success = standing on it beyond its edge. */
export function flyUnder(runUp: number, s: AirScript, onto: 'solid' | 'none', rise: number, G: number, H: number, record = false) {
  const r: Rig = rig({ x: 0, y: B, z: runUp > 0 ? -runUp : -R - 0.01 }, { yaw: s.yaw, level: ceilLevel(runUp, onto, rise, G, H) });
  const run: Action[] = runUp > 0 ? ['forward', 'sprint'] : ['forward'];
  const top = B + rise;
  const traj: { z: number; y: number }[] = [];
  let jt = -1;
  for (let i = 0; i < 600; i++) {
    const pressed: Action[] = [];
    if (jt < 0 && (runUp === 0 || r.p.pos.z + R >= -s.d)) {
      pressed.push('jump');
      jt = i;
    }
    if (jt >= 0) {
      if (s.dj !== null && i === jt + s.dj) pressed.push('jump');
      if (s.dash !== null && i === jt + s.dash) pressed.push('dodge');
    }
    const rising = !r.p.motor.grounded && r.p.vel.y > 0;
    const down: Action[] = [...run, ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    r.step({ yaw: s.yaw, down, pressed });
    if (r.p.motor.mode === 'ledgeHang') r.step({ yaw: s.yaw, down: ['forward'], pressed: ['jump'] });
    if (jt >= 0 && record) traj.push({ z: r.p.pos.z, y: r.p.pos.y });
    if (onto !== 'none' && r.p.pos.z > G + 0.1 && r.p.motor.grounded && Math.abs(r.p.pos.y - top) < 0.08) return { ok: true, traj };
    if (onto === 'none' ? r.p.pos.y < 0.3 : r.p.pos.y < Math.min(B, top) - 1.5) return { ok: false, traj };
    if (jt >= 0 && i > jt + 240) break;
  }
  return { ok: false, traj };
}
/** The largest gap `s` crosses under the ceiling, searched around `pred` (2 cm). */
function verifiedUnder(runUp: number, s: AirScript, rise: number, H: number, pred: number): number {
  const ok = (G: number) => G > 0.05 && flyUnder(runUp, s, 'solid', rise, G, H).ok;
  let lo = -1;
  let hi = pred + 0.3;
  if (ok(hi)) {
    lo = hi;
    hi = lo + 0.5;
    while (ok(hi) && hi < 40) {
      lo = hi;
      hi += 0.5;
    }
  } else {
    for (let g = pred; g > 0.05 && lo < 0; g -= 0.25) if (ok(g)) lo = g;
    if (lo < 0) return 0;
  }
  while (hi - lo > 0.02) {
    const m = (lo + hi) / 2;
    if (ok(m)) lo = m;
    else hi = m;
  }
  return lo;
}
export interface JumpUnder {
  /** The longest verified crossing (m, edge to edge) over every script and run-up. */
  max: number;
  /** The 90th-percentile script's PREDICTED crossing (screening, over every script and run-up). */
  p90: number;
  runUp: number;
  best: AirScript;
  /** Peak feet height above the take-off deck over every screened flight. */
  peak: number;
}
/** THE JUMP KIT ALONE under a ceiling at clearance H, onto a deck `rise` m up (or down). */
export function jumpUnder(H: number, rises: number[], runUps = [0, 2, 6]): Record<number, JumpUnder> {
  const screened = runUps.flatMap((u) => scripts(u).map((s) => ({ u, s, traj: flyUnder(u, s, 'none', 0, 0, H, true).traj })));
  const peak = Math.max(...screened.flatMap((f) => f.traj.map((p) => p.y - B)));
  const out: Record<number, JumpUnder> = {};
  for (const rise of rises) {
    const ranked = screened.map((f) => ({ ...f, p: predict(f.traj, rise, 'solid') })).sort((a, b) => b.p - a.p);
    const p90 = ranked[Math.floor(ranked.length * 0.1)].p;
    // (verified: the top 8 by the grab-inclusive prediction AND the top 8 by a landing-only one — under a low ceiling a
    //  predicted grab often cannot be mantled, so the grab ranking alone can miss the real landings)
    const land = (traj: { z: number; y: number }[]) => {
      let b = 0;
      for (const q of traj) if (q.y >= B + rise) b = Math.max(b, q.z + R);
      return b;
    };
    const byLand = screened.map((f) => ({ ...f, p: land(f.traj) })).sort((a, b) => b.p - a.p);
    let best = { g: 0, u: ranked[0].u, s: ranked[0].s };
    const seen = new Set<string>();
    for (const list of [ranked, byLand]) {
      let tried = 0;
      for (const { u, s, p } of list) {
        const key = `${u}/${s.dj}/${s.dash}/${s.d.toFixed(2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const g = verifiedUnder(u, s, rise, H, p);
        if (g > best.g) best = { g, u, s };
        if (++tried >= 8) break;
      }
    }
    out[rise] = { max: round(best.g), p90: round(p90), runUp: best.u, best: best.s, peak: round(peak) };
  }
  return out;
}

/** THE DENSE SEARCH: the double jump at EVERY tick 1–60 (and none), the air dash at EVERY tick 1–110 (and none), four
 *  take-off points (at the edge, 0.4 / 0.8 / 1.2 m into coyote time), the given run-ups — every flight screened over an
 *  open pit under the ceiling, the best 10 by landing and the best 10 by grab verified on the real fixture. */
export function denseJumpUnder(H: number, rise: number, runUps = [2, 6]): { max: number; runUp: number; best: AirScript; flights: number } {
  const all: { u: number; s: AirScript; land: number; grab: number }[] = [];
  const djs: (number | null)[] = [null, ...Array.from({ length: 60 }, (_, i) => i + 1)];
  const dashes: (number | null)[] = [null, ...Array.from({ length: 110 }, (_, i) => i + 1)];
  for (const u of runUps)
    for (const d of u > 0 ? [0, -0.4, -0.8, -1.2] : [0])
      for (const dj of djs)
        for (const dash of dashes) {
          const s: AirScript = { d, dj, dash, yaw: 0 };
          const traj = flyUnder(u, s, 'none', 0, 0, H, true).traj;
          let land = 0;
          for (const q of traj) if (q.y >= B + rise) land = Math.max(land, q.z + R);
          all.push({ u, s, land, grab: predict(traj, rise, 'solid') });
        }
  let best = { g: 0, u: all[0].u, s: all[0].s };
  for (const key of ['land', 'grab'] as const) {
    const list = all.slice().sort((a, b) => b[key] - a[key]).slice(0, 10);
    for (const f of list) {
      const g = verifiedUnder(f.u, f.s, rise, H, f[key]);
      if (g > best.g) best = { g, u: f.u, s: f.s };
    }
  }
  return { max: round(best.g), runUp: best.u, best: best.s, flights: all.length };
}

// ============================================================================================ 2. the wall run
export interface GorgeRun {
  crossed: boolean;
  ran: boolean;
  /** Ticks with the body overlapping a solid (must be 0). */
  embedded: number;
  /** The longest stretch (ticks) above the pit floor with the feet moving < 2 cm per tick (a wedge / stuck state). */
  stuckRun: number;
  /** Ticks in a wall slide or cling over the pit with < 1 m/s horizontal speed (a head-bonk into a cling). */
  slowAttached: number;
  /** Horizontal speed when the run ended (he left the face). */
  exitSpeed: number;
  /** He fell well into the pit (feet below −5 m: a miss ends in the pit — and the level's hazard return — not hung up). */
  reachedFloor: boolean;
  mode: string;
  /** Where he ended, and the first ground he stood on after the wall (null: none). */
  ended: { x: number; y: number; z: number };
  firstGround: { x: number; y: number; z: number } | null;
}
/** wallReach's gorge (approach deck top 0 ending at z 0, a runnable face x = 1 along z −2 … G + 4, far deck from z = G at
 *  `rel`, pit floor −30) with a ceiling at H from z −3 to G + 3 over the whole width, the face's top at the ceiling. */
export function ceilingGorge(G: number, H: number, entry: 'sprint' | 'run' | 'jump', full: boolean, rel = 0, j?: Jitter, ceiling = true, aimZ = G + 8): GorgeRun {
  const solids = [W(-12, -40, -20, 1, 0, 0, { material: 'stone' }), W(1, -40, -2, 1.6, ceiling ? H : 10, G + 4), W(-12, -40, G, 1, rel, G + 30, { material: 'stone' })];
  if (ceiling) solids.push(W(-12, H, -3, 1.6, H + 1, G + 3, { material: 'stone' }));
  const r = rig({ x: 1 - 3.5, y: 0, z: -0.5 - 6.06 }, { level: level(solids, -30) });
  // per-tick watch (the driver steps the sim; afterStep is the rig's own hook)
  let embedded = 0;
  let stuck = 0;
  let stuckRun = 0;
  let slowAttached = 0;
  let exitSpeed = 0;
  let wasAttached = false;
  let reachedFloor = false;
  let prev = { ...r.p.pos };
  const sim = r.sim as unknown as { step: (...a: unknown[]) => void };
  const step0 = sim.step.bind(r.sim);
  sim.step = (...a: unknown[]) => {
    step0(...a);
    const p = r.p.pos;
    if (!r.sim.physics.isFree(r.p.bounds())) embedded++;
    const moved = Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
    const overPit = p.z > 0.4 && p.z < G - 0.4 && p.y > -29.9;
    if (overPit && moved < 0.02) stuckRun = Math.max(stuckRun, ++stuck);
    else stuck = 0;
    const m: string = r.p.motor.mode;
    const attached = m === 'wallRun' || m === 'wallSlide';
    if (overPit && m === 'wallSlide' && Math.hypot(r.p.vel.x, r.p.vel.z) < 1) slowAttached++;
    if (wasAttached && !attached && m !== 'wallRun') exitSpeed = Math.max(exitSpeed, Math.hypot(r.p.vel.x, r.p.vel.z));
    wasAttached = m === 'wallRun';
    if (p.y < -5) reachedFloor = true;
    prev = { ...p };
  };
  const res = wallRun(r.sim, r.p, { wall: { from: { x: 1, z: -2 }, to: { x: 1, z: G + 4 } }, entry, exit: 'jumpOff', target: { x: -1, z: aimZ }, double: full, dash: full, aimAlong: 1.5, jitter: j, maxTicks: 900 });
  const crossed = !!res.firstGround && res.firstGround.z >= G - 1e-6 && Math.abs(res.firstGround.y - rel) < 0.1;
  // (a miss: let him finish falling)
  if (!crossed) for (let i = 0; i < 240 && !reachedFloor; i++) r.step({ yaw: 0 });
  const e = r.p.pos;
  return { crossed, ran: res.ran, embedded, stuckRun, slowAttached, exitSpeed: round(exitSpeed), reachedFloor, mode: r.p.motor.mode, ended: { x: round(e.x), y: round(e.y), z: round(e.z) }, firstGround: res.firstGround ? { x: round(res.firstGround.x), y: round(res.firstGround.y), z: round(res.firstGround.z) } : null };
}
export const JW = (s: number): Jitter => ({ ticks: 3, yaw: 0.1, seed: s });
/** The largest gap crossed (no jitter): a SCAN every 0.5 m from 2 to 35 m (under a ceiling crossing is not monotonic in
 *  the gap — a short gap can fail where a longer one crosses), the last crossing refined to 5 cm; `holes` lists the
 *  shorter scanned gaps that fail. The comfortable gap: ≥ 24 of 30 jittered tries (± 3 ticks, ± 0.1 rad), in 0.25 m
 *  steps down from the max — wallReachTable's definition. */
export function gorgeReach(H: number, entry: 'sprint' | 'run' | 'jump', full: boolean, rel: number, comfort = true) {
  const ok = (G: number) => ceilingGorge(G, H, entry, full, rel).crossed;
  const scan: [number, boolean][] = [];
  for (let G = 2; G <= 35 + 1e-9; G += 0.5) scan.push([G, ok(G)]);
  const good = scan.filter(([, c]) => c).map(([G]) => G);
  if (!good.length) return { max: 0, comfortable: 0, holes: [] as number[] };
  let lo = Math.max(...good);
  let hi = lo + 0.5;
  while (hi - lo > 0.05) {
    const m = (lo + hi) / 2;
    if (ok(m)) lo = m;
    else hi = m;
  }
  const max = round(lo);
  const holes = scan.filter(([G, c]) => !c && G < max).map(([G]) => G);
  if (!comfort) return { max, comfortable: max, holes };
  let G = Math.floor(max * 4) / 4;
  const count = (g: number) => Array.from({ length: 30 }, (_, s) => ceilingGorge(g, H, entry, full, rel, JW(s)).crossed).filter(Boolean).length;
  while (G > 2 && count(G) < 24) G -= 0.25;
  return { max, comfortable: G > 2 ? G : 0, holes };
}
/** Of 100 jittered entries at an 8 m gap, how many fail to start the run. */
export function attachFails(H: number, entry: 'sprint' | 'run' | 'jump'): number {
  let n = 0;
  for (let s = 0; s < 100; s++) if (!ceilingGorge(8, H, entry, false, 0, JW(s)).ran) n++;
  return n;
}
/** A MISS (the far deck out of reach): over every entry, jittered, the worst wedge / stuck / slow-cling / embed. */
export function missWatch(H: number) {
  let worst = { embedded: 0, stuckRun: 0, slowAttached: 0, notFloor: 0, minExit: Infinity, n: 0 };
  for (const entry of ['sprint', 'run', 'jump'] as const)
    for (const full of [false, true])
      for (let s = 0; s < 10; s++) {
        const g = ceilingGorge(38, H, entry, full, 0, JW(s), true, 22); // (aimed as for a 14 m gap: the deck at 38 m is out of reach)
        if (!g.ran) continue;
        worst = {
          embedded: Math.max(worst.embedded, g.embedded),
          stuckRun: Math.max(worst.stuckRun, g.stuckRun),
          slowAttached: Math.max(worst.slowAttached, g.slowAttached),
          notFloor: worst.notFloor + (g.reachedFloor ? 0 : 1),
          minExit: Math.min(worst.minExit, g.exitSpeed),
          n: worst.n + 1,
        };
      }
  return { ...worst, minExit: worst.n ? round(worst.minExit) : 0 };
}
const round = (x: number) => Math.round(x * 100) / 100;
export const CEILING_H = [2.2, 2.4, 2.6, 2.8, 3.0, 3.3, 3.7];
export { MOVE };
