// DODGE RATES (test-only): how many of an enemy's warnings does each standard player really dodge? One enemy of one class on open
// ground, 60 s a run, both with health to go on for ever. DODGE_V=1 (default): VERSION 1 of the two players (standardPlayers.copy.testkit.ts,
// DECENT and ORDINARY); DODGE_V=2: VERSION 2 (stretchPlayersV2.testkit.ts); and `never`, the control: DECENT who answers nothing, so he shows how often a warning hits a man who does not dodge.
// Only warnings are judged. Nothing here is decided by who wins, and no dodge share is asserted.
//
// Run: DODGE=blade|bandit|phantom|heavy|archer|berserker [DODGE_RUNS=24] npx vitest run src/mechanics/phantom/dodgerates.bench.test.ts
// On GitHub a row is a small file in dodgerows/ that sets these and loads this one.
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, HitKind, InputState, NinjaClass } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { BERSERKER } from '../berserker';
import { flatArena, type BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf, type StrikeLog } from '../combat/fighter';
import { HEAVY_ATTACKS } from '../heavy';
import { HEAVY_V2 } from '../heavy/heavy';
import { ARCHER, BANDIT, COMBAT, MOVE, NINJA, PHANTOM, PLAYER } from '../shared/tuning';
import { PLAYERS_V2, stretchPlayerV2, unknown, VERSION, WHITE_SIGN, type WarningLog, type WhoV2 } from './stretchPlayersV2.testkit';
import { DECENT, lagFrames, ORDINARY, standardPlayer, type HeavyStrike, type PlayerSettings } from './standardPlayers.copy.testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;

