// THE TWO PLAYERS EVERY STRETCH IS JUDGED BY, VERSION 4 (test-only): version 3 (stretchPlayersV2.testkit.ts, frozen) and FOUR ANSWERS MORE, which
// the Mechanics Lead fixed on 2026-12-24: a wisp's rush, a sorcerer's bolts, his rain of 24 balls, and the Sorceress's wave and lights.
// IN A FIGHT WITH NONE OF THE FOUR HE IS VERSION 3 STEP FOR STEP (v4control/control.test.ts holds it): the new answers draw only from a generator of
// their own (`v4Rng`), and only when such a cast begins. Decent and ordinary differ in them by `miss`, `reaction` and `spread` alone.
// What follows is version 3's own heading.
// The light swings and the habits
// are the standard players' (standardPlayers.copy.testkit.ts); he answers a warning by ONE rule for every class: he rolls as the blow is about to land, never sooner than
// he can react, and which way is in ONE table (ANSWERS below).
//   const lag = lagFrames(seed), him = stretchPlayerV4('decent' | 'ordinary' | 'never', { eye, seed, physics, view: viewOf(all) });
//   EVERY step, with every event since the last: queue.push(him.decide(senseFor(sim, player, foes, events))); send one once more than
//   `lag` wait (null: nothing to do). `heavies` is not needed: he reads the class from the view.
// Afterwards: `him.warnings` (what became of each warning he could notice) and `unknown` (class/kind pairs that are not in the table).
// NOT HERE: throwing at what the sword cannot reach (the harness's habit). NEVER: Phase in a fight, the charged circle, a stealth kill, a
// retreat, hiding.
import { FIXED_DT, type Action, type CharacterView, type InputState } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, forwardFromYaw, rightFromYaw, Rng, yawOf, type Vec3 } from '../../core/math';
import { withAbilities, type BotSense } from '../combat/bench';
import { BERSERKER } from '../berserker/tuning';
import { ARCHER, HEAVY, NINJA } from '../shared/tuning';
import { WANDERER } from '../wanderer/tuning';
import { WISP } from '../wisp/wisp';
import { fighterBot } from '../combat/fighter';
import { lagFrames, type StandardOptions } from './standardPlayers.copy.testkit';

// TWO REPAIRS (the Mechanics Lead, 2026-12-23 02:54, for every class; his numbers untouched), after the first dodge rates had shown the heavy
// samurai outside (54 % / 43 %: the roll was pressed inside the player's own heavy stroke, which it cannot cancel):
//   1. one stroke per lesson: after a heavy stroke the guard must turn 1 / 2 of his light swings again before the next one;
//   2. a roll that did not begin is pressed again on every step until it begins or the blow has landed.
// VERSION 3 (the Mechanics Lead, 2026-12-23 06:14): no copy of an enemy's number is left in here that the players can read from the warning itself
// or from the enemy's own table; how they play is unchanged. WHAT STAYS BY HAND is a coder's judgement, and each says whose: the heavy's thrust, the
// white's first sign, the ronin's 'no roll before 0.5 s', the sorcerer's fan, how near they mind a blow at close
// quarters, the rolls that start 0.11 to 0.15 s before the blow, and how far ahead of himself an enemy or his shuriken hits. A HABIT and no copy:
// they throw only within 24 m (THROW_WITHIN), whatever their shuriken's reach.
export const VERSION = 'stretch players v4b, 2026-12-24';

export type WhoV2 = 'decent' | 'ordinary' | 'never';
export interface PlayerV2 {
  /** s from a warning's first sign to the soonest press; his hands' delay comes on top */
  reaction: number;
  /** ± s around the moment he means to press */
  spread: number;
  /** the share of warnings he never answers */
  miss: number;
  /** light swings of his an enemy's guard must have turned before he answers that guard with the heavy stroke */
  guardTurns: number;
  /** false: he answers no warning at all (the control) */
  answers: boolean;
}
const DECENT_V2: PlayerV2 = { reaction: 0.25, spread: 0.04, miss: 0.2, guardTurns: 1, answers: true };
export const PLAYERS_V2: Readonly<Record<WhoV2, PlayerV2>> = {
  decent: DECENT_V2,
  ordinary: { reaction: 0.33, spread: 0.08, miss: 0.4, guardTurns: 2, answers: true },
  never: { ...DECENT_V2, answers: false },
};
/** AIM: the roll STARTS this long before the blow lands, s, unless the table gives another lead. */
export const AIM = 0.1;
/** A roll that starts later than this before the blow is `too short`; one roll covers what lands from COVER_FROM to COVER_TO s after its start. */
export const COVER_FROM = 0.03;
export const COVER_TO = 0.3;
/** A white's portal is not drawn: its first sign is its body reading as a person, this long after its `enemyTelegraph`, s. SOURCE: Characters'
 *  measurement of the hood, set by the Mechanics Lead 2026-12-22 23:45. If the fade-in changes: here, nowhere else. */
export const WHITE_SIGN = 0.2;

/** 'toward' = at him and through; 'away' = back from him; 'aside' = left or right of where the camera looks; 'sideways' = the same, but
 *  square to the line to him; 'left' = the player's own left, facing him; 'out' = straight out of the mark; 'face' = turn to him, no roll. */
export type Way = 'toward' | 'away' | 'aside' | 'sideways' | 'left' | 'out' | 'face';
export interface WarningLog {
  id: number;
  cls: string;
  kind: string;
  /** sim s: the first sign, the blow, the press he means, the press he made */
  shownAt: number;
  landsAt: number;
  wantedAt: number;
  askedAt: number | null;
  way: Way;
  fate: 'open' | 'missed by the dice' | 'asked' | 'called off' | 'too short' | 'no roll needed';
}

