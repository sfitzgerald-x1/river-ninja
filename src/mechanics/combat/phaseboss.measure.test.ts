// PHASE vs INVINCIBILITY — the four bosses, through each owner's OWN fight harness (read-only). A scratch hook on
// Sim.prototype.step: for the fight in progress it grants Phase, instruments the real Player (every arriving hit
// classified; protected uptime per tick) and either TRANSFORMS the harness bot's input ((A): its decent bot with every
// roll press turned into a Phase step) or REPLACES it with one of the combat bench's policies (B, C, roll spam).
// MEASURE=1 only (the hook is installed for the test's duration and removed after).
import { describe, it } from 'vitest';
import type { Actor, InputState, SimContext } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { Rng, yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { fight as kingFight } from '../bandit/bots';
import { fight as empressFight } from '../empress/bots';
import { roninFight } from '../ronin/bots';
import { masterFight } from '../boss/master/bots';
import { isPlayerActor } from '../shared/player';
import { chestOf } from '../shared/targeting';
import type { Bot, BotMaker, BotSense } from './bench';
import { constantPhaserBot, instrumentPlayer, phaseMasherBot, rollSpamBot, rollToPhase, zeroTally, type PhaseTally } from './phasebench';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = env.MEASURE === '1';

let T: PhaseTally = zeroTally();
const zero = zeroTally;

// ------------------------------------------------------------------------------------ the hook
interface Mode { kind: 'transform' | 'replace' | 'observe'; bot?: Bot; rng: Rng }
let MODE: Mode | null = null;
const seen = new WeakMap<Sim, { player: Actor; log: { type: string; p: Record<string, unknown> }[]; read: number }>();
const orig = Sim.prototype.step;
function hooked(this: Sim, input: InputState = emptyInput(), dt: number): SimContext {
  if (!MODE) return orig.call(this, input, dt);
  let st = seen.get(this);
  if (!st) {
    const p = this.actors.find((a) => isPlayerActor(a));
    if (!p) return orig.call(this, input, dt);
    st = { player: p, log: [], read: 0 };
    seen.set(this, st);
    const log = st.log;
    this.events.onAny((t, q) => log.push({ type: t as string, p: q as Record<string, unknown> }));
    if (MODE.kind !== 'observe') (p as unknown as { grantAbility?: (id: string) => void }).grantAbility?.('phase');
    instrumentPlayer(p, () => T);
  }
  const p = st.player;
  const evs = st.log.slice(st.read);
  st.read = st.log.length;
  for (const e of evs) if (e.type === 'abilityUsed' && e.p.id === 'phase' && e.p.to) T.steps++;
  if (MODE.kind === 'transform') input = rollToPhase(input, MODE.rng);
  else if (MODE.kind === 'replace' && MODE.bot && p.alive()) input = MODE.bot(sense(this, p, evs));
  return orig.call(this, input, dt);
}
const DEAD = new Set(['dead', 'assassinated']);
function sense(sim: Sim, p: Actor, events: { type: string; p: Record<string, unknown> }[]): BotSense {
  const hud = (p as unknown as { hud: () => { hp: number; shuriken: number; abilities?: never[]; prompt: string | null } }).hud();
  return {
    t: sim.time,
    me: p.view(),
    hp: hud.hp,
    ammo: hud.shuriken,
    abilities: hud.abilities ?? [],
    prompt: hud.prompt,
    enemies: sim.actors.filter((a) => a.faction === 'enemy' && a.alive()).map((a) => a.view()).filter((v) => !DEAD.has(v.anim) && (v.presence ?? 1) > 0),
    projectiles: sim.projectiles.map((q) => q.view()).filter((v) => v.owner !== 'player' && !v.stuck),
    events: events as never,
    dist: (v) => Math.hypot(v.pos.x - p.pos.x, v.pos.z - p.pos.z),
    chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1.0, z: v.pos.z }),
    aim: (target, down = [], pressed = [], released = []) => {
      const from = chestOf(p);
      const d = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
      const l = Math.hypot(d.x, d.y, d.z) || 1;
      const u = { x: d.x / l, y: d.y / l, z: d.z / l };
      const inp = scriptedInput(down as never, pressed as never, released as never, yawOf(u));
      inp.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
      inp.aimDir = u;
      inp.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
      return inp;
    },
  };
}
// ------------------------------------------------------------------------------------ rows
interface R { won: boolean; died: boolean; t: number; pipsLost: number }
interface Agg { wins: number; died: number; runs: number; ts: number[]; pips: number; minutes: number; t: PhaseTally }
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN);
const pct = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(1) + ' %' : '—');
function cohort(name: string, n: number, run: (seed: number) => R, mode: (seed: number) => Mode | null): string {
  const a: Agg = { wins: 0, died: 0, runs: 0, ts: [], pips: 0, minutes: 0, t: zero() };
  for (let k = 0; k < n; k++) {
    T = zero();
    MODE = mode(k);
    let r: R;
    try {
      r = run(1 + k);
    } finally {
      MODE = null;
    }
    a.runs++;
    if (r.won) { a.wins++; a.ts.push(r.t); }
    if (r.died) a.died++;
    a.pips += r.pipsLost;
    a.minutes += r.t / 60;
    for (const key of ['arrived', 'stepIframe', 'dodgeIframe', 'grace', 'taken', 'ticks', 'stepTicks', 'dodgeTicks', 'steps'] as const) a.t[key] += T[key];
    a.t.deathBy.push(...T.deathBy);
  }
  const deaths: Record<string, number> = {};
  for (const k of a.t.deathBy) deaths[k] = (deaths[k] ?? 0) + 1;
  return `${name.padEnd(28)} ${String(a.wins).padStart(2)}/${a.runs} (died ${a.died})  win time ${median(a.ts).toFixed(1).padStart(5)} s  pips/min ${(a.pips / Math.max(1e-9, a.minutes)).toFixed(2).padStart(5)}  hits arrived ${String(a.t.arrived).padStart(4)}: step-iframe ${pct(a.t.stepIframe, a.t.arrived)}, roll ${pct(a.t.dodgeIframe, a.t.arrived)}, grace ${pct(a.t.grace, a.t.arrived)}, taken ${pct(a.t.taken, a.t.arrived)}  uptime step ${pct(a.t.stepTicks, a.t.ticks)} roll ${pct(a.t.dodgeTicks, a.t.ticks)}  steps/min ${(a.t.steps / Math.max(1e-9, a.minutes)).toFixed(1)}  killed by ${JSON.stringify(deaths)}`;
}
const replace = (b: BotMaker) => (k: number): Mode => { const rng = new Rng(0x9e1 + k * 131); return { kind: 'replace', bot: b(rng), rng }; };
const transform = (k: number): Mode => ({ kind: 'transform', rng: new Rng(0x7a1 + k * 131) });
const none = (k: number): Mode => ({ kind: 'observe', rng: new Rng(k + 1) });
const N = (x: number) => Number(env.PHZ_SEEDS ?? x);