// ------------------------------------------------------------------------------------------------ WHEN A BLOW CAN LAND
/** What shows that the blow was really made. 'active': the heavy's own state (his cleave and his pommel emit no event). */
type Sign = 'swipe' | 'active' | 'throw' | 'groundTellLit';
interface Rule {
  sign: Sign;
  /** s from the warning to the blow's first live moment; for a shot its release, for a rush the start of the run */
  live: number;
  /** s it stays live; 0 = one step */
  active: number;
  /** the kinds of `hit` it makes */
  hits: HitKind[];
  /** the thrust: s from the end of the lunge to the cut that hurts (the lunge already asks, so his roll can be spent there) */
  cut?: number;
  /** a blow that crosses the ground: its speed (m/s), how long it travels at most (s), and how near it touches him (m) */
  travel?: { speed: number; longest: number; reach: number };
}
const HIM = BODY_SIZE.player.radius;
const swing = BERSERKER.combo, rush = BERSERKER.rush, chop = BERSERKER.chop;
/** THE TABLE, by class and `enemyTelegraph` kind; `duration` is the event's own. */
const RULES: Record<string, (duration: number) => Rule> = {
  // enemies/ninja.ts startWindup, runAction 'windup' and 'strike', strikeHits
  'blade slash': () => ({ sign: 'swipe', live: NINJA.slashTelegraph, active: NINJA.slashActive, hits: ['enemySlash'] }),
  // enemies/ninja.ts startThrow, runAction 'throwWindup'; combat/shuriken.ts (its life)
  'blade throw': () => ({ sign: 'throw', live: NINJA.throwTelegraph, active: 0, hits: ['enemyShuriken'], travel: { speed: NINJA.shurikenSpeed, longest: COMBAT.shurikenLife, reach: HIM + COMBAT.shurikenRadius } }),
  // bandit/bandit.ts startSwing, runAction 'windup' and 'active', strike
  'bandit slash': () => ({ sign: 'swipe', live: BANDIT.swing.telegraph, active: BANDIT.swing.active, hits: ['enemySlash'] }),
  // phantom/phantom.ts startTell (from its portal) and tryGroundLeap (on foot), runSequence 'leap', strike (one step, as it lands)
  'phantom leap': () => ({ sign: 'swipe', live: PHANTOM.appearTell + PHANTOM.leapTime, active: 0, hits: ['enemySlash'] }),
  // heavy/heavy.ts HEAVY_ATTACKS, startAttack, runAction, strikeFrame; the thrust: lungeStep, thrustCut
  'heavy slam': () => ({ sign: 'active', live: HEAVY_ATTACKS.cleave.telegraph, active: HEAVY_ATTACKS.cleave.active, hits: ['enemySlash'] }),
  'heavy sweep': () => ({ sign: 'active', live: HEAVY_ATTACKS.sweep.telegraph, active: HEAVY_ATTACKS.sweep.active, hits: ['enemySlash'] }),
  'heavy thrust': () => ({ sign: 'swipe', live: HEAVY_ATTACKS.thrust.telegraph, active: HEAVY_ATTACKS.thrust.active, cut: HEAVY_V2.thrust.cut.contactTick * FIXED_DT, hits: ['enemySlash'] }),
  // (his 'slash' is the pommel, `shove`: HEAVY_GUARD.riposte, 1 heart, a blunt hit)
  'heavy slash': () => ({ sign: 'active', live: HEAVY_ATTACKS.shove.telegraph, active: HEAVY_ATTACKS.shove.active, hits: ['enemyRush'] }),
  // archer/archer.ts tryDraw, runShot 'draw', loose; combat/shuriken.ts (the flight)
  'archer shoot': () => ({ sign: 'throw', live: ARCHER.drawTelegraph, active: 0, hits: ['enemyArrow'], travel: { speed: ARCHER.arrowSpeed, longest: ARCHER.arrowLife, reach: HIM + ARCHER.arrowRadius } }),
  // archer/archer.ts tryJab, runShot 'jab', jabStrike (one step: ARCHER_AI.jabActive is only the pose)
  'archer slash': () => ({ sign: 'swipe', live: ARCHER.jabTelegraph, active: 0, hits: ['enemySlash'] }),
  // berserker/berserker.ts start, runAction; the rush: fixLane, runRush
  'berserker rush': () => ({ sign: 'groundTellLit', live: rush.telegraph, active: 0, hits: ['enemyRush'], travel: { speed: rush.speed, longest: rush.maxDistance / rush.speed, reach: BERSERKER.radius + rush.contactMargin + HIM } }),
  // … the chop: takeOff, runLeap (one step, as he lands)
  'berserker slam': () => ({ sign: 'groundTellLit', live: chop.telegraph + chop.flight, active: 0, hits: ['enemySlash'] }),
  // … the combo: its first swing is told by combo.telegraph, the second by combo.gap − combo.active: both are the event's duration
  'berserker slash': (duration) => ({ sign: 'swipe', live: duration, active: swing.active, hits: ['enemySlash'] }),
};
/** Every state of an enemy lasts whole steps and hands over on the next one: up to this much off the table, either way. */
const SLACK = 4 * FIXED_DT;
const EPS = 1e-6;
/** the latest moment the blow can be made, and the latest it can still hurt, s from the warning */
const madeBy = (r: Rule) => r.live + (r.cut === undefined ? 0 : r.active + r.cut);
const overBy = (r: Rule) => r.live + (r.travel ? r.travel.longest : r.active + (r.cut ?? 0));

// ------------------------------------------------------------------------------------------------ WHO AND WHERE
/** the distance he starts at, m */
const CLASSES: Partial<Record<NinjaClass, readonly [near: number, far: number]>> = {
  blade: [5, 14], bandit: [5, 14], phantom: [5, 14], heavy: [5, 14], archer: [12, 25], berserker: [5, 14],
};
const PLAYERS: Record<WhoV2, PlayerSettings> = { decent: DECENT, ordinary: ORDINARY, never: { ...DECENT, miss: 1 } };
const NAMES = Object.keys(PLAYERS) as WhoV2[];
const V2 = env.DODGE_V === '2';
const SECONDS = 60, LEAST = 40, FOE = 101;

