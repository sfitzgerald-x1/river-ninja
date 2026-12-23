// DODGE RATES (test-only): how many of an enemy's warnings does each standard player really dodge? One enemy of one class on open
// ground, 60 s a run, both with health to go on for ever. DODGE_V=1 (default): VERSION 1 of the two players (standardPlayers.copy.testkit.ts,
// DECENT and ORDINARY); DODGE_V=2: VERSION 2 (stretchPlayersV2.testkit.ts); and `never`, the control: DECENT who answers nothing, so he shows how often a warning hits a man who does not dodge.
// Only warnings are judged. Nothing here is decided by who wins, and no dodge share is asserted.
//
// Run: DODGE=blade|bandit|phantom|heavy|archer|berserker [DODGE_RUNS=24] npx vitest run src/mechanics/phantom/dodgerates.bench.test.ts
// On GitHub a row is a small file in dodgerows/ that sets these and loads this one.
// A CLASS THIS CHECKOUT DOES NOT HAVE comes from outside: its row file (dodgerows3/) also sets globalThis.DODGE_CLASS (`OutsideClass`)
// before it loads this one. Version 2 only: version 1 of the players does not know these classes.
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, HitKind, InputState, NinjaClass } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { BERSERKER } from '../berserker';
import { flatArena, type BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf, type StrikeLog } from '../combat/fighter';
import { HEAVY_ATTACKS } from '../heavy';
import { HEAVY_V2 } from '../heavy/heavy';
import { ARCHER, BANDIT, COMBAT, MOVE, NINJA, PHANTOM, PLAYER, STROKES } from '../shared/tuning';
import { PLAYERS_V2, stretchPlayerV2, unknown, VERSION, WHITE_SIGN, type WarningLog, type WhoV2 } from './stretchPlayersV2.testkit';
import { DECENT, lagFrames, ORDINARY, standardPlayer, type HeavyStrike, type PlayerSettings } from './standardPlayers.copy.testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;

