// SLOT CANYON WITH PHASE (lead request, leg 4): the same slot (slotReach.slotSolids) with free Phase steps in the kit —
// two air steps per airborne period, 6 m each, refilled by what restores the air dash (a wall run among them). Driven
// through a stand-in combat module that sends `phaseStep` on the ticks asked (the motor's own gates apply: a step is
// refused during a wall run — 'state' — so he steps only once off the face). Measurement only — no motor change.
import type { Action } from '../../core/contract';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { predictSlot, slotSolids } from './slotReach';
import { rig, type Rig } from './testkit';
import { level } from './wallReach';

const R = 0.35;
const DT = 1 / 60;

function stepper() {
  let req: { x: number; z: number } | null = null;
  const combat = {
    update: () => {
      const d = req ? ({ ...FREE, phaseStep: req } as MotorDirective) : FREE;
      req = null;
      return d;
    },
    interrupt: () => {},
    hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
  } as unknown as PlayerCombatModule;
  return { combat, step: (yaw: number) => (req = { x: Math.sin(yaw), z: Math.cos(yaw) }) };
}

export interface PhaseScript {
  /** 'none': the jump kit alone from the slot's centre line (run-up 2 m, take-off `d` before the edge); 'sprint' / 'jump':
   *  a run on face A first (a one-wall bridge, or the first run of a chain). */
  entry: 'none' | 'sprint' | 'jump';
  d?: number;
  /** Kicks across (seconds into each run) — a kick chain; and/or `stepRuns` chained runs reached by a Phase STEP across
   *  instead of a kick (ride each run out, then step toward the other face `stepAt` ticks after leaving it). */
  kicks: number[];
  stepRuns?: number;
  stepAt?: number;
  /** Radians off the run line toward the other face (kicks and cross steps). */
  across: number;
  /** After the last run (or the jump, for 'none'): ticks of the double jump, the dash and the forward Phase steps. */
  dj: number | null;
  dash: number | null;
  steps: number[];
}
export interface PhaseResult {
  crossed: boolean;
  runs: number;
  extraRun: boolean;
  traj: { z: number; y: number }[];
  maxY: number;
  stepsApplied: number;
}

