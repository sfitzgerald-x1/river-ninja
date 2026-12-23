// THE PALACE's COURTS, MEASURED: does an average fighter survive the drill yard, the garden and the Arrow Walk, and what kills him?
// The built journey (seed 1) with its own garrison, the real player, the real gate controller, wired as `fullWalk.test.ts` wires them.
// The fighter is the forecourt's (`lastwatch.measure.test.ts`, patioRun P1 on rn/combat-lastwatch): the bench's decentBot, a 0–3 frame
// reaction delay per seed, NO ability; it walks the main way until a court enemy is awake or within 8 m. It never dodges an arrow and
// never throws. TWO differences, both needed on the real level:
//  - its idle input keeps the last camera (the fixture stood at the origin; here the origin is 800 m off, and the whites arrive out of
//    the camera's view);
//  - an archer on a gallery or a roof is not one of its targets (it would stand under him for ever); his arrows still hit.
// Squads of the courts already behind him are not spawned and their gates are open; every other palace squad is there and may join in.
// Rows only under MEASURE=1. PC_COURT=drill,garden,lane  PC_HP=7,4  PC_SEEDS=20  PC_FROM=1  PC_VAR=<variant>  PC_TRACE=1 (a step log)
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { BarredGates } from '../../core/barredGates';
import { emptyInput } from '../../core/input';
import { Rng, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { Squad } from '../enemies/squad';
import { NinjaActor } from '../enemies/ninja';
import { PhantomActor } from '../phantom/phantom';
import { blindCount } from './blindCount.testkit';
import { CAMERA_LINE } from './lens.testkit';
import { ARCHER } from '../shared/tuning';
import { DECENT, standardPlayer, type PlayerSettings } from './standardPlayers.testkit';
import { ISLAND_LOOP, MAIN_WAY, WEST_WAY } from '../../world/journey/palace/palace';
import { alongYaw } from '../bandit/botkit';
import { chestOf } from '../shared/targeting';
import { scriptedInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { MOVE } from '../shared/tuning';
import { sees, inFrame, BODY_POINTS } from '../phantom/seen.testkit';
import { applyStandIn } from './standInPagoda.testkit';
import * as Appear from '../phantom/appear';
import * as PhantomKit from '../phantom/testkit';
import { beforeBlow, everyStrike, fighterBot, GameEye, onLaunch, onSeenLeap, senseFor, viewOf, type Notice, type StrikeLog } from './fighter';
import { stretchPlayerV2, type WhoV2 } from '../phantom/stretchPlayersV2.testkit';
import { decentBot, hintFor, type BenchEvent, type BotSense } from './bench';

const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type XZ = [number, number];
type Body = Actor & { groupId?: number };

interface CourtDef {
  name: string;
  /** squads he has already beaten: not spawned, their gates open */
  behind: number[];
  first: number[];
  second: number[];
  /** archers over the court: never the bot's targets */
  over: number[];
  gate: number;
  way: XZ[];
  floorNear: number;
  /** where the run ends, once the squads are dead and the gate is open */
  exit?: (p: Vec3) => boolean;
  /** drops he can be knocked down, with no way up on foot: the floor there, the face he climbs (its z, toward −z) and how far back he
   *  goes to run at it. He sprints and double-jumps back up (the walk agent: 20 of 20 with the real player), whoever waits above. */
  pits?: { x0: number; x1: number; z0: number; z1: number; top: number; face: number; back: number }[];
  /** where he heads first when his way does not start where he stands (out of a side yard by its door) */
  detour?: (p: Vec3) => XZ | null;
  /** the court's box, x0 x1 z0 z1 (PC_LETGO: where everyone let him go) */
  box?: [number, number, number, number];
  /** squads he fights on the way in, his hearts kept full: the measure starts, at the hearts given, once they are dead and the gate is open */
  warm?: number[];
  /** once the court is clear and its gate open he walks on, never fighting back, for this many seconds */
  walkOn?: number;
  /** A walled maze: he goes for an enemy only while he sees him, or saw him within the last second, and walks the way otherwise (the
   *  forecourt's bot ignores walls: here it stood at one, swinging at the reds behind it, in 18 of 19 runs). The open courts do without. */
  walls?: boolean;
  /** places he walks to once the court is clear and stands still at, `s` seconds each, before he goes on */
  halts?: { x: number; z: number; s: number }[];
}
const COURTS: Record<string, CourtDef> = {
  // (the first gate's box: 500's three blades, 3000 to 3002, before the portcullis; he comes up the pilgrim road's last stretch)
  gatebox: { name: 'GATE BOX', behind: [], first: [500], second: [], over: [], gate: 1, way: [[26, 757], [26, 772], [28, 784], [28, 793]], floorNear: 65 },
  drill: { name: 'DRILL YARD', behind: [500], first: [501], second: [502], over: [], gate: 2, way: [[28, 787], ...MAIN_WAY.slice(0, 4)], floorNear: 68 },
  garden: { name: 'GARDEN', behind: [500, 501, 502, 503, 504], first: [506], second: [507], over: [505], gate: 4, way: [[32, 832], [32, 838], ...ISLAND_LOOP], floorNear: 68 },
  // the same, and on over the lowered drawbridge into the hall's doorway: the way out runs under the pagoda archer
  gardenout: { name: 'GARDEN, AND OUT OVER THE DRAWBRIDGE', behind: [500, 501, 502, 503, 504], first: [506], second: [507], over: [505], gate: 4, way: [[32, 832], [32, 838], ...ISLAND_LOOP, [-36.5, 856]], floorNear: 68, exit: (p) => p.x < -30 },
  lane: { name: 'ARROW WALK', behind: [500, 501, 502], first: [503], second: [], over: [504], gate: 3, way: [[-34, 819], [-34, 824], ...MAIN_WAY.slice(6), [32, 844]], floorNear: 68, exit: (p) => p.z > 841 },
  // the same, and once the reds are dead he stops 5 s before each archer's post, under the gallery (z 828.5), then goes on
  lanehalt: { name: 'ARROW WALK, STOPPING UNDER THE GALLERY', behind: [500, 501, 502], first: [503], second: [], over: [504], gate: 3, way: [[-34, 819], [-34, 824], ...MAIN_WAY.slice(6), [32, 844]], floorNear: 68, exit: (p) => p.z > 841, halts: [{ x: -12, z: 828, s: 5 }, { x: 23.1, z: 828, s: 5 }] },
  alleys: { name: 'STOREHOUSE ALLEYS', behind: [500, 501, 502, 503, 504, 505, 506, 507, 508, 509], first: [510, 511], second: [], over: [], gate: 6, walls: true, way: [[-35, 876], ...WEST_WAY.slice(10, 18)], floorNear: 72.5 },
};
/** Changes tried inside the test only, on a copy of the level's spawns. */
interface Variant {
  spawns?: (s: EnemySpawn[]) => EnemySpawn[];
  /** enemies that start the fight elsewhere, unaware, their posts unchanged: where a guard that gave up on its way home stands */
  standsAt?: Record<number, { x: number; y: number; z: number; yaw: number }>;
  /** solids added to the copy of the level */
  boxes?: Box3[];
  /** the level built without this stage (PC_STAGES) */
  stage?: string;
  /** any other change to the copy of the level, before anything is made from it */
  level?: (l: Level) => void;
  /** THE ARCHERS. Absent: as built — `ARCHER_AI.noDraw` keeps an archer from drawing on a player within another group's ambush
   *  trigger + 13 m, and the palace's triggers cover whole courts. 'shoot': the proposed fix, the groups with an `ambush.leash` make no
   *  such zone (the shrines' zones stay). 'quietAfterRise': that, and he draws no more once the court's whites have risen. */
  archers?: 'shoot' | 'quietAfterRise';
  /** 3014, the Captain's idea: silent while he is at the garden's entrance (x > 20) and while he is on the drawbridge */
  archerQuietAt?: boolean;
  /** she starts no draw while a red's warning runs or a white's strike is under way, and they start none while she draws */
  archerTurns?: boolean;
  /** ARCHER.cooldownMin and cooldownMax, s */
  archerPause?: [number, number];
  /** the archers over the court are told where he is from the moment its squad notices him (as built nobody tells the pagoda's) */
  archersTold?: boolean;
  /** the court's whites rise this many seconds after their first squad is dead (as built: on the same step) */
  riseLate?: number;
  /** at the rise, the white farther from him starts its first leap this many seconds later than the nearer one */
  leapGap?: number;
  /** ANOTHER PLAYER: he waits for a heavy's swing, and rolls just before the blow (see `patientBot`) */
  patient?: boolean;
  /** the court's own heavies (its first squad's) spawn with this share of their health */
  heavyHp?: number;
  /** ... and wait this many times as long between attacks */
  heavyPause?: number;
  /** before the fight he climbs the opened pagoda (`level` opens it) and assassinates archer 3014 from behind */
  goesUp?: boolean;
}
/** one enemy's post moved; the run checks that it is open floor */
const MOVED = new Set<number>();
const post = (id: number, x: number, z: number, y?: number, yaw?: number) => (s: EnemySpawn[]): EnemySpawn[] => { MOVED.add(id); return s.map((e) => (e.id === id ? { ...e, pos: { x, y: y ?? e.pos.y, z }, yaw: yaw ?? e.yaw } : e)); };
/** 3046 in group 523, waiting: the yard's circle (its middle, 16 m), its red's group 519 first, the yard as his ground */
const waiting3046 = (at: { x: number; z: number; yaw: number } | null) => (s: EnemySpawn[]): EnemySpawn[] => {
  if (s.some((e) => e.groupId === 523)) throw new Error('group 523 is taken');
  const q = at ? post(3046, at.x, at.z, undefined, at.yaw)(s) : s;
  return q.map((e) => (e.id === 3046 ? { ...e, groupId: 523, ambush: { at: { x: -45, y: 72.5, z: 927 }, radius: 16, armAfter: [519], leash: { min: { x: -57, y: 72, z: 919.8 }, max: { x: -33.4, y: 76, z: 934 } } } } : e));
};
/** archers given watch points in the lane (`EnemySpawn.watch`), at these x, 69.4 up, on z 824.5 */
const watching = (at: Record<number, number[]>) => (s: EnemySpawn[]): EnemySpawn[] => {
  for (const id of Object.keys(at)) if (!s.some((e) => e.id === Number(id) && !e.watch?.length)) throw new Error(`${id}: not there, or it has watch points already`);
  return s.map((e) => (at[e.id] ? { ...e, watch: at[e.id].map((x) => ({ x, y: 69.4, z: 824.5 })) } : e));
};
/** ANOTHER PLAYER, who has learnt the heavy's attacks: the same fighter, but he rolls when THIS attack's blow is about to land, not 0.25 s
 *  after its wind-up starts (20 % missed, ± 0.04 s). A roll protects 0.03 … 0.30 s after its press, and his presses are 0 … 0.05 s late,
 *  so the press aims at the blow's own window: measured from the warning, a sweep lands at 0.70 … 0.84 s, an overhead 0.80 … 0.92, a thrust
 *  0.70 … 0.87 (sooner the nearer he stands: its lunge stops at him), a shove 0.33 … 0.43. decentBot's roll covers 0.28 … 0.60 at most: it never covers the first three. */
const PRESS: Record<string, number> = { sweep: 0.58, slam: 0.67, thrust: 0.61, slash: 0.22 };
interface HeavyRoll { id: number; kind: string; t0: number; at: number; miss: boolean; asked: number | null; rolled: number | null; hit: number | null; far: number }
const patientBot = (heavies: ReadonlySet<number>, seed: number, notes: HeavyRoll[]) => {
  const inner = decentBot(hintFor())(new Rng(seed)), rng = new Rng(seed * 31 + 7);
  return (s: BotSense): InputState => {
    for (const e of s.events) {
      const q = e.p as B;
      if (e.type === 'enemyTelegraph' && heavies.has(q.enemyId)) notes.push({ id: q.enemyId, kind: q.kind, t0: e.time, miss: rng.next() < 0.2, at: e.time + (PRESS[q.kind] ?? 0.25) + (rng.next() * 2 - 1) * 0.04, asked: null, rolled: null, hit: null, far: 0 });
      if (e.type === 'dodge' && q.id === s.me.id) { const n = notes.filter((k) => k.asked !== null && k.rolled === null).pop(); if (n) n.rolled = e.time; }
      if (e.type === 'hit' && q.targetId === s.me.id && q.damage > 0 && heavies.has(q.attackerId)) { const n = notes.filter((k) => k.id === q.attackerId).pop(); if (n) n.hit = e.time; }
    }
    let roll: BotSense['enemies'][number] | null = null;
    for (const k of notes) {
      if (k.asked !== null || k.miss || s.t < k.at - 1e-9 || s.t > k.at + 0.1) continue;
      const e = s.enemies.find((q) => q.id === k.id);
      k.asked = s.t;
      k.far = e ? s.dist(e) : Infinity;
      if (e && k.far < 5.5) roll = e;
    }
    const i = inner({ ...s, enemies: s.enemies.map((e) => (heavies.has(e.id) && e.anim === 'windup' ? { ...e, anim: 'sweep' as const } : e)) });
    return roll ? s.aim(s.chest(roll), ['forward'], ['dodge']) : i;
  };
};
// (the alleys, and 15 s on through G6 to the forecourt's shrine, never fighting back: what the yard's squad (519) costs him once its door
// opens with G6. The stair's squad 512 is left out, so that every heart lost after the gate is 519's)
COURTS.alleyson = { ...COURTS.alleys, name: 'ALLEYS, AND 15 s ON', behind: [...COURTS.alleys.behind, 512], way: [...COURTS.alleys.way, ...WEST_WAY.slice(18, 29)], walkOn: 15 };
COURTS.hall = { name: 'AUDIENCE HALL', behind: [500, 501, 502, 503, 504, 506, 507], first: [508], second: [], over: [505], gate: 5, way: [[-22, 856], ...WEST_WAY.slice(7, 10)], floorNear: 68 };
// (the same hall before the lane, `HALL_FIRST_ON`: in from the drill yard's passage by its new door; it ends when gate 5, over the landing, lifts)
COURTS.hallfirst = { name: 'AUDIENCE HALL, before the lane', behind: [500, 501, 502], first: [508], second: [], over: [], gate: 5, way: [[-34, 822], [-37.5, 828.5], [-37.5, 834.75], [-36, 841]], floorNear: 68 };
// (the stair, as he comes to it: the alleys fought first, G6 and the yard's door open, the yard's squad awake behind him; to the forecourt's shrine)
COURTS.stair = { name: "THE LAST STAIR (512), 519 LOOSE BEHIND HIM", behind: COURTS.alleys.behind, warm: [510, 511], first: [512], second: [], over: [], gate: 6, walls: true, way: [...COURTS.alleys.way, ...WEST_WAY.slice(18, 29)], floorNear: 72.5, pits: [{ x0: -32.7, x1: -22, z0: 927.8, z1: 935, top: 74.8, face: 928, back: 5.2 }, { x0: -57, x1: -33.4, z0: 931.8, z1: 940, top: 72.2, face: 932.2, back: 1 }], detour: (p) => (p.x > -57 && p.x < -33.4 && p.z > 918.5 && p.z < 932 && p.y < 74 ? (Math.abs(p.x + 48.5) < 0.8 ? [-48.5, 917] : [-48.5, 921]) : null), exit: (p) => p.y > 77 && p.z < 912 && p.x > -24 };
// (the stair by itself: the yard's squad left out, he starts in front of G6)
COURTS.stairalone = { ...COURTS.stair, name: 'THE LAST STAIR (512) ALONE', behind: [...COURTS.alleys.behind, 510, 511, 519], warm: undefined, way: [[-38, 916.8], ...WEST_WAY.slice(18, 29)] };
// (the optional yard behind the alleys, 519's heavy and blade: in by its door from the north alley, both open)
COURTS.nwyard = { name: 'NORTH-WEST YARD', behind: [...COURTS.alleys.behind, 510, 511, 512], first: [519], second: [], over: [], gate: 0, way: [[-53.5, 916.8], [-48.5, 916.8], [-48.5, 921.5], [-48.5, 926]], floorNear: 72.5 };
// (the climb itself, from the floor of each drop)
COURTS.drop1 = { ...COURTS.stairalone, name: 'OUT OF THE DROP BY THE LANDING', way: [[-28, 929.5], ...WEST_WAY.slice(22, 29)] };
COURTS.drop2 = { ...COURTS.stairalone, name: 'OUT OF THE DROP BEHIND THE YARD', way: [[-49, 933.2], [-48.5, 921], ...COURTS.stairalone.way], floorNear: 70.5 };
/** PC_BOT, THE PLAYER. 'decent' (the default): the forecourt's decentBot, as every row up to 48240da7. 'launch' and 'warning': the shared
 *  fighter of `fighter.ts` (the game's camera, an answer to a white's portal strike), who rolls 0.25 s after the leap, or after the
 *  portal's warning. 'patient': the player who waits for a heavy's blow (`patientBot`), behind the game's camera too. */
/** where on the last stair a point lies */
const stairPlace = (p: { x: number; y: number; z: number }): string => (p.z >= 924 && p.y > 74.5 && p.y < 77 ? 'the landing' : p.y >= 77 && p.z < 919 ? 'the top landing' : p.x >= -27.6 && p.z >= 918 && p.z < 925 && p.y > 74.5 ? 'the second flight' : p.x < -27 && p.z >= 918 && p.z < 925 ? 'the first flight' : p.z < 919 && p.y < 74 ? "the first flight's foot" : 'elsewhere');
const NOTICES: Record<string, (() => Notice) | null> = {
  decent: null,
  launch: () => onLaunch,
  warning: () => everyStrike,
  // 'seen': he answers only a leap whose body is in the picture, nothing solid before it (one memory a fight)
  seen: () => onSeenLeap(sees),
  // 'blow': the shared player who waits for a blow, from any distance a heavy starts at
  blow: () => beforeBlow(),
  patient: null,
  // 'standard': the player of standardPlayers.testkit.ts, DECENT unless PC_REACT, PC_MISS or PC_HEAVYLATE say otherwise
  standard: null,
  // 'stretch': the Hunt Bench's version 3, frozen at 3ac3e762 (version 2 up to c0110a90), PC_WHO=decent | ordinary
  stretch: null,
};
const STANDARD: PlayerSettings = { ...DECENT, react: Number(ENV.PC_REACT ?? DECENT.react), miss: Number(ENV.PC_MISS ?? DECENT.miss), heavyLate: Number(ENV.PC_HEAVYLATE ?? DECENT.heavyLate) };
/** VERSION 2 with version 1's log: what became of each blow is read from the game's own events (his `dodge`, the `hit`), not from what he meant. */
function stretchHim(who: WhoV2, opts: Parameters<typeof stretchPlayerV2>[1]): { decide(s: BotSense): InputState | null; readonly strikes: StrikeLog[]; readonly draws: { id: number; shownAt: number; askedAt: number | null; fate: string }[] } {
  const him = stretchPlayerV2(who, opts), rolls: number[] = [], hits: { id: number; t: number }[] = [];
  return {
    decide(s) {
      for (const e of s.events) {
        if (e.type === 'dodge' && e.p.id === s.me.id) rolls.push(e.time);
        if (e.type === 'hit' && e.p.targetId === s.me.id && (e.p.damage as number) > 0) hits.push({ id: e.p.attackerId as number, t: e.time });
      }
      return him.decide(s);
    },
    /** her draws, and what he made of each */
    get draws() { return him.warnings.filter((w) => w.cls === 'archer' && w.kind === 'shoot'); },
    get strikes() {
      return him.warnings.filter((w) => (w.cls === 'phantom' && w.kind === 'leap') || (w.cls === 'blade' && w.kind === 'slash')).map((w): StrikeLog => ({
        id: w.id, kind: w.cls === 'phantom' ? 'portal' : 'windup', shownAt: w.shownAt, landsAt: w.landsAt, askedAt: w.askedAt,
        rolledAt: w.askedAt === null ? null : (rolls.find((t) => t >= w.askedAt! - 1e-6 && t <= w.landsAt + 0.12) ?? null),
        hitAt: hits.find((h) => h.id === w.id && Math.abs(h.t - w.landsAt) <= 0.2)?.t ?? null,
        why: w.fate as unknown as StrikeLog['why'],
      }));
    },
  };
}
/** A court's heavy that stands in a group of his own (he waits, then comes): the court's group, and his id. */
const OWN_HEAVY: Record<number, number> = { 508: 3020, 512: 3030, 519: 3046 };
/** The court with such a heavy's own group in its place: the second to fight, or behind him, as the court's group is. */
const resolved = (c: CourtDef, all: EnemySpawn[]): CourtDef => {
  const own = (q: number) => { const h = OWN_HEAVY[q] === undefined ? undefined : all.find((e) => e.id === OWN_HEAVY[q])?.groupId; return h === undefined || h === q ? [] : [h]; };
  return { ...c, behind: [...c.behind, ...c.behind.flatMap(own)], second: [...c.second, ...c.first.flatMap(own)] };
};
// THE SHOGUN's PATIO (513's reds, then 514's whites; gate 8, his doors) from its three starts, and THE UPPER WARD (516's reds, then
// 517's whites; no gate). Ways: the combat coder's `FC_ROUTE` in level coordinates; the shrine's resume point as it stands now.
const TO_PATIO = [...COURTS.alleys.behind, 510, 511, 512, 519];
const PATIO: CourtDef = { name: 'PATIO', behind: TO_PATIO, first: [513], second: [514], over: [], gate: 8, way: [], floorNear: 78 };
COURTS.patiowest = { ...PATIO, name: 'PATIO, from the west gap', way: [[-24, 910.5], [-19, 910.5], [-11, 912], [-2, 915], [0, 919], [0, 926]] };
COURTS.patioeast = { ...PATIO, name: 'PATIO, from the east doorway',
  // (a white followed out through the doorway goes home, and so must he: back in by the doorway, not at the wall beside it)
  detour: (p) => (p.x > 21.6 ? (Math.abs(p.z - 920) > 1.2 ? [23.6, 920] : [19, 920]) : null), way: [[24, 920], [19, 920], [18.5, 913.5], [11, 912], [4, 912.5], [1.5, 915], [0, 919], [0, 926]] };
COURTS.patioshrine = { ...PATIO, name: 'PATIO, from the Forecourt shrine', way: [[-18.4, 908.5], [-18.4, 910.5], [-11, 912], [-2, 915], [0, 919], [0, 926]] };
// (the same way in, and he goes only for an enemy he can see, or saw within the last second)
COURTS.patiosight = { ...COURTS.patioshrine, name: 'PATIO, from the Forecourt shrine, going only for what he sees', walls: true };
COURTS.ward = { name: 'UPPER WARD', behind: [...TO_PATIO, 513, 514], first: [516], second: [517], over: [], gate: 0, box: [22, 60, 916, 954],
  // (a red followed out onto the patio: back in by the doorway, not at the wall beside it)
  detour: (p) => (p.x < 21.4 && p.y > 77 && Math.abs(p.z - 920) > 1.2 ? [19, 920] : null), way: [[20, 920], [25, 920], [32, 922], [38, 930], [40, 938]], floorNear: 78 };
// (from the ward's other side: the Temple walk shrine's, where the gorge way comes in)
// (the east ward's optional pair, 520, sitting by the mill: in by the postern, across the dip; the drill yard next door is dead)
COURTS.eastward = { name: 'EAST WARD', behind: [500, 501, 502], first: [520], second: [], over: [], gate: 0, way: [[65, 807], [72, 811.5], [80, 817], [86, 821.5], [87.5, 825]], floorNear: 69 };
COURTS.wardshrine = { ...COURTS.ward, name: "UPPER WARD, from the Temple walk shrine's side", way: [[56, 947], [50, 944], [44, 941], [40, 936], [36, 930]] };
const FILL: Box3 = { min: { x: -32.6, y: 72, z: 928 }, max: { x: -22, y: 75.25, z: 934.4 } };
const STUCK = { 3031: { x: -27.237, y: 75.526, z: 924.322, yaw: -0.22 }, 3032: { x: -23.98, y: 78.001, z: 919.82, yaw: 0 } };
/** `goesUp`: whom he goes up for, and his way: to the pagoda's east doorway, then (from point `UP_IN` on, sneaking) up its stair to her back */
const UP_HER = 3014, UP_IN = 4;
const UP_WAY: XZ[] = [[32, 838], [20, 842], [2, 846], [-8.5, 848.7], [-12.6, 848.7], [-13.2, 845.7], [-16.3, 845.7], [-20.8, 845.7], [-20.8, 848.4], [-13.9, 850.5], [-13.9, 853.7], [-15.4, 853.6], [-16.4, 853.3], [-16.95, 853.2]];
const VARIANTS: Record<string, Variant> = {
  built: {},
  shoot: { archers: 'shoot' },
  told: { archers: 'shoot', archersTold: true },
  // (the Arrow Walk's two archers with watch points on the lane, the Mechanics Lead's row of 2026-12-23; `lanemiddle`: only the middle one each)
  lanewatch: { spawns: watching({ 3012: [-21, -11, 0], 3013: [6, 16, 27] }) },
  lanemiddle: { spawns: watching({ 3012: [-11], 3013: [16] }) },
  // (he goes up first and kills her from behind; and the control, the opened building alone)
  goesup: { archers: 'shoot', archersTold: true, goesUp: true, level: (l) => applyStandIn(l, 'pagoda') },
  toldopen: { archers: 'shoot', archersTold: true, level: (l) => applyStandIn(l, 'pagoda') },
  toldidea: { archers: 'shoot', archersTold: true, archerQuietAt: true },
  toldturns: { archers: 'shoot', archersTold: true, archerQuietAt: true, archerTurns: true },
  toldslow: { archers: 'shoot', archersTold: true, archerQuietAt: true, archerTurns: true, archerPause: [4.4, 6.4] },
  toldquiet: { archers: 'quietAfterRise', archersTold: true },
  // the alleys with the north-west yard shut (its squad 519 out of the fight), and that with one red fewer
  no519: { spawns: (s) => s.filter((e) => e.groupId !== 519) },
  no3026: { spawns: (s) => s.filter((e) => e.id !== 3026) },
  no3029: { spawns: (s) => s.filter((e) => e.id !== 3029) },
  // the garden with red 3017 farther from the other two: on the island by its north-west corner, 6 m from 3015 (as built 4.2), or over
  // the west bridge on the bank, 11 m from him
  far3017: { spawns: (s) => s.map((e) => (e.id === 3017 ? { ...e, pos: { ...e.pos, x: -11, z: 877 } } : e)) },
  bank3017: { spawns: (s) => s.map((e) => (e.id === 3017 ? { ...e, pos: { ...e.pos, x: -21, y: 68, z: 874 } } : e)) },
  late2: { riseLate: 2 },
  gap2: { leapGap: 2 },
  // the hall: its heavy at the south end, behind the reds; or its reds apart, one by the north-west corner and one at the south end
  heavydeep: { spawns: post(3020, -37.5, 836.5) },
  redsapart: { spawns: (s) => post(3021, -39.5, 862)(post(3022, -38, 836)(s)) },
  patient: { patient: true },
  // the hall's or the stair's heavy by himself, and the hall's reds by themselves
  heavyalone: { spawns: (s) => s.filter((e) => !((e.groupId === 508 || e.groupId === 512) && e.class !== 'heavy')) },
  // (the hall's heavy by himself as he stood before he waited: his old post, awake to sight and noise. With the reds taken out, the
  //  waiting one rises while the player is still on the drawbridge, and this walker goes straight at him into the moat)
  heavyold: { spawns: (s) => s.filter((e) => e.groupId !== 508).map((e) => { if (e.id !== 3020) return e; const { ambush: _, ...rest } = e; return { ...rest, pos: { x: -34, y: 68, z: 843 }, yaw: 0.644 }; }) },
  // the hall with one red, 3021, before its waiting heavy
  onered: { spawns: (s) => s.filter((e) => e.id !== 3022) },
  redsalone: { spawns: (s) => s.filter((e) => !((e.groupId === 508 || e.groupId === 512) && e.class === 'heavy')) },
  // the stair's landing: the walled hole behind it filled to its height (75.25), and its heavy posted near the back of the deeper floor
  deepland: { boxes: [FILL], spawns: post(3030, -27.3, 931.5) },
  fillonly: { boxes: [FILL] },
  // the last stair's reds where they get stuck on their way home (the enemies coder, 20 runs on c04a7400 + 08e7537f)
  stuck3031: { standsAt: { 3031: STUCK[3031] } },
  stuck3032: { standsAt: { 3032: STUCK[3032] } },
  stuckboth: { standsAt: STUCK },
  // the patio with its reds already dead: its whites alone (the combat coder's fights that got stuck at the west screen; PC_QUIET=130
  // lets such a fight run past the gate controller's 90 s call)
  // one red of the drill yard, and nobody else in the palace
  lone3004: { spawns: (s) => s.filter((e) => e.id === 3004 || e.groupId < 500 || e.groupId > 540) },
  lone3005: { spawns: (s) => s.filter((e) => e.id === 3005 || e.groupId < 500 || e.groupId > 540) },
  lone3006: { spawns: (s) => s.filter((e) => e.id === 3006 || e.groupId < 500 || e.groupId > 540) },
  // the hall as it was before 4da2e34b: without the closed hillside's zones (outside its west wall), with its east wall 1 m lower, or both
  nohill: { level: (l) => { const n = l.zones.length; l.zones = l.zones.filter((z) => z.tag !== 'closed hillside'); if (l.zones.length === n) throw new Error('no return zone to take out'); } },
  // the north-west yard's heavy waits as the hall's does (a group of his own, `ambush` with its red's group in `armAfter`): at his post, or
  // in the yard's far corner, where the doorway's 6 m do not reach him
  waits: { spawns: waiting3046(null) },
  waitsfar: { spawns: waiting3046({ x: -36.5, z: 931, yaw: Math.atan2(-48.5 + 36.5, 921 - 931) }) },
  nolowwall: { stage: 'lowWall' },
  nozones56: { stage: 'springShelf,northCrease' },
  // (gate 1's cure: both parts off, and each alone, to tell which one moves a fight)
  nogate1: { stage: 'barbicanWall,lowLanding' },
  // (the earth bank outside the east wall and the brook by the mill, `src/world/palaceBank.ts`; the row hands their switches over as stages)
  nobankbrook: { stage: 'bank,brook' },
  nobank: { stage: 'bank' },
  nobrook: { stage: 'brook' },
  nobarbican: { stage: 'barbicanWall' },
  nolanding: { stage: 'lowLanding' },
  wall81: { level: (l) => hallWall81(l) },
  nohill81: { level: (l) => { l.zones = l.zones.filter((z) => z.tag !== 'closed hillside'); hallWall81(l); } },
  no513: { spawns: (s) => s.filter((e) => e.groupId !== 513) },
  hp75: { patient: true, heavyHp: 0.75 },
  hp60: { patient: true, heavyHp: 0.6 },
  pause15: { patient: true, heavyPause: 1.5 },
  pause2: { patient: true, heavyPause: 2 },
  // the whites in sight before they rise, as before `ambush.unseen` (everything else as built): the cause of the garden's harder fight?
  seen: { spawns: (s) => s.map((e) => { if (!e.ambush?.unseen) return e; const { unseen: _, ...ambush } = e.ambush; return { ...e, ambush }; }) },
  // 3026 kept, but posted round the corner in the cross alley (z 892), out of the long line down the west alley
  move3026: { spawns: (s) => s.map((e) => (e.id === 3026 ? { ...e, pos: { ...e.pos, x: -44, z: 892 }, yaw: -Math.PI / 2 } : e)) },
  no519no3026: { spawns: (s) => s.filter((e) => e.groupId !== 519 && e.id !== 3026) },
  no519no3029: { spawns: (s) => s.filter((e) => e.groupId !== 519 && e.id !== 3029) },
};

function hallWall81(l: Level): void {
  const w = l.solids.filter((s) => s.box.min.x >= -29.05 && s.box.max.x <= -27.95 && s.box.min.z >= 832.9 && s.box.max.z <= 869.1 && s.box.max.y > 81.05);
  if (!w.length) throw new Error('no hall wall over 81');
  for (const s of w) { s.box.max.y -= 1; if (s.box.min.y > 80.95) s.box.min.y -= 1; }
}
/** PC_ZONEWHO=1: who asks for deep water and is told of one of the hillside's zones (outside the west walls), when, and how near anyone's body
 *  comes to one. It only listens: the answers are the game's. */
const HILL = (ENV.PC_ZONETAGS ?? 'closed hillside').split(',');
/** PC_HILLBLIND=steer.ts | playerCombat.ts: that file alone is answered as if those zones were not there (with PC_ZONEWHO=1) */
const zoneWho = { on: ENV.PC_ZONEWHO === '1', now: () => 0, him: () => '', dropped: [] as string[], told: [] as string[], asker: 0, hits: new Map<string, { n: number; first: number; box: string }>(), nearest: new Map<string, number>() };
if (zoneWho.on) {
  const P = PhysicsWorld.prototype as B, zonesAt = P.zonesAt, inZone = P.inZone;
  /** true: hide them from this caller */
  const note = (self: B, b: Box3): boolean => {
    if (!zonesAt.call(self, b, 'deepWater', []).some((z: B) => HILL.includes(z.tag))) return false;
    const at = (new Error().stack ?? '').split('\n').filter((l) => /\/src\//.test(l) && !/physics\.ts|measure\.test/.test(l)).slice(0, 4).map((l) => `${/at (?:new )?(\S+)/.exec(l)?.[1] ?? '?'}@${/([\w.]+\.ts)/.exec(l)?.[1] ?? '?'}`).join(' < ');
    // (`hazardAhead`: an attack step or a ground spin of his that is dropped on this step; which one stands in the line that asked)
    if (at.includes('hazardAhead')) zoneWho.dropped.push(`${Math.round(zoneWho.now() * 60)} ${zoneWho.him()}`);
    // (every answer of the kind, for a pair of fights that part: whose question was it on that step, and about which place?)
    const kind = at.includes('spotOnSurface') ? 'flank' : /\bstand@squad/.test(at) || at.includes('Squad.stand') ? 'squad' : at.includes('hazardAhead') ? 'HIS-STEP' : at.split(' < ').slice(0, 3).map((x) => x.split('@')[0]).join('<') || '?';
    zoneWho.told.push(`${Math.round(zoneWho.now() * 60)}:${kind}${kind === 'flank' ? `#${zoneWho.asker}` : ''}:${((b.min.x + b.max.x) / 2).toFixed(2)},${b.min.y.toFixed(2)},${((b.min.z + b.max.z) / 2).toFixed(2)}`);
    const q = zoneWho.hits.get(at);
    if (q) q.n++;
    else zoneWho.hits.set(at, { n: 1, first: Math.round(zoneWho.now() * 60), box: `x ${b.min.x.toFixed(2)}…${b.max.x.toFixed(2)} z ${b.min.z.toFixed(2)}…${b.max.z.toFixed(2)}` });
    return !!ENV.PC_HILLBLIND && at.includes(`@${ENV.PC_HILLBLIND}`);
  };
  const N = NinjaActor.prototype as B, spot = N.spotOnSurface;
  N.spotOnSurface = function (this: B, ctx: B, q: B) { zoneWho.asker = this.id; return spot.call(this, ctx, q); };
  P.zonesAt = function (this: B, b: Box3, k?: string, out?: B[]) { const hide = (k === undefined || k === 'deepWater') && note(this, b), got = zonesAt.call(this, b, k, out); if (hide) for (let j = got.length - 1; j >= 0; j--) if (HILL.includes(got[j].tag as string)) got.splice(j, 1); return got; };
  P.inZone = function (this: B, b: Box3, k: string, ...more: unknown[]) { const told = inZone.call(this, b, k, ...more); return k === 'deepWater' && told && note(this, b) ? zonesAt.call(this, b, k, []).some((z: B) => !HILL.includes(z.tag)) : told; };
}
/** PC_SPOTS=<from>-<to> (with PC_ZONEWHO=1): the places the enemies' code judges on those steps, with what it says, and, on every step, those
 *  behind the west wall (x < -57). It only listens. PC_SPOTS also prints each body and its squad's place for it on those steps. */
const SPOTS = ENV.PC_SPOTS?.split('-').map(Number);
if (SPOTS) {
  const p3 = (q: B) => (q ? `(${q.x.toFixed(3)}, ${q.y.toFixed(3)}, ${q.z.toFixed(3)})` : 'none');
  const tell = (what: string, q: B, says: string) => { const n = Math.round(zoneWho.now() * 60); if ((n >= SPOTS[0] && n <= SPOTS[1]) || q.x < -57) console.log(`PCS ${n} ${what} ${p3(q)} -> ${says}`); };
  const S = Squad.prototype as B, N = NinjaActor.prototype as B, stand = S.stand, spot = N.spotOnSurface;
  S.stand = function (this: B, phys: B, q: B) { const r = stand.call(this, phys, q); tell('squad.stand', { ...q, y: this.center.y }, r ? `ok, feet ${p3(r)}` : 'refused'); return r; };
  N.spotOnSurface = function (this: B, ctx: B, q: B) { const r = spot.call(this, ctx, q); tell(`${this.id} spotOnSurface`, q, r ? 'ok' : 'refused'); return r; };
}
/** PC_BEHIND=1: how many of the places the enemies' code accepts beside the player (a flank point, a squad's slot) have a solid between him and
 *  the place, 1 m above the floor all the way: a wall, but also a post or a trunk (the id names it). It only listens. */
const behind = { on: ENV.PC_BEHIND === '1', phys: null as B, him: null as B, now: () => 0, asked: { flank: 0, slot: 0 }, hits: [] as string[] };
if (behind.on) {
  const S = Squad.prototype as B, N = NinjaActor.prototype as B, valid = S.valid, spot = N.spotOnSurface;
  const look = (kind: 'flank' | 'slot', who: string, q: B, him: B = behind.him.pos) => {
    behind.asked[kind]++;
    const h = behind.phys.raycast({ x: him.x, y: him.y + 1, z: him.z }, { x: q.x, y: q.y + 1, z: q.z });
    if (h) behind.hits.push(`${kind} ${Math.round(behind.now() * 60)} ${who} (${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)}) he ${p1(behind.him.pos)} behind ${h.solid ? `solid ${h.solid.id} x ${h.solid.box.min.x.toFixed(1)}…${h.solid.box.max.x.toFixed(1)} z ${h.solid.box.min.z.toFixed(1)}…${h.solid.box.max.z.toFixed(1)}` : 'the ground'}`);
  };
  // (`valid`, not `stand`: the wall check of 48e70448 comes after `stand`; the line is asked from where the squad believes him to be)
  S.valid = function (this: B, phys: B, q: B, placed: B) { const r = valid.call(this, phys, q, placed); if (r && this.center) look('slot', 'squad', r, this.center); return r; };
  N.spotOnSurface = function (this: B, ctx: B, q: B) { const r = spot.call(this, ctx, q); if (r) look('flank', String(this.id), q); return r; };
}
/** PC_PAIR=1 (two variants, one after the other): the first fight's bodies, step by step, and the second is compared as it goes: who is the
 *  first to stand elsewhere, and where was each of the two going? */
const PAIR = new Map<string, string[][]>();
/** only these players fight behind the game's camera (GameEye, in `run`) */
const BEHIND_EYE = ['launch', 'warning', 'seen', 'standard', 'stretch', 'patient'].includes(ENV.PC_BOT ?? 'decent');
const ARCHER_PAUSE: readonly [number, number] = [ARCHER.cooldownMin, ARCHER.cooldownMax];
let built: Level | null = null;
/** a variant that builds the level itself another way: `stage` switched off in the row's PC_STAGES (its file hands over PALACE_STAGES), and on again */
const staged = new Map<string, Level>();
const copy = (stage?: string): Level => {
  built ??= buildJourney(1);
  if (!stage) return structuredClone(built);
  if (!staged.has(stage)) {
    const S = (globalThis as B).PC_STAGES as Record<string, boolean> | undefined, off = stage.split(',');
    for (const k of off) if (S?.[k] !== true) throw new Error(`PC_STAGES: no stage ${k} that is on`);
    for (const k of off) S![k] = false;
    try { staged.set(stage, buildJourney(1)); } finally { for (const k of off) S![k] = true; }
    const q = staged.get(stage)!, key = (k: { box: Box3; tag?: string }) => `${k.tag} ${JSON.stringify(k.box)}`;
    const missing = <T extends { id: number; box: Box3; tag?: string }>(was: T[], now: T[]) => { const a = new Set(now.map(key)); return was.filter((k) => !a.has(key(k))); };
    const show = (k: { id: number; box: Box3; tag?: string }) => `#${k.id} ${k.tag ?? ''} x ${k.box.min.x}…${k.box.max.x} y ${k.box.min.y}…${k.box.max.y} z ${k.box.min.z}…${k.box.max.z}`;
    const gone = missing(built.solids, q.solids), zones = missing(built.zones, q.zones);
    const T = built.terrain, ground = T.heights.length === q.terrain.heights.length ? [...T.heights.keys()].filter((i) => T.heights[i] !== q.terrain.heights[i]) : [];
    const rise = ground.map((i) => T.heights[i] - q.terrain.heights[i]), xs = ground.map((i) => T.originX + (i % T.cols) * T.cellSize), zs = ground.map((i) => T.originZ + Math.floor(i / T.cols) * T.cellSize), lo = (v: number[]) => v.reduce((x, y) => Math.min(x, y), Infinity), hi = (v: number[]) => v.reduce((x, y) => Math.max(x, y), -Infinity);
    if (ground.length) console.log(`PCX without ${stage}: ground differs at ${ground.length} points, x ${lo(xs)}…${hi(xs)} z ${lo(zs)}…${hi(zs)}, as built ${lo(rise).toFixed(2)} to ${hi(rise).toFixed(2)} m against without`);
    if (!ground.length && gone.length + zones.length < off.length) throw new Error(`stages ${stage} take out ${gone.length} solids and ${zones.length} zones`);
    console.log(`PCX without ${stage}: solids ${built.solids.length} -> ${q.solids.length}; gone: ${gone.slice(0, 80).map(show).join('; ') || 'none'}; zones ${built.zones.length} -> ${q.zones.length}; gone: ${zones.map(show).join('; ') || 'none'}; there instead: ${[...missing(q.solids, built.solids), ...missing(q.zones, built.zones)].slice(0, 80).map(show).join('; ') || 'nothing'}; terrain the same: ${built.terrain.heights.every((h, j) => h === q.terrain.heights[j])}`);
    const box = (b: Box3) => `x ${b.min.x}…${b.max.x} y ${b.min.y}…${b.max.y} z ${b.min.z}…${b.max.z}`, gates = (l: Level) => new Map((l.barredGates ?? []).map((g) => [g.id, { all: JSON.stringify(g), bar: g.bar.map(box).join(' + '), court: box(g.court) }]));
    const was = gates(built), then = gates(q), moved = [...was].filter(([id, g]) => then.get(id)?.all !== g.all);
    console.log(`PCX without ${stage}: gates ${was.size} -> ${then.size}; changed: ${moved.map(([id, g]) => `gate ${id} bar ${g.bar} court ${g.court} -> bar ${then.get(id)?.bar} court ${then.get(id)?.court}`).join('; ') || 'none'}; enemies the same: ${JSON.stringify(built.spawns.enemies) === JSON.stringify(q.spawns.enemies)}`);
  }
  return structuredClone(staged.get(stage)!);
};
const gone = (a: Actor) => a.hp() <= 0;
/** PC_INVIEW=0|1: the whites' arrivals in view, off or on, for every fight of the run (a head without the switch: an error) */
const ARRIVAL = (Appear as B).WHITE_ARRIVAL as { inView: boolean; marks: number; onScreen: number; fallbacks: number } | undefined;
if (ENV.PC_INVIEW !== undefined && !ARRIVAL) throw new Error('PC_INVIEW: this head has no WHITE_ARRIVAL');
/** the lift of the ground north of the valley's cliff over the heights typed here (0 on a head without it); read from the level as built: a copy has no record */
let UP = 0;
const DEADA = new Set(['dead', 'assassinated', 'finished']);
const p1 = (p: { x: number; y: number; z: number }) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

function senseOf(sim: Sim, player: Actor, foes: Actor[], events: BenchEvent[]): BotSense {
  const p = player as B;
  return {
    t: sim.time, me: p.view(), hp: p.hud().hp, ammo: p.hud().shuriken, abilities: p.hud().abilities ?? [], prompt: p.hud().prompt,
    enemies: foes.filter((e) => e.alive()).map((e) => (e as B).view()).filter((v: B) => !DEADA.has(v.anim)),
    projectiles: (sim.projectiles as B[]).map((q) => q.view()).filter((v: B) => v.owner !== p.faction && !v.stuck),
    events,
    dist: (v) => Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z),
    chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1.0, z: v.pos.z }),
    aim: (target, down = [], pressed = [], released = []) => {
      const from = chestOf(player);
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

/** what a red shows while it strikes or throws (its warning is its `telegraph`) */
const IDLE_NOT = new Set(['windup', 'attack', 'throw', 'throwWindup', 'slash']);

interface Out {
  seed: number;
  end: 'cleared' | 'died' | 'stuck' | 'timeout';
  /** hearts of damage taken (all of it: he may regain some between fights), and hearts left */
  lost: number;
  left: number;
  /** s from the first enemy alert to the end */
  secs: number;
  killer: string;
  /** damage by source */
  by: Record<string, number>;
  /** s: the first alert, the last of the first squad dead, the whites' rise, the end; −1 never */
  alertAt: number; firstDown: number; roseAt: number; endAt: number;
  rises: number;
  lostBeforeRise: number;
  /** hearts a finisher or an assassination gave back; arrows an archer over the court drew, and landed */
  healed: number;
  draws: number;
  /** her draws whose warning ran at the same time as one of the court's */
  overlaps: number;
  /** PC_STAND: how often he took a stand */
  stands: number;
  arrows: number;
  /** arrows that hit him while he stood at each halt */
  haltHits: number[];
  /** walkOn: hearts lost before the gate opened and after; the enemies of other squads awake as it opened, and later */
  lostAtGate: number;
  awakeAtGate: number[];
  wokeAfter: number[];
  gateAt: number;
  /** s: the last court enemy dead (−1 never) */
  clearAt: number;
  warnings: string[];
  assassinated: number;
  /** enemies of other squads that woke */
  others: number[];
  /** … and that attacked him (a telegraph) */
  joined: number[];
  /** the most enemies awake within 15 m of him at once, archers over the court aside */
  atOnce: number;
  /** the most of its reds on him at once (`ON_HIM`), and the s it was three or more */
  onHim: number;
  /** THE RESERVE (`EnemySpawn.reserve`): each red that stopped waiting — why, s after the alarm, and who; how many waited at first */
  joins: { why: string; t: number; id: number }[];
  waited: number;
  /** s from the start of the fight to the first warning and the first hit on him */
  firstTell: number;
  firstHit: number;
  /** he was alive and everyone still alive had let him go, after the alarm: where, when, and whether outside the court's box */
  letGo: { t: number; at: string; out: boolean }[];
  threeOnHim: number;
  kills: number;
  /** court enemies that died of anything but his blow */
  notByHim: number[];
  /** the shared fighter: what he did about each strike that hit him */
  why: string[];
  rolls: string;
  /** attacks this court's own heavies started */
  heavyStarts: number;
  /** times he had to climb back out of a drop */
  climbs: number;
  /** places where a blow sent him down more than 1.2 m within 1.5 s */
  knocked: string[];
  /** s from the moment its heavy was awake to his death (−1: he lived) */
  heavyLife: number;
  /** s after his court's first squad was dead that a heavy with a group of his own came (negative: before, and how near he stood) */
  heavyCame: number | null;
  heavyNear: number;
  heavyWhy: string;
  /** steps its heavy stood on the flight beside the hall's south-west post (x −35.3 … −32, z 833 … 836.5) or above y 68.3, and his highest feet */
  heavyOnSteps: number;
  heavyTop: number;
  /** s his heavy was up and alive while the player stood more than 13.9 m from the heavy's post, the blows he landed on him from there, and
   *  the farthest the heavy went from it (m) */
  farS: number;
  farHits: number;
  heavyFar: number;
  /** a guard out of its `guardBox`: who, and the most (m) */
  outOfBox: Record<string, number>;
  /** steps a living guard was checked, and of them outside its box at all */
  boxSteps: number;
  /** the longest a white was withdrawn at a stretch (s), by who */
  away: Record<string, number>;
  offSteps: number;
  deathAt: string;
  /** portal strikes he never answered, and those of them that hit him */
  unanswered: number;
  unansweredHit: number;
/** his blows by class: opened against him, hit, rolled at, landed inside the roll's protection, hit though he rolled */
  guard: Record<'white' | 'red', { n: number; hit: number; rolled: number; inside: number; rolledHit: number; short: number }>;
  portals: number;
  where: string;
  alive: string;
  /** `goesUp` (the variant's): how archer 3014 died and when (sim s, −1 never), his jumps on the way, who was awake as she died, who noticed
   *  him before that and where he was, the hearts lost until her death (all of them, if she lived), when the first red woke (−1 never), and
   *  where he got stuck on the way up ('' if he did not) */
  goesUp: boolean;
  upKill: 'silent' | 'other' | 'none';
  upAt: number;
  upJumps: number;
  upAwake: string[];
  upNoticed: string;
  upLost: number;
  redAt: number;
  climbStuck: string;
}
/** (left out of the END line of a trace without `goesUp`, which stays as it was) */
const UP_FIELDS = new Set(['goesUp', 'upKill', 'upAt', 'upJumps', 'upAwake', 'upNoticed', 'upLost', 'redAt', 'climbStuck']);

// (PC_GAVE=1, the boss coder's count: a court's white that turns unaware while the player lives and stands inside its court; counted before
// the call, which lets its group go)
const gaveUp: { t: number; id: number; group: number; from: string }[] = [];
if (ENV.PC_GAVE === '1') {
  const X = PhantomActor.prototype as B, give = X.becomeUnaware;
  if (typeof give !== 'function') throw new Error('PC_GAVE: no becomeUnaware to count');
  X.becomeUnaware = function (this: B, ctx: B) {
    const box = this.ambush?.leash, p = ctx.player;
    if (box && p?.alive() && this.squad?.ambushAt != null && p.pos.x >= box.min.x && p.pos.x <= box.max.x && p.pos.z >= box.min.z && p.pos.z <= box.max.z) gaveUp.push({ t: ctx.time, id: this.id, group: this.groupId, from: this.awareness() });
    return give.call(this, ctx);
  };
}
const ON_HIM = new Set(['chase', 'melee', 'throw']), THROWING = new Set(['windup', 'attack', 'throw', 'throwWindup']);
function run(court0: CourtDef, seed: number, hp: number, v: Variant, trace: boolean): Out {
  gaveUp.length = 0;
  // (PC_FIX=1, in a test copy with the enemies coder's `stairFixCounter.py`: the steps on which his stair-walking fix acted)
  (globalThis as B).STAIRFIX = undefined;
  const L = copy(v.stage);
  UP = ((PhantomKit as B).upOf as ((l: Level) => number) | undefined)?.(built!) ?? 0;
  if (ENV.PC_INVIEW !== undefined) Object.assign(ARRIVAL!, { inView: ENV.PC_INVIEW === '1', marks: 0, onScreen: 0, fallbacks: 0 });
  // (the squads behind him stay in the level's list, as in a run played through: the archers' no-draw zones are read from it)
  v.level?.(L);
  for (const [k, b] of (v.boxes ?? []).entries()) L.solids.push({ id: 990_000 + k, box: structuredClone(b), material: 'stone', tag: 'walk-deck' });
  if (v.spawns) L.spawns.enemies = v.spawns(L.spawns.enemies);
  if (v.spawns) { const ph = new PhysicsWorld(L); for (const e of L.spawns.enemies) if (e.groupId >= 500 && e.groupId <= 520) e.pos.y = Math.max(...[[0, 0], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]].map(([dx, dz]) => ph.groundHeight(e.pos.x + dx, e.pos.z + dz, e.pos.y + 0.6).y)); }
  const c = resolved(court0, L.spawns.enemies);
  const spawns = L.spawns.enemies.filter((e) => e.groupId >= 500 && e.groupId <= 540 && !c.behind.includes(e.groupId));
  const [sx, sz] = court0.way[0];
  L.spawns.player = { x: sx, y: new PhysicsWorld(L).groundHeight(sx, sz, c.floorNear + UP + 1).y, z: sz };
  L.spawns.playerYaw = Math.atan2(c.way[1][0] - sx, c.way[1][1] - sz);
  for (const e of spawns) if (MOVED.has(e.id)) {
    const ph = new PhysicsWorld(L), p = e.pos, r = e.class === 'heavy' ? 0.5 : 0.35;
    if (Math.abs(p.y - ph.groundHeight(p.x, p.z, p.y + 0.6).y) > 0.1 || !ph.isFree({ min: { x: p.x - r, y: p.y + 0.1, z: p.z - r }, max: { x: p.x + r, y: p.y + 1.9, z: p.z + r } })) throw new Error(`${e.id} moved onto no open floor: ${p1(p)}`);
  }
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  const warnings: string[] = [];
  const opened = (L.barredGates ?? []).filter((g) => g.groups.every((q) => c.behind.includes(q))).map((g) => g.id);
  const gates = new BarredGates(sim, { opened, warn: (m) => warnings.push(m) });
  components.spawnSome(sim, L, spawns);
  for (const [id, q] of Object.entries(v.standsAt ?? {})) {
    const a = sim.actors.find((k) => k.id === Number(id)) as B;
    if (!a) throw new Error(`no ${id} to stand there`);
    Object.assign(a.pos, { x: q.x, y: q.y, z: q.z });
    a.yaw = q.yaw;
    if ('wantYaw' in a) a.wantYaw = q.yaw;
  }
  gates.restore();
  const court = [...c.first, ...c.second];
  const warm = (sim.actors as Body[]).filter((a) => a.groupId !== undefined && !!c.warm?.includes(a.groupId));
  const grp = (sim.actors as Body[]).filter((a) => a.groupId !== undefined && court.includes(a.groupId));
  const reds = grp.filter((a) => c.first.includes(a.groupId!));
  const over = (sim.actors as Body[]).filter((a) => a.groupId !== undefined && c.over.includes(a.groupId));
  const rest = (sim.actors as Body[]).filter((a) => a.groupId !== undefined && !court.includes(a.groupId) && !c.warm?.includes(a.groupId) && !c.over.includes(a.groupId));
  for (const a of reds as B[]) {
    if (spawns.find((e) => e.id === a.id)?.class !== 'heavy') continue;
    if (v.heavyHp) {
      const was = a.hp();
      a.health.max = a.health.hp = Math.round(was * v.heavyHp);
      if (a.hp() !== Math.round(was * v.heavyHp)) throw new Error(`the heavy's health did not take: ${a.hp()}`);
      if (trace && seed === 1) console.log(`PCT 0 the heavy ${a.id} has ${a.hp()} health, not ${was}`);
    }
    if (v.heavyPause) a.variance = { ...a.variance, cooldown: a.variance.cooldown * v.heavyPause };
  }
  let risen = false;
  if (v.archers)
    for (const a of over as B[]) {
      const z = a.zonesOf(sim.context(emptyInput(), FIXED_DT)) as { ambush: { x: number; z: number }[] };
      const leashed = L.spawns.enemies.filter((e) => e.ambush?.leash).map((e) => e.ambush!.at);
      z.ambush = z.ambush.filter((q) => !leashed.some((w) => Math.hypot(w.x - q.x, w.z - q.z) < 0.01));
      const zone = a.inNoDrawZone.bind(a);
      if (v.archers === 'quietAfterRise') a.inNoDrawZone = (ctx: unknown, feet: Vec3) => risen || zone(ctx, feet);
    }
  [(ARCHER as B).cooldownMin, (ARCHER as B).cooldownMax] = v.archerPause ?? ARCHER_PAUSE;
  if (v.archerQuietAt) for (const a of over as B[]) {
    const zone = a.inNoDrawZone.bind(a);
    a.inNoDrawZone = (ctx: unknown, f: Vec3) => f.x > 20 || (f.x >= -29 && f.x <= -23.5 && f.z >= 853.5 && f.z <= 858.5) || zone(ctx, f);
  }
  if (v.archerTurns) {
    const lands = new Map<number, number>(), drawing = () => (over as B[]).some((a) => !gone(a) && (a.shot === 'draw' || a.shot === 'release'));
    const striking = () => (grp as B[]).some((a) => !gone(a) && (a.action === 'windup' || a.action === 'throwWindup' || (lands.get(a.id) ?? -1) > sim.time));
    let held = 0;
    const hold = (a: B, f: string, when: () => boolean) => {
      if (typeof a[f] !== 'function') throw new Error(`archerTurns: ${a.id} has no ${f}`);
      const own = a[f].bind(a);
      a[f] = (...q: unknown[]) => (when() ? (held++, false) : own(...q));
    };
    for (const a of over as B[]) hold(a, 'tryDraw', striking);
    for (const a of grp as B[])
      if (typeof a.commitStrike === 'function') {
        hold(a, 'startGapOk', drawing);
        const commit = a.commitStrike.bind(a);
        a.commitStrike = (at: number) => { lands.set(a.id, at); commit(at); };
      } else { hold(a, 'startWindup', drawing); hold(a, 'startThrow', drawing); }
  }
  if (v.riseLate) {
    let freeAt = -1;
    for (const a of grp.filter((q) => c.second.includes(q.groupId!)) as B[]) {
      const lives = a.prerequisiteLives.bind(a);
      a.prerequisiteLives = (ctx: { time: number }) => {
        if (lives(ctx)) { freeAt = -1; return true; }
        if (freeAt < 0) freeAt = ctx.time;
        return ctx.time - freeAt < v.riseLate! - 1e-9;
      };
    }
  }
  const name = new Map<number, string>();
  for (const e of spawns) name.set(e.id, `${e.id} ${e.class === 'blade' ? 'red' : e.class === 'phantom' ? 'white' : e.class}`);
  const awake = (a: Actor) => !gone(a) && a.awareness() !== 'unaware';

  // the last camera: idle steps keep it
  let camYaw = L.spawns.playerYaw;
  const idle = (): InputState => {
    const i = emptyInput(), p = player.pos;
    i.cameraYaw = camYaw;
    i.cameraPos = { x: p.x - 3 * Math.sin(camYaw), y: p.y + 2.2, z: p.z - 3 * Math.cos(camYaw) };
    i.aimDir = { x: Math.sin(camYaw), y: 0, z: Math.cos(camYaw) };
    return i;
  };
  const model = NOTICES[ENV.PC_BOT ?? 'decent'];
  const notice = model ? model() : null;
  if (model === undefined) throw new Error(`no such player: PC_BOT=${ENV.PC_BOT}`);
  const waits = !!v.patient || ENV.PC_BOT === 'patient';
  const standard = ENV.PC_BOT === 'standard', stretch = ENV.PC_BOT === 'stretch';
  if (stretch && !['decent', 'ordinary'].includes(ENV.PC_WHO ?? '')) throw new Error(`PC_BOT=stretch needs PC_WHO=decent | ordinary, not ${ENV.PC_WHO}`);
  const eye = notice || standard || stretch || ENV.PC_BOT === 'patient' ? new GameEye(sim.physics, player, L.spawns.playerYaw) : null;
  // (PC_DIGEST=1: one hash a step of the player, the court's enemies and everything in the air, for a comparison step for step)
  const digest: string[] = [];
  const pairKey = `${court0.name}|${hp}|${seed}`, first = PAIR.get(pairKey), mine: string[][] = [];
  let parted = false;
  if (ENV.PC_PAIR === '1' && !first) PAIR.set(pairKey, mine);
  const note = () => {
    let k = 2166136261;
    const eat = (q: string) => { for (let j = 0; j < q.length; j++) k = Math.imul(k ^ q.charCodeAt(j), 16777619); };
    for (const a of [player as Body, ...grp]) eat(`${a.id}:${a.pos.x.toFixed(6)},${a.pos.y.toFixed(6)},${a.pos.z.toFixed(6)},${a.hp()},${a.awareness?.() ?? ''};`);
    for (const q of sim.projectiles as B[]) { const w = q.view(); eat(`p${w.pos.x.toFixed(5)},${w.pos.y.toFixed(5)},${w.pos.z.toFixed(5)};`); }
    digest.push((k >>> 0).toString(36));
    if (ENV.PC_PAIR === '1' && !parted) {
      const now = ([player, ...grp] as B[]).map((a) => `${a.id} ${a === player ? 'he' : name.get(a.id)} at (${a.pos.x.toFixed(6)}, ${a.pos.y.toFixed(6)}, ${a.pos.z.toFixed(6)}) hp ${a.hp()}${a.lastGoal ? ` going to (${a.lastGoal.x.toFixed(2)}, ${a.lastGoal.y.toFixed(2)}, ${a.lastGoal.z.toFixed(2)})` : ''}`);
      const was = first?.[digest.length - 1];
      if (!first) mine.push(now);
      else if (was) {
        const bare = (q: string) => q.split(' going to')[0], who = now.findIndex((q, j) => bare(q) !== bare(was[j] ?? ''));
        if (who >= 0) { parted = true; console.log(`PCW ${court0.name} | ${hp} | ${seed} | parts at step ${digest.length - 1} | first: ${was[who]} | second: ${now[who]}`); }
      }
    }
  };
  const blind = blindCount(sim, player);
  // (PC_GUARD=1, the Lead's question about #543: his swings, whom each went at, whom it would have gone at by the old cone alone, whether the
  //  heavy's guard turned it, the recoil after it, and what hit him within a second of one. It only listens; `AUTO` comes from the row's file)
  const AUTO = (globalThis as B).PC_AUTO_SWITCH as { on: boolean } | undefined;
  const guard = ENV.PC_GUARD === '1' ? { swings: [] as { at: number | null; old: number | null; turned: boolean }[], recoils: [] as number[], hits: 0, hearts: 0, old: null as number | null, act: null as B } : null;
  const blade = (player as B).combat as B, heavyIds = new Set((sim.actors as B[]).filter((a) => L.spawns.enemies.find((e) => e.id === a.id)?.class === 'heavy').map((a) => a.id as number));
  if (guard) {
    if (!AUTO || typeof blade?.autoPick !== 'function' || typeof blade.softPick !== 'function') throw new Error('PC_GUARD: this head has no auto target');
    const pick = blade.autoPick;
    blade.autoPick = function (this: B, ctx: B, self: B, blow: B) {
      const was = AUTO.on;
      AUTO.on = false;
      guard.old = this.softPick(ctx, self, this.wantDir(ctx), blow)?.id ?? null;
      AUTO.on = was;
      return pick.call(this, ctx, self, blow);
    };
    sim.events.onAny((type, e: B) => {
      const last = guard.swings[guard.swings.length - 1];
      if (type === 'deflect' && e.guard === true && e.attackerId === player.id && heavyIds.has(e.targetId) && last) last.turned = true;
      if (type === 'hit' && e.targetId === player.id && e.damage > 0 && guard.recoils.some((t) => sim.time > t && sim.time - t <= 1)) { guard.hits++; guard.hearts += e.damage; }
    });
  }
  const watchBlade = () => {
    const a = blade.action;
    if (a === guard!.act) return;
    guard!.act = a;
    if (a?.kind === 'swipe') guard!.swings.push({ at: blade.comboTarget?.id ?? null, old: guard!.old, turned: false });
    if (a?.kind === 'recoil') guard!.recoils.push(sim.time);
  };
  if (behind.on) { behind.phys = sim.physics; behind.him = player; behind.now = () => sim.time; behind.asked = { flank: 0, slot: 0 }; behind.hits.length = 0; }
  if (zoneWho.on) { zoneWho.now = () => sim.time; zoneWho.him = () => p1(player.pos); zoneWho.dropped.length = 0; zoneWho.told.length = 0; zoneWho.hits.clear(); zoneWho.nearest.clear(); }
  const hills = zoneWho.on ? L.zones.filter((z) => HILL.includes(z.tag ?? '')).map((z) => z.box) : [];
  const nearHill = () => { for (const a of [player as Body, ...grp]) if (a.hp() > 0) { const b = a.bounds(); for (const h of hills) { const d = Math.hypot(Math.max(h.min.x - b.max.x, 0, b.min.x - h.max.x), Math.max(h.min.y - b.max.y, 0, b.min.y - h.max.y), Math.max(h.min.z - b.max.z, 0, b.min.z - h.max.z)), k = a === player ? 'the player' : `${a.id}`; zoneWho.nearest.set(k, Math.min(zoneWho.nearest.get(k) ?? Infinity, d)); if (d < 0.98 && trace) console.log(`PCN ${court0.name} | seed ${seed} | step ${Math.round(sim.time * 60)} | ${k} at (${a.pos.x.toFixed(3)}, ${a.pos.y.toFixed(3)}, ${a.pos.z.toFixed(3)}), body x ${b.min.x.toFixed(3)}…${b.max.x.toFixed(3)} y ${b.min.y.toFixed(2)}…${b.max.y.toFixed(2)} z ${b.min.z.toFixed(3)}…${b.max.z.toFixed(3)}, ${d.toFixed(3)} m from the zone, ${(a as B).view().anim}, speed ${(a as B).vel ? `(${(a as B).vel.x.toFixed(2)}, ${(a as B).vel.z.toFixed(2)})` : '-'}, middle in a solid ${!sim.physics.isFree({ min: { x: a.pos.x - 0.05, y: a.pos.y + 0.7, z: a.pos.z - 0.05 }, max: { x: a.pos.x + 0.05, y: a.pos.y + 0.8, z: a.pos.z + 0.05 } })}`); } } };
  const step = (i: InputState | null) => { sim.step(eye ? eye.see(i) : (i ?? idle()), FIXED_DT); if (hills.length) nearHill(); gates.step(); blind?.step(); if (ENV.PC_DIGEST) note(); if (SPOTS) spots(); if (guard) watchBlade(); };
  const spots = () => {
    const n = digest.length - 1;
    if (n < SPOTS![0] || n > SPOTS![1]) return;
    for (const a of [player as Body, ...grp] as B[]) if (a.hp() > 0) { const q = a.squad?.slots?.get(a.id); console.log(`PCS after ${n} ${a.id} at ${a.pos.x.toFixed(6)}, ${a.pos.y.toFixed(6)}, ${a.pos.z.toFixed(6)}${q ? ` place ${q.x.toFixed(6)}, ${q.y.toFixed(6)}, ${q.z.toFixed(6)}` : ''}`); }
  };
  for (let k = 0; k < 10; k++) step(null);
  const h = player.health as { hp: number; max: number };
  h.max = hp;
  h.hp = hp;
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => log.push({ type: type as never, p: p as Record<string, unknown>, time: sim.time }));

  const reactFrames = Math.floor(new Rng(seed * 7919 + 17).next() * 4);
  const second = eye && ENV.PC_GO === 'waiting' ? fighterBot({ eye, seed, physics: sim.physics, view: viewOf(grp), notice: () => null }) : null;
  const shared = eye && stretch ? stretchHim(ENV.PC_WHO as WhoV2, { eye, seed, physics: sim.physics, view: viewOf([...warm, ...grp, ...over, ...rest]) }) : eye && standard ? standardPlayer(STANDARD, { eye, seed, physics: sim.physics, view: viewOf([...warm, ...grp, ...over, ...rest]), heavies: new Set(spawns.filter((e) => e.class === 'heavy').map((e) => e.id)) }) : eye && notice ? fighterBot({ eye, seed, physics: sim.physics, view: viewOf([...warm, ...grp, ...over, ...rest]), notice, ...(ENV.PC_BOT === 'blow' ? { windupWithin: (q: { id: number }) => (/ heavy$/.test(name.get(q.id) ?? '') ? 7.5 : 3.2) } : {}) }) : null;
  const heavyRolls: HeavyRoll[] = [];
  const bot = waits ? patientBot(new Set(spawns.filter((e) => e.class === 'heavy').map((e) => e.id)), seed, heavyRolls) : decentBot(hintFor())(new Rng(seed));
  const queued: (InputState | null)[] = [];
  const o: Out = { seed, guard: { white: { n: 0, hit: 0, rolled: 0, inside: 0, rolledHit: 0, short: 0 }, red: { n: 0, hit: 0, rolled: 0, inside: 0, rolledHit: 0, short: 0 } }, end: 'timeout', lost: 0, left: hp, secs: 0, killer: '-', by: {}, alertAt: -1, firstDown: -1, roseAt: -1, endAt: -1, rises: 0, onHim: 0, joins: [], waited: 0, firstTell: -1, firstHit: -1, letGo: [], threeOnHim: 0, lostBeforeRise: 0, healed: 0, draws: 0, overlaps: 0, stands: 0, arrows: 0, haltHits: (c.halts ?? []).map(() => 0), lostAtGate: 0, awakeAtGate: [], wokeAfter: [], gateAt: -1, clearAt: -1, warnings, assassinated: 0, others: [], joined: [], atOnce: 0, kills: 0, notByHim: [], why: [], rolls: '', heavyStarts: 0, climbs: 0, knocked: [], heavyLife: -1, heavyCame: null, heavyNear: -1, heavyWhy: '', heavyOnSteps: 0, heavyTop: -Infinity, farS: 0, farHits: 0, heavyFar: 0, outOfBox: {}, boxSteps: 0, away: {}, offSteps: 0, deathAt: '', unanswered: 0, unansweredHit: 0, portals: 0, where: '', alive: '', goesUp: !!v.goesUp, upKill: 'none', upAt: -1, upJumps: 0, upAwake: [], upNoticed: '', upLost: 0, redAt: -1, climbStuck: '' };
  let seen = 0, wp = 1, lastBlow = 'the level', quietAt = sim.time, quietPos: Vec3 = { ...player.pos }, clearAt = -1;
  let onT = -1;
  let halt = 0, haltT = -1;
  const sawAt = new Map<number, number>();
  let warming = warm.length > 0;
  /** per enemy: the times it was seen striking */
  const struck = new Map<number, number[]>();
  const myHeavy = grp.find((a) => spawns.find((e) => e.id === a.id)?.class === 'heavy');
  const awayT = new Map<number, number>();
  let resSince = -1, resHeld = new Set<number>(), resJoined = false, wasFree = false;
  const startT = sim.time;
  let heavyUp = -1;
  /** his health at the start, and as he comes */
  let heavyWas: [number, number] = [0, 0], redDown = -1, heavyDown = -1;
  const post0: Vec3 = myHeavy ? { ...myHeavy.pos } : { x: 0, y: 0, z: 0 }, boxed = spawns.filter((e) => e.guardBox && court.includes(e.groupId));
  let climb = -1, climbT = 0;
  // (PCI: a red with ground of its own, alert, he in its clear line, and it begins no attack: the longest such time in a row. PCS: the hearts
  //  lost while the heavy's reds live and after them, by whom; who struck the last blow, from where, and what he had at his back)
  interface Idle { s: number; from: number; best: number; at: string }
  const idles = new Map<number, Idle>(boxed.filter((e) => e.class !== 'heavy').map((e) => [e.id, { s: 0, from: -1, best: 0, at: '-' }]));
  const split: { red: Record<string, number>; heavy: Record<string, number> } = { red: {}, heavy: {} };
  let blowFrom: Vec3 | null = null;
  const watchIdle = (): void => {
    for (const e of boxed) {
      const k = idles.get(e.id), a = grp.find((q) => q.id === e.id) as B | undefined;
      if (!k || !a) continue;
      const w = a.view?.(), him = player.pos;
      const on = !gone(a as never) && a.awareness() === 'alert' && player.alive() && !w?.telegraph && !IDLE_NOT.has(w?.anim)
        && sim.physics.lineOfSight({ x: a.pos.x, y: a.pos.y + 1.4, z: a.pos.z }, { x: him.x, y: him.y + 1, z: him.z });
      if (!on) { k.s = 0; continue; }
      if (k.s === 0) k.from = sim.time;
      k.s += FIXED_DT;
      if (k.s <= k.best) continue;
      const b = e.guardBox!, out = Math.hypot(Math.max(b.min.x - him.x, 0, him.x - b.max.x), Math.max(b.min.z - him.z, 0, him.z - b.max.z));
      k.best = k.s;
      k.at = `from ${k.from.toFixed(1)}, ${a.debug?.().role} at ${p1(a.pos)}, he at ${p1(him)}, ${Math.hypot(a.pos.x - him.x, a.pos.z - him.z).toFixed(2)} m off, ${out.toFixed(2)} m outside its ground`;
    }
  };
  // (the way up, until it ends: the point he makes for, his steps toward it, or since the last one, how long he has stood still, the steps
  //  he still holds the jump, for how many steps the prompt has shown, whether he has struck, where he was on the step before)
  let up = v.goesUp ? { at: 0, steps: 0, still: 0, hold: 0, prompt: 0, struck: false, was: { ...player.pos } as Vec3 } : null;
  const her = v.goesUp ? over.find((a) => a.id === UP_HER) : undefined;
  if (v.goesUp && !her) throw new Error(`goesUp: no archer ${UP_HER} over this court`);
  let rejoined = false;
  let hitT = -9, hitY = 0;
  const say = (m: string) => { if (trace) console.log(`PCT ${sim.time.toFixed(2)} ${m}`); };
  const killedByHim = new Set<number>();
  /** where he stood at the start of each of her draws, and at each arrow that hit him */
  const herDraws: string[] = [], herHits: string[] = [];
  // (each of her draws as he has it before him, step by step: her body in his picture with nothing solid before it; in the picture but hidden;
  //  or outside it, where the arrow at the screen's edge stands for her)
  interface Drawn { t: number; seen: number; hidden: number; outside: number; off: number; poses: string[]; blow: number; killed: boolean; roll?: string }
  // (his own last blow that landed, and whether it killed: for what he was doing as a draw began)
  let ownBlow = -Infinity, ownKill = false;
  // (his roll against a draw: its angle to the way he was moving on the step before, and to the line from him to her)
  let stepWas: Vec3 = { ...player.pos }, pace = { x: 0, z: 0 };
  sim.events.onAny((type, q) => {
    const e = q as B;
    if (type !== 'dodge' || e.id !== player.id) return;
    const deg = (x: number, z: number) => { const l = Math.hypot(x, z); return l < 1e-6 ? NaN : Math.round((Math.acos(Math.max(-1, Math.min(1, (x * e.dir.x + z * e.dir.z) / l))) * 180) / Math.PI); };
    for (const a of over) { const k = drawn.get(a.id)?.at(-1); if (k && !k.roll && sim.time - k.t > 0.3 && sim.time - k.t < 1.6) k.roll = `at ${(sim.time - k.t).toFixed(2)}, ${deg(pace.x, pace.z)}° to his way at ${(Math.hypot(pace.x, pace.z) / FIXED_DT).toFixed(1)} m/s, ${deg(a.pos.x - player.pos.x, a.pos.z - player.pos.z)}° to her, she ${Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z).toFixed(1)} m off`; }
  });
  sim.events.onAny((type, q) => { const e = q as B; if (type === 'hit' && e.attackerId === player.id && e.damage > 0) { ownBlow = sim.time; ownKill = [...grp].some((a) => a.id === e.targetId && gone(a)); } });
  const drawn = new Map<number, Drawn[]>(), wasDrawing = new Map<number, boolean>(), eyeOf = eye;
  // (when each archer over the court first turned suspicious, and first alert; where he stood then, how far off)
  const noted = new Map<string, string>();
  const watchDraws = () => {
    for (const a of over) for (const how of ['suspicious', 'alert'] as const) if (!gone(a) && a.awareness() === how && !noted.has(`${a.id} ${how}`)) noted.set(`${a.id} ${how}`, `${sim.time.toFixed(1)}@${player.pos.x.toFixed(1)},${player.pos.y.toFixed(1)},${player.pos.z.toFixed(1)}:${Math.hypot(a.pos.x - player.pos.x, a.pos.y - player.pos.y, a.pos.z - player.pos.z).toFixed(1)}`);
    pace = { x: player.pos.x - stepWas.x, z: player.pos.z - stepWas.z };
    stepWas = { ...player.pos };
    if (!eyeOf) return;
    const v = eyeOf.view(), look = Math.atan2(v.forward.x, v.forward.z);
    for (const a of over as B[]) {
      const on = !gone(a) && a.shot === 'draw', list = drawn.get(a.id) ?? drawn.set(a.id, []).get(a.id)!;
      if (on && !wasDrawing.get(a.id)) list.push({ t: sim.time, seen: 0, hidden: 0, outside: 0, off: 0, poses: [], blow: sim.time - ownBlow, killed: ownKill });
      const last = list[list.length - 1], pose = `${player.motor?.mode}/${player.view().anim}`;
      if (last && sim.time - last.t < 1.6 && last.poses[last.poses.length - 1]?.split(' ')[1] !== pose) last.poses.push(`${(sim.time - last.t).toFixed(2)} ${pose}`);
      wasDrawing.set(a.id, on);
      if (!on) continue;
      const k = list[list.length - 1], pts = BODY_POINTS.map((up) => ({ x: a.pos.x, y: a.pos.y + up, z: a.pos.z })).filter((q) => inFrame(v as never, q));
      if (!pts.length) k.outside++;
      else if (pts.some((q) => sim.physics.lineOfSight(v.pos, q))) k.seen++;
      else k.hidden++;
      const d = Math.atan2(a.pos.x - player.pos.x, a.pos.z - player.pos.z) - look;
      k.off = Math.round((Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180) / Math.PI);
    }
  };
  /** the draw this arrow came from: her last one that had run its 0.9 s */
  const readOf = (id: number, t: number) => { const k = (drawn.get(id) ?? []).filter((q) => q.t + 0.85 <= t).pop(); return k ? `${k.seen}/${k.hidden}/${k.outside}/${k.off}` : '?'; };
  // (PC_GROUND=x0,x1,z0,z1: on every step, how deep in water each of them stands, and whether the player, walking on that ground, is held or shakes)
  const GROUND = ENV.PC_GROUND?.split(',').map(Number), wet = new Map<string, { d: number; at: string }>(), near = new Map<string, { d: number; at: string }>(), under = { held: 0, longest: 0, at: '', flips: 0, steps: 0, dy: 0, was: { ...player.pos } as Vec3 };
  const onGround = (sent: InputState | null) => {
    for (const a of [player as Body, ...grp]) if (a.hp() > 0) {
      const w = sim.physics.waterAt(a.pos.x, a.pos.z), d = w ? w.surfaceY - a.pos.y : 0, who = a === player ? 'he' : name.get(a.id)!;
      if (d > (wet.get(who)?.d ?? 0)) wet.set(who, { d, at: p1(a.pos) });
      const [gx0, gx1, gz0, gz1] = GROUND!, off = Math.hypot(Math.max(gx0 - a.pos.x, 0, a.pos.x - gx1), Math.max(gz0 - a.pos.z, 0, a.pos.z - gz1));
      if (off < (near.get(who)?.d ?? Infinity)) near.set(who, { d: off, at: p1(a.pos) });
    }
    const p = player.pos, u = under, [x0, x1, z0, z1] = GROUND!, on = p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1 && player.motor?.mode === 'ground';
    if (on) {
      const dy = p.y - u.was.y, walks = !!sent && (sent.move.x !== 0 || sent.move.y !== 0);
      u.steps++;
      if (Math.abs(dy) > 0.01) { if (dy * u.dy < 0) u.flips++; u.dy = dy; }
      u.held = walks && Math.hypot(p.x - u.was.x, p.z - u.was.z) < 0.01 ? u.held + FIXED_DT : 0;
      if (u.held > u.longest) { u.longest = u.held; u.at = p1(p); }
    } else u.held = u.dy = 0;
    u.was = { ...p };
  };
  const STAND = Number(ENV.PC_STAND ?? 0);
  let standTo = -9;
  const warned: { t: number; to: number; hers: boolean; hit: boolean }[] = [];
  for (let n = 0; n < Math.round((v.goesUp ? 360 : 240) / FIXED_DT); n++) {
    const events = log.slice(seen);
    seen = log.length;
    for (const a of grp) if (!gone(a) && ['attack', 'leapStrike'].includes((a as B).view().anim)) struck.set(a.id, [...(struck.get(a.id) ?? []), sim.time]);
    if (warming) {
      h.hp = h.max;
      if (warm.every(gone) && gates.isOpen(c.gate)) {
        warming = false;
        o.lost = o.lostBeforeRise = 0;
        o.by = {};
        o.others = [];
        o.joined = [];
        o.atOnce = 0;
        o.alertAt = sim.time;
        say(`THE MEASURE STARTS at ${p1(player.pos)}; awake behind him: ${rest.filter(awake).map((a) => `${name.get(a.id)} ${a.awareness()} ${p1(a.pos)}`).join(', ') || 'nobody'}`);
        continue;
      }
    }
    for (const e of events) {
      const q = e.p as B;
      if (e.type === 'playerDamaged') {
        // (the damage is reported just before its hit, on the same step)
        const b = events.find((x) => x.type === 'hit' && x.p.targetId === player.id && (x.p.damage as number) > 0 && Math.abs(x.time - e.time) < 1e-9)?.p as B;
        lastBlow = b ? `${name.get(b.attackerId) ?? `#${b.attackerId}`} ${b.kind}` : 'the level (no blow)';
        o.lost += q.amount;
        if (o.roseAt < 0) o.lostBeforeRise += q.amount;
        if (b?.kind === 'enemyArrow') { herHits.push(`${(e.time as number).toFixed(1)}@${player.pos.x.toFixed(1)},${player.pos.y.toFixed(1)},${player.pos.z.toFixed(1)}~${readOf(b.attackerId, e.time)}#${b.attackerId}`); o.arrows++; if (haltT >= 0) o.haltHits[halt]++; }
        o.by[lastBlow] = (o.by[lastBlow] ?? 0) + q.amount;
        if (myHeavy) { const k = reds.some((a) => a !== myHeavy && !gone(a)) ? split.red : split.heavy; k[lastBlow] = (k[lastBlow] ?? 0) + q.amount; }
        blowFrom = b ? { ...([...grp, ...rest].find((a) => a.id === b.attackerId)?.pos ?? player.pos) } : null;
        hitT = sim.time;
        hitY = player.pos.y;
        say(`HE IS HIT by ${lastBlow}: −${q.amount}, ${q.hp} left, at ${p1(player.pos)}`);
      }
      if (e.type === 'hit' && q.attackerId === player.id) {
        if (q.killed) killedByHim.add(q.targetId);
        say(`he hits ${name.get(q.targetId)} ${q.kind} ${q.damage}${q.killed ? ' KILLED' : ''} at ${p1(player.pos)}`);
      }
      if (e.type === 'assassinate' && q.attackerId === player.id) { o.assassinated++; killedByHim.add(q.targetId); say(`he assassinates ${name.get(q.targetId)}`); }
      if ((e.type as string) === 'finisher' && q.attackerId === player.id) { killedByHim.add(q.targetId); say(`he finishes ${name.get(q.targetId)}`); }
      if (e.type === 'heal') { o.healed += q.amount; say(`he heals ${q.amount} (${q.source})`); }
      if (e.type === 'ambush' && c.second.includes(q.groupId) && v.leapGap && o.roseAt < 0) {
        const far = (grp.filter((a) => a.groupId === q.groupId && !gone(a)) as B[]).sort((a, b) => Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z) - Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z))[0];
        if (far) { far.untilVanish += v.leapGap; say(`${name.get(far.id)} holds its first leap ${v.leapGap} s longer (${far.untilVanish.toFixed(2)})`); }
      }
      if (e.type === 'ambush' && c.second.includes(q.groupId)) { o.rises++; risen = true; if (o.roseAt < 0) o.roseAt = e.time; say(`THE WHITES RISE (group ${q.groupId}); reds alive ${reds.filter((a) => !gone(a)).length}`); }
      if (e.type === 'barredGate') { if (q.gateId === c.gate && o.gateAt < 0) o.gateAt = e.time; say(`GATE ${q.gateId} lifts; court enemies alive ${grp.filter((a) => !gone(a)).length}`); }
      if (e.type === 'enemyTelegraph') {
        const hers = over.some((a) => a.id === q.enemyId), w = { t: e.time as number, to: (e.time as number) + (q.duration as number), hers, hit: false };
        for (const k of warned) if (k.hers !== hers && k.to > w.t) { const d = hers ? w : k; if (!d.hit) { d.hit = true; o.overlaps++; } }
        // (…#who:how far he is from her as she starts, m)
        if (hers) { const a = over.find((k) => k.id === q.enemyId)!.pos; herDraws.push(`${w.t.toFixed(1)}@${player.pos.x.toFixed(1)},${player.pos.y.toFixed(1)},${player.pos.z.toFixed(1)}#${q.enemyId}:${Math.hypot(a.x - player.pos.x, a.y - player.pos.y, a.z - player.pos.z).toFixed(1)}`); }
        if (hers || court.includes(spawns.find((k) => k.id === q.enemyId)?.groupId ?? -1)) warned.push(w);
      }
      if (e.type === 'enemyTelegraph') { if (over.some((a) => a.id === q.enemyId)) o.draws++; if (!warming && / heavy$/.test(name.get(q.enemyId) ?? '') && court.includes(spawns.find((e) => e.id === q.enemyId)!.groupId)) o.heavyStarts++; if (rest.some((a) => a.id === q.enemyId) && !o.joined.includes(q.enemyId)) o.joined.push(q.enemyId); say(`${name.get(q.enemyId)} telegraphs ${q.kind}`); }
      if (e.type === 'playerReturned') say(`HE IS PUT BACK (${q.reason}) at ${p1(q.pos)}`);
      if ((e.type === 'hit' && q.damage > 0) || e.type === 'enemyTelegraph') { quietAt = sim.time; quietPos = { ...player.pos }; }
    }
    // (before anyone tells her where he is: `archersTold`, below)
    if (her) {
      const woken = [...grp, ...over, ...rest].filter(awake);
      if (o.redAt < 0 && reds.some(awake)) o.redAt = sim.time;
      if (o.upAt < 0) {
        o.upLost = o.lost;
        if (gone(her)) {
          o.upAt = sim.time;
          o.upKill = events.some((e) => e.p.targetId === her.id && ((e.type === 'assassinate' && e.p.attackerId === player.id) || (e.type === 'playerKill' && e.p.how === 'assassination'))) ? 'silent' : 'other';
          o.upAwake = woken.map((a) => name.get(a.id) ?? `#${a.id}`);
          say(`SHE IS DEAD (${o.upKill}), he is at ${p1(player.pos)}; awake: ${o.upAwake.join(', ') || 'nobody'}`);
        } else if (up && woken.length) {
          o.upNoticed = `${woken.map((a) => name.get(a.id) ?? `#${a.id}`).join(', ')}, he at ${p1(player.pos)}`;
          up = null;
          say(`NOTICED on the way up: ${o.upNoticed}`);
        }
      }
    }
    if (ENV.PC_AWAY !== '0') for (const w of grp as B[]) {
      const k = !gone(w) && w.withdrawn?.() ? (awayT.get(w.id) ?? 0) + FIXED_DT : 0;
      if (k > 0 && !awayT.get(w.id)) say(`WITHDRAWS: ${name.get(w.id)} at ${p1(w.pos)}, step ${n}`);
      awayT.set(w.id, k);
      if (k > (o.away[w.id] ?? 0)) o.away[w.id] = k;
    }
    watchIdle();
    for (const e of boxed) {
      const a = grp.find((k) => k.id === e.id)!, b = e.guardBox!;
      if (gone(a)) continue;
      const by = Math.max(b.min.x - a.pos.x, a.pos.x - b.max.x, b.min.z - a.pos.z, a.pos.z - b.max.z);
      o.boxSteps++;
      if (by > 0) { o.offSteps++; if (o.offSteps <= 20) console.log(`PCO seed ${seed} t ${sim.time.toFixed(3)} id ${a.id} at (${a.pos.x.toFixed(4)}, ${a.pos.y.toFixed(4)}, ${a.pos.z.toFixed(4)}), ${(by * 1000).toFixed(3)} mm out`); }
      if (by > 0.001) o.outOfBox[a.id] = Math.max(o.outOfBox[a.id] ?? 0, by);
    }
    if (!warming && myHeavy && heavyUp >= 0 && !gone(myHeavy)) {
      const from = Math.hypot(player.pos.x - post0.x, player.pos.z - post0.z);
      o.heavyFar = Math.max(o.heavyFar, Math.hypot(myHeavy.pos.x - post0.x, myHeavy.pos.z - post0.z));
      if (from > 13.9) { o.farS += FIXED_DT; o.farHits += events.filter((e) => e.type === 'hit' && e.p.attackerId === player.id && e.p.targetId === myHeavy.id).length; }
    }
    if (!warming && myHeavy) {
      const q = myHeavy.pos;
      o.heavyTop = Math.max(o.heavyTop, q.y);
      if (c.gate === 5 && ((q.x >= -35.3 && q.x <= -32 && q.z >= 833 && q.z <= 836.5) || q.y > 68.3)) o.heavyOnSteps++;
      if (heavyUp < 0) heavyWas = [heavyWas[0] || myHeavy.hp(), myHeavy.hp()];
      if (heavyUp < 0 && awake(myHeavy)) { heavyUp = sim.time; 
        o.heavyNear = Math.hypot(myHeavy.pos.x - player.pos.x, myHeavy.pos.z - player.pos.z);
        const alive = reds.filter((a) => a !== myHeavy && !gone(a)).length, hit = log.some((e) => e.type === 'hit' && e.p.targetId === myHeavy.id && e.p.attackerId === player.id && sim.time - e.time < 0.05);
        o.heavyWhy = hit ? 'a hit' : o.heavyNear <= 6.05 ? 'within 6 m' : alive ? 'neither' : 'the reds dead';
        say(`the heavy comes (${o.heavyWhy}); reds alive ${alive}, he is ${o.heavyNear.toFixed(1)} m off`);
      }
      if (heavyUp >= 0 && o.heavyLife < 0 && gone(myHeavy)) { o.heavyLife = sim.time - heavyUp; heavyDown = sim.time; }
      if (redDown < 0 && reds.filter((a) => a !== myHeavy).every(gone)) redDown = sim.time;
    }
    if (trace && n === 0) for (const e of spawns) if (MOVED.has(e.id)) say(`${name.get(e.id)} is posted at ${p1(e.pos)}`);
    if (o.alertAt < 0 && [...grp, ...over].some(awake)) { o.alertAt = sim.time; say(`first alert: ${[...grp, ...over].filter(awake).map((a) => name.get(a.id)).join(', ')}; he is at ${p1(player.pos)}`); }
    if (v.archersTold && o.alertAt >= 0) for (const a of over) if (!gone(a) && !awake(a)) (a as B).notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'group');
    for (const a of rest) if (!warming && awake(a) && !o.others.includes(a.id)) { o.others.push(a.id); say(`ANOTHER SQUAD: ${name.get(a.id)} of ${a.groupId} wakes at ${p1(a.pos)}`); }
    const sq = (reds.find((a) => (a as B).squad?.reserve) as B)?.squad?.reserve as { since: number; held: Set<number>; joined: boolean } | undefined;
    if (sq) {
      if (sq.since !== resSince) { resSince = sq.since; resHeld = new Set(sq.held); resJoined = false; o.waited = Math.max(o.waited, resHeld.size); say(`THE RESERVE: ${[...resHeld].join(', ') || 'nobody'} wait`); }
      const after = sim.time - sq.since, him = player.pos;
      const alive = (id: number) => reds.some((a) => a.id === id && !gone(a));
      for (const id of resHeld) if (!sq.held.has(id)) { resHeld.delete(id); o.joins.push({ why: 'one of the two fell', t: after, id }); say(`the reserve's ${id} takes a place, ${after.toFixed(1)} s after the alarm`); }
      if (sq.joined && !resJoined) {
        resJoined = true;
        const hit = events.some((e) => e.type === 'hit' && e.p.attackerId === player.id && resHeld.has(e.p.targetId as number));
        const near = reds.some((a) => resHeld.has(a.id) && Math.hypot(a.pos.x - him.x, a.pos.z - him.z) <= 4.15 && Math.abs(a.pos.y - him.y) <= 3.1);
        const why = hit ? 'a hit on one' : near ? 'he came within 4 m' : after >= 24.9 ? 'the 25 s' : 'a shuriken beside one';
        for (const id of resHeld) if (alive(id) || hit) o.joins.push({ why, t: after, id });
        say(`THE RESERVE JOINS (${why}), ${after.toFixed(1)} s after the alarm: ${[...resHeld].join(', ')}`);
      }
    }
    if (!warming) for (const e of events) {
      if (o.firstTell < 0 && e.type === 'enemyTelegraph' && grp.some((a) => a.id === e.p.enemyId)) o.firstTell = e.time - startT;
      if (o.firstHit < 0 && e.type === 'hit' && e.p.targetId === player.id && (e.p.damage as number) > 0) o.firstHit = e.time - startT;
    }
    if (ENV.PC_LETGO === '1' && o.alertAt >= 0 && player.alive()) {
      const left = grp.filter((a) => !gone(a)), free = left.length > 0 && !left.some(awake) && !(reds.every(gone) && o.roseAt < 0);
      if (free && !wasFree) { const b = c.box!, q = player.pos, out = q.x < b[0] || q.x > b[1] || q.z < b[2] || q.z > b[3]; o.letGo.push({ t: sim.time - o.alertAt, at: p1(q), out }); say(`ALL LET HIM GO, he is at ${p1(q)}${out ? ', outside the court' : ''}`); }
      wasFree = free;
    }
    // (the reds on him: closing in on foot, at him with the sword, or with a throw under way; one that circles or holds off is not)
    const onHim = reds.filter((a) => !gone(a) && awake(a) && (ON_HIM.has((a as B).debug?.().role) || THROWING.has((a as B).view().anim))).length;
    o.onHim = Math.max(o.onHim, onHim);
    if (onHim >= 3) o.threeOnHim += FIXED_DT;
    o.atOnce = Math.max(o.atOnce, [...grp, ...rest].filter((a) => awake(a) && Math.abs(a.pos.y - player.pos.y) < 4 && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 15).length);
    if (o.firstDown < 0 && reds.every(gone)) o.firstDown = sim.time;
    if (!player.alive()) {
      o.end = 'died';
      o.deathAt = `${stairPlace(player.pos)} ${p1(player.pos)}`;
      o.killer = lastBlow;
      // (the player's own record of the blow that killed him)
      if (shared) shared.decide(senseFor(sim, player, [], events));
      else if (waits) bot(senseOf(sim, player, [], events));
      break;
    }
    if (!warming && grp.every(gone)) {
      if (clearAt < 0) { clearAt = sim.time; say('the court is clear'); }
      const open = !c.gate || gates.isOpen(c.gate);
      if (open && c.walkOn && onT < 0) {
        onT = sim.time;
        o.lostAtGate = o.lost;
        o.awakeAtGate = rest.filter(awake).map((a) => a.id);
        say(`he walks on from ${p1(player.pos)}; awake as the gate opens: ${rest.filter(awake).map((a) => `${name.get(a.id)} ${a.awareness()} ${p1(a.pos)}`).join(', ') || 'nobody'}`);
      }
      if (onT >= 0) for (const a of rest) if (awake(a) && !o.awakeAtGate.includes(a.id) && !o.wokeAfter.includes(a.id)) { o.wokeAfter.push(a.id); say(`${name.get(a.id)} wakes after the gate`); }
      if (open && (!c.exit || c.exit(player.pos)) && (!c.walkOn || sim.time - onT >= c.walkOn)) { o.end = 'cleared'; break; }
    }
    if (Math.hypot(player.pos.x - quietPos.x, player.pos.z - quietPos.z) > 4) { quietAt = sim.time; quietPos = { ...player.pos }; }
    if (up) { quietAt = sim.time; quietPos = { ...player.pos }; }
    if (sim.time - quietAt > Number(ENV.PC_QUIET ?? 45) && onT < 0) { o.end = 'stuck'; break; }

    let foes: Body[] = [
      ...warm.filter((a) => !gone(a)),
      ...grp.filter((a) => !gone(a) && (c.first.includes(a.groupId!) || awake(a))),
      ...rest.filter((a) => awake(a) && Math.abs(a.pos.y - player.pos.y) < 2.5 && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 12),
    ];
    if (c.walls) {
      const eye = { x: player.pos.x, y: player.pos.y + 1.2, z: player.pos.z };
      for (const a of foes) if (sim.physics.lineOfSight(eye, { x: a.pos.x, y: a.pos.y + 1.2, z: a.pos.z })) sawAt.set(a.id, sim.time);
      foes = foes.filter((a) => sim.time - (sawAt.get(a.id) ?? -Infinity) <= 1);
    }
    if (onT >= 0) foes = [];
    let inp: InputState | null;
    // (asked on every step: he keeps count of the strikes from the events)
    const his0 = shared?.decide(senseFor(sim, player, foes, events)) ?? null;
    // (PC_GO=waiting: he makes for a red that waits, as long as one does; his rolls stay the fighter's own, against everyone)
    const waiting = second ? foes.filter((a) => (a as B).reserveState?.() === 'holding') : [];
    const other = second && waiting.length ? second.decide(senseFor(sim, player, waiting, events)) : null;
    const his = other && !his0?.pressed.dodge ? other : his0;
    if (sim.time - hitT < 1.5 && player.pos.y < hitY - 1.2) { o.knocked.push(p1(player.pos)); say(`KNOCKED DOWN ${(hitY - player.pos.y).toFixed(1)} m, at ${p1(player.pos)}`); hitT = -9; }
    const pit = c.pits?.find((q) => player.pos.x > q.x0 && player.pos.x < q.x1 && player.pos.z > q.z0 && player.pos.z < q.z1 && player.pos.y < q.top);
    // (down there with an enemy on the same floor he fights; with nobody, he climbs; once he has jumped he goes through with it)
    if (climb < 0 && pit && player.motor?.mode === 'ground' && !foes.some((a) => awake(a) && Math.abs(a.pos.y - player.pos.y) < 1.5 && pit.x0 < a.pos.x && a.pos.x < pit.x1 && a.pos.z > pit.z0)) { climb = 0; climbT = sim.time; o.climbs++; say(`he climbs back from ${p1(player.pos)}`); }
    if (climb >= 0 && !pit && player.motor?.mode === 'ground') { climb = -1; say(`he is up again at ${p1(player.pos)}`); }
    if (up && her && gone(her) && player.motor?.mode === 'ground') { up = null; say(`the way up is over, he is at ${p1(player.pos)}`); }
    // (once he is through with it: straight at the nearest red, off the ring's north edge)
    const nextRed = v.goesUp ? reds.filter((a) => !gone(a)).sort((a, b) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) - Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z))[0] : undefined;
    if (up && her) {
      const q = player.pos as Vec3, moved = Math.hypot(q.x - up.was.x, q.y - up.was.y, q.z - up.was.z);
      up.was = { ...q };
      if (up.at < UP_WAY.length && Math.hypot(UP_WAY[up.at][0] - q.x, UP_WAY[up.at][1] - q.z) < (up.at < UP_IN ? 0.6 : 0.25)) { up.at++; up.steps = 0; }
      up.steps++;
      if (up.at < UP_WAY.length) {
        const g = UP_WAY[up.at], down = up.at < UP_IN ? ['forward'] : ['forward', 'sneak'], pressed: string[] = [];
        // (the stair's gap stops him: he jumps from a standstill)
        up.still = up.at >= UP_IN && up.hold === 0 && player.motor?.mode === 'ground' && moved < 0.004 ? up.still + 1 : 0;
        if (up.hold > 0) { up.hold--; down.push('jump'); }
        else if (up.still >= 10) { o.upJumps++; up.still = 0; up.hold = 13; pressed.push('jump'); say(`he jumps on the way up, at ${p1(q)}`); }
        if (up.steps > 1500 || o.upJumps > 6) o.climbStuck = `${p1(q)} before point ${up.at + 1} (${g[0]}, ${g[1]})`;
        inp = alongYaw(player, Math.atan2(g[0] - q.x, g[1] - q.z), null, down as never[], pressed as never[]);
      } else {
        const prompt = (player as B).combat.hud().prompt === 'Assassinate';
        up.prompt = prompt ? up.prompt + 1 : 0;
        const strike = !up.struck && up.prompt >= 3, walks = !up.struck && !prompt && up.steps <= 40;
        if (strike) up.struck = true;
        if (!gone(her) && up.steps > 180) o.climbStuck = `${p1(q)} behind her, she lives`;
        inp = alongYaw(player, Math.atan2(her.pos.x - q.x, her.pos.z - q.z), null, walks ? ['forward', 'sneak'] : ['sneak'], strike ? ['attack'] : []);
      }
      if (o.climbStuck) { o.end = 'stuck'; say(`STUCK on the way up: ${o.climbStuck}`); break; }
    } else if (climb >= 0) {
      const f = pit?.face ?? player.pos.z, d = player.pos.z - f, mode = player.motor?.mode as string;
      const yaw = Math.PI, down = ['forward', 'sprint'], pressed: string[] = [];
      if (climb === 0 && pit && (d >= pit.back - 0.3 || sim.time - climbT > 2)) climb = 1;
      if (climb === 0) inp = alongYaw(player, 0, null, ['forward']);
      else {
        if (climb === 1 && mode === 'ground' && d < 3.1) { climb = 2; pressed.push('jump'); }
        else if (climb >= 2) climb++;
        if (climb >= 2) down.push('jump');
        if (climb === 16 || (mode === 'ledgeHang' && climb % 6 === 0)) pressed.push('jump');
        if (climb > 40 && mode === 'ground' && pit) { climb = 0; climbT = sim.time; }
        inp = alongYaw(player, yaw, null, down as never[], pressed as never[]);
      }
    } else if (foes.some((a) => awake(a) || Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 8)) {
      const sense = (eye ? senseFor : senseOf)(sim, player, foes, events);
      // (behind the game's camera, nobody to fight is no input: the camera stays where it looked)
      inp = shared ? his : eye && !sense.enemies.length ? (bot(sense), null) : bot(sense);
    }
    else if (clearAt >= 0 && c.halts && halt < c.halts.length) {
      const q = c.halts[halt];
      if (haltT < 0 && Math.hypot(q.x - player.pos.x, q.z - player.pos.z) < 0.6) { haltT = sim.time; say(`he stops at ${p1(player.pos)}`); }
      if (haltT >= 0) {
        inp = idle();
        if (sim.time - haltT >= q.s) { say(`he goes on; arrows that hit him here ${o.haltHits[halt]}`); halt++; haltT = -1; }
      } else inp = alongYaw(player, Math.atan2(q.x - player.pos.x, q.z - player.pos.z), null, ['forward']);
      if (halt === c.halts.length) wp = c.way.length - 3;
    } else if (nextRed) inp = alongYaw(player, Math.atan2(nextRed.pos.x - player.pos.x, nextRed.pos.z - player.pos.z), null, ['forward']);
    else {
      if (v.goesUp && !rejoined) {
        rejoined = true;
        const far = c.way.map(([x, z]) => Math.hypot(x - player.pos.x, z - player.pos.z));
        wp = far.indexOf(Math.min(...far));
      }
      while (wp < c.way.length - 1 && Math.hypot(c.way[wp][0] - player.pos.x, c.way[wp][1] - player.pos.z) < 1.2) wp++;
      const g = c.detour?.(player.pos) ?? c.way[wp];
      inp = alongYaw(player, Math.atan2(g[0] - player.pos.x, g[1] - player.pos.z), null, ['forward']);
      // (version 2 answers a gallery archer's draw on his way too; until 86da28e5 his roll was thrown away here, and nearly every arrow after the last death hit him)
      if (stretch && his0?.pressed.dodge) inp = his0;
    }
    // (PC_STAND=3: once he presses a swing he keeps his place for that long, swinging and rolling as he would, and only then walks again)
    if (STAND > 0 && inp && o.alertAt >= 0 && clearAt < 0 && climb < 0) {
      if (inp.pressed.attack && sim.time >= standTo + 0.25) { standTo = sim.time + STAND; o.stands++; }
      if (sim.time < standTo && !inp.pressed.dodge) inp = { ...inp, move: { x: 0, y: 0 }, down: { ...inp.down, forward: false, back: false, left: false, right: false, sprint: false } };
    }
    if (inp && !eye && inp.cameraPos.x === 0 && inp.cameraPos.z === 0) inp = null;
    if (!eye) inp ??= idle();
    if (inp) camYaw = inp.cameraYaw;
    queued.push(inp);
    const sent = queued.length > reactFrames ? queued.shift()! : null;
    step(sent);
    watchDraws();
    if (GROUND) onGround(sent);
    if (trace && n % 60 === 0) say(`he ${p1(player.pos)} ${player.motor?.mode}/${player.view().anim} hp ${player.hp()} | ${[...warm.filter((a) => !gone(a)), ...grp, ...over, ...rest.filter((a) => awake(a) && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 40)].map((a) => `${a.id}:${gone(a) ? 'DEAD' : `${a.awareness()} ${p1(a.pos)}`}`).join(' ')}`);
  }
  o.endAt = sim.time;
  o.clearAt = clearAt;
  o.secs = (clearAt >= 0 && !c.exit ? clearAt : sim.time) - Math.max(0, o.alertAt);
  o.left = player.hp();
  o.kills = grp.filter(gone).length;
  o.notByHim = grp.filter((a) => gone(a) && !killedByHim.has(a.id)).map((a) => a.id);
  o.why = (shared?.strikes ?? []).filter((k) => k.hitAt !== null).map((k) => `${name.get(k.id)?.split(' ')[1]} ${k.kind}: ${k.why}`);
  if (waits) o.why = heavyRolls.filter((k) => k.hit !== null).map((k) => `${k.kind}: ${k.miss ? 'missed (by the dice)' : k.asked === null ? 'never asked' : k.far >= 5.5 ? 'too far to see it coming' : k.rolled === null ? 'pressed, no roll came' : k.rolled + 0.3 < k.hit! ? 'rolled too early' : k.rolled + 0.03 > k.hit! ? 'rolled too late' : 'hit in the roll'}`);
  o.rolls = heavyRolls.length ? `${heavyRolls.length} attacks, ${heavyRolls.filter((k) => k.hit !== null).length} hit` : '';
  if (myHeavy && heavyUp >= 0 && c.second.includes(myHeavy.groupId!)) o.heavyCame = o.firstDown >= 0 && o.firstDown <= heavyUp + 0.05 ? Math.max(0, heavyUp - o.firstDown) : -1;
  const portals = (shared?.strikes ?? []).filter((k) => k.kind === 'portal');
  o.portals = portals.length;
  // (DODGED: the blow was struck inside the roll's own protection, by the times of its warning and of the roll's start. Only blows really
  //  struck are counted: its enemy was seen striking as it fell due; one that died or broke off first is `short`)
  for (const [k, kind] of [['white', 'portal'], ['red', 'windup']] as const) for (const q of (shared?.strikes ?? []).filter((x) => x.kind === kind && (kind === 'portal' || / red$/.test(name.get(x.id) ?? '')))) {
    const c = o.guard[k];
    if (q.hitAt === null && !(struck.get(q.id) ?? []).some((t) => t >= q.landsAt - 0.12 && t <= q.landsAt + 0.12)) { c.short++; continue; }
    c.n++;
    if (q.hitAt !== null) c.hit++;
    if (q.rolledAt === null) continue;
    c.rolled++;
    if (q.hitAt === null && q.landsAt >= q.rolledAt + MOVE.dodgeIFrameStart - 1e-9 && q.landsAt <= q.rolledAt + MOVE.dodgeIFrameEnd + 1e-9) c.inside++;
    if (q.hitAt !== null) c.rolledHit++;
  }
  o.unanswered = portals.filter((k) => k.askedAt === null).length;
  o.unansweredHit = portals.filter((k) => k.askedAt === null && k.hitAt !== null).length;
  o.where = p1(player.pos);
  o.alive = [...grp].filter((a) => !gone(a)).map((a) => `${name.get(a.id)} ${a.awareness()} ${p1(a.pos)}`).join('; ');
  if (ENV.PC_FIX === '1') { const x = (globalThis as B).STAIRFIX; console.log(`PCF ${court0.name} | ${hp} | seed ${seed} | ${x?.steps ?? 0} steps ${JSON.stringify(x?.ids ?? {})}`); }
  blind?.print(`${court0.name} | ${hp} | seed ${seed}`);
  if (ENV.PC_GAVE === '1') console.log(`PCG ${court0.name} | ${hp} | seed ${seed} | ${gaveUp.length}${gaveUp.map((q) => ` #${q.id} (${q.group}) ${q.from} at ${q.t.toFixed(2)} s`).join(',')}`);
  if (ENV.PC_INVIEW !== undefined) console.log(`PCV ${court0.name} | seed ${seed} | in view ${ARRIVAL!.inView}, lift ${UP}, started at ${p1(L.spawns.player)} | strikes opened ${ARRIVAL!.marks}, by the switch's rules without a place in view ${ARRIVAL!.fallbacks} | whites it governs: ${grp.filter((a) => (a as B).arrivesInView === true).length} of ${grp.filter((a) => a instanceof PhantomActor).length}`);
  if (zoneWho.on) console.log(`PCZ ${court0.name} | seed ${seed} | nearest body, m: ${[...zoneWho.nearest].map(([k, q]) => `${k} ${q.toFixed(2)}`).join(', ')} | told of a zone: ${[...zoneWho.hits].sort((a, b) => a[1].first - b[1].first).map(([k, q]) => `[${k}] ×${q.n} first at step ${q.first}, ${q.box}`).join('; ') || 'nobody'} | his attack step or spin dropped ×${zoneWho.dropped.length}${zoneWho.dropped.map((q) => `; step ${q}`).join('')}`);
  if (guard) {
    const g = guard.swings, his = (q: { at: number | null }) => q.at !== null && heavyIds.has(q.at), byAuto = (q: { at: number | null; old: number | null }) => his(q) && q.old !== q.at;
    console.log(`PCR ${court0.name} | ${hp} | ${seed} | auto ${AUTO!.on ? 'on' : 'off'} | swings ${g.length} | at the heavy ${g.filter(his).length} | of these by the auto-turn ${g.filter(byAuto).length} | turned by his guard ${g.filter((q) => q.turned).length} | of these by the auto-turn ${g.filter((q) => q.turned && byAuto(q)).length} | recoils ${guard.recoils.length} | hits within 1 s of a recoil ${guard.hits} | hearts by them ${guard.hearts} | lost ${o.lost} | ${o.end} | ${o.secs.toFixed(1)} s`);
  }
  if (zoneWho.on && zoneWho.told.length) console.log(`PCL ${court0.name} | ${hp} | ${seed} | ${zoneWho.told.join(' ')}`);
  if (GROUND) console.log(`PCE ${court0.name} | ${hp} | ${seed} | ${o.end}, lost ${o.lost} | on the ground asked about ${under.steps} steps; held while walking at most ${under.longest.toFixed(2)} s${under.at ? ` at ${under.at}` : ''}; up and down again ${under.flips} times | deepest in water: ${[...wet].map(([k, q]) => `${k} ${q.d.toFixed(2)} m at ${q.at}`).join('; ') || 'nobody'} | nearest to it: ${[...near].map(([k, q]) => `${k} ${q.d.toFixed(1)} m at ${q.at}`).join('; ')}`);
  if (over.length) console.log(`PCQ ${court0.name} | ${hp} | ${seed} | alert ${o.alertAt.toFixed(1)}, clear ${clearAt.toFixed(1)}, end ${o.endAt.toFixed(1)} ${o.end}, lost ${o.lost} | first noticed by: ${[...noted].map(([k, q]) => `${k} ${q}`).join('; ') || 'nobody'} | draws ${over.map((a) => `${a.id} ×${herDraws.filter((q) => q.includes(`#${a.id}:`)).length}`).join(', ')} | hits ${over.map((a) => `${a.id} ×${herHits.filter((q) => q.endsWith(`#${a.id}`)).length}`).join(', ')}`);
  if (ENV.PC_POSES === '1') for (const [id, ks] of drawn) for (const k of ks) {
    const w = (shared as { draws?: { id: number; shownAt: number; askedAt: number | null; fate: string }[] } | null)?.draws?.find((q) => q.id === id && Math.abs(q.shownAt - k.t) < 0.1);
    const hit = herHits.find((q) => q.endsWith(`#${id}`) && Number(q.split('@')[0]) - k.t > 0.8 && Number(q.split('@')[0]) - k.t < 2.2);
    console.log(`PCJ ${court0.name} | ${hp} | ${seed} | ${id} draws at ${k.t.toFixed(2)}, ${clearAt < 0 ? 'never clear' : `${(k.t - clearAt).toFixed(2)} s after the last death`} | his last blow landed ${Number.isFinite(k.blow) ? `${k.blow.toFixed(2)} s before` : 'never'}${k.killed ? ', it killed' : ''} | poses ${k.poses.join(', ')} | his answer ${w ? `${w.fate}${w.askedAt === null ? '' : ` at ${(w.askedAt - k.t).toFixed(2)}`}` : 'not noticed'} | roll ${k.roll ?? 'none'} | ${hit ? `HIT at ${(Number(hit.split('@')[0]) - k.t).toFixed(1)}` : 'no hit'} | steps seen/hidden/outside ${k.seen}/${k.hidden}/${k.outside}`);
  }
  if (herDraws.length) console.log(`PCU ${court0.name} | ${hp} | ${seed} | alert ${o.alertAt.toFixed(1)}, whites ${o.roseAt.toFixed(1)}, clear ${clearAt.toFixed(1)}, end ${o.endAt.toFixed(1)} ${o.end} | draws ${herDraws.join(' ')} | hits ${herHits.join(' ')} | stands ${o.stands} | all draws, steps seen/hidden/outside: ${[...drawn.values()].flat().map((k) => `${k.t.toFixed(1)}:${k.seen}/${k.hidden}/${k.outside}`).join(' ')}`);
  if (myHeavy) console.log(`PCY ${court0.name} | ${hp} | ${seed} | alert ${o.alertAt.toFixed(2)} | the heavy comes ${heavyUp.toFixed(2)}, ${o.heavyWhy || 'never'}, ${o.heavyNear.toFixed(1)} m off, health ${heavyWas[1]} of ${heavyWas[0]} | the reds dead ${redDown.toFixed(2)} | he is dead ${heavyDown.toFixed(2)} | lost ${o.lost} | ${o.end} | ${o.secs.toFixed(1)} s`);
  for (const [id, k] of idles) console.log(`PCI ${court0.name} | ${hp} | ${seed} | ${id} longest without an attack ${k.best.toFixed(2)} s | ${k.at}`);
  if (myHeavy) {
    const sum = (m: Record<string, number>) => Object.values(m).reduce((a, q) => a + q, 0), list = (m: Record<string, number>) => Object.entries(m).map(([k, q]) => `${k} ${q}`).join(', ') || 'nobody';
    const start = Math.max(0, o.alertAt), stop = clearAt >= 0 ? clearAt : sim.time;
    let back = '';
    if (o.end === 'died') {
      const him = player.pos, f = blowFrom as Vec3 | null, dx = f ? him.x - f.x : 0, dz = f ? him.z - f.z : 0, l = Math.hypot(dx, dz) || 1;
      const h = f ? sim.physics.raycast({ x: him.x, y: him.y + 1, z: him.z }, { x: him.x + (dx / l) * 2.5, y: him.y + 1, z: him.z + (dz / l) * 2.5 }) : null;
      back = ` | DIED at ${p1(him)} by ${o.killer}, struck from ${f ? p1(f) : '-'}, behind him within 2.5 m: ${h ? `something solid at ${p1((h as B).point ?? him)}` : 'nothing'}`;
    }
    console.log(`PCS ${court0.name} | ${hp} | ${seed} | reds alive: ${redDown < 0 ? 'to the end' : `${(redDown - start).toFixed(1)} s`}, lost ${sum(split.red)} (${list(split.red)}) | after them: ${redDown < 0 ? '-' : `${(stop - redDown).toFixed(1)} s`}, lost ${sum(split.heavy)} (${list(split.heavy)})${back}`);
  }
  // (one short line a fight, for a log that can't carry them all: the hash of every step's hash)
  if (behind.on) console.log(`PCB ${court0.name} | seed ${seed} | accepted: flank ${behind.asked.flank}, slot ${behind.asked.slot} | behind something: ${behind.hits.length} | ${behind.hits.join(' ; ')}`);
  if (digest.length) { let k = 2166136261; for (const q of digest.join(' ')) k = Math.imul(k ^ q.charCodeAt(0), 16777619); console.log(`PCH ${court0.name} | ${hp} | ${seed} | ${digest.length} steps | ${(k >>> 0).toString(36)}`); }
  // (a recording handed over by the file that runs this row, `<court>|<hearts>|<seed>` → the hash of the whole fight, then three letters of each
  //  step's own: is this the same fight, and if not, from which step?)
  const [whole, steps] = ((globalThis as B).PC_RECORDING as Record<string, string> | undefined)?.[`${court0.name}|${hp}|${seed}`]?.split(' ') ?? [];
  if (whole) {
    let k = 2166136261;
    for (const q of digest.join(' ')) k = Math.imul(k ^ q.charCodeAt(0), 16777619);
    const n = steps.length / 3, at = digest.findIndex((q, j) => q.slice(-3).padStart(3, '_') !== steps.slice(3 * j, 3 * j + 3));
    console.log(`PCA ${court0.name} | seed ${seed} | ${(k >>> 0).toString(36) === whole ? `IDENTICAL to the recording, ${n} steps` : `DIFFERS from the recording, first at step ${at < 0 ? Math.min(digest.length, n) : at} of ${digest.length} (recorded ${n})`}`);
  }
  if (digest.length && ENV.PC_DIGEST !== 'short') console.log(`PCD ${court0.name} | ${hp} | ${seed} | ${digest.join(' ')}`);
  if (v.goesUp) console.log(`PCK ${court0.name} | ${hp} | ${seed} | kill ${o.upKill} at ${o.upAt < 0 ? '-' : o.upAt.toFixed(1)} | jumps ${o.upJumps} | awake then: ${o.upAwake.join(', ') || 'nobody'} | noticed: ${o.upNoticed || 'nobody'} | hearts lost by then ${o.upLost} | first red awake ${o.redAt < 0 ? '-' : o.redAt.toFixed(1)} | stuck: ${o.climbStuck || 'no'} | ${o.end}, lost ${o.lost}, ${o.endAt.toFixed(1)} s from the entrance`);
  say(`END ${o.end} ${JSON.stringify(o, (k, q) => (!v.goesUp && UP_FIELDS.has(k) ? undefined : q))}`);
  return o;
}