/** `d`: m to the enemy now; `t`: s since the warning's event; `duration`: the event's own. */
interface Moment { d: number; t: number; duration: number }
export interface Answer {
  /** when the blow lands, s after the warning's event (which is the first sign, except a white's) */
  lands(m: Moment): number;
  /** the roll starts this long before the blow, s (default AIM) */
  lead?: number;
  /** instead of a lead: the roll starts this long after the event, s */
  rollAt?: number;
  /** (v4) instead of all of them: he presses as soon as he has noticed it, his reaction ± his spread after the first sign */
  onNotice?: boolean;
  /** instead of both: the roll starts this long after the first projectile left him, s */
  afterRelease?: number;
  /** the roll never starts sooner than this after the event, s */
  notBefore?: number;
  way: Way;
  /** he notices it only from an enemy this near at its first sign, m */
  within: number;
  /** what he sends flies on without him: once it has left, his death or a stagger calls nothing off */
  flies?: boolean;
  /** he crosses the ground to strike: `lands` follows the distance, and the warning is over when he stops */
  runs?: boolean;
  /** only for a player who stands, or moves within 30° of the line to or from him */
  onlyInLine?: boolean;
}
/** the blow lands as the warning ends: its own duration */
const told = (m: Moment) => m.duration;
/** … on the first step of the game at or after it (a red's 0.42 s end between two steps) */
const onStep = (t: number) => Math.ceil(t / FIXED_DT - 1e-9) * FIXED_DT;
/** a red's shuriken leaves his hand one step after his warning ends (the enemies' coder) */
const leaves = (duration: number) => onStep(duration) + FIXED_DT;
/** her aim freezes `aimLock` before the arrow leaves; the roll starts 0.1 s after that (the archer's coder: 0.7 to 0.8 s) */
const PAST_HER_AIM = ARCHER.drawTelegraph - ARCHER.aimLock + 0.1;
/** A strike that must first run to him: it sets off as the warning ends (`start`) and covers what is left of the ground at `speed`. (Before it
 *  sets off this is start + (d − reach) / speed; after that the ground still to cover counts from NOW.) */
const run = (reach: number, speed: number) => (m: Moment) => Math.max(m.duration, m.t) + Math.max(0, m.d - reach) / speed;

/** what the game's own dodge cue adds to an archer's reach, m; here to every attack that crosses the ground */
const CUE_REACH = 2;
/** THE TABLE, from each class's own coder: `class/telegraph` (a sorcerer's fire: and its castPattern). Seconds after the first sign. */
export const ANSWERS: Readonly<Record<string, Answer | undefined>> = {
  'blade/slash': { lands: (m) => onStep(m.duration), way: 'toward', within: 3.2 },
  // sideways, and only if he stands or moves within 30° of the line to or from the thrower; never before it has left the hand
  'blade/throw': { lands: (m) => leaves(m.duration) + Math.max(0, m.d - 0.5) / NINJA.shurikenSpeed, notBefore: leaves(NINJA.throwTelegraph), way: 'sideways', within: NINJA.throwRangeMax + CUE_REACH, flies: true, onlyInLine: true },
  'bandit/slash': { lands: told, way: 'toward', within: 3.2 },
  'lieutenant/slash': { lands: told, way: 'toward', within: 4 },
  'lieutenant/sweep': { lands: told, way: 'toward', within: 4 },
  // (AMENDED 2026-12-23 03:50, the Mechanics Lead's ruling: how far off he answers her draw follows her bow; it was 30, her reach that day)
  // the coder gives the ROLL's start, 0.75 s, and no landing: it is put AIM after that
  'archer/shoot': { lands: () => PAST_HER_AIM + AIM, rollAt: PAST_HER_AIM, way: 'sideways', within: Math.max(ARCHER.maxRange, ARCHER.longBow.maxRange) + CUE_REACH, flies: true },
  'archer/slash': { lands: told, lead: 0.15, way: 'away', within: 2.5 },
  'berserker/slam': { lands: (m) => m.duration + BERSERKER.chop.flight, lead: 0.15, way: 'aside', within: BERSERKER.chop.maxRange + CUE_REACH },
  // (the second swing, comboIndex >= 1, is NO warning of its own: see `decide`)
  'berserker/slash': { lands: told, lead: 0.15, way: 'toward', within: 3.2 },
  'berserker/rush': { lands: run(0.9, BERSERKER.rush.speed), lead: 0.15, way: 'aside', within: BERSERKER.rush.maxRange + CUE_REACH, runs: true },
  // the ronin on the road
  'wanderer/rush': { lands: run(1, WANDERER.draw.speed), lead: 0.15, notBefore: 0.5, way: 'left', within: WANDERER.draw.maxRange + CUE_REACH, runs: true },
  'wanderer/slash': { lands: told, lead: 0.15, way: 'toward', within: 3.2 },
  'wanderer/throw': { lands: (m) => m.duration, way: 'face', within: 20 },
  // from the bolts leaving him (his first `throw` event); until then the landing is a guess from the event's duration
  'sorcerer/fire/fan': { lands: (m) => m.duration + 0.36 + AIM, afterRelease: 0.36, way: 'sideways', within: 25, flies: true },
  // out of the mark (`groundTell`) as soon as the reaction allows; the landing is the mark's own
  'sorcerer/fire/ring': { lands: (m) => m.duration, way: 'out', within: Infinity },
  // a white, out of a portal or on foot: the landing from its event, the reaction from WHITE_SIGN after it
  'phantom/leap': { lands: told, way: 'toward', within: 20 },
  'heavy/sweep': { lands: told, lead: 0.11, way: 'toward', within: 5.5 },
  'heavy/slam': { lands: told, lead: 0.12, way: 'aside', within: 5.5 },
  // 0.79 at 3 m rising to 0.88 at 6 m and more
  'heavy/thrust': { lands: (m) => 0.79 + (0.09 * Math.max(0, Math.min(3, m.d - 3))) / 3, rollAt: 0.61, way: 'aside', within: HEAVY.thrust.maxRange + CUE_REACH },
  // his shove
  'heavy/slash': { lands: told, way: 'toward', within: 3.2 },
  // (v4) its lane is fixed as the warning begins: out of it at once
  'wisp/rush': { lands: told, onNotice: true, way: 'sideways', within: WISP.charge.maxLen + CUE_REACH },
};
/** Whatever is not in the table: a bandit's swing with the event's own duration. */
const LIKE_A_BANDIT: Answer = { lands: (m) => m.duration, way: 'toward', within: 3.2 };
/** Every `class/telegraph` met that is not in the table, for the harness to print. */
export const unknown = new Set<string>();