type Outcome = 'hit' | 'covered' | 'missed him' | 'broken' | 'sheltered';
const OUTCOMES: Outcome[] = ['hit', 'covered', 'missed him', 'broken', 'sheltered'];
interface Warning {
  /** which of the fight's warnings, from 0: the player's `heavy` log has one entry for each */
  nth: number;
  at: number;
  kind: string;
  duration: number;
  distance: number;
  rule: Rule;
  /** the lunge began (the thrust only) */
  lungeAt: number | null;
  madeAt: number | null;
  /** a travelling blow: how far he was as it left, its projectile, when it first came within reach of him, its nearest moment */
  madeFrom: number;
  shot: number | null;
  /** his sword cut the shot out of the air: 'missed him', but no roll did it */
  cutDown: boolean;
  touchAt: number | null;
  near: { d: number; at: number } | null;
  hitAt: number | null;
  coverAt: number | null;
  outcome: Outcome | null;
  /** the blow's first live moment, and his last roll between the warning and the end of the blow's time */
  liveAt: number | null;
  rolledAt: number | null;
  answer: 'meant' | 'dice' | 'never noticed' | 'too short';
}

function attempt(cls: NinjaClass, who: WhoV2, seed: number): { warnings: Warning[]; stray: number; farthest: number } {
  const L = flatArena();
  const place = new Rng(seed * 104729 + 11), [near, far] = CLASSES[cls]!;
  const bearing = place.next() * 2 * Math.PI, away = place.range(near, far);
  const spawn: EnemySpawn = { id: FOE, kind: 'ninja', class: cls, groupId: 1, pos: { x: Math.sin(bearing) * away, y: 0, z: Math.cos(bearing) * away }, yaw: bearing + Math.PI };
  L.spawns.enemies = [spawn];
  const sim = new Sim(L, { activation: false });
  const player = components.createPlayer(sim, L) as B;
  components.spawnSome(sim, L, L.spawns.enemies);
  const foes = (sim.actors as Actor[]).filter((a) => a !== player), foe = foes[0] as B;
  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw);
  let events: BenchEvent[] = [];
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  // (all six classes and the player keep their health in a shared `Health` named `health`: one way for all)
  player.health.max = player.health.hp = 999;
  foe.health.max = foe.health.hp = 9999;
  const step = (i: InputState | null) => { events = []; sim.step(eye.see(i), FIXED_DT); };
  for (let k = 0; k < 10; k++) step(null);
  // (all six have `notice`, and 'group' alerts each of them at once)
  foe.notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'group');

  const given = { eye, seed, physics: sim.physics, view: viewOf(foes), heavies: new Set(cls === 'heavy' ? [FOE] : []) };
  const v1 = V2 ? null : standardPlayer(PLAYERS[who], given), v2 = V2 ? stretchPlayerV2(who, given) : null, him = (v1 ?? v2)!;
  const lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const warnings: Warning[] = [], rolls: number[] = [], harms: number[] = [];
  let open: Warning[] = [], told = 0, stray = 0;
  const distance = () => Math.hypot(foe.pos.x - player.pos.x, foe.pos.z - player.pos.z);

  const settle = (w: Warning) => {
    const r = w.rule;
    open = open.filter((q) => q !== w);
    w.liveAt = r.travel ? (w.hitAt ?? w.coverAt ?? w.touchAt ?? w.near?.at ?? w.madeAt) : (w.lungeAt ?? w.madeAt ?? w.hitAt ?? w.coverAt);
    const live = w.liveAt ?? w.at + r.live;
    const end = r.travel ? live : r.cut !== undefined ? (w.madeAt ?? live + r.active) : live + r.active;
    if (w.hitAt !== null) w.outcome = 'hit';
    else if (w.madeAt === null && w.coverAt === null) w.outcome = 'broken';
    // (before 'covered': inside the time without harm a blow can be rolled through but cannot hit, so it would only ever count for him)
    else if (harms.some((h) => h <= end + EPS && h + PLAYER.hurtInvuln >= live - EPS)) w.outcome = 'sheltered';
    else w.outcome = w.coverAt !== null ? 'covered' : 'missed him';
    const until = w.hitAt ?? w.coverAt ?? end;
    w.rolledAt = rolls.filter((t) => t >= w.at - EPS && t <= until + EPS).pop() ?? null;
  };
  /** can this warning's blow land at `t`? */
  const canLand = (w: Warning, t: number) => {
    const r = w.rule;
    if (t > w.at + overBy(r) + SLACK) return false;
    if (!r.travel) return t >= w.at + r.live - SLACK;
    return w.madeAt !== null && t >= w.madeAt + Math.max(0, w.madeFrom - r.travel.reach) / (r.travel.speed + MOVE.sprintSpeed) - SLACK;
  };
  const made = (sign: Sign, t: number, shot: number | null = null) => {
    const w = open.find((q) => q.rule.sign === sign && q.madeAt === null && t >= q.at + q.rule.live - SLACK);
    if (w) (w.madeAt = t), (w.madeFrom = distance()), (w.shot = shot);
  };

  const read = (t: number) => {
    for (const e of events) {
      const p = e.p as { id?: number; ownerId?: number; enemyId?: number; attackerId?: number; targetId?: number; projectileId?: number; damage?: number; duration?: number; kind?: string };
      if (e.type === 'enemyTelegraph' && p.enemyId === FOE) {
        // he makes one attack at a time: a new warning ends every older one but a shot already in the air
        for (const w of [...open]) if (w.madeAt === null || !w.rule.travel) settle(w);
        const nth = told++;
        if (!(p.duration! > 0) || e.time >= SECONDS) continue;
        const rule = RULES[`${cls} ${p.kind}`];
        if (!rule) throw new Error(`no rule for a '${p.kind}' of the ${cls}`);
        // (one roll must clear both swings of the berserker's combo: the second's telegraph is no warning of its own, says his coder)
        const kind = cls === 'berserker' && p.kind === 'slash' && p.duration! < swing.telegraph - SLACK ? 'slash, 2nd swing (NOT a warning of its own)' : p.kind!;
        const w: Warning = { nth, at: e.time, kind, duration: p.duration!, distance: distance(), rule: rule(p.duration!), lungeAt: null, madeAt: null, madeFrom: 0, shot: null, cutDown: false, touchAt: null, near: null, hitAt: null, coverAt: null, outcome: null, liveAt: null, rolledAt: null, answer: 'never noticed' };
        warnings.push(w);
        open.push(w);
      } else if (e.type === 'dodge' && p.id === player.id) rolls.push(e.time);
      else if (e.type === 'swipe' && p.ownerId === FOE) made('swipe', e.time);
      else if (e.type === 'groundTellLit' && p.ownerId === FOE) made('groundTellLit', e.time);
      else if (e.type === 'throw' && p.ownerId === FOE) made('throw', e.time, p.projectileId!);
      else if (e.type === 'groundTellEnd' && p.ownerId === FOE) {
        // (his rush is over: from here he only stands there)
        const w = open.find((q) => q.rule.sign === 'groundTellLit' && q.rule.travel && q.madeAt !== null);
        if (w) settle(w);
      } else if (e.type === 'hit' && p.attackerId === FOE && p.targetId === player.id && (p.damage ?? 0) > 0) {
        const w = open.find((q) => q.rule.hits.includes(p.kind as HitKind) && canLand(q, e.time));
        if (w) (w.hitAt = e.time), settle(w);
        else if (e.time < SECONDS) stray++;
        harms.push(e.time);
      } else if (e.type === 'deflect' && p.attackerId === player.id) {
        const w = open.find((q) => q.shot !== null && q.shot === p.targetId);
        if (w) w.cutDown = true;
      } else if (e.type === 'perfectDodge' ? p.id === player.id : e.type === 'deflect' && p.attackerId === FOE && p.targetId === player.id) {
        const w = open.find((q) => q.coverAt === null && canLand(q, e.time));
        if (w) w.coverAt = e.time;
      }
    }
    if (cls === 'heavy' && foe.debug().action === 'active') {
      made('active', t);
      const w = open.find((q) => q.rule.cut !== undefined && q.lungeAt === null && t >= q.at + q.rule.live - SLACK);
      if (w) w.lungeAt = t;
    }
    for (const w of [...open]) {
      if (w.rule.travel && w.madeAt !== null) {
        const flying = w.shot === null ? null : (sim.projectiles as B[]).find((q) => q.id === w.shot);
        if (w.shot !== null && (!flying || flying.view().stuck)) { settle(w); continue; }
        const at = flying ? flying.view().pos : foe.pos, d = Math.hypot(at.x - player.pos.x, at.z - player.pos.z);
        if (!w.near || d < w.near.d) w.near = { d, at: t };
        if (w.touchAt === null && d <= w.rule.travel.reach) w.touchAt = t;
      }
      if (t > w.at + (w.madeAt === null ? madeBy(w.rule) : overBy(w.rule)) + SLACK) settle(w);
    }
  };

  // (past 60 s only until the last warning has its outcome; a new one is not counted then)
  while (sim.time < SECONDS || open.length) {
    queue.push(him.decide(senseFor(sim, player, foes, events)));
    const t = sim.time;
    step(queue.length > lag ? queue.shift()! : null);
    read(t);
  }
  for (const w of warnings) w.answer = v2 ? answerV2(v2.warnings, w, cls, who) : cls === 'heavy' ? answerOfHeavy(v1!.heavy[w.nth], w) : answerOf(v1!.strikes, w);
  return { warnings, stray, farthest: eye.farthest };
}
/** What his own log says of a warning. (`missed` is on every entry of fighter.ts's log, `Open`; its published `why` says
 *  'missed (by the dice)' only of a strike that hit.) */