// ------------------------------------------------------------------------------------------------ WHEN A BLOW CAN LAND
/** What shows that the blow was really made. 'active': the heavy's own state (his cleave and his pommel emit no event). */
type Sign = 'swipe' | 'active' | 'throw' | 'groundTellLit';
export interface Rule {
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
  // --- only for classes from outside:
  /** reported under this name: one telegraph kind can announce two different attacks (the sorcerer's fan and ring) */
  name?: string;
  /** s he may hold the blow back, its warning still up, before he makes it (the ronin, until his warning has been seen long enough) */
  hold?: number;
  /** with 'active': his `debug().action` that shows the blow was made. The FIRST is the blow itself: once a travelling blow no longer
   *  shows it, it is over. (The ronin's draw: its `swipe` comes only as he reaches the player, and never if he is stopped before) */
  acts?: readonly string[];
  /** he sends this many projectiles at once: one warning, hit if any of them hits, over when the last is down */
  shots?: number;
  /** what he lit leaves burning ground for up to this many s: its damage counts as this blow's, and the warning is open until it is out */
  burns?: number;
}
/** What a rule may ask about the step on which its warning came. */
export interface Moment {
  /** m from him to the player */
  distance: number;
  /** everything that happened on that step */
  events: readonly BenchEvent[];
}
/** The classes that live on other branches (their names are not in this checkout's NinjaClass). */
type Cls = NinjaClass | 'lieutenant' | 'wanderer' | 'sorcerer';
/** What a row file puts in globalThis.DODGE_CLASS. */
export interface OutsideClass {
  cls: Cls;
  /** the distance he starts at, m */
  near: number;
  far: number;
  /** by `enemyTelegraph` kind */
  rules: Record<string, (duration: number, moment: Moment) => Rule>;
  /** more for his spawn */
  spawn?: Partial<EnemySpawn>;
}
const given = (globalThis as B).DODGE_CLASS as OutsideClass | undefined;
const OUTSIDE = given && given.cls === env.DODGE ? given : null;
const HIM = BODY_SIZE.player.radius;
const swing = BERSERKER.combo, rush = BERSERKER.rush, chop = BERSERKER.chop;
/** THE TABLE, by class and `enemyTelegraph` kind; `duration` is the event's own. */
const RULES: Record<string, (duration: number, moment: Moment) => Rule> = {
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
const madeBy = (r: Rule) => r.live + (r.hold ?? 0) + (r.cut === undefined ? 0 : r.active + r.cut);
const overBy = (r: Rule) => r.live + (r.hold ?? 0) + (r.travel ? r.travel.longest : r.active + (r.cut ?? 0)) + (r.burns ?? 0);
/** the latest moment this warning's blow can hurt, sim s (one that could be held back: from when it was made) */
const lastAt = (w: Warning) => (w.rule.hold !== undefined && w.madeAt !== null ? w.madeAt + overBy(w.rule) - madeBy(w.rule) : w.at + overBy(w.rule));

// ------------------------------------------------------------------------------------------------ WHO AND WHERE
/** the distance he starts at, m */
const CLASSES: Partial<Record<Cls, readonly [near: number, far: number]>> = {
  blade: [5, 14], bandit: [5, 14], phantom: [5, 14], heavy: [5, 14], archer: [12, 25], berserker: [5, 14],
};
if (OUTSIDE) CLASSES[OUTSIDE.cls] = [OUTSIDE.near, OUTSIDE.far];
/** DODGE_FROM=26-40: another start, m, and the rates by how far away she was as the warning began (the 40 m bow, asked for by the archer's coder) */
if (env.DODGE_FROM) {
  const [near, far] = env.DODGE_FROM.split('-').map(Number);
  if (!(near! > 0 && far! >= near! && far! <= 55)) throw new Error(`DODGE_FROM=${env.DODGE_FROM}: two distances on this 60 m field`);
  CLASSES[env.DODGE as Cls] = [near!, far!];
}
/** DODGE_PASS=9: HE RUNS PAST HER at this distance, m (the archer's coder, 2026-12-23: a roll in his own direction). She stands at the field's edge, he runs to
 *  and fro across her line and does nothing but his own rolls; he turns only while no draw is open, for a turn is a dodge of its own. */
const PASS = env.DODGE_PASS ? Number(env.DODGE_PASS) : null;
if (PASS !== null && !(PASS >= 3 && PASS <= 50 && env.DODGE === 'archer' && env.DODGE_V === '2')) throw new Error(`DODGE_PASS=${env.DODGE_PASS}: 3 to 50 m, DODGE=archer DODGE_V=2`);
const BANDS = [[0, 20], [20, 30], [30, 38], [38, Infinity]] as const;
const PLAYERS: Record<WhoV2, PlayerSettings> = { decent: DECENT, ordinary: ORDINARY, never: { ...DECENT, miss: 1 } };
const NAMES = Object.keys(PLAYERS) as WhoV2[];
const V2 = env.DODGE_V === '2';
const SECONDS = 60, LEAST = 40, FOE = 101;

type Outcome = 'hit' | 'covered' | 'missed him' | 'broken' | 'sheltered';
const OUTCOMES: Outcome[] = ['hit', 'covered', 'missed him', 'broken', 'sheltered'];
/** one of several projectiles of one warning; `passed`: it has gone through him while he could not be hurt */
interface Bolt { id: number; body: B; passed: boolean }
/** burning ground of his: from when it burns, and the warning it belongs to (null: a fan's bolt lit it) */
interface Zone { x: number; z: number; radius: number; from: number; of: Warning | null }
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
  /** it began while the player was inside a heavy stroke of his own that a roll could no longer cancel */
  inStroke: boolean;
  /** version 2: his roll for it against the way he was moving: 'along' (within 60 degrees), 'against', 'across', or he 'stood' */
  rollWay?: 'along' | 'against' | 'across' | 'stood';
  /** the roll: s after the warning, his speed then, his way against the line to her (0: at her, 90: across, 180: away), and how far away she was */
  rollInfo?: { after: number; speed: number; angle: number | null; away: number;
    /** where he was as the blow hit him, m from where the roll began: `on` in the roll's direction (minus: back past its place), `side` beside it */
    struck?: { on: number; side: number } };
  // --- only for classes from outside: `rule.shots`; `rule.burns`, when the flame went out and the ground it lit; and what the ronin did
  // on the first step on which he was no longer winding this attack up, if he had not made it
  bolts: Bolt[];
  flameOutAt: number | null;
  zone: number | null;
  leftFor: string | null;
}
/** The ronin's `debug().action`: in an attack's warning, and stopped by the player's blow. */
const TELLING = new Set(['drawTell', 'cutTell', 'throwTell']);
const STOPPED = new Set(['stagger', 'down', 'hurt']);
/** the player's pose in a heavy stroke, its start-up and recovery included */
const STROKE_ANIMS = new Set(['heavyAttack', 'launcher']);
/** … and struck */
const FLINCH = new Set(['hurt', 'stagger', 'knockdown', 'getUp']);
/** THE MISSING ROLLS (the Mechanics Lead, 2026-12-23 03:22): what he was in as the roll should have begun, and what the enemy did before. */
interface Missing {
  seed: number;
  kind: string;
  at: number;
  outcome: Outcome | null;
  /** 'stroke', 'flinch', 'roll wait' (the time after his last roll), joined; or his pose, if none of them */
  held: string;
  /** s from his last roll's start to the moment this one should have begun, and the kind of the warning that one was for */
  sinceRoll: number | null;
  rollFor: string;
  /** the enemy's attack before this one: its kind, its outcome, and s from the end of its blow to this warning */
  before: string;
  beforeOutcome: Outcome | null;
  gap: number | null;
  /** read from his motor as the roll should have begun: on the ground, and was an air dash left */
  ground: boolean;
  dash: boolean;
  /** every step from there to the blow: how many had the dodge pressed, and what refused the roll on each of those */
  pressed: number;
  blocked: Record<string, number>;
}
/** The player on one step: his motor as the step began, combat's word on that step, and his pose after it. */
interface Pose {
  /** where he was before this step, and after it */
  here: { x: number; z: number };
  there: { x: number; z: number }; t: number; /** from him to her */ line: { x: number; z: number }; anim: string; stroke: boolean; pressed: boolean; allow: boolean; ground: boolean; dash: boolean; wait: number; mode: string; from: { x: number; z: number }; to: { x: number; z: number } }