/** One attempt in the slot (G = Infinity: an open pit, for screening). */
export function phaseRun(w: number, G: number, rel: number, scr: PhaseScript, record = false): PhaseResult {
  const st = stepper();
  const cx = 1 - w / 2;
  const start = scr.entry === 'none' ? { x: cx, y: 0, z: -2 } : { x: 1 - 3.5, y: 0, z: -0.5 - 6.06 };
  const r: Rig = rig(start, { yaw: 0, combat: st.combat, level: level(slotSolids(w, G, rel), -30) });
  const p = r.p;
  const approachYaw = scr.entry === 'none' ? 0 : Math.atan2(1 - p.pos.x, -0.5 - p.pos.z);
  const a = Math.abs(Math.asin(Math.sin(approachYaw)));
  const exchanges = scr.kicks.length + (scr.stepRuns ?? 0);
  const traj: { z: number; y: number }[] = [];
  let jumped = false;
  let jt = -1; // 'none': the jump tick
  let idx = -1;
  let onRun = false;
  let runStart = 0;
  let kicked = false;
  let left = -1; // left the LAST run (or the jump for 'none')
  let leftRun = -1; // left the current run (for a cross step)
  let side = 0;
  let extraRun = false;
  let maxY = p.pos.y;
  let stepsApplied = 0;
  let crossStepDone = false;
  let firstGround: { y: number; z: number } | null = null;
  for (let i = 0; i < 900; i++) {
    const m = p.motor;
    const wall = m.mode === 'wallRun';
    const pressed: Action[] = [];
    if (scr.entry === 'none') {
      if (jt < 0 && p.pos.z + R >= -(scr.d ?? 0)) {
        pressed.push('jump');
        jt = i;
        left = i;
      }
    } else if (!jumped && scr.entry === 'jump' && m.grounded && 1 - p.pos.x <= R + 1.2 * Math.sin(a) + 0.2) {
      pressed.push('jump');
      jumped = true;
    }
    if (wall && !onRun) {
      onRun = true;
      idx++;
      if (idx > exchanges) extraRun = true;
      runStart = i;
      side = p.pos.x > cx ? 0 : 1;
      kicked = false;
      crossStepDone = false;
    }
    if (onRun && wall && !kicked && idx < scr.kicks.length && i - runStart >= Math.round(scr.kicks[idx] / DT)) {
      pressed.push('jump');
      kicked = true;
    }
    if (onRun && !wall) {
      onRun = false;
      leftRun = i;
      if (idx >= exchanges) left = i;
    }
    // a cross STEP (instead of a kick): off a run that is a step-exchange, `stepAt` ticks after leaving it
    const isStepExchange = idx >= scr.kicks.length && idx < exchanges;
    if (!onRun && isStepExchange && !crossStepDone && leftRun >= 0 && i - leftRun === (scr.stepAt ?? 2)) {
      const toward = side === 0 ? -1 : 1;
      st.step(Math.atan2(toward * Math.sin(scr.across), Math.cos(scr.across)));
      crossStepDone = true;
    }
    if (left >= 0) {
      if (scr.dj !== null && i === left + scr.dj) pressed.push('jump');
      if (scr.dash !== null && i === left + scr.dash) pressed.push('dodge');
      if (scr.steps.includes(i - left)) st.step(0);
    }
    let yaw: number;
    if (scr.entry === 'none') yaw = Math.atan2((cx - p.pos.x) * 0.3, 1);
    else if (idx < 0) yaw = approachYaw;
    else if (onRun && !kicked) yaw = 0;
    else if (idx < exchanges) {
      const toward = side === 0 ? -1 : 1;
      yaw = Math.atan2(toward * Math.sin(scr.across), Math.cos(scr.across));
    } else yaw = Math.atan2(Math.max(-0.3, Math.min(0.3, (cx - p.pos.x) * 0.5)), 1);
    const rising = !m.grounded && p.vel.y > 0 && !wall && (scr.entry === 'none' ? jt >= 0 : idx < 0);
    const down: Action[] = ['forward', 'sprint', ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    const z0 = p.pos.z;
    r.step({ yaw, down, pressed });
    if (Math.abs(p.pos.z - z0) > 1.5) stepsApplied++;
    if (p.motor.mode === 'ledgeHang') r.step({ yaw, down: ['forward'], pressed: ['jump'] });
    maxY = Math.max(maxY, p.pos.y);
    if (record && (scr.entry === 'none' ? jt >= 0 : idx >= 0)) traj.push({ z: p.pos.z, y: p.pos.y });
    if ((scr.entry === 'none' ? jt >= 0 && i > jt + 2 : idx >= 0 && !onRun) && p.motor.grounded && p.motor.mode === 'ground') {
      firstGround = { y: p.pos.y, z: p.pos.z };
      break;
    }
    if (p.pos.y < -12) break;
  }
  const crossed = !extraRun && !!firstGround && Number.isFinite(G) && firstGround.z + R >= G && Math.abs(firstGround.y - rel) < 0.1;
  return { crossed, runs: idx + 1, extraRun, traj, maxY, stepsApplied };
}

/** The largest G a script crosses (bisect around a prediction, 2 cm). */
export function verifyPhase(w: number, rel: number, scr: PhaseScript, pred: number): number {
  const ok = (G: number) => G > 0.5 && phaseRun(w, G, rel, scr).crossed;
  let lo = -1;
  let hi = pred + 0.3;
  if (ok(hi)) {
    lo = hi;
    hi += 0.5;
    while (ok(hi) && hi < 120) {
      lo = hi;
      hi += 0.5;
    }
  } else for (let g = pred; g > 1 && lo < 0; g -= 0.5) if (ok(g)) lo = g;
  if (lo < 0) return 0;
  while (hi - lo > 0.02) {
    const m = (lo + hi) / 2;
    if (ok(m)) lo = m;
    else hi = m;
  }
  return Math.round(lo * 100) / 100;
}
/** Screen a list on an open pit, verify the best `top` by landing and by grab. */
export function bestPhase(w: number, rel: number, list: PhaseScript[], top = 8) {
  const screened = list.map((s) => ({ s, res: phaseRun(w, Infinity, rel, s, true) }));
  let best = { g: 0, s: list[0], runs: 0, maxY: 0 };
  const seen = new Set<PhaseScript>();
  for (const grab of [false, true]) {
    const ranked = screened.map((f) => ({ ...f, p: predictSlot(f.res.traj, rel, grab) })).sort((a, b) => b.p - a.p);
    for (const f of ranked.slice(0, top)) {
      if (seen.has(f.s)) continue;
      seen.add(f.s);
      const g = verifyPhase(w, rel, f.s, f.p);
      if (g > best.g) best = { g, s: f.s, runs: f.res.runs, maxY: f.res.maxY };
    }
  }
  return { max: best.g, best: best.s, runs: best.runs, maxY: Math.round(best.maxY * 100) / 100, screened: screened.length };
}
/** Comfortable: ≥ 24 of 30 jittered copies (± 3 ticks on every press, ± 0.1 rad across) cross, 0.25 m steps from max. */
export function comfortPhase(w: number, rel: number, scr: PhaseScript, max: number): number {
  let seed = 1;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const jit = (s: PhaseScript): PhaseScript => {
    const t = (x: number) => Math.max(1, x + Math.round(rnd() * 6 - 3));
    return { ...s, kicks: s.kicks.map((k) => Math.max(DT, k + Math.round(rnd() * 6 - 3) * DT)), stepAt: s.stepAt === undefined ? undefined : t(s.stepAt), across: s.across + (rnd() * 0.2 - 0.1), dj: s.dj === null ? null : t(s.dj), dash: s.dash === null ? null : t(s.dash), steps: s.steps.map(t) };
  };
  const copies = Array.from({ length: 30 }, () => jit(scr));
  const count = (G: number) => copies.filter((c) => phaseRun(w, G, rel, c).crossed).length;
  let G = Math.floor(max * 4) / 4;
  while (G > 1 && count(G) < 24) G -= 0.25;
  return G > 1 ? G : 0;
}

const STEP_TICKS = [3, 12, 21, 30, 39, 48, 57, 66, 75, 84];
function stepPairs(): number[][] {
  const out: number[][] = [[]];
  for (const a of STEP_TICKS) out.push([a]);
  for (const a of STEP_TICKS) for (const b of STEP_TICKS) if (b >= a + 30) out.push([a, b]); // (the 0.5 s lockout)
  return out;
}
/** THE JUMP KIT + PHASE alone down the slot (no wall): take-off × double jump × dash × forward steps. */
export function jumpPhaseScripts(): PhaseScript[] {
  const out: PhaseScript[] = [];
  for (const d of [0, -0.8, -1.2])
    for (const dj of [null, 20, 36, 52])
      for (const dash of [null, 20, 40, 60, 80, 100])
        for (const steps of stepPairs()) out.push({ entry: 'none', d, kicks: [], across: 0, dj, dash, steps });
  return out;
}
/** THE ONE-WALL BRIDGE + kit + PHASE: one run on face A (ride out or a kick late), then the kit and forward steps. */
export function bridgePhaseScripts(): PhaseScript[] {
  const out: PhaseScript[] = [];
  for (const entry of ['sprint', 'jump'] as const)
    for (const dj of [null, 14, 30, 46])
      for (const dash of [null, 20, 40, 60, 80])
        for (const steps of stepPairs()) out.push({ entry, kicks: [], across: 0, dj, dash, steps });
  return out;
}
/** A KICK chain with `k` exchanges (the measured best: kick 0.95 s in, 30° across), then kit + forward steps. */
export function chainPhaseScripts(k: number, entry: 'sprint' | 'jump', withKit: boolean): PhaseScript[] {
  const out: PhaseScript[] = [];
  const kicks = Array.from({ length: k }, () => 0.95);
  if (!withKit) return [{ entry, kicks, across: Math.PI / 6, dj: null, dash: null, steps: [] }];
  for (const dj of [null, 14, 30, 46]) for (const dash of [null, 20, 40, 60, 80]) for (const steps of stepPairs()) out.push({ entry, kicks, across: Math.PI / 6, dj, dash, steps });
  return out;
}
/** STEP chains: `n` exchanges made by a Phase step across instead of a kick (ride each run out, step `stepAt` ticks
 *  after leaving it, at `across`), no kit after. */
export function stepChainScripts(n: number, entry: 'sprint' | 'jump'): PhaseScript[] {
  const out: PhaseScript[] = [];
  for (const stepAt of [1, 3, 6, 10, 15, 20]) for (const acrossDeg of [20, 30, 45, 60, 75]) out.push({ entry, kicks: [], stepRuns: n, stepAt, across: (acrossDeg * Math.PI) / 180, dj: null, dash: null, steps: [] });
  return out;
}