function answerOf(log: StrikeLog[], w: Warning): Warning['answer'] {
  const k = log.find((q) => (q.kind === 'portal' ? Math.abs(q.shownAt - w.at) < EPS : q.shownAt >= w.at - EPS && q.shownAt <= w.at + SLACK));
  if (!k) return 'never noticed';
  return (k as StrikeLog & { missed?: boolean }).missed || k.why === 'missed (by the dice)' ? 'dice' : 'meant';
}
function answerOfHeavy(k: HeavyStrike | undefined, w: Warning): Warning['answer'] {
  if (!k) return 'never noticed';
  if (k.kind !== w.kind) throw new Error(`warning ${w.nth} is a ${w.kind}, his log says ${k.kind}`);
  return k.miss ? 'dice' : 'meant';
}

/** Version 2 logs every warning he noticed. ('too short': it left him no time, whatever he did) */
function answerV2(log: WarningLog[], w: Warning, cls: NinjaClass, who: WhoV2): Warning['answer'] {
  const k = log.find((q) => Math.abs(q.shownAt - (cls === 'phantom' ? WHITE_SIGN : 0) - w.at) < SLACK);
  if (!k) return 'never noticed';
  return who === 'never' || k.fate === 'missed by the dice' ? 'dice' : k.fate === 'too short' ? 'too short' : 'meant';
}

