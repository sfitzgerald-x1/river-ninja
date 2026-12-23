// Scripted player bots for the Bandit King fight (test-only; imported by *.test.ts). REAL player + REAL combat kit in
// the toll camp; the bots read only what a player sees: CharacterViews (anim, telegraph, attackPhase, animProgress),
// projectile views, and GameEvents (enemyTelegraph, dropStart = the landing ring).
//   spam    — attacks the nearest living enemy every 7 frames, walks in, never dodges (the AIMED masher)
//   facing  — the FACING masher: faces the King's start once, clicks every 7 frames, never moves or dodges
//   panic   — rolls (seeded direction) the instant ANY tell appears; otherwise mashes like spam
//   skilled — answers every tell: CHARGE → sidestep out of the lane (and keeps its back to walls so he stuns himself);
//             FLURRY → roll back before the first swing; LEAP → run out of the ring; THROW → strafe; a bandit's swing →
//             roll away. Punishes wall stuns / staggers / recoveries, clears henchmen when the King is not threatening,
//             otherwise kites at 6–8 m.
//   decent  — skilled with a 0.25 s ± 0.04 reaction and 20 % of the tells missed
// BENCH HONESTY (audit, after the Shogun's): every cue a bot answers — a tell, a landing ring, an OPENING it sees in
// the King's view (wall stun, teeter, recovery), a perfect dodge's riposte — goes through one reaction rule: ONE roll
// per occurrence on its first visible frame (decent / camper: 0.25 s ± 0.04 and 20 % missed; skilled: a seeded 0–3
// frame delay), cleared when the cue ends (botkit Cues). The rolls come from their own seeded stream.
import type { Action, Actor, InputState } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { PhysicsWorld } from '../../core/physics';
import { distXZ, Rng, type Vec3 } from '../../core/math';
import type { Player } from '../player';
import { DEPTH } from '../combat/depth';
import { BANDIT_KING, COMBAT, MOVE } from '../shared/tuning';
import { campLevel, kingSpawn, PLATFORM } from './arena';
import { ASCENT, ascentCampLevel, ascentSpawns } from './ascent';
import { fortBenchLevel } from './fortBench';
import { ROAD, roadAmbushers, roadLevel } from './road';
import { stealthOf } from '../shared/perception';
import { isBandit } from './bandit';
import { GroundPlanner, isPartial, PENDING } from './groundPath';
import { isKing, KING_AI, KING_H, KING_R, KING_TEST, type BanditKing } from './king';
import { at, setupReal } from './kingkit';

const DT = FIXED_DT;

import { aimedAt as aimed, alongYaw as along, Cues, gruntRollReach, type CueRecord } from './botkit';

/** camper: a DECENT player who starts on the watch platform and stays up there throwing shurikens at the King while he
 *  is below (dodging his cleavers like a decent player); knocked off, or with the King on the perch, it fights as decent. */
/**
 * The sword's RHYTHM (combat depth, DEPTH.rhythm): a press 0.10–0.26 s after the current swipe's active frames is TIMED
 * (faster, harder; only a timed third swipe is the heavy finisher); earlier is a slower MASH. The reading players
 * (skilled, decent, camper) press in rhythm — every 18 frames (0.30 s) — the spammer mashes every 7.
 */
const RHYTHM = 18;
/** The orbit striker's circle (m) round him, and the flank it swipes from (rad off his facing). */
const ORBIT_R = 2;
const ORBIT_FLANK = Math.PI / 3;
/** The orbit striker's swing: turned onto him for the swipe's frame (true) or swung along the circle (false). */
export const ORBIT_OPTS = { aimSwipe: true };
/** s the ARENA 1 runner keeps running before it stops dead. */
const RUNNER_RUN = 40;

/** s: the longest the back-into-the-court clamp may steer the bot without a break before the bench audit fails the run. */
export const BENCH_PIN_LIMIT = 10;
/** s: a FREEZE — the longest idle stretch (IdleMeter) outside a detour before the bench audit fails the fight. */
export const BENCH_IDLE_LIMIT = 6;
/** s: the same while one of his detours runs (a 13-waypoint route round the hall takes 6–7 s). */
export const BENCH_IDLE_DETOUR_LIMIT = 10;
/** s: an idle stretch this long is SLOW — counted and listed per fight (where, and what he was doing), not a failure. */
export const BENCH_IDLE_SLOW = 3;
/** m/s his route distance must close by for him not to be idle; s between its samples. */
const IDLE_CLOSE = 0.5;
const IDLE_SAMPLE = 0.5;
/** m/s: a detour tick counts as productive (exempt from the freeze limit) only while he moves at least this fast */
export const IDLE_MOVING = 0.5;
/** m: the drop the back-into-the-court route lets the player's body take (a ledge he walks off, not a cliff). */
const BACK_IN_DROP = 2.5;
export type BotKind = 'spam' | 'facing' | 'panic' | 'skilled' | 'decent' | 'camper' | 'runner' | 'kiter' | 'percher' | 'gateroad' | 'orbit';

/** ARENA 1 bench (the open camp): a 4.5 m pillar outside the camp's north opening — too narrow for his feet, nothing to
 *  walk up: the PERCHER's perch. */
export const PERCH_PILLAR = { id: 46_101, box: { min: { x: -0.6, y: 0, z: 34.4 }, max: { x: 0.6, y: 4.5, z: 35.6 } }, material: 'stone' as const };
/** The RUNNER's / KITER's loop outside the camp (north of it, west of the river), in order. */
const RUN_LOOP = [at(-3.5, 0, -4), at(-3.5, 0, 22), at(-3, 0, 50), at(-45, 0, 50), at(-45, 0, 22), at(-10, 0, 22)];
/** Where the loop starts again (the first two points lead out of the camp, west of its deck, through the north opening). */
const LOOP_FROM = 2;
/** The GATE-AND-ROAD decent player's ground: open, flat, north of the camp, west of the river. */
const ROAD_HOME = at(-5, 0, 30);

/** The bench's own searches in one fight (BENCH AUDIT, the lead after the Empress bench kept its POC court box): each
 *  search the bot asks and how often it returned a usable answer, and the longest stretch the "back into the court"
 *  clamp held it. A fight where a search never succeeds, or the clamp pins the bot, fails the run (see benchAudit). */
export interface BenchAudit {
  /** escape / roll directions asked; answers with ≥ 1 m of clear ground */
  freestAsked: number;
  freestRoom: number;
  /** bait-a-wall searches asked; found */
  baitAsked: number;
  baitFound: number;
  /** s: the longest unbroken stretch the back-into-the-court clamp steered the bot */
  backInLongest: number;
  /** s: the King's longest IDLE stretch (IdleMeter) with no detour of his in progress, and with one */
  kingIdleLongest: number;
  kingIdleDetour: number;
  /** times his in-camp no-progress fallback took over */
  kingDetours: number;
  /** his SLOW stretches (BENCH_IDLE_SLOW s or more of idle, below the freeze limits): listed, not failed */
  kingSlow: IdleMeter['slow'];
  /** his wall stuns: the bot's deliberate bait (it backed toward a wall in the 3 s before) and the rest (self-stuns) */
  stunsBaited: number;
  stunsSelf: number;
}

/**
 * IDLE, measured by its outcome (the lead after the reviewer's west-wall loop, where every charge into the wall "started
 * something"): the longest stretch — while he is engaged, the player alive and not Phased, and not the unreachable
 * hold-and-throw (its cadence is by design) — in which he is neither IN A STRIKE THAT HAD A CLEAR LANE (his head to the
 * player's chest) at its tell (its tell, swing and recovery are action) nor CLOSING HIS ROUTE DISTANCE to the player (his
 * own body's ground route, sampled each 0.5 s) by IDLE_CLOSE m per second. A charge into a wall, and its stun, are idle
 * time. Kept apart: stretches during one of his detours.
 */
