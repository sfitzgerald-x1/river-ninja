// STRETCHES (test-only; the Mechanics Lead, 2026-12-22): the unit the user's shrine rule makes — from one shrine, or a mini-boss's fall
// (now a save), to the next shrine, begun at full hearts, hearts carried from fight to fight. A death takes the world back to the last save
// (the user, 2026-12-22), so every attempt is INDEPENDENT: a fresh level, player and combat kit each time; nothing carries over, a stealth
// kill's and a finisher's heal included. THREE KITS (he starts with 4 hearts and 3 shurikens and FINDS
// more of each; hearts by kill count are gone; what lies on the stretch itself is in no kit). THE BARS (the Mechanics Lead, 22:41):
//   NOTHING found, the floor:                  the ORDINARY player at least 4 attempts of 10, the DECENT one at least 8
//   HALF found, the kit the bars are for:      ordinary 6 to 8 of 10 with 1 to 3 hearts left at the median; decent at least 9, his clean
//                                              attempt in at most 4 minutes
//   EVERYTHING he could have found by then:    reported, no bar (does it become a walk?)
//   start -> Sakura has one kit, 4 and 3, and the HALF bar.
// Grown from the summer coder's village test (villageFights.measure.test.ts, 2e294899) and the combat coder's fighter (combat/fighter.ts).
//
// THE GAME, as far as it is here: the real level (buildJourney(1)), the save applied the game's way (beaten forts open, their garrisons
// gone), the real player, enemies, gates and ink caches, the game's camera. No heart comes back by waiting
// (switched off below; one that comes back without a named cause stops the run). HE walks the game's main line (chainOf(chainOfLevel)), fights whoever has noticed him and is in his sight,
// and walks on when nobody is: he never looks for a fight. NOT here: a missed jump (the gap and the slot gorge are done by the walking
// bot's scripts).
//
// FROM OUTSIDE: a row file may set (globalThis as any).STRETCH_ROW (`Stretch` below) before it loads this one; STRETCH=row plays it. It can have
// a road of its own, groups dead at the start, and FIGHTS HE MUST WIN (`must`): he does not end the stretch while one of them lives, does not
// leave them, and turns back for them. One he can neither reach nor throw at for 60 s ends the attempt as `unreachable`: a failed attempt,
// printed apart from the deaths, and no failure of the test.
//
// On GitHub (on-demand.yml passes no settings) a row is a small file in stretchrows/ that sets these and loads this one.
// Run: STRETCH=empress|opening|king1|king2|row [ST_PLAYER=own|weak|decent|sdecent|sordinary (version 2)|sdecent1|sordinary1] [ST_KIT=half|nothing|all] [ST_N=40] [ST_FROM=1] [ST_MID=1 the shrine on the way heals and saves, 0 it is
//      not there] [ST_HABIT=0 the decent player throws at an archer as before the star rule] [ST_TRACE=1] npx vitest run --maxWorkers=1 --testTimeout=0 src/mechanics/phantom/stretches.bench.test.ts
import { describe, expect, it } from 'vitest';
import type { Actor, InputState, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import * as CAMERA from '../../core/camera';
import { GateController } from '../../core/gates';
import { scriptedInput } from '../../core/input';
import { rightFromYaw, Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { Pickups } from '../../game/pickups';
import { components } from '../../game/registry';
import { healAtShrine, ShrineTracker, shrinesOf } from '../../game/resume';
import { applySaveToLevel } from '../../game/runSave';
import { chainOfLevel } from '../../world/ascent/closure';
import { buildJourney, JOURNEY_PARTS } from '../../world/ascent/journey';
import { LEG3_GORGE } from '../../world/journey/leg3';
import { LEG3_SLOT } from '../../world/relief';
import { chainArc, chainAt, chainOf, type ChainPt } from '../../world/shrines';
import { decentBot, hintFor, withAbilities, withHeavyPlay, type BenchEvent, type BotSense } from '../combat/bench';
import { beforeBlow, everyStrike, fighterBot, GameEye, senseFor, viewOf, type EyeView } from '../combat/fighter';
import { DECENT, lagFrames, standardPlayer } from './standardPlayers.copy.testkit';
import { stretchPlayer } from './stretchPlayers.testkit';
import { stretchPlayerV2, unknown as unknownWarnings, VERSION, type WarningLog } from './stretchPlayersV2.testkit';
import { longJump, slotChain } from '../player/jumpkit';
import { HEALTH_RULES } from '../player/player';
import { underStarRule } from '../shared/starGuard';
import { COMBAT } from '../shared/tuning';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;

// NO HEART COMES BACK BY WAITING (the user, 2026-12-22: "only shrines, stealth kills, finishers and finds heal"): the game's switch is
// REWARD.regenByWaiting = false, which the player reads through HEALTH_RULES (copied from REWARD as the module loads: setting REWARD here
// would do nothing). A head without the switch: the wait before the first heart is made endless. Neither there: no run.
const RULES = HEALTH_RULES as unknown as Record<string, unknown>;
const NO_WAIT = 'regenByWaiting' in RULES ? 'off by regenByWaiting' : 'regenDelay' in RULES ? 'off by an endless regenDelay (this head has no regenByWaiting)' : null;
if (!NO_WAIT) throw new Error('hearts by waiting cannot be switched off on this head');
if ('regenByWaiting' in RULES) RULES.regenByWaiting = false;
else RULES.regenDelay = Infinity;

interface Stretch {
  title: string;
  /** a fort whose fall is the start, with the point he returns to after it (shrine-table.md, measured on seed 1, accepted by the Lead), a
   *  shrine, or the run's spawn */
  from: { fort?: number; at: readonly [x: number, y: number, z: number] } | { shrine: number } | 'spawn';
  to: number;
  /** a shrine on the way: ST_MID=1 heals him to full once and is where he resumes; 0: it is not there */
  mid?: number;
  groups: number[];
  /** hearts and shurikens, by what he has found so far */
  kits: Record<'nothing' | 'half' | 'all', readonly [hearts: number, shurikens: number]>;
  powers: string[];
  beaten: number[];
  // the rest: only a row from outside has these
  /** groups that are dead at the start */
  beatenGroups?: number[];
  /** the line he walks instead of the main chain */
  road?: { x: number; z: number }[];
  /** groups he must kill to the last before the stretch can end */
  must?: number[];
  /** groups he may walk past: only said in the output, he plays no differently */
  passable?: number[];
  /** called once, before the level is built */
  prepare?: () => void;
}
const STRETCHES: Record<string, Stretch> = {
  empress: { title: "Empress's exit -> Gorge shrine", from: { fort: 2, at: [-11, 30, 246] }, to: 15, mid: 13, groups: [230, 231, 233, 232], kits: { nothing: [4, 3], half: [5, 4], all: [6, 5] }, powers: ['berserk', 'fire'], beaten: [1, 2] },
  opening: { title: 'start -> Sakura shrine', from: 'spawn', to: 1, groups: [14, 300, 15, 16, 1], kits: { nothing: [4, 3], half: [4, 3], all: [4, 3] }, powers: [], beaten: [] },
  // (all found, the King's: 5 hearts only for one who did the Campfire, behind his fort, BEFORE him; it is planned, not walked yet. The two
  //  split at the Hamlet shrine on this main; at the River shrine once the summer maze is in)
  king1: { title: "King's exit -> Hamlet shrine", from: { fort: 1, at: [-42, 6, -114.5] }, to: 8, groups: [3, 4, 200, 201], kits: { nothing: [4, 3], half: [5, 3], all: [5, 4] }, powers: ['berserk'], beaten: [1] },
  king2: { title: 'Hamlet shrine -> Spur shrine', from: { shrine: 8 }, to: 10, groups: [202, 203], kits: { nothing: [4, 3], half: [5, 3], all: [5, 5] }, powers: ['berserk'], beaten: [1] },
};
const NAME = env.STRETCH ?? '';
const ROW = NAME === 'row';
if (ROW) {
  const row = (globalThis as B).STRETCH_ROW as Stretch | undefined;
  if (!row) throw new Error('STRETCH=row, but no STRETCH_ROW is set');
  STRETCHES.row = row;
}
const MID = env.ST_MID !== '0';
const KIT = (env.ST_KIT ?? 'half') as 'nothing' | 'half' | 'all';
if (!['nothing', 'half', 'all'].includes(KIT)) throw new Error(`no kit '${KIT}'`);

/** WHO PLAYS (a setting: the Lead's ordinary and decent players come as one frozen file). `lag`: frames his hands are late. */
interface Who { lag: (seed: number) => number; bot: Partial<Parameters<typeof fighterBot>[0]>; powers: boolean; make?: (o: Parameters<typeof standardPlayer>[1]) => Player; /** set: he keeps a log of the warnings */ version?: string }
interface Player { decide(s: BotSense): InputState | null; warnings?: WarningLog[] }
const PLAYERS: Record<string, Who> = {
  // NOT one of the Lead's two: the shared fighter's defaults (0.25 s to react, 1 strike in 5 missed), rolling before the blow of a long tell
  own: {
    lag: (seed) => seed % 4,
    powers: true,
    bot: { swords: withAbilities(withHeavyPlay(decentBot(hintFor()))), notice: (k) => (k.landsAt - k.shownAt > 0.7 ? beforeBlow(0.17)(k) : everyStrike(k)) },
  },
  // THE DECENT PLAYER, the palace bench's (7c6773c9, standardPlayers.testkit.ts): never throws, never uses a power, the heavy stroke or a
  // finisher, never answers an arrow. Not proven there yet: counted rows need ST_FROZEN=<the commit he is frozen at>
  decent: { lag: lagFrames, powers: true, bot: {}, make: (o) => standardPlayer(DECENT, o) },
  // THE TWO THE STRETCHES ARE JUDGED BY, version 2; and as they were before it
  sdecent: { lag: lagFrames, powers: true, bot: {}, make: (o) => stretchPlayerV2('decent', o), version: VERSION },
  sordinary: { lag: lagFrames, powers: true, bot: {}, make: (o) => stretchPlayerV2('ordinary', o), version: VERSION },
  sdecent1: { lag: lagFrames, powers: true, bot: {}, make: (o) => stretchPlayer('decent', o) },
  sordinary1: { lag: lagFrames, powers: true, bot: {}, make: (o) => stretchPlayer('ordinary', o) },
  // the control: he answers 1 strike in 10, half a second late, and has no powers
  weak: { lag: () => 6, powers: false, bot: { miss: 0.9, swords: decentBot(), notice: (k) => ({ at: k.shownAt + 0.5, way: 'in' }) } },
};
const WHO_NAME = env.ST_PLAYER ?? 'own';
const WHO = PLAYERS[WHO_NAME];
if (!WHO) throw new Error(`no player '${WHO_NAME}'`);
if (WHO.make && !env.ST_FROZEN && env.ST_TRACE !== '1') throw new Error(`'${WHO_NAME}' is not frozen yet: ST_FROZEN=<commit>`);

// STAR RULE, the Mechanics Lead 2026-12-23 10:53: struck by a star of his, an archer evades the next ones unless she is busy (shared/starGuard.ts).
/** THE HABIT, the decent player's (version 2) alone: once his first star has hit her he throws at her only into a warning of hers. */
const HABIT = WHO_NAME === 'sdecent' && env.ST_HABIT !== '0';
/** s after the first step of her warning before he throws into it, and the share of her warnings he misses (one roll each) */
const HABIT_AFTER = 0.25, HABIT_MISS = 0.2;
/** s after which a star that has neither hit her nor been evaded is lost */
const STAR_LOST = 2;
const STAR_BANDS = ['0 to 8', '8 to 16', '16 to 24'] as const; // m, as the bench measures its 24 m: in plan
/** `sparked`: it met her and did nothing, without an evasion: she did not see the thrower, or had no line to him (ArcherActor.turnsStar) */
interface StarCount { thrown: number; landed: number; evaded: number; sparked: number; lost: number; broken: number }
/** by STAR_BANDS: the throws he began while she was busy, and the others */
interface Stars { busy: StarCount[]; other: StarCount[] }
const noStars = (): StarCount[] => STAR_BANDS.map(() => ({ thrown: 0, landed: 0, evaded: 0, sparked: 0, lost: 0, broken: 0 }));
/** One throw of the bench's at her. `left`: the shuriken has left his hand. */
interface StarThrown { at: number; count: StarCount; left: boolean }
/** An archer under the rule. `busy`: after the last step; `struck`: his first star has hit her; `n`, `aborts`: her own counts of stars evaded and of
 *  draws a hit has broken, as last read. */
interface Watched { her: NonNullable<ReturnType<typeof underStarRule>>; busy: boolean; struck: boolean; warning: { at: number; missed: boolean } | null; n: number; aborts: number; thrown: StarThrown[] }
/** for the header line, from the archers that are there */
let starRule = 'no archer there to tell by';

let base: { L: Level; ch: ChainPt[]; gap: B } | null = null;
function journey(): { L: Level; ch: ChainPt[]; gap: B } {
  if (!base) {
    const row = ROW ? STRETCHES.row : null;
    row?.prepare?.();
    const L = buildJourney(1);
    base = { L, ch: row?.road ? roadOf(row, L) : chainOf(chainOfLevel(L) as { x: number; y: number; z: number }[]), gap: (JOURNEY_PARTS.get(L) as B)?.legs?.[0]?.checks?.gap ?? null };
  }
  return base;
}
/** OFF THE ROAD (repair of 2026-12-23): where he comes back to it: the place nearest to him with its HEIGHT counted double (a road that winds up a
 *  slope runs above itself), only between the jumps behind and before him; of places as near, the one nearest to where he was. `off`: how far he is
 *  from the road at `at`, aside and in height. */
function rejoin(ch: ChainPt[], p: { x: number; y: number; z: number }, at: number, lo: number, hi: number): { s: number; off: { d: number; y: number } } {
  const spots: { s: number; cost: number }[] = [];
  let off = { d: 0, y: 0 };
  for (let i = 0; i + 1 < ch.length; i++) {
    const a = ch[i], b = ch[i + 1], l = b.s - a.s || 1e-9;
    if (at >= a.s && at <= b.s) {
      const t = (at - a.s) / l;
      off = { d: Math.hypot(p.x - a.x - (b.x - a.x) * t, p.z - a.z - (b.z - a.z) * t), y: Math.abs(p.y - a.y - (b.y - a.y) * t) };
    }
    if (b.s < lo || a.s > hi) continue;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (l * l)));
    spots.push({ s: a.s + l * t, cost: Math.hypot(p.x - a.x - (b.x - a.x) * t, p.z - a.z - (b.z - a.z) * t, 2 * (p.y - a.y - (b.y - a.y) * t)) });
  }
  const least = Math.min(...spots.map((q) => q.cost));
  const best = spots.filter((q) => q.cost < least + 1).reduce<{ s: number } | null>((m, q) => (!m || Math.abs(q.s - at) < Math.abs(m.s - at) ? q : m), null);
  return { s: best?.s ?? at, off };
}
/** metres along the main line of the place on it nearest to p, looking only from `lo` to `hi` */
function along(ch: ChainPt[], p: { x: number; z: number }, lo = -Infinity, hi = Infinity): number {
  let best = Infinity, at = Math.max(0, lo);
  for (let i = 0; i + 1 < ch.length; i++) {
    const a = ch[i], b = ch[i + 1];
    if (b.s < lo || a.s > hi) continue;
    const l = b.s - a.s || 1e-9;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (l * l)));
    const d = Math.hypot(p.x - a.x - (b.x - a.x) * t, p.z - a.z - (b.z - a.z) * t);
    if (d < best) (best = d), (at = a.s + l * t);
  }
  return at;
}

