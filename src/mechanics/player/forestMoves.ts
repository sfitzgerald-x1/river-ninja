// THE MOVES A CLIMB SEARCH TRIES, with the real player and the REAL combat kit (the movement coder's list, 2026-12-22: the older
// ten chains had one jump a try, one heading, no sword). A run is up to 5 STAGES: a stage is one `Plan` from standing ground to
// the next standing ground; landing on a foothold higher than the start begins another (two steps on any ledge restore the
// double jump, the dash, Phase and the climb limit). Every plan carries the names of the moves it presses, and `Tally` counts
// them, so a "0 of N" can say what was tried. Test helper, not game code.
//  NOT here (an empty level cannot show them): the air swipe off an enemy, knock-ups, an assassination's lift.
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Sim } from '../../core/sim';
import { createCombatKit } from '../combat';
import type { PlayerCombatModule } from '../shared/player';
import type { Player } from './player';
import { inp } from './testkit';

export type MoveName = 'jump' | 'double jump' | 'dash' | 'wall kick' | 'repeated jump' | 'charged spin' | 'second swing' | 'slide jump' | 'mid-air turn' | 'back off a ledge' | 'Phase' | 'foothold restart' | 'run-up along the edge' | 'third swing';
export type Tally = Map<MoveName, number>;
/** On rn/combat-air-float (392bfd10) the charged spin and the air swipe give no height, only a slower fall: every search keeps
 *  them in (the movement coder). NOSPIN=1 leaves them out. (SPIN=0, for levels built before it, is not read here.) */
const NO_SPIN = ((globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}).NOSPIN === '1';
const dry = (g: Plan): Plan => (NO_SPIN ? { ...g, atk: [] } : g);
export function realKit(all: boolean): PlayerCombatModule { const k = createCombatKit(); if (all) for (const a of ['berserk', 'fire', 'phase'] as const) k.combat.ab.grant(a); return k.combat; }

/** ticks are counted from the jump (t = 0); attack holds may begin before it */
export interface Plan { run: number; sprint: boolean; dj: number | null; dash: number | null; atk: [number, number][]; kick: boolean; rhythm: number; slide: boolean; turnAt: number; turnBy: number; phase: number[]; hangBack: boolean; dyaw: number;
  /** the run-up's heading off the jump's (rad): a sprint ALONG a parapet, the turn at take-off */
  runTurn?: number }