export class IdleMeter {
  private run = 0;
  /** of the stretch, the time that was NOT productive detour time (moving at IDLE_MOVING m/s or more while a detour runs) */
  private runIdle = 0;
  private runDetour = false;
  longest = 0;
  longestDetour = 0;
  /** stretches of BENCH_IDLE_SLOW s or more: when it began, how long, in a detour, where both stood, what he was in */
  slow: { t: number; dur: number; detour: boolean; king: Vec3; player: Vec3; doing: string }[] = [];
  private runStart: { t: number; king: Vec3; player: Vec3; doing: string } | null = null;
  /** the strike under way had a clear lane at its tell: its tell, swing, recovery are action, not idle */
  private lanedStrike = false;
  private planner: GroundPlanner;
  private sampleAt = 0;
  private lastLen: number | null = null;
  constructor(private readonly w: ReturnType<typeof setupReal>, private readonly king: BanditKing) {
    // its OWN physics world over the same level: the planners' cell caches and per-step budgets are per world, so the
    // meter never warms or spends what the King's and his henchmen's planners would (a measurement must not move the fight)
    this.planner = new GroundPlanner(new PhysicsWorld(w.sim.level), KING_R, KING_H, BANDIT_KING.walkMaxDrop, BANDIT_KING.pursuit.wadeDepth);
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === king.id) this.lanedStrike = this.lane();
    });
  }
  private lastP: Vec3 | null = null;
  /** His own body's ground-route length to `to` (the straight distance when there is no route). */
  private routeLen(from: Vec3, to: Vec3): number {
    const r = this.planner.path(from, to, Infinity); // unbudgeted, on its own world: it answers in the step
    const path = Array.isArray(r) ? r : null;
    if (!path || !path.length) return distXZ(from, to);
    let len = distXZ(from, path[0]);
    for (let i = 1; i < path.length; i++) len += distXZ(path[i - 1], path[i]);
    return len;
  }
  private lane(): boolean {
    const k = this.king.pos;
    const p = this.w.player.pos;
    return this.w.sim.physics.lineOfSight({ x: k.x, y: k.y + KING_H * 0.9, z: k.z }, { x: p.x, y: p.y + 1.1, z: p.z });
  }
  /** After each step. */
  update(): void {
    const k = this.king;
    const p = this.w.player;
    const t = this.w.sim.time;
    const live = k.alive() && k.bossInfo().engaged && p.alive() && !stealthOf(p).untargetable && !k.cannotReach();
    const st = k.currentState();
    // a strike that had a lane, from its tell through its recovery, is action; one without (a charge into a wall, its
    // stun) is idle time
    let reset = !live || (st !== 'approach' && st !== 'hold' && this.lanedStrike);
    if (live && t >= this.sampleAt) {
      // HIS advance: the route length from where he is now to where the player stood at the last sample, against the
      // same from where he stood then — so a player who backs away as fast as he comes does not make a chase "idle"
      if (this.lastLen !== null && this.lastP && this.lastLen - this.routeLen(k.pos, this.lastP) >= IDLE_CLOSE * IDLE_SAMPLE) reset = true;
      this.lastLen = this.routeLen(k.pos, p.pos);
      this.lastP = { ...p.pos };
      this.sampleAt = t + IDLE_SAMPLE;
    }
    if (reset) {
      this.close();
      return;
    }
    if (this.run === 0) this.runStart = { t, king: { ...k.pos }, player: { ...p.pos }, doing: `${st}${k.debugInfo().attack ? `/${k.debugInfo().attack}` : ''}` };
    this.run += DT;
    // only PRODUCTIVE detour time is exempt from the freeze limit (the captain's reviewer: any detour tick moved the whole
    // stretch into the 10 s bucket, so a motionless King with the flag set passed at 7 s): walking his route counts
    // against the detour's 10 s; standing still counts against the 6 s, flag or no flag
    const productive = k.detouring() && Math.hypot(k.vel.x, k.vel.z) >= IDLE_MOVING;
    if (productive) this.runDetour = true;
    else this.runIdle += DT;
  }
  /** A stretch ends (also call at the fight's end). */
  close(): void {
    if (this.run >= BENCH_IDLE_SLOW && this.runStart) this.slow.push({ ...this.runStart, dur: this.run, detour: this.runDetour });
    // the freeze measure: the stretch's unproductive time (all of it when no detour walked); the detour measure: the
    // whole stretch when a detour walked in it
    this.longest = Math.max(this.longest, this.runIdle);
    if (this.runDetour) this.longestDetour = Math.max(this.longestDetour, this.run);
    this.run = 0;
    this.runIdle = 0;
    this.runDetour = false;
  }
}
export interface FightResult {
  audit: BenchAudit;
  won: boolean;
  died: boolean;
  t: number;
  pipsLost: number;
  kingHp: number;
  wallStuns: number;
  /** Pairs of strikes (any two enemies' landing instants) closer than the squad spacing. */
  spacingViolations: number;
  /** Pairs of hits on the player closer than 0.25 s. */
  hitPairs: number;
  henchmenKilled: number;
  /** Damage dealt to the King by his state (after the hit) and hit kind. */
  dmgByState: Record<string, number>;
  /** Damage taken by the player, by source (bandit / king + attack). */
  pipsBy: Record<string, number>;
  /** The killing blow when the player died: its source (king/charge|flurry|chop|cleaver, or bandit), how many
   *  henchmen were alive, the King's phase and the fight time. */
  deathBy: { src: string; henchAlive: number; phase: number; t: number } | null;
  /** The King's flurry swings thrown, and those that landed on the player. */
  kingSwings: number;
  kingSwingHits: number;
  /** Charges that ended teetering at a ledge (the river bank). */
  teeters: number;
  /** The view cues (poise breaks, ripostes) with their rolls and first answers — when opts.cueLog. */
  cues?: CueRecord[];
  /** The anticipated openings (RULE 2) — when opts.cueLog. */
  anticipations?: Anticipation[];
  /** ARENA 1 rows: the runner's time from stopping to the King within 3.5 m (null: never); damage the King took while he
   *  could not reach the player; seconds he counted the player unreachable; the player's damage dealt to him. */
  catchTime?: number | null;
  dmgWhileUnreachable?: number;
  unreachableSeconds?: number;
  kingDamage?: number;
}

/** RULE 2: an attack of the King the bot recognised (its first tell), and when what follows it is predictable. */
export interface Anticipation {
  kind: string;
  /** The attack's tell was missed: what follows is unseen too (no punish). */
  miss: boolean;
  /** The bot's timing error on the predictable moment (decent ± 0.08 s, skilled 0–3 frames late). */
  err: number;
  count: number;
  /** The predictable moment (the opening's start), once known: the third swing's active end, the leap's landing,
   *  the cleaver's release, the charge's end (predicted from his line and what stands in it). */
  predicted: number | null;
  hitWall: boolean;
  from: { x: number; z: number } | null;
  decided: boolean;
  go: boolean;
  /** The first frame the bot SAW the threat resolve (the leap landed, the charge stopped) — RULE 2b. */
  resolvedAt: number | null;
  /** The first frame the punish was the EMITTED input, and its first emitted attack. */
  actedAt: number | null;
  attackAt: number | null;
}

interface Tell {
  t: number;
  kind: string;
  dur: number;
  enemy: number;
  miss: boolean;
  react: number;
  answered: boolean;
}