describe.skipIf(!MEASURE)('PHASE vs INVINCIBILITY — bosses', () => {
  const set = env.PHZ_BOSS ?? 'king,empress,ronin,master';
  it('rows', { timeout: 14_400_000 }, () => {
    Sim.prototype.step = hooked;
    try {
      rowsAll();
    } finally {
      Sim.prototype.step = orig;
    }
  });
  function rowsAll() {
    const out: string[] = [];
    const block = (title: string, run: (kind: string, seed: number) => R, own: string[], carrier: string, decent: string) => {
      out.push(`── ${title}`);
      for (const k of own) out.push(cohort(`harness ${k}`, N(k === decent ? 40 : 20), (s) => run(k, s), none));
      out.push(cohort('(A) PHASE ON TELL (harness decent)', N(40), (s) => run(decent, s), transform));
      out.push(cohort('roll spammer', N(20), (s) => run(carrier, s), replace(rollSpamBot)));
      out.push(cohort('(B) CONSTANT PHASER', N(20), (s) => run(carrier, s), replace(constantPhaserBot)));
      out.push(cohort('(C) PHASE MASHER', N(20), (s) => run(carrier, s), replace(phaseMasherBot)));
      console.log(out.splice(0).join('\n'));
    };
    if (set.includes('king')) block('THE BANDIT KING (bandit fight(), henchmen)', (k, s) => kingFight(k as never, s, { maxTime: 180 }), ['spam', 'decent', 'skilled'], 'spam', 'decent');
    if (set.includes('empress')) block('THE DRAGON EMPRESS + her two guards (empress fight())', (k, s) => empressFight(k as never, s, { heavies: true, maxTime: 180 }), ['spam', 'decent', 'skilled'], 'spam', 'decent');
    if (set.includes('ronin')) block('THE HOLLOW RONIN (roninFight)', (k, s) => roninFight(k as never, s, { maxTime: 180 }), ['spam', 'decent', 'skilled'], 'spam', 'decent');
    if (set.includes('master')) block('THE SHOGUN MASTER (masterFight)', (k, s) => masterFight(k as never, s, { maxTime: 180 }) as unknown as R, ['spam', 'decent', 'skilled'], 'spam', 'decent');
  }
});