interface Run {
  warnings: Warning[];
  stray: number;
  farthest: number;
  /** version 2's own log, up to SECONDS */
  log: WarningLog[];
  /** his heavy strokes, and those that became the launcher */
  strokes: number;
  launchers: number;
  /** hits by ground that a fan's bolts lit (no warning's hit) */
  burned: number;
  /** version 2: every answer he pressed for and no roll began before the blow */
  missing: Missing[];
}

function attempt(cls: Cls, who: WhoV2, seed: number): Run {
  const L = flatArena();
  const place = new Rng(seed * 104729 + 11), [near, far] = CLASSES[cls]!;
  const bearing = place.next() * 2 * Math.PI, away = place.range(near, far);
  const spawn: EnemySpawn = { id: FOE, kind: 'ninja', class: cls as NinjaClass, groupId: 1, pos: { x: Math.sin(bearing) * away, y: 0, z: Math.cos(bearing) * away }, yaw: bearing + Math.PI, ...OUTSIDE?.spawn, ...(PASS === null ? {} : { pos: { x: 0, y: 0, z: -27 }, yaw: 0 }) };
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

  const options = { eye, seed, physics: sim.physics, view: viewOf(foes), heavies: new Set(cls === 'heavy' ? [FOE] : []) };
  const v1 = V2 ? null : standardPlayer(PLAYERS[who], options), v2 = V2 ? stretchPlayerV2(who, options) : null, him = (v1 ?? v2)!;
  const lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const warnings: Warning[] = [], rolls: number[] = [], harms: number[] = [];
  let open: Warning[] = [], told = 0, stray = 0, strokes = 0, launchers = 0, burned = 0;
  const zones = new Map<number, Zone>();
  /** when his heavy stroke (or launcher) began; null: he is in none */
  let strokeFrom: number | null = null;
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
    if (t > lastAt(w) + SLACK) return false;
    if (!r.travel) return t >= w.at + r.live - SLACK;
    return w.madeAt !== null && t >= w.madeAt + Math.max(0, w.madeFrom - r.travel.reach) / (r.travel.speed + MOVE.sprintSpeed) - SLACK;
  };
  const made = (sign: Sign, t: number, shot: number | null = null) => {
    const w = open.find((q) => q.rule.sign === sign && q.madeAt === null && t >= q.at + q.rule.live - SLACK);
    if (w) (w.madeAt = t), (w.madeFrom = distance()), (w.shot = shot);
  };

  /** a travelling blow (or its projectile) is at `at`: is it the nearest yet, and has it come within reach? */
  const pass = (w: Warning, at: { x: number; z: number }, t: number) => {
    const d = Math.hypot(at.x - player.pos.x, at.z - player.pos.z);
    if (!w.near || d < w.near.d) w.near = { d, at: t };
    if (w.touchAt === null && d <= w.rule.travel!.reach) w.touchAt = t;
  };
  const down = (b: Bolt) => !b.body || !b.body.alive() || b.body.isStuck();
  const throughHim = (b: Bolt) => !!b.body && (b.body.passedIds() as ReadonlySet<number>).has(player.id);
  /** the burning ground that hurts him at `t`: the field asks its patches in the order they were lit */
  const zoneAt = (t: number) => [...zones.values()].find((z) => t >= z.from - EPS && Math.hypot(player.pos.x - z.x, player.pos.z - z.z) <= z.radius + EPS);
  /** a roll let something through him at `t`: can it have been this warning's? (always, but for a fan and a ring) */
  const wentThrough = (w: Warning, t: number) => {
    if (w.rule.shots !== undefined) return w.bolts.some((b) => !b.passed && throughHim(b));
    if (w.rule.burns !== undefined && w.flameOutAt !== null) return zoneAt(t)?.of === w;
    return true;
  };

  /** version 2: the player as each step left him */
  const poses: Pose[] = [];
  const read = (t: number) => {
    if (strokeFrom !== null && t > strokeFrom + 3 * FIXED_DT && !STROKE_ANIMS.has(player.view().anim)) strokeFrom = null;
    // (before the events: he can hit on the very step on which he sets off)
    const doing: string | null = OUTSIDE ? foe.debug().action : null;
    if (doing !== null)
      for (const w of open) if (w.madeAt === null && w.rule.acts?.includes(doing) && t >= w.at + w.rule.live - SLACK) (w.madeAt = t), (w.madeFrom = distance());
    for (const e of events) {
      const p = e.p as { pos?: { x: number; z: number }; dir?: { x: number; z: number }; radius?: number; dangerStart?: number; style?: string; id?: number; ownerId?: number; enemyId?: number; attackerId?: number; targetId?: number; projectileId?: number; damage?: number; duration?: number; kind?: string };
      if (e.type === 'enemyTelegraph' && p.enemyId === FOE) {
        // he makes one attack at a time: a new warning ends every older one but a shot already in the air
        // (and but ground of his that still burns)
        for (const w of [...open]) if (w.madeAt === null || !(w.rule.travel || w.rule.burns !== undefined)) settle(w);
        const nth = told++;
        if (!(p.duration! > 0) || e.time >= SECONDS) continue;
        const ruleFor = OUTSIDE ? OUTSIDE.rules[p.kind!] : RULES[`${cls} ${p.kind}`];
        if (!ruleFor) throw new Error(`no rule for a '${p.kind}' of the ${cls}`);
        const rule = ruleFor(p.duration!, { distance: distance(), events });
        // (one roll must clear both swings of the berserker's combo: the second's telegraph is no warning of its own, says his coder)
        const kind = cls === 'berserker' && p.kind === 'slash' && p.duration! < swing.telegraph - SLACK ? 'slash, 2nd swing (NOT a warning of its own)' : (rule.name ?? p.kind!);
        const w: Warning = { nth, at: e.time, kind, duration: p.duration!, distance: distance(), rule, lungeAt: null, madeAt: null, madeFrom: 0, shot: null, cutDown: false, touchAt: null, near: null, hitAt: null, coverAt: null, outcome: null, liveAt: null, rolledAt: null, answer: 'never noticed', inStroke: strokeFrom !== null && e.time - strokeFrom >= STROKES.heavy.dodgeCancelUntil - EPS, bolts: [], flameOutAt: null, zone: null, leftFor: null };
        warnings.push(w);
        open.push(w);
      } else if (e.type === 'dodge' && p.id === player.id) rolls.push(e.time);
      else if (e.type === 'swipe' && p.ownerId === FOE) made('swipe', e.time);
      else if (e.type === 'groundTellLit' && p.ownerId === FOE) made('groundTellLit', e.time);
      else if (e.type === 'swipe' && p.ownerId === player.id) {
        if (p.style === 'heavy' || p.style === 'launcher') strokeFrom = e.time;
        if (e.time < SECONDS && p.style === 'heavy') strokes++;
        if (e.time < SECONDS && p.style === 'launcher') launchers++;
      } else if (e.type === 'throw' && p.ownerId === FOE) {
        made('throw', e.time, p.projectileId!);
        // (a fan: all its bolts leave him on one step)
        const w = open.find((q) => q.rule.shots !== undefined && q.madeAt !== null && e.time <= q.madeAt + EPS && q.bolts.length < q.rule.shots);
        if (w) w.bolts.push({ id: p.projectileId!, body: (sim.projectiles as B[]).find((q) => q.id === p.projectileId) ?? null, passed: false });
      } else if (e.type === 'fireZone' && p.ownerId === FOE) {
        // (a ring lights its ground on the step on which its flame goes out, after `groundTellEnd`; a fan's bolts where they fall)
        const w = open.find((q) => q.flameOutAt !== null && q.zone === null && e.time <= q.flameOutAt + EPS) ?? null;
        zones.set(p.id!, { x: p.pos!.x, z: p.pos!.z, radius: p.radius!, from: e.time + (p.dangerStart ?? 0), of: w });
        if (w) w.zone = p.id!;
      } else if (e.type === 'fireZoneEnd' && zones.has(p.id!)) {
        const w = zones.get(p.id!)!.of;
        zones.delete(p.id!);
        if (w && open.includes(w)) settle(w);
      } else if (e.type === 'groundTellEnd' && p.ownerId === FOE) {
        const ring = open.find((q) => q.rule.burns !== undefined && q.madeAt !== null && q.flameOutAt === null);
        if (ring) ring.flameOutAt = e.time;
        // (his rush is over: from here he only stands there)
        const w = open.find((q) => q.rule.sign === 'groundTellLit' && q.rule.travel && q.madeAt !== null);
        if (w) settle(w);
      } else if (e.type === 'hit' && p.attackerId === FOE && p.targetId === player.id && (p.damage ?? 0) > 0) {
        // (a burn pushes nobody, so its `dir` is straight up; a bolt and a ring's flame push him along the ground)
        const zone = OUTSIDE && p.kind === 'enemyFire' && p.dir!.x === 0 && p.dir!.z === 0 ? zoneAt(e.time) : undefined;
        const w = zone ? zone.of : open.find((q) => q.rule.hits.includes(p.kind as HitKind) && canLand(q, e.time));
        if (w && (w.rule.shots !== undefined || w.rule.burns !== undefined)) w.hitAt ??= e.time; // (open until the last bolt is down, or the ground is out)
        else if (w) (w.hitAt = e.time), settle(w);
        else if (zone) burned += e.time < SECONDS ? 1 : 0;
        else if (e.time < SECONDS) stray++;
        harms.push(e.time);
      } else if (e.type === 'deflect' && p.attackerId === player.id) {
        const w = open.find((q) => (q.shot !== null && q.shot === p.targetId) || q.bolts.some((b) => b.id === p.targetId));
        if (w) w.cutDown = true;
      } else if (e.type === 'perfectDodge' ? p.id === player.id : e.type === 'deflect' && p.attackerId === FOE && p.targetId === player.id) {
        const w = open.find((q) => q.coverAt === null && canLand(q, e.time) && wentThrough(q, e.time));
        if (w) w.coverAt = e.time;
      }
    }
    if (cls === 'heavy' && foe.debug().action === 'active') {
      made('active', t);
      const w = open.find((q) => q.rule.cut !== undefined && q.lungeAt === null && t >= q.at + q.rule.live - SLACK);
      if (w) w.lungeAt = t;
    }
    for (const w of [...open]) {
      for (const b of w.bolts) b.passed ||= throughHim(b);
      if (cls === 'wanderer' && w.madeAt === null && w.leftFor === null && !TELLING.has(doing!)) w.leftFor = doing;
      if (w.flameOutAt !== null && w.zone === null) { settle(w); continue; } // (no ground was lit)
      if (w.rule.shots !== undefined && w.madeAt !== null) {
        if (w.bolts.every(down)) { settle(w); continue; }
        for (const b of w.bolts) if (!down(b)) pass(w, b.body.view().pos, t);
      } else if (w.rule.travel && w.madeAt !== null) {
        const flying = w.shot === null ? null : (sim.projectiles as B[]).find((q) => q.id === w.shot);
        if (w.shot !== null && (!flying || flying.view().stuck)) { settle(w); continue; }
        pass(w, flying ? flying.view().pos : foe.pos, t);
        if (w.rule.acts && doing !== w.rule.acts[0]) { settle(w); continue; } // (his run is over: from here he only stands there)
      }
      if (t > (w.madeAt === null ? w.at + madeBy(w.rule) : lastAt(w)) + SLACK) settle(w);
    }
  };

  let way = seed % 2 ? 1 : -1;
  const runPast = (): InputState => {
    const x = player.pos.x as number;
    if (Math.abs(x) > (open.length ? 26 : 14)) way = x > 0 ? -1 : 1;
    const z = Math.max(-28, Math.min(28, foe.pos.z + PASS!));
    return scriptedInput(['forward'], [], [], Math.atan2(way * 6, z - player.pos.z));
  };
  // (past 60 s only until the last warning has its outcome; a new one is not counted then)
  while (sim.time < SECONDS || open.length) {
    const decided = him.decide(senseFor(sim, player, foes, events));
    queue.push(PASS !== null && !decided?.pressed.dodge ? runPast() : decided);
    const t = sim.time;
    const input = queue.length > lag ? queue.shift()! : null, m = player.body;
    const was = { ground: m.grounded as boolean, dash: m.airDashAvailable as boolean, wait: m.dodgeCd as number, mode: m.mode as string, from: { x: player.vel.x as number, z: player.vel.z as number }, here: { x: player.pos.x as number, z: player.pos.z as number } };
    step(input);
    read(t);
    if (v2) poses.push({ t, there: { x: player.pos.x as number, z: player.pos.z as number }, line: { x: foe.pos.x - player.pos.x, z: foe.pos.z - player.pos.z }, anim: player.view().anim, stroke: strokeFrom !== null && t - strokeFrom >= STROKES.heavy.dodgeCancelUntil - EPS, to: { x: player.vel.x, z: player.vel.z }, pressed: !!input?.pressed.dodge, allow: player.directive.allowDodge, ...was });
  }
  for (const w of warnings) w.answer = v2 ? answerV2(v2.warnings, w, cls, who) : cls === 'heavy' ? answerOfHeavy(v1!.heavy[w.nth], w) : answerOf(v1!.strikes, w);
  if (v2) for (const w of warnings) {
    const q = w.rolledAt === null ? undefined : poses.find((o) => o.t >= w.rolledAt! - EPS);
    if (!q) continue;
    const a = Math.hypot(q.from.x, q.from.z), b = Math.hypot(q.to.x, q.to.z), cos = a * b ? (q.from.x * q.to.x + q.from.z * q.to.z) / (a * b) : 0;
    w.rollInfo = { after: w.rolledAt! - w.at, speed: a, angle: a < 1 ? null : (Math.acos(Math.max(-1, Math.min(1, (q.from.x * q.line.x + q.from.z * q.line.z) / (a * Math.hypot(q.line.x, q.line.z) || 1)))) * 180) / Math.PI, away: Math.hypot(q.line.x, q.line.z) };
    const h = w.hitAt === null ? undefined : [...poses].reverse().find((o) => o.t <= w.hitAt! + EPS);
    if (h && b > 0) {
      const x = h.there.x - q.here.x, z = h.there.z - q.here.z;
      w.rollInfo.struck = { on: (x * q.to.x + z * q.to.z) / b, side: Math.abs(x * q.to.z - z * q.to.x) / b };
    }
    w.rollWay = a < 1 ? 'stood' : cos > 0.5 ? 'along' : cos < -0.5 ? 'against' : 'across';
  }
  const missing: Missing[] = [];
  const endOf = (w: Warning) => (w.liveAt ?? w.at + w.rule.live) + (w.rule.travel ? 0 : w.rule.active);
  for (const [n, w] of v2 && who !== 'never' ? warnings.entries() : []) {
    const k = logOf(v2!.warnings, w, cls);
    if (!k || k.askedAt === null || w.rolledAt !== null || w.outcome === 'broken' || k.way === 'out' || k.way === 'face') continue;
    const due = k.askedAt + lag * FIXED_DT, pose = poses.find((q) => q.t >= due - EPS), lastRoll = rolls.filter((t) => t < due - EPS).pop() ?? null, harm = harms.filter((t) => t <= due + EPS).pop() ?? null;
    const held = [pose?.stroke && 'stroke', ((harm !== null && due - harm < PLAYER.hitstunHeavy) || FLINCH.has(pose?.anim ?? '')) && 'flinch', lastRoll !== null && due - lastRoll < MOVE.dodgeCooldown - EPS && 'roll wait'].filter(Boolean).join(' + ');
    const tries = poses.filter((q) => q.t >= due - EPS && q.t <= k.landsAt + EPS && q.pressed), blocked: Record<string, number> = {};
    // (motor.ts: a roll begins on a pressed step if combat allows it, the wait is over, and he stands or has an air dash left)
    for (const q of tries) {
      const by = q.mode === 'hurt' ? 'flinch' : !q.allow ? (q.stroke ? 'his stroke' : `his ${q.anim}`) : q.wait > FIXED_DT + EPS ? 'roll wait' : !q.ground && !q.dash ? 'in the air, no dash left' : `NOTHING KNOWN (${q.mode})`;
      blocked[by] = (blocked[by] ?? 0) + 1;
    }
    const was = lastRoll === null ? undefined : [...warnings].reverse().find((q) => q.at <= lastRoll + EPS), before = n > 0 ? warnings[n - 1] : null;
    missing.push({ seed, kind: w.kind, at: w.at, outcome: w.outcome, held: held || `pose '${pose?.anim ?? '?'}'`, sinceRoll: lastRoll === null ? null : due - lastRoll, rollFor: was?.kind ?? '-', before: before?.kind ?? '-', beforeOutcome: before?.outcome ?? null, gap: before ? w.at - endOf(before) : null, ground: pose?.ground ?? true, dash: pose?.dash ?? true, pressed: tries.length, blocked });
  }
  return { missing, warnings, stray, farthest: eye.farthest, log: v2 ? v2.warnings.filter((k) => k.shownAt < SECONDS) : [], strokes, launchers, burned };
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