/** One fight of the real player against the Bandit King and his henchmen in the toll camp. */
export function fight(kind: BotKind, seed: number, opts: { maxTime?: number; henchmen?: boolean; trace?: (line: string) => void; traceEvery?: number; camp?: 'toll' | 'ascent' | 'fort'; ambush?: number; onStep?: (w: ReturnType<typeof setupReal>) => void; cueLog?: boolean; legacy?: boolean; /** false: skip the bench audit's assertions (a test that stubs his internals) */ audit?: boolean } = {}): FightResult {
  // ARENA 1: the camp before the open-arena ruling (the leash and its reset) for the same-run old / new rows — only when
  // asked (a caller that set KING_TEST.legacyCamp itself keeps it: review21's pinned fights)
  const prev = KING_TEST.legacyCamp;
  if (opts.legacy !== undefined) KING_TEST.legacyCamp = opts.legacy;
  try {
    return fightOnce(kind, seed, opts);
  } finally {
    KING_TEST.legacyCamp = prev;
  }
}
function fightOnce(kind: BotKind, seed: number, opts: { maxTime?: number; henchmen?: boolean; trace?: (line: string) => void; traceEvery?: number; camp?: 'toll' | 'ascent' | 'fort'; ambush?: number; onStep?: (w: ReturnType<typeof setupReal>) => void; cueLog?: boolean; audit?: boolean } = {}): FightResult {
  const rng = new Rng(0xba7 + seed * 977);
  // 'fort': his REAL arena-1 fort (fortBench.ts), its court where the fixture's is; the bots play it as the ascent camp
  const fortCamp = opts.camp === 'fort';
  const ascent = (opts.camp ?? 'toll') === 'ascent' || fortCamp;
  const alone = opts.henchmen === false;
  const deck = ascent ? ASCENT.deck : PLATFORM;
  const start = kind === 'camper' ? at((deck.min.x + deck.max.x) / 2 + rng.range(-0.4, 0.4), deck.top + 0.001, (deck.min.z + deck.max.z) / 2 + rng.range(-0.4, 0.4)) : at(rng.range(-5, 5), 0, rng.range(-10, -7));
  const road = !!opts.ambush;
  const w = road
    ? setupReal(roadAmbushers(opts.ambush!), { x: rng.range(-0.8, 0.8), y: 0, z: ROAD.start.z + rng.range(-1, 1) }, roadLevel(), 0, { check: true })
    : fortCamp
    ? (() => {
        const lv = fortBenchLevel(kind === 'percher' ? [{ ...PERCH_PILLAR, box: { min: { ...PERCH_PILLAR.box.min }, max: { ...PERCH_PILLAR.box.max } } }] : []);
        return setupReal(alone ? lv.spawns.enemies.filter((e) => e.boss === 'banditKing') : lv.spawns.enemies, start, lv, 0, { henchmen: opts.henchmen ?? true, check: true });
      })()
    : ascent
    ? setupReal(alone ? [kingSpawn()] : ascentSpawns(), start, ascentCampLevel(kind === 'percher' ? { extraSolids: [{ ...PERCH_PILLAR, box: { min: { ...PERCH_PILLAR.box.min }, max: { ...PERCH_PILLAR.box.max } } }] } : {}), 0, { henchmen: opts.henchmen ?? true, check: true })
    : setupReal([kingSpawn()], start, campLevel(), 0, { henchmen: opts.henchmen ?? true, check: true });
  const p = w.player as unknown as Player;
  const decent = kind === 'decent' || kind === 'camper' || kind === 'gateroad' || kind === 'kiter';
  const tells: Tell[] = [];
  // the reaction / timing rolls of the honest bench (their own stream: the tell rolls keep their seeds)
  const crng = new Rng(0xc0e5 + seed * 131);
  /** Skilled: a seeded 0–3 frame delay on every cue. */
  const frames03 = () => Math.floor(crng.next() * 4) * DT;
  /** The King's current attack as the bot recognised it (RULE 2), and every one of them for the probes. */
  let ant: Anticipation | null = null;
  const antLog: Anticipation[] = [];
  w.sim.events.on('enemyTelegraph', (e) => {
    const tell: Tell = { t: w.sim.time, kind: e.kind, dur: e.duration, enemy: e.enemyId, miss: decent && rng.next() < 0.2, react: decent ? 0.25 + rng.range(-0.04, 0.04) + frames03() : frames03(), answered: false };
    tells.push(tell);
    if (!king || e.enemyId !== king.id) return;
    // RULE 2 — what follows an attack the bot RECOGNISED is ANTICIPATED: a flurry's re-tell continues it (its third
    // swing's active frames end at the re-tell's end + flurryActive); any other tell starts a new attack
    const retell = e.kind === 'slash' && ant?.kind === 'slash' && ant.count < BANDIT_KING.flurry.swings && Math.abs(e.duration - (BANDIT_KING.flurry.gap - KING_AI.flurryActive)) < 0.02;
    if (retell) {
      ant!.count++;
      if (ant!.count >= BANDIT_KING.flurry.swings) ant!.predicted = w.sim.time + e.duration + KING_AI.flurryActive;
      return;
    }
    ant = { kind: e.kind, miss: tell.miss, err: decent ? crng.range(-0.08, 0.08) : frames03(), count: 1, predicted: e.kind === 'throw' ? w.sim.time + e.duration : null, hitWall: false, from: null, decided: false, go: false, resolvedAt: null, actedAt: null, attackAt: null };
    antLog.push(ant);
  });
  const rings: { t: number; to: { x: number; y: number; z: number }; dur: number; radius: number; miss: boolean; react: number }[] = [];
  w.sim.events.on('dropStart', (e) => {
    if (e.ownerId !== p.id) rings.push({ t: w.sim.time, to: { ...e.to }, dur: e.duration, radius: e.radius, miss: decent && rng.next() < 0.2, react: decent ? 0.25 + rng.range(-0.04, 0.04) + frames03() : frames03() });
    // a leap the bot saw: its landing is the predictable moment (his recovery follows it)
    if (king && e.ownerId === king.id && ant?.kind === 'slam') ant.predicted = w.sim.time + e.duration;
  });
  let pips = 0;
  w.sim.events.on('playerDamaged', (e) => (pips += e.amount));
  // strike instants by owner (swing active frames begin = 'swipe'; leap landing = 'land' by the King; cleaver = its hit)
  const strikes: { t: number; owner: number; what?: string }[] = [];
  let kingSwings = 0;
  let kingSwingHits = 0;
  w.sim.events.on('swipe', (e) => {
    if (king && e.ownerId === king.id) kingSwings++;
    if (e.ownerId !== p.id) strikes.push({ t: w.sim.time, owner: e.ownerId, what: king && e.ownerId === king.id ? `swing${e.comboIndex} ${king.currentState()}` : 'bandit' });
  });
  const playerHits: number[] = [];
  const dmgByState: Record<string, number> = {};
  const pipsBy: Record<string, number> = {};
  let lastBlow: { src: string; henchAlive: number; phase: number; t: number } | null = null;
  w.sim.events.on('hit', (e) => {
    if (e.targetId === p.id) {
      const atk = king && e.attackerId === king.id ? (e.kind === 'enemyRush' ? 'charge' : e.kind === 'enemyShuriken' ? 'cleaver' : e.heavy ? 'chop' : `flurry#${king.debugInfo().swing + 1}`) : null;
      if (atk?.startsWith('flurry')) kingSwingHits++;
      lastBlow = { src: atk ? `king/${atk}` : 'bandit', henchAlive: living().filter(isBandit).length, phase: king ? king.bossInfo().phase : 0, t: w.sim.time };
      playerHits.push(w.sim.time);
      const kst = king ? king.currentState() : '';
      let src = king && e.attackerId === king.id ? `king/${king.debugInfo().attack ?? king.currentState()}` : kst === 'recover' || kst === 'stun' || kst === 'stagger' ? 'bandit (King in an opening)' : 'bandit (between his attacks)';
      if (src === 'king/charge') {
        // was the charge's tell one this player missed (decent: 20 % of tells), or answered too late?
        const tell = [...tells].reverse().find((t) => t.enemy === king!.id && t.kind === 'rush');
        src += tell?.miss ? ' (tell missed)' : ' (tell seen)';
      }
      pipsBy[src] = (pipsBy[src] ?? 0) + e.damage;
    }
    if (king && e.targetId === king.id) {
      kingDamage += e.damage;
      if (king.cannotReach()) dmgWhileUnreachable += e.damage;
      // a 'stun' is a wall stun when a wall contact started it, else a teeter at a ledge
      const st = king.currentState();
      const key = `${st === 'stun' ? (w.sim.time - wallAt <= BANDIT_KING.charge.wallStun + 0.05 ? 'stun' : 'teeter') : st}/${e.kind}`;
      dmgByState[key] = (dmgByState[key] ?? 0) + e.damage;
    }
  });
  let king: BanditKing | null = null;
  // what the player learns of his openings: which attack just ended (his last tell) and whether a charge hit a wall
  let kingTell = '';
  let wallAt = -99;
  w.sim.events.on('enemyTelegraph', (e) => {
    if (king && e.enemyId === king.id) kingTell = e.kind;
  });
  w.sim.events.on('wallContact', (e) => {
    if (king && e.id === king.id) wallAt = w.sim.time;
  });
  w.sim.events.on('land', (e) => {
    if (king && e.id === king.id) strikes.push({ t: w.sim.time, owner: e.id, what: 'land' });
  });
  let wallStuns = 0;
  let teeters = 0;
  // ARENA 1 rows
  let kingDamage = 0;
  let dmgWhileUnreachable = 0;
  let unreachableTicks = 0;
  let stopAt: number | null = null;
  let catchTime: number | null = null;
  let loopIdx = 0;
  let kitePhase: 'run' | 'throw' = 'run';
  let kiteThrows = 0;
  let perched = false;
  let n = 0;
  let lastAtk = -99;
  let sideUntil = -1;
  let sideYaw = 0;
  /** On the river bank's lip: the last step there, the farthest in he got and when, the walk along the bank under way. */
  const lip = { n: -10, best: 0, at: 0, until: -Infinity, dir: 1, leg: 1.5, turned: false };
  // the camper's deck step: a short sneak that never leaves the deck
  let deckStep: { from: { x: number; z: number }; yaw: number; len: number; until: number } | null = null;
  let facingYaw: number | null = null;
  let panicUntil = -1;
  let panicDir: Action = 'left';
  let lastRoll = -99;
  const maxT = opts.maxTime ?? 150;
  const living = () => w.sim.actors.filter((a) => a.faction === 'enemy' && a.alive());
  const nearest = () => living().sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
  const roll = (yaw: number, look: Actor | null): InputState => {
    lastRoll = n;
    rollAt = w.sim.time;
    return along(p, yaw, look, ['forward'], ['dodge']);
  };
  const canRoll = () => p.motor.mode !== 'dodge' && n - lastRoll >= Math.ceil(MOVE.dodgeCooldown / DT) + 1;
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 2;
  // B-REACH 3 (skilled only): a single committed grunt is rolled ACROSS, late — the i-frames up as its blade lands and
  // covering the active window — for the perfect dodge, then the riposte (the decent bot keeps its early roll away)
  const ACROSS_LEAD = Math.ceil((MOVE.dodgeIFrameStart + DT) / DT);
  // how close a winding-up grunt must be before the bot reacts to it: the skilled bot reads the real reach (derived from
  // the tuning); the others keep their own, imperfect habit (2.9 m) — B-REACH 3: "keep the decent bot as it is"
  const gruntReact = kind === 'skilled' ? gruntRollReach() : 2.9;
  let perfectAt = -99;
  let rollAt = -99;
  let riposted = true;
  w.sim.events.on('perfectDodge', (e) => {
    if (e.id !== p.id) return;
    perfectAt = w.sim.time;
    riposted = false;
  });
  // the view cues: decent / camper react in 0.25 s ± 0.04 and miss 20 % of occurrences; skilled 0–3 frames
  const cues = new Cues(() => (decent ? { react: 0.25 + crng.range(-0.04, 0.04) + frames03(), miss: crng.next() < 0.2 } : { react: frames03(), miss: false }), !!opts.cueLog);
  /**
   * BENCH REALISM (A): an opening's nominal length, as a player learns it (read from the tuning, so a variant moves it):
   * a stun after a charge that hit a wall → wallStun; after a charge that hit nothing solid → the teeter; any other
   * stagger → a poise break; a recovery → that of the attack whose tell came last.
   */
  const openingLength = (anim: string): number => {
    const K = BANDIT_KING;
    if (anim === 'stagger') return kingTell === 'rush' ? (w.sim.time - wallAt < 0.2 ? K.charge.wallStun : KING_AI.ledgeTeeter) : K.staggerTime;
    if (anim === 'throw' || kingTell === 'throw') return KING_AI.throwRecover;
    if (kingTell === 'rush') return K.charge.recover;
    if (kingTell === 'slam') return K.chop.recover;
    return K.flurry.recover;
  };
  /** Per occurrence (its first frame): go in only if reaction + closing at sprint + one swipe's start-up fits the window
   *  with ≥ 0.1 s to spare; otherwise hold the spacing (decided once, when the bot reacts). */
  const punishGo = new Map<number, boolean>();
  let openLen = 0;
  // the court is the KING's fort record on the level the fight runs on (never a fixture box, never forts[0] blindly)
  const kingId = w.sim.actors.find(isKing)?.id;
  const fortRec = w.sim.level.forts.find((f) => f.bossSpawnId === kingId) ?? w.sim.level.forts[0] ?? null;
  const yard = fortRec?.courtyard ?? null;
  /** Outside the court: back in THROUGH the nearest of the fort record's floor-level entrances (a breach, an opening;
   *  never a gate, which may be shut) by a walking route for the player's body (the ground planner), never straight at
   *  the court's centre — a wall may stand there (the bench fixture's open sides are not the level's). No entrance on
   *  record, or no route: the centre, as before. */
  let backPlan: { path: Vec3[] | null; at: number } | null = null;
  let backPlanner: GroundPlanner | null = null;
  const backInYaw = (): number => {
    const y = yard!;
    const c = { x: (y.min.x + y.max.x) / 2, z: (y.min.z + y.max.z) / 2 };
    const centre = Math.atan2(c.x - p.pos.x, c.z - p.pos.z);
    const gate = fortRec?.gate;
    const doors = (fortRec?.entrances ?? []).filter((e) => e.min.y <= y.min.y + 0.6 && !(gate && e.max.x > gate.min.x && e.min.x < gate.max.x && e.max.z > gate.min.z && e.min.z < gate.max.z));
    if (!doors.length) return centre;
    const mid = (e: (typeof doors)[number]) => at((e.min.x + e.max.x) / 2, y.min.y + 0.5, (e.min.z + e.max.z) / 2);
    const door = doors.reduce((a, b) => (distXZ(p.pos, mid(a)) <= distXZ(p.pos, mid(b)) ? a : b));
    const m = mid(door);
    // the goal: 3 m inside the entrance, toward the court's centre
    const l = Math.hypot(c.x - m.x, c.z - m.z) || 1;
    const goal = at(m.x + ((c.x - m.x) / l) * 3, m.y, m.z + ((c.z - m.z) / l) * 3);
    if (!backPlanner) backPlanner = new GroundPlanner(w.sim.physics, BODY_SIZE.player.radius, BODY_SIZE.player.height, BACK_IN_DROP);
    if (!backPlan || w.sim.time - backPlan.at >= 1) {
      const r = backPlanner.path(p.pos, goal, Infinity, w.sim.time);
      if (r !== PENDING) backPlan = { path: isPartial(r) ? (r.partial.length ? r.partial : null) : Array.isArray(r) ? r : null, at: w.sim.time };
    }
    const path = backPlan?.path;
    if (!path || !path.length) return centre;
    while (path.length > 1 && distXZ(p.pos, path[0]) < 0.8) path.shift();
    return Math.atan2(path[0].x - p.pos.x, path[0].z - p.pos.z);
  };
  let baitAt = -Infinity;
  const audit = { freestAsked: 0, freestRoom: 0, baitAsked: 0, baitFound: 0, backInRun: 0, backInLongest: 0 };
  let backInNow = false;
  /** Clear ground (m, ≤ 4) from the player along yaw: solids and the arena edge end it. */
  const space = (yaw: number): number => {
    let d = 0;
    for (let s = 0.5; s <= 4; s += 0.5) {
      const x = p.pos.x + Math.sin(yaw) * s;
      const z = p.pos.z + Math.cos(yaw) * s;
      if (yard && (x < yard.min.x + 0.5 || x > yard.max.x - 0.5 || z < yard.min.z + 0.5 || z > yard.max.z - 0.5)) break;
      if (!w.sim.physics.isFree({ min: { x: x - 0.35, y: p.pos.y + 0.3, z: z - 0.35 }, max: { x: x + 0.35, y: p.pos.y + 1.6, z: z + 0.35 } })) break;
      d = s;
    }
    return d;
  };
  /** The freest direction among `offsets` (radians) from `base`; earlier offsets win ties. */
  const freest = (base: number, offsets: number[]): number => {
    let best = base + offsets[0];
    let bestD = -1;
    for (const o of offsets) {
      const d = space(base + o);
      if (d > bestD + 0.25) {
        bestD = d;
        best = base + o;
      }
    }
    audit.freestAsked++;
    if (bestD >= 1) audit.freestRoom++;
    return best;
  };
  /**
   * BAIT (skilled play: "bait him into a wall"): a backing-off direction near `away` with a SOLID wall 2.5–8 m behind
   * the player (his charge will end in it) and room to back off first; null when none.
   */
  const baitYaw = (away: number): number | null => {
    audit.baitAsked++;
    for (const o of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
      const yaw = away + o;
      if (space(yaw) < 1.5) continue;
      const a = { x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z };
      const hit = w.sim.physics.raycast(a, { x: a.x + Math.sin(yaw) * 8, y: a.y, z: a.z + Math.cos(yaw) * 8 });
      if (hit && hit.solid && hit.t * 8 >= 2.5) {
        audit.baitFound++;
        baitAt = w.sim.time;
        return yaw;
      }
    }
    return null;
  };
  /** Yaw from `q` toward the player (the "away from q" direction). */
  const awayYaw = (q: { x: number; z: number }) => Math.atan2(p.pos.x - q.x, p.pos.z - q.z);
  const D90 = Math.PI / 2;
  const D45 = Math.PI / 4;
  /** Escape directions from `away`, in preference order: straight back, the diagonals, the sides — and, last, the
   *  back diagonals (± 135°: out of a corner along a wall, past his flank), so a bot backed into a corner gets out. */
  const ESCAPE = [0, D45, -D45, D90, -D90, 3 * D45, -3 * D45];
  const mash = (): InputState => {
    const t = nearest();
    if (!t) return scriptedInput([]);
    const go: Action[] = distXZ(p.pos, t.pos) > (isKing(t) ? 2.6 : 1.9) ? ['forward'] : [];
    return n % 7 === 0 ? aimed(p, t, go, ['attack']) : aimed(p, t, go);
  };
  /**
   * RULE 2b: a threat that is DRAWN or in MOTION at the predictable moment — the leap (its landing ring), the charge (his
   * body running down its line) — is never closed into before it VISIBLY RESOLVES: the bot goes in only after it has
   * seen him land / stop (at least one observed tick), its timing error applied as lateness. The flurry's third swing
   * (nothing drawn) keeps its ± error: being early there is the honest risk.
   */
  const mustResolve = (a: Anticipation): boolean => a.kind === 'slam' || a.kind === 'rush';
  /** Time (s) the player needs to close `d` m from its current speed when SPRINTING (the command the punish issues):
   *  ground acceleration up to run speed, then sprintAccel up to sprint speed. */
  const sprintTime = (d: number): number => {
    let v = Math.min(Math.hypot(p.vel.x, p.vel.z), MOVE.sprintSpeed);
    let x = 0;
    let t = 0;
    while (x < d && t < 3) {
      v = v < MOVE.runSpeed ? Math.min(MOVE.runSpeed, v + MOVE.groundAccel * DT) : Math.min(MOVE.sprintSpeed, v + MOVE.sprintAccel * DT);
      x += v * DT;
      t += DT;
    }
    return t;
  };
  /**
   * RULE 2 + 3: the anticipated punish as a SIDE-EFFECT-FREE candidate: its input, or null. Nothing is recorded here —
   * `commitAnticipation` records it only when the policy actually SELECTS it (the emitted input). The reach decision
   * (once per opening) budgets the movement the punish commands: a sprint, with its acceleration.
   */
  const anticipated = (now: number, k: BanditKing | null, kd: number): InputState | null => {
    if (!ant || ant.miss || ant.predicted === null || !k) return null;
    let at = ant.predicted + ant.err;
    if (mustResolve(ant)) {
      if (ant.resolvedAt === null) return null;
      at = Math.max(ant.predicted, ant.resolvedAt) + Math.max(Math.abs(ant.err), DT);
    }
    if (now < at - 1e-9) return null;
    const K = BANDIT_KING;
    const nominal = ant.kind === 'slash' ? K.flurry.recover : ant.kind === 'slam' ? K.chop.recover : ant.kind === 'throw' ? KING_AI.throwRecover : ant.hitWall ? K.charge.wallStun : K.charge.recover;
    const start = mustResolve(ant) ? ant.resolvedAt! : ant.predicted;
    if (!ant.decided) {
      ant.decided = true;
      ant.go = sprintTime(Math.max(0, kd - 2.6)) + COMBAT.swipes[0].startup + 0.1 <= start + nominal - now;
    }
    if (!ant.go || now > start + nominal) return null;
    if (kd > 2.6) return aimed(p, k, ['forward', 'sprint']);
    if (n - lastAtk >= RHYTHM) return aimed(p, k, [], ['attack']);
    return aimed(p, k, []);
  };
  /** The policy selected the anticipated punish: record it (the first emitted frame, and its first emitted attack). */
  const commitAnticipation = (inp: InputState, now: number): InputState => {
    if (ant) {
      if (ant.actedAt === null) ant.actedAt = now;
      if (inp.pressed.attack && ant.attackAt === null) ant.attackAt = now;
    }
    return inp;
  };
  const policy = (): InputState => {
    n++;
    const now = w.sim.time;
    if (kind === 'spam') return mash();
    if (kind === 'facing') {
      const yaw = facingYaw ?? (facingYaw = Math.atan2(kingSpawn().pos.x - p.pos.x, kingSpawn().pos.z - p.pos.z));
      return n % 7 === 0 ? along(p, yaw, null, [], ['attack']) : along(p, yaw, null, []);
    }
    // ---------------- ARENA 1 (the open camp): the runner, the kiter, the percher
    if (kind === 'runner' || kind === 'kiter' || kind === 'percher') {
      const k = king && king.alive() ? king : null;
      const loop = (): InputState => {
        if (distXZ(p.pos, RUN_LOOP[loopIdx]) < 3) loopIdx = loopIdx + 1 >= RUN_LOOP.length ? LOOP_FROM : loopIdx + 1;
        const q = RUN_LOOP[loopIdx];
        return along(p, Math.atan2(q.x - p.pos.x, q.z - p.pos.z), null, ['forward', 'sprint']);
      };
      if (kind === 'runner') {
        // sprints out of the camp and keeps running (never fights) for RUNNER_RUN s, then stops dead
        if (now < RUNNER_RUN) return loop();
        if (stopAt === null) stopAt = now;
        if (catchTime === null && k && distXZ(k.pos, p.pos) <= 3.5) catchTime = now - stopAt;
        return scriptedInput([]);
      }
      if (kind === 'percher') {
        // engaged (he saw the player walk in), the player climbs to the perch outside the camp: placed on its top
        if (!perched && now >= 1) {
          perched = true;
          Object.assign(p.pos, { x: 0, y: PERCH_PILLAR.box.max.y + 0.001, z: 35 });
          Object.assign(p.vel, { x: 0, y: 0, z: 0 });
        }
        if (!perched || !k) return scriptedInput([]);
        return n - lastAtk >= 24 ? aimed(p, k, [], ['throw']) : aimed(p, k, []);
      }
      // the KITER: out of the camp, opens 30 m on the King, turns and throws three shurikens, runs again
      if (!k) return scriptedInput([]);
      const kdist = distXZ(p.pos, k.pos);
      if (kitePhase === 'run') {
        if (kdist >= 30 && p.pos.z > 16) {
          kitePhase = 'throw';
          kiteThrows = 0;
        } else return loop();
      }
      if (kiteThrows >= 3 || kdist < 12) {
        kitePhase = 'run';
        return loop();
      }
      if (n - lastAtk >= RHYTHM) {
        kiteThrows++;
        return aimed(p, k, [], ['throw']);
      }
      return aimed(p, k, []);
    }
    // ---------------- the ORBIT STRIKER (lead 73b1f780): sprints a 2 m circle round him and swipes (light strings only)
    // whenever it is at his flank or back and in reach; rolls away as a tell opening on it lands (his, or a henchman's
    // within reach). Skilled reactions (0–3 frames). Henchmen are otherwise ignored.
    if (kind === 'orbit') {
      const k = king && king.alive() ? king : null;
      if (!k) return scriptedInput([]);
      const kd = distXZ(p.pos, k.pos);
      const due = tells
        .filter((t) => {
          const e = w.sim.actors.find((x) => x.id === t.enemy);
          return !!e && e.alive() && now - t.t >= t.react && now - t.t < t.dur + DT && distXZ(e.pos, p.pos) < (isKing(e) ? 4.6 : 3.2);
        })
        .sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
      if (due && canRoll()) {
        const owner = w.sim.actors.find((x) => x.id === due.enemy)!;
        const left = due.dur - (now - due.t);
        if (left <= LEAD * DT && left > -DT) return roll(freest(awayYaw(owner.pos), ESCAPE), owner);
      }
      if (kd > 4) return aimed(p, k, ['forward', 'sprint']);
      const b = Math.atan2(p.pos.x - k.pos.x, p.pos.z - k.pos.z);
      const steer = Math.max(-2, Math.min(2, (ORBIT_R - kd) * 1.2));
      const moveYaw = b + Math.atan2(1, steer);
      let off = Math.abs(b - k.view().yaw) % (2 * Math.PI);
      if (off > Math.PI) off = 2 * Math.PI - off;
      const flank = off > ORBIT_FLANK;
      if (kd <= 2.6 && flank && n - lastAtk >= RHYTHM) return ORBIT_OPTS.aimSwipe ? aimed(p, k, [], ['attack']) : along(p, moveYaw, k, ['forward', 'sprint'], ['attack']);
      return along(p, moveYaw, k, ['forward', 'sprint']);
    }
    if (kind === 'panic') {
      const fresh = tells.find((t) => !t.answered && now - t.t < t.dur);
      if (fresh) {
        fresh.answered = true;
        panicDir = (['left', 'right', 'back', 'forward'] as Action[])[Math.floor(rng.next() * 4)];
        panicUntil = now + 0.05;
        const t = nearest();
        return t ? aimed(p, t, [panicDir], ['dodge']) : scriptedInput([panicDir], ['dodge']);
      }
      if (now < panicUntil) {
        const t = nearest();
        return t ? aimed(p, t, [panicDir]) : scriptedInput([panicDir]);
      }
      return mash();
    }
    // ---------------- skilled / decent
    const k = king && king.alive() ? king : null;
    const kd = k ? distXZ(p.pos, k.pos) : Infinity;
    // every view cue is updated on every frame, before any branch may return (first frame seen, cleared when it ends)
    const kv = k ? k.view() : null;
    // RULE 1: an opening nobody could predict (a poise break, not the end of a charge) is a cue: reaction + miss
    const poiseBreak = !!kv && kv.anim === 'stagger' && kingTell !== 'rush';
    if (poiseBreak && !cues.current('open') && kv) openLen = openingLength(kv.anim);
    cues.update('open', poiseBreak, now);
    cues.update('riposte', kind === 'skilled' && !riposted && now - perfectAt <= DEPTH.riposteWindow - DT, now);
    // RULE 2: the charge's end, predicted from his line while he runs (what stands in it, what is left of 14 m)
    if (k && kv && ant && ant.kind === 'rush' && kv.anim === 'rush' && !ant.decided) {
      if (!ant.from) ant.from = { x: k.pos.x, z: k.pos.z };
      const sp = Math.hypot(kv.vel.x, kv.vel.z);
      if (sp > 1) {
        const left = Math.max(0, BANDIT_KING.charge.maxDistance - Math.hypot(k.pos.x - ant.from.x, k.pos.z - ant.from.z));
        const a = { x: k.pos.x, y: k.pos.y + 1.2, z: k.pos.z };
        const hit = w.sim.physics.raycast(a, { x: a.x + (kv.vel.x / sp) * left, y: a.y, z: a.z + (kv.vel.z / sp) * left });
        const toWall = hit && hit.solid ? Math.max(0, hit.t * left - 0.8) : Infinity;
        ant.hitWall = toWall < left;
        ant.predicted = now + Math.min(left, toWall) / BANDIT_KING.charge.speed;
      }
    }
    // RULE 2b: the first frame the bot SEES the threat resolve — he has landed (grounded, out of the leap) / stopped running
    if (k && kv && ant && mustResolve(ant) && ant.resolvedAt === null && ant.predicted !== null) {
      const landed = ant.kind === 'slam' ? kv.grounded && kv.anim !== 'slam' && now >= ant.predicted - 0.2 : kv.anim !== 'rush' && kv.anim !== 'windup' && !!ant.from;
      if (landed) ant.resolvedAt = now;
    }
    const antPunish = anticipated(now, k, kd);
    if (now < sideUntil && !antPunish) return along(p, sideYaw, k ?? nearest() ?? null);
    // THE ROAD: walk it until the ambush springs (nobody fights a bamboo grove it has not seen)
    if (road && living().every((a) => isBandit(a) && a.isLurking())) return along(p, 0, null, ['forward']);
    // knocked down the river bank (the ascent camp's east side): back to the bank and up its climbable face
    if (ascent && p.pos.y < -1) {
      // a cleaver tell from the lip above: step along the river (across its line) first — then climb (K8a.2: he throws
      // down the bank from close)
      const tell = k ? tells.find((t) => t.enemy === k.id && t.kind === 'throw' && !t.miss && now - t.t >= t.react && now - t.t < t.dur + 0.3) : undefined;
      if (k && tell && tell.dur - (now - tell.t) <= 0.25) {
        sideYaw = p.pos.z >= 0 ? Math.PI : 0; // toward the camp's middle (room along the bank)
        sideUntil = now + 0.6;
        return along(p, sideYaw, k);
      }
      return along(p, -D90, k ?? null, ['forward'], n % 12 === 0 ? ['jump'] : []); // jump onto the climbable face
    }
    // stepped out through the open north (the arena is the courtyard; outside it the King only throws): back in
    if (kind !== 'gateroad' && yard && p.pos.y > -1 && (p.pos.z > yard.max.z + 0.5 || p.pos.x < yard.min.x - 0.5 || p.pos.z < yard.min.z - 0.5)) {
      backInNow = true;
      return along(p, backInYaw(), k ?? null);
    }
    // just up the bank's face, still on its lip (outside the yard): step IN before anything else — never back off the edge
    if (yard && ascent && p.pos.y > -1 && p.pos.x > yard.max.x + 0.1) {
      // (the King stands stunned within his reach, nothing between them: he strikes — from the lip too)
      if (k && cues.current('open') && cues.ready('open', now) && kd <= 2.6 && Math.abs(k.pos.y - p.pos.y) <= 1.2 && w.sim.physics.lineOfSight({ x: p.pos.x, y: p.pos.y + 1.1, z: p.pos.z }, { x: k.pos.x, y: k.pos.y + 1.1, z: k.pos.z })) {
        cues.answer('open', now);
        return aimed(p, k, [], n - lastAtk >= RHYTHM ? ['attack'] : []);
      }
      // straight in, jumping while the lip is still above his step (he stood under it for 159 s: seed 18). No ground made
      // for a second (a wall stands there): along the bank a while, toward the court's middle first, and in again
      if (n - lip.n > 1) Object.assign(lip, { best: p.pos.x, at: now, until: -Infinity, dir: p.pos.z >= 0 ? -1 : 1 });
      lip.n = n;
      if (p.pos.x < lip.best - 0.3) Object.assign(lip, { best: p.pos.x, at: now });
      const hop = n % 12 === 0 && p.pos.y < yard.min.y - MOVE.stepHeight ? (['jump'] as Action[]) : [];
      if (now >= lip.until && now - lip.at > 1) Object.assign(lip, { until: now + lip.leg, leg: lip.leg + 1, turned: true });
      if (now < lip.until) return along(p, lip.dir > 0 ? 0 : Math.PI, k ?? null, ['forward'], hop);
      if (lip.turned) Object.assign(lip, { turned: false, best: p.pos.x, at: now, dir: -lip.dir }); // (the other way next time, a little longer)
      return along(p, -D90, k ?? null, ['forward'], hop);
    }
    if (kind === 'camper' && k && p.pos.y > 2 && k.pos.y < 1) {
      // on the perch with the King below (a REAL camper: it stays up there). Room to the deck's edge along a yaw:
      const room = (yaw: number): number => {
        const dx = Math.sin(yaw);
        const dz = Math.cos(yaw);
        const tx = dx > 1e-6 ? (deck.max.x - p.pos.x) / dx : dx < -1e-6 ? (deck.min.x - p.pos.x) / dx : Infinity;
        const tz = dz > 1e-6 ? (deck.max.z - p.pos.z) / dz : dz < -1e-6 ? (deck.min.z - p.pos.z) / dz : Infinity;
        return Math.max(0, Math.min(tx, tz));
      };
      // his leap-up tell: drop off the FAR side (the only time a camper leaves the deck)
      const leap = tells.find((t) => t.enemy === k.id && t.kind === 'slam' && !t.miss && now - t.t >= t.react && now - t.t < t.dur);
      if (leap) {
        deckStep = null;
        sideYaw = awayYaw(k.pos);
        sideUntil = now + 0.8;
        return along(p, sideYaw, k, ['forward', 'sprint']);
      }
      // a deck step under way: a sneak of ≤ 0.8 m, stopping short of the edge
      if (deckStep) {
        const moved = Math.hypot(p.pos.x - deckStep.from.x, p.pos.z - deckStep.from.z);
        if (now < deckStep.until && moved < deckStep.len && room(deckStep.yaw) > 0.45) return along(p, deckStep.yaw, k, ['forward', 'sneak']);
        deckStep = null;
      }
      // answer his cleaver tells: a short step across the cleaver's line toward the roomier side (or a jump in place)
      const tell = tells.find((t) => t.enemy === k.id && t.kind === 'throw' && !t.miss && now - t.t >= t.react && now - t.t < t.dur + 0.3);
      if (tell && tell.dur - (now - tell.t) <= 0.25 + kd / 20) {
        const away = awayYaw(k.pos);
        const [ra, rb] = [room(away + D90), room(away - D90)];
        const yaw = ra >= rb ? away + D90 : away - D90;
        const r = Math.max(ra, rb);
        if (r < 0.9) return aimed(p, k, [], ['jump']); // cornered: a jump in place
        deckStep = { from: { x: p.pos.x, z: p.pos.z }, yaw, len: Math.min(0.8, r - 0.5), until: now + 0.5 };
        return along(p, yaw, k, ['forward', 'sneak']);
      }
      // keep off the edge: within 0.6 m of one, sneak back toward the deck's middle
      const cx = (deck.min.x + deck.max.x) / 2;
      const cz = (deck.min.z + deck.max.z) / 2;
      const edge = Math.min(p.pos.x - deck.min.x, deck.max.x - p.pos.x, p.pos.z - deck.min.z, deck.max.z - p.pos.z);
      if (edge < 0.6) return along(p, Math.atan2(cx - p.pos.x, cz - p.pos.z), k, ['forward', 'sneak']);
      if (n - lastAtk >= 24) {
        return aimed(p, k, [], ['throw']);
      }
      return aimed(p, k, []);
    }
    // 1. a landing ring we are in: run out of it (roll at the last moment if still inside)
    const ring = rings.find((r) => !r.miss && now - r.t >= r.react && now - r.t < r.dur + 0.05);
    if (ring) {
      const d = distXZ(p.pos, ring.to);
      const left = ring.dur - (now - ring.t);
      if (d < ring.radius + 1.0) {
        const yaw = freest(awayYaw(ring.to), ESCAPE);
        if (left <= LEAD * DT + DT && d < ring.radius + 0.5 && canRoll()) return roll(yaw, k);
        return along(p, yaw, k);
      }
    }
    // RULE 2: the anticipated punish of a recognised attack (it leaves the back-off as the attack's last active frames end)
    if (antPunish) return commitAnticipation(antPunish, now);
    // 2. the most urgent noticed tell of a living enemy — retired as soon as its VISIBLE occurrence ends: a tell is live
    // while its owner still shows it (telegraphing), and through the 0.2 s grace only while the strike it announced runs
    // (an interrupted tell — a poise break, a flinch — is gone at once)
    const tellVisible = (t: Tell, e: Actor): boolean => {
      const v = e.view();
      if (now - t.t < t.dur) return v.anim === 'windup' || v.telegraph === t.kind;
      return v.anim === 'attack' || v.anim === 'rush' || v.anim === 'slam' || v.anim === 'throw' || v.anim === 'windup';
    };
    const urgent = tells
      .filter((t) => {
        const e = w.sim.actors.find((x) => x.id === t.enemy);
        return !!e && e.alive() && !t.miss && now - t.t >= t.react && now - t.t < t.dur + 0.2 && tellVisible(t, e);
      })
      .sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
    if (urgent) {
      const owner = w.sim.actors.find((x) => x.id === urgent.enemy)!;
      const left = urgent.dur - (now - urgent.t);
      const d = distXZ(p.pos, owner.pos);
      const away = awayYaw(owner.pos);
      if (isKing(owner)) {
        if (urgent.kind === 'rush' || urgent.kind === 'throw') {
          // step out of the lane / the cleaver's line as the lock comes (he never tracks after it): the freer side
          const lead = urgent.kind === 'rush' ? Math.min(0.45, 0.2 + 2.2 / Math.max(d, 1)) : 0.2;
          if (left <= lead) {
            sideYaw = freest(away, [D90, -D90, D90 + 0.4, -D90 - 0.4]);
            sideUntil = now + left + (urgent.kind === 'rush' ? 0.45 : 0.6);
            return along(p, sideYaw, owner);
          }
          return aimed(p, owner, []); // hold: let him commit (toward the wall behind us)
        }
        if (urgent.kind === 'slash') {
          if (d < 4.6) {
            const yaw = freest(away, ESCAPE);
            if (left <= LEAD * DT && left > -DT && canRoll()) return roll(yaw, owner);
            return along(p, yaw, owner);
          }
        }
        if (urgent.kind === 'slam' && left > 0) return aimed(p, owner, []);
      }
    }
    // 2a'. skilled: the riposte after a perfect dodge — the first swipe the roll's tail allows, at a grunt in its lunge
    if (cues.ready('riposte', now) && now - rollAt >= MOVE.dodgeCancelFrom) {
      const r = living()
        .filter((a) => isBandit(a) && distXZ(a.pos, p.pos) <= DEPTH.riposteRange)
        .sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
      if (r) {
        cues.answer('riposte', now);
        riposted = true;
        return aimed(p, r, [], ['attack']);
      }
    }
    // 2b. a bandit winding up next to us: it flinches on every hit — cut it out of its swing; roll if too late
    const threat = tells
      .filter((t) => {
        const e = w.sim.actors.find((x) => x.id === t.enemy);
        return !!e && e.alive() && isBandit(e) && !t.miss && now - t.t >= t.react && now - t.t < t.dur && tellVisible(t, e) && distXZ(e.pos, p.pos) < gruntReact;
      })
      .sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
    if (threat) {
      const owner = w.sim.actors.find((x) => x.id === threat.enemy)!;
      const left = threat.dur - (now - threat.t);
      const d = distXZ(p.pos, owner.pos);
      if (d <= 2.3 && left > 0.12 && n - lastAtk >= RHYTHM) {
        return aimed(p, owner, [], ['attack']);
      }
      if (kind === 'skilled' && canRoll()) {
        const committed = living().filter((a) => isBandit(a) && a.view().anim === 'windup' && a.view().telegraphCommitted && distXZ(a.pos, p.pos) < gruntRollReach());
        if (committed.length <= 1) {
          if (left <= ACROSS_LEAD * DT && left > -DT) {
            const away = awayYaw(owner.pos);
            return roll(freest(away, [D90, -D90, D90 + D45, -D90 - D45]), owner);
          }
          if (left <= LEAD * DT) return aimed(p, owner, []); // hold for the late roll
        }
      }
      if (left <= LEAD * DT && canRoll()) return roll(freest(awayYaw(owner.pos), ESCAPE), owner);
      if (d > 2.3 && left > 0.2) return aimed(p, owner, ['forward']);
    }
    // 3. punish: the King stunned / staggered / recovering (a charge spin into a long opening)
    const occ = cues.current('open');
    if (k && occ && cues.ready('open', now) && !punishGo.has(occ.start)) {
      const close = Math.max(0, kd - 2.6) / MOVE.sprintSpeed;
      punishGo.set(occ.start, now - occ.start + close + COMBAT.swipes[0].startup + 0.1 <= openLen);
    }
    if (k && occ && cues.ready('open', now) && punishGo.get(occ.start)) {
      cues.answer('open', now);
      if (kd > 2.6) return aimed(p, k, kd > 5 ? ['forward', 'sprint'] : ['forward']);
      if (n - lastAtk >= RHYTHM) {
        return aimed(p, k, [], ['attack']);
      }
      return aimed(p, k, []);
    }
    // 4. henchmen: clear the nearest one while the King is not on top of us
    const bandit = living()
      .filter((a) => isBandit(a))
      .sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
    if (bandit && distXZ(bandit.pos, p.pos) < 5 && kd > 4.5) {
      const bd = distXZ(bandit.pos, p.pos);
      if (bd > 1.8) return aimed(p, bandit, ['forward']);
      if (n - lastAtk >= RHYTHM) {
        return aimed(p, bandit, [], ['attack']);
      }
      return aimed(p, bandit, []);
    }
    // ARENA 1 — the GATE-AND-ROAD decent player fights out on the open ground north of the camp: back out there first
    if (kind === 'gateroad' && yard && (p.pos.z < yard.max.z + 6 || p.pos.x > 8 || distXZ(p.pos, ROAD_HOME) > 16)) {
      // out of the camp west of its deck, through the north opening, to the open ground (never along the river bank)
      const q = p.pos.z < yard.max.z ? (p.pos.z < 0.5 && p.pos.x > -3 ? RUN_LOOP[0] : RUN_LOOP[1]) : ROAD_HOME;
      return along(p, Math.atan2(q.x - p.pos.x, q.z - p.pos.z), k ?? null, ['forward']);
    }
    // 5. kite the King at 6–8 m (backing off into free ground; walls behind make his charges stun him)
    if (k) {
      if (kd < 6) return along(p, baitYaw(awayYaw(k.pos)) ?? freest(awayYaw(k.pos), ESCAPE), k);
      if (kd > 8.5) return aimed(p, k, ['forward']);
      return aimed(p, k, []);
    }
    const t = nearest();
    if (!t) return scriptedInput([]);
    if (distXZ(t.pos, p.pos) > 1.8) return aimed(p, t, ['forward']);
    if (n - lastAtk >= RHYTHM) {
      return aimed(p, t, [], ['attack']);
    }
    return aimed(p, t, []);
  };
  let t = 0;
  let meter: IdleMeter | null = null;
  let stunsSeen = 0;
  let stunsBaited = 0;
  let stunsSelf = 0;
  for (let i = 0; i < Math.round(maxT / DT) && p.alive(); i++) {
    if (!king) king = (w.sim.actors.find(isKing) as BanditKing | undefined) ?? null;
    if (king && !king.alive()) break;
    if (road && (!living().length || (p.pos.z > ROAD.end && living().every((a) => isBandit(a) && a.isLurking())))) break;
    backInNow = false;
    const inp = policy();
    audit.backInRun = backInNow ? audit.backInRun + 1 : 0;
    audit.backInLongest = Math.max(audit.backInLongest, audit.backInRun);
    // the sword's rhythm counts the attacks (and throws) the bot actually EMITTED — never a candidate it did not select
    if (inp.pressed.attack || inp.pressed.throw) lastAtk = n;
    w.step(inp);
    opts.onStep?.(w);
    if (king) {
      // wall stuns only (a ledge teeter and a poise stagger are counted apart)
      wallStuns = king.wallStunCount;
      teeters = king.teeterCount;
    }
    if (king && king.cannotReach()) unreachableTicks++;
    // IDLE by its outcome (IdleMeter); his wall stuns, the bot's bait apart from the rest
    if (king && !meter) meter = new IdleMeter(w, king);
    meter?.update();
    if (king && king.wallStunCount > stunsSeen) {
      if (w.sim.time - baitAt <= 3) stunsBaited += king.wallStunCount - stunsSeen;
      else stunsSelf += king.wallStunCount - stunsSeen;
      stunsSeen = king.wallStunCount;
    }
    if (opts.trace && (i % (opts.traceEvery ?? 15) === 0)) {
      const kk = king as BanditKing | null;
      const dn = (Object.keys(inp.down) as Action[]).filter((x) => inp.down[x]).join('+');
      const pr = (Object.keys(inp.pressed) as Action[]).filter((x) => inp.pressed[x]).join('+');
      opts.trace(`${w.sim.time.toFixed(2)} p(${p.pos.x.toFixed(2)},${p.pos.y.toFixed(2)},${p.pos.z.toFixed(1)}) hp ${p.hp()} ${p.motor.mode} in[${dn}|${pr}] K ${kk ? `${kk.currentState()}/${kk.debugInfo().attack ?? '-'} d ${distXZ(kk.pos, p.pos).toFixed(1)} hp ${kk.hp().toFixed(0)} (${kk.pos.x.toFixed(1)},${kk.pos.z.toFixed(1)})` : '-'} B ${living().filter(isBandit).map((b) => `${(b as unknown as { debug(): { action: string } }).debug().action}@${distXZ(b.pos, p.pos).toFixed(1)}`).join(' ')}`);
    }
    t += DT;
  }
  const benchAudit: BenchAudit = { freestAsked: audit.freestAsked, freestRoom: audit.freestRoom, baitAsked: audit.baitAsked, baitFound: audit.baitFound, backInLongest: audit.backInLongest * DT, kingIdleLongest: (meter?.close(), meter?.longest ?? 0), kingSlow: meter?.slow ?? [], kingIdleDetour: meter?.longestDetour ?? 0, stunsBaited, stunsSelf, kingDetours: (king as BanditKing | null)?.campDetours ?? 0 };
  // BENCH AUDIT: a search that never succeeds, or a clamp that pins the bot, means the bot is not playing the level it
  // runs on — the row would measure the bench, not the fight: fail the run
  const where = `${kind} seed ${seed} at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`;
  if (opts.audit !== false && benchAudit.freestAsked >= 20 && !benchAudit.freestRoom) throw new Error(`bench audit: ${where}: ${benchAudit.freestAsked} escape searches, none found 1 m of room`);
  // (the bait-a-wall search finding no wall is no failure: round the well in the open court there legitimately is none —
  // counted in audit.baitAsked / baitFound)
  if (opts.audit !== false && benchAudit.kingIdleLongest > BENCH_IDLE_LIMIT) throw new Error(`bench audit: ${where}: the King was idle ${benchAudit.kingIdleLongest.toFixed(1)} s (no laned strike, no route closed) at an engaged, visible player: a freeze`);
  if (opts.audit !== false && benchAudit.kingIdleDetour > BENCH_IDLE_DETOUR_LIMIT) throw new Error(`bench audit: ${where}: the King was idle ${benchAudit.kingIdleDetour.toFixed(1)} s through a detour`);
  if (opts.audit !== false && benchAudit.backInLongest > BENCH_PIN_LIMIT) throw new Error(`bench audit: ${where}: the back-into-the-court clamp held the bot ${benchAudit.backInLongest.toFixed(1)} s without a break`);
  // spacing: strike instants of DIFFERENT owners closer than 0.25 s
  let spacingViolations = 0;
  strikes.sort((a, b) => a.t - b.t);
  for (let a = 0; a < strikes.length; a++)
    for (let b = a + 1; b < strikes.length && strikes[b].t - strikes[a].t < 0.25 - 1e-6; b++)
      if (strikes[b].owner !== strikes[a].owner) {
        spacingViolations++;
        opts.trace?.(`VIOLATION ${strikes[a].owner}@${strikes[a].t.toFixed(3)} ${strikes[a].what ?? ''} vs ${strikes[b].owner}@${strikes[b].t.toFixed(3)} ${strikes[b].what ?? ''}`);
      }
  let hitPairs = 0;
  for (let a = 1; a < playerHits.length; a++) if (playerHits[a] - playerHits[a - 1] < 0.25 - 1e-6) hitPairs++;
  const kk = king as BanditKing | null;
  return {
    audit: benchAudit,
    won: road ? !living().length : !!kk && !kk.alive(),
    died: !p.alive(),
    t,
    pipsLost: pips,
    kingHp: kk ? kk.hp() : -1,
    wallStuns,
    spacingViolations,
    hitPairs,
    dmgByState,
    pipsBy,
    deathBy: p.alive() ? null : lastBlow,
    kingSwings,
    kingSwingHits,
    teeters,
    cues: opts.cueLog ? cues.log : undefined,
    anticipations: opts.cueLog ? antLog : undefined,
    henchmenKilled: w.sim.actors.filter((a) => isBandit(a) && !a.alive() && !(a as { isGone(): boolean }).isGone()).length,
    catchTime: kind === 'runner' ? catchTime : undefined,
    dmgWhileUnreachable,
    unreachableSeconds: unreachableTicks * DT,
    kingDamage,
  };
}
