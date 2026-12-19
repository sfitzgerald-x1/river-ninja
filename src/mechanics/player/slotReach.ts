// SLOT CANYON (lead request): two parallel vertical faces `w` apart over a long pit — can CHAINED wall runs (run A, kick
// across, run B, kick back, …) cross a pit no jump can, comfortably? Measurement only — no motor change.
// Geometry (x across, z along): face A x 1 … 1.6 (he runs on its −x side) from z −2 to G + 2 (the 2 m lead-in and
// run-out); face B x 1 − w − 0.6 … 1 − w from z 0 to G + 2; both 10 m tall above the deck. The approach deck (top 0)
// ends at z 0; the far deck (top `rel`) starts at z = G; the pit floor is far below (the level's hazard return).
import type { Action, Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { MOVE } from '../shared/tuning';
import { rig, type Rig } from './testkit';
import { level, W } from './wallReach';

const R = 0.35;
const DT = 1 / 60;

export interface SlotScript {
  entry: 'sprint' | 'jump';
  /** Seconds into run i (i = 0 … exchanges − 1) at which he kicks across to the other face. */
  kicks: number[];
  /** Heading after a kick, radians off the run line toward the other face. */
  across: number;
  /** The last run: ride it out (null) or kick away at this many seconds into it. */
  finalKick: number | null;
  /** True: an UNLIMITED chain — every run after the listed kicks kicks again at `finalKick` (default false: exactly
   *  kicks.length exchanges; a further run is a failure). */
  chain?: boolean;
  /** After leaving the last run: the double jump / air dash this many ticks later (null: not used). */
  dj: number | null;
  dash: number | null;
  /** Jitter: ± ticks on every press (seeded), ± radians on the approach and across headings. */
  jitter?: { ticks: number; yaw: number; seed: number };
}
export interface SlotRun {
  /** Seconds on the wall, metres along it, mean along-speed, feet at its start / lowest / highest. */
  time: number;
  length: number;
  speed: number;
  y0: number;
  yMin: number;
  yMax: number;
}
export interface SlotResult {
  /** Stood on the far deck (z ≥ G, feet at its top) — with exactly the listed exchanges unless `chain`. */
  crossed: boolean;
  /** A run beyond kicks.length + 1 started (not allowed unless `chain`). */
  extraRun: boolean;
  /** Runs he actually made (a missed attach ends the chain). */
  runs: SlotRun[];
  /** Highest feet above the entry deck over the whole attempt. */
  maxY: number;
  /** Feet / z every tick from the first run on (for screening). */
  traj: { z: number; y: number }[];
  /** Miss watch: ticks overlapping a solid; the longest stretch over the pit with the feet moving < 2 cm per tick;
   *  ticks in a wall slide over the pit with < 1 m/s horizontal speed; fell well into the pit (feet < −5). */
  embedded: number;
  stuckRun: number;
  slowSlide: number;
  fell: boolean;
  firstGround: { x: number; y: number; z: number } | null;
}

let ids = 49_000;
const S = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ ...W(x0, y0, z0, x1, y1, z1, { material: 'stone' }), id: ids++ });

/** The slot fixture: G = Infinity → no far deck (an open pit, for screening). */
export function slotSolids(w: number, G: number, rel: number, faceTop = 10): Solid[] {
  const L = Number.isFinite(G) ? G + 2 : 80;
  const out = [S(-12, -40, -20, 1, 0, 0), S(1, -40, -2, 1.6, faceTop, L), S(1 - w - 0.6, -40, 0, 1 - w, faceTop, L)];
  if (Number.isFinite(G)) out.push(S(-12, -40, G, 1, rel, G + 30));
  return out;
}

