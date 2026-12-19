// AIR REACH (lead request: the level's reach closure) — the largest gap the real Player crosses, landing STANDING on the
// far side, as a function of the RUN-UP available on the take-off deck and the RISE of the landing, onto a SOLID deck
// (ledge grab + mantle allowed) or onto bare TERRAIN (a plateau with a 60° face: nothing to grab). Full kit, no walls:
// sprint (when the run-up allows), jump (held), double jump, air dash. Every value is MEASURED with the real motor.
//   max          best of 400 scripted + jittered tries (verified on the real fixture)
//   comfortable  the largest gap ≥ 80 % of 30 jittered tries cross (± 3 ticks on every press, ± 3 ticks of take-off
//                position, ± 0.1 rad of heading), with the family of the best try
// Method: a script's trajectory does not depend on the far side until it touches it, so each script is flown ONCE over
// an open pit and the gap it could cross is predicted geometrically for every rise / surface; the best predicted
// scripts (and the jittered sets) are then decided on the real fixtures — every reported number is a real landing.
import type { Action, Level, Solid } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { MOVE } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

export const AIR_RUN_UPS = [0, 2, 4, 8, 14];
export const AIR_RISES = [-4, -2, -1, 0, 1, 2, 3, 3.5, 4];
export type Onto = 'solid' | 'terrain';

const R = BODY_SIZE.player.radius;
/** Take-off deck top (the pit floor is at 0). */
export const AIR_DECK = 8;
const B = AIR_DECK;
const TAN60 = Math.tan((60 * Math.PI) / 180);

/** One scripted try: take-off trigger and the air presses, as tick offsets from the jump. */
export interface AirScript {
  /** Jump when the body's front is this far before the edge (m; negative: after it — coyote time). Ignored at run-up 0. */
  d: number;
  /** Double jump this many ticks after the jump (null: none). */
  dj: number | null;
  /** Air dash this many ticks after the jump (null: none). */
  dash: number | null;
  /** Heading offset (rad). */
  yaw: number;
  /** v5.1: Phase steps along the heading this many ticks after the jump (the motor's air-step rules apply). */
  steps?: number[];
}

/** v5.1: a stand-in combat module that sends a phaseStep along `dir` on the ticks it is asked to. */
function stepper() {
  let req: { x: number; z: number } | null = null;
  const combat: PlayerCombatModule = {
    update: () => {
      const d = req ? ({ ...FREE, phaseStep: req } as MotorDirective) : FREE;
      req = null;
      return d;
    },
    interrupt: () => {},
    hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
  } as PlayerCombatModule;
  return { combat, step: (yaw: number) => (req = { x: Math.sin(yaw), z: Math.cos(yaw) }) };
}

let ids = 46_000;
const S = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id: ids++, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone' }) as Solid;

/** The fixture: a take-off deck (top B, edge at z 0, `runUp` + 3 m deep) and, unless 'none', the landing from z = G. */
export function airLevel(runUp: number, onto: Onto | 'none', rise: number, G: number) {
  const top = B + rise;
  return (l: Level) => {
    const solids = [S(-4, -1, -runUp - 3, 4, B, 0)];
    if (onto === 'solid') solids.push(S(-4, -1, G, 4, top, G + 30));
    flatLevel(solids)(l);
    l.bounds = box3(-40, -10, -60, 40, 40, 80);
    if (onto === 'terrain') {
      // a plateau at `top` from z = G, its 60° face running down to the pit floor (0) toward the take-off side
      l.terrain = terrainFromFn(-4, -runUp - 4, 0.1, 81, Math.ceil((G + runUp + 40) / 0.1) + 1, (_x, z) => (z >= G ? top : Math.max(0, top - (G - z) * TAN60)));
    }
  };
}