/**
 * A row's own road as a chain, with a point at every corner and every metre. ITS HEIGHTS: the walk begins at the start's own height, which is
 * known, and goes from there to both ends metre by metre, each time looking down from 1.2 m above the last point. So a bridge or a roof over
 * the road is never seen (it is more than 1.2 m up), and a bridge the road goes over is not lost. 1.2 m a metre is steeper than he can walk. After
 * a ledge higher than that the line stays on the ground below; only the height at the start is used, and that one is right.
 */
const ROAD_LOOK = 1.2;
function roadOf(st: Stretch, L: Level): ChainPt[] {
  const flat = chainOf(st.road!.map((q) => ({ x: q.x, y: 0, z: q.z })));
  if (flat.length < 2) throw new Error('a road needs two points');
  const f = st.from, own = typeof f === 'object' && 'at' in f ? { x: f.at[0], y: f.at[1], z: f.at[2] } : null;
  const from = own ?? (typeof f === 'object' && 'shrine' in f ? L.checkpoints.find((c) => c.id === f.shrine && c.shrine)?.pos : L.spawns.player);
  if (!from) throw new Error('the start of the road is no shrine of this level');
  const ph = new PhysicsWorld(structuredClone(L)), s0 = along(flat, from), length = flat[flat.length - 1].s;
  const all = [...new Set([s0, ...flat.map((q) => q.s), ...Array.from({ length: Math.ceil(length) }, (_, k) => k)])].sort((a, b) => a - b);
  const heights = new Map<number, number>();
  const walk = (part: number[]) => {
    let y = from.y;
    for (const s of part) {
      const q = chainAt(flat, s);
      y = ph.groundHeight(q.x, q.z, y + ROAD_LOOK).y;
      heights.set(s, y);
    }
  };
  walk(all.filter((s) => s >= s0));
  walk(all.filter((s) => s < s0).reverse());
  return chainOf(all.map((s) => { const q = chainAt(flat, s); return { x: q.x, y: heights.get(s)!, z: q.z }; }));
}