/** An enemy's view, read loosely: some of these classes and fields may not be in the contract. */
interface Loose {
  ninjaClass?: string;
  boss?: string;
  kind?: string;
  anim: string;
  comboIndex?: number;
  telegraph?: string;
  attackPhase?: string;
  castPattern?: string;
  castPhase?: string;
  exposed?: boolean;
  guard?: string;
  stance?: string;
  /** (v4) the Sorceress's wave, while it stands */
  petalWave?: { yaw: number };
}
const loose = (v: CharacterView): Loose => v as unknown as Loose;
/** (an absent class is a blade, by the contract; a boss has none and goes by its own name) */
const classOf = (v: CharacterView): string => {
  const q = loose(v);
  return q.ninjaClass ?? q.boss ?? (q.kind === 'ninja' ? 'blade' : (q.kind ?? 'blade'));
};
/** The attack itself is under way. */
const STRIKING = new Set(['attack', 'sweep', 'slam', 'thrust', 'shove', 'rush', 'leapStrike', 'shadowStep', 'throw', 'bowRelease', 'cast']);
/** He can no longer strike. */
const DOWNED = new Set(['dead', 'assassinated', 'finished', 'stagger', 'hurt', 'knockdown', 'launched', 'getUp']);
const striking = (q: Loose): boolean => STRIKING.has(q.anim) || q.attackPhase === 'active' || q.castPhase === 'release';

/** the habits' numbers */
const SWORD_REACH = 3; // m, decentBot's
const HEAVY_EVERY = 0.25; // s between presses while no stroke has come of the last
const HEAVY_BUSY = new Set(['heavyAttack', 'dodge', 'recoil', 'hurt', 'finisher']);
const THROW_EVERY = 0.45; // s, the harness's
const THROW_WITHIN = 24; // m, the harness's
const EXPOSED_WITHIN = 4; // m
const FAN_DOWN = 0.9; // s after its bolts left him
const MOVING = 1; // m/s: slower than this he stands
const IN_LINE = Math.cos(Math.PI / 6);
const MARK_MARGIN = 0.5; // m past the mark's edge (his box's half-diagonal, 0.49)
const FACING = 0.3; // rad: near enough to call it facing him
const EPS = 1e-9;

// ---- (v4) the casts he answers with his feet
const RAIN_CLEAR = 1.6; // m from every ball of the rain, on the ground
const LIGHT_CLEAR = 1.4; // m from a light and from the line it flies
const BOLT_ROLL = 0.3; // s before the nearest bolt arrives
const RUN_ON = 0.3; // s he runs on after the last bolt that could still meet him
const SAME_CAST = 2; // s with nothing of it in the air, and no new warning: what comes then is another cast
const SPRINT_FROM = 2.5; // m: a shorter way he runs without sprinting
const STEPS_OUT = [1.8, 2.4, 3, 3.6, 4.2, 4.8, 5.4, 6]; // m, twelve directions each
const STEPS_ASIDE = [0.8, 1.4, 2, 2.6, 3.2, 4, 5, 6];
type CastKind = 'wave' | 'rain' | 'lights' | 'bolts';
/** which he answers first when several are at him */
const CASTS: readonly CastKind[] = ['wave', 'rain', 'lights', 'bolts'];
const CAST_WAY: Readonly<Record<CastKind, Way>> = { wave: 'away', rain: 'out', lights: 'sideways', bolts: 'sideways' };
/** An enemy's projectile, read loosely: 'light', `ownerId` and `hangLeft` may not be in the contract. */
interface Ball { id: number; kind: string; ownerId?: number; pos: Vec3; vel: Vec3; hangLeft?: number }
interface Cast {
  id: number;
  kind: CastKind;
  log: WarningLog;
  missed: boolean;
  /** sim s: his answer begins; the last step on which something of it could still meet him */
  at: number;
  seen: number;
  side: 'left' | 'right';
  /** the caster, as last seen; the wave's heading */
  from: Vec3;
  yaw: number;
  /** its balls, by id; those in the air now */
  balls: Set<number>;
  here: Ball[];
  /** the bolts a roll of his has covered */
  rolled: Set<number>;
  goal: Vec3 | null;
}
const hanging = (q: Ball): boolean => Math.hypot(q.vel.x, q.vel.y, q.vel.z) < 0.2 && q.pos.y > 6;
const falling = (q: Ball): boolean => q.vel.y < -5;
const flat = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);
/** It flies, and `p` is behind it. */
const passed = (q: Ball, p: Vec3): boolean => {
  const sp = Math.hypot(q.vel.x, q.vel.z);
  return sp > 0.2 && (p.x - q.pos.x) * q.vel.x + (p.z - q.pos.z) * q.vel.z < -0.5 * sp;
};
/** s until it is where he stands */
const eta = (q: Ball, p: Vec3): number => flat(q.pos, p) / Math.max(1, Math.hypot(q.vel.x, q.vel.z));
/** m from `p` to a light and to the line ahead of it (one that hangs has no line yet) */
const offLine = (q: Ball, p: Vec3): number => {
  const sq = q.vel.x ** 2 + q.vel.z ** 2, x = p.x - q.pos.x, z = p.z - q.pos.z;
  const u = sq < 0.04 ? 0 : Math.max(0, (x * q.vel.x + z * q.vel.z) / sq);
  return Math.hypot(x - q.vel.x * u, z - q.vel.z * u);
};
/** The same input, standing still. */
const stand = (i: InputState): InputState => ({
  ...i,
  down: { ...i.down, forward: false, back: false, left: false, right: false, sprint: false, jump: false },
  pressed: { ...i.pressed, jump: false },
  move: { x: 0, y: 0 },
});