interface Flight {
  ok: boolean;
  /** Feet (z, y) every tick from the jump on (screening runs). */
  traj: { z: number; y: number }[];
}
/** Fly one script; with a landing, success = standing on it beyond its edge. */
export function fly(runUp: number, s: AirScript, onto: Onto | 'none', rise: number, G: number, record = false): Flight {
  const st = s.steps?.length ? stepper() : null;
  const r: Rig = rig({ x: 0, y: B, z: runUp > 0 ? -runUp : -R - 0.01 }, { yaw: s.yaw, level: airLevel(runUp, onto, rise, G), combat: st?.combat });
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
      if (st && s.steps!.includes(i - jt)) st.step(s.yaw);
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

/** The gap a recorded trajectory could cross onto a landing `rise` m up (geometric; decided later on the fixture). */
export function predict(traj: { z: number; y: number }[], rise: number, onto: Onto): number {
  const h = B + rise;
  let best = 0;
  if (onto === 'solid') {
    // lands: the front reaches the edge with the feet above its top; grabs: with the top within hand reach
    for (const p of traj) if (p.y >= h - (1.7 + 0.45)) best = Math.max(best, p.z + R);
    return best;
  }
  // terrain: the footprint (0.9 R) must stay above the 60° face until it is over the plateau with the feet above it
  const fr = 0.9 * R;
  let need = -Infinity; // the face must start beyond every earlier low point
  for (const p of traj) {
    if (p.y >= h) {
      const G = p.z + fr;
      if (G >= need) best = Math.max(best, G);
    } else need = Math.max(need, p.z + fr + (h - p.y) / TAN60);
  }
  return best;
}

/** The 400 tries of a cell: a grid over take-off, double jump and dash timing, then jittered variants of it. */
export function scripts(runUp: number): AirScript[] {
  // (negative d: jump after leaving the edge, inside coyote time)
  const ds = runUp > 0 ? [0, -0.4, -0.8, -1.2] : [0];
  const djs: (number | null)[] = [null, 12, 20, 28, 36, 44, 52];
  const dashes: (number | null)[] = [null, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110];
  const out: AirScript[] = [];
  for (const d of ds) for (const dj of djs) for (const dash of dashes) out.push({ d, dj, dash, yaw: 0 });
  const rng = new Rng(4242 + runUp);
  const base = out.slice();
  while (out.length < 400) {
    const b = base[Math.floor(rng.range(0, base.length - 1e-9))];
    const t = () => Math.round(rng.range(-2, 2));
    out.push({ d: b.d + rng.range(-0.1, 0.1), dj: b.dj === null ? null : b.dj + t(), dash: b.dash === null ? null : b.dash + t(), yaw: rng.range(-0.02, 0.02) });
  }
  return out;
}

/** 30 jittered copies of `s` (± 3 ticks on every press and on the take-off, ± 0.1 rad heading). */
export function jittered(s: AirScript, speed: number, seed = 7): AirScript[] {
  const rng = new Rng(seed);
  const t = () => Math.round(rng.range(-3, 3));
  return Array.from({ length: 30 }, () => ({
    d: s.d + t() * speed * (1 / 60),
    dj: s.dj === null ? null : Math.max(1, s.dj + t()),
    dash: s.dash === null ? null : Math.max(1, s.dash + t()),
    yaw: s.yaw + rng.range(-0.1, 0.1),
    ...(s.steps ? { steps: s.steps.map((k) => Math.max(1, k + t())) } : {}),
  }));
}

/** The largest gap `s` crosses on the real fixture, searched around `pred` (resolution 2 cm). */
export function verifiedMax(runUp: number, s: AirScript, rise: number, onto: Onto, pred: number): number {
  const ok = (G: number) => G > 0.05 && fly(runUp, s, onto, rise, G).ok;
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

export interface AirCell {
  max: number;
  comfortable: number;
  best: AirScript;
}
/** A recorded screening of every script of a run-up (shared by every rise and surface). */
export function screen(runUp: number, list: AirScript[] = scripts(runUp)): { s: AirScript; traj: { z: number; y: number }[] }[] {
  return list.map((s) => ({ s, traj: fly(runUp, s, 'none', 0, 0, true).traj }));
}
export function measureCell(runUp: number, rise: number, onto: Onto, screened: { s: AirScript; traj: { z: number; y: number }[] }[], comfort = true): AirCell {
  const ranked = screened.map(({ s, traj }) => ({ s, p: predict(traj, rise, onto) })).sort((a, b) => b.p - a.p);
  let best = { s: ranked[0].s, g: 0 };
  const seen = new Set<string>();
  let tried = 0;
  for (const { s, p } of ranked) {
    const key = `${s.dj}/${s.dash}/${s.d.toFixed(2)}/${s.steps?.join(',') ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const g = verifiedMax(runUp, s, rise, onto, p);
    if (g > best.g) best = { s, g };
    if (++tried >= 6) break;
  }
  if (!comfort) return { max: round(best.g), comfortable: round(best.g), best: best.s };
  // comfortable: ≥ 24 of 30 jittered tries of the best family
  const speed = runUp > 0 ? MOVE.sprintSpeed : 0;
  const jit = jittered(best.s, speed);
  const preds = jit.map((s) => predict(fly(runUp, s, 'none', 0, 0, true).traj, rise, onto)).sort((a, b) => a - b);
  const count = (G: number) => jit.filter((s) => fly(runUp, s, onto, rise, G).ok).length;
  let G = Math.min(best.g, Math.floor(preds[6] * 10) / 10);
  let n = count(G);
  while (n < 24 && G > 0.1) {
    G = Math.round((G - 0.1) * 10) / 10;
    n = count(G);
  }
  if (n >= 24) {
    for (let k = 0; k < 5 && G + 0.1 <= best.g; k++) {
      if (count(G + 0.1) < 24) break;
      G = Math.round((G + 0.1) * 10) / 10;
    }
  } else G = 0;
  return { max: round(best.g), comfortable: round(G), best: best.s };
}
const round = (x: number) => Math.round(x * 100) / 100;

/** The shortest run-up (m) from standing to full sprint speed, sprint held. */
export function runUpToFullSprint(): number {
  const r = rig({ x: 0, y: B, z: -40 }, { level: airLevel(45, 'none', 0, 0) });
  const z0 = r.p.pos.z;
  for (let i = 0; i < 300; i++) {
    r.step({ yaw: 0, down: ['forward', 'sprint'] });
    if (Math.hypot(r.p.vel.x, r.p.vel.z) >= MOVE.sprintSpeed - 0.01) return round(r.p.pos.z - z0);
  }
  return -1;
}

/** Every cell of both tables. */
export function measureAir(comfort = true) {
  const out: Record<Onto, { max: number[][]; comfortable: number[][]; best: AirScript[][] }> = {
    solid: { max: [], comfortable: [], best: [] },
    terrain: { max: [], comfortable: [], best: [] },
  };
  for (const runUp of AIR_RUN_UPS) {
    const scr = screen(runUp);
    for (const onto of ['solid', 'terrain'] as Onto[]) {
      const row = AIR_RISES.map((rise) => measureCell(runUp, rise, onto, scr, comfort));
      out[onto].max.push(row.map((c) => c.max));
      out[onto].comfortable.push(row.map((c) => c.comfortable));
      out[onto].best.push(row.map((c) => c.best));
    }
  }
  return { runUp: AIR_RUN_UPS, rise: AIR_RISES, ...out, runUpToFullSprint: runUpToFullSprint() };
}

// ================================================================================================= lips (hard lines)
// The highest wall top (a plain solid face, top `H` above the line's FOOT at y 0) a player lands STANDING on, from a
// take-off deck `L` m above / below the foot with a 14 m run-up, the face `D` m beyond the deck's edge (a pit between;
// a 1 m strip of ground at the foot when D ≥ 1). Full kit: sprint, coyote take-off, held jump, double jump, air dash,
// and whatever the face gives (run up a plain wall after a jump, Space kicks on contact, ledge grab + mantle).
export const LIP_LAUNCH = [-4, -2, 0, 2, 4, 6];
export const LIP_DIST = [0, 2, 5, 10, 15, 20, 25, 30];
const LIP_RUN = 14;
export interface LipScript extends AirScript {
  /** Space this many ticks after each wall contact (a kick, up to the cap), or null. */
  kick: number | null;
}
export function lipLevel(L: number, D: number, H: number) {
  return (l: Level) => {
    const floor = Math.min(L, 0) - 3;
    const solids = [S(-6, floor - 1, -LIP_RUN - 3, 6, L, 0), S(-30, floor - 1, D, 30, H, D + 6)];
    if (D >= 1) solids.push(S(-30, floor - 1, D - 1, 30, 0, D));
    flatLevel(solids)(l);
    l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => floor);
    l.bounds = box3(-40, floor - 10, -60, 40, 60, 80);
  };
}
export function lipScripts(): LipScript[] {
  const out: LipScript[] = [];
  for (const d of [1, 0.5, 0, -0.4, -0.8, -1.2])
    for (const dj of [null, 12, 20, 28, 36, 44, 52])
      for (const dash of [null, 10, 30, 50, 70, 90]) for (const kick of [null, 0, 6]) out.push({ d, dj, dash, kick, yaw: 0 });
  return out;
}
/** Fly a lip script: { ok: standing on the top, maxFeet near the face }. */
export function flyLip(L: number, D: number, H: number, s: LipScript): { ok: boolean; maxFeet: number } {
  const st = s.steps?.length ? stepper() : null;
  const r: Rig = rig({ x: 0, y: L, z: -LIP_RUN }, { yaw: s.yaw, level: lipLevel(L, D, H), combat: st?.combat });
  let jt = -1;
  let contactAt = -1;
  let maxFeet = -Infinity;
  for (let i = 0; i < 700; i++) {
    const m = r.p.motor;
    const pressed: Action[] = [];
    if (jt < 0 && r.p.pos.z + R >= -s.d) {
      pressed.push('jump');
      jt = i;
    }
    const onWall = m.mode === 'wallRun' || m.mode === 'wallSlide';
    if (onWall && contactAt < 0) contactAt = i;
    if (!onWall) contactAt = -1;
    if (jt >= 0) {
      if (s.dj !== null && i === jt + s.dj) pressed.push('jump');
      if (s.dash !== null && i === jt + s.dash) pressed.push('dodge');
      if (s.kick !== null && onWall && i - contactAt === s.kick) pressed.push('jump');
      if (st && s.steps!.includes(i - jt)) st.step(s.yaw);
    }
    const rising = !m.grounded && r.p.vel.y > 0;
    const down: Action[] = ['forward', 'sprint', ...(pressed.includes('jump') || rising ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])];
    r.step({ yaw: s.yaw, down, pressed });
    if (r.p.motor.mode === 'ledgeHang') r.step({ yaw: s.yaw, down: ['forward'], pressed: ['jump'] });
    if (r.p.pos.z + R > D - 0.6) maxFeet = Math.max(maxFeet, r.p.pos.y);
    if (r.p.pos.z > D + 0.1 && r.p.motor.grounded && Math.abs(r.p.pos.y - H) < 0.08) return { ok: true, maxFeet };
    if (jt >= 0 && i > jt + 30 && r.p.motor.grounded && r.p.pos.y < Math.max(L, 0) - 0.5) break;
    if (jt >= 0 && i > jt + 300) break;
  }
  return { ok: false, maxFeet };
}
/** The highest lip top landed on from (L, D): every script screened against a 40 m face, the best six bisected. */
export function lipReach(L: number, D: number, list: LipScript[] = lipScripts()): { H: number; best: LipScript } {
  const ranked = list
    .map((s) => ({ s, p: flyLip(L, D, 40, s).maxFeet + 1.7 + MOVE.ledgeReachUp }))
    .sort((a, b) => b.p - a.p);
  let best = { s: ranked[0].s, H: -Infinity };
  for (const { s, p } of ranked.slice(0, 6)) {
    const ok = (H: number) => flyLip(L, D, H, s).ok;
    let lo = -Infinity;
    for (let h = p; h > L - 2 && lo === -Infinity; h -= 0.25) if (ok(h)) lo = h;
    if (lo === -Infinity) continue;
    let hi = lo + 0.25;
    if (ok(hi)) {
      lo = hi;
      hi += 0.5;
    }
    while (hi - lo > 0.02) {
      const m = (lo + hi) / 2;
      if (ok(m)) lo = m;
      else hi = m;
    }
    if (lo > best.H) best = { s, H: lo };
  }
  return { H: best.H === -Infinity ? NaN : round(best.H), best: best.s };
}
export function measureLips() {
  return LIP_LAUNCH.map((L) => LIP_DIST.map((D) => lipReach(L, D)));
}

// ================================================================================================= v5.1: with air steps
// The same two questions with the Ronin's reward: TWO free Phase steps per airborne period (ABILITY.phase.airSteps), each
// `distance` (6 m) along the heading, at least `stepLockout` (0.5 s) apart; a step keeps the vertical speed and never
// adds height. airPhase: the longest gap from a 2 m run-up, by rise; lipPhase: the highest lip by distance.
/** Step timings searched: none, one, or two at the lockout's pace or later (ticks after the jump). */
export const STEP_PLANS: number[][] = [
  [],
  ...[5, 25, 45, 65, 85, 105].map((a) => [a]),
  ...[5, 20, 35, 50, 65, 80, 95, 110].flatMap((a) => [[a, a + 30], [a, a + 50]]),
];
export function phaseScripts(): AirScript[] {
  const out: AirScript[] = [];
  for (const d of [0, -0.4, -0.8])
    for (const dj of [null, 20, 36, 52])
      for (const dash of [null, 40, 70, 100]) for (const steps of STEP_PLANS) out.push({ d, dj, dash, yaw: 0, steps });
  return out;
}
export const PHASE_RUN_UP = 2;
/** airPhase: every rise × surface from a 2 m run-up, max and comfortable. */
export function measureAirPhase(comfort = true) {
  const scr = screen(PHASE_RUN_UP, phaseScripts());
  const out: Record<Onto, { max: number[]; comfortable: number[]; best: AirScript[] }> = { solid: { max: [], comfortable: [], best: [] }, terrain: { max: [], comfortable: [], best: [] } };
  for (const onto of ['solid', 'terrain'] as Onto[])
    for (const rise of AIR_RISES) {
      const c = measureCell(PHASE_RUN_UP, rise, onto, scr, comfort);
      out[onto].max.push(c.max);
      out[onto].comfortable.push(c.comfortable);
      out[onto].best.push(c.best);
    }
  return { runUp: PHASE_RUN_UP, rise: AIR_RISES, ...out };
}
export const LIP_PHASE_DIST = [0, 5, 10, 15, 20, 25, 30, 35, 40];
export function lipPhaseScripts(): LipScript[] {
  const out: LipScript[] = [];
  for (const d of [0, -0.8])
    for (const dj of [null, 36])
      for (const dash of [null, 70]) for (const kick of [null, 0]) for (const steps of STEP_PLANS) out.push({ d, dj, dash, kick, yaw: 0, steps });
  return out;
}
export function measureLipsPhase() {
  const list = lipPhaseScripts();
  return LIP_LAUNCH.map((L) => LIP_PHASE_DIST.map((D) => lipReach(L, D, list)));
}