interface Plan { s0: number; s1: number; before: number[] }
function planOf(st: Stretch): Plan {
  const { L, ch } = journey();
  const shrine = (id: number) => {
    const c = L.checkpoints.find((q) => q.id === id && q.shrine);
    if (!c) throw new Error(`no shrine ${id} on this level`);
    return along(ch, c.pos);
  };
  const s0 = st.from === 'spawn' ? along(ch, L.spawns.player) : 'shrine' in st.from ? shrine(st.from.shrine) : along(ch, { x: st.from.at[0], z: st.from.at[2] });
  const s1 = shrine(st.to);
  const mine = L.spawns.enemies.filter((e) => st.groups.includes(e.groupId as number));
  for (const g of st.groups) if (!mine.some((e) => e.groupId === g)) throw new Error(`no group ${g} on this level`);
  const dead = st.beatenGroups ?? [], must = st.must ?? [];
  for (const g of dead) if (st.groups.includes(g) || !L.spawns.enemies.some((e) => e.groupId === g)) throw new Error(`group ${g} cannot be dead at the start: it is on the stretch, or not on this level`);
  for (const g of must) if (!st.groups.includes(g) || st.passable?.includes(g)) throw new Error(`group ${g} must be won: it has to be in groups and not in passable`);
  if (!st.kits[KIT]) throw new Error(`the stretch has no kit '${KIT}'`);
  if (ROW && s1 <= s0) throw new Error(`the end lies before the start on this line (${s0.toFixed(0)} m, ${s1.toFixed(0)} m)`);
  // everybody of an earlier fight is dead; so are the beaten forts' garrisons (applySaveToLevel). On a road of its own "earlier" says nothing
  // (the level's other groups lie beside it): there only `beatenGroups` and the garrisons are
  const before = L.spawns.enemies.filter((e) => dead.includes(e.groupId as number) || (!st.road && !mine.includes(e) && along(ch, e.pos) < s0 + 1)).map((e) => e.id);
  return { s0, s1, before };
}

interface Try {
  end: 'arrived' | 'died' | 'stuck' | 'timeout' | 'unreachable';
  secs: number;
  left: number;
  max: number;
  /** by group: his hearts and the time as its first member noticed him; hearts it took; whether all its members fell, and how long after `at` */
  fights: Record<string, { hearts: number; at: number; lost: number; cleared: boolean; woke: boolean; lasted: number | null }>;
  /** the group that struck the last blow */
  killer: string | null;
  /** whom he gave up on, out of reach: how long he had tried (s in reach of her fire), and hearts lost meanwhile */
  gaveUp: { id: number; group: string; secs: number; lost: number }[];
  by: Record<string, number>;
  other: number;
  killed: number[];
  spent: number[];
  midAt: number | null;
  midHealed: number;
  healed: number;
  healedBy: Record<string, number>;
  falls: number;
  /** at those he had given up on, walking on: his throws, how many hit, and how many of these enemies fell (to anything of his) */
  past: { throws: number; hits: number; fell: number };
  /** STAR RULE, the Mechanics Lead 2026-12-23 10:53: what became of the bench's throws at archers under the rule (not those at one he must win) */
  stars: Stars;
  /** s he was held up on the road, the longest time without a break, and how often he had to find the road again */
  held: number;
  rejoined: number;
  powers: number;
  throws: number;
  finishers: number;
  s: number;
  where: string;
  farthest: number;
  /** `unreachable`: who, and where he stands */
  lost?: string;
  /** what the warnings did to him, by the enemy's class (version 2 only) */
  warned?: Record<string, Warned>;
}
/** `off`: of the answered, those whose enemy was outside the picture at the warning's first sign */
interface Warned { noticed: number; answered: number; off: number; dice: number; short: number }

/** Is the chest of one whose feet are at `p` outside the picture? (no margin; how far off, and walls between, do not count) */
function offScreen(v: EyeView, p: Vec3): boolean {
  const f = v.forward, r = rightFromYaw(v.yaw), u = { x: -r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y }; // (up = right x forward)
  const x = p.x - v.pos.x, y = p.y + 1 - v.pos.y, z = p.z - v.pos.z;
  const depth = x * f.x + y * f.y + z * f.z, tan = Math.tan((v.fov * Math.PI) / 360);
  return depth <= 0 || Math.abs(x * r.x + z * r.z) > depth * tan * v.aspect || Math.abs(x * u.x + y * u.y + z * u.z) > depth * tan;
}