/** version 2's own entry for this warning */
const logOf = (log: WarningLog[], w: Warning, cls: Cls) => log.find((q) => Math.abs(q.shownAt - (cls === 'phantom' ? WHITE_SIGN : 0) - w.at) < SLACK);
/** Version 2 logs every warning he noticed. ('too short': it left him no time, whatever he did) */
function answerV2(log: WarningLog[], w: Warning, cls: Cls, who: WhoV2): Warning['answer'] {
  const k = logOf(log, w, cls);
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

const CLASS = env.DODGE as Cls | undefined;
if (CLASS && !CLASSES[CLASS]) throw new Error(`no class '${CLASS}'`);
if (OUTSIDE && !V2) throw new Error(`the ${OUTSIDE.cls} needs DODGE_V=2: version 1 of the players does not know this class`);
/** Every answer whose roll never began, one line each, and what they have in common. */
function sayMissing(cls: Cls, name: WhoV2, all: Missing[], runs: Warning[][]): void {
  const count = (f: (q: Missing) => string) => { const n: Record<string, number> = {}; for (const q of all) n[f(q)] = (n[f(q)] ?? 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'; };
  say(`${cls} | ${name} | MISSING ROLLS ${all.length} (pressed for, never begun before the blow), hit ${all.filter((q) => q.outcome === 'hit').length} | he was in: ${count((q) => q.held)} | the enemy's attack before: ${count((q) => `${q.before}${q.beforeOutcome ? ` (${q.beforeOutcome})` : ''}`)}`);
  // (one warning after another, of ANY two: how often each order came at all, beside how often its second answer had no roll. The heavy's 'slash' is his SHOVE)
  const orders: Record<string, number> = {};
  for (const w of runs) for (let n = 1; n < w.length; n++) { const o = `${w[n - 1].kind} then ${w[n].kind}`; orders[o] = (orders[o] ?? 0) + 1; }
  say(`  by order, no roll of all such pairs: ${Object.entries(orders).sort((a, b) => b[1] - a[1]).map(([o, n]) => `${o} ${all.filter((q) => `${q.before} then ${q.kind}` === o).length} of ${n}`).join(', ')}`);
  say(`  as the roll should have begun: on the ground ${all.filter((q) => q.ground).length}, in the air with a dash left ${all.filter((q) => !q.ground && q.dash).length}, in the air without ${all.filter((q) => !q.ground && !q.dash).length}`);
  say(`  what refused it longest: ${count((q) => Object.entries(q.blocked).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'NEVER PRESSED on a step before the blow')}`);
  for (const q of all) say(`missing | ${cls} | ${name} | seed ${q.seed} | ${q.kind} at ${q.at.toFixed(2)} s, ${q.outcome} | in: ${q.held}, ${q.ground ? 'on the ground' : `in the air, ${q.dash ? 'a' : 'NO'} dash left`} | pressed on ${q.pressed} steps, refused by: ${Object.entries(q.blocked).map(([b, n]) => `${b} ${n}`).join(', ') || '-'} | ${q.sinceRoll === null ? 'no roll before' : `${q.sinceRoll.toFixed(2)} s after his last roll, at a ${q.rollFor}`} | before it: ${q.before}${q.beforeOutcome ? `, ${q.beforeOutcome}` : ''}${q.gap === null ? '' : `, its blow over ${q.gap.toFixed(2)} s before this warning`}`);
}
/** What only the classes from outside print, for one player. */
function sayOutside(cls: Cls, name: WhoV2, runs: Run[]): void {
  const log = runs.flatMap((q) => q.log), ws = runs.flatMap((q) => q.warnings), sum = (f: (q: Run) => number) => runs.reduce((a, q) => a + f(q), 0);
  for (const kind of [...new Set(log.map((k) => k.kind))].sort()) {
    const of = log.filter((k) => k.kind === kind), n = (fate: WarningLog['fate']) => of.filter((k) => k.fate === fate).length;
    say(`${cls} | ${name} | version 2's own log, '${kind}': noticed ${of.length}, too short ${n('too short')}, called off ${n('called off')}, no roll needed ${n('no roll needed')}`);
  }
  if (cls === 'wanderer') {
    const broken = ws.filter((w) => w.outcome === 'broken'), back = broken.filter((w) => w.leftFor !== null && !STOPPED.has(w.leftFor));
    say(`${cls} | ${name} | attacks he took back himself ${share(back.length, ws.length)}: ${[...new Set(ws.map((w) => w.kind))].sort().map((k) => `${k} ${back.filter((w) => w.kind === k).length}`).join(', ')} (with a leap away ${back.filter((w) => w.leftFor === 'leap').length}) | stopped by the player's blow ${broken.filter((w) => w.leftFor !== null && STOPPED.has(w.leftFor)).length}, neither seen ${broken.filter((w) => w.leftFor === null).length}`);
    const held = ws.filter((w) => w.madeAt !== null && w.rule.hold !== undefined && w.madeAt - w.at > w.rule.live + SLACK);
    say(`${cls} | ${name} | blows he held back past their time and then made ${held.length} | the player's heavy strokes ${sum((q) => q.strokes)}, launchers ${sum((q) => q.launchers)}`);
  }
  if (cls === 'sorcerer') say(`${cls} | ${name} | hits by ground a fan's bolts had lit ${sum((q) => q.burned)} (no warning's hit; a ring's ground counts as the ring's)`);
}
describe('how many warnings each standard player dodges, measured', () => {
  it.runIf(!!CLASS)(`DODGE RATES ${CLASS ?? ''}`, () => {
    const cls = CLASS!, runs = Number(env.DODGE_RUNS ?? (cls === 'archer' ? 72 : 24)); // (he is at the archer after one or two arrows: 24 runs gave 25 to judge);
    say(`${cls} | base ${env.ST_BASE ?? '?'} | commit ${env.SHA ?? '?'} | players, version ${V2 ? `2 (${VERSION})` : 1}: ${Object.entries(V2 ? PLAYERS_V2 : PLAYERS).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(' | ')}`);
    if (OUTSIDE) say(`${cls} | VERSION 2 OF THE PLAYERS ONLY: version 1 does not know this class | he starts ${OUTSIDE.near} to ${OUTSIDE.far} m away, alone${OUTSIDE.spawn ? `, spawned with ${JSON.stringify(OUTSIDE.spawn)}` : ''}`);
    const all: Record<string, Warning[]> = {};
    for (const name of NAMES) {
      const r = Array.from({ length: runs }, (_, k) => attempt(cls, name, k + 1));
      all[name] = r.flatMap((q) => q.warnings);
      say(`${cls}, ${name}: ${runs} runs of ${SECONDS} s, seeds 1 to ${runs} | warnings ${all[name].length}, judged ${all[name].filter(isJudged).length} | hits outside every warning's time ${r.reduce((a, q) => a + q.stray, 0)} (should be 0) | camera farthest ${Math.max(...r.map((q) => q.farthest)).toFixed(1)} m`);
      if (OUTSIDE) sayOutside(cls, name, r);
      if (V2 && name !== 'never') sayMissing(cls, name, r.flatMap((q) => q.missing), r.map((q) => q.warnings));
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
      if (env.DODGE_FROM || PASS !== null) say(`    by distance as it began: ${BANDS.map(([a, b]) => {
        const at = (q: Warning[]) => q.filter((w) => w.distance >= a && w.distance < b), mine = at(judged), his = at(control);
        return `${a} to ${b === Infinity ? 'the farthest' : b} m: dodged ${share(mine.filter((w) => w.outcome !== 'hit').length, mine.length)}, meant to answer ${mine.filter((w) => w.answer === 'meant').length} and still hit ${mine.filter((w) => w.answer === 'meant' && w.outcome === 'hit').length}, the control hit ${share(his.filter((w) => w.outcome === 'hit').length, his.length)}`;
      }).join(' | ')} | farthest ${Math.max(0, ...ws.map((w) => w.distance)).toFixed(1)} m`);
      if (PASS !== null) {
        const gone = judged.filter((w) => w.rolledAt !== null && w.outcome === 'hit');
        say(`    RUNS PAST HER at ${PASS} m: rolled ${judged.filter((w) => w.rolledAt !== null).length}, still hit ${gone.length}; did not roll ${judged.filter((w) => w.rolledAt === null).length}, hit ${judged.filter((w) => w.rolledAt === null && w.outcome === 'hit').length}`);
        for (const w of gone.slice(0, 40)) say(`      HIT DESPITE A ROLL: began ${w.rollInfo!.after.toFixed(2)} s after the draw, speed ${w.rollInfo!.speed.toFixed(1)} m/s, ${w.rollInfo!.angle === null ? 'standing' : `${w.rollInfo!.angle.toFixed(0)} deg to the line to her`}, roll ${w.rollWay}, ${w.rollInfo!.away.toFixed(1)} m away, hit ${(w.hitAt! - w.rolledAt!).toFixed(2)} s after the roll began${w.rollInfo!.struck ? `, struck ${w.rollInfo!.struck.on.toFixed(1)} m on in the roll's direction and ${w.rollInfo!.struck.side.toFixed(1)} m beside it from where it began` : ''}`);
      }
      if ((env.DODGE_FROM || PASS !== null) && V2) say(`    his roll against the way he was moving, hit of all: ${(['along', 'across', 'against', 'stood'] as const).map((o) => { const q = judged.filter((w) => w.rollWay === o); return `${o} ${q.filter((w) => w.outcome === 'hit').length} of ${q.length} (from beyond 30 m ${q.filter((w) => w.distance >= 30 && w.outcome === 'hit').length} of ${q.filter((w) => w.distance >= 30).length})`; }).join(', ')}`);
      const free = judged.filter((w) => !w.inStroke), caught = judged.filter((w) => w.inStroke), dodgedOf = (q: Warning[]) => q.filter((w) => w.outcome !== 'hit').length;
      say(`    began while he was inside a heavy stroke past its first ${STROKES.heavy.dodgeCancelUntil} s: ${share(caught.length, judged.length)}, dodged ${share(dodgedOf(caught), caught.length)} | THE REST: dodged ${share(dodgedOf(free), free.length)}`);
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