/** the best spin measured on flat ground (feet 6.24 m): held 62 ticks, let go 2 after take-off, the double jump at 34, a second swing 30–56 */
export const BEST_SPIN: Plan = { run: 0, sprint: true, dj: 34, dash: null, atk: [[-60, 2], [30, 56]], kick: false, rhythm: 0, slide: false, turnAt: -1, turnBy: 0, phase: [], hangBack: false, dyaw: 0 };
/** a plan one step from `g`: one to three of its numbers moved (a search improves its best tries with these) */
export function mutate(g: Plan, rnd: () => number, phase: boolean): Plan {
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1)), o: Plan = { ...g, atk: g.atk.map((a) => [...a] as [number, number]), phase: [...g.phase] };
  for (let n = ri(1, 3); n > 0; n--) switch (ri(0, 9)) {
    case 0: o.dj = o.dj === null ? ri(4, 60) : rnd() < 0.05 ? null : Math.max(2, o.dj + ri(-6, 6)); break;
    case 1: o.dash = o.dash === null ? ri(4, 90) : rnd() < 0.05 ? null : Math.max(2, o.dash + ri(-8, 8)); break;
    case 2: if (o.atk.length) { const a = o.atk[ri(0, o.atk.length - 1)], d = ri(-6, 6); a[0] += d; a[1] += d; } break;
    case 3: if (o.atk.length) { const a = o.atk[ri(0, o.atk.length - 1)]; a[1] = Math.max(a[0] + 1, a[1] + ri(-6, 6)); } else o.atk = [[ri(-60, 10), ri(11, 40)]]; break;
    case 4: if (o.atk.length < 3 && rnd() < 0.6) { const t = Math.max(0, ...o.atk.map((a) => a[1])) + ri(1, 12); o.atk.push([t, t + ri(1, 40)]); } else o.atk.pop(); break;
    case 5: o.run = Math.max(0, o.run + (rnd() - 0.5) * 1.5); break;
    case 6: o.dyaw += (rnd() - 0.5) * 0.2; break;
    case 7: o.runTurn = o.runTurn ? o.runTurn + (rnd() - 0.5) * 0.4 : (rnd() < 0.5 ? -1 : 1) * 1.57; break;
    case 8: if (o.turnAt >= 0) { o.turnAt = Math.max(2, o.turnAt + ri(-6, 6)); o.turnBy += (rnd() - 0.5) * 0.4; } else { o.turnAt = ri(6, 45); o.turnBy = (rnd() - 0.5) * 2; } break;
    default: if (phase) o.phase = o.phase.length ? o.phase.map((t) => Math.max(4, t + ri(-6, 6))) : [ri(8, 40), ri(45, 85)]; else o.sprint = !o.sprint;
  }
  o.atk.sort((a, b) => a[0] - b[0]); for (let i = 1; i < o.atk.length; i++) if (o.atk[i][0] <= o.atk[i - 1][1]) { o.atk[i][0] = o.atk[i - 1][1] + 1; o.atk[i][1] = Math.max(o.atk[i][1], o.atk[i][0] + 1); }
  return dry(o);
}
/** (the kind is drawn, never taken from the caller's try number: a caller counting in twos silently skipped half the moves) */
export function plan(rnd: () => number, i: number, phase: boolean): Plan { return dry(drawPlan(rnd, i, phase)); }
function drawPlan(rnd: () => number, _i: number, phase: boolean): Plan {
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1)), kind = ri(0, 5);
  const base: Plan = { run: [0, 0.6, 1.5, 2.5, 4, 7][ri(0, 5)], sprint: rnd() < 0.8, dj: rnd() < 0.85 ? ri(4, 60) : null, dash: rnd() < 0.5 ? ri(4, 85) : null, atk: [], kick: rnd() < 0.5, rhythm: 0, slide: false, turnAt: -1, turnBy: 0, phase: phase && rnd() < 0.6 ? [ri(8, 40), ri(45, 80)] : [], hangBack: rnd() < 0.25, dyaw: (rnd() - 0.5) * 0.8 };
  if (rnd() < 0.25) { base.runTurn = (rnd() < 0.5 ? -1 : 1) * (1 + rnd() * 0.8); base.run = [2.5, 4, 7][ri(0, 2)]; }
  if (kind === 0) return { ...BEST_SPIN, run: [0, 0.6, 1.5][ri(0, 2)], dj: 34 + ri(-4, 4), dash: base.dash, runTurn: base.runTurn, phase: base.phase, dyaw: base.dyaw * 0.5 };
  if (kind === 1 || kind === 2) { const hold = ri(18, 75), rel = ri(-2, 45), t = rel + ri(5, 45); base.atk = rnd() < 0.15 ? [[ri(0, 20), ri(21, 24)], [ri(26, 45), ri(46, 50)]] : [[rel - hold, rel], ...(rnd() < 0.5 ? ([[t, t + ri(1, 40)]] as [number, number][]) : [])]; }
  if (kind === 3) { base.rhythm = [6, 9, 12, 18, 24][ri(0, 4)]; base.dj = null; }
  if (kind === 4) { base.slide = true; base.run = 5; if (rnd() < 0.5) base.atk = [[ri(0, 10), ri(24, 45)]]; }
  if (kind !== 0 && rnd() < 0.35) { base.turnAt = ri(6, 45); base.turnBy = (rnd() < 0.5 ? -1 : 1) * (0.8 + rnd() * 2.3); }
  return base;
}

/** Runs `plans(stage)` stage by stage from where he stands, heading `yaw()` at each stage's start. `see` runs every tick: true
 *  ends the run. Returns the highest feet over his first standing height. */