function attempt(st: Stretch, plan: Plan, seed: number): Try {
  const J = journey(), ch = J.ch;
  const L = structuredClone(J.L);
  const [HEARTS, SHURIKENS] = st.kits[KIT];
  (COMBAT as B).shurikenMax = SHURIKENS; // (read live by the player's combat: before he is made, so that his hand starts full)
  const forts = L.forts.filter((f) => st.beaten.includes(f.id));
  applySaveToLevel(L, { beaten: forts.map((f) => ({ fortId: f.id, boss: (L.spawns.enemies.find((e) => e.id === (f as B).bossSpawnId) as B)?.boss })) as B, killed: [...plan.before], spent: [] });
  if (st.mid !== undefined && !MID) L.checkpoints = L.checkpoints.filter((c) => c.id !== st.mid);
  // who is there: the stretch's own, and whoever stands up to 60 m past its end; never a boss
  // (a road of its own may stop at the end shrine: past its last point the way straight on is counted)
  const tail = ch[ch.length - 1];
  const arcOf = (p: Vec3) => { const s = along(ch, p); return st.road && s > tail.s - 0.01 ? s + Math.hypot(p.x - tail.x, p.z - tail.z) : s; };
  L.spawns.enemies = L.spawns.enemies.filter((e) => e.kind !== 'shogun' && ((ROW && st.groups.includes(e.groupId as number)) || arcOf(e.pos) < plan.s1 + 60));
  const groupOf = new Map(L.spawns.enemies.map((e) => [e.id, e.groupId as number]));
  const ambush = new Set(L.spawns.enemies.filter((e) => (e as B).ambush).map((e) => e.id));
  // the fights he must win, and where their members are posted
  const must = new Set(st.must ?? []), posts = new Map<number, Vec3>(L.spawns.enemies.map((e) => [e.id, { ...e.pos }]));
  for (const g of must) if (![...groupOf.values()].includes(g)) throw new Error(`nobody of group ${g} is there to be fought (a boss, or a beaten fort's?)`);
  const probe = new PhysicsWorld(L);
  const s0 = plan.s0;
  const line = chainAt(ch, s0), own = typeof st.from === 'object' && 'at' in st.from ? st.from.at : null;
  const a0 = own ? { x: own[0], z: own[2], yaw: Math.atan2(chainAt(ch, s0 + 6).x - own[0], chainAt(ch, s0 + 6).z - own[2]) } : line;
  const yAt = (s: number) => { const k = ch.findIndex((q) => q.s >= s); return ch[k < 0 ? ch.length - 1 : k].y; };
  L.spawns.player = { x: a0.x, y: probe.groundHeight(a0.x, a0.z, (own ? own[1] : yAt(s0)) + 2).y + 0.02, z: a0.z };
  L.spawns.playerYaw = a0.yaw;

  const sim = new Sim(L, { activation: true });
  const gates = new GateController(sim);
  const player = components.createPlayer(sim, L) as B;
  if (WHO.powers) for (const p of st.powers) player.grantAbility(p);
  components.spawnSome(sim, L, L.spawns.enemies);
  const all = (sim.actors as Actor[]).filter((a) => a !== player);
  const eye = new GameEye(sim.physics, player, a0.yaw);
  // (the game's lens looks past slim trunks, #521: opt-in there, so here; GameEye calls the plain follow)
  const passes = (CAMERA as B).cameraPasses;
  if (passes) {
    const follow = eye.cam.follow.bind(eye.cam);
    (eye.cam as B).follow = (feet: Vec3, dt: number, ph: B, opts: B = {}) => follow(feet, dt, ph, { ...opts, passes });
  }
  const caches = Pickups.of(L);
  const shrines = new ShrineTracker(shrinesOf(L));
  // (a tracker gives each shrine once: with fights to win the end has one of its own, asked only when they are won)
  const lastShrine = new ShrineTracker(shrinesOf(L).filter((c) => c.id === st.to));
  const mineKilled = new Set<number>();
  /** whom he has given up on (the Lead, 2026-12-23 09:57: walking on, he may still throw at them) */
  const givenUp = new Set<number>();
  sim.events.on('hit', (e: B) => {
    if (e.attackerId !== player.id || !givenUp.has(e.targetId) || !(e.damage > 0)) return;
    if (e.kind === 'shuriken') o.past.hits++;
    if (e.killed) o.past.fell++;
  });
  const o: Try = { end: 'timeout', secs: 0, left: 0, max: 0, fights: {}, killer: null, gaveUp: [], by: {}, other: 0, killed: [], spent: [], midAt: null, midHealed: 0, healed: 0, healedBy: {}, falls: 0, past: { throws: 0, hits: 0, fell: 0 }, stars: { busy: noStars(), other: noStars() }, held: 0, rejoined: 0, powers: 0, throws: 0, finishers: 0, s: s0, where: '', farthest: 0 };
  let events: BenchEvent[] = [];
  let lastBy: string | null = null, hitNow = false;
  const nameOf = (id: number) => (groupOf.has(id) ? String(groupOf.get(id)) : '?');
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('hit', (e: B) => {
    if (e.killed && e.attackerId === player.id) {
      mineKilled.add(e.targetId);
    }
    if (e.targetId === player.id && (e.damage ?? 0) > 0) (lastBy = nameOf(e.attackerId)), (hitNow = true);
  });
  sim.events.on('finisher', (e: B) => { if (e.attackerId === player.id) o.finishers++; });
  sim.events.on('pickup', (e: B) => o.spent.push(e.id));
  sim.events.on('abilityUsed', (e: B) => { if (e.ownerId === player.id) o.powers++; });
  const gone = (a: Actor) => a.hp() <= 0;
  const members = new Map<string, Actor[]>();
  for (const a of all) members.set(nameOf(a.id), [...(members.get(nameOf(a.id)) ?? []), a]);
  const isMust = (a: Actor) => must.has(groupOf.get(a.id) ?? -1);
  /** who still lives of the fights he must win, or of one of them */
  const living = (g?: number): Actor[] => (must.size ? all.filter((a) => isMust(a) && (g === undefined || groupOf.get(a.id) === g) && !gone(a) && !a.gone?.()) : []);
  const awake = (a: Actor) => !gone(a) && (a as B).awareness() !== 'unaware';
  const dist = (a: { x: number; z: number }) => Math.hypot(a.x - player.pos.x, a.z - player.pos.z);
  const chest = (p: Vec3) => ({ x: p.x, y: p.y + 1.1, z: p.z });
  const sees = (a: Actor) => sim.physics.lineOfSight(chest(player.pos), chest(a.pos));
  let hp = 0, arrived = false;
  // STAR RULE, the Mechanics Lead 2026-12-23 10:53: the archers under the rule, whether he throws at one now, and what became of each throw
  const archers = new Map<number, Watched>();
  for (const a of all) {
    const her = underStarRule(a);
    if (her?.starGuard.cls === 'archer') archers.set(a.id, { her, busy: false, struck: false, warning: null, n: her.starGuard.n, aborts: (her as B).aborts.hit, thrown: [] });
  }
  if (L.spawns.enemies.some((e) => e.class === 'archer')) starRule = archers.size ? 'ON' : 'OFF';
  const habitDice = new Rng(seed * 5381 + 211); // (its own: one number a warning, whether he throws into it or not)
  let lastThrown: StarThrown | null = null;
  /** `rolling`: he is rolling on this step, and under the habit that goes first */
  const mayThrow = (a: Actor, rolling: boolean): boolean => {
    const w = HABIT ? archers.get(a.id) : undefined;
    if (!w || !w.struck) return true;
    return !rolling && w.busy && !!w.warning && !w.warning.missed && sim.time - w.warning.at >= HABIT_AFTER - 1e-9;
  };
  const noteThrow = (a: Actor) => {
    const w = archers.get(a.id);
    lastThrown = null;
    if (!w) return;
    const count = o.stars[w.busy ? 'busy' : 'other'][Math.min(STAR_BANDS.length - 1, Math.floor(dist(a.pos) / 8))];
    count.thrown++;
    w.thrown.push((lastThrown = { at: sim.time, count, left: false }));
  };
  /** the oldest of those that have left his hand */
  const settle = (w: Watched, fate: 'landed' | 'evaded' | 'sparked', broken = false) => {
    const k = w.thrown.findIndex((q) => q.left);
    if (k < 0) return; // (not one of these throws)
    const [q] = w.thrown.splice(k, 1);
    q.count[fate]++;
    if (broken) q.count.broken++;
  };
  sim.events.on('enemyTelegraph', (e: B) => {
    const w = archers.get(e.enemyId);
    if (w && e.duration > 0) w.warning = { at: sim.time, missed: habitDice.next() < HABIT_MISS };
  });
  sim.events.on('throw', (e: B) => {
    // (a press leaves his hand some 0.1 to 0.2 s later, and the next one comes 0.45 s after it: a later throw is not this one)
    if (e.ownerId === player.id && e.kind === 'shuriken' && lastThrown && sim.time - lastThrown.at < 0.44) (lastThrown.left = true), (lastThrown = null);
  });
  sim.events.on('hit', (e: B) => {
    const w = archers.get(e.targetId);
    if (!w) return;
    // (her own count goes up only if this hit found her in a draw: it is over, and no arrow of it can leave any more)
    const aborts = (w.her as B).aborts.hit as number, broken = aborts > w.aborts;
    w.aborts = aborts;
    if (e.attackerId !== player.id || e.kind !== 'shuriken') return;
    w.struck = true;
    settle(w, 'landed', broken);
  });
  // (told for an evaded star too, but then her count of evasions has just gone up: `watchArchers` settles that one)
  sim.events.on('deflect', (e: B) => {
    const w = archers.get(e.targetId);
    if (w && e.attackerId === player.id && e.kind === 'shuriken' && w.her.starGuard.n === w.n) settle(w, 'sparked');
  });
  const watchArchers = (c: SimContext) => {
    for (const w of archers.values()) {
      for (; w.n < w.her.starGuard.n; w.n++) settle(w, 'evaded');
      while (w.thrown.length && sim.time - w.thrown[0].at >= STAR_LOST) w.thrown.shift()!.count.lost++;
      w.busy = !!w.her.starBusy(c);
      if (!w.busy) w.warning = null;
    }
  };
  /** version 2: who was outside the picture, one set a step (step k begins at k * FIXED_DT) */
  const pictures: Set<number>[] = [];
  const raw = sim.step.bind(sim);
  // ONE STEP OF THE GAME: every driver goes through it, the jump scripts too
  (sim as B).step = (i: InputState | null, dt: number) => {
    events = [];
    hitNow = false;
    const c = raw(eye.see(i), dt);
    watchArchers(c);
    if (WHO.version) {
      const v = eye.view();
      pictures.push(new Set(all.filter((a) => offScreen(v, a.pos)).map((a) => a.id)));
    }
    gates.step();
    caches.step(player, sim.events);
    const now = player.hp();
    if (now < hp) {
      if (hitNow && lastBy) o.by[lastBy] = (o.by[lastBy] ?? 0) + hp - now;
      else o.other += hp - now; // (a fall, fire: nobody's blow)
      const f = hitNow && lastBy ? o.fights[lastBy] : null;
      if (f) f.lost += hp - now;
      if (now <= 0) o.killer = hitNow && lastBy ? lastBy : 'the ground';
    } else if (now > hp && hp > 0) {
      const why = events.find((e) => ['heal', 'pickup'].includes(e.type as string));
      if (!why) throw new Error(`a heart came back at ${sim.time.toFixed(1)} s with no cause: by waiting?`);
      const name = (why.type as string) === 'heal' ? String(why.p.source) : 'ink cache';
      o.healed += now - hp;
      o.healedBy[name] = (o.healedBy[name] ?? 0) + now - hp;
    }
    hp = now;
    for (const a of all) if (awake(a)) o.fights[nameOf(a.id)] ??= { hearts: now, at: +sim.time.toFixed(1), lost: 0, cleared: false, woke: true, lasted: null };
    for (const [g, f] of Object.entries(o.fights)) if (f.lasted === null && members.get(g)?.every(gone)) f.lasted = +(sim.time - f.at).toFixed(1);
    const him = { pos: player.pos, alive: player.alive(), grounded: player.view().grounded } as B;
    const cp = shrines.step(him, false);
    if (cp && cp.id === st.mid) {
      o.midAt = +sim.time.toFixed(1);
      o.midHealed = healAtShrine(player, sim.events as B); // (the game's own rule, #531)
      hp = player.hp();
    }
    if (must.size ? !living().length && lastShrine.step(him, false) : cp && cp.id === st.to) arrived = true;
    return c;
  };
  player.health.max = player.health.hp = HEARTS;
  for (let k = 0; k < 10; k++) sim.step(null as B, FIXED_DT);
  player.health.hp = player.health.max;
  hp = player.hp();
  if (player.maxHp() !== HEARTS || player.hud().shuriken !== SHURIKENS) throw new Error(`he starts with ${player.maxHp()} hearts and ${player.hud().shuriken} shurikens, not ${HEARTS} and ${SHURIKENS}`);

  const given = { eye, seed, physics: sim.physics, view: viewOf(all) };
  const bot: Player = WHO.make ? WHO.make({ ...given, heavies: new Set(all.filter((a) => (a as B).view().ninjaClass === 'heavy').map((a) => a.id)) }) : fighterBot({ ...given, ...WHO.bot });
  const lag = WHO.lag(seed);
  const queue: (InputState | null)[] = [];
  const say = (m: string) => { if (env.ST_TRACE === '1') console.log(`[trace] #${seed} ${sim.time.toFixed(1)} s, ${(o.s - plan.s0).toFixed(0)} m, ${player.hp()} hearts, (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}): ${m}`); };
  const go = (x: number, z: number, down: string[] = [], pressed: string[] = []) => scriptedInput(['forward', ...down] as B, pressed as B, [], Math.atan2(x - player.pos.x, z - player.pos.z));

  // THE TWO JUMPS of the main line, by the journey's walking bot (journeyWalk.test.ts)
  const E = LEG3_GORGE.faces.find((f) => f.side === LEG3_GORGE.entryFace)!.box, lip3 = LEG3_SLOT.deck.lip;
  const jumps: { name: string; s: number; run: Vec3; to: { x: number; z: number }; over: () => boolean; jump: () => void; done: boolean }[] = [];
  if (J.gap) {
    const G = J.gap, cx = (G.south.min.x + G.south.max.x) / 2;
    const run = { x: cx, y: G.south.max.y, z: G.south.max.z - 4 };
    jumps.push({ name: 'the gap', s: along(ch, run), run, to: { x: (G.north.min.x + G.north.max.x) / 2, z: G.north.min.z + 2 }, done: false, over: () => player.pos.z > G.north.min.z - 0.1 && player.pos.y > G.north.max.y - 1, jump: () => void longJump(sim, player, { target: { x: (G.north.min.x + G.north.max.x) / 2, z: G.north.min.z + 2 }, rise: 0, onto: 'solid' } as B) });
  }
  {
    const run = { x: E.min.x - 3.5, y: 0, z: lip3 - 6.5 };
    jumps.push({ name: 'the slot gorge', s: along(ch, run), run, to: { x: LEG3_SLOT.x, z: LEG3_SLOT.far.lip }, done: false, over: () => player.pos.z >= LEG3_SLOT.far.lip - 1.3 && player.view().grounded, jump: () => void slotChain(sim, player, { wall: { from: { x: E.min.x, z: lip3 - 2 }, to: { x: E.min.x, z: E.max.z } }, exchanges: 2 } as B) });
  }
  // (a road of its own has a jump only if it leads over it: within 4 m of where it begins, then of where it lands)
  const onLine = (j: (typeof jumps)[number]) => {
    const a = chainArc(ch, j.run.x, j.run.z), b = chainArc(ch, j.to.x, j.to.z);
    return a.d < 4 && b.d < 4 && b.s > a.s;
  };
  const mineJumps = jumps.filter((j) => j.s > s0 && j.s < plan.s1 && (!st.road || onLine(j)));

  const sawAt = new Map<number, number>(), leaveUntil = new Map<number, number>();
  let still = { x: player.pos.x, z: player.pos.z, t: 0 }, bestS = s0, bestAt = 0, throwAt = -9;
  const chases = new Map<number, { d: number; hp: number; t: number; mine: number; thrown: number }>(), left = new Map<number, number>(), leftAt = new Map<number, number>();
  let offSince: number | null = null, crawl = { s: s0, t: 0 };
  let lastFoe = -1;

  // THE FIGHTS HE MUST WIN (a stretch without any never comes in here). `fight`: the one he is at; `hopeAt`: when he last reached or threw at one
  // of them, or came nearer than ever to one, or farther along the line than ever
  let fight: number | null = null, hopeAt = 0, roadBest = s0;
  const nearestYet = new Map<number, number>(), tries = new Map<number, { d: number; t: number; seen: number }>(), looked = new Set<number>();
  let hunt: { id: number; since: number; away: number } | null = null, spot: { id: number; at: number; p: Vec3 | null } | null = null;
  const endAt = L.checkpoints.find((c) => c.id === st.to)!.pos;
  const lastPost = new Map([...must].map((g) => [g, Math.max(...[...posts].filter(([id]) => groupOf.get(id) === g).map(([, p]) => along(ch, p)))]));
  /** his sword can get at him */
  const inReach = (a: Actor) => dist(a.pos) < 3.5 && Math.abs(a.pos.y - player.pos.y) < 2 && sees(a);
  /** Does he go for one who has not noticed him? One of a fight he must win from 26 m, one in his way from 8 m; never one in hiding, unless he
   *  has come to look for him and stands before him. (A heavy who waits for an ambush stands in plain sight.) */
  const goesFor = (a: Actor) => {
    if (!isMust(a)) return dist(a.pos) < 8 && !ambush.has(a.id);
    const hides = ambush.has(a.id) && (a as B).view().ninjaClass !== 'heavy';
    return dist(a.pos) < (!hides ? 26 : fight === groupOf.get(a.id) ? 3.5 : 0);
  };
  /** along the line, either way, then straight; never back over a jump */
  const toward = (p: { x: number; z: number }): InputState | null => {
    const g = along(ch, p);
    if (Math.abs(g - o.s) < 3 || dist(p) < 6) return dist(p) > 1.5 ? go(p.x, p.z) : null;
    if (mineJumps.some((j) => (j.s - o.s) * (j.s - g) < 0)) return null;
    const t = chainAt(ch, g > o.s ? Math.min(g, o.s + 3.5) : Math.max(g, o.s - 3.5));
    return go(t.x, t.z);
  };
  /** Nobody of the fight in sight: the post of the nearest who lives; nobody seen there for 3 s, or not there after 30 s: the next one's. */
  const lookFor = (left: Actor[]): Vec3 => {
    const old = hunt;
    if (!old || !left.some((a) => a.id === old.id)) hunt = null;
    else {
      if (dist(posts.get(old.id)!) > 2) old.away = sim.time;
      if (sim.time - old.away > 3 || sim.time - old.since > 30) looked.add(old.id), (hunt = null);
    }
    if (!hunt) {
      if (left.every((a) => looked.has(a.id))) looked.clear();
      const next = left.filter((a) => !looked.has(a.id)).reduce((b, a) => (dist(posts.get(a.id)!) < dist(posts.get(b.id)!) ? a : b));
      hunt = { id: next.id, since: sim.time, away: sim.time };
    }
    return posts.get(hunt.id)!;
  };
  /** Out of the open: the place within 3.5 m that the fewest of the others see, he himself still in sight; null: where he stands. */
  const quietSpot = (e: Actor): Vec3 | null => {
    const others = all.filter((a) => a !== e && awake(a) && dist(a.pos) < 40), clear = (a: Vec3, b: Vec3) => sim.physics.lineOfSight(chest(a), chest(b));
    const seenBy = (p: Vec3) => others.filter((a) => clear(a.pos, p)).length;
    let best: Vec3 | null = null, n = seenBy(player.pos);
    for (let k = 0; k < 16 && n > 0; k++) {
      const r = k < 8 ? 2 : 3.5, x = player.pos.x + r * Math.sin((k * Math.PI) / 4), z = player.pos.z + r * Math.cos((k * Math.PI) / 4);
      const p = { x, y: sim.physics.groundHeight(x, z, player.pos.y + 1).y, z };
      if (Math.abs(p.y - player.pos.y) > 0.6 || sim.physics.waterAt(x, z) || !sim.physics.isFree({ min: { x: x - 0.4, y: p.y + 0.3, z: z - 0.4 }, max: { x: x + 0.4, y: p.y + 1.8, z: z + 0.4 } })) continue;
      if (!clear(player.pos, p) || !clear(p, e.pos)) continue;
      const m = seenBy(p);
      if (m < n) (best = p), (n = m);
    }
    return best;
  };
  /** One of a fight he must win is the nearest: as with any other for 3 s; then, out of reach, he does not leave him. */
  const stay = (e: Actor, foes: Actor[], s: BotSense, input: InputState | null): InputState | null => {
    const d = dist(e.pos), was = tries.get(e.id), now = sim.time;
    const k = !was || now - was.seen > 1 || d < was.d - 1 || inReach(e) ? { d, t: now, seen: now } : { ...was, seen: now };
    tries.set(e.id, k);
    // (a roll, a power and the run out of a fire's mark go first)
    if (now - k.t <= 3 || (input && (input.pressed.dodge || input.pressed.ability1 || input.pressed.ability2 || input.down.sprint))) return input;
    if (player.hud().shuriken > 0) {
      const at = foes.filter((a) => isMust(a) && sees(a) && dist(a.pos) < 24 && !a.view().untargetable).sort((a, b) => dist(a.pos) - dist(b.pos))[0];
      // (too far, or no clear throw: straight at him and along the line to him, 4 s each)
      if (!at) return (now - k.t) % 8 < 4 ? input : toward(e.pos);
      if (now - throwAt <= 0.45) return input;
      throwAt = hopeAt = now;
      o.throws++;
      return s.aim(chest(at.pos), [], ['throw']);
    }
    // none in his hand (one comes back every COMBAT.shurikenRegen s): he waits in sight of him
    if (!spot || spot.id !== e.id || now - spot.at > 5) spot = { id: e.id, at: now, p: quietSpot(e) };
    return spot.p && dist(spot.p) > 0.6 ? go(spot.p.x, spot.p.z) : s.aim(chest(e.pos));
  };

  while (sim.time < 420) {
    if (!player.alive()) { o.end = 'died'; break; }
    if (arrived) { o.end = 'arrived'; break; }
    for (const a of all) if (!gone(a) && sees(a)) sawAt.set(a.id, sim.time);
    // whom he fights: one who has noticed him, in his sight within the last second and near; or one in his way (never one in hiding)
    const foes = all.filter((a) => !gone(a) && sim.time - (sawAt.get(a.id) ?? -9) < 1 && (leaveUntil.get(a.id) ?? -1) < sim.time && (awake(a) ? dist(a.pos) < 26 : goesFor(a)));
    const near = foes.reduce<Actor | null>((b, a) => (!b || dist(a.pos) < dist(b.pos) ? a : b), null);
    const s = senseFor(sim, player, foes, events);
    let input = bot.decide(s);
    // (repair: a roll he has decided on is his, also when nobody is left whom he fights: an archer he has given up on still shoots)
    const rolls = !!input?.pressed.dodge;
    if (near) {
      if (near.id !== lastFoe) { lastFoe = near.id; say(`fights ${near.id} of ${nameOf(near.id)} at ${dist(near.pos).toFixed(0)} m`); }
    }
    if (near && isMust(near)) input = stay(near, foes, s, input);
    else if (near) {
      // (each enemy has a clock of its own: two archers up on one wall, now the one nearest and now the other, must not start it again. It starts
      //  again when he comes a metre nearer than ever, has him in his sword's reach, or has hurt him; standing right under him is none of these)
      const d = dist(near.pos), hp = near.hp(), c = chases.get(near.id);
      if (!c) chases.set(near.id, { d, hp, t: sim.time, mine: player.hp(), thrown: 0 });
      else if (d < c.d - 1 || hp < c.hp - 1e-6 || inReach(near)) chases.set(near.id, { d: Math.min(c.d, d), hp, t: sim.time, mine: player.hp(), thrown: 0 });
      const blocked = sim.time - chases.get(near.id)!.t;
      if (blocked > 3) {
        // he cannot get to him (up on something, across something): he throws, and after 10 s leaves him and walks on; the second time for good
        if (sees(near) && d < 24 && sim.time - throwAt > 0.45 && player.hud().shuriken > 0 && mayThrow(near, rolls)) (throwAt = sim.time), o.throws++, noteThrow(near), chases.get(near.id)!.thrown++, (input = s.aim(chest(near.pos), [], ['throw']));
        // (cure of 2026-12-23: under a roof or a wall he may see her for moments, and its edge still catches what he throws. Two throws at one who
        //  stands above him that have not hit - a hit starts the clock and the count again - or nothing to throw: he does not stand there, he walks on)
        const above = near.pos.y - player.pos.y > 2, c2 = chases.get(near.id)!;
        if (blocked > 10 || (above && sim.time - throwAt > 0.4 && (c2.thrown >= 2 || player.hud().shuriken <= 0))) {
          const again = (left.get(near.id) ?? 0) + 1;
          left.set(near.id, again);
          leftAt.set(near.id, o.s);
          givenUp.add(near.id);
          leaveUntil.set(near.id, again > 1 ? Infinity : sim.time + 15);
          o.gaveUp.push({ id: near.id, group: String(nameOf(near.id)), secs: +blocked.toFixed(1), lost: chases.get(near.id)!.mine - player.hp() });
          chases.delete(near.id);
          say(`leaves ${near.id} of ${nameOf(near.id)}: out of reach${again > 1 ? ', for good' : ''}`);
        }
      }
    }
    o.s = along(ch, player.pos, o.s - 30, o.s + 30);
    if (!foes.length && fight === null && player.view().grounded) {
      const lo = Math.max(s0, ...mineJumps.filter((q) => q.done).map((q) => q.s)), hi = Math.min(plan.s1, ...mineJumps.filter((q) => !q.done).map((q) => q.s));
      const back = rejoin(ch, player.pos, o.s, lo, hi);
      if (back.off.d <= 4 && back.off.y <= 1.5) offSince = null;
      else if (sim.time - (offSince ??= sim.time) > 0.5 && Math.abs(back.s - o.s) > 3 && o.rejoined < 8) {
        say(`off the road by ${back.off.d.toFixed(1)} m, ${back.off.y.toFixed(1)} m in height: comes back to it at ${(back.s - plan.s0).toFixed(0)} m`);
        (o.s = bestS = back.s), (bestAt = sim.time), o.rejoined++, (offSince = null);
      }
    } else offSince = null;
    // (repair: he does not turn back for one he gave up on and has walked past)
    for (const [id, at] of leftAt) if (o.s > at + 10 && leaveUntil.get(id) !== Infinity) leaveUntil.set(id, Infinity), say(`is past ${id}: does not turn back`);
    const j = mineJumps.find((q) => !q.done && o.s > q.s - 14);
    if (must.size) {
      if (fight !== null && !living(fight).length) {
        say(`has won fight ${fight}`);
        fight = null;
        (bestS = o.s), (bestAt = sim.time);
      }
      if (fight === null) {
        // it begins as he goes for one of them; or he is 12 m past the last post, or at the road's end, or before a jump he could not come back over
        const met = foes.find(isMust);
        const g = met ? groupOf.get(met.id) : [...must].find((q) => living(q).length > 0 && (o.s > lastPost.get(q)! + 12 || o.s > plan.s1 - 2 || (j !== undefined && lastPost.get(q)! < j.s)));
        if (g !== undefined) {
          fight = g;
          hopeAt = sim.time;
          hunt = null;
          looked.clear();
          say(met ? `is at fight ${g}, which he must win` : `turns back for fight ${g}`);
        }
      }
      if (fight !== null) {
        if (o.s > roadBest + 1) (roadBest = o.s), (hopeAt = sim.time);
        for (const a of living()) {
          const d = dist(a.pos);
          if (d < (nearestYet.get(a.id) ?? Infinity) - 1) nearestYet.set(a.id, d), (hopeAt = sim.time);
          if (inReach(a)) hopeAt = sim.time;
        }
        if (sim.time - hopeAt > 60) {
          const a = living(fight).reduce((b, q) => (dist(q.pos) < dist(b.pos) ? q : b));
          o.lost = `enemy ${a.id} of ${fight} (${(a as B).view().ninjaClass ?? 'blade'}) at (${a.pos.x.toFixed(1)}, ${a.pos.y.toFixed(1)}, ${a.pos.z.toFixed(1)})`;
          o.end = 'unreachable';
          break;
        }
      }
    }
    // (held up: nobody to fight and not 5 m farther along the road, however much he hops about; a run takes 0.6 s for them)
    if (foes.length || fight !== null || Math.abs(o.s - crawl.s) > 5) crawl = { s: o.s, t: sim.time };
    o.held = Math.max(o.held, +(sim.time - crawl.t).toFixed(1));
    if (!foes.length && !rolls) {
      // where he has to go other than on: to who is left of a fight he must win; and, those won, to an end he has already come to
      const goal = fight !== null ? lookFor(living(fight)) : must.size && !living().length && o.s > plan.s1 - 3 ? endAt : null;
      if (goal && !mineJumps.some((q) => !q.done && q.s < along(ch, goal))) input = toward(goal);
      else if (j) {
        if (j.over()) { j.done = true; continue; }
        if (dist(j.run) > 0.9) input = go(j.run.x, j.run.z);
        else if (all.some((a) => awake(a) && dist(a.pos) < 20 && (leaveUntil.get(a.id) ?? -1) < sim.time && !(isMust(a) && along(ch, posts.get(a.id)!) > j.s))) input = null; // (somebody is still after him: he waits for him)
        else {
          for (let k = 0; k < 12; k++) sim.step(null as B, FIXED_DT);
          j.jump();
          for (let k = 0; k < 30 && player.alive(); k++) sim.step(null as B, FIXED_DT);
          queue.length = 0;
          j.done = j.over();
          say(`${j.name}: ${j.done ? 'across' : 'FELL'}`);
          if (!j.done && ++o.falls > 6) { o.end = 'stuck'; break; }
          o.s = along(ch, player.pos);
          bestAt = sim.time;
          continue;
        }
      } else {
        const t = chainAt(ch, o.s + 3.5);
        input = go(t.x, t.z);
      }
    }
    // WALKING ON, HE THROWS AT ONE HE HAS GIVEN UP ON (the Lead, 2026-12-23 09:57): seen, within 24 m, a shuriken in hand; he neither stops nor goes back
    if (!foes.length && !rolls && fight === null && input && givenUp.size && player.hud().shuriken > 0 && sim.time - throwAt > 0.45) {
      const at = all.filter((a) => givenUp.has(a.id) && awake(a) && dist(a.pos) < 24 && !a.view().untargetable && sees(a) && mayThrow(a, rolls)).sort((a, b) => dist(a.pos) - dist(b.pos))[0];
      if (at) (throwAt = sim.time), o.throws++, o.past.throws++, noteThrow(at), (input = s.aim(chest(at.pos), [], ['throw']));
    }
    // held up by something low: he hops, then tries to one side and the other
    if (Math.hypot(player.pos.x - still.x, player.pos.z - still.z) > 0.8 || foes.length) still = { x: player.pos.x, z: player.pos.z, t: sim.time };
    else if (sim.time - still.t > 1 && input && !rolls && input.move.y > 0) {
      const k = Math.floor((sim.time - still.t) / 0.25), side = Math.floor(k / 12) % 3;
      input = { ...input, down: { ...input.down, jump: true }, pressed: { ...input.pressed, ...(k % 3 === 0 ? { jump: true } : {}) }, move: { x: side === 1 ? 0.7 : side === 2 ? -0.7 : 0, y: 1 } } as InputState;
      if (k === 4) say('held up');
    }
    queue.push(input);
    sim.step((queue.length > lag ? queue.shift()! : null) as B, FIXED_DT);
    if (o.s > bestS + 2 || foes.length || fight !== null) (bestS = Math.max(bestS, o.s)), (bestAt = sim.time);
    if (sim.time - bestAt > 40) { o.end = 'stuck'; break; }
  }
  if (!player.alive()) o.end = 'died';
  o.secs = +sim.time.toFixed(1);
  o.left = Math.max(0, player.hp());
  o.max = player.maxHp();
  o.killed = [...mineKilled];
  for (const g of new Set(groupOf.values())) {
    const f = o.fights[g], m = all.filter((a) => groupOf.get(a.id) === g);
    if (f) f.cleared = m.every(gone);
  }
  o.s = +(o.s - plan.s0).toFixed(0);
  o.where = `(${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)})`;
  o.farthest = +eye.farthest.toFixed(2);
  if (bot.warnings) {
    o.warned = {};
    for (const w of bot.warnings) {
      const c = (o.warned[w.cls] ??= { noticed: 0, answered: 0, off: 0, dice: 0, short: 0 });
      c.noticed++;
      if (w.fate === 'missed by the dice') c.dice++;
      if (w.fate === 'too short') c.short++;
      if (w.askedAt === null) continue;
      c.answered++;
      const picture = pictures[Math.round(w.shownAt / FIXED_DT)];
      if (!picture) throw new Error(`no picture of the step at ${w.shownAt.toFixed(2)} s`);
      if (picture.has(w.id)) c.off++;
    }
  }
  return o;
}