/** Drive one chained attempt. `exchanges` = scr.kicks.length (runs = exchanges + 1). */
export function slotRun(w: number, G: number, rel: number, scr: SlotScript, opts: { record?: boolean; noWalls?: boolean } = {}): SlotResult {
  const r: Rig = rig({ x: 1 - 3.5, y: 0, z: -0.5 - 6.06 }, { level: level(slotSolids(w, G, rel), -30) });
  const p = r.p;
  const rng = new Rng(scr.jitter?.seed ?? 1);
  const jt = () => (scr.jitter ? Math.round(rng.range(-scr.jitter.ticks, scr.jitter.ticks)) : 0);
  const jy = () => (scr.jitter ? rng.range(-scr.jitter.yaw, scr.jitter.yaw) : 0);
  const aim = { x: 1, z: -0.5 };
  const approachYaw = Math.atan2(aim.x - p.pos.x, aim.z - p.pos.z) + jy();
  const a = Math.abs(Math.asin(Math.sin(approachYaw)));
  const kickT = scr.kicks.map((k) => Math.max(1, Math.round(k / DT) + jt()));
  const finalT = scr.finalKick === null ? null : Math.max(1, Math.round(scr.finalKick / DT) + jt());
  const djT = scr.dj === null ? null : Math.max(1, scr.dj + jt());
  const dashT = scr.dash === null ? null : Math.max(1, scr.dash + jt());
  const acrossJ = scr.across + jy();
  const jumpAt = jt() * 0.05;
  const runs: SlotRun[] = [];
  const traj: { z: number; y: number }[] = [];
  let jumped = false;
  let runIdx = -1; // index of the run in progress / last run
  let onRun = false;
  let runStart = 0;
  let z0 = 0;
  let cur: SlotRun | null = null;
  let kicked = false; // kicked off the current run
  let left = -1; // tick he left the LAST run (the exit)
  let side = 0; // 0: face A (x ≈ 1, push −x), 1: face B
  let maxY = p.pos.y;
  let embedded = 0;
  let stuck = 0;
  let stuckRun = 0;
  let slowSlide = 0;
  let fell = false;
  let firstGround: SlotResult['firstGround'] = null;
  let extraRun = false;
  let cutAt = 0;
  let prev = { ...p.pos };
  const exchanges = scr.kicks.length;
  for (let i = 0; i < 900; i++) {
    const m = p.motor;
    const pressed: Action[] = [];
    const wall = m.mode === 'wallRun';
    if (!jumped && scr.entry === 'jump' && m.grounded && 1 - p.pos.x <= R + 1.2 * Math.sin(a) + 0.2 + jumpAt) {
      pressed.push('jump');
      jumped = true;
    }
    if (wall && !onRun) {
      // a new run starts
      onRun = true;
      runIdx++;
      if (runIdx > exchanges && !scr.chain && !extraRun) {
        extraRun = true;
        cutAt = traj.length;
      }
      runStart = i;
      z0 = p.pos.z;
      side = p.pos.x > 1 - w / 2 ? 0 : 1;
      cur = { time: 0, length: 0, speed: 0, y0: p.pos.y, yMin: p.pos.y, yMax: p.pos.y };
      kicked = false;
    }
    if (onRun && cur) {
      cur.yMin = Math.min(cur.yMin, p.pos.y);
      cur.yMax = Math.max(cur.yMax, p.pos.y);
    }
    if (onRun && wall && !kicked) {
      const t = i - runStart;
      const want = runIdx < exchanges ? kickT[runIdx] : runIdx === exchanges || scr.chain ? finalT : null;
      if (want !== null && want !== undefined && t >= want) {
        pressed.push('jump');
        kicked = true;
      }
    }
    if (onRun && !wall) {
      onRun = false;
      if (cur) {
        cur.time = (i - runStart) * DT;
        cur.length = p.pos.z - z0;
        cur.speed = cur.time > 0 ? cur.length / cur.time : 0;
        runs.push(cur);
        cur = null;
      }
      if (runIdx >= exchanges) left = i; // left the last run: the exit
    }
    if (left >= 0) {
      if (djT !== null && i === left + djT) pressed.push('jump');
      if (dashT !== null && i === left + dashT) pressed.push('dodge');
    }
    // heading: the approach; along +z on a run; after a kick toward the other face (across); after the last run forward
    // (gently toward the slot's centre)
    let yaw: number;
    if (runIdx < 0) yaw = approachYaw;
    else if (onRun && !kicked) yaw = 0;
    else if (runIdx < exchanges && (kicked || !onRun)) {
      // toward the other face: face A at x 1 (+x), face B at x 1 − w (−x)
      const toward = side === 0 ? -1 : 1;
      yaw = Math.atan2(toward * Math.sin(acrossJ), Math.cos(acrossJ));
    } else {
      const cx = 1 - w / 2;
      yaw = Math.atan2(Math.max(-0.3, Math.min(0.3, (cx - p.pos.x) * 0.5)), 1);
    }
    const rising = !m.grounded && p.vel.y > 0 && !wall && runIdx < 0;
    const down: Action[] = ['forward', 'sprint', ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    r.step({ yaw, down, pressed });
    if (p.motor.mode === 'ledgeHang') r.step({ yaw, down: ['forward'], pressed: ['jump'] });
    const q = p.pos;
    maxY = Math.max(maxY, q.y);
    if (opts.record && runIdx >= 0) traj.push({ z: q.z, y: q.y });
    if (!r.sim.physics.isFree(p.bounds())) embedded++;
    const overPit = q.z > 0.4 && q.z < (Number.isFinite(G) ? G - 0.4 : 1e9) && q.y > -29.9;
    const moved = Math.hypot(q.x - prev.x, q.y - prev.y, q.z - prev.z);
    if (overPit && moved < 0.02) stuckRun = Math.max(stuckRun, ++stuck);
    else stuck = 0;
    if (overPit && p.motor.mode === 'wallSlide' && Math.hypot(p.vel.x, p.vel.z) < 1) slowSlide++;
    if (q.y < -5) fell = true;
    prev = { ...q };
    if (runIdx >= 0 && !onRun && p.motor.grounded && p.motor.mode === 'ground') {
      firstGround = { x: q.x, y: q.y, z: q.z };
      break;
    }
    if (q.y < -12 || (runIdx < 0 && i > 240)) break;
  }
  const crossed = !extraRun && !!firstGround && Number.isFinite(G) && firstGround.z >= G - 1e-6 && Math.abs(firstGround.y - rel) < 0.1;
  // (screening: a trajectory that used an extra run is not a k-exchange crossing — cut it at the extra run)
  return { crossed, extraRun, runs, maxY, traj: extraRun ? traj.slice(0, cutAt) : traj, embedded, stuckRun, slowSlide, fell, firstGround };
}

/** A recorded open-pit trajectory → the far-deck gap it could cross onto a deck `rel` up (landing: feet at or above the
 *  top with the front past the edge; grab: the top within hand reach). Decided later on the real fixture. */
export function predictSlot(traj: { z: number; y: number }[], rel: number, grab: boolean): number {
  let best = 0;
  for (const q of traj) if (q.y >= rel - (grab ? 2.15 : 0)) best = Math.max(best, q.z + R);
  return best;
}

/** The largest G the script crosses (bisect around the prediction, 2 cm). */
export function verifySlot(w: number, rel: number, scr: SlotScript, pred: number): number {
  const ok = (G: number) => G > 0.5 && slotRun(w, G, rel, scr).crossed;
  let lo = -1;
  let hi = pred + 0.3;
  if (ok(hi)) {
    lo = hi;
    hi = lo + 0.5;
    while (ok(hi) && hi < 80) {
      lo = hi;
      hi += 0.5;
    }
  } else {
    for (let g = pred; g > 1 && lo < 0; g -= 0.5) if (ok(g)) lo = g;
    if (lo < 0) return 0;
  }
  while (hi - lo > 0.02) {
    const m = (lo + hi) / 2;
    if (ok(m)) lo = m;
    else hi = m;
  }
  return Math.round(lo * 100) / 100;
}

/** Comfortable: the largest G (0.25 m steps down from `max`) that ≥ 24 of 30 jittered copies cross (± 3 ticks, ± 0.1 rad). */
export function comfortSlot(w: number, rel: number, scr: SlotScript, max: number): number {
  const count = (G: number) => Array.from({ length: 30 }, (_, s) => slotRun(w, G, rel, { ...scr, jitter: { ticks: 3, yaw: 0.1, seed: 101 + s } }).crossed).filter(Boolean).length;
  let G = Math.floor(max * 4) / 4;
  while (G > 1 && count(G) < 24) G -= 0.25;
  return G > 1 ? G : 0;
}

const KICKS = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95];
const ACROSS = [(30 * Math.PI) / 180, (45 * Math.PI) / 180, (60 * Math.PI) / 180];
const FINALS: (number | null)[] = [null, 0.2, 0.4, 0.6, 0.8];
function* combos(k: number): Generator<number[]> {
  if (k === 0) {
    yield [];
    return;
  }
  for (const head of KICKS) for (const rest of combos(k - 1)) yield [head, ...rest];
}
/** Every chained script with `k` exchanges (no double jump / dash): kick times per run × across angle × final exit. */
export function chainScripts(k: number, entry: 'sprint' | 'jump'): SlotScript[] {
  const out: SlotScript[] = [];
  for (const kicks of combos(k)) for (const across of ACROSS) for (const finalKick of FINALS) out.push({ entry, kicks, across, finalKick, dj: null, dash: null });
  return out;
}
/** UNLIMITED chains: the same kick time on every run, every across angle (no exit: he chains until the motor stops him). */
export function unlimitedScripts(entry: 'sprint' | 'jump'): SlotScript[] {
  const out: SlotScript[] = [];
  for (const t of KICKS) for (const across of ACROSS) out.push({ entry, kicks: [], across, finalKick: t, dj: null, dash: null, chain: true });
  return out;
}