interface Mark { a: Vec3; radius: number; from: number; at: number; end: number; tellId: number | null }
interface Live {
  log: WarningLog;
  /** the warning's event, sim s, and its length */
  from: number;
  duration: number;
  missed: boolean;
  /** −1 … 1, his spread's share */
  u: number;
  /** the side he takes when he is not moving to one */
  leftward: boolean;
  /** the table's row, once it is known (a sorcerer's waits for its pattern) */
  row: Answer | null;
  /** m at the first sign (null: not shown yet) */
  firstD: number | null;
  noticed: boolean;
  /** the enemy as last seen */
  d: number;
  pos: Vec3;
  /** his telegraph has been in the view; his attack has begun; his first projectile has left (sim s) */
  told: boolean;
  began: boolean;
  releasedAt: number | null;
  over: boolean;
}

export function stretchPlayerV4(who: WhoV2, o: StandardOptions): { decide(s: BotSense): InputState | null; warnings: WarningLog[] } {
  const set = PLAYERS_V2[who], delay = lagFrames(o.seed) * FIXED_DT;
  // two numbers a warning, noticed or not and whatever the class; the side has a generator of its own
  const dice = new Rng(o.seed * 4409 + 101), sides = new Rng(o.seed * 2719 + 53);
  const warnings: WarningLog[] = [];
  let live: Live[] = [];
  const marks = new Map<number, Mark>(), fanAt = new Map<number, number>(), turned = new Map<number, number>();
  /** a roll he has pressed that has not begun: he presses on until it does, or the blow has landed */
  let pressing: { k: Live; since: number } | null = null;
  /** the enemy his last heavy stroke was meant for */
  let strokeAt = -1;
  let fleeing: { id: number; mark: Mark } | null = null, facing: { id: number; until: number } | null = null;
  let heavyAt = -Infinity, throwAt = -Infinity, jumpAt = -Infinity, airSwingAt = -Infinity;
  // his sword: decentBot's light swings; no strike is answered in there
  const sword = fighterBot({ eye: o.eye, seed: o.seed, physics: o.physics, view: o.view, notice: () => null });
  let now: InputState | null = null;
  const powers = withAbilities(() => () => now!)(new Rng(o.seed));
  // (v4) three numbers a cast, drawn as it begins; nothing else in here draws from it, and these answers draw from nothing else
  const v4Rng = new Rng(o.seed * 9137 + 13);
  const casts = new Map<string, Cast>();
  /** the last fire warning of each enemy; who threw each projectile; those met so far; whose first bolt has just left him, and when */
  const tells = new Map<number, WarningLog>(), thrown = new Map<number, number>(), met = new Set<number>(), released = new Map<number, number>();
  /** on this step: a roll of his has begun; he stands where he is safe and stays there */
  let rollBegan = false, still = false;

  const close = (k: Live, fate: WarningLog['fate']) => {
    k.over = true;
    if (k.log.fate === 'open') k.log.fate = fate;
  };
  /** A warning withdrawn: not what already flies. */
  const callOff = (id: number, all = true) => {
    for (const k of live) if (k.log.id === id && !k.over && k.releasedAt === null && (all || !k.began)) close(k, 'called off');
  };

  function hear(s: BotSense): void {
    rollBegan = still = false; // (v4)
    for (const e of s.events) {
      const p = e.p as { enemyId?: number; ownerId?: number; actorId?: number; attackerId?: number; targetId?: number; kind?: string; duration?: number; dangerStart?: number; startTime?: number; radius?: number; a?: Vec3; tellId?: number; guard?: boolean; reason?: string; id?: number; projectileId?: number; style?: string; damage?: number };
      if (e.type === 'dodge' && p.id === s.me.id) rollBegan = true; // (v4)
      if (e.type === 'dodge' && p.id === s.me.id) pressing = null;
      else if (e.type === 'hit' && p.targetId === s.me.id && p.attackerId === pressing?.k.log.id && (p.damage ?? 0) > 0) pressing = null;
      else if (e.type === 'swipe' && p.ownerId === s.me.id && (p.style === 'heavy' || p.style === 'launcher')) turned.delete(strokeAt); // (repair 1)
      if (e.type === 'enemyTelegraph') {
        const id = p.enemyId!, kind = p.kind!, duration = p.duration ?? 0;
        if (duration <= 0) { callOff(id); continue; }
        const v = o.view(id), cls = v ? classOf(v) : '';
        if (v && cls === 'berserker' && kind === 'slash' && (loose(v).comboIndex ?? 0) >= 1) continue; // (his second swing)
        const missed = dice.next() < set.miss, u = dice.next() * 2 - 1, leftward = sides.next() < 0.5;
        callOff(id, false); // (a new warning: the last one, if its attack never began, is off)
        if (!v) continue;
        live.push({
          log: { id, cls, kind, shownAt: e.time + (cls === 'phantom' ? WHITE_SIGN : 0), landsAt: e.time + duration, wantedAt: e.time + duration, askedAt: null, way: 'toward', fate: 'open' },
          from: e.time, duration, missed, u, leftward, row: null, firstD: null, noticed: false, d: s.dist(v), pos: { ...v.pos }, told: false, began: false, releasedAt: null, over: false,
        });
        if (kind === 'fire') tells.set(id, live[live.length - 1].log); // (v4)
      } else if (e.type === 'teleportCancelled') {
        if (p.reason !== 'feint') callOff(p.actorId!); // (a feint closes the false portals, not the strike)
      } else if (e.type === 'groundTell' && p.radius !== undefined && p.a) {
        const from = p.startTime ?? e.time, length = p.duration ?? 0;
        marks.set(p.ownerId!, { a: { ...p.a }, radius: p.radius, from, at: from + (p.dangerStart ?? length), end: from + length, tellId: p.tellId ?? null });
      } else if (e.type === 'groundTellCancel') {
        const m = marks.get(p.ownerId!);
        if (!m || m.tellId === null || m.tellId !== p.tellId) continue;
        marks.delete(p.ownerId!);
        if (fleeing?.mark === m) fleeing = null;
        for (const k of live) if (k.log.id === p.ownerId && k.row?.way === 'out') close(k, 'called off');
      } else if (e.type === 'throw') {
        const v = o.view(p.ownerId!);
        if (v && classOf(v) === 'sorcerer' && loose(v).castPattern !== 'ring' && e.time - (fanAt.get(p.ownerId!) ?? -Infinity) > FAN_DOWN) fanAt.set(p.ownerId!, e.time);
        for (const k of live) if (k.log.id === p.ownerId && !k.over && k.releasedAt === null && (!k.row || k.row.flies)) (k.releasedAt = e.time), (k.began = true);
        if (p.projectileId !== undefined) thrown.set(p.projectileId, p.ownerId!); // (v4)
        if (v && p.kind === 'fireBolt' && classOf(v) === 'sorcerer' && loose(v).castPattern === 'bolts') released.set(p.ownerId!, e.time); // (v4)
      } else if (e.type === 'deflect' && p.attackerId === s.me.id && p.guard === true && (p.kind === undefined || p.kind === 'swipe')) {
        turned.set(p.targetId!, (turned.get(p.targetId!) ?? 0) + 1);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------- (v4) the casts he answers with his feet
  /** A fire that is no row of the table: `gather` takes it up when there is something to see. */
  function byFoot(k: Live, v: CharacterView | null): boolean {
    if (k.log.kind !== 'fire' || !v) return false;
    const { castPattern, petalWave } = loose(v), his = k.log.cls === 'sorcerer';
    return castPattern === 'lights' || (castPattern === 'bolts' && his) || (castPattern === 'line' && (his || petalWave !== undefined));
  }
  /** The cast this belongs to: the one under way, or a new one, and with it his one throw of the dice for it. */
  function castOf(s: BotSense, kind: CastKind, id: number, shownAt: number): Cast {
    const name = `${kind}/${id}`, old = casts.get(name), tell = tells.get(id);
    if (old && (s.t - old.seen <= 2 * FIXED_DT + EPS || ((!tell || tell === old.log) && s.t - old.seen <= SAME_CAST))) {
      old.seen = s.t;
      return old;
    }
    const missed = v4Rng.next() < set.miss, u = v4Rng.next() * 2 - 1, side = v4Rng.next() < 0.5 ? 'left' : 'right';
    const v = o.view(id);
    const log: WarningLog = tell && tell !== old?.log ? tell : { id, cls: v ? classOf(v) : '', kind: 'fire', shownAt, landsAt: shownAt, wantedAt: shownAt, askedAt: null, way: 'out', fate: 'open' };
    // (one answer to a cast: the table's, if it had taken this for a fan, is off)
    for (const k of live) if (k.log.id === id && k.log.kind === 'fire') k.over = true;
    if (pressing && pressing.k.log.id === id && pressing.k.log.kind === 'fire') pressing = null;
    const at = shownAt + set.reaction + u * set.spread;
    log.way = CAST_WAY[kind];
    log.wantedAt = at;
    log.askedAt = null;
    log.fate = missed ? 'missed by the dice' : 'open';
    if (!warnings.includes(log)) warnings.push(log);
    const c: Cast = { id, kind, log, missed, at, seen: s.t, side, from: { ...(v?.pos ?? s.me.pos) }, yaw: 0, balls: new Set(), here: [], rolled: new Set(), goal: null };
    casts.set(name, c);
    return c;
  }
  /** Every step: which casts there are, and what of each is in the air. */
  function gather(s: BotSense): void {
    for (const e of s.enemies) {
      const wave = loose(e).petalWave;
      if (wave) castOf(s, 'wave', e.id, s.t).yaw = wave.yaw;
    }
    for (const [id, t] of released) castOf(s, 'bolts', id, t);
    released.clear();
    const air = new Map<number, Ball>();
    for (const raw of s.projectiles) {
      const q = raw as unknown as Ball;
      if (q.kind !== 'fireBolt' && q.kind !== 'light') continue;
      air.set(q.id, q);
      const first = !met.has(q.id), owner = q.ownerId ?? thrown.get(q.id);
      met.add(q.id);
      if (q.kind === 'light') {
        if (first) castOf(s, 'lights', owner ?? nearest(s, (e) => loose(e).castPattern === 'lights')?.id ?? -1, s.t).balls.add(q.id);
        continue;
      }
      const id = owner ?? nearest(s, (e) => classOf(e) === 'sorcerer' && loose(e).castPattern === 'fan')?.id;
      const v = id === undefined ? null : o.view(id);
      if (id === undefined || !v || classOf(v) !== 'sorcerer') continue;
      const rain = casts.get(`rain/${id}`);
      if (rain?.balls.has(q.id)) continue;
      if (hanging(q) || (falling(q) && rain && s.t - rain.seen <= 2 * FIXED_DT + EPS)) castOf(s, 'rain', id, s.t).balls.add(q.id);
      else if (first && loose(v).castPattern === 'bolts') castOf(s, 'bolts', id, s.t).balls.add(q.id);
    }
    for (const c of casts.values()) {
      const v = o.view(c.id);
      if (v) c.from = { ...v.pos };
      c.here = [...c.balls].flatMap((id) => air.get(id) ?? []);
      // (a ball of the rain counts until it is down; what flies along the ground until it is past him)
      if (c.kind !== 'rain') c.here = c.here.filter((q) => !passed(q, s.me.pos));
      if (c.here.length) c.seen = s.t;
      if (rollBegan) for (const q of c.here) if (eta(q, s.me.pos) <= COVER_TO) c.rolled.add(q.id);
      if (set.answers && c.log.fate === 'open' && s.t - c.seen > RUN_ON) c.log.fate = 'called off';
    }
  }
  /** Can he run `d` m that way: nothing solid between, no drop, no water? */
  function free(s: BotSense, way: Vec3, d: number): boolean {
    const p = s.me.pos, x = p.x + way.x * d, z = p.z + way.z * d;
    if (!o.physics.lineOfSight(s.chest(s.me), { x, y: p.y + 1, z })) return false;
    const y = o.physics.groundHeight(x, z, p.y + 1).y, w = o.physics.waterAt(x, z);
    return y > p.y - 1 && !(w && w.surfaceY > y);
  }
  /** To the nearest place at least `need` m clear, and there he stays. null: he is there (`still`). */
  function toClear(s: BotSense, c: Cast, clear: (p: Vec3) => number, need: number, radii: readonly number[], base: number): InputState | null {
    const me = s.me.pos;
    if (clear(me) < need) {
      if (!c.goal || clear(c.goal) < need || flat(c.goal, me) < 0.2) {
        c.goal = null;
        let most = clear(me); // (no such place: the clearest there is, if it is better than here)
        for (const r of radii) {
          for (let k = 0; k < 12; k++) {
            const way = forwardFromYaw(base + (k * Math.PI) / 6), p = { x: me.x + way.x * r, y: me.y, z: me.z + way.z * r }, m = clear(p);
            if (m > most + EPS && free(s, way, r)) (most = m), (c.goal = p);
          }
          if (most >= need) break;
        }
      }
      if (c.goal) return scriptedInput(flat(c.goal, me) > SPRINT_FROM ? ['forward', 'sprint'] : ['forward'], [], [], yawOf({ x: c.goal.x - me.x, y: 0, z: c.goal.z - me.z }));
    }
    c.goal = null;
    still = true;
    return null;
  }
  /** Across his line, and a roll the same way as the nearest bolt comes in. */
  function across(s: BotSense, c: Cast): InputState {
    const me = s.me.pos, r = rightFromYaw(yawOf({ x: c.from.x - me.x, y: 0, z: c.from.z - me.z }));
    const ok = (side: Cast['side']) => free(s, side === 'right' ? r : { x: -r.x, y: 0, z: -r.z }, 2.5);
    const other = c.side === 'left' ? 'right' : 'left';
    if (!ok(c.side) && ok(other)) c.side = other;
    const near = c.here.some((q) => !c.rolled.has(q.id) && eta(q, me) <= BOLT_ROLL);
    return s.aim(s.chest({ pos: c.from }), [c.side, 'sprint'], near ? ['dodge'] : []);
  }
  function byFeet(s: BotSense): InputState | null {
    for (const kind of CASTS) {
      for (const c of casts.values()) {
        if (c.kind !== kind || c.missed || s.t < c.at - EPS || s.t - c.seen > (kind === 'bolts' ? RUN_ON : 0) + EPS) continue;
        if (kind === 'bolts' && still) continue; // (he does not run out from between the balls of a rain)
        let i: InputState | null;
        if (kind === 'wave') i = scriptedInput(['forward', 'sprint'], [], [], c.yaw);
        else if (kind === 'bolts') i = across(s, c);
        else {
          const line = yawOf({ x: c.from.x - s.me.pos.x, y: 0, z: c.from.z - s.me.pos.z });
          // (of six lights the three that fly, or fly first; then the other three)
          const next = kind === 'rain' ? c.here : [...c.here].sort((a, b) => (a.hangLeft ?? 0) - (b.hangLeft ?? 0) || a.id - b.id).slice(0, 3);
          const clear = (p: Vec3) => next.reduce((m, q) => Math.min(m, kind === 'rain' ? flat(q.pos, p) : offLine(q, p)), Infinity);
          i = kind === 'rain' ? toClear(s, c, clear, RAIN_CLEAR, STEPS_OUT, line) : toClear(s, c, clear, LIGHT_CLEAR, STEPS_ASIDE, line + Math.PI / 2);
        }
        if (!i) {
          if (c.log.fate === 'open') c.log.fate = 'no roll needed';
          continue;
        }
        c.log.askedAt ??= s.t;
        c.log.fate = 'asked';
        return i;
      }
    }
    return null;
  }

  /** The table's row for it; null while a sorcerer has not shown which fire it is. */
  function rowOf(k: Live, v: CharacterView | null): Answer | null {
    let key = `${k.log.cls}/${k.log.kind}`;
    if (key === 'sorcerer/fire') {
      const m = marks.get(k.log.id);
      const pattern = (v ? loose(v).castPattern : undefined) ?? (m && m.from >= k.from - 0.05 ? 'ring' : k.releasedAt !== null ? 'fan' : null);
      if (pattern === null) return null;
      key += `/${pattern}`;
    }
    const row = ANSWERS[key];
    if (!row) unknown.add(key);
    return row ?? LIKE_A_BANDIT;
  }

  /** Every open warning against the enemy as he is now: off, over, noticed, and when it lands. */
  function watch(s: BotSense): void {
    for (const k of live) {
      if (k.over) continue;
      const id = k.log.id, v = o.view(id), q = v ? loose(v) : null;
      if (v) (k.d = s.dist(v)), (k.pos = { ...v.pos });
      if (k.releasedAt === null) {
        if (!q || DOWNED.has(q.anim)) { close(k, 'called off'); continue; }
        const telling = q.telegraph === k.log.kind || (k.log.cls === 'sorcerer' && (q.castPhase === 'rise' || q.castPhase === 'charge'));
        if (telling) k.told = true;
        if (striking(q) || (k.told && !telling && q.anim === 'recover')) k.began = true;
        if (k.told && !telling && !k.began) { close(k, 'called off'); continue; }
        if (k.row?.runs && k.began && !telling && !striking(q)) { close(k, 'no roll needed'); continue; } // (he ran past, or fell short)
      }
      if (k.firstD === null && s.t >= k.log.shownAt - EPS) k.firstD = k.d;
      if (!k.row && byFoot(k, v)) { k.over = true; continue; } // (v4)
      k.row ??= rowOf(k, v);
      if (k.firstD === null || !k.row) {
        if (s.t > k.from + k.duration + 1) k.over = true;
        continue;
      }
      if (!k.noticed) {
        if (k.firstD > k.row.within) { k.over = true; continue; }
        k.noticed = true;
        k.log.way = k.row.way;
        warnings.push(k.log);
      }
      time(k, s.t);
      if (k.missed) close(k, 'missed by the dice');
      else if (s.t > k.log.landsAt + 1) { // (nothing came of it; the control's stay open)
        if (set.answers) close(k, 'called off');
        else k.over = true;
      }
    }
    live = live.filter((k) => !k.over);
  }

  /** When it lands, and when he means to press for it. */
  function time(k: Live, t: number): void {
    const row = k.row!, soonest = k.log.shownAt + set.reaction;
    k.log.landsAt = k.from + row.lands({ d: k.d, t: t - k.from, duration: k.duration });
    if (row.way === 'face') { k.log.wantedAt = soonest; return; }
    if (row.onNotice) { k.log.wantedAt = soonest + k.u * set.spread; return; } // (v4)
    if (row.way === 'out') {
      const m = markOf(k);
      if (m) k.log.landsAt = m.at;
      k.log.wantedAt = Math.max(soonest, (m?.from ?? k.from) + set.reaction);
      return;
    }
    let start = row.rollAt !== undefined ? k.from + row.rollAt : k.log.landsAt - (row.lead ?? AIM);
    if (row.afterRelease !== undefined) {
      if (k.releasedAt !== null) k.log.landsAt = k.releasedAt + row.afterRelease + AIM;
      start = k.log.landsAt - AIM;
    }
    start = Math.max(start + k.u * set.spread, k.from + (row.notBefore ?? 0));
    k.log.wantedAt = Math.max(start - delay, soonest);
  }
  const markOf = (k: Live): Mark | null => {
    const m = marks.get(k.log.id);
    return m && m.from >= k.from - 0.05 ? m : null;
  };

  /** He stands, or moves within 30° of the line to or from `p`. */
  function inLine(s: BotSense, p: Vec3): boolean {
    const v = s.me.vel, sp = Math.hypot(v.x, v.z), x = p.x - s.me.pos.x, z = p.z - s.me.pos.z, d = Math.hypot(x, z);
    return sp < MOVING || d < 0.1 || Math.abs(v.x * x + v.z * z) >= IN_LINE * sp * d;
  }
  function rollFor(k: Live, s: BotSense): InputState {
    const at = s.chest({ pos: k.pos }), way = k.row!.way;
    if (way === 'toward') return s.aim(at, ['forward'], ['dodge']);
    if (way === 'away') return s.aim(at, ['back'], ['dodge']);
    if (way === 'left') return s.aim(at, ['left'], ['dodge']);
    const yaw = way === 'sideways' ? yawOf({ x: k.pos.x - s.me.pos.x, y: 0, z: k.pos.z - s.me.pos.z }) : o.eye.view().yaw;
    const r = rightFromYaw(yaw), over = s.me.vel.x * r.x + s.me.vel.z * r.z;
    const side: Action = over > MOVING ? 'right' : over < -MOVING ? 'left' : k.leftward ? 'left' : 'right';
    return way === 'sideways' ? s.aim(at, [side], ['dodge']) : scriptedInput([side], ['dodge'], [], yaw);
  }
  /** THE RULE: of the open warnings the one that lands first; he rolls once its time has come. */
  function roll(s: BotSense): InputState | null {
    const mine = live.filter((k) => k.row && k.row.way !== 'out' && k.row.way !== 'face' && (k.row.afterRelease === undefined || k.releasedAt !== null));
    mine.sort((a, b) => a.log.landsAt - b.log.landsAt);
    for (const k of mine) {
      if (k.log.wantedAt > s.t + EPS) return null;
      if (k.row!.onlyInLine && !inLine(s, k.pos)) { close(k, 'no roll needed'); continue; }
      const start = s.t + delay;
      k.log.askedAt = s.t;
      // (`too short`: the warning left him no time. Late by his own spread is 'asked': that is his imprecision)
      const bound = k.log.wantedAt <= k.log.shownAt + set.reaction + EPS;
      close(k, bound && start > k.log.landsAt - COVER_FROM + EPS ? 'too short' : 'asked');
      for (const other of mine) {
        const after = other.log.landsAt - start;
        if (other.over || after < COVER_FROM - EPS || after > COVER_TO + EPS) continue;
        other.log.askedAt = s.t;
        close(other, 'asked');
      }
      pressing = { k, since: s.t };
      return rollFor(k, s);
    }
    return null;
  }
  /** REPAIR 2: the roll he pressed has not begun (he was in the middle of a stroke of his own): again, until the blow has landed. */
  function pressOn(s: BotSense): InputState | null {
    if (!pressing) return null;
    const { k } = pressing, v = o.view(k.log.id);
    if (s.t > k.log.landsAt + EPS || !v || (k.releasedAt === null && DOWNED.has(loose(v).anim))) return (pressing = null);
    k.pos = { ...v.pos };
    return s.t > pressing.since + EPS ? rollFor(k, s) : null;
  }

  /** The answers that are no roll: out of a ring's mark, and a turn to a ronin who throws. */
  function step(s: BotSense): InputState | null {
    for (const k of live) {
      if (k.over || !k.row || k.log.wantedAt > s.t + EPS) continue;
      if (k.row.way === 'face') {
        facing = { id: k.log.id, until: k.log.landsAt };
        close(k, 'no roll needed');
      } else if (k.row.way === 'out') {
        const m = markOf(k);
        if (!m) continue;
        fleeing = { id: k.log.id, mark: m };
        if (!inside(s, m)) close(k, 'no roll needed');
        else {
          k.log.askedAt = s.t;
          close(k, s.t + delay > k.log.landsAt - COVER_FROM + EPS ? 'too short' : 'asked');
        }
      }
    }
    if (fleeing && (s.t > fleeing.mark.end || (s.t < fleeing.mark.at && !o.view(fleeing.id)))) fleeing = null;
    if (fleeing && inside(s, fleeing.mark)) {
      const a = fleeing.mark.a, from = o.view(fleeing.id)?.pos ?? a;
      let out: Vec3 = { x: s.me.pos.x - a.x, y: 0, z: s.me.pos.z - a.z };
      if (Math.hypot(out.x, out.z) < 0.1) out = { x: s.me.pos.x - from.x, y: 0, z: s.me.pos.z - from.z };
      return scriptedInput(['forward', 'sprint'], [], [], yawOf(out));
    }
    if (facing) {
      const v = o.view(facing.id);
      if (!v || s.t > facing.until) facing = null;
      else {
        // (a body turns only as it moves: a step toward him until it faces him)
        const to = yawOf({ x: v.pos.x - s.me.pos.x, y: 0, z: v.pos.z - s.me.pos.z });
        return s.aim(s.chest(v), Math.abs(angleDiff(s.me.yaw, to)) > FACING ? ['forward'] : []);
      }
    }
    return null;
  }
  const inside = (s: BotSense, m: Mark): boolean => Math.hypot(s.me.pos.x - m.a.x, s.me.pos.z - m.a.z) < m.radius + MARK_MARGIN;

  /** A guard he has learnt about, and it is up. */
  const guarded = (e: CharacterView): boolean => loose(e).guard === 'deflect' && (turned.get(e.id) ?? 0) >= set.guardTurns;
  const planted = (e: CharacterView): boolean => loose(e).stance === 'planted';

  /** THE FIFTH HABIT: the heavy stroke at a guard that has turned his light swings. */
  function stroke(s: BotSense): InputState | null {
    if (s.t - heavyAt < HEAVY_EVERY || HEAVY_BUSY.has(s.me.anim)) return null;
    const warned = (id: number) => set.answers && live.some((k) => k.log.id === id && k.noticed);
    const e = nearest(s, (q) => s.dist(q) < SWORD_REACH && guarded(q) && !planted(q) && !warned(q.id));
    if (!e) return null;
    heavyAt = s.t;
    strokeAt = e.id;
    return s.aim(s.chest(e), [], ['heavy']);
  }
  /** A sorcerer: a shuriken while he charges, a jump and a swing while he is open. */
  function sorcerer(s: BotSense): InputState | null {
    const open = nearest(s, (e) => classOf(e) === 'sorcerer' && loose(e).exposed === true && s.dist(e) < EXPOSED_WITHIN);
    if (open) {
      const keys = s.dist(open) > 1.5 ? ['forward'] : [];
      if (s.me.grounded && s.t - jumpAt > 0.5) {
        jumpAt = s.t;
        return s.aim(s.chest(open), keys, ['jump']);
      }
      if (!s.me.grounded && s.t - airSwingAt > 0.12) {
        airSwingAt = s.t;
        return s.aim(s.chest(open), [...keys, 'jump'], ['attack']);
      }
      return s.aim(s.chest(open), [...keys, 'jump']);
    }
    if (s.ammo <= 0 || s.t - throwAt <= THROW_EVERY) return null;
    const at = nearest(s, (e) => classOf(e) === 'sorcerer' && loose(e).castPhase === 'charge' && s.dist(e) < THROW_WITHIN && o.physics.lineOfSight(s.chest(s.me), s.chest(e)));
    if (!at) return null;
    throwAt = s.t;
    return s.aim(s.chest(at), [], ['throw']);
  }

  return {
    warnings,
    decide(s) {
      hear(s);
      gather(s); // (v4)
      watch(s);
      // (his sword is asked on every step, so that it keeps count; to it a raised guard he knows and a braced ronin are no target)
      now = sword.decide({ ...s, enemies: s.enemies.map((e) => (guarded(e) || planted(e) ? { ...e, anim: 'attack' as const } : e)) });
      if (set.answers) {
        const answer = roll(s) ?? pressOn(s) ?? byFeet(s) ?? step(s);
        if (answer) return answer;
      }
      const near = nearest(s, () => true);
      if (!near || !now) return still && now ? stand(now) : now;
      if (s.prompt === 'Finish') return s.aim(s.chest(near), [], ['attack']);
      const act = stroke(s) ?? sorcerer(s);
      if (act) return still ? stand(act) : act;
      const i = powers({ ...s, abilities: (s.abilities ?? []).filter((a) => a.id !== 'phase') });
      // he does not walk under a fan's bolts, nor back into a ring's mark
      const wait = fleeing !== null || (classOf(near) === 'sorcerer' && s.t < (fanAt.get(near.id) ?? -Infinity) + FAN_DOWN);
      if (still) return stand(i); // (v4)
      return wait ? { ...i, down: { ...i.down, forward: false }, move: { x: i.move.x, y: 0 } } : i;
    },
  };
}
/** The same options and the same return as version 3's: a harness changes its import path alone. */
export const stretchPlayerV2 = stretchPlayerV4;

function nearest(s: BotSense, which: (e: CharacterView) => boolean): CharacterView | null {
  return s.enemies.reduce<CharacterView | null>((b, e) => (which(e) && (!b || s.dist(e) < s.dist(b)) ? e : b), null);
}