/** the charged circle: 20 to 30 damage by the user's decision (was 22 to 40). The Lead: real rows only on a head that has it (a trial may run) */
const CIRCLE = (COMBAT as B).spin as { damageMin: number; damageMax: number };
if (env.STRETCH && env.ST_TRACE !== '1' && !(CIRCLE.damageMin === 20 && CIRCLE.damageMax === 30)) throw new Error(`the charged circle does ${CIRCLE.damageMin} to ${CIRCLE.damageMax} on this head, not 20 to 30`);
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const st = STRETCHES[NAME];
describe('stretches between shrines, measured', () => {
  (st ? it : it.skip)(`THE STRETCH ${NAME}`, () => {
    const n = Number(env.ST_N ?? 40), from = Number(env.ST_FROM ?? 1);
    const plan = planOf(st);
    const fs = (globalThis as B).process.getBuiltinModule('fs');
    const first: Try[] = [];
    for (let seed = from; seed < from + n; seed++) {
      const r = attempt(st, plan, seed);
      first.push(r);
      console.log(`[stretch run] ${JSON.stringify({ stretch: NAME, player: WHO_NAME, kit: KIT, mid: MID, seed, end: r.end, secs: r.secs, left: r.left, fights: r.fights, killer: r.killer, kills: r.killed.filter((id) => id < 10_000).length, gaveUp: r.gaveUp, past: r.past, stars: r.stars, held: r.held, rejoined: r.rejoined, by: r.by, other: r.other, healedBy: r.healedBy, midAt: r.midAt, midHealed: r.midHealed, falls: r.falls, powers: r.powers, throws: r.throws, finishers: r.finishers, s: r.s, where: r.where, farthest: r.farthest, lost: r.lost, warned: r.warned })}`);
      if (env.ST_LOG) fs.appendFileSync(env.ST_LOG, JSON.stringify({ stretch: NAME, player: WHO_NAME, kit: KIT, mid: MID, seed, ...r }) + '\n');
    }
    const won = first.filter((r) => r.end === 'arrived'), times = won.map((r) => r.secs).sort((a, b) => a - b);
    const midName = st.mid === undefined ? '' : MID ? ` | shrine ${st.mid} on the way heals him once` : ` | WITHOUT shrine ${st.mid}`;
    const lineName = st.road ? ' on a road of its own' : '', odd = unknownWarnings.size ? ' | UNKNOWN WARNINGS' : '';
    console.log(`[stretch] ${NAME}: ${st.title}, ${(plan.s1 - plan.s0).toFixed(0)} m${lineName}${midName} | commit ${env.ST_COMMIT ?? env.SHA ?? '?'} (main ${env.ST_BASE ?? '?'} + this bench) | camera: the game's${(CAMERA as B).cameraPasses ? ' with #521' : ' before #521'}, farthest ${Math.max(...first.map((r) => r.farthest)).toFixed(1)} m | hearts by waiting: ${NO_WAIT} | every attempt from a fresh level | kit '${KIT} found': ${st.kits[KIT][0]} hearts, ${st.kits[KIT][1]} shurikens (set here), none by kill count | charged circle ${CIRCLE.damageMin}-${CIRCLE.damageMax} | powers ${WHO.powers && st.powers.length ? st.powers.join(', ') : 'none'} | player '${WHO_NAME}'${WHO.version ? ` (${WHO.version})` : ''}${WHO.make ? `, frozen at ${env.ST_FROZEN ?? 'NOTHING YET'}` : ''} | star rule for archers in this build: ${starRule} | ${HABIT ? 'with' : 'WITHOUT'} the habit of throwing at an archer he has struck only into her warning${odd}`);
    const gave = first.flatMap((r) => r.gaveUp);
    if (gave.length) console.log(`[stretch]   GAVE UP on enemies out of his reach (the bench's rule: after 10 s, or at once after two throws that miss one who stands above him; the second time, or once he is past, for good): ${[...new Set(gave.map((g) => g.id))].map((id) => { const q = gave.filter((g) => g.id === id); return `${id} of ${q[0].group}: in ${first.filter((r) => r.gaveUp.some((g) => g.id === id)).length} of ${n} attempts, ${(q.reduce((a, g) => a + g.secs, 0) / n).toFixed(1)} s an attempt within her fire, ${q.reduce((a, g) => a + g.lost, 0)} hearts lost meanwhile in all`; }).join('; ')}`);
    if (odd) console.log(`[stretch]   UNKNOWN WARNINGS, answered like a bandit's swing: ${[...unknownWarnings].join(', ')}`);
    console.log(`[stretch] attempts that succeed ${won.length} of ${n} (${((100 * won.length) / n).toFixed(0)}%) | hearts left in those: median ${med(won.map((r) => r.left))}, worst ${won.length ? Math.min(...won.map((r) => r.left)) : '-'} (of ${[...new Set(first.map((r) => r.max))].join('/')}) | ended ${['died', 'stuck', 'timeout'].map((e) => `${e} ${first.filter((r) => r.end === e).length}`).join(', ')}${st.must?.length ? `; apart from these, unreachable ${first.filter((r) => r.end === 'unreachable').length}` : ''} | time of those that succeed: median ${med(times).toFixed(0)} s, slowest ${times.length ? times[times.length - 1].toFixed(0) : '-'} s, over 4 minutes ${times.filter((t) => t > 240).length}`);
    console.log(`[stretch]   every success, s: ${times.map((t) => t.toFixed(0)).join(' ')}`);
    if (st.mid !== undefined && MID) console.log(`[stretch]   reached shrine ${st.mid} ${first.filter((r) => r.midAt !== null).length} of ${n}, and from it the end ${won.filter((r) => r.midAt !== null).length} of those`);
    console.log(`[stretch]   used, median an attempt: powers ${med(first.map((r) => r.powers))}, shurikens ${med(first.map((r) => r.throws))}, finishers ${med(first.map((r) => r.finishers))} | never: ${WHO.version ? 'Phase in a fight, the charged circle, a stealth kill, a retreat, hiding, a throw at anyone farther than 24 m (their habit, whatever the shuriken reaches)' : WHO.make ? 'Phase in a fight, the heavy stroke, the charged circle, a stealth kill, a retreat, hiding, answering an arrow' : 'see PLAYERS'}`);
    if (WHO.version) {
      const total: Record<string, Warned> = {}, sum: Warned = { noticed: 0, answered: 0, off: 0, dice: 0, short: 0 };
      for (const r of first) for (const [c, w] of Object.entries(r.warned ?? {})) {
        const t = (total[c] ??= { noticed: 0, answered: 0, off: 0, dice: 0, short: 0 });
        for (const k of ['noticed', 'answered', 'off', 'dice', 'short'] as const) (t[k] += w[k]), (sum[k] += w[k]);
      }
      const share = (w: Warned) => `answered ${w.answered}, of them off the screen ${w.off} (${w.answered ? ((100 * w.off) / w.answered).toFixed(0) : 0}%)`;
      const classes = Object.entries(total).sort(([a], [b]) => a.localeCompare(b));
      console.log(`[stretch]   enemy outside the picture at the first sign: ${classes.map(([c, w]) => `${c}: ${share(w)}`).join('; ') || 'no warnings'} | all: ${share(sum)}${sum.off > 0.2 * sum.answered ? ' | OPTIMISTIC ROW' : ''}`);
      console.log(`[stretch]   warnings by class: ${classes.map(([c, w]) => `${c}: noticed ${w.noticed}, answered ${w.answered}, lost to the dice ${w.dice}, too short ${w.short}`).join('; ') || 'none'}`);
    } else console.log(`[stretch]   enemy outside the picture at the first sign: not kept for player '${WHO_NAME}' (version 2 only)`);
    for (const g of st.groups) {
      const f = first.map((r) => r.fights[g]).filter(Boolean);
      const lasted = f.map((q) => q.lasted).filter((q): q is number => q !== null);
      console.log(`[stretch]   fight ${g}${st.must?.includes(g) ? ' (must be won)' : st.passable?.includes(g) ? ' (may be passed)' : ''}: noticed him in ${f.length} of ${n}; hearts as it began median ${med(f.map((q) => q.hearts))} (least ${f.length ? Math.min(...f.map((q) => q.hearts)) : '-'}); it took ${med(f.map((q) => q.lost))} (most ${f.length ? Math.max(...f.map((q) => q.lost)) : '-'}); walked past (never noticed him) ${first.filter((r) => r.end === 'arrived' && !r.fights[g]).length}, left alive ${first.filter((r) => r.end === 'arrived' && r.fights[g] && !r.fights[g].cleared).length}; deaths here ${first.filter((r) => r.killer === String(g)).length}; from the first notice to its last one's death ${med(lasted).toFixed(0)} s at the median (${lasted.length} fought to the end)`);
    }
    const others = first.flatMap((r) => Object.keys(r.fights).filter((g) => !st.groups.includes(+g)));
    console.log(`[stretch]   THROWN AT those he had given up on, walking on (within 24 m): throws ${first.reduce((a, r) => a + r.past.throws, 0)}, hits ${first.reduce((a, r) => a + r.past.hits, 0)}, of these enemies fell ${first.reduce((a, r) => a + r.past.fell, 0)}`);
    // STAR RULE, the Mechanics Lead 2026-12-23 10:53
    for (const [b, band] of STAR_BANDS.entries()) {
      const tell = (k: keyof Stars) => {
        const sum = (f: keyof StarCount) => first.reduce((a, r) => a + r.stars[k][b][f], 0);
        const open = sum('thrown') - sum('landed') - sum('evaded') - sum('sparked') - sum('lost'); // (the attempt ended before the star did)
        return `${sum('thrown')} thrown, ${sum('landed')} landed, ${sum('evaded')} evaded, ${sum('sparked')} only sparked, ${sum('lost')} lost${open ? `, ${open} still open as the attempt ended` : ''}, ${sum('broken')} draws broken`;
      };
      console.log(`[stretch]   STARS AT ARCHERS ${band} m: while she was busy ${tell('busy')} | otherwise ${tell('other')}`);
    }
    console.log(`[stretch]   HELD UP on the road for more than 5 s: in ${first.filter((r) => r.held > 5).length} of ${first.length} attempts (longest ${Math.max(0, ...first.map((r) => r.held))} s; seeds ${first.flatMap((r, i) => (r.held > 5 ? [from + i] : [])).join(' ') || 'none'}) | found the road again: ${first.reduce((a, r) => a + r.rejoined, 0)} times | bench repaired 2026-12-23`);
    console.log(`[stretch]   others woken: ${others.length ? [...new Set(others)].map((g) => `${g} (${others.filter((q) => q === g).length})`).join(', ') : 'nobody'}; hearts lost to no blow ${first.reduce((a, r) => a + r.other, 0)}, deaths to it ${first.filter((r) => r.killer === 'the ground').length}; healed on the way ${first.reduce((a, r) => a + r.healed, 0)} (${['finisher', 'assassination', 'ink cache'].map((k) => `${k} ${first.reduce((a, r) => a + (r.healedBy[k] ?? 0), 0)}`).join(', ')}), at the shrine ${first.reduce((a, r) => a + r.midHealed, 0)}; falls ${first.reduce((a, r) => a + r.falls, 0)}`);
    for (const [k, r] of first.entries()) if (r.end === 'stuck' || r.end === 'timeout') console.log(`[stretch]   #${from + k} ${r.end.toUpperCase()} after ${r.secs} s, ${r.s} m on, at ${r.where}`);
    for (const [k, r] of first.entries()) if (r.end === 'unreachable') console.log(`[stretch]   #${from + k} UNREACHABLE after ${r.secs} s, ${r.s} m on: ${r.lost}, he at ${r.where}`);
    // THE BENCH's own guards: a run that ends stuck is no result, and he had the hearts he should
    expect(first.filter((r) => r.end === 'stuck' || r.end === 'timeout').length, 'runs that ended stuck').toBe(0);
    expect(first.length).toBe(n);
  }, 18_000_000);
});