export function climbRun(sim: Sim, p: Player, yaw: () => number, plans: (stage: number) => Plan, tally: Tally, see: () => boolean, stages = 5): number {
  const y0 = p.pos.y, add = (m: MoveName) => tally.set(m, (tally.get(m) ?? 0) + 1); let peak = 0;
  for (let stage = 0; stage < stages; stage++) {
    const g = plans(stage), yw = yaw() + g.dyaw, pre = Math.max(0, ...g.atk.map((a) => -a[0])), sx = p.pos.x, sz = p.pos.z, sy = p.pos.y, used = new Set<MoveName>(); if (stage) used.add('foothold restart');
    let jt = -1, held = 0, wallAt = -100, stand = 0, off = 0, slid = 0, left = false; let ended = false;
    for (let k = 0; k < pre + 330 && !ended; k++) {
      const pr: Action[] = [], re: Action[] = [], dn: Action[] = [], m = p.motor.mode as string, wall = m === 'wallRun' || m === 'wallSlide', t = jt >= 0 ? k - jt : Math.min(k - pre, -1);
      if (g.runTurn && g.run > 0.5) { if (jt < 0) off = g.runTurn; else if (k === jt + 1) off = 0; }
      if (k >= pre || jt >= 0) { dn.push('forward'); if (g.sprint || g.slide) dn.push('sprint'); }
      const far = Math.hypot(p.pos.x - sx, p.pos.z - sz) >= g.run - 0.05;
      if (jt < 0 && k >= pre) { if (g.slide && far && slid < 8) { slid++; dn.push('sneak'); used.add('slide jump'); } else if (far || k > pre + 60) { jt = k; pr.push('jump'); used.add('jump'); if (g.runTurn && g.run > 0.5) used.add('run-up along the edge'); } }
      let on = false; for (const [a, b] of g.atk) if (t >= a && t < b) on = true;
      if (on) { if (!held) pr.push('attack'); held++; dn.push('attack'); } else if (held) { re.push('attack'); const nth = g.atk.findIndex(([, b]) => b === t); if (held >= 18) used.add('charged spin'); if (nth === 1) used.add('second swing'); if (nth === 2) used.add('third swing'); held = 0; }
      if (jt >= 0 && k > jt) {
        if (g.dj !== null && t === g.dj) { pr.push('jump'); used.add('double jump'); }
        if (g.dash !== null && t === g.dash) { pr.push('dodge'); used.add('dash'); }
        if (g.rhythm && t % g.rhythm === 0) { pr.push('jump'); used.add('repeated jump'); }
        if (g.phase.includes(t)) { pr.push('ability3'); used.add('Phase'); }
        if (g.turnAt === t) { off = g.turnBy; used.add('mid-air turn'); }
        if (wall && k > wallAt + 40) wallAt = k; if (g.kick && wall && k === wallAt + 8) { pr.push('jump'); used.add('wall kick'); }
        if (m === 'ledgeHang') { pr.push('jump'); if (g.hangBack && !left) { left = true; dn.splice(dn.indexOf('forward'), 1, 'back'); used.add('back off a ledge'); } }
      }
      if (pr.includes('jump') || (!p.motor.grounded && p.vel.y > 0)) dn.push('jump');
      sim.step(inp({ yaw: yw + off, down: dn, pressed: pr, released: re, held: { attack: held * FIXED_DT } }), FIXED_DT);
      peak = Math.max(peak, p.pos.y - y0);
      if (see()) { for (const u of used) add(u); return peak; }
      stand = p.motor.grounded ? stand + 1 : 0; if (jt >= 0 && k > jt + 10 && stand > 4) ended = true;
    }
    for (const u of used) add(u);
    for (let k = 0; k < 4; k++) sim.step(emptyInput(), FIXED_DT);
    if (!p.motor.grounded || p.pos.y < sy + 0.8) break; // (no higher foothold: the run is over)
  }
  return peak;
}
export const sayTally = (t: Tally): string => [...t].sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${n}`).join(', ');