const med = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return !s.length ? NaN : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const tally = (a: string[]) => { const m: Record<string, number> = {}; for (const q of a) m[q] = (m[q] ?? 0) + 1; return Object.entries(m).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ×${v}`).join(', ') || '—'; };
function row(court: string, title: string, hp: number, rs: Out[]): string {
  const died = rs.filter((r) => r.end === 'died'), won = rs.filter((r) => r.end === 'cleared'), none = rs.filter((r) => r.end === 'stuck' || r.end === 'timeout');
  const by: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r.by)) by[k] = (by[k] ?? 0) + v;
  const cap = rs.map((r) => (r.end === 'died' ? hp : Math.min(hp, r.lost)));
  const on = rs.filter((r) => r.clearAt >= 0 && r.gateAt >= 0);
  const stuckUp = rs.filter((r) => r.climbStuck), through = rs.filter((r) => !r.climbStuck), capUp = cap.filter((_, k) => !rs[k].climbStuck);
  const wokeUp = rs.filter((r) => r.upAt >= 0 && r.redAt >= r.upAt).map((r) => r.redAt - r.upAt);
  return [
    `PC ${title}, ${hp}/${hp} hearts, ${rs.length} runs | ${BEHIND_EYE ? CAMERA_LINE : CAMERA_LINE.replace(/camera: [^|]*?(?=, head|$)/, "camera: NOT the game's (the older player)")} | deaths ${died.length} cleared ${won.length} no result ${none.length} | hearts lost median ${med(cap)} worst ${Math.max(...cap)} (survivors median ${med(won.map((r) => r.lost))} worst ${won.length ? Math.max(...won.map((r) => r.lost)) : '-'}) | s median ${med(rs.map((r) => r.secs)).toFixed(1)}`,
    `PC   killing blow: ${tally(died.map((r) => r.killer))}`,
    ...(rs.some((r) => r.draws) ? [`PC   the archers: draws ${rs.reduce((a, r) => a + r.draws, 0)} (${rs.reduce((a, r) => a + r.overlaps, 0)} while one of the court's warnings ran), arrows that hit ${rs.reduce((a, r) => a + r.arrows, 0)}, fights with a hit ${rs.filter((r) => r.arrows).length}`] : []),
    ...(rs.some((r) => r.goesUp) ? [
      `PC   HE GOES UP FIRST: silent kills ${rs.filter((r) => r.upKill === 'silent').length} of ${rs.length} fights; someone awake by then in ${rs.filter((r) => r.upAwake.length || r.upNoticed).length}; stuck on the way up ${stuckUp.length}${stuckUp.length ? ` (${stuckUp.map((r) => `seed ${r.seed} ${r.climbStuck}`).join('; ')})` : ''}; from her death to the first red's waking, median ${med(wokeUp).toFixed(1)} s (${wokeUp.length} fights)`,
      `PC   the ${through.length} fights not stuck on the way up: hearts lost median ${med(capUp)} worst ${capUp.length ? Math.max(...capUp) : '-'}, deaths ${through.filter((r) => r.end === 'died').length}`,
    ] : []),
    `PC   hearts taken by: ${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`,
    `PC   died before the whites rose ${died.filter((r) => r.roseAt < 0).length}; hearts lost before the rise, median ${med(rs.map((r) => r.lostBeforeRise))}; rose before the reds were dead ${rs.filter((r) => r.roseAt >= 0 && (r.firstDown < 0 || r.roseAt < r.firstDown - 0.05)).length}; rise after the last red's death, median ${med(rs.filter((r) => r.roseAt >= 0 && r.firstDown >= 0).map((r) => r.roseAt - r.firstDown)).toFixed(2)} s; rose more than once ${rs.filter((r) => r.rises > 1).length}; assassinations ${rs.reduce((a, r) => a + r.assassinated, 0)}; climbed back out of a drop ${rs.reduce((a, r) => a + r.climbs, 0)} times in ${rs.filter((r) => r.climbs).length} runs; knocked down more than 1.2 m ${rs.reduce((a, r) => a + r.knocked.length, 0)} times in ${rs.filter((r) => r.knocked.length).length} runs${rs.some((r) => r.knocked.length) ? ` (${rs.flatMap((r) => r.knocked).slice(0, 60).join(', ')})` : ''}; hearts won back ${rs.reduce((a, r) => a + r.healed, 0)}; archers' draws ${rs.reduce((a, r) => a + r.draws, 0)}, arrows that hit ${rs.reduce((a, r) => a + r.arrows, 0)}${rs[0]?.haltHits.length ? `; arrows that hit him at each 5 s stop, per run: ${rs[0].haltHits.map((_, k) => rs.map((r) => r.haltHits[k]).join(' ')).join(' | ')}` : ''}`,
    `PC   the whites rose in ${rs.filter((r) => r.roseAt >= 0).length} of ${rs.length} fights`,
    `PC   gate lifted before the court was clear: ${rs.filter((r) => r.gateAt >= 0 && (r.clearAt < 0 || r.gateAt < r.clearAt)).length}; gate warnings: ${tally(rs.flatMap((r) => r.warnings.map((w) => w.replace(/ at \(.*?\)/, ''))))}; other squads that woke: ${tally(rs.flatMap((r) => r.others.map(String)))}; that attacked him: ${tally(rs.flatMap((r) => r.joined.map(String)))}; most awake near him at once, median ${med(rs.map((r) => r.atOnce))} worst ${Math.max(...rs.map((r) => r.atOnce))}; not killed by his blow: ${tally(rs.flatMap((r) => r.notByHim.map(String)))}`,
    ...(rs.some((r) => r.awakeAtGate.length || r.wokeAfter.length || r.lostAtGate !== 0) ? [`PC   WALKING ON after the gate (${on.length} runs): died in the court ${rs.filter((r) => r.end === 'died' && r.gateAt < 0).length}, after it ${on.filter((r) => r.end === 'died').length}; hearts lost in the court median ${med(rs.map((r) => (r.gateAt >= 0 ? r.lostAtGate : r.lost)))} worst ${Math.max(...rs.map((r) => (r.gateAt >= 0 ? r.lostAtGate : r.lost)))}, after it per run ${on.map((r) => r.lost - r.lostAtGate).join(' ')}; awake as it opened ${tally(on.flatMap((r) => r.awakeAtGate.map(String)))}; woke after ${tally(on.flatMap((r) => r.wokeAfter.map(String)))}`] : []),
    ...(rs.some((r) => r.heavyStarts) ? [`PC   the heavy's attacks per fight: mean ${(rs.reduce((a, r) => a + r.heavyStarts, 0) / rs.length).toFixed(2)}, median ${med(rs.map((r) => r.heavyStarts))}, most ${Math.max(...rs.map((r) => r.heavyStarts))}; s he lives once awake: median ${med(rs.filter((r) => r.heavyLife >= 0).map((r) => r.heavyLife)).toFixed(1)}, most ${Math.max(...rs.map((r) => r.heavyLife)).toFixed(1)} (he died in ${rs.filter((r) => r.heavyLife >= 0).length} of ${rs.length})`] : []),
    ...(rs.some((r) => r.heavyCame !== null) ? [`PC   the heavy waits: he came after the reds were dead in ${rs.filter((r) => (r.heavyCame ?? -1) >= 0).length} (median ${med(rs.filter((r) => (r.heavyCame ?? -1) >= 0).map((r) => r.heavyCame!)).toFixed(1)} s after), before in ${rs.filter((r) => r.heavyCame !== null && r.heavyCame < 0).length} (the player then ${rs.filter((r) => r.heavyCame !== null && r.heavyCame < 0).slice(0, 8).map((r) => r.heavyNear.toFixed(1)).join(', ') || '—'} m off), never in ${rs.filter((r) => r.heavyCame === null).length}; why: before the reds were dead ${tally(rs.filter((r) => r.heavyCame !== null && r.heavyCame < 0).map((r) => r.heavyWhy))}; after ${tally(rs.filter((r) => (r.heavyCame ?? -1) >= 0).map((r) => r.heavyWhy))}; on the steps by his post or above y 68.3 in ${rs.filter((r) => r.heavyOnSteps > 0).length} fights (every step checked; his highest feet ${Math.max(...rs.map((r) => r.heavyTop)).toFixed(2)}); longest wait after ${Math.max(0, ...rs.map((r) => r.heavyCame ?? 0)).toFixed(1)} s`] : []),
    ...(court.startsWith('THE LAST STAIR') ? [
      `PC   deaths at: ${died.map((r) => `seed ${r.seed}, ${r.deathAt}, by ${r.killer}`).join('; ') || '—'}`,
      `PC   knock-downs land at: ${tally(rs.flatMap((r) => r.knocked.map((q) => { const [x, y, z] = q.slice(1, -1).split(',').map(Number); return stairPlace({ x, y, z }); })))}`,
      `PC   guards out of their box: ${tally(rs.flatMap((r) => Object.keys(r.outOfBox)))}; steps out ${rs.reduce((a, r) => a + r.offSteps, 0)} of ${rs.reduce((a, r) => a + r.boxSteps, 0)}; the farthest ${Math.max(0, ...rs.flatMap((r) => Object.values(r.outOfBox))).toFixed(2)} m`,
      `PC   the heavy's farthest from his post: median ${med(rs.map((r) => r.heavyFar)).toFixed(1)}, most ${Math.max(...rs.map((r) => r.heavyFar)).toFixed(1)} m; the player over 13.9 m from it while he was up: ${rs.filter((r) => r.farS > 0).length} fights (most ${Math.max(...rs.map((r) => r.farS)).toFixed(1)} s), his blows on the heavy from there ${rs.reduce((a, r) => a + r.farHits, 0)} in ${rs.filter((r) => r.farHits > 0).length} fights`,
    ] : []),
    ...(rs.some((r) => Object.keys(r.away).length) ? [`PC   whites withdrawn: in ${rs.filter((r) => Object.keys(r.away).length).length} fights, longest at a stretch ${Math.max(...rs.flatMap((r) => Object.values(r.away))).toFixed(1)} s; over 30 s: ${rs.flatMap((r) => Object.entries(r.away).filter(([, t]) => t > 30).map(([id, t]) => `seed ${r.seed} ${id} ${t.toFixed(1)} s`)).join(', ') || 'none'}`] : ['PC   whites withdrawn: never']),
    ...(rs.some((r) => r.waited) ? [
      `PC   the reserve: waiting at first ${[0, 1, 2, 3].map((k) => [k, rs.filter((r) => r.waited === k).length]).filter(([, k]) => k).map(([k, m]) => `${k} in ${m} fights`).join(', ')} | stopped waiting because ${tally(rs.flatMap((r) => r.joins.map((j) => j.why)))} | the first to stop, s after the alarm: median ${med(rs.filter((r) => r.joins.length).map((r) => r.joins[0].t)).toFixed(1)}, soonest ${Math.min(...rs.filter((r) => r.joins.length).map((r) => r.joins[0].t)).toFixed(1)} | through the 4 m within 5 s in ${rs.filter((r) => r.joins.some((j) => j.why === 'he came within 4 m' && j.t <= 5)).length} fights | never stopped in ${rs.filter((r) => r.waited && !r.joins.length).length}`,
    ] : []),
    `PC   the first warning ${med(rs.map((r) => r.firstTell)).toFixed(1)} s after the start at the median, soonest ${Math.min(...rs.map((r) => (r.firstTell < 0 ? Infinity : r.firstTell))).toFixed(2)}; a warning in the first second in ${rs.filter((r) => r.firstTell >= 0 && r.firstTell <= 1).length} fights, a hit in ${rs.filter((r) => r.firstHit >= 0 && r.firstHit <= 1).length}`,
    ...(ENV.PC_LETGO === '1' ? [`PC   everyone let him go: ${rs.filter((r) => r.letGo.length).length} fights, outside the court ${rs.filter((r) => r.letGo.some((q) => q.out)).length}: ${rs.flatMap((r) => r.letGo.map((q) => `seed ${r.seed} ${q.at} at ${q.t.toFixed(1)} s${q.out ? ' OUTSIDE' : ''}`)).slice(0, 12).join('; ') || '—'}`] : []),
    `PC   reds on him at once (closing in, striking or throwing), the most in a fight: ${[0, 1, 2, 3, 4, 5].map((k) => [k, rs.filter((r) => r.onHim === k).length]).filter(([, k]) => k).map(([k, m]) => `${k} in ${m}`).join(', ')}; three or more for ${med(rs.map((r) => r.threeOnHim)).toFixed(1)} s at the median, ${Math.max(...rs.map((r) => r.threeOnHim)).toFixed(1)} s at most`,
    ...(['white', 'red'] as const).flatMap((k) => { const t = { n: 0, hit: 0, rolled: 0, inside: 0, rolledHit: 0, short: 0 }; for (const q of rs) for (const w of Object.keys(t) as (keyof typeof t)[]) t[w] += q.guard[k][w]; const pc = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(0)}%` : '-'); return t.n ? [`PC   ${k}s' blows ${t.n}: dodged (landed inside the roll's protection) ${t.inside} = ${pc(t.inside, t.n)}; missed him for any reason ${t.n - t.hit} = ${pc(t.n - t.hit, t.n)}; rolled ${t.rolled}, hit all the same ${t.rolledHit} = ${pc(t.rolledHit, t.rolled)}; not rolled ${t.n - t.rolled}, hit ${t.hit - t.rolledHit} = ${pc(t.hit - t.rolledHit, t.n - t.rolled)}; warnings that came to nothing ${t.short}`] : []; }),
    ...(rs.some((r) => r.portals) ? [`PC   portal strikes ${rs.reduce((a, r) => a + r.portals, 0)}: never answered ${rs.reduce((a, r) => a + r.unanswered, 0)}, of which hit him ${rs.reduce((a, r) => a + r.unansweredHit, 0)}`] : []),
    ...(rs.some((r) => r.why.length) ? [`PC   strikes that hit him: ${tally(rs.flatMap((r) => r.why))}`] : []),
    ...none.map((r) => `PC   NO RESULT seed ${r.seed}: ${r.end} at ${r.where}, hp ${r.left}, ${r.endAt.toFixed(0)} s; alive: ${r.alive || 'nobody'}`),
    `PC   per seed: ${rs.map((r) => `${r.seed}:${r.end === 'died' ? 'D' : r.end === 'cleared' ? '' : '?'}${r.lost}/${r.kills}k`).join(' ')}`,
  ].join('\n');
}

const on = ENV.MEASURE === '1' ? it : it.skip;
describe('the palace courts, fought by an average fighter (MEASURE=1)', () => {
  for (const variant of (ENV.PC_VAR ?? 'built').split(','))
  for (const key of (ENV.PC_COURT ?? 'drill,garden').split(','))
    for (const hp of (ENV.PC_HP ?? '7,4').split(',').map(Number))
      on(`${key} ${hp}/${hp} ${variant}`, { timeout: 7_200_000 }, () => {
        const c = COURTS[key], N = Number(ENV.PC_SEEDS ?? 20), from = Number(ENV.PC_FROM ?? 1), t0 = Date.now();
        const rs: Out[] = [];
        // (a court that has killed him 5 times by 40 fights has failed: the rest is not fought)
        const died = () => rs.filter((r) => r.end === 'died').length, stopAt = Number(ENV.PC_STOPAT ?? Infinity);
        while (rs.length < N && died() < stopAt && !(ENV.PC_FULL !== '1' && rs.length >= 40 && rs.filter((r) => r.end === 'died').length >= 5)) rs.push(run(c, from + rs.length, hp, VARIANTS[variant], ENV.PC_TRACE === '1'));
        console.log(row(c.name, `${c.name} [${variant}${ENV.PC_BOT ? `, player: ${ENV.PC_BOT}${ENV.PC_BOT === 'standard' ? ` (react ${STANDARD.react}, miss ${STANDARD.miss}, heavy +${STANDARD.heavyLate})` : ENV.PC_BOT === 'stretch' ? ` v3 ${ENV.PC_WHO}, no powers, no throws` : ''}` : ''}]`, hp, rs) + `\nPC   (${((Date.now() - t0) / 1000).toFixed(0)} s of machine time)`);
        expect(rs.length).toBeGreaterThan(0);
      });
});