/** A hit he meant to answer: was the roll's protection over by then, or not yet there? */
function why(w: Warning): 'too early' | 'too late' | 'no roll' {
  if (w.rolledAt === null) return 'no roll';
  return w.hitAt! - w.rolledAt > (MOVE.dodgeIFrameStart + MOVE.dodgeIFrameEnd) / 2 ? 'too early' : 'too late';
}
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const share = (n: number, of: number) => `${n} of ${of}${of ? ` (${((100 * n) / of).toFixed(0)}%)` : ''}`;
const isJudged = (w: Warning) => w.outcome === 'hit' || w.outcome === 'covered' || w.outcome === 'missed him';
const say = (m: string) => console.log(`[dodge] ${m}`);

const CLASS = env.DODGE as NinjaClass | undefined;
if (CLASS && !CLASSES[CLASS]) throw new Error(`no class '${CLASS}'`);
describe('how many warnings each standard player dodges, measured', () => {
  (CLASS ? it : it.skip)(`DODGE RATES ${CLASS ?? ''}`, () => {
    const cls = CLASS!, runs = Number(env.DODGE_RUNS ?? 24);
    say(`${cls} | base ${env.ST_BASE ?? '?'} | commit ${env.SHA ?? '?'} | players, version ${V2 ? `2 (${VERSION})` : 1}: ${Object.entries(V2 ? PLAYERS_V2 : PLAYERS).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(' | ')}`);
    const all: Record<string, Warning[]> = {};
    for (const name of NAMES) {
      const r = Array.from({ length: runs }, (_, k) => attempt(cls, name, k + 1));
      all[name] = r.flatMap((q) => q.warnings);
      say(`${cls}, ${name}: ${runs} runs of ${SECONDS} s, seeds 1 to ${runs} | warnings ${all[name].length}, judged ${all[name].filter(isJudged).length} | hits outside every warning's time ${r.reduce((a, q) => a + q.stray, 0)} (should be 0) | camera farthest ${Math.max(...r.map((q) => q.farthest)).toFixed(1)} m`);
    }
    const kinds = [...new Set(Object.values(all).flatMap((q) => q.map((w) => w.kind)))].sort();
    if (V2) say(`${cls} | warnings not in version 2's table: ${[...unknown].join(', ') || 'none'}`);
    for (const kind of kinds) for (const name of NAMES) {
      const ws = all[name].filter((w) => w.kind === kind), judged = ws.filter(isJudged);
      const count = (o: Outcome) => ws.filter((w) => w.outcome === o).length;
      const meant = judged.filter((w) => w.answer === 'meant'), struck = meant.filter((w) => w.outcome === 'hit');
      const because = (y: ReturnType<typeof why>) => struck.filter((w) => why(w) === y).length;
      const leads = judged.filter((w) => w.rolledAt !== null && w.liveAt !== null).map((w) => w.liveAt! - w.rolledAt!);
      const control = all.never.filter((w) => w.kind === kind && isJudged(w));
      say(`${cls} | ${name} | ${kind} | ${runs} runs, seeds 1 to ${runs} | warnings ${ws.length}: ${OUTCOMES.map((o) => `${o} ${count(o)}`).join(', ')} | as it opens, median: ${med(ws.map((w) => w.distance)).toFixed(1)} m away, ${med(ws.map((w) => w.duration)).toFixed(2)} s long`);
      say(`    judged ${judged.length} | dodged share ${share(count('covered') + count('missed him'), judged.length)} | hit share ${share(count('hit'), judged.length)}, the control's ${share(control.filter((w) => w.outcome === 'hit').length, control.length)}`);
      say(`    of the ${meant.length} judged he MEANT to answer, still hit ${struck.length}: rolled too early ${because('too early')}, too late or not in time ${because('too late') + because('no roll')} (no roll at all ${because('no roll')})`);
      say(`    of all ${ws.length}: never noticed ${ws.filter((w) => w.answer === 'never noticed').length}, the dice took ${ws.filter((w) => w.answer === 'dice').length}, too short for him ${ws.filter((w) => w.answer === 'too short').length} (of those judged, hit ${judged.filter((w) => w.answer === 'too short' && w.outcome === 'hit').length})${ws.some((w) => w.shot !== null) ? ` | shots his sword cut down (in 'missed him' if judged) ${ws.filter((w) => w.cutDown).length}` : ''}`);
      say(`    his roll's start before the blow's first live moment, s (judged, ${leads.length} rolls; minus = after it): ${leads.length ? `median ${med(leads).toFixed(2)}, earliest ${Math.max(...leads).toFixed(2)}, latest ${Math.min(...leads).toFixed(2)}` : 'none'}`);
    }
    // THE BENCH's own guards (the camera guard throws by itself)
    for (const name of NAMES) {
      expect(all[name].filter((w) => w.outcome === null).length, `${name}: warnings with no outcome`).toBe(0);
      expect(all[name].filter(isJudged).length, `${name}: judged warnings`).toBeGreaterThanOrEqual(LEAST);
    }
  }, 5_400_000);
});