export interface SlotCell {
  max: number;
  comfortable: number;
  best: SlotScript;
  /** For the best script on an open pit: the runs (time, length, speed, heights) and the highest feet. */
  runs: SlotRun[];
  maxY: number;
}
/** Screen scripts on an open pit (shared by every far-deck height). */
export function screenSlot(w: number, list: SlotScript[]) {
  return list.map((s) => ({ s, res: slotRun(w, Infinity, 0, s, { record: true }) }));
}
/** From a screening: verify the best by landing and by grab (`top` each), comfort the best. */
export function measureChain(w: number, rel: number, screened: ReturnType<typeof screenSlot>, top = 6, comfort = true): SlotCell {
  let best = { g: 0, s: screened[0].s, res: screened[0].res };
  const seen = new Set<SlotScript>();
  for (const grab of [false, true]) {
    const ranked = screened.map((f) => ({ ...f, p: predictSlot(f.res.traj, rel, grab) })).sort((a, b) => b.p - a.p);
    for (const f of ranked.slice(0, top)) {
      if (seen.has(f.s)) continue;
      seen.add(f.s);
      const g = verifySlot(w, rel, f.s, f.p);
      if (g > best.g) best = { g, s: f.s, res: f.res };
    }
  }
  const comfortable = comfort && best.g > 0 ? comfortSlot(w, rel, best.s, best.g) : best.g;
  return { max: best.g, comfortable, best: best.s, runs: best.res.runs, maxY: Math.round(best.res.maxY * 100) / 100 };
}
/** The miss watch over a screening (every open-pit attempt is a miss): worst embed / stuck / slow slide, and how many
 *  did not fall well into the pit. */
