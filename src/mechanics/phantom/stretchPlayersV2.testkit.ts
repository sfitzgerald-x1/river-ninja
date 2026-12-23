// THE TWO PLAYERS EVERY STRETCH IS JUDGED BY, VERSION 2 (test-only). Version 1 is stretchPlayers.testkit.ts; its light swings and its habits
// are kept, and how he answers a warning is replaced by ONE rule for every class: he rolls as the blow is about to land, never sooner than
// he can react, and which way is in ONE table (ANSWERS below).
//   const lag = lagFrames(seed), him = stretchPlayerV2('decent' | 'ordinary' | 'never', { eye, seed, physics, view: viewOf(all) });
//   EVERY step, with every event since the last: queue.push(him.decide(senseFor(sim, player, foes, events))); send one once more than
//   `lag` wait (null: nothing to do). `heavies` is not needed: he reads the class from the view.
// Afterwards: `him.warnings` (what became of each warning he could notice) and `unknown` (class/kind pairs that are not in the table).
// NOT HERE: throwing at what the sword cannot reach (the harness's habit). NEVER: Phase in a fight, the charged circle, a stealth kill, a
// retreat, hiding.
import { FIXED_DT, type Action, type CharacterView, type InputState } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, rightFromYaw, Rng, yawOf, type Vec3 } from '../../core/math';
import { withAbilities, type BotSense } from '../combat/bench';
import { BERSERKER } from '../berserker/tuning';
import { ARCHER, HEAVY, NINJA } from '../shared/tuning';
import { WANDERER } from '../wanderer/tuning';
import { fighterBot } from '../combat/fighter';
import { lagFrames, type StandardOptions } from './standardPlayers.copy.testkit';

// TWO REPAIRS (the Mechanics Lead, 2026-12-23 02:54, for every class; his numbers untouched), after the first dodge rates had shown the heavy
// samurai outside (54 % / 43 %: the roll was pressed inside the player's own heavy stroke, which it cannot cancel):
//   1. one stroke per lesson: after a heavy stroke the guard must turn 1 / 2 of his light swings again before the next one;
//   2. a roll that did not begin is pressed again on every step until it begins or the blow has landed.
// VERSION 3 (the Mechanics Lead, 2026-12-23 06:14): no copy of an enemy's number is left in here that the players can read from the warning itself
// or from the enemy's own table; how they play is unchanged. WHAT STAYS BY HAND is a coder's judgement, and each says whose: the heavy's thrust, the
// white's first sign, the ronin's 'no roll before 0.5 s', the sorcerer's fan (until his code is on main), how near they mind a blow at close
// quarters, the rolls that start 0.11 to 0.15 s before the blow, and how far ahead of himself an enemy or his shuriken hits. A HABIT and no copy:
// they throw only within 24 m (THROW_WITHIN), whatever their shuriken's reach.
export const VERSION = 'stretch players v3, 2026-12-23';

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
 *  measurement of the hood (7f666af3, on main as #505), set by the Mechanics Lead 2026-12-22 23:45. If the fade-in changes: here, nowhere else. */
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
  'archer/shoot': { lands: () => PAST_HER_AIM + AIM, rollAt: PAST_HER_AIM, way: 'sideways', within: ARCHER.maxRange + CUE_REACH, flies: true },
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
};
/** Whatever is not in the table: a bandit's swing with the event's own duration. */
const LIKE_A_BANDIT: Answer = { lands: (m) => m.duration, way: 'toward', within: 3.2 };
/** Every `class/telegraph` met that is not in the table, for the harness to print. */
export const unknown = new Set<string>();

/** An enemy's view, read loosely: some of these classes and fields are not in this commit's contract. */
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

export function stretchPlayerV2(who: WhoV2, o: StandardOptions): { decide(s: BotSense): InputState | null; warnings: WarningLog[] } {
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

  const close = (k: Live, fate: WarningLog['fate']) => {
    k.over = true;
    if (k.log.fate === 'open') k.log.fate = fate;
  };
  /** A warning withdrawn: not what already flies. */
  const callOff = (id: number, all = true) => {
    for (const k of live) if (k.log.id === id && !k.over && k.releasedAt === null && (all || !k.began)) close(k, 'called off');
  };

  function hear(s: BotSense): void {
    for (const e of s.events) {
      const p = e.p as { enemyId?: number; ownerId?: number; actorId?: number; attackerId?: number; targetId?: number; kind?: string; duration?: number; dangerStart?: number; startTime?: number; radius?: number; a?: Vec3; tellId?: number; guard?: boolean; reason?: string; id?: number; style?: string; damage?: number };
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
      } else if (e.type === 'deflect' && p.attackerId === s.me.id && p.guard === true && (p.kind === undefined || p.kind === 'swipe')) {
        turned.set(p.targetId!, (turned.get(p.targetId!) ?? 0) + 1);
      }
    }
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
    const mine = live.filter((k) => k.row!.way !== 'out' && k.row!.way !== 'face' && (k.row!.afterRelease === undefined || k.releasedAt !== null));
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
      if (k.over || k.log.wantedAt > s.t + EPS) continue;
      if (k.row!.way === 'face') {
        facing = { id: k.log.id, until: k.log.landsAt };
        close(k, 'no roll needed');
      } else if (k.row!.way === 'out') {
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
      watch(s);
      // (his sword is asked on every step, so that it keeps count; to it a raised guard he knows and a braced ronin are no target)
      now = sword.decide({ ...s, enemies: s.enemies.map((e) => (guarded(e) || planted(e) ? { ...e, anim: 'attack' as const } : e)) });
      if (set.answers) {
        const answer = roll(s) ?? pressOn(s) ?? step(s);
        if (answer) return answer;
      }
      const near = nearest(s, () => true);
      if (!near || !now) return now;
      if (s.prompt === 'Finish') return s.aim(s.chest(near), [], ['attack']);
      const act = stroke(s) ?? sorcerer(s);
      if (act) return act;
      const i = powers({ ...s, abilities: (s.abilities ?? []).filter((a) => a.id !== 'phase') });
      // he does not walk under a fan's bolts, nor back into a ring's mark
      const wait = fleeing !== null || (classOf(near) === 'sorcerer' && s.t < (fanAt.get(near.id) ?? -Infinity) + FAN_DOWN);
      return wait ? { ...i, down: { ...i.down, forward: false }, move: { x: i.move.x, y: 0 } } : i;
    },
  };
}

function nearest(s: BotSense, which: (e: CharacterView) => boolean): CharacterView | null {
  return s.enemies.reduce<CharacterView | null>((b, e) => (which(e) && (!b || s.dist(e) < s.dist(b)) ? e : b), null);
}