export function missOf(screened: ReturnType<typeof screenSlot>) {
  let embedded = 0;
  let stuckRun = 0;
  let slowSlide = 0;
  let notFell = 0;
  for (const { res } of screened) {
    embedded = Math.max(embedded, res.embedded);
    stuckRun = Math.max(stuckRun, res.stuckRun);
    slowSlide = Math.max(slowSlide, res.slowSlide);
    if (!res.fell) notFell++;
  }
  return { n: screened.length, embedded, stuckRun, slowSlide, notFell };
}
/** The chains' best scripts with the double jump and dash added at the end (a recovery): dj × dash grid. */
export function withKit(list: SlotScript[]): SlotScript[] {
  const out: SlotScript[] = [];
  for (const s of list) for (const dj of [6, 14, 22, 30, 38, 46, 54]) for (const dash of [10, 20, 30, 40, 50, 60, 70, 80, 90]) out.push({ ...s, dj, dash });
  return out;
}

// ============================================================================================ the competitors
/** THE JUMP KIT ALONE inside the slot (the faces there, never touched): from the slot's centre line, run-up `runUp`,
 *  take-off `d` before / after the edge, the double jump and dash at the given ticks. */
export function flySlot(w: number, G: number, rel: number, runUp: number, d: number, dj: number | null, dash: number | null, record = false) {
  const cx = 1 - w / 2;
  const r: Rig = rig({ x: cx, y: 0, z: -runUp }, { yaw: 0, level: level(slotSolids(w, G, rel), -30) });
  const p = r.p;
  const traj: { z: number; y: number }[] = [];
  let jt = -1;
  for (let i = 0; i < 600; i++) {
    const pressed: Action[] = [];
    if (jt < 0 && p.pos.z + R >= -d) {
      pressed.push('jump');
      jt = i;
    }
    if (jt >= 0) {
      if (dj !== null && i === jt + dj) pressed.push('jump');
      if (dash !== null && i === jt + dash) pressed.push('dodge');
    }
    const rising = !p.motor.grounded && p.vel.y > 0;
    const down: Action[] = ['forward', 'sprint', ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    r.step({ yaw: Math.atan2((cx - p.pos.x) * 0.3, 1), down, pressed });
    if (p.motor.mode === 'ledgeHang') r.step({ yaw: 0, down: ['forward'], pressed: ['jump'] });
    if (record && jt >= 0) traj.push({ z: p.pos.z, y: p.pos.y });
    if (Number.isFinite(G) && p.pos.z > G + 0.1 && p.motor.grounded && Math.abs(p.pos.y - rel) < 0.08) return { ok: true, traj, touched: false };
    if (p.pos.y < -3) break;
    if (jt >= 0 && i > jt + 240) break;
  }
  return { ok: false, traj, touched: false };
}
/** The dense jump-kit search in the slot: double jump at every tick 1–60 (and none), dash at every tick 1–110 (and
 *  none), take-off at the edge / 0.4 / 0.8 / 1.2 m into coyote time, run-ups 2 and 6 m; the best 10 by landing and by
 *  grab verified (per far-deck height). */
export function denseJumpSlot(w: number, rels: number[]) {
  const all: { u: number; d: number; dj: number | null; dash: number | null; traj: { z: number; y: number }[] }[] = [];
  const djs: (number | null)[] = [null, ...Array.from({ length: 60 }, (_, i) => i + 1)];
  const dashes: (number | null)[] = [null, ...Array.from({ length: 110 }, (_, i) => i + 1)];
  for (const u of [2, 6]) for (const d of [0, -0.4, -0.8, -1.2]) for (const dj of djs) for (const dash of dashes) all.push({ u, d, dj, dash, traj: flySlot(w, Infinity, 0, u, d, dj, dash, true).traj });
  const out: Record<number, { max: number; best: { u: number; d: number; dj: number | null; dash: number | null } }> = {};
  for (const rel of rels) {
    let best = { g: 0, f: all[0] };
    for (const grab of [false, true]) {
      const ranked = all.map((f) => ({ f, p: predictSlot(f.traj, rel, grab) })).sort((a, b) => b.p - a.p).slice(0, 10);
      for (const { f, p } of ranked) {
        const ok = (G: number) => G > 0.5 && flySlot(w, G, rel, f.u, f.d, f.dj, f.dash).ok;
        let lo = -1;
        let hi = p + 0.3;
        if (ok(hi)) {
          lo = hi;
          hi += 0.5;
          while (ok(hi) && hi < 60) {
            lo = hi;
            hi += 0.5;
          }
        } else for (let g = p; g > 1 && lo < 0; g -= 0.25) if (ok(g)) lo = g;
        if (lo < 0) continue;
        while (hi - lo > 0.02) {
          const m = (lo + hi) / 2;
          if (ok(m)) lo = m;
          else hi = m;
        }
        if (lo > best.g) best = { g: lo, f };
      }
    }
    out[rel] = { max: Math.round(best.g * 100) / 100, best: { u: best.f.u, d: best.f.d, dj: best.f.dj, dash: best.f.dash } };
  }
  return { flights: all.length, cells: out };
}
/** THE ONE-WALL BRIDGE + the full kit in the slot (the "cheat"): ONE run on face A (no exchange), out by riding it or a
 *  kick at 0.2 … 0.9 s, then the double jump and the dash every 2 ticks (1 … 59 / 1 … 109, and none) — screened, the
 *  best 10 refined to every tick (± 2) and verified. */
export function denseBridgeSlot(w: number, rels: number[]) {
  const list: SlotScript[] = [];
  const djs: (number | null)[] = [null, ...Array.from({ length: 30 }, (_, i) => 1 + 2 * i)];
  const dashes: (number | null)[] = [null, ...Array.from({ length: 55 }, (_, i) => 1 + 2 * i)];
  for (const entry of ['sprint', 'jump'] as const)
    for (const finalKick of [null, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9])
      for (const dj of djs) for (const dash of dashes) list.push({ entry, kicks: [], across: 0, finalKick, dj, dash });
  const screened = screenSlot(w, list);
  const out: Record<number, SlotCell> = {};
  for (const rel of rels) {
    const top = [false, true].flatMap((grab) => screened.map((f) => ({ ...f, p: predictSlot(f.res.traj, rel, grab) })).sort((a, b) => b.p - a.p).slice(0, 10));
    // refine: every tick ± 2 around each top script's dj / dash
    const refine: SlotScript[] = [];
    for (const { s } of top)
      for (let a = -2; a <= 2; a++)
        for (let b = -2; b <= 2; b++) refine.push({ ...s, dj: s.dj === null ? null : Math.max(1, s.dj + a), dash: s.dash === null ? null : Math.max(1, s.dash + b) });
    out[rel] = measureChain(w, rel, screenSlot(w, refine), 10, false);
  }
  return { scripts: list.length, cells: out };
}

/** How forgiving each kick is: for kick i, the tick offsets (−12 … +12) that still cross G with the others unchanged. */
export function kickWindows(w: number, rel: number, scr: SlotScript, G: number): { kick: number; window: number[] }[] {
  const out: { kick: number; window: number[] }[] = [];
  for (let i = 0; i < scr.kicks.length; i++) {
    const ok: number[] = [];
    for (let d = -12; d <= 12; d++) {
      const kicks = scr.kicks.slice();
      kicks[i] = Math.max(DT, kicks[i] + d * DT);
      if (slotRun(w, G, rel, { ...scr, kicks }).crossed) ok.push(d);
    }
    out.push({ kick: i, window: ok });
  }
  return out;
}
export { MOVE };
