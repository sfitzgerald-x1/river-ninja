// The battles of a level (shared/battle.ts), run by the game: one step() per sim step. It keeps each attempt's clock and says which
// group is to start over and which battle is won; taking the members out and spawning them fresh is the game's (then forgetSquad).
import { BODY_SIZE, type Actor, type AnimState, type Battle, type BattleView, type Level, type SimContext } from '../../core/contract';
import { boxCenter, boxContains, distXZ, forwardFromYaw, yawOf, type Box3, type Vec3 } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { isArcher } from '../archer';
import { bowFanPlace } from '../archer/bowFanPlace';
import { bowInside, fanRun, footPlace, forgetFan, spread, tideFan } from './tideFan';
import { TideChain } from './tides';
import { DrillYard } from './drillYard';
import { passes, spots } from './tidePlaces';
import { helps, nearestExits, returnFeet } from './regroup';
import { isPhantom, PHANTOM_AI } from '../phantom';
import { battleOf, companiesOf, edgeBetween, setBridgeFight, groundParts, inPassage, onActiveGround, onGround, setActiveActGround, setArrivedInAct, setBattleAsleep, setBattleWon, setCompanyFallen, setCompanyWaits, setGroundPartOff, setGathering, setStandsBy, setYardAlarm, tellAcrossYard, standsBy, struckStandingBy, type BattleCompany, type BattlePassageV2, type GardenActV2, type GardenBattleV2 } from '../shared/battle';
import type { HitResultEx } from '../shared/damage';
import { isBossActor } from '../shared/enemy';
import { arriveOnCap } from '../shared/kinematics';
import { inPicture, isPhased } from '../shared/perception';
import { TURN, type SharedTurn } from '../shared/turn';
import { isSorcerer } from '../sorcerer';
import { isWisp, WispCoven, type Escort } from '../wisp';
import { AheadOfBattle, type AheadAct } from './aheadOfBattle';
import { cutOffFor, setCutOff } from './cutOff';
import { isNinja, NINJA_AI } from './ninja';
import { slashReach } from './tactics';
import { squadFor } from './squad';
// (imported by its own path, not through ./index: the other classes import that)
export { cutOffFor };

export const BATTLE = {
  /** s a far warning can hold the blades off a hanging or climbing player after it closes. */
  farGraceSec: 3,
  /** s outside its ground, added up over one attempt (stepping back in gives none of it back), after which it is as it was. */
  outside: 10,
  /** s between periodic group-notices to living members while a battle is fought and the player is on its ground (Lead 3ebb64ba). */
  tellSec: 1,
  /** (passage) default free s at the start of each visit to an outside passage box (e.g. pagoda lower room & stair; Lead 1c60b269). */
  passageGrace: 2.5,
  /** s after a boss's fight is over before the battles wake. */
  wakeAfter: 3,
  /** s from the blow, or the other's fall, that makes one who stands by join to the first thing he may begin. */
  joinAfter: 0.5,
  /** s a member may be gone without having fallen before the attempt starts over (the game then brings all of them back). */
  missing: 3,
  /** One from outside who fights on its ground keeps it from waking after a boss's fight: `s` at the longest, and only within `dy` m of the player's height. */
  visitor: { s: 60, dy: 4 },
} as const;

/** THE GARDEN (the Mechanics Lead's garden-battle.md, 3db3147e, 1, 2, 3 and 5): a battle in acts. Each act is a keeper with his mixed company, and as he falls it breaks. */
export const GARDEN = {
  /** archers on the tower, who shoot through every act until they are killed (members from the first step, in no act's company) */
  towerArchers: 3,
  /** Act 1, which has no keeper: reds down the walls */
  act1WaveSize: 4,
  /** Act 2 opens with so many of act 1's left, or this many s after act 1 opened. */
  act2AtReds: 1,
  act1FallbackSec: 40,
  /** Who comes with each keeper. (For whoever writes the level and the game; the runner counts ids, not classes. Act 4's wisps are the coven's.) */
  act2: { bandits: 4, lieutenants: 1, archers: 2 },
  act3: { reds: 4, whites: 2, sorcerers: 1 },
  act4: { wisps: 3, whites: 2, reds: 2 },
  /** s from a keeper's fall to the next act and its entrance. */
  actGapSec: 4,
  /** (acts with a ground of their own) s to walk over as one opens, in which the clock outside stands; over as soon as he is on it. */
  actGraceSec: 4,
  /** (acts with a ground of their own) THE FIGHT GOES WITH HIM: the clock outside stands while one of the open act's people is off its ground too, within so many m of the player, or has begun
   *  a warning at him, from however far, in the last so many s. It gives nothing back. */
  followWithin: 12,
  followWarnSec: 4,
  /** (an act's `second`) the two change places after so many hits on the one who fights, or after so many s. */
  duelSwapHits: 3,
  duelSwapSec: 12,
  /** (the garden by quarters) one archer of an act shoots at a time: the next one after her shot, or after so many s without one. */
  archerSec: 6,
  /** (the garden by quarters) whites up at a time: while a keeper of their act lives, and after. */
  whitesUp: { kept: 1, after: 2 },
  /** (act.leaderHold) s after the last step in which the leader stood by before the shared turn may be theirs; struck they can be from the step they are free */
  leaderGathers: 0.2,
  /** At most so many of the acts' people on the floor at once, the keeper among them. */
  floorRedsCap: 8,
  /** Down the walls they come this many at a time as places free below floorRedsCap; the rest wait on the wall in plain view. */
  waveStep: 2,
  /** s one who has been called may take to the floor. Until then a place is kept for him and the next pair waits; after it nobody waits for him any more. */
  arriveSec: 10,
  /** s of actual requests for a free descent before a counted act cancels a wall wave. */
  wallRequestSec: 20,
  /** The caster of an act warps in at a post at least so many m from the player, in his picture, and begins nothing for so many s. */
  warpMinDist: 15,
  warpQuietSec: 1.5,
  /** After an entrance: s in which nobody begins anything, and the m from the player inside which nobody of the new company then stands. */
  graceSec: 1.5,
  entranceClear: 6,
  /** (acts with any field of GardenActV3) people of the acts up at once, the mains among them: unless the act says otherwise, and never more than. */
  maxAlive: 16,
  maxAliveCap: 18,
  /** Out of a hiding place: this many at a time, s of its sign before them. */
  hideBatch: 3,
  hideSignSec: 3,
  /** ... and he begins nothing until he has been so many s in the player's picture, or so many s there at the longest. */
  hideSeenSec: 1.5,
  hideSeenMax: 4,
  /** (`later`, 'engagedOn') s he may stand on the box untouched before they come all the same. */
  engagedFallbackSec: 5,
  /** (`mains` with `ends: 'all'`) so many of the others, or fewer, do not keep the act open once its mains are down: they run. */
  stragglers: 2,
  /** (an act's `holds`) CUT OFF: a point is held only while the player is at least, and at most, so many m from it (nearer: whoever holds it engages him); at most so many are held at once,
   *  one of the fodder each, and one of those who fight is always left free, so it is never a closed ring. A point that leaves his picture keeps its holder for `holdGraceSec` s. */
  holdMinDist: 3.5,
  holdMaxDist: 18,
  holdMaxCount: 3,
  holdGraceSec: 1.0,
  /** (shared/turn.ts: at most so many press within so many m, keeper and lieutenant among them, the rest hold the ring; s between hits of different enemies) */
  maxPressing: TURN.pressing.max,
  pressWithin: TURN.pressing.within,
  ring: TURN.ring,
  laneSepSec: TURN.laneSepSec,
} as const;
/** AN ACT, as the garden reads it. `Battle.waves[k].ids` are those of acts[k] who come down the walls; `company` are its others (through the gate, on the wall-walk, warping
 *  in). `caster`: the one of `company` who warps in, and to whom every second turn of the far lane belongs (turn.ts farShare). (The two are not in the contract yet: ACTS_C.md.) */
export type GardenAct = GardenActV3 & { closeQuarters?: readonly Box3[]; company?: readonly number[]; caster?: number };
/** THE GARDEN'S BIG WAVES (until the fields are in contract.ts: GARDEN_WAVES_V3.md; each absent = as it was). What a hiding place shows before anybody comes out of it. */
export type HideSign = 'bamboo' | 'wood' | 'sand' | 'ice' | 'bridge' | 'wall' | 'door';
/** `at`: where the sign is seen. `exit`: feet, where they step out. `maxAtOnce`: so many come out of it at a time. */
export interface HidePlace { readonly id: string; readonly at: Vec3; readonly exit: Vec3; readonly maxAtOnce: number; readonly sign: HideSign; readonly by?: Vec3[]; readonly cover?: NonNullable<Battle['hides']>[number]['cover'] }
/** The fodder's cap by the health of `of`: caps[0] above at[0] of it, caps[1] above at[1], caps[2] from there down (and when he has fallen).
 *  `ids` (not in contract.ts yet): these alone are counted and held back, and one of the mains among them waits until caps[1] opens. Absent: everybody of the company and wave but the mains. */
export interface ActSwell { readonly of: number; readonly at: readonly [number, number]; readonly caps: readonly [number, number, number]; readonly ids?: readonly number[] }
/** ONCE A SEASON, as one of its mains falls and another who has arrived still stands: so many of `ids` that `to` of the fodder are up again, out of the hiding places `from`.
 *  `for` (as long as `ids`): ids[i] comes only if for[i] has fallen, all of those and nobody else, whatever `to` says: so no two ever share a post.
 *  `own`: these members come by their own way, still subject to `send`'s cap and whole-group reservations. */
export interface ActRefill { readonly ids: readonly number[]; readonly to: number; readonly from: readonly string[]; readonly batch?: number; readonly signSec?: number; readonly for?: readonly number[]; readonly own?: readonly number[] }
/** Another wave in the same season, once, `after` s from its `when` ('engagedOn': also from the fall of `id`, wherever the player stands), without an entrance. `from`: out of these hiding places (absent: by their own way, as a company). */
export interface ActLater {
  readonly ids: readonly number[];
  readonly from?: readonly string[];
  readonly after?: number;
  readonly when:
    | { readonly kind: 'engagedOn'; readonly id: number; readonly box: Box3; readonly fallbackSec?: number; readonly fallbackBox?: Box3; /** ... and so many s after the act opened they come wherever he stands. Absent = never by themselves. */ readonly anywaySec?: number }
    | { readonly kind: 'allFallen'; readonly ids: readonly number[] }
    | { readonly kind: 'fallenCount'; readonly ids: readonly number[]; readonly count: number; readonly orAll?: { readonly ids: readonly number[]; readonly afterSec: number }; readonly orStruck?: number }
    | { readonly kind: 'healthAt'; readonly id: number; readonly fraction: number };
}
/** Holds `caster` (far-lane turn.hold) while `whileAlive` lives and the player's last grounded floor lies inside `box`. */
export interface ActCasterHold { readonly caster: number; readonly whileAlive: number; readonly box: Box3; readonly rest?: number }
/** A LEADER WHO STANDS BY AT FIRST: until `count` of `fallen` are down, `id`, a main of the act, begins nothing and turns every blow and star of the player's as whoever stands by
 *  does (setStandsBy: a parry). Unlike Battle.standBy no blow makes them join. Free from the step in which the last of the `count` falls,
 *  or, with `withTide`, as soon as that tide of the act (1 the first) comes out of its place, whichever is first. */
export interface ActLeaderHold { readonly id: number; readonly fallen: readonly number[]; readonly count: number; readonly withTide?: number }
/** `mains`: the act is over when all of these have fallen, not its keeper alone; whoever else is left then runs. `maxAlive`: how many of the acts' people are up at once.
 *  `holds`: stair heads, bridges and feet of climbs (each a feet position) that fodder off its turn takes and holds in his view (Battles.cutOffs). Absent: nobody does. */
export type GardenActV3 = GardenActV2 & { holds?: readonly Vec3[]; mains?: readonly number[]; maxAlive?: number; swell?: ActSwell; refill?: ActRefill; later?: readonly ActLater[]; casterHold?: ActCasterHold; leaderHold?: ActLeaderHold; whitesUp?: number; /** (`mains` with `ends: 'all'`) these never keep the act open: once it ends they break off with the stragglers (archers left at their posts). Absent = everybody counts. */ leaves?: readonly number[] };
export type GardenBattleV3 = Omit<GardenBattleV2, 'acts'> & { hides?: readonly HidePlace[]; acts?: GardenActV3[] };
/** Has it any of those fields? Only then does anything of them run. */
const isV3 = (a: GardenActV3 | undefined): boolean => !!a && (!!a.mains?.length || a.maxAlive !== undefined || !!a.swell || !!a.refill || !!a.later?.length || a.whitesUp !== undefined || !!a.leaves || !!a.tides);
/** Who must fall for the act to be over. */
const mustsOf = (a: GardenActV3): readonly number[] => (a.mains?.length ? a.mains : a.keeper === undefined ? [] : [a.keeper]);
/** Who comes out of hiding or later in it, apart from its company and its wave. */
const reservesOf = (a: GardenActV3): number[] => [...(a.refill?.ids ?? []), ...(a.later ?? []).flatMap((l) => l.ids), ...(a.tides?.of.flat() ?? [])];
/** Outside with a free first stretch (e.g. pagoda rooms & stair up to `below`; Lead 1c60b269): not in `ground`, first `grace` s (default 2.5) of each visit do not count toward the 10 s outside clock.
 *  `above`: only from that height up, and there also over `ground` (the summer tower's roofs). `refill`: the free stretch is there again only after so many s on the ground without a break; a visit begun
 *  before that counts from its first step. Absent: again at once. */
export type BattlePassage = BattlePassageV2;
/** (until `above` and `refill` are in contract.ts) */
export type BattleWithPassage = Battle & { passage?: readonly BattlePassage[] };
interface BridgeMeeting { activeAt: number; expired: boolean }
/** Two of a wave come now (fewer if there are no more, or no more places): the game (wallWave.ts) brings these in. `wave` counts from 1, and is its act. */
export interface WaveCall { groupId: number; wave: number; ids: readonly number[] }
/** These of an act's `company` come now, by whatever way is theirs: the game brings them in, or lets them go if they stand there already. `act` counts from 1. */
export interface ArrivalCall {
  groupId: number;
  act: number;
  ids: readonly number[];
  caster?: number;
  /** They come out of this hiding place (HidePlace.id), whose sign is over now. */
  hideId?: string;
  /** Shell-led tide: give its members back at the cut or when their way ends. */
  tide?: { opening: boolean; by?: readonly Vec3[]; spots?(eye: Vec3): Vec3[]; meet?(box?: Box3): void; readonly meetingExpired?: boolean; handBack(id: number, defend?: true): void };
}
/** A hiding place shows its sign from now on for `forSec` s; then these come out of it (an ArrivalCall with its `hideId`), unless the season is over by then. */
export interface HideSignCall { groupId: number; hideId: string; sign: HideSign; at: Vec3; exit: Vec3; ids: number[]; forSec: number; fallback?: true }
/** An act with a keeper has opened in this step. The game may show it: holdEntrance() now, the keeper's own enter(), releaseEntrance() at its end. If it does not, he simply fights. */
export interface EntranceCall { groupId: number; act: number; keeper: number }
/** Active outside-the-ground countdown from the exact clock that resets a battle (`Battles.away()`). `warning`: he is on the strip round the ground (Battle.strip), still in the fight, and the clock stands. */
export interface BattleAway { groupId: number; left: number; of: number; visit: number; warning?: boolean }
/** What a step hands the game. All but `reset` and `won` are there only when there are any. `breakOff`: they fight no more, let them leave the way they came. That is whoever is left
 *  of an act's company as its keeper falls (also one called and still on the wall), and everybody left as the battle is won. Each is named once. */
export interface BattleStep {
  reset: number[];
  won: number[];
  waves?: WaveCall[];
  arrivals?: ArrivalCall[];
  entrance?: EntranceCall[];
  breakOff?: { groupId: number; ids: number[] }[];
  hideSigns?: HideSignCall[];
  /** This act (from 1) has been cleared in this very step, before the pause to the next or with the win: for the save (setClearedActs). */
  actWon?: { groupId: number; act: number }[];
}
/** `BattleView` with what the runner alone counts. `unarrivedResets` (battles in acts only): how often it has started over because one of the mains was called and never arrived, over all attempts. A FAULT of the
 *  level or the game wherever it is not 0. */
export type BattleReport = BattleView & { unarrivedResets?: number };
/** What is wrong with a battle's acts and waves, a plain sentence each (for shared/battle.ts battleProblems); empty: nothing, or it has none. `spawned`: the members the level puts there; without it only those
 *  the acts name are known, and a later wave that waits for anybody else is told. */
export function gardenProblems(b: Battle, spawned: Iterable<number> = [], whites?: ReadonlySet<number>): string[] {
  const { starts, strip } = b as GardenBattleV2;
  if (!b.acts && !b.waves && !starts && strip === undefined) return [];
  const out: string[] = [], name = `Battle ${b.groupId}`, acts: readonly GardenAct[] = b.acts ?? [], waves = b.waves ?? [];
  const keepers = acts.flatMap((a) => (a.keeper === undefined ? [] : [a.keeper])), others = [...waves.flatMap((w) => w.ids), ...acts.flatMap((a) => [...(a.company ?? []), ...(a.second === undefined ? [] : [a.second]), ...reservesOf(a)])];
  if (!b.ground) out.push(`${name} has acts but no ground.`);
  if (b.companies || b.wisps) out.push(`${name} has acts, so it can have neither companies nor wisps.`);
  // (who stands by keeps a place of his own, `on`, from the opening of his act: without one nothing the player does there would be sure to call him)
  const mayStand = new Set(acts.flatMap((a) => [a.keeper, a.second, ...(a.company ?? []), ...(a.mains ?? []), ...(a.later ?? []).flatMap((l) => l.ids)]));
  for (const s of b.standBy ?? []) {
    if (!s.on?.length) out.push(`${name} has acts, so standBy ${s.id} needs a place (on) that makes him join.`);
    if (!mayStand.has(s.id)) out.push(`${name}: standBy ${s.id} is in none of its acts (keeper, second, company, mains, later).`);
  }
  const inActs = new Set([...keepers, ...others, ...acts.flatMap((a) => a.mains ?? [])]), outsiders = [...spawned].filter((id) => !inActs.has(id));
  if (!acts.length) out.push(`${name} has ${b.waves ? 'waves' : 'starts or a strip'} but no acts.`);
  if (strip !== undefined && !(strip > 0)) out.push(`${name}: its strip is ${strip} m wide.`);
  const first = acts[0]?.ground ?? b.ground;
  if (starts && first && !onGround(first, (starts.min.x + starts.max.x) / 2, (starts.min.z + starts.max.z) / 2)) out.push(`${name}: the mark it starts from is not on the ground of its first act.`);
  acts.forEach((a, i) => i > 0 && !mustsOf(a).length && out.push(`${name}: act ${i + 1} has no keeper; only the first may do without.`));
  if (!acts.some((a) => mustsOf(a).length)) out.push(`${name} has no keeper, so it can never be won.`);
  if (waves.length > acts.length) out.push(`${name} has ${waves.length} waves, but at most one an act.`);
  acts.forEach((a, i) => {
    const wall = waves[i]?.ids.length ?? 0, all = wall + (a.company?.length ?? 0) + (a.keeper === undefined ? 0 : 1) + (a.second === undefined ? 0 : 1);
    if (a.second !== undefined && a.keeper === undefined) out.push(`${name}: act ${i + 1} has a second but no keeper.`);
    if (a.press !== undefined && !(a.press >= 1)) out.push(`${name}: act ${i + 1} lets ${a.press} press him.`);
    if (a.laneGap !== undefined && (!Number.isFinite(a.laneGap) || a.laneGap < 0)) out.push(`${name}: act ${i + 1} needs a finite, non-negative laneGap.`);
    if (a.laneSep !== undefined && (!Number.isFinite(a.laneSep) || a.laneSep < (b.lanes?.sep ?? TURN.laneSepSec))) out.push(`${name}: act ${i + 1} needs a finite laneSep at least as long as the battle's.`);
    if (isV3(a)) out.push(...wavesProblems(b as GardenBattleV3, a, `${name}: act ${i + 1}`, [...(waves[i]?.ids ?? []), ...(a.company ?? [])], outsiders));
    else {
      if (i === 0 && a.keeper === undefined && waves[i] && wall !== GARDEN.act1WaveSize) out.push(`${name}: wave ${i + 1} is ${wall} reds, not ${GARDEN.act1WaveSize}.`);
      if (all > GARDEN.floorRedsCap) out.push(`${name}: act ${i + 1} is ${all} people, but the floor takes ${GARDEN.floorRedsCap}.`);
    }
    if (a.caster !== undefined) {
      if (!a.company?.includes(a.caster) && !a.later?.some((l) => l.ids.includes(a.caster!))) out.push(`${name}: act ${i + 1}'s caster ${a.caster} is not in its company or later waves.`);
      if (!b.lanes?.far.includes(a.caster)) out.push(`${name}: act ${i + 1}'s caster ${a.caster} is not in the far lane.`);
    }
    const ch = a.casterHold;
    if (ch) {
      const actIds = new Set([a.keeper, a.second, ...(a.company ?? []), ...(a.mains ?? []), ...reservesOf(a), ...(waves[i]?.ids ?? [])].filter((id): id is number => id !== undefined));
      if (!actIds.has(ch.whileAlive)) out.push(`${name}: act ${i + 1}'s casterHold waits for ${ch.whileAlive}, who is not in it.`);
      if (!actIds.has(ch.caster)) out.push(`${name}: act ${i + 1}'s casterHold holds ${ch.caster}, who is not in it.`);
      if (!b.lanes?.far.includes(ch.caster) || (a.caster !== undefined && a.caster !== ch.caster))
        out.push(`${name}: act ${i + 1}'s casterHold ${ch.caster} is not a far-lane caster of the act.`);
      const g = a.ground ?? b.ground;
      if (g && !g.some((r) => ch.box.min.x <= r.max.x && ch.box.max.x >= r.min.x && ch.box.min.z <= r.max.z && ch.box.max.z >= r.min.z))
        out.push(`${name}: act ${i + 1}'s casterHold box does not touch its ground.`);
    }
    const lh = a.leaderHold;
    if (lh) {
      const its = `${name}: act ${i + 1}'s leaderHold`, theirs = new Set([a.keeper, a.second, ...(a.company ?? []), ...reservesOf(a), ...(waves[i]?.ids ?? [])]);
      if (!mustsOf(a).includes(lh.id)) out.push(`${its} holds ${lh.id}, who is not a main of the act.`);
      for (const id of lh.fallen) if (id === lh.id || !theirs.has(id)) out.push(`${its} counts ${id}, who is ${id === lh.id ? 'the held one' : 'not in the act'}.`);
      if (!Number.isInteger(lh.count) || lh.count < 1 || lh.count > new Set(lh.fallen).size) out.push(`${its} waits for ${lh.count} fallen, but it must be 1 to ${new Set(lh.fallen).size}.`);
      if (lh.withTide !== undefined && !(Number.isInteger(lh.withTide) && lh.withTide >= 1 && lh.withTide <= (a.tides?.of.length ?? 0))) out.push(`${its} waits for tide ${lh.withTide}, but the act has ${a.tides?.of.length ?? 0}.`);
    }
    if (a.whitesUp !== undefined) {
      const nonMains = [...new Set([a.keeper, a.second, ...(a.company ?? []), ...reservesOf(a), ...(waves[i]?.ids ?? [])].filter((id): id is number => id !== undefined && !(a.mains ?? []).includes(id)))];
      if (!Number.isInteger(a.whitesUp) || a.whitesUp < 1) out.push(`${name}: act ${i + 1}'s whitesUp is ${a.whitesUp}, but it must be an integer >= 1.`);
      else if (whites !== undefined) {
        const nWhites = nonMains.filter((id) => whites.has(id)).length;
        if (a.whitesUp > nWhites) out.push(`${name}: act ${i + 1}'s whitesUp is ${a.whitesUp}, but it has only ${nWhites} white(s).`);
      } else if (a.whitesUp > nonMains.length) {
        out.push(`${name}: act ${i + 1}'s whitesUp is ${a.whitesUp}, which exceeds its ${nonMains.length} non-main member(s).`);
      }
    }
  });
  const mains = acts.flatMap((a) => a.mains ?? []);
  if (new Set(mains).size !== mains.length) out.push(`${name} names one of its mains twice.`);
  if (new Set([...keepers, ...others]).size !== keepers.length + others.length) out.push(`${name}: somebody is in two of its waves or acts.`);
  return out;
}
/** Who must have fallen before `id` can come: whom his later wave waits for, and whom those waited for. (An 'engagedOn' needs nobody's fall.) */
function comesAfter(later: readonly ActLater[], id: number, known = new Set<number>()): Set<number> {
  const when = later.find((l) => l.ids.includes(id))?.when;
  if (when?.kind === 'allFallen') for (const k of when.ids) if (!known.has(k)) comesAfter(later, k, known.add(k));
  return known;
}
/** Who of an act is sure to come: who is there from the start, its company and wave, and each later wave whose `when` asks only for such people. `outsiders`: members who are in no act. */
function sureToCome(a: GardenActV3, stock: readonly number[], outsiders: readonly number[]): Set<number> {
  const { keeper, second, mains = [], later = [] } = a, reserves = new Set(reservesOf(a)), open = new Set<ActLater>(later);
  const sure = new Set([keeper, second, ...stock, ...(a.tides?.of.flat() ?? []), ...outsiders, ...mains.filter((id) => !reserves.has(id))].filter((id) => id !== undefined));
  for (let more = true; more; ) {
    more = false;
    for (const l of open) {
      const w = l.when;
      if (w.kind === 'fallenCount') {
        if (w.ids.filter(id => sure.has(id)).length < w.count && !(w.orAll?.ids.length && w.orAll.ids.every(id => sure.has(id)))) continue;
      } else if (w.kind === 'allFallen' ? !w.ids.length || !w.ids.every(id => sure.has(id)) : !sure.has(w.id)) continue;
      open.delete(l);
      l.ids.forEach((id) => sure.add(id));
      more = true;
    }
  }
  return sure;
}
/** Only a counted act can refill on a direct handoff: one main falls and immediately calls another. */
function handsOff({ mains = [], later = [], tides }: GardenActV3, fell: readonly number[], fallen?: ReadonlySet<number>): boolean {
  return (!!tides || later.some(l => l.when.kind === 'fallenCount')) && later.some(({ when, ids, after }) =>
    when.kind === 'allFallen' && !after && when.ids.length === 1 && fell.includes(when.ids[0]) && ids.some(id => mains.includes(id) && !fallen?.has(id)));
}
/** ... with the fields of GardenActV3 in one act. `stock`: its company and wave. (Who of its mains is a member of the level is not known here.) */
function wavesProblems(b: GardenBattleV3, a: GardenActV3, its: string, stock: readonly number[], outsiders: readonly number[]): string[] {
  const out: string[] = [], { mains = [], maxAlive, swell, refill, later = [] } = a, hides = new Set(b.hides?.map((h) => h.id));
  const sure = sureToCome(a, stock, outsiders);
  if (maxAlive !== undefined && !(maxAlive >= 1 && maxAlive <= GARDEN.maxAliveCap)) out.push(`${its} has at most ${maxAlive} up, but it must be 1 to ${GARDEN.maxAliveCap}.`);
  if (swell && !(swell.at[0] > swell.at[1])) out.push(`${its}: its swell goes from ${swell.at[0]} to ${swell.at[1]} of his health, which is not down.`);
  if (swell && ![...mustsOf(a), ...(a.second === undefined ? [] : [a.second]), ...stock].includes(swell.of)) out.push(`${its}: its swell goes by the health of ${swell.of}, who is not in it.`);
  if (refill && mains.length < 2) out.push(`${its} has a refill but not two mains, so it never comes.`);
  const counted = later.some(l => l.when.kind === 'fallenCount' && l.from?.length);
  if (counted && (a.company ?? []).filter(id => b.standBy?.some(s => s.id === id)).length > (maxAlive ?? GARDEN.maxAlive)) out.push(`${its}: more posted members than places.`);
  const handoff = handsOff(a, mains);
  if (refill && !handoff && mains.length >= 2 && !mains.some((x, i) => mains.slice(i + 1).some((y) => !comesAfter(later, x).has(y) && !comesAfter(later, y).has(x)))) out.push(`${its} has a refill, but no two of its mains can ever be up together, so it never comes.`);
  if (refill?.for && refill.for.length !== refill.ids.length) out.push(`${its}: its refill has ${refill.ids.length} people for ${refill.for.length} who fall.`);
  for (const id of refill?.for ?? []) if (!sure.has(id) && !reservesOf(a).includes(id)) out.push(`${its}: its refill waits for ${id}, who is not in it.`);
  for (const id of swell?.ids ?? []) if (!sure.has(id) && !reservesOf(a).includes(id)) out.push(`${its}: its swell counts ${id}, who is not in it.`);
  if (refill?.ids.some((id) => mains.includes(id))) out.push(`${its}: one of its mains is in the refill, which may never come.`);
  for (const id of [...(refill?.from ?? []), ...later.flatMap((l) => l.from ?? [])]) if (!hides.has(id)) out.push(`${its}: there is no hiding place ${id}.`);
  later.forEach((l, i) => l.when.kind === 'allFallen' && (!l.when.ids.length || l.when.ids.some((id) => l.ids.includes(id))) && out.push(`${its}: its later wave ${i + 1} waits for ${l.when.ids.length ? 'one of its own' : 'nobody'}.`));
  const members = new Set([a.keeper, a.second, ...stock, ...mains, ...later.flatMap(l => l.ids), ...(a.tides?.of.flat() ?? [])]);
  if (a.tides) {
    const { of, from, opening = 1, half, halfFirst, lastManSec = 3 } = a.tides;
    if (from.length !== of.length || !Number.isInteger(opening) || opening < 1 || opening > of.length || new Set(from.slice(0, opening)).size !== opening ||
        !Number.isFinite(lastManSec) || lastManSec < 0 || (maxAlive ?? GARDEN.maxAlive) < 4) out.push(`${its}: invalid tide count, opening, timeout or cap.`);
    if (a.tides.breathSec !== undefined && (!Number.isFinite(a.tides.breathSec) || a.tides.breathSec < 0)) out.push(`${its}: breathSec must be finite and non-negative.`);
    if (a.tides.endWithMains && a.tides.afterMains) out.push(`${its}: endWithMains and afterMains cannot be used together.`);
    if (a.tides.lastAlways && (!a.tides.endWithMains || of.length < 2)) out.push(`${its}: lastAlways needs endWithMains and at least two tides.`);
    if (a.tides.clear !== undefined && !(Number.isFinite(a.tides.clear) && a.tides.clear >= 0)) out.push(`${its}: invalid tide clearance.`);
    of.forEach((ids, i) => {
      const other = a.tides!.or?.[i];
      if (other && !b.hides?.some(h => h.id === other && h.maxAtOnce >= 4)) out.push(`${its}: tide ${i + 1} needs a valid alternate place.`);
      if (ids.length !== 4 || ids.some(id => mains.includes(id)) || !b.hides?.some(h => h.id === from[i] && h.maxAtOnce >= 4)) out.push(`${its}: tide ${i + 1} needs four fodder and a hiding place for four.`);
    });
    if (halfFirst && (!half || !b.hides?.some(h => h.id === halfFirst.late && h.maxAtOnce >= 4)))
      out.push(`${its}: halfFirst needs a half and a late hiding place for four.`);
    if (half && (!Number.isInteger(half.from) || half.from < opening || half.from >= of.length || !Number.isFinite(half.after ?? 0) || (half.after ?? 0) < 0 ||
        !half.allFallen.length || half.allFallen.some(id => !members.has(id) || of.slice(half.from).flat().includes(id)))) out.push(`${its}: invalid second half of the tides.`);
  }
  for (const { ids, when: w, from } of later) {
    if (counted && from?.length && (ids.length > 4 || !b.hides?.some(h => from.includes(h.id) && h.maxAtOnce >= ids.length))) out.push(`${its}: no hiding place can send the whole group.`);
    const valid = (list: readonly number[]) => list.length && new Set(list).size === list.length && list.every(id => members.has(id) && !ids.includes(id));
    if (w.kind === 'fallenCount' && ((w.orStruck !== undefined && !later.some(l => l.ids.includes(w.orStruck!))) || !valid(w.ids) || !Number.isInteger(w.count) || w.count < 1 || w.count > w.ids.length ||
        (w.orAll && (!valid(w.orAll.ids) || !Number.isFinite(w.orAll.afterSec) || w.orAll.afterSec < 0)))) out.push(`${its}: invalid fall count, delay or members.`);
    if (w.kind === 'healthAt' && (!valid([w.id]) || !(w.fraction > 0 && w.fraction < 1))) out.push(`${its}: invalid health threshold or member.`);
  }
  if (a.leaves && (a.ends !== 'all' || !mains.length)) out.push(`${its} says who leaves at its end, but only an act with mains and ends 'all' waits for the others.`);
  for (const id of a.leaves ?? []) if (mains.includes(id) || (!members.has(id) && !refill?.ids.includes(id))) out.push(`${its}: ${id} leaves at its end, but ${mains.includes(id) ? 'is one of its mains' : 'is not in it'}.`);
  for (const id of mains) if (!sure.has(id) && later.some((l) => l.ids.includes(id))) out.push(`${its}: its main ${id} is in a later wave that may never come, for it waits for somebody who is not sure to be there.`);
  return out;
}
/** Where an act's caster warps in: the first of these posts that is far enough from the player and in his picture; null: none is, ask again. */
export function warpPost(ctx: SimContext, posts: readonly Vec3[]): Vec3 | null {
  const he = ctx.player;
  return (he && posts.find((p) => distXZ(p, he.pos) >= GARDEN.warpMinDist && inPicture(ctx, { x: p.x, y: p.y + BODY_SIZE.ninja.height / 2, z: p.z }))) ?? null;
}

const inMemberPicture = (ctx: SimContext, a: Member): boolean =>
  inPicture(ctx, { x: a.pos.x, y: a.pos.y + BODY_SIZE.ninja.height * 0.5, z: a.pos.z });

/** What the runner asks of a member. `enter` and `skipEnter` are a KEEPER's (agreed with the Berserker, the Ronin and the Sorceress): the game calls `enter` as it shows his entrance, and gets
 *  the s it takes; the runner calls `skipEnter` as the entrance is released: whatever is left of it is over and he stands at `to`. After its end that must do nothing. */
export type Member = Actor & {
  /** Watching his platforms: still a main, but asking for neither the keeper's place nor a place in the ring. */
  holdsOff?(): boolean;
  /** Her own draw checks, independent of whether the runner has given her the turn. */
  couldDraw?(ctx: SimContext): boolean;
  /** one of many (EnemySpawn.fodder), where his class says so itself */
  readonly fodder?: boolean;
  groupId?: number; hp?(): number; maxHp?(): number; awareness?(): string; notice?(ctx: SimContext, at: Vec3, reason: 'group'): void; rouse?(ctx: SimContext, at: Vec3): void; callOff?(ctx: SimContext): void;
  enter?(ctx: SimContext, from: Vec3, to: Vec3): number; skipEnter?(ctx: SimContext): void;
  /** (act.leaderHold) So many have fallen: from now on it is their fight too, and they show it. */
  stepForth?(): void;
};
const isUp = (a: Member): boolean => (a.hp ? a.hp() > 0 : a.alive());
/** He knows of the player now, also if he lies in wait (rouse: the red; the whites' `notice` springs their group itself). */
const tell = (ctx: SimContext, a: Member, at: Vec3): void => void (a.rouse ? a.rouse(ctx, at) : a.notice?.(ctx, at, 'group'));
/** ... and goes on knowing: one who is alert already is told again (the red's `rouse` does nothing for him then). */
const remind = (ctx: SimContext, a: Member, at: Vec3): void => void (a.notice && a.awareness?.() === 'alert' ? a.notice(ctx, at, 'group') : tell(ctx, a, at));
/** Does he come to the player on his own feet, and so need a place near him to begin anything (turn.ts stage)? Whoever shoots, flies or steps out of a portal never asks for one. */
const onFoot = (a: Member): boolean => !isArcher(a) && !isSorcerer(a) && !isPhantom(a) && !isWisp(a);

/** HIS HANDS ARE BUSY (the Lead, 21f3c3ef): he hangs, climbs or pulls himself over. (A vault is a running step over something low and is not among them, nor is a cling before a kick.) */
const HANDS_BUSY: ReadonlySet<AnimState> = new Set<AnimState>(['ledgeHang', 'shimmy', 'climb', 'mantle']);
const handsBusy = (he: Actor | null): boolean => {
  if (!he?.alive()) return false;
  const v = he.view();
  return HANDS_BUSY.has(v.motorAnim ?? v.anim);
};
/** m his feet may be below and above a box of StandByV2.on and still stand on it. */
const ON_BOX = { below: 0.3, above: 0.5 } as const;
/** Does he STAND in one of these boxes? Hanging from its edge, or in the air over it, he does not. */
const standsOn = (he: Actor | null, boxes: readonly Box3[] | undefined): boolean =>
  !!boxes?.length && !!he?.alive() && he.view().grounded
  && boxes.some((b) => onGround([b], he.pos.x, he.pos.z) && he.pos.y >= b.min.y - ON_BOX.below && he.pos.y <= b.max.y + ON_BOX.above);

interface Shot { alive(): boolean; cut?(): void; isStuck?(): boolean }
/** WHAT ONE HAS IN THE AIR IS GONE, silently. The step's context does not show the projectiles and none names its owner's battle, so it is read where each class keeps its own: the red and
 *  the ronin (`thrown`), the archer (`arrowProj`, `turnArrow`), the sorcerer (`fire`: his bolts, ring, cage and flames with all they announced). */
function dropShots(ctx: SimContext, a: Member): void {
  const { thrown, arrowProj, turnArrow, fire } = a as unknown as { thrown?: Shot[]; arrowProj?: Shot | null; turnArrow?: Shot | null; fire?: { clear?(c: SimContext): void } };
  for (const q of [...(Array.isArray(thrown) ? thrown : []), arrowProj, turnArrow]) if (q && q.alive() && !q.isStuck?.()) q.cut?.();
  fire?.clear?.(ctx);
}

/** The acts of one battle in the attempt under way. Its clocks run only while it is fought, and stand during an entrance. */
class Garden {
  readonly keepers: ReadonlySet<number>;
  /** everybody who comes with an act, by its place in the list, and those of them who come down a wall */
  private readonly actOf = new Map<number, number>();
  private readonly byWall: ReadonlySet<number>;
  /** acts opened */
  private act = 0;
  /** s of this fight, since the act opened, and since its keeper fell (null: he has not) */
  private t = 0;
  private actT = 0;
  private fellT: number | null = null;
  /** of the acts opened: who still waits to be called, down the walls and by the other ways */
  private wall: number[] = [];
  private other: number[] = [];
  /** who has been called, and when; who of them has come down on the floor */
  private readonly called = new Map<number, number>();
  private readonly landed = new Set<number>();
  /** Living arrivals only; the classes read this same set until the next runner step. */
  private readonly arrived = new Set<number>();
  private readonly choosingWall = new Set<number>();
  /** whose keeper has fallen: they begin nothing more and leave */
  private readonly broken = new Set<number>();
  /** whose act or turn to come has not come: they stand by, and no blow makes them join (setCompanyWaits) */
  private readonly waiting = new Set<number>();
  // THE GARDEN BY QUARTERS (shared/battle.ts GardenBattleV2). `quarters`: does it name any of those fields? Without one nothing below is ever touched.
  private readonly quarters: boolean;
  /** does its ground change while it is fought: a mark, a strip, or an act with a ground of its own? */
  private readonly moves: boolean;
  /** the ground of all acts together: where people come down */
  private readonly floor: readonly Box3[];
  private readonly seconds: ReadonlySet<number>;
  /** s left to walk over to the ground of the act that has just opened; and has he been there since (`met`), so that its people know of him? */
  private grace = 0;
  private met = true;
  /** the keeper and his second: who of them fights (`on`), since when, the hits on him, his health a step ago */
  private duel: { on: number; t: number; hits: number; hp: number } | null = null;
  /** the other one as he stands by (setStandsBy), with his health then; null: nobody does */
  private standing: { id: number; hp: number } | null = null;
  /** the archer whose turn to shoot it is, since when, and is she at it; the others are held */
  private bow: { id: number; t: number; shot: boolean } | null = null;
  private readonly benched = new Set<number>();
  private readonly bowTurns = new Map<number, { joinAt: number; held: number; drew: number }>();
  /** the whites who have been let go at him */
  private readonly whites = new Set<number>();
  // THE BIG WAVES (GardenActV3). In an act without any of its fields all of these stay empty.
  /** everybody of the acts, by its place in the list: those of actOf, the keepers, seconds and mains */
  private readonly whose = new Map<number, number>();
  private readonly hides: ReadonlyMap<string, HidePlace>;
  /** setClearedActs: so many acts are left out, in this attempt and from the next on */
  private from = 0;
  private fromNext = 0;
  /** the acts whose refill has come */
  private readonly refilled = new Set<number>();
  /** the mains whose fall has been looked at for a refill, whether it brought one or not */
  private readonly refillSeen = new Set<number>();
  /** the later waves that have been set off, and s he has stood on the box of each that waits for that */
  private readonly setOff = new Set<ActLater>();
  private readonly stoodOn = new Map<ActLater, number>();
  private readonly openFor = new Map<ActLater, number>();
  private readonly lastFall = new Map<ActLater, number>();
  /** A damaging exchange in the engagement box, recorded at impact (before knockback or landing). */
  private readonly engaged = new Set<ActLater>();
  /** (an act with a ground of its own) who of it has begun a warning, and when last, by `t` */
  private readonly warnedAt = new Map<number, number>();
  private stopWatching?: () => void;
  /** set off, and not due yet */
  private due: { ids: number[]; from: readonly string[]; at: number }[] = [];
  /** waiting in hiding, and whose sign is shown */
  private streams: { ids: number[]; from: string[]; batch: number; signSec: number; whole?: boolean }[] = [];
  private readonly watching = new Set<number>();
  private signs: { ids: number[]; hideId: string; at: number }[] = [];
  private tides?: TideChain;
  /** Winter owns the ice exits. Its later waves keep their deadlines even in a breath. */
  private lakeLater?: Set<number>;
  // Bind once per act, also if the last member left and a new squad took over.
  private tideTurn: SharedTurn | null = null;
  private bindTideTurn(turn: SharedTurn | null): void {
    if (turn === this.tideTurn) return;
    this.tideTurn?.farTide([]);
    this.tideTurn?.nearFirst(false);
    this.tideTurn = turn;
    if (turn && this.tides) {
      turn.farTide(this.tides.spec.of.flat().filter(id => this.far.has(id)));
      turn.nearFirst(true);
    }
  }
  private readonly led = new Map<number, { k: number; until: number; meeting?: BridgeMeeting }>();
  private readonly released = new Map<number, number>(); // id -> index of his four
  /** (casterHold) whether the player's last grounded floor lay inside the open act's casterHold.box, and which caster is currently held */
  private casterFloor = false;
  private casterHeld: number | null = null;
  private casterPaceUntil = -Infinity;
  private casterWasCasting = false;
  /** (leaderHold) who stands by for it now */
  private leaderHeld: number | null = null;
  /** who has come out of which hiding place; and of them, who has not been seen long enough yet: s in the picture, s there */
  private readonly outOf = new Map<number, string>();
  private readonly unseen = new Map<number, { seen: number; t: number; struck?: boolean; joinAt?: number }>();
  /** everybody Battle.standBy names. Those of an act's company are called as it opens, before any cap, and have come as soon as they are there, wherever they stand */
  private readonly posted: ReadonlySet<number>;
  /** `stands`: who of them still stands by (Run.standing; Battles.rules says when he joins). Until then nothing here lifts his hold or takes his mark away. He is told of the player
   *  all the same: awake he stands ready at his post, while one who only half notices him would walk over to look. */
  constructor(private readonly groupId: number, private readonly ground: readonly Box3[], private readonly acts: readonly GardenAct[], private readonly waves: readonly { ids: readonly number[] }[], private readonly far: ReadonlySet<number>, private readonly spec: Battle, private readonly stands: ReadonlySet<number>, private readonly phantomIds: Set<number> = new Set()) {
    this.posted = new Set(spec.standBy?.map((s) => s.id));
    this.keepers = new Set(acts.flatMap(mustsOf));
    this.seconds = new Set(acts.flatMap((a) => (a.second === undefined ? [] : [a.second])));
    this.byWall = new Set(waves.flatMap((w) => w.ids));
    acts.forEach((_, k) => this.roster(k).forEach((id) => this.actOf.set(id, k)));
    acts.forEach((_, k) => this.people(k).forEach((id) => this.whose.set(id, k)));
    this.hides = new Map(((spec as GardenBattleV3).hides ?? []).map((h): [string, HidePlace] => [h.id, h]));
    const { starts, strip } = spec as GardenBattleV2, own = acts.flatMap((a) => a.ground ?? []);
    this.floor = own.length ? [...ground, ...own] : ground;
    this.moves = !!starts || !!strip || own.length > 0;
    this.quarters = this.moves || acts.some((a) => a.second !== undefined || !!a.ends || a.press !== undefined || a.whitesUp !== undefined);
  }
  /** All of them: the keepers, their seconds and whoever comes with an act. */
  ids(): number[] {
    return [...new Set([...this.keepers, ...this.seconds, ...this.actOf.keys(), ...this.whose.keys()])];
  }
  /** The first so many acts are cleared (a save): the next attempt, or this one if nothing has opened yet, begins with the one after them. */
  setCleared(count: number): void {
    this.fromNext = Math.max(0, Math.min(this.acts.length - 1, Math.floor(count) || 0));
    if (this.act === 0) this.from = this.fromNext;
  }
  /** (aheadOfBattle.ts) The act that comes, or the one `after` so many more: with none open the one this attempt begins with, between two the next one, else the one that is open. null: there is none. */
  comesNext(after: number): AheadAct | null {
    const act = (this.act === 0 ? this.from : this.fellT === null ? this.act - 1 : this.act) + after;
    return act < this.acts.length ? { act, ground: this.acts[act].ground ?? this.ground, ids: this.people(act) } : null;
  }
  /** The ground of the act that is open. */
  here(): readonly Box3[] {
    return this.acts[this.act - 1]?.ground ?? this.ground;
  }
  /** The entrance and its warm-up stay in here(); only an open fight may travel. */
  private fightGround(): readonly Box3[] {
    return this.acts[this.act - 1]?.roams ? this.ground : this.here();
  }
  /** Each step: may he still walk over to the act's ground at no cost? It ends for good as he is on it, the strip not counting. */
  walksOver(dt: number, he: Vec3 | undefined): boolean {
    if (this.grace <= 1e-9) return false;
    if (he && onGround(this.fightGround(), he.x, he.z)) {
      this.grace = 0;
      return false;
    }
    this.grace -= dt;
    return true;
  }
  /** Each step he is outside: does the open act's fight go with him, so that the clock stands (GARDEN.followWithin, followWarnSec)?
   *  Beyond a strip only a recent warning counts: a pursuer can see him there but have no legal strike. Without a strip a close, alert follower still counts. */
  follows(ctx: SimContext, left: readonly Member[]): boolean {
    const p = ctx.player;
    if (!p || this.fellT !== null || !this.acts[this.act - 1]?.ground) return false;
    return left.some((a) => this.takesPart(a.id) && (this.t - (this.warnedAt.get(a.id) ?? -Infinity) <= GARDEN.followWarnSec + 1e-9
      || (!this.spec.strip && a.awareness?.() === 'alert' && distXZ(a.pos, p.pos) <= GARDEN.followWithin && !onActiveGround(ctx.physics, this.spec, a.pos.x, a.pos.z, a.pos.y, false))));
  }
  /** Is he in the open act's fight: one of its leaders, or called? Not who waits, stands by or has broken off. */
  private takesPart(id: number): boolean {
    return this.inOpenAct(id) && (this.leads(id) || this.called.has(id)) && !this.aside(id) && !this.stands.has(id) && this.standing?.id !== id;
  }
  /** Between two acts: the keeper (or everybody) of the open one is down and the next has not come. All its grounds are its ground then, and no clock runs. */
  between(): boolean {
    return this.quarters && this.fellT !== null;
  }
  /** The points of the open act that are to be held (`holds`); undefined: it names none, or it is over. */
  holds(): readonly Vec3[] | undefined {
    const at = this.act > 0 && this.fellT === null ? this.acts[this.act - 1].holds : undefined;
    return at?.length ? at : undefined;
  }
  private roster(k: number): number[] {
    return [...this.stock(k), ...(this.acts[k] ? reservesOf(this.acts[k]) : [])];
  }
  /** ... of them, who comes as it opens. */
  private stock(k: number): number[] {
    return [...(this.waves[k]?.ids ?? []), ...(this.acts[k]?.company ?? [])];
  }
  /** The mains of an act who come with nothing: they are there from the start and wait for it, as its keeper and his second do. */
  private extras(k: number): number[] {
    const a = this.acts[k];
    return a?.mains?.length ? a.mains.filter((id) => id !== a.keeper && id !== a.second && this.actOf.get(id) !== k) : [];
  }
  /** Everybody of an act. */
  private people(k: number): number[] {
    const { keeper, second } = this.acts[k];
    return [...(keeper === undefined ? [] : [keeper]), ...(second === undefined ? [] : [second]), ...this.extras(k), ...this.roster(k)];
  }
  /** Is he the keeper of the open act, his second, or one of its mains who was there from the start? */
  private leads(id: number): boolean {
    return this.act > 0 && (id === this.keeper() || id === this.second() || this.extras(this.act - 1).includes(id));
  }
  /** As before the first act. `world`: that of the attempt that ends (null: there was none). */
  reset(world: PhysicsWorld | null, now: number): void {
    if (world) {
      this.freeLeader(world);
      this.freeReturn(world, now);
    }
    this.leaderHeld = null;
    if (world && this.broken.size) for (const id of this.broken) squadFor(world, this.groupId).turn?.hold(id, now);
    this.act = this.t = this.actT = 0;
    this.fellT = null;
    this.wall = [];
    this.other = [];
    this.called.clear();
    this.landed.clear();
    this.choosingWall.clear();
    if (world) squadFor(world, this.groupId).wallRequests.clear();
    this.broken.clear();
    this.grace = 0;
    this.met = true;
    this.duel = this.bow = null;
    this.bowTurns.clear();
    this.whites.clear();
    this.from = this.fromNext;
    this.refilled.clear();
    this.refillSeen.clear();
    this.stopWatching?.();
    this.setOff.clear();
    this.stoodOn.clear();
    this.openFor.clear();
    this.lastFall.clear();
    this.due = [];
    this.streams = [];
    this.signs = [];
    if (world && this.tides) for (const id of this.tides.spec.of.flat()) forgetFan(world, id);
    this.bindTideTurn(null);
    this.tides = undefined;
    this.lakeLater = undefined;
    this.returnSign = undefined;
    this.tryReturnAt = 0;
    if (world) this.clearBridge(world);
    this.led.clear();
    this.released.clear();
    this.outOf.clear();
    this.unseen.clear();
    this.casterFloor = false;
    this.casterPaceUntil = -Infinity;
    this.casterWasCasting = false;
    this.casterHeld = null;
  }
  /** Is `id` in any act's company or wave (brought in when its act opens, not pre-spawned at level load)? */
  deferred(id: number): boolean {
    return this.actOf.has(id);
  }
  /** Is it a fault if this one is not in the game? (One of a company comes with his act and takes his time, and leaves as it breaks.) */
  expects(id: number): boolean {
    if (this.broken.has(id) || (this.whose.get(id) ?? this.from) < this.from) return false;
    if (!this.actOf.has(id) || this.landed.has(id)) return true;
    return this.unarrived(id);
  }
  /** One of the mains who was called and has not come in all that time: without him the act could never be over. */
  unarrived(id: number): boolean {
    return this.called.has(id) && !this.landed.has(id) && !!this.acts[this.actOf.get(id)!].mains?.includes(id) && this.t - this.called.get(id)! >= GARDEN.arriveSec - 1e-9;
  }
  /** Its last keeper has fallen: whoever is left does not matter, unless the last act ends with all of its people (`ends`). */
  done(left: readonly Member[], fallen: ReadonlySet<number>): boolean {
    if (!this.keepers.size) return false;
    const last = this.acts.length - 1;
    for (let k = this.from; k <= last; k++) for (const id of mustsOf(this.acts[k])) if (!fallen.has(id)) return false;
    return this.acts[last].ends !== 'all' || (this.act > last && this.clear(last, new Set(left.map((a) => a.id)), fallen));
  }
  /** Who must have fallen for it to be won. */
  finals(): Iterable<number> {
    const last = this.acts.length - 1, { ends, second, mains } = this.acts[last], musts = this.acts.slice(this.from).flatMap(mustsOf);
    if (ends !== 'all') return musts;
    return [...musts, ...(second === undefined ? [] : [second]), ...this.roster(last).filter((id) => !mains?.length || this.called.has(id) || this.queued(id))];
  }
  /** IS THIS ACT OVER: its keeper has fallen, or all of its mains; with `ends: 'all'` everybody is down (with mains: they are, and at most GARDEN.stragglers of the others are left). */
  private clear(k: number, up: { has(id: number): boolean }, fallen: ReadonlySet<number>): boolean {
    const a = this.acts[k], all = a.ends === 'all', musts = mustsOf(a);
    if (!a.mains?.length && all) return this.allDown(k, up, fallen);
    if (!musts.length || !musts.every((id) => fallen.has(id))) return false;
    if (!all) return true;
    if (a.tides && this.tides?.pending()) return false;
    // (who comes for this very fall counts already)
    const soon = new Set((a.later ?? []).filter((l) => !this.setOff.has(l) && this.setOffByFall(l, fallen)).flatMap((l) => l.ids));
    // (`leaves`: the captain, 25 Dec, of spring: "won when the last blade of the second half is down"; summer: every blade and the sorcerer, the archers break off)
    const left = this.people(k).filter((id) => !a.leaves?.includes(id) && !fallen.has(id) && !this.broken.has(id) && (soon.has(id) || this.queued(id) || this.coming(id, fallen) || (up.has(id) && (this.called.has(id) || !this.actOf.has(id)))));
    // Once no tide is pending, fight everyone here except named leavers and lost pursuers.
    if (a.tides?.endWithMains) return !left.some(id => this.tides?.counts(id));
    if (a.tides?.breathSec !== undefined) return left.filter(id => this.tides?.counts(id)).length <= GARDEN.stragglers;
    return left.length <= GARDEN.stragglers;
  }
  private areDown(ids: readonly number[], fallen: ReadonlySet<number>): boolean {
    return ids.length > 0 && ids.every((id) => fallen.has(id));
  }
  /** A fall also crosses every health mark skipped by the killing blow. */
  private setOffByFall({ when }: ActLater, fallen: ReadonlySet<number>): boolean {
    if (when.kind === 'fallenCount') return when.ids.filter(id => fallen.has(id)).length >= when.count;
    return when.kind === 'allFallen' ? this.areDown(when.ids, fallen) : fallen.has(when.id);
  }
  /** Is he to come, and not called yet? */
  private queued(id: number): boolean {
    return this.wall.includes(id) || this.other.includes(id) || [...this.due, ...this.streams, ...this.signs].some((q) => q.ids.includes(id));
  }
  /** Is everybody of this act down? (One who was called and never came is not waited for, as everywhere: GARDEN.arriveSec.) */
  private allDown(k: number, up: { has(id: number): boolean }, fallen: ReadonlySet<number>): boolean {
    const { keeper, second } = this.acts[k];
    return [keeper, second].every((id) => id === undefined || fallen.has(id))
      && this.roster(k).every((id) => fallen.has(id) || (this.called.has(id) && !this.landed.has(id) && !up.has(id) && !this.coming(id, fallen)));
  }
  /** Is he kept from beginning anything by the garden itself, though he does not wait: the second, an archer whose turn it is not, or a caster held off the top? */
  kept(id: number): boolean {
    return this.standing?.id === id || this.benched.has(id) || this.casterHeld === id;
  }
  /** Does he already wait, or has he broken off? Then an entrance changes nothing for him. */
  aside(id: number): boolean {
    return this.waiting.has(id) || this.broken.has(id);
  }
  /** Is he of the act that is open: its keeper, or one of its company who has been called? */
  newcomer(id: number): boolean {
    return this.act > 0 && (this.leads(id) || (this.actOf.get(id) === this.act - 1 && this.called.has(id) && !this.broken.has(id)));
  }
  /** Has an act opened in this attempt? */
  get begun(): boolean {
    return this.act > 0;
  }
  /** Is he of the act that is open: its keeper, his second, one of its company, mains or later waves, whether he has come or not? */
  inOpenAct(id: number): boolean {
    return this.act > 0 && this.whose.get(id) === this.act - 1;
  }
  /** A placed main can have a mid-act entrance rather than the keeper's opening one. */
  calledMain(id: number): boolean {
    return this.called.has(id) && !!this.acts[this.act - 1]?.mains?.includes(id);
  }
  counted(): boolean {
    return !!this.acts[this.act - 1]?.later?.some(l => l.when.kind === 'fallenCount' && l.from?.length);
  }
  /** Only an act with its own boxes can put the fight in close quarters. */
  closeQuarters(p: Vec3): boolean {
    return this.acts[this.act - 1]?.closeQuarters?.some(b => boxContains(b, p)) ?? false;
  }
  /** The keeper of the act that is open; undefined: it has none, or nothing is open. */
  keeper(): number | undefined {
    return this.act > 0 ? this.acts[this.act - 1].keeper : undefined;
  }
  /** ... and his second. */
  second(): number | undefined {
    return this.act > 0 ? this.acts[this.act - 1].second : undefined;
  }
  /** Nobody of it waits any more (it is won, at rest or starts over), and no act's ground is the battle's. */
  dismiss(world: PhysicsWorld, now: number): void {
    this.freeReturn(world, now);
    this.bindTideTurn(null);
    this.warnedAt.clear();
    squadFor(world, this.groupId).turn?.setLaneSep(null);
    squadFor(world, this.groupId).turn?.setLaneGap(null);
    if (this.moves) {
      this.arrived.clear();
      setArrivedInAct(world, this.groupId, null);
      setActiveActGround(world, this.groupId, null);
    }
    this.freeLeader(world);
    if (this.casterHeld !== null) {
      squadFor(world, this.groupId).turn?.hold(this.casterHeld, now);
      this.casterHeld = null;
    }
    this.casterFloor = false;
    this.casterPaceUntil = -Infinity;
    this.casterWasCasting = false;
    if (this.quarters) {
      const { turn } = squadFor(world, this.groupId);
      for (const id of [...this.benched, ...(this.standing ? [this.standing.id] : [])]) turn?.hold(id, now);
      for (const { keeper, second } of this.acts) if (second !== undefined) for (const id of [keeper, second]) if (id !== undefined) setStandsBy(world, id, false);
      this.benched.clear();
      this.standing = null;
    }
    for (const id of this.watching) setStandsBy(world, id, false);
    this.watching.clear();
    if (!this.waiting.size) return;
    const { turn } = squadFor(world, this.groupId);
    for (const id of this.waiting) {
      setCompanyWaits(world, id, false);
      turn?.hold(id, now);
    }
    this.waiting.clear();
  }
  /** Each step of the fight. */
  step(ctx: SimContext, left: readonly Member[], fallen: ReadonlySet<number>, turn: SharedTurn | null, out: BattleStep): void {
    const up = new Map(left.map((a) => [a.id, a]));
    for (const a of left) if (isPhantom(a)) this.phantomIds.add(a.id);
    this.t += ctx.dt;
    this.actT += ctx.dt;
    this.claim(ctx.physics); // (also after a rest)
    // The game's WallWave can still be choosing after arriveSec. Don't give its places to a refill
    // while it asks; on timeout breakOff cancels the queued wave BEFORE those places are reused.
    const requests = squadFor(ctx.physics, this.groupId).wallRequests;
    this.choosingWall.clear();
    if (requests.size && this.counted()) for (const [id, seconds] of requests) {
      if (!this.called.has(id) || up.has(id) || fallen.has(id) || this.broken.has(id)) continue;
      if (seconds < GARDEN.wallRequestSec - 1e-9) this.choosingWall.add(id);
      else if (this.leave(ctx, id, undefined, turn)) (out.breakOff ??= []).push({ groupId: this.groupId, ids: [id] });
    }
    requests.clear();
    // Use the first fighting frame's player, clock and complete set of survivors, never the film's.
    // Battles.step continues past held runs before calling Garden.step, so this clock
    // stands throughout the film. No shell callback? The first fighting
    // step is the opening's hard stop. Later followers have the ordinary arrival budget.
    for (const [id, meeting] of this.intercept) {
      if (fallen.has(id)) {
        this.intercept.delete(id);
        setBridgeFight(ctx.physics, id);
      } else if (this.t - meeting.activeAt >= 3 - 1e-9) {
        // The shell resumes the way. Don't let a stale report pin the same tide again.
        meeting.expired = true;
        this.resumeWay(ctx.physics, id);
      } else {
        const a = up.get(id);
        if (a) this.rouse(ctx, a);
      }
    }
    for (const [id, { k, until }] of this.led) if (fallen.has(id) || this.t >= until) {
      this.led.delete(id);
      this.released.set(id, k);
    }
    if (this.released.size && this.tides) {
      const batches = new Map<number, number[]>();
      for (const [id, k] of this.released) {
        if (fallen.has(id) || this.broken.has(id)) continue;
        if (!batches.has(k)) batches.set(k, []);
        batches.get(k)!.push(id);
      }
      this.released.clear();
      for (const [k, ids] of batches) this.fan(ctx, this.tides.place(k), ids, this.tides.spec.of[k]);
    }
    // who has come down, and is after him from then on (only those called, never those still waiting on the wall)
    for (const id of this.called.keys()) {
      const a = up.get(id);
      if (!a || this.led.has(id) || this.landed.has(id) || this.broken.has(id) || (!this.posted.has(id) && !onGround(this.floor, a.pos.x, a.pos.z))) continue;
      this.landed.add(id);
      if (this.tides) fanRun(ctx, a);
      const joinAt = ctx.time + (this.acts[this.actOf.get(id)!].caster === id ? GARDEN.warpQuietSec : BATTLE.joinAfter);
      const hidden = this.unseen.get(id);
      if (hidden) hidden.joinAt = joinAt;
      this.holdTo(turn, id, joinAt);
      this.rouse(ctx, a);
    }
    if (this.tides && this.fellT === null) {
      this.tides.stopIfWon(fallen, this.called);
      if (this.tides.spec.breathSec !== undefined && ctx.player) {
        const p = ctx.player.pos;
        for (const ids of this.tides.spec.of) for (const id of ids) {
          const admitted = this.called.get(id);
          if (admitted === undefined || fallen.has(id)) continue;
          const a = up.get(id), d = a ? distXZ(a.pos, p) : Infinity;
          // Bows use the lane's own draw check below, not another ray or a guess from distance.
          const near = !!a && !isArcher(a) && Math.abs(a.pos.y - p.y) <= NINJA_AI.meleeLevel && d <= (isPhantom(a) ? PHANTOM_AI.groundLeapMax : slashReach());
          this.tides.track(id, this.t, admitted, d, near, this.led.has(id));
        }
      }
    }
    // THE ACTS
    if (this.act === 0) {
      this.leaveOut(ctx, up, fallen, turn, out);
      this.open(ctx, up, turn, out);
    } else {
      const { keeper, ends, mains } = this.acts[this.act - 1], all = ends === 'all' || !!mains?.length;
      this.setLater(ctx, up, fallen);
      if (all ? this.fellT !== null || this.clear(this.act - 1, up, fallen) : keeper !== undefined && fallen.has(keeper)) {
        if (this.fellT === null) {
          this.disband(ctx, up, fallen, turn, out);
          this.tellWon(out, this.act);
          this.fellT = 0;
          this.claim(ctx.physics);
        } else this.fellT += ctx.dt;
      }
      const living = (id: number) => !fallen.has(id) && (up.has(id) || this.coming(id, fallen) || this.queued(id));
      const over = keeper === undefined && !all
        ? this.roster(this.act - 1).filter(living).length <= GARDEN.act2AtReds || this.actT >= GARDEN.act1FallbackSec - 1e-9
        : this.fellT !== null && this.fellT >= GARDEN.actGapSec - 1e-9;
      if (over && this.act < this.acts.length) {
        if (this.fellT === null) this.tellWon(out, this.act); // (one without a keeper: it is over as the next opens)
        this.open(ctx, up, turn, out);
      }
    }
    // whose act has not come yet waits, and who of the open one has not been called (also after a rest, or put there by the level)
    this.acts.forEach(({ keeper, second }, k) => {
      if (k < this.act) return;
      if (keeper !== undefined && up.has(keeper)) this.wait(ctx, keeper, turn);
      if (second !== undefined && up.has(second)) this.wait(ctx, second, turn);
      for (const id of [...this.extras(k), ...this.roster(k)]) if (up.has(id)) this.wait(ctx, id, turn);
    });
    for (const id of [...this.wall, ...this.other]) if (up.has(id)) this.wait(ctx, id, turn);
    const big = isV3(this.acts[this.act - 1]);
    if (big) {
      for (const id of this.roster(this.act - 1)) if (up.has(id) && !this.called.has(id) && !this.broken.has(id)) this.wait(ctx, id, turn);
      if (this.actT === 0) this.tides?.stopIfWon(fallen, this.called);
      // A break from the crowd, not the main. Keep his handoff and its deadline; give
      // interrupted small batches their full sign again behind the next four.
      const breathing = this.fellT === null && this.tides?.breathing(this.t, fallen);
      if (this.tides && (this.tides.pending() || this.tides.reserved(this.t)) && this.fellT === null) {
        const main = (id: number) => this.acts[this.act - 1].mains?.includes(id) || this.lakeDue(id);
        if (breathing) for (let i = this.signs.length - 1; i >= 0; i--) {
          const s = this.signs[i], ids = s.ids.filter(id => !main(id));
          if (!ids.length) continue;
          this.streams.unshift({ ids, from: [s.hideId], batch: ids.length, signSec: GARDEN.hideSignSec, whole: true });
          if (s.ids.length === ids.length) this.signs.splice(i, 1);
          else s.ids = s.ids.filter(main);
        }
        // A door main reserves his own place. Even an already signed main comes on time.
        if (this.other.some(main) || this.wall.some(main)) this.send(ctx, up, fallen, turn, out, true);
        if (this.streams.some(q => q.ids.some(main)) || (this.tides.reserved(this.t) && this.signs.length)) this.emerge(ctx, up, fallen, turn, out, true);
        if (!breathing && this.tides.pending()) this.surge(ctx, up, fallen, turn, out);
      }
      const hold = breathing || this.tides?.reserved(this.t);
      // (the opening's company comes with the entrance: the first tide's sign, which starts in the same step, does not keep it back)
      if (!hold || this.actT === 0) this.send(ctx, up, fallen, turn, out);
      this.refill(up, fallen);
      if (!hold) this.emerge(ctx, up, fallen, turn, out);
      if (this.acts[this.act - 1]?.roams && this.tides) this.regroup(ctx, up, turn, out, !!hold);
    } else this.call(ctx, up, fallen, turn, out);
    this.hush(turn);
    if (this.quarters && this.act > 0) {
      this.meet(ctx, up);
      this.change(ctx, up, fallen, turn);
      this.bows(ctx, up, turn);
      this.loose(ctx, up, turn);
    }
    if (this.unseen.size) this.untilSeen(ctx, up, fallen, turn);
    this.holdCaster(ctx, up, fallen, turn);
    this.holdLeader(ctx, up, fallen, turn);
    // After landings, withdrawals and the change of act. A call alone never binds the way in.
    if (this.moves) {
      this.arrived.clear();
      if (!this.between()) for (const { id } of left) if (this.activeInAct(id)) this.arrived.add(id);
    }
    // THE TURN: whose act it is, who needs a place near him, and whose every second far turn is
    // (the keeper is down and others of its mains are not: the first of them has his place. Whoever has it must not be one of the ring too, or he would wait for a place for ever)
    let now = this.duel?.on ?? this.keeper();
    const caster = this.acts[this.act - 1]?.caster;
    // (nor has one who stands by it: nobody would press from it)
    const watching = (id: number) => up.get(id)?.holdsOff?.();
    if (now !== undefined && (this.stands.has(now) || watching(now))) now = undefined;
    if (big && (now === undefined || !up.has(now))) now = this.acts[this.act - 1].mains?.find((id) => up.has(id) && !watching(id) && !this.stands.has(id) && !this.waiting.has(id) && !this.broken.has(id) && !this.far.has(id));
    turn?.stage(now !== undefined && up.has(now) ? now : null, new Set([...this.called.keys()].filter((id) => id !== now && !watching(id) && !this.broken.has(id) && !this.far.has(id) && (!up.has(id) || onFoot(up.get(id)!)))), this.acts[this.act - 1]?.press);
    turn?.setLaneSep(this.fellT === null ? this.acts[this.act - 1]?.laneSep ?? null : null);
    turn?.setLaneGap(this.fellT === null ? this.acts[this.act - 1]?.laneGap ?? null : null);
    let share = caster !== undefined && this.casterHeld !== caster && up.has(caster) && this.landed.has(caster) && !this.broken.has(caster) && !this.stands.has(caster) ? caster : null;
    // Autumn's Sorceress is placed, not called, so she never enters `landed`. Only the act's own keeper can inherit the share, not a second or another main.
    if (caster === undefined && this.fellT === null) {
      const k = this.keeper();
      if (k !== undefined && this.far.has(k) && up.has(k) && !this.aside(k) && !this.kept(k) && !this.stands.has(k)) share = k;
    }
    turn?.farShare(share);
    this.bindTideTurn(this.tides && this.fellT === null ? turn : null);
  }
  /** TOWER-TOP CASTER HOLD (act.casterHold; Lead b85e9590, 50d35525): while `whileAlive` lives and the player's last grounded
   *  floor lies inside `box`, hold `caster` on the far lane (a jump on the top keeps the hold; hanging at the rim does not;
   *  an already-open cast is not cut off). Releases on the exact step `whileAlive` falls or the player lands outside `box`. */
  private holdCaster(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>, turn: SharedTurn | null): void {
    const ch = this.act > 0 && this.fellT === null ? this.acts[this.act - 1].casterHold : undefined;
    const p = ctx.player;
    if (ch && p?.alive() && p.view().grounded) this.casterFloor = standsOn(p, [ch.box]);
    const ready = !!ch && (!this.actOf.has(ch.caster) || this.landed.has(ch.caster));
    const hold = !!ch && ready && this.casterFloor && !fallen.has(ch.whileAlive) && up.has(ch.whileAlive) && up.has(ch.caster) && !this.waiting.has(ch.caster) && !this.broken.has(ch.caster) && !this.stands.has(ch.caster);
    let resting = false;
    if (hold && ch.rest !== undefined) {
      const casting = !!turn?.holds(ch.caster);
      if (this.casterWasCasting && !casting) this.casterPaceUntil = ctx.time + ch.rest;
      this.casterWasCasting = casting;
      resting = !!turn?.holds(ch.whileAlive) || ctx.time < this.casterPaceUntil - 1e-9;
      // hold() replaces, not extends. Don't take over the warp's 1.5 s of quiet:
      // a short knight turn would otherwise release the caster early.
      if (this.casterHeld === null && turn?.heldBack(ch.caster, ctx.time)) return;
    } else {
      this.casterWasCasting = false;
      this.casterPaceUntil = -Infinity;
    }
    if (hold && (ch.rest === undefined || resting)) {
      this.casterHeld = ch.caster;
      turn?.hold(ch.caster, Infinity);
    } else if (this.casterHeld !== null) {
      const id = this.casterHeld;
      this.casterHeld = null;
      if (!this.waiting.has(id) && !this.broken.has(id) && !this.stands.has(id) && (!this.actOf.has(id) || this.landed.has(id))) turn?.hold(id, ctx.time);
    }
  }
  /** THE LEADER WAITS (act.leaderHold). The mark is set anew in every step: a blow marks whoever stands by as struck, and this one must not join for it. */
  private holdLeader(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>, turn: SharedTurn | null): void {
    const h = this.act > 0 && this.fellT === null ? this.acts[this.act - 1].leaderHold : undefined;
    if (h && up.has(h.id) && !this.waiting.has(h.id) && !this.broken.has(h.id) && h.fallen.filter((id) => fallen.has(id)).length < h.count && !(h.withTide && this.tides?.spec.of[h.withTide - 1]?.some((id) => this.called.has(id)))) {
      this.leaderHeld = h.id;
      setStandsBy(ctx.physics, h.id, true);
      turn?.hold(h.id, ctx.time + GARDEN.leaderGathers);
    } else {
      if (h && this.leaderHeld === h.id) up.get(h.id)?.stepForth?.();
      this.freeLeader(ctx.physics);
    }
  }
  private freeLeader(world: PhysicsWorld): void {
    if (this.leaderHeld === null) return;
    setStandsBy(world, this.leaderHeld, false);
    this.leaderHeld = null;
  }
  private claim(world: PhysicsWorld): void {
    if (!this.moves || this.act <= 0) return;
    const between = this.between();
    setActiveActGround(world, this.groupId, between ? this.floor : this.fightGround());
    setArrivedInAct(world, this.groupId, between ? null : this.arrived);
  }
  /** AN ACT ON A GROUND OF ITS OWN opened while he was elsewhere, and nobody could be told of him across its edge: they are as he comes. */
  private meet(ctx: SimContext, up: ReadonlyMap<number, Member>): void {
    const p = ctx.player;
    if (this.met || !p || !onActiveGround(ctx.physics, this.spec, p.pos.x, p.pos.z, p.pos.y)) return;
    this.met = true;
    for (const [id, a] of up) if (!this.waiting.has(id) && !this.broken.has(id) && (this.leads(id) || this.landed.has(id))) this.rouse(ctx, a);
  }
  /** Is `id` an active fighting member of the currently open act (arrived main/keeper/second or landed company/wave/refill member — never one still in hiding, waiting for his sign, broken, or standing by)? */
  activeInAct(id: number): boolean {
    if (this.act <= 0 || this.waiting.has(id) || this.broken.has(id) || this.standing?.id === id) return false;
    return this.leads(id) || this.landed.has(id);
  }
  /** THE KEEPER AND HIS SECOND (`second`): one fights, the other stands by, begins nothing and turns the blow that calls him. They change places after so many hits on the one who fights, so many s,
   *  a blow on the one who stands by, or the fighter's fall. Who has a warning or a strike under way ends it first, and may be hurt until then. */
  private change(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>, turn: SharedTurn | null): void {
    const { keeper, second } = this.acts[this.act - 1], world = ctx.physics, hp = (a: Member): number => a.hp?.() ?? 1;
    if (keeper === undefined || second === undefined || this.fellT !== null) return;
    if (this.stands.has(keeper) || this.stands.has(second)) return; // (they take turns once both have joined)
    let d = (this.duel ??= { on: keeper, t: 0, hits: 0, hp: NaN });
    const he = up.get(d.on), next = d.on === keeper ? second : keeper, fresh = up.get(next);
    if (he) {
      d.t += ctx.dt;
      if (hp(he) < d.hp) d.hits++;
      d.hp = hp(he);
    }
    const marked = struckStandingBy(world, next) !== null, struck = !!fresh && this.standing?.id === next && (marked || hp(fresh) < this.standing.hp);
    if (fresh && (fallen.has(d.on) || struck || d.hits >= GARDEN.duelSwapHits || d.t >= GARDEN.duelSwapSec - 1e-9)) {
      if (this.standing && !marked) setStandsBy(world, next, false); // (struck: the mark stays, it turns the rest of that step)
      this.standing = null;
      d = this.duel = { on: next, t: 0, hits: 0, hp: hp(fresh) };
      turn?.hold(next, ctx.time + BATTLE.joinAfter);
      this.rouse(ctx, fresh);
    }
    const rest = d.on === keeper ? second : keeper, a = up.get(rest);
    if (!a || turn?.holds(rest)) return;
    if (!this.standing) {
      setStandsBy(world, rest, true);
      this.standing = { id: rest, hp: hp(a) };
    }
    turn?.hold(rest, Infinity);
  }
  /** ONE ARCHER OF AN ACT SHOOTS AT A TIME. Losing the line gives up a nomination, never an open draw. */
  private bows(ctx: SimContext, up: ReadonlyMap<number, Member>, turn: SharedTurn | null): void {
    const order = this.roster(this.act - 1), b = this.bow;
    const all = order.filter((id) => !this.stands.has(id) && this.called.has(id) && !this.broken.has(id) && up.has(id) && isArcher(up.get(id)!));
    // Freeze the nomination and its clock, not a draw or arrow already in progress.
    // reserved includes the full wall sign even though its four are already admitted.
    const rest = this.tides?.spec.breathHoldsBows && this.tides.spec.breathSec !== undefined && this.tides.reserved(this.t);
    const landed = all.filter((id) => this.landed.has(id));
    for (const id of landed) if (!this.bowTurns.has(id)) this.bowTurns.set(id, { joinAt: ctx.time + BATTLE.joinAfter, held: -Infinity, drew: -Infinity });
    if (b && landed.includes(b.id) && turn?.holds(b.id)) {
      if (!b.shot) {
        this.bowTurns.get(b.id)!.drew = this.t;
        b.shot = true;
      }
    } else if (!rest) {
      if (b) b.t += ctx.dt;
      const expired = !!b && !b.shot && b.t >= GARDEN.archerSec - 1e-9;
      const keep = b && !b.shot && !expired && landed.includes(b.id);
      let next: number | undefined;
      if (!landed.some((id) => up.get(id)!.couldDraw)) {
        // Original roster rotation for actors without the question.
        const i = b ? order.indexOf(b.id) + 1 : 0;
        next = keep ? b.id : [...order.slice(i), ...order.slice(0, i)].find((id) => landed.includes(id));
      } else {
        const could = (id: number) => {
          const ready = up.get(id)!.couldDraw?.(ctx) ?? true;
          if (ready) this.tides?.inReach(id, this.t);
          return ready;
        };
        const visible = (id: number) => inMemberPicture(ctx, up.get(id)!);
        // A visible nominee keeps her turn. Reconsider an unseen one as soon as another comes into view.
        const incumbent = keep && could(b.id) ? b.id : undefined;
        if (incumbent !== undefined && visible(incumbent)) next = incumbent;
        else {
          const ready = landed.filter((id) => keep && id === b.id ? id === incumbent : could(id)), seen = ready.filter(visible);
          // Keep an unseen nomination until its cap if nobody ready comes into view. Rotate only on a hand-off.
          if (incumbent !== undefined && !seen.length) next = incumbent;
          else for (const id of seen.length ? seen : ready) {
            // Longest without a nomination, even one that ended without a shot. Break ties by draw, then roster.
            const a = this.bowTurns.get(id)!, best = next === undefined ? null : this.bowTurns.get(next)!;
            if (!best || a.held < best.held || (a.held === best.held && a.drew < best.drew)) next = id;
          }
        }
      }
      if (!keep || next !== b.id) {
        this.bow = next === undefined ? null : { id: next, t: 0, shot: false };
        if (next !== undefined) this.bowTurns.get(next)!.held = this.t;
      }
    }
    for (const id of all) if (id !== this.bow?.id || (rest && !turn?.holds(id))) {
      this.benched.add(id);
      turn?.hold(id, Infinity);
    } else if (this.benched.delete(id)) {
      // Keep the original arrival delay, not a fresh delay for each hand-off.
      turn?.hold(id, up.get(id)!.couldDraw ? this.bowTurns.get(id)!.joinAt : ctx.time + BATTLE.joinAfter);
    }
    for (const id of this.benched) if (!all.includes(id)) this.benched.delete(id);
  }
  /** Is `id` a white (phantom) ninja (known from level spawns or live actor view)? */
  private isWhite(id: number, up: ReadonlyMap<number, Member>): boolean {
    return this.phantomIds.has(id) || (up.has(id) && isPhantom(up.get(id)!));
  }
  /** Max active non-main whites in the open act now: `act.whitesUp ?? GARDEN.whitesUp.kept` while a main lives, `after` once all mains fall. */
  private whitesLimit(up: ReadonlyMap<number, Member>): number {
    const { keeper, second, mains = [], whitesUp } = this.acts[this.act - 1];
    const mainAlive = [keeper, second, ...mains].some((id) => id !== undefined && up.has(id));
    return mainAlive ? (whitesUp ?? GARDEN.whitesUp.kept) : Math.max(GARDEN.whitesUp.after, whitesUp ?? 0);
  }
  /** SO MANY WHITES UP AT A TIME (act.whitesUp ?? GARDEN.whitesUp): the others of the act wait, as whoever has not been called, and one comes for each that falls. */
  private loose(ctx: SimContext, up: ReadonlyMap<number, Member>, turn: SharedTurn | null): void {
    const { mains = [] } = this.acts[this.act - 1], most = this.whitesLimit(up);
    const all = this.roster(this.act - 1).filter((id) => !mains.includes(id) && !this.stands.has(id) && this.called.has(id) && !this.broken.has(id) && up.has(id) && isPhantom(up.get(id)!));
    for (const id of this.whites) if (!all.includes(id)) this.whites.delete(id);
    for (const id of all) {
      if (this.whites.has(id)) continue;
      if (this.whites.size >= most) {
        this.wait(ctx, id, turn);
        turn?.hold(id, Infinity); // (one who has just come down was given a shorter one)
        continue;
      }
      this.whites.add(id);
      if (!this.waiting.has(id)) continue;
      this.join(ctx, id, up.get(id), turn);
      this.rouse(ctx, up.get(id)!);
    }
  }
  /** Called, and not on the floor yet, but not for too long: a place is kept for him. */
  private coming(id: number, fallen: ReadonlySet<number>): boolean {
    const at = this.called.get(id);
    return at !== undefined && !this.landed.has(id) && !this.broken.has(id) && !fallen.has(id)
      && (this.choosingWall.has(id) || this.t - at < GARDEN.arriveSec - 1e-9);
  }
  /** WHO COMES NOW: as many as there are places on the floor. Down the walls two at a time, and the next pair when the last is down; by the other ways all at once. */
  private call(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>, turn: SharedTurn | null, out: BattleStep): void {
    if (!this.wall.length && !this.other.length) return;
    const floor = [...this.landed].filter((id) => !this.broken.has(id) && up.has(id) && onGround(this.floor, up.get(id)!.pos.x, up.get(id)!.pos.z)).length, keeper = this.keeper(), second = this.second();
    const coming = [...this.called.keys()].filter((id) => this.coming(id, fallen));
    let room = GARDEN.floorRedsCap - floor - coming.length - (keeper !== undefined && up.has(keeper) ? 1 : 0) - (second !== undefined && up.has(second) ? 1 : 0);
    const take = (from: number[], most: number): number[] => {
      const k = this.actOf.get(from[0])!, other = from.findIndex((id) => this.actOf.get(id) !== k);
      const ids = from.splice(0, Math.min(most, room, other < 0 ? from.length : other));
      room -= ids.length;
      for (const id of ids) {
        this.called.set(id, this.t);
        this.join(ctx, id, up.get(id), turn);
      }
      return ids;
    };
    if (this.other.length && room > 0) {
      const k = this.actOf.get(this.other[0])!, { caster } = this.acts[k], ids = take(this.other, Infinity);
      (out.arrivals ??= []).push({ groupId: this.groupId, act: k + 1, ids, ...(caster !== undefined && ids.includes(caster) ? { caster } : {}) });
    }
    if (this.wall.length && room > 0 && !coming.some((id) => this.byWall.has(id))) {
      const k = this.actOf.get(this.wall[0])!;
      (out.waves ??= []).push({ groupId: this.groupId, wave: k + 1, ids: take(this.wall, GARDEN.waveStep) });
    }
  }
  // -------------------------------------------------------------------------------- the big waves (GardenActV3)
  /** Who of the acts is up or on his way, or has his sign shown: `all`, without the mains, the keeper and his second (`fodder`), and those its swell counts (`swell`: its `ids`, or else the fodder). */
  private living(up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>): { all: number; free: number; fodder: number; swell: number } {
    const { keeper, second, mains = [], swell } = this.acts[this.act - 1];
    const ids = new Set([...this.called.keys()].filter((id) => !fallen.has(id) && (up.has(id) || this.coming(id, fallen))));
    for (const s of this.signs) for (const id of s.ids) ids.add(id);
    for (const id of [keeper, second, ...this.extras(this.act - 1)]) if (id !== undefined && up.has(id)) ids.add(id);
    const there = [...ids].filter((id) => !this.broken.has(id));
    const fodder = there.filter((id) => id !== keeper && id !== second && !mains.includes(id)).length;
    return { all: there.length, free: this.tides?.freePlaces(there) ?? 0, fodder, swell: swell?.ids ? there.filter((id) => swell.ids!.includes(id)).length : fodder };
  }
  private room(up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>): number {
    // A pursuer closing again takes his place back immediately. Negative room holds admissions, never removes anyone.
    const { all, free } = this.living(up, fallen);
    return Math.min(this.acts[this.act - 1].maxAlive ?? GARDEN.maxAlive, this.tides ? GARDEN.maxAlive : GARDEN.maxAliveCap) - all + free;
  }
  /** WHO COMES NOW IN SUCH AN ACT, but for the hiding places: as call(), with its own limit (`maxAlive`), and its company and wave only as far as its `swell` lets them. The mains go first, and no swell holds them,
   *  unless its `ids` name them: then they wait for its second cap, and go first from there on. */
  private send(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>, turn: SharedTurn | null, out: BattleStep, mainsOnly = false): void {
    if (!this.wall.length && !this.other.length) return;
    const open = this.act - 1, { swell, mains = [] } = this.acts[open], stock = new Set(this.stock(open));
    const counted = this.counted();
    // The opening company is already promised. Later waves (including direct calls) and returns wait for the due four.
    if (!mainsOnly && this.actT > 0 && this.tides?.due) return;
    let room = this.room(up, fallen), fodder = Infinity, tier = 2;
    // Save the next free places for the whole group at the gate, not for individual replacements.
    const reserved = counted ? this.streams.reduce((n, q) => n + (q.whole ? q.ids.length : 0), 0) : 0;
    const extra = counted && !this.tides && (this.acts[open].maxAlive ?? GARDEN.maxAlive) < GARDEN.maxAliveCap ? 1 : 0;
    if (swell) {
      const he = up.get(swell.of), part = fallen.has(swell.of) ? 0 : he?.hp && he.maxHp ? he.hp() / he.maxHp() : 1;
      tier = part > swell.at[0] ? 0 : part > swell.at[1] ? 1 : 2;
      fodder = swell.caps[tier] - this.living(up, fallen).swell;
    }
    const take = (from: readonly number[], most: number): number[] => {
      const k = this.actOf.get(from[0]), of = from.filter((id) => this.actOf.get(id) === k && (!mainsOnly || mains.includes(id) || this.lakeDue(id))), ids: number[] = [];
      for (const id of [...of.filter((q) => mains.includes(q)), ...of.filter((q) => !mains.includes(q))]) {
        if (ids.length >= most || room <= (mains.includes(id) ? -extra : reserved)) break;
        const main = mains.includes(id), swells = swell?.ids ? swell.ids.includes(id) : stock.has(id) && !main;
        // (he by whose health it goes is never kept for it: it would not go down before he comes)
        if (swells && (fodder <= 0 || (main && tier === 0 && id !== swell?.of))) continue;
        if (swells) fodder--;
        room--;
        ids.push(id);
        this.admit(ctx, id, up, turn);
      }
      return ids;
    };
    if (this.other.length) {
      const k = this.actOf.get(this.other[0])!, ids = take(this.other, Infinity);
      this.other = this.other.filter((id) => !ids.includes(id));
      if (ids.length) this.arrive(out, k, ids);
    }
    if (this.wall.length && ![...this.called.keys()].some((id) => this.byWall.has(id) && this.coming(id, fallen))) {
      const k = this.actOf.get(this.wall[0])!, ids = take(this.wall, GARDEN.waveStep);
      this.wall = this.wall.filter((id) => !ids.includes(id));
      if (ids.length) (out.waves ??= []).push({ groupId: this.groupId, wave: k + 1, ids });
    }
  }
  private admit(ctx: SimContext, id: number, up: ReadonlyMap<number, Member>, turn: SharedTurn | null): void {
    this.called.set(id, this.t);
    if (this.watching.delete(id)) setStandsBy(ctx.physics, id, false);
    this.join(ctx, id, up.get(id), turn);
  }
  private arrive(out: BattleStep, k: number, ids: number[], hideId?: string): void {
    const { caster } = this.acts[k];
    (out.arrivals ??= []).push({ groupId: this.groupId, act: k + 1, ids, ...(caster !== undefined && ids.includes(caster) ? { caster } : {}), ...(hideId === undefined ? {} : { hideId }) });
  }
  /** One of its mains falls while another who has arrived is still up: once, so many that `to` of the fodder are up; with `for`, one for each of those who has fallen (`maxAlive` holds either way: emerge).
   *  A fall while the others have yet to come brings nobody, and is not made up for when they do. */
  private refill(up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>): void {
    const { refill, mains = [] } = this.acts[this.act - 1];
    if (!refill || this.fellT !== null || this.refilled.has(this.act - 1)) return;
    const fell = mains.filter((id) => fallen.has(id) && !this.refillSeen.has(id));
    for (const id of fell) this.refillSeen.add(id);
    // (one the level has put there already, but whose wave has not come, waits: he has not arrived)
    if (!fell.length) return;
    if (!handsOff(this.acts[this.act - 1], fell, fallen) && !mains.some((id) => up.has(id) && !this.waiting.has(id))) return;
    this.refilled.add(this.act - 1);
    const { for: posts } = refill;
    const ids = posts ? refill.ids.filter((_, i) => fallen.has(posts[i])) : refill.ids.slice(0, Math.max(0, refill.to - this.living(up, fallen).fodder));
    const own = ids.filter((id) => refill.own?.includes(id));
    this.other.push(...own);
    this.hide(own.length ? ids.filter((id) => !own.includes(id)) : ids, refill.from, refill.batch, refill.signSec);
  }
  /** They wait in these hiding places for their sign. (None of them is there: they come as a company does, or nobody would ever see them.) */
  private hide(ids: readonly number[], from: readonly string[], batch: number = GARDEN.hideBatch, signSec: number = GARDEN.hideSignSec): void {
    const places = from.filter((id) => this.hides.has(id));
    if (places.length) this.streams.push({ ids: [...ids], from: places, batch: Math.max(1, batch), signSec });
    else this.other.push(...ids);
  }
  /** Only split triggers listen for blows either way. A guard's blow, a parry or an old wound cannot bring the siege.
   *  And only an act with a ground of its own listens for its people's warnings (follows). One called off, `duration` 0, is none. */
  private watchEngagement(ctx: SimContext, act: GardenAct): void {
    this.stopWatching?.();
    const p = ctx.player, waves = act.later?.filter(({ when }) => when.kind === 'engagedOn' && when.fallbackBox);
    if (!p) return;
    const offs: (() => void)[] = [];
    if (act.ground || act.tides) offs.push(ctx.events.on('enemyTelegraph', ({ enemyId, duration }) => {
      if (duration > 0 && this.inOpenAct(enemyId)) {
        this.bridgeActivity(enemyId);
        this.warnedAt.set(enemyId, this.t);
        this.tides?.activity(enemyId, this.t);
        if (this.far.has(enemyId)) this.tides?.inReach(enemyId, this.t);
      }
    }));
    if (this.hides.size || waves?.length) offs.push(ctx.events.on('hit', ({ attackerId, targetId, damage }) => {
      if (damage <= 0) return;
      this.bridgeActivity(attackerId);
      this.bridgeActivity(targetId);
      // Only a real exchange with the player can reopen an expired crossing.
      const member = attackerId === p.id ? targetId : targetId === p.id ? attackerId : undefined;
      const meeting = member === undefined ? undefined : this.led.get(member)?.meeting;
      if (meeting) meeting.expired = false;
      this.tides?.activity(targetId, this.t);
      const hidden = attackerId === p.id && this.unseen.get(targetId);
      if (hidden) hidden.struck = true;
      if (!waves?.length) return;
      const other = attackerId === p.id ? targetId : targetId === p.id ? attackerId : null;
      for (const l of waves) {
        const w = l.when;
        if (w.kind === 'engagedOn' && other === w.id && boxContains(w.box, p.pos)) this.engaged.add(l);
      }
    }));
    if (!offs.length) return;
    this.stopWatching = () => {
      for (const off of offs) off();
      this.engaged.clear();
      this.warnedAt.clear();
      this.stopWatching = undefined;
    };
  }
  /** THE LATER WAVES of the open act: which are set off in this step, and who is due. */
  private setLater(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>): void {
    const { later } = this.acts[this.act - 1];
    if (!later?.length || this.fellT !== null) return;
    for (const l of later) {
      if (this.setOff.has(l)) continue;
      const w = l.when;
      // (whom he was to engage may fall elsewhere, or before the player ever stands there: they come all the same, or a main among them never would)
      if (w.kind === 'fallenCount') {
        if (!this.setOffByFall(l, fallen) && (w.orStruck === undefined || struckStandingBy(ctx.physics, w.orStruck) === null)) {
          if (!w.orAll || !this.areDown(w.orAll.ids, fallen)) continue;
          if (!this.lastFall.has(l)) this.lastFall.set(l, this.t);
          if (this.t < this.lastFall.get(l)! + w.orAll.afterSec - 1e-9) continue;
        }
      } else if (w.kind === 'healthAt') {
        const a = up.get(w.id);
        if (!fallen.has(w.id) && (!a?.hp || !a.maxHp || this.waiting.has(w.id) || a.hp() > a.maxHp() * w.fraction)) continue;
      } else if (!this.setOffByFall(l, fallen) && !this.engaged.has(l)) {
        if (w.kind === 'allFallen') continue;
        const open = (this.openFor.get(l) ?? 0) + ctx.dt, late = w.anywaySec !== undefined && open >= w.anywaySec - 1e-9;
        this.openFor.set(l, open);
        if (!late && !standsOn(ctx.player, [w.fallbackBox ?? w.box])) continue;
        const s = (this.stoodOn.get(l) ?? 0) + ctx.dt, he = up.get(w.id);
        this.stoodOn.set(l, s);
        // Single-box acts keep their original test: arriving there after a wound also counts.
        const struck = !w.fallbackBox && (struckStandingBy(ctx.physics, w.id) !== null || (!!he?.hp && !!he.maxHp && he.hp() < he.maxHp()));
        if (!late && !struck && s < (w.fallbackSec ?? GARDEN.engagedFallbackSec) - 1e-9) continue;
      }
      this.setOff.add(l);
      this.due.push({ ids: [...l.ids], from: l.from ?? [], at: this.t + (l.after ?? 0) });
    }
    for (const d of this.due) if (this.t >= d.at - 1e-9) {
      if (d.from.length && this.counted()) {
        // Keep the order in which groups came due, ahead of any remaining refill.
        const first = this.streams.findIndex(q => !q.whole);
        this.streams.splice(first < 0 ? this.streams.length : first, 0, { ids: d.ids, from: [...d.from], batch: d.ids.length, signSec: GARDEN.hideSignSec, whole: true });
      } else this.hide(d.ids, d.from);
    }
    this.due = this.due.filter((d) => this.t < d.at - 1e-9);
  }
  private fan(ctx: SimContext, hideId: string, ids: number[], lanes = ids): void {
      const { at, exit } = this.hides.get(hideId)!;
      spread(ctx, ids, at, exit, (c, actor, target, side, exact) => {
        if (!isArcher(actor)) return footPlace(c, this.spec, target);
        const taken: Vec3[] = [];
        for (const a of c.actors) if (a !== actor && a.alive() && isArcher(a)) {
          const claim = tideFan(a);
          taken.push(claim?.offset && !claim.released ? claim.target : a.pos);
        }
        return bowFanPlace(c, actor, target, taken, side, this.fightGround(), exact);
      }, (world, actor, x, z, y) => onActiveGround(world, this.spec, x, z, y, false)
        && (!isArcher(actor) || bowInside(this.fightGround(), x, z)), lanes);
  }
  private lakeDue(id: number): boolean {
    return !!this.lakeLater?.has(id) && !!this.tides?.reserved(this.t);
  }

  private returnSign?: { place: HidePlace; men: Member[]; until: number };
  private tryReturnAt = 0;

  private freeReturn(world: PhysicsWorld, now: number): void {
    if (!this.returnSign) return;
    for (const a of this.returnSign.men) {
      if (isNinja(a)) a.waitForReturn(false);
      setGathering(world, a.id, false);
      squadFor(world, this.groupId).turn?.hold(a.id, now);
    }
    this.returnSign = undefined;
  }

  /** The same living men, never new admissions. No new place under the cap, hit points or rewards. */
  private regroup(ctx: SimContext, up: ReadonlyMap<number, Member>, turn: SharedTurn | null, out: BattleStep, paused: boolean): void {
    const chain = this.tides!, clear = chain.spec.clear ?? 12;
    const eligible = (id: number) => chain.canReturn(id, this.t) && up.has(id) && isNinja(up.get(id)!) && this.landed.has(id) && !this.broken.has(id);
    const sign = this.returnSign;
    if (sign) {
      // A visible frame cancels the entire group. Even a momentary glimpse on the
      // last step earns a fresh three seconds, never an on-screen disappearance.
      const cancel = paused || !ctx.player || this.fellT !== null || sign.men.some(a => up.get(a.id) !== a || !eligible(a.id) || inMemberPicture(ctx, a));
      if (!cancel && this.t < sign.until - 1e-9) return;
      this.freeReturn(ctx.physics, ctx.time + BATTLE.joinAfter);
      this.tryReturnAt = this.t + 1; // no flicker even on a last-frame cancellation
      if (cancel) return;
      const group = sign.men;
      const feet = returnFeet(ctx, this.spec, sign.place, clear, group);
      if (!feet) return;
      group.forEach((a, i) => {
        Object.assign(a.pos, feet[i]);
        a.vel.x = a.vel.y = a.vel.z = 0;
        chain.returned(a.id);
        remind(ctx, a, ctx.player!.pos);
      });
      this.fan(ctx, sign.place.id, group.map(a => a.id));
      for (const a of group) fanRun(ctx, a);
      return;
    }
    if (paused || !ctx.player || this.fellT !== null || this.t < this.tryReturnAt - 1e-9) return;
    this.tryReturnAt = this.t + 0.25;
    const group: Member[] = [];
    for (const ids of chain.spec.of) for (const id of ids) {
      if (group.length === 4 || !eligible(id) || this.aside(id) || turn?.holds(id)) continue;
      const a = up.get(id)!;
      if (!inMemberPicture(ctx, a)) group.push(a);
    }
    if (!group.length) return;
    const p = ctx.player.pos;
    for (const place of nearestExits(this.hides.values(), p, clear, id => this.signs.some(s => s.hideId === id), !!this.lakeLater)) {
      const men = group.filter(a => helps(p, place.exit, a)).slice(0, place.maxAtOnce);
      if (!men.length || !returnFeet(ctx, this.spec, place, clear, men)) continue;
      const ids = men.map(a => a.id), forSec = GARDEN.hideSignSec;
      for (const a of men) {
        forgetFan(ctx.physics, a.id);
        turn?.hold(a.id, Infinity);
        setGathering(ctx.physics, a.id, true);
        if (isNinja(a)) a.waitForReturn(true);
      }
      this.returnSign = { place, men, until: this.t + forSec };
      (out.hideSigns ??= []).push({ groupId: this.groupId, hideId: place.id, sign: place.sign, at: { ...place.at }, exit: { ...place.exit }, ids: [...ids], forSec });
      return;
    }
  }
  /** One quiet clock per crossing, shared only by the members still being led. */
  private readonly intercept = new Map<number, BridgeMeeting>();
  private bridgeActivity(id: number): void {
    const meeting = this.intercept.get(id);
    if (meeting) meeting.activeAt = this.t;
  }
  private resumeWay(world: PhysicsWorld, id: number): void {
    if (!this.intercept.delete(id)) return;
    setBridgeFight(world, id);
    const led = this.led.get(id);
    if (led) led.until = this.t + GARDEN.arriveSec;
  }
  private clearBridge(world: PhysicsWorld): void {
    for (const id of this.intercept.keys()) setBridgeFight(world, id);
    this.intercept.clear();
  }
  private surge(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>, turn: SharedTurn | null, out: BattleStep): void {
    const chain = this.tides!, room = this.room(up, fallen), opening = this.actT === 0;
    const lead = (k: number, ids: number[], film: boolean) => {
      const hideId = chain.place(k), place = this.hides.get(hideId)!, { by, cover } = place;
      for (const id of ids) {
        this.admit(ctx, id, up, turn);
        this.led.set(id, { k, until: this.t + (film ? 0 : GARDEN.arriveSec) });
        if (!film) this.outOf.set(id, hideId);
      }
      const meeting = { activeAt: this.t, expired: false };
      const tide = { opening: film, by,
        get meetingExpired() { return meeting.expired; },
        spots: cover && ((eye: Vec3) => spots(ctx.physics, place, eye)),
        // Intercepted away from the lawn: no fan or act clamp out on the bridge.
        meet: by && ((box?: Box3) => {
          if (chain !== this.tides || this.fellT !== null || meeting.expired) return;
          for (const id of ids) {
            if (!box) { this.resumeWay(ctx.physics, id); continue; }
            const led = this.led.get(id);
            if (!led || this.intercept.has(id)) continue;
            meeting.activeAt = this.t;
            led.meeting = meeting;
            this.intercept.set(id, meeting);
            setBridgeFight(ctx.physics, id, box);
            led.until = Infinity;
            this.holdTo(turn, id, 0);
          }
        }),
        handBack: (id: number, defend?: true) => {
          if (chain !== this.tides || !ids.includes(id) || !this.led.delete(id)) return;
          if (this.intercept.delete(id)) setBridgeFight(ctx.physics, id);
          if (by && defend) {
            // Already in reach on the strip. No fan or landing hold. He must
            // still ask the shared turn and give his own full warning.
            this.landed.add(id);
            this.arrived.add(id);
            this.holdTo(turn, id, 0);
          } else this.released.set(id, k);
        },
      };
      (out.arrivals ??= []).push({ groupId: this.groupId, act: this.act, ids, tide,
        ...(film && !cover ? {} : { hideId }) });
    };
    const entering = chain.entrance(room, opening ? this.other.length : 0, this.called, (k, ids) => lead(k, ids, opening));
    // Only halfFirst starts its timer during a split entrance. Finish seating the opening either way.
    if (!entering || chain.spec.halfFirst) chain.observeHalf(this.t, fallen);
    if (entering) return;
    chain.step(this.t, fallen, room, GARDEN.hideSignSec, (k, late) => {
      if (late !== undefined) return { id: late, wall: this.hides.get(late)!.sign === 'wall', fallback: false };
      const own = chain.spec.from[k], other = chain.spec.or?.[k], clear = chain.spec.clear ?? 12;
      // A mixed wall/cover pair cannot promise the drop yet. Never run sight lines
      // on every waiting step, and don't freeze a choice before the actual sign.
      if (other && room < 4) {
        const a = this.hides.get(own)!, b = this.hides.get(other)!;
        if ((a.cover || b.cover) && (a.sign === 'wall' || b.sign === 'wall')) return;
      }
      const test = (id: string) => passes(ctx, this.hides.get(id)!, clear);
      const choice = !other || test(own) ? own : test(other) ? other : undefined;
      const id = choice ?? own;
      return { id, wall: this.hides.get(id)!.sign === 'wall', fallback: !choice };
    }, (hideId, ids, fallback) => {
      const { at, exit, sign } = this.hides.get(hideId)!;
      (out.hideSigns ??= []).push({ groupId: this.groupId, hideId, sign, at: { ...at }, exit: { ...exit }, ids, forSec: GARDEN.hideSignSec, ...(fallback ? { fallback: true } : {}) });
    }, (hideId, ids, k) => {
      const place = this.hides.get(hideId)!;
      if (place.by || place.cover) return lead(k, ids, false);
      this.fan(ctx, hideId, ids);
      for (const id of ids) {
        this.admit(ctx, id, up, turn);
        this.outOf.set(id, hideId);
      }
      this.arrive(out, this.act - 1, ids, hideId);
    });
  }
  /** THE HIDING PLACES: whose sign is over comes out; and each place that is free shows the sign of the next, as many as may be up. */
  private emerge(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>, turn: SharedTurn | null, out: BattleStep, mainsOnly = false): void {
    for (const { ids, hideId } of this.signs.filter((s) => this.t >= s.at - 1e-9)) {
      for (const id of ids) {
        this.admit(ctx, id, up, turn);
        this.outOf.set(id, hideId);
        this.unseen.set(id, { seen: 0, t: 0 });
      }
      this.arrive(out, this.actOf.get(ids[0])!, ids, hideId);
    }
    this.signs = this.signs.filter((s) => this.t < s.at - 1e-9);
    if (!this.streams.length || (!mainsOnly && this.tides?.due)) return;
    const { swell, mains = [] } = this.acts[this.act - 1];
    let room = this.room(up, fallen), swellRoom = Infinity, whiteRoom = Infinity;
    if (swell) {
      const he = up.get(swell.of), part = fallen.has(swell.of) ? 0 : he?.hp && he.maxHp ? he.hp() / he.maxHp() : 1;
      const tier = part > swell.at[0] ? 0 : part > swell.at[1] ? 1 : 2;
      swellRoom = swell.caps[tier] - this.living(up, fallen).swell;
    }
    if (this.quarters) {
      // Hold excess whites inside their hiding place rather than stepping them out to stand idle in view (Lead 3b3f5507)
      const outWhites = this.roster(this.act - 1).filter((id) => !mains.includes(id) && this.called.has(id) && !this.broken.has(id) && !fallen.has(id) && this.isWhite(id, up)).length;
      const signingWhites = this.signs.flatMap((s) => s.ids).filter((id) => !mains.includes(id) && !fallen.has(id) && this.isWhite(id, up)).length;
      whiteRoom = Math.max(0, this.whitesLimit(up) - outWhites - signingWhites);
    }
    let first = this.streams.find(q => q.whole);
    for (const q of this.streams) for (const id of [...q.from]) {
      if (mainsOnly ? !q.ids.some(who => mains.includes(who) || this.lakeDue(who)) : first && first !== q) break;
      if (room <= 0 || !q.ids.length) break;
      const place = this.hides.get(id)!;
      if (this.signs.some((s) => s.hideId === id) || [...this.outOf].some(([who, from]) => from === id && this.coming(who, fallen))) continue;
      const limit = Math.min(q.batch, room, Math.max(1, place.maxAtOnce));
      if (q.whole && limit < q.ids.length) continue;
      const ids: number[] = [], keep: number[] = [];
      for (const who of q.ids) {
        const white = this.quarters && !mains.includes(who) && this.isWhite(who, up);
        const swells = !!swell && (!swell.ids || swell.ids.includes(who));
        if ((!mainsOnly || (q.whole && !this.tides?.reserved(this.t)) || mains.includes(who) || this.lakeDue(who)) && ids.length < limit && (!swells || swellRoom > 0) && (!white || whiteRoom > 0)) {
          ids.push(who);
          if (swells) swellRoom--;
          if (white) whiteRoom--;
        } else {
          keep.push(who);
        }
      }
      if (!ids.length || (q.whole && keep.length)) continue;
      q.ids = keep;
      if (q.whole) first = this.streams.find(s => s.whole && s.ids.length);
      room -= ids.length;
      q.from = [...q.from.filter((k) => k !== id), id]; // (the next ones somewhere else, if there is a choice)
      this.signs.push({ ids, hideId: id, at: this.t + q.signSec });
      (out.hideSigns ??= []).push({ groupId: this.groupId, hideId: id, sign: place.sign, at: { ...place.at }, exit: { ...place.exit }, ids: [...ids], forSec: q.signSec });
    }
    this.streams = this.streams.filter((q) => q.ids.length);
  }
  /** Whoever has come out of a hiding place begins nothing until the player has had him in his picture for a while, or he has been there long enough. */
  private untilSeen(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>, turn: SharedTurn | null): void {
    for (const [id, g] of this.unseen) {
      if (fallen.has(id) || this.broken.has(id)) {
        this.unseen.delete(id);
        continue;
      }
      const a = up.get(id);
      if (!a) {
        turn?.hold(id, ctx.time + 0.2); // (called, and not in the game yet)
        continue;
      }
      const visible = inPicture(ctx, boxCenter(a.bounds())), p = ctx.player;
      // A red he has struck or can see at sword reach needs no more showing. Restore
      // the landing deadline, not another half second from the blow or the last rolling hold.
      if (isNinja(a) && (g.struck || (visible && p && distXZ(p.pos, a.pos) <= 3.2 && Math.abs(p.pos.y - a.pos.y) <= 1.4))) {
        this.unseen.delete(id);
        if (!this.waiting.has(id) && !this.stands.has(id)) turn?.hold(id, g.joinAt ?? ctx.time);
        continue;
      }
      g.t += ctx.dt;
      if (visible) g.seen += ctx.dt;
      if (g.seen >= GARDEN.hideSeenSec - 1e-9 || g.t >= GARDEN.hideSeenMax - 1e-9) this.unseen.delete(id);
      else if (!this.waiting.has(id) && !this.stands.has(id)) turn?.hold(id, ctx.time + 0.2); // (who waits or stands by is held for longer than that)
    }
  }
  /** THE ACTS THAT ARE CLEARED ALREADY (setClearedActs) are passed over: whoever of them is there all the same leaves. */
  private leaveOut(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>, turn: SharedTurn | null, out: BattleStep): void {
    if (!this.from) return;
    this.act = this.from;
    const ids: number[] = [];
    for (let k = 0; k < this.from; k++) for (const id of this.people(k)) if (!fallen.has(id) && !this.broken.has(id) && this.leave(ctx, id, up.get(id), turn)) ids.push(id);
    if (ids.length) (out.breakOff ??= []).push({ groupId: this.groupId, ids });
  }
  /** For the save: this act (from 1; absent: the last) is cleared. */
  tellWon(out: BattleStep, act = this.acts.length): void {
    this.stopWatching?.();
    (out.actWon ??= []).push({ groupId: this.groupId, act });
  }
  /** THE KEEPER HAS FALLEN, HIS COMPANY BREAKS: open warnings are over, nobody of it begins anything more, whoever has not been called never comes, and the game lets the rest go. */
  private disband(ctx: SimContext, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>, turn: SharedTurn | null, out: BattleStep): void {
    this.freeReturn(ctx.physics, ctx.time);
    this.clearBridge(ctx.physics);
    const ids: number[] = [], second = this.second(), keeper = this.keeper();
    // (a keeper who is none of its mains runs with the others)
    for (const id of [...this.roster(this.act - 1), ...(second === undefined ? [] : [second]), ...(keeper === undefined ? [] : [keeper])]) if (!fallen.has(id) && !this.broken.has(id)) {
      if (this.leave(ctx, id, up.get(id), turn)) ids.push(id);
    }
    this.due = [];
    if (ids.length) (out.breakOff ??= []).push({ groupId: this.groupId, ids });
  }
  /** WON: so does everybody else who is left, the archers on the tower too. */
  finish(ctx: SimContext, left: readonly Member[], fallen: ReadonlySet<number>, turn: SharedTurn | null): number[] {
    const up = new Map(left.map((a) => [a.id, a]));
    return [...new Set([...up.keys(), ...this.called.keys()])].filter((id) => !fallen.has(id) && !this.broken.has(id) && this.leave(ctx, id, up.get(id), turn));
  }
  /** One of them breaks off. Is there anybody to let go: is he there, or on his way? */
  private leave(ctx: SimContext, id: number, a: Member | undefined, turn: SharedTurn | null): boolean {
    this.broken.add(id);
    if (this.tides) forgetFan(ctx.physics, id);
    this.wall = this.wall.filter((k) => k !== id);
    this.other = this.other.filter((k) => k !== id);
    for (const q of [...this.streams, ...this.signs]) q.ids = q.ids.filter((k) => k !== id);
    this.streams = this.streams.filter((q) => q.ids.length);
    this.signs = this.signs.filter((q) => q.ids.length);
    if (this.waiting.delete(id)) setCompanyWaits(ctx.physics, id, false);
    if (this.stands.has(id)) setStandsBy(ctx.physics, id, false);
    if (this.standing?.id === id) {
      setStandsBy(ctx.physics, id, false);
      this.standing = null;
    }
    this.benched.delete(id);
    a?.callOff?.(ctx);
    turn?.hold(id, Infinity);
    return !!a || this.called.has(id);
  }
  /** Whoever has broken off begins nothing more. (Told in every step, also once it is won: a red just down from the wall has a shorter hold set by his wave, wallWave.ts.) */
  hush(turn: SharedTurn | null): void {
    if (turn) for (const id of this.broken) turn.hold(id, Infinity);
  }
  /** Has anybody broken off? */
  get quieted(): boolean {
    return this.broken.size > 0;
  }
  private open(ctx: SimContext, up: ReadonlyMap<number, Member>, turn: SharedTurn | null, out: BattleStep): void {
    this.bindTideTurn(null);
    const act = this.acts[this.act];
    if (!act) return;
    this.clearBridge(ctx.physics);
    this.tides = act.tides && new TideChain(act.tides, mustsOf(act));
    this.lakeLater = act.later?.some(l => l.from?.some(id => this.hides.get(id)?.sign === 'ice'))
      ? new Set(act.later.flatMap(l => l.ids)) : undefined;
    this.watchEngagement(ctx, act);
    // Only these placed members turn the first blow AND remember it. Ordinary reserves stay immune and unmarked.
    for (const { when } of act.later ?? []) if (when.kind === 'fallenCount' && when.orStruck !== undefined) {
      const id = when.orStruck;
      this.watching.add(id);
      setCompanyWaits(ctx.physics, id, false);
      setStandsBy(ctx.physics, id, true);
    }
    this.wall.push(...(this.waves[this.act]?.ids ?? []));
    const posted = (act.company ?? []).filter((id) => this.posted.has(id));
    this.other.push(...(act.company ?? []).filter((id) => !this.posted.has(id)));
    this.act++;
    this.actT = 0;
    this.fellT = null;
    this.duel = null;
    this.freeLeader(ctx.physics);
    if (this.casterHeld !== null) {
      turn?.hold(this.casterHeld, ctx.time);
      this.casterHeld = null;
    }
    this.casterFloor = false;
    this.casterPaceUntil = -Infinity;
    this.casterWasCasting = false;
    this.claim(ctx.physics);
    if (act.ground) {
      this.grace = GARDEN.actGraceSec;
      this.met = false;
    }
    if (posted.length) {
      for (const id of posted) this.admit(ctx, id, up, turn);
      this.arrive(out, this.act - 1, posted);
    }
    for (const id of this.extras(this.act - 1)) {
      this.join(ctx, id, up.get(id), turn);
      if (up.has(id)) this.rouse(ctx, up.get(id)!);
    }
    if (act.keeper === undefined) return;
    if (act.second !== undefined) this.join(ctx, act.second, up.get(act.second), turn);
    const a = up.get(act.keeper);
    this.join(ctx, act.keeper, a, turn);
    if (a) this.rouse(ctx, a);
    (out.entrance ??= []).push({ groupId: this.groupId, act: this.act, keeper: act.keeper });
  }
  private wait(ctx: SimContext, id: number, turn: SharedTurn | null): void {
    if (this.waiting.has(id)) return;
    this.waiting.add(id);
    if (!this.watching.has(id)) setCompanyWaits(ctx.physics, id, true);
    turn?.hold(id, Infinity);
  }
  private join(ctx: SimContext, id: number, a: Member | undefined, turn: SharedTurn | null): void {
    if (this.waiting.delete(id)) setCompanyWaits(ctx.physics, id, false);
    if (a) this.holdTo(turn, id, ctx.time + BATTLE.joinAfter);
  }
  /** Held until then; one who stands by, until he joins. */
  private holdTo(turn: SharedTurn | null, id: number, until: number): void {
    turn?.hold(id, this.stands.has(id) ? Infinity : until);
  }
  private rouse(ctx: SimContext, a: Member): void {
    if (ctx.player?.alive() && a.awareness?.() !== 'alert' && !edgeBetween(ctx, a, ctx.player)) tell(ctx, a, { ...ctx.player.pos });
  }
}
/** An entrance under way (holdEntrance): who was called off, who waits for it alone (setCompanyWaits), and how the player is given back his own receiveHit. */
interface Held { stopped: Set<Actor>; waits: Set<number>; unshield: () => void }
/** A company in the attempt under way. `down`: all of its members have fallen in it, and its ground is ordinary ground. */
interface Company { ids: ReadonlySet<number>; ground: BattleCompany['ground']; down: boolean }
interface Run {
  spec: Battle;
  drill?: DrillYard;
  /** The yard's leaders share the ranks' warning rule, not their mark or rewards. */
  pictureLeaders?: ReadonlySet<number>;
  /** its acts and waves; null: it has none */
  garden: Garden | null;
  /** an entrance is being shown: nothing of it goes on (holdEntrance); null: none is */
  held: Held | null;
  cover?: { until: number; held: Held };
  /** Battle.keeps: it is never put back but by restart() (his death, a load) */
  keeps: boolean;
  /** Battle.companies; null: it has none */
  companies: Company[] | null;
  /** the company on whose ground he stands, or stood last: the only one that begins anything */
  active: Company | null;
  /** Battle.groundWhileAlive: which of them are no ground any more, all their `ids` down in this attempt */
  partsOff: Set<number>;
  /** members whose company waits (setCompanyWaits) */
  idle: Set<number>;
  /** (an act's `holds`) who holds which point (cutOff.ts), and when that point was last in the player's picture */
  cutOff: Map<number, Vec3>;
  cutOffSeen: Map<number, number>;
  /** (keeps) `on`: it has come to rest since it was last fought, and its wisps stay as they are; `fallen`: how many were down then */
  rested: { on: boolean; fallen: number };
  /** A room remembers the alarm on retreat, until victory or restart. */
  roomAlarm?: boolean;
  /** who stood by and has joined in this attempt: he does so no more */
  joined: Set<number>;
  ids: ReadonlySet<number>;
  /** which of them are fodder (EnemySpawn.fodder): by the level, and whoever says so himself once he is there. Empty: the turn never hears of any */
  fodderIds: Set<number>;
  report: BattleReport;
  coven: WispCoven | null;
  escorts: (Escort & { pos: Vec3; dead: boolean })[];
  /** he died in this attempt: nobody wins it any more, until restart() */
  lost: boolean;
  /** sim time this attempt began */
  began: number;
  /** who still stands by in it (Battle.standBy) */
  standing: Set<number>;
  /** its blades were told to hold while his hands are busy (turn.ts setBladesHold) */
  bladesHeld: boolean;
  /** First eligible bow or caster, then only the last step of an open far warning. */
  farPressureAt?: number;
  /** s one from outside has kept it from waking (BATTLE.visitor) */
  visited: number;
  /** who has really FALLEN in this attempt: SEEN DEAD here, hp 0, by whatever it was: the player's hand or throw, his fire, a kill zone, a
   *  fall out of the world. All of them leave a body, and the sim keeps the dead. Never concluded from a member's not being there. */
  fallen: Set<number>;
  /** Who has STOOD ALIVE in this attempt, the actor himself and not his id (old and fresh may be there together for a step). A garden arrival can also fall before we first see him alive. (A dead one still lying there from the attempt before, because the game has not
   *  brought him back yet, is no fallen of this one: Sol, e441bd46. So this runner needs nothing done between two of its steps.) */
  stood: Set<Actor>;
  /** (without a ground, or `keeps`) his health as a NEW attempt, or the end of a rest, found him: nobody is brought back for it, so an old wound is no new blow. Empty in the first attempt: there everybody came whole,
   *  and who is hurt in its very first step has been struck. `again`: this is not the first */
  had: Map<number, number>;
  again: boolean;
  /** s one has been GONE ALIVE: not in the sim, and not seen dead before */
  gone: number;
  /** s spent outside on THIS trip (0 whenever inside or not counting) */
  visit: number;
  /** s spent continuously in a `passage` box during the current visit (resets when back on ground or outside the passage) */
  passageT: number;
  /** s since the last periodic group-notice to living members while fighting on ground (Lead 3ebb64ba) */
  toldT: number;
  /** (a passage with `refill`) s he owes on the ground before the free stretch is there again (0: it is), and s he has been on it without a break since. */
  passageRefill: number;
  passageRefillT: number;
  /** ... and it was not when this visit began: all of it counts */
  passageSpent: boolean;
  /** those of them for whom it has started over already, until they are back; and how many there have ever been. A FAULT of the game wherever
   *  it is not 0: starting over is the net under it, not its cure. */
  away: Set<number>;
  everGone: number;
}

const NOBODY: ReadonlySet<number> = new Set();

export class Battles {
  private readonly runs: Run[];
  private readonly ahead: AheadOfBattle;
  /** The shell can spawn a wave after step() and kill it before the next one. Remember bodies across restarts, not ids: a fresh arrival can fall at once, an old corpse cannot. */
  private readonly seenArrival = new WeakSet<Actor>();
  private now = 0;
  private physics: PhysicsWorld | null = null;
  private bossUntil = -Infinity;
  private awayNow: BattleAway | null = null;
  /** BUILT FROM THE LEVEL AS LOADED, BEFORE A SAVE IS APPLIED TO IT (game/runSave.ts applySaveToLevel takes the dead out): the members are counted
   *  here, once. After it, a battle that is won would be missing from the list, its well with it, and one that is not would be won by its
   *  survivors alone. */
  constructor(level: Level) {
    this.ahead = new AheadOfBattle(level);
    const groups = [...new Set(level.spawns.enemies.map((e) => e.groupId))];
    this.runs = groups.flatMap((groupId) => {
      const spec = battleOf(level, groupId);
      if (!spec) return [];
      const standing = new Set<number>();
      const phantomIds = new Set(level.spawns.enemies.filter((e) => e.groupId === groupId && e.class === 'phantom').map((e) => e.id));
      const garden = spec.acts?.length && spec.ground && !spec.companies?.length ? new Garden(spec.groupId, spec.ground, spec.acts, spec.waves ?? [], new Set(spec.lanes?.far), spec, standing, phantomIds) : null;
      const ids = level.spawns.enemies.filter((e) => e.groupId === groupId).map((e) => e.id), report: BattleReport = { groupId: spec.groupId, state: 'waiting', outside: 0, ...(garden ? { unarrivedResets: 0 } : {}) };
      const ground = spec.ground, keeps = !!spec.keeps && !!ground, rested = { on: false, fallen: 0 };
      const companies = companiesOf(spec)?.map((c): Company => ({ ids: new Set(c.ids), ground: c.ground, down: false })) ?? null;
      const coven = spec.wisps && ground
        ? new WispCoven({
          id: ids[0], // (whose they are: only that there is someone is ever read)
          battleGroup: spec.groupId,
          alive: () => report.state === 'fighting' || rested.on,
          wispQuiet: () => false,
          plannedCuts: () => [],
          wispInCourt: (p) => onGround(ground, p.x, p.z),
          wispSquad: () => (this.physics ? squadFor(this.physics, spec.groupId) : null),
        }, spec.wisps.from, !!spec.opening)
        : null;
      const escorts = ids.map((id) => ({ id, pos: { x: 0, y: 0, z: 0 }, dead: false, isDead(): boolean { return this.dead; } }));
      if (coven) report.wisps = { risen: 0, of: ids.length + 1 };
      const pictureLeaders = spec.yard && new Set(spec.yard.blocks.map(b => b.leader));
      return [{ spec, garden, drill: spec.yard && new DrillYard(spec.yard), pictureLeaders, held: null, keeps, companies, active: null, partsOff: new Set<number>(), idle: new Set<number>(), cutOff: new Map<number, Vec3>(), cutOffSeen: new Map<number, number>(), rested, joined: new Set<number>(), ids: new Set(garden ? [...ids, ...garden.ids()] : ids), fodderIds: new Set(level.spawns.enemies.filter((e) => e.groupId === spec.groupId && e.fodder === true).map((e) => e.id)), report, coven, escorts, lost: false, began: -Infinity, standing, bladesHeld: false, fallen: new Set<number>(), stood: new Set<Actor>(), had: new Map<number, number>(), again: false, visited: 0, gone: 0, visit: 0, passageT: 0, toldT: 0, passageRefill: 0, passageRefillT: 0, passageSpent: false, away: new Set<number>(), everGone: 0 }];
    });
  }

  /** (a step in which the shell does not step the battles: he appears after a load) The ways of the act that comes are prepared, and nothing else moves: no battle, nobody in it, no clock. */
  prepare(ctx: SimContext): void {
    this.ahead.step(ctx, this.runs);
  }
  /**
   * The groups to start over (`reset`) and those whose last member has just fallen (`won`). `ctx` is the sim step's own, with its input:
   * who is in his view as a battle opens is read from the screen it publishes (fovY / aspect).
   * A `reset` is NOT a rewind for heals: the game brings the members back and does not call combat's `forgetKills` for them. Within one
   * life of the world each member heals him at most once, however often its battle starts over; only a death or a reload clears that
   * (else he kills one with a finisher, steps out for ten seconds, and does it again).
   */
  step(ctx: SimContext): BattleStep {
    const out: BattleStep = { reset: [], won: [] };
    this.physics = ctx.physics;
    this.now = ctx.time;
    this.awayNow = null;
    this.ahead.step(ctx, this.runs);
    // A BOSS'S FIGHT OUTRANKS A HEART BATTLE: while one is on, every battle not yet won sleeps. One he had begun starts over as it falls
    // asleep, so no half-fought battle waits behind the boss.
    if (ctx.actors.some((a) => isBossActor(a) && (a as Member).hp!() > 0 && a.bossInfo().engaged)) this.bossUntil = ctx.time + BATTLE.wakeAfter;
    const asleep = ctx.time < this.bossUntil - 1e-9;
    for (const run of this.runs) {
      const { spec, report, coven } = run;
      if (run.cover && ctx.time >= run.cover.until - 1e-9) this.uncover(run);
      if (report.state === 'won' || asleep === (report.state === 'asleep')) continue;
      // (it does not wake under somebody from outside who fights on its ground: he followed the player there while it slept, and from that step on he would
      // stand beside him blind and not to be hurt, until he goes home. The ronin coder, f7e88f27)
      if (!asleep && spec.ground && run.visited < BATTLE.visitor.s && this.visited(ctx, run)) {
        run.visited += ctx.dt; // (never without end: Sol on 1f1c00bf)
        continue;
      }
      run.visited = 0;
      if (this.over(ctx, run)) continue; // (the last one fell in this very step: it is won below, not put to sleep)
      // (also one not begun yet of which somebody has fallen or is hurt in this step: restart() forgets who has fallen, and nobody would bring
      // him back. The battle would then miss him as one who left alive; the game shell's reader, bb528631)
      const touched = report.state === 'fighting' || ctx.actors.some((a) => run.ids.has(a.id) && ((m: Member) => (m.hp ? m.hp() <= 0 || (!!m.maxHp && m.hp() < m.maxHp()) : !m.alive()))(a as Member));
      if (report.state === 'fighting' && !run.keeps) coven?.end(ctx, true);
      // (ONE WITHOUT A GROUND SLEEPS TOO, the Lead ed9a51b7: else its members would fight on in the middle of a boss's fight. But nobody is brought back for it: its fallen stay
      // down, its wounded stay wounded, and whoever is left loses sight of him and goes home)
      // (so does one that KEEPS its wounds, ground or not: rest())
      if (touched && spec.ground && !run.keeps) out.reset.push(spec.groupId);
      // (an open warning is over in this very step and the turn free, as where the game takes all of them out to put them back. A shuriken in
      // the air still lands, as everywhere: with a ground it goes too, but only because its thrower is taken out, the Lead 4593d117)
      if (asleep && !spec.ground) for (const a of ctx.actors) if (run.ids.has(a.id)) (a as Member).callOff?.(ctx);
      if (run.keeps) this.rest(ctx, run);
      else this.restart(spec.groupId);
      if (asleep) report.state = 'asleep';
      setBattleAsleep(ctx.physics, spec.groupId, asleep);
    }
    for (const run of this.runs) {
      const { spec, ids, report, coven, escorts, garden, drill } = run;
      if (report.state === 'won' && garden?.quieted) garden.hush(squadFor(ctx.physics, spec.groupId).turn);
      if (report.state === 'won' || report.state === 'asleep') continue;
      const here = ctx.actors.filter((a): a is Member => ids.has(a.id));
      // (hp, not alive(): a white between two portals is there)
      const left = here.filter((a) => (a.hp ? a.hp() > 0 : a.alive()));
      drill?.listen(ctx, left);
      let loudFall = false;
      for (const a of here) {
        const fresh = (garden || drill || spec.room) && !this.seenArrival.has(a);
        if (fresh) this.seenArrival.add(a);
        if (!left.includes(a) && (fresh || run.stood.has(a))) {
          if (spec.room && !run.fallen.has(a.id) && !(isNinja(a) && a.diedQuietly())) loudFall = true;
          run.fallen.add(a.id);
          run.away.delete(a.id);
        }
      }
      for (const a of left) {
        if (spec.room && spec.ground) this.keepInRoom(a, spec.ground);
        run.stood.add(a);
        run.fallen.delete(a.id); // (brought back: one who lives has not fallen, whatever else lies there under his id)
        run.away.delete(a.id);
      }
      // AN ENTRANCE IS SHOWN: no clock of the battle runs, and whoever has come since is held too
      if (run.held) {
        if (!ctx.player?.alive()) run.lost = true;
        this.freeze(ctx, run, run.held);
        continue;
      }
      // (WITHOUT A GROUND it is only a turn they share: nobody is ever brought back for it, and whoever is not there, dead in the save or gone, has fallen)
      if (!spec.ground) for (const id of ids) if (!left.some((a) => a.id === id)) run.fallen.add(id);
      // ONE IS GONE WITHOUT HAVING FALLEN (or not in the sim yet): the battle neither begins nor is won for it; it starts over after a while, and
      // the game brings him back with the others. So the well neither opens for nothing nor stays shut for good.
      const missed = (id: number) => !run.fallen.has(id) && !left.some((a) => a.id === id) && (!garden || garden.expects(id));
      if (![...ids].some(missed)) run.gone = 0;
      else {
        const he = ctx.player, near = !!he?.alive() && !!spec.ground && this.on(run, he.pos);
        if ((near || report.state === 'fighting') && !run.lost) run.gone += ctx.dt;
        if (run.gone >= BATTLE.missing - 1e-9) {
          for (const id of ids) if (!run.away.has(id) && missed(id)) {
            run.away.add(id);
            run.everGone++;
          }
          if (garden && [...ids].some((id) => missed(id) && garden.unarrived(id))) report.unarrivedResets = (report.unarrivedResets ?? 0) + 1;
          coven?.end(ctx, true);
          this.restart(spec.groupId);
          out.reset.push(spec.groupId);
          continue;
        }
        if (report.state === 'waiting') continue;
      }
      if (spec.room && spec.ground && ctx.player?.alive() && left.length) {
        // Unlike a boss sleep, the floor keeps its edge. A first blow through the door counts,
        // but the survivors wait at their posts and will not offer another silent entrance.
        const inside = this.on(run, ctx.player.pos);
        const struck = !run.roomAlarm && (loudFall || left.some((a) => this.hurt(run, a)));
        if (struck || (!run.roomAlarm && inside && this.meets(ctx, run, left))) {
          run.roomAlarm = true;
          setYardAlarm(ctx.physics, spec.groupId, true);
        }
        if (!inside) {
          if (report.state === 'fighting' || struck) {
            this.rest(ctx, run); // keep the wounds and the fallen until a death
            squadFor(ctx.physics, spec.groupId).standDown();
            for (const a of left) if (isNinja(a)) a.waitAtDoor(ctx);
          }
          continue;
        }
      }
      if (report.state === 'waiting') {
        // (after a rest its old dead are no new fall)
        const fell = run.rested.on ? run.fallen.size > run.rested.fallen : spec.ground && !garden ? left.length !== ids.size : here.some((a) => !left.includes(a) && run.stood.has(a));
        if (!spec.ground && run.again) for (const a of left) if (a.hp && !run.had.has(a.id)) run.had.set(a.id, a.hp());
        // Silent falls count towards the door but not the alarm; even a silent last kill wins.
        const struck = spec.room ? run.roomAlarm || !left.length : fell || (!drill && left.some((a) => this.hurt(run, a)));
        // (one in acts begins as he steps on its floor, seen or not; one with a mark, `starts`, there and nowhere else, whatever was struck)
        if (drill) {
          if (!drill.alarm(ctx, spec, left, run.fallen)) continue;
          setYardAlarm(ctx.physics, spec.groupId, true);
          drill.begin(ctx, left, squadFor(ctx.physics, spec.groupId).turn!);
          for (const a of left) if (a.awareness() !== 'alert') tellAcrossYard(a, () => tell(ctx, a, { ...ctx.player!.pos }));
        } else if ((!struck || (garden && (spec as GardenBattleV2).starts)) && !(garden ? !!ctx.player?.alive() && this.on(run, ctx.player.pos) : this.meets(ctx, run, left))) continue;
        report.state = 'fighting';
        run.rested.on = false;
        coven?.arm(ctx.time);
        // HIS FIRST BLOW BEGINS IT FOR ALL OF THEM, in this very step (the Lead, ccbc86c6): else he takes them from behind one after another, as long as each
        // looks away. They know of him, also of one who threw and has stepped out; nobody warns for a moment. (Without a ground they may stand far apart.)
        if (!drill && struck && spec.ground && ctx.player) for (const a of left) {
          squadFor(ctx.physics, spec.groupId).turn?.hold(a.id, ctx.time + BATTLE.joinAfter);
          if (a.awareness?.() !== 'alert') tell(ctx, a, { ...ctx.player.pos });
        }
        this.begin(ctx, run, left);
      }
      if (drill && !run.lost && ctx.player?.alive()) drill.step(ctx, spec, left, run.fallen, squadFor(ctx.physics, spec.groupId).turn!);
      if (spec.lanes && (left.length || coven)) {
        // Give the far lane one chance to draw. Changing pose cannot buy another: only a warning buys time.
        const turn = squadFor(ctx.physics, spec.groupId).turn;
        if (spec.room && (spec.lanes.blades ?? 1) > 1 && !run.lost && ctx.player?.alive()) {
          const p = ctx.player.pos;
          for (const a of left) if (!spec.lanes.far.includes(a.id)) turn?.bladeAt(a.id, a.pos.x - p.x, a.pos.z - p.z);
        }
        const eligible = spec.lanes.far.some((id) => {
          const m = left.find((a) => a.id === id);
          return !!m && !standsBy(ctx.physics, m) && m.awareness?.() !== 'unaware';
        });
        if (eligible && (run.farPressureAt === undefined || turn?.dueAt('far') != null)) run.farPressureAt = ctx.time;
        run.bladesHeld = eligible && handsBusy(ctx.player) && ctx.time - (run.farPressureAt ?? -Infinity) <= BATTLE.farGraceSec + 1e-9;
        turn?.setBladesHold(run.bladesHeld);
      }
      if (run.companies) this.stations(ctx, run, run.companies, left);
      for (const e of escorts) e.dead = run.fallen.has(e.id);
      // he has died: it is lost, also when the last one falls with him, until the game's rewind restarts it; its wisps go
      if (!ctx.player?.alive()) run.lost = true;
      if (run.lost) {
        this.dropCutOffs(ctx.physics, run);
        coven?.end(ctx, true);
        continue;
      }
      if (coven) {
        coven.update(ctx, escorts, true);
        report.wisps!.risen = coven.risenNow();
      }
      if (spec.standBy || spec.opening) this.rules(ctx, run, left);
      const done = garden ? garden.done(left, run.fallen) : run.fallen.size === ids.size;
      if (garden && !done) garden.step(ctx, left, run.fallen, squadFor(ctx.physics, spec.groupId).turn, out);
      for (const a of left) if (a.fodder) run.fodderIds.add(a.id);
      if (!done && (garden?.holds() || run.cutOff.size)) this.cutOffs(ctx, run, left);
      if (drill || run.fodderIds.size > 0) this.fodderView(ctx, run, left);
      if (done && !coven?.pending(escorts)) {
        report.state = 'won';
        setBattleWon(ctx.physics, spec.groupId, true);
        this.dismiss(ctx.physics, run);
        out.won.push(spec.groupId);
        garden?.tellWon(out);
        const off = garden?.finish(ctx, left, run.fallen, squadFor(ctx.physics, spec.groupId).turn);
        if (off?.length) (out.breakOff ??= []).push({ groupId: spec.groupId, ids: off });
        continue;
      }
      // (deferred groundWhileAlive parts — e.g. Autumn's pagoda archers in acts[2].company — must already be off in Spring/Summer before they arrive, and on as soon as they do)
      this.syncDeferredParts(ctx.physics, run, left);
      const p = ctx.player, inside = !!p && onActiveGround(ctx.physics, spec, p.pos.x, p.pos.z, p.pos.y);
      // (with companies, the 10 s outside count only on ground of NO company: standing on a fallen company's ground is inside the battle; the Lead c274c8a6)
      // (acts with a ground of their own: as one opens the clock stands a while, wherever he is. On the strip it stands too, and he is warned from the first step)
      // (between two acts it stands too, wherever he is, and nothing is said)
      const walks = !!garden && (garden.walksOver(ctx.dt, p?.pos) || garden.between()), strip = !walks && !!p && inside && !!garden && !onActiveGround(ctx.physics, spec, p.pos.x, p.pos.z, p.pos.y, false);
      this.closeParts(ctx.physics, run, left); // (after those looks: the step in which the last of them falls still counts as inside)
      // ONE UNIVERSAL KEEP-TOLD RULE (Lead 3ebb64ba, f4b98f29): while any battle is fought, not held, player alive, not phased and on its ground/strip (and not between two garden acts),
      // once every BATTLE.tellSec remind every living active member who is not standing by (in the open act of a garden also one who is: he keeps his post awake) where he is (subsumes Garden.keepTold; toldT keeps ticking off-ground/phased so coming back reminds at once).
      run.toldT += ctx.dt;
      if (run.toldT >= BATTLE.tellSec - 1e-9 && p?.alive() && !isPhased(p) && inside && !garden?.between()) {
        run.toldT = 0;
        for (const a of left) {
          if ((!standsBy(ctx.physics, a) || (garden && run.standing.has(a.id))) && !run.idle.has(a.id) && (!garden || garden.activeInAct(a.id))) remind(ctx, a, { ...p.pos });
        }
      }
      run.passageRefillT = inside ? run.passageRefillT + ctx.dt : 0;
      if (run.passageRefillT >= run.passageRefill - 1e-9) run.passageRefill = 0;
      if (!spec.ground || !p || !p.alive() || inside || walks) {
        run.visit = 0;
        run.passageT = 0;
        if (strip) this.awayNow ??= { groupId: spec.groupId, left: Math.max(0, BATTLE.outside - report.outside), of: BATTLE.outside, visit: 0, warning: true };
        continue;
      }
      const passages: readonly BattlePassage[] | undefined = spec.passage;
      const passage = passages?.find((q) => inPassage(q, p.pos.x, p.pos.z, p.pos.y));
      let added = ctx.dt;
      if (passage) {
        const prev = run.passageT;
        if (prev === 0) run.passageSpent = run.passageRefill > 0;
        const grace = passage.refill !== undefined && run.passageSpent ? 0 : (passage.grace ?? BATTLE.passageGrace);
        if (passage.refill !== undefined) run.passageRefill = passage.refill;
        run.passageT = prev + ctx.dt;
        if (run.passageT <= grace + 1e-9) {
          run.visit = 0;
          continue;
        }
        added = Math.min(ctx.dt, run.passageT - grace);
      } else {
        run.passageT = 0;
      }
      // (the fight goes with him: what he has used up stays used up, and is still shown)
      if (garden?.follows(ctx, left)) added = 0;
      report.outside += added;
      run.visit += added;
      const leftNow = Math.max(0, BATTLE.outside - report.outside);
      const visitNow = run.visit;
      this.awayNow ??= { groupId: spec.groupId, left: leftNow, of: BATTLE.outside, visit: visitNow };
      if (report.outside < BATTLE.outside - 1e-9) continue;
      if (run.keeps) {
        this.rest(ctx, run);
        continue;
      }
      coven?.end(ctx, true);
      this.restart(spec.groupId);
      // (hit 0 on the exact step it resets; next step away() returns null)
      this.awayNow = { groupId: spec.groupId, left: 0, of: BATTLE.outside, visit: visitNow };
      out.reset.push(spec.groupId);
    }
    return out;
  }
  /** A KEEPER'S ENTRANCE IS SHOWN FROM NOW ON (the game shell, 896ea1c1; right after the step that named it in `entrance`), until releaseEntrance(). Every open warning of the battle is
   *  over, what its members have in the air is gone, its clocks stand (outside, act, turn), and they stand by: nobody begins anything, no blow of the player's reaches them and none of
   *  theirs reaches him, also from a strike that had begun. The sim and step() go on as ever. Only for a battle being fought; twice is once. */
  holdEntrance(ctx: SimContext, groupId: number): void {
    const run = this.runs.find((r) => r.spec.groupId === groupId);
    if (!run || run.held || run.report.state !== 'fighting') return;
    this.physics = ctx.physics;
    this.uncover(run);
    const held: Held = (run.held = { stopped: new Set<Actor>(), waits: new Set<number>(), unshield: () => undefined });
    const he = ctx.player;
    if (he) {
      // (a strike under way ends in its class's own time, and callOff leaves it: so the one place where all of them arrive is shut)
      const mine = Object.prototype.hasOwnProperty.call(he, 'receiveHit'), own = he.receiveHit;
      const shut: Actor['receiveHit'] = (hit, c) => {
        const spared: HitResultEx = { applied: false, damage: 0, killed: false, evaded: true };
        const covered = run.held === held || (run.cover?.held === held && c.time < run.cover.until - 1e-9);
        return covered && c.actors.some((a) => a.id === hit.attackerId && this.belongs(run, a)) ? spared : own.call(he, hit, c);
      };
      he.receiveHit = shut;
      held.unshield = () => {
        if (he.receiveHit !== shut) return; // (somebody has wrapped it since; `run.held` lets every hit through)
        if (mine) he.receiveHit = own;
        else delete (he as Partial<Actor>).receiveHit;
      };
    }
    this.freeze(ctx, run, held);
    squadFor(ctx.physics, groupId).turn?.pause(ctx.time);
  }
  /** THE ENTRANCE IS OVER, or was cut short: the battle goes on from where it stood. For `graceS` nobody of it begins anything or presses, the keeper stands where he was going to
   *  (skipEnter), and whoever of the new company is nearer to the player than GARDEN.entranceClear is moved out of it. */
  releaseEntrance(ctx: SimContext, groupId: number, graceS: number = GARDEN.graceSec): void {
    const run = this.runs.find((r) => r.spec.groupId === groupId);
    if (!run?.held) return;
    const until = ctx.time + graceS, turn = squadFor(ctx.physics, groupId).turn;
    // Unlike an act opening, a counted entrance can interrupt a live melee. Cover the active frames even on a skip.
    if (run.garden?.counted()) run.cover = { held: run.held, until: ctx.time + 0.5 };
    this.thaw(ctx.physics, run, ctx.time, until);
    const left = ctx.actors.filter((a): a is Member => this.belongs(run, a) && isUp(a as Member));
    for (const { id } of left) if (!run.garden?.aside(id) && !run.garden?.kept(id) && !run.idle.has(id) && !run.standing.has(id)) turn?.hold(id, until);
    left.find((a) => a.id === run.garden?.keeper())?.skipEnter?.(ctx);
    left.find((a) => a.id === run.garden?.second())?.skipEnter?.(ctx);
    if (run.garden?.counted()) for (const a of left) if (run.garden.calledMain(a.id)) a.skipEnter?.(ctx);
    this.clearRoom(ctx, run, left);
  }
  /** Is this one of the battle's: a member, or one it has raised itself (a wisp)? */
  private belongs(run: Run, a: Actor): boolean {
    return a.faction === 'enemy' && (run.ids.has(a.id) || (a as Member).groupId === run.spec.groupId);
  }
  /** (an entrance) Each of them stops as soon as he is there, the dead one's arrow too, and stands by. */
  private freeze(ctx: SimContext, run: Run, held: Held): void {
    for (const a of ctx.actors) {
      if (!this.belongs(run, a)) continue;
      const m = a as Member, rises = isWisp(a) && a.currentSeq() !== 'windup';
      dropShots(ctx, m);
      if (!isUp(m)) continue;
      if (!held.stopped.has(m)) {
        held.stopped.add(m);
        if (!rises) m.callOff?.(ctx); // (a wisp: only a charge still in its warning, as in rest())
      }
      if (held.waits.has(m.id) || run.idle.has(m.id) || run.garden?.aside(m.id)) continue;
      held.waits.add(m.id);
      setCompanyWaits(ctx.physics, m.id, true);
    }
    // (what a red had in the air as he fell is his squad's)
    for (const q of squadFor(ctx.physics, run.spec.groupId).orphans) if (q.alive() && !q.isStuck?.()) q.cut?.();
  }
  /** No entrance any more: its clocks run again, and nobody begins anything before `quietTo`. */
  private thaw(world: PhysicsWorld, run: Run, now: number, quietTo = now): void {
    const { held } = run;
    if (!held) return;
    run.held = null;
    if (!run.cover) held.unshield();
    for (const id of held.waits) setCompanyWaits(world, id, false);
    squadFor(world, run.spec.groupId).turn?.resume(now, quietTo);
  }
  /** Nobody of the new company stands within GARDEN.entranceClear m of the player: who does is moved straight away from him, or as nearly so as there is free floor of its ground. (Where there is none he stays, and is held as all are.) */
  private clearRoom(ctx: SimContext, run: Run, left: readonly Member[]): void {
    const he = ctx.player, { garden } = run, ground = garden?.here();
    if (!he || !garden || !ground) return;
    const R = GARDEN.entranceClear + 0.25, floor = (x: number, z: number, from: number) => ctx.physics.groundHeight(x, z, from).y;
    for (const a of left) {
      if (!garden.newcomer(a.id) || run.standing.has(a.id) || distXZ(a.pos, he.pos) >= GARDEN.entranceClear) continue;
      const under = floor(a.pos.x, a.pos.z, a.pos.y + 0.5), lift = Math.max(0, a.pos.y - under), away = distXZ(a.pos, he.pos) > 1e-3 ? yawOf({ x: a.pos.x - he.pos.x, y: 0, z: a.pos.z - he.pos.z }) : a.yaw + Math.PI;
      for (let k = 0; k < 16; k++) {
        const f = forwardFromYaw(away + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 8), x = he.pos.x + f.x * R, z = he.pos.z + f.z * R, y = floor(x, z, under + 1);
        const to = { x, y: y + lift, z };
        if (!onGround(ground, x, z) || Math.abs(y - under) > 1 || left.some((o) => o !== a && distXZ(o.pos, to) < 1)) continue;
        const size = BODY_SIZE[a.kind];
        if (!ctx.physics.isFree(bodyBox({ pos: { ...to, y: to.y + 0.02 }, ...size })) || arriveOnCap(ctx.physics, x, y, z, size.radius, size.height)) continue;
        Object.assign(a.pos, to);
        break;
      }
    }
  }
  /** Before reading onActiveGround: a groundWhileAlive part whose ids come with an act's company/wave is off before any of them has arrived, and turns on as soon as one is alive in the sim. */
  private syncDeferredParts(world: PhysicsWorld, run: Run, left: readonly Member[]): void {
    const g = run.garden;
    if (!g) return;
    const up = new Set(left.map((a) => a.id));
    groundParts(run.spec)?.forEach((part, i) => {
      if (!part.ids.every((id) => g.deferred(id))) return;
      const arrived = part.ids.some((id) => up.has(id) || run.fallen.has(id));
      const off = !arrived;
      if (off && !run.partsOff.has(i)) {
        run.partsOff.add(i);
        setGroundPartOff(world, run.spec.groupId, i, true);
      } else if (arrived && part.ids.some((id) => up.has(id)) && run.partsOff.has(i)) {
        run.partsOff.delete(i);
        setGroundPartOff(world, run.spec.groupId, i, false);
      }
    });
  }
  /** GROUND ONLY WHILE ONE OF THEM LIVES (Battle.groundWhileAlive): once all `ids` of a part have fallen it is outside, from the next step until the attempt starts over.
   *  Whoever else is up there, the Sorceress on her perch, does not keep it. */
  private closeParts(world: PhysicsWorld, run: Run, left: readonly Member[]): void {
    const up = new Set(left.map((a) => a.id));
    groundParts(run.spec)?.forEach((part, i) => {
      const done = run.garden && part.ids.every((id) => run.garden!.deferred(id))
        ? !part.ids.some((id) => up.has(id))
        : part.ids.every((id) => run.fallen.has(id));
      if (run.partsOff.has(i) || !done) return;
      run.partsOff.add(i);
      setGroundPartOff(world, run.spec.groupId, i, true);
    });
  }
  /** The entrance bars behind him only after this is true. Retreat does not lift the alarm. */
  roomAlarm(groupId: number): boolean {
    return this.runs.some((r) => r.spec.groupId === groupId && r.roomAlarm);
  }
  // Steering respects the edge. Knockback and separation can still carry someone through
  // a door. Keep the last legal horizontal position, including on L floors and galleries.
  private readonly roomFeet = new WeakMap<Member, Vec3>();
  private keepInRoom(a: Member, floor: readonly Box3[]): void {
    const last = this.roomFeet.get(a);
    if (onGround(floor, a.pos.x, a.pos.z)) {
      if (last) Object.assign(last, a.pos);
      else this.roomFeet.set(a, { ...a.pos });
    } else if (last) {
      a.pos.x = last.x;
      a.pos.z = last.z;
      a.vel.x = a.vel.z = 0;
    }
  }
  /** Is this place on its ground? With companies: on that of one that has not fallen (a fallen one's is ordinary ground); in a battle with wisps, which
   *  roam all of it to the end, on that of any. */
  private on(run: Run, p: Vec3): boolean {
    return run.companies && !run.coven ? run.companies.some((c) => !c.down && onGround(c.ground, p.x, p.z)) : onActiveGround(this.physics!, run.spec, p.x, p.z, p.y);
  }
  /** Does it begin by itself, without a blow: does one of them know of him? One at rest (`keeps`) goes on only when he is back on its ground: whoever still
   *  looks for him as it comes to rest begins nothing. And with nobody left but its wisps his coming is enough. */
  private meets(ctx: SimContext, run: Run, left: readonly Member[]): boolean {
    const knows = left.some((a) => a.awareness?.() === 'alert');
    if (!run.rested.on) return knows;
    return (knows || !left.length) && !!ctx.player?.alive() && this.on(run, ctx.player.pos);
  }
  /** ONE THAT KEEPS ITS WOUNDS COMES TO REST (ten seconds outside, a boss's fight, and again as it wakes): open warnings are over in this very step, and its
   *  clock starts anew. Nothing else is touched: the fallen are still fallen, the wounded wounded, and whoever is up loses sight of him beyond the edge
   *  and goes to his post by his own search's end, as in a battle without a ground (their own standDown() is not for this: the knight's lowers his weapon for good). */
  private rest(ctx: SimContext, run: Run): void {
    this.dismiss(ctx.physics, run);
    for (const a of ctx.actors) {
      const m = a as Member & { groupId?: number };
      if (run.coven && isWisp(a)) {
        // (only a charge still in its warning: one that rises, dashes or cuts goes on)
        if (m.groupId === run.spec.groupId && a.currentSeq() === 'windup') m.callOff?.(ctx);
        continue;
      }
      if (!run.ids.has(a.id)) continue;
      if (m.hp ? m.hp() > 0 : m.alive()) {
        if (m.hp) run.had.set(a.id, m.hp());
        m.callOff?.(ctx);
      } else if (run.stood.has(a)) run.fallen.add(a.id); // (he fell in this very step, or while it slept)
    }
    Object.assign(run.rested, { on: true, fallen: run.fallen.size });
    run.gone = 0;
    run.passageRefill = 0; // (its clock starts anew)
    Object.assign(run.report, { state: 'waiting', outside: 0 });
  }
  /** COMPANIES, each step of the fight: which have fallen, whose ground he is on, and who therefore waits at his post. On no company's ground nothing
   *  changes: the edge keeps all of them from him. One whose warning or strike is still under way waits from its end on. Whose turn it becomes begins after
   *  the battle's `gap`; an attack of the others still open holds the turn, so it is never before the end of that. */
  private stations(ctx: SimContext, run: Run, companies: readonly Company[], left: readonly Member[]): void {
    const { groupId, gap } = run.spec, p = ctx.player, turn = squadFor(ctx.physics, groupId).turn;
    companies.forEach((c, i) => {
      if (c.down) return;
      for (const id of c.ids) if (!run.fallen.has(id)) return;
      c.down = true;
      setCompanyFallen(ctx.physics, groupId, i, true);
    });
    const here = (c: Company) => !c.down && !!p?.alive() && onGround(c.ground, p.pos.x, p.pos.z);
    if (!run.active || !here(run.active)) run.active = companies.find(here) ?? run.active;
    if (!run.active) return;
    for (const { id } of left) {
      const waits = !run.active.ids.has(id);
      if (waits === run.idle.has(id) || (waits && turn?.holds(id))) continue;
      setCompanyWaits(ctx.physics, id, waits);
      if (waits) run.idle.add(id);
      else run.idle.delete(id);
      turn?.hold(id, waits || run.standing.has(id) ? Infinity : ctx.time + gap);
    }
  }
  /** Is one who is no member, and not at rest, on its ground? */
  private visited(ctx: SimContext, run: Run): boolean {
    return ctx.actors.some((a) => a !== ctx.player && a.faction === 'enemy' && a.alive() && !run.ids.has(a.id) && ((a as Member).awareness?.() ?? 'unaware') !== 'unaware'
      && this.on(run, a.pos) && Math.abs(a.pos.y - (ctx.player ?? a).pos.y) <= BATTLE.visitor.dy);
  }
  /** Is it won with this step: he lives, all of them have fallen in this attempt, and no wisp is here or still to rise for one of them? */
  private over(ctx: SimContext, run: Run): boolean {
    // (also one still waiting: a throw from out of their sight may fell its only member before it has begun. With wisps one is always still to rise then)
    if (run.report.state === 'waiting' ? run.coven : run.report.state !== 'fighting') return false;
    if (run.lost || !ctx.player?.alive()) return false;
    if (run.garden && (run.report.state !== 'fighting' || !run.garden.keepers.size)) return false;
    for (const id of run.garden?.finals() ?? run.ids) {
      const his = ctx.actors.filter((a): a is Member => a.id === id);
      if (his.some((a) => (a.hp ? a.hp() > 0 : a.alive())) || !(run.fallen.has(id) || his.some((a) => run.stood.has(a)))) return false;
    }
    for (const e of run.escorts) e.dead = true;
    return !run.coven?.pending(run.escorts);
  }
  /** Has he been hurt IN THIS ATTEMPT? Asked wherever a wound counts (it begins, who stands by, who is first): without a ground, or where it keeps its wounds, he may bring an old one, which is no blow (Sol on 3b66d04f). */
  private hurt(run: Run, a: Member): boolean {
    return !!a.hp && !!a.maxHp && a.hp() < (run.had.get(a.id) ?? a.maxHp());
  }
  /** An attempt begins: who stands by, and how it opens. One of them already hurt has been attacked: he stands by no more, nor is he first. */
  private begin(ctx: SimContext, run: Run, left: readonly Member[]): void {
    const { standBy, opening } = run.spec, { garden } = run;
    run.began = ctx.time;
    if (!standBy && !opening) return;
    const turn = squadFor(ctx.physics, run.spec.groupId).turn;
    const whole = (id: number) => left.some((a) => a.id === id && !this.hurt(run, a));
    for (const { id } of standBy ?? []) {
      // (in acts all of them do, also whose act or arrival is still to come: rules() looks at each only while his act is open, and at his wounds then)
      if (garden?.aside(id)) continue; // (he has left: a new begin after a rest)
      const stands = (garden ? !run.fallen.has(id) : whole(id)) && !run.joined.has(id);
      setStandsBy(ctx.physics, id, stands);
      if (stands) run.standing.add(id);
      turn?.hold(id, stands ? Infinity : ctx.time + BATTLE.joinAfter);
    }
    if (!opening) return;
    turn?.open(ctx.time, opening);
    if (opening.first !== undefined && !whole(opening.first)) turn?.passFirst();
  }
  /** Each step of it: who joins now, and, as it opens, whom the player sees. In a battle in acts nobody joins before his act is open and he is there, whatever the player does at his place
   *  or he has suffered until then. */
  private rules(ctx: SimContext, run: Run, left: readonly Member[]): void {
    const { opening, standBy } = run.spec, { garden } = run, p = ctx.player, turn = squadFor(ctx.physics, run.spec.groupId).turn, lives = (id: number) => left.some((a) => a.id === id);
    // (`come`: he has come to this one's own place, or struck his mate there: told where he is even if he knows of him already)
    const join = (id: number, struck: number | null, at: number, come = false): void => {
      run.standing.delete(id);
      run.joined.add(id);
      if (struck === null) setStandsBy(ctx.physics, id, false); // (struck: the mark stays, it turns the rest of that step)
      turn?.hold(id, run.idle.has(id) ? Infinity : at + BATTLE.joinAfter);
      // (he may not have noticed the player yet: whoever joins knows of him)
      const he = left.find((a) => a.id === id);
      if (he && p && (come || he.awareness?.() !== 'alert') && !edgeBetween(ctx, he, p)) remind(ctx, he, { ...p.pos });
    };
    const hit = (id: number): boolean => run.fallen.has(id) || struckStandingBy(ctx.physics, id) !== null || left.some((a) => a.id === id && this.hurt(run, a));
    for (const { id, fallen, on, handsOn, also } of standBy ?? []) {
      if (!run.standing.has(id)) continue;
      if (garden) {
        const he = left.find((a) => a.id === id);
        if (!garden.inOpenAct(id) || garden.aside(id)) {
          if (garden.begun && he?.hp) run.had.set(id, he.hp()); // (an old wound as his act opens is no blow)
          continue;
        }
        if (!he && !run.fallen.has(id)) continue; // (called, and not in the game yet)
      }
      const struck = struckStandingBy(ctx.physics, id), enough = [...run.fallen].filter((k) => k !== id && (!garden || garden.inOpenAct(k))).length >= (fallen ?? Infinity);
      const come = standsOn(p, on) || (!!handsOn?.length && !!p && handsBusy(p) && handsOn.some((b) => boxContains(b, p.pos)))
        || !!also?.some(hit) || (!!garden && hit(id));
      if (struck !== null || enough || come) join(id, struck, struck === null || enough || come ? ctx.time : struck, come);
    }
    // (when all who are due have joined and everyone alive still stands by: ONE of them joins, or nobody would fight)
    // (but not one with a place of his own, `on`: the player can always go there, and until then he keeps it)
    // (of the company he is on, if it has any: the others wait in any case)
    const up = run.active, those = up ? left.filter((a) => up.ids.has(a.id)) : left;
    const one = those.every((a) => run.standing.has(a.id)) ? standBy?.find((b) => !b.on?.length && those.some((a) => a.id === b.id)) : undefined;
    if (one) join(one.id, null, ctx.time);
    if (!opening || !turn || !p) return;
    if (opening.first !== undefined && (!lives(opening.first) || run.idle.has(opening.first))) turn.passFirst(); // (nobody waits for one whose company waits)
    if (ctx.time > run.began + opening.alone) return;
    const seen = new Set<number>();
    for (const a of [...left, ...(run.coven?.active() ?? [])]) if (inPicture(ctx, boxCenter(a.bounds()))) seen.add(a.id);
    turn.look(seen);
  }
  /** FODDER WARNS ONLY INSIDE HIS PICTURE (turn.ts setFodderView), each step of a fight that has any: which of those who fight are outside it and which are in it (per lane). */
  private fodderView(ctx: SimContext, run: Run, left: readonly Member[]): void {
    if (run.report.state !== 'fighting' || !ctx.player?.alive()) return;
    const turn = squadFor(ctx.physics, run.spec.groupId).turn;
    if (!turn) return;
    const out = new Set<number>(), seen = new Set<number>();
    for (const a of left) {
      // (a holder counts as neither in nor out of his picture, as one who stands by: Lead b419865f)
      if (!run.fodderIds.has(a.id) && !run.pictureLeaders?.has(a.id)) continue;
      if (standsBy(ctx.physics, a) || run.idle.has(a.id) || run.cutOff.has(a.id) || (run.garden && !run.garden.activeInAct(a.id))) continue;
      if (!inMemberPicture(ctx, a)) out.add(a.id);
      // A visible yard guard who isn't bidding cannot answer the player. Don't reset his lane's grace.
      else if (run.spec.yard && !turn.bidding(a.id, ctx.time)) continue;
      // A garden bow in view without a shot must not keep resetting the grace for every unseen bow.
      else if (!run.garden || !isArcher(a) || (a.couldDraw?.(ctx) ?? true)) seen.add(a.id);
    }
    turn.setCloseQuarters(run.garden?.closeQuarters(ctx.player.pos) ?? false);
    turn.setFodderView(out, seen, ctx.time);
  }
  /** FODDER OFF ITS TURN CUTS HIM OFF (an act's `holds`), each step of a fight that has any: a point in the player's view, neither too near him nor too far, goes to the nearest fodder whose class reads
   *  cutOffFor (`canCutOff`, today the reds), and he keeps it from step to step (with GARDEN.holdGraceSec of camera-turn grace once the point leaves his picture). He gives it up immediately as the
   *  player comes near it or him, and for good (in this attempt) once he is hurt: from then on he fights. */
  private cutOffs(ctx: SimContext, run: Run, left: readonly Member[]): void {
    const p = ctx.player, { garden } = run, holds = garden?.holds();
    if (!garden || !holds || !p?.alive()) return this.dropCutOffs(ctx.physics, run);
    const turn = squadFor(ctx.physics, run.spec.groupId).turn;
    const inRange = new Set(holds.filter((h) => {
      const d = distXZ(h, p.pos);
      return d >= GARDEN.holdMinDist && d <= GARDEN.holdMaxDist;
    }));
    const inView = new Set([...inRange].filter((h) => inPicture(ctx, { x: h.x, y: h.y + 1, z: h.z })));
    const allFodder = left.filter((a) => run.fodderIds.has(a.id) && !run.spec.lanes?.far.includes(a.id) && !standsBy(ctx.physics, a) && !run.idle.has(a.id) && garden.activeInAct(a.id));
    const able = new Map<number, Member>();
    for (const a of allFodder) if ((a as { canCutOff?: boolean }).canCutOff === true && !turn?.holds(a.id) && !this.hurt(run, a) && distXZ(a.pos, p.pos) >= GARDEN.holdMinDist) able.set(a.id, a);
    const validPoints = new Set(inView);
    for (const [id, h] of run.cutOff) {
      if (inView.has(h)) run.cutOffSeen.set(id, ctx.time);
      if (able.has(id) && inRange.has(h) && (inView.has(h) || ctx.time - (run.cutOffSeen.get(id) ?? -Infinity) <= GARDEN.holdGraceSec + 1e-9)) validPoints.add(h);
    }
    const most = Math.min(validPoints.size, GARDEN.holdMaxCount, Math.max(0, allFodder.length - 1));
    const free = new Set(inView);
    let kept = 0;
    for (const [id, h] of run.cutOff) {
      const stillInGrace = inView.has(h) || ctx.time - (run.cutOffSeen.get(id) ?? -Infinity) <= GARDEN.holdGraceSec + 1e-9;
      if (kept < most && able.has(id) && inRange.has(h) && stillInGrace) {
        kept++;
        able.delete(id);
        free.delete(h);
        continue;
      }
      run.cutOff.delete(id);
      run.cutOffSeen.delete(id);
      setCutOff(ctx.physics, id, null);
    }
    for (const h of free) {
      if (run.cutOff.size >= most) break;
      let best: Member | null = null;
      for (const a of able.values()) if (!best || distXZ(a.pos, h) < distXZ(best.pos, h)) best = a;
      if (!best) break;
      able.delete(best.id);
      run.cutOff.set(best.id, h);
      run.cutOffSeen.set(best.id, ctx.time);
      setCutOff(ctx.physics, best.id, h);
    }
  }
  private dropCutOffs(world: PhysicsWorld, run: Run): void {
    for (const id of run.cutOff.keys()) setCutOff(world, id, null);
    run.cutOff.clear();
    run.cutOffSeen.clear();
  }
  /** Nobody of this battle stands by, no company of it waits, and nobody holds a point. */
  private uncover(run: Run): void {
    run.cover?.held.unshield();
    run.cover = undefined;
  }
  private dismiss(world: PhysicsWorld, run: Run): void {
    this.uncover(run);
    this.thaw(world, run, this.now);
    this.dropCutOffs(world, run);
    for (const { id } of run.spec.standBy ?? []) setStandsBy(world, id, false);
    run.standing.clear();
    if (run.bladesHeld) squadFor(world, run.spec.groupId).turn?.setBladesHold(false);
    run.bladesHeld = false;
    run.farPressureAt = undefined;
    if (run.drill || run.fodderIds.size > 0) squadFor(world, run.spec.groupId).turn?.setFodderView(NOBODY, NOBODY, this.now);
    run.active = null;
    run.garden?.dismiss(world, this.now);
    if (run.spec.room && run.report.state === 'won') run.roomAlarm = false;
    if (run.drill || (run.spec.room && !run.roomAlarm)) setYardAlarm(world, run.spec.groupId, false);
    run.drill?.dismiss(world, squadFor(world, run.spec.groupId).turn, this.now);
    if (!run.idle.size) return;
    const turn = squadFor(world, run.spec.groupId).turn;
    for (const id of run.idle) {
      setCompanyWaits(world, id, false);
      turn?.hold(id, this.now); // (from now on held by nothing)
    }
    run.idle.clear();
  }
  /** CharacterView.mourning of this actor (Battle.opening.mourning): 1 until his battle begins, evenly down to 0 over its quiet; undefined:
   *  he is no member of such a battle. */
  mourning(id: number): number | undefined {
    const r = this.runs.find((q) => q.spec.opening?.mourning && q.ids.has(id));
    if (!r) return undefined;
    if (r.report.state === 'waiting' || r.report.state === 'asleep') return 1;
    const quiet = r.spec.opening!.quiet;
    return r.report.state === 'won' || quiet <= 0 ? 0 : Math.max(0, 1 - (this.now - r.began) / quiet);
  }
  /** As before the first attempt (its reset; the game's own after a death), also one that `keeps`: this alone makes it whole again. One with a ground that is won stays won: this does nothing to it.
   *  One without a ground begins anew also then: nothing of it is saved, and its members may stand again after a death. */
  restart(groupId: number): void {
    for (const r of this.runs) if (r.spec.groupId === groupId && (r.report.state !== 'won' || !r.spec.ground)) {
      if (this.physics) setBattleAsleep(this.physics, groupId, false); // (a boss still in his fight puts it to sleep again on the next step)
      r.lost = false;
      r.roomAlarm = false;
      r.fallen.clear();
      r.stood.clear();
      r.had.clear();
      r.again = true;
      r.joined.clear();
      r.garden?.reset(this.physics, this.now);
      Object.assign(r.rested, { on: false, fallen: 0 });
      r.companies?.forEach((c, i) => {
        c.down = false;
        if (this.physics) setCompanyFallen(this.physics, groupId, i, false);
      });
      for (const i of r.partsOff) if (this.physics) setGroundPartOff(this.physics, groupId, i, false);
      r.partsOff.clear();
      r.gone = 0;
      r.visit = 0;
      r.passageT = 0;
      r.toldT = 0;
      r.passageRefill = 0;
      if (this.awayNow?.groupId === groupId) this.awayNow = null;
      Object.assign(r.report, { state: 'waiting', outside: 0 });
      if (r.report.wisps) r.report.wisps.risen = 0;
      r.coven?.forget();
      if (this.physics) this.dismiss(this.physics, r);
    }
  }
  /** A saved run: the first `count` acts of this battle are cleared (0: none; never all of them, that is setWon). It opens with the act after them, in the attempt that has not begun yet and in
   *  every one from the next restart on. Whoever of them is in the game all the same is told to leave (`breakOff`) as it begins; no `actWon` is said for them. */
  setClearedActs(groupId: number, count: number): void {
    for (const r of this.runs) if (r.spec.groupId === groupId) r.garden?.setCleared(count);
  }
  /** A saved run: this battle was won before. */
  setWon(world: PhysicsWorld, groupId: number): void {
    setBattleWon(world, groupId, true);
    for (const r of this.runs) if (r.spec.groupId === groupId) {
      Object.assign(r.report, { state: 'won', outside: 0 }, r.report.wisps && { wisps: { risen: r.report.wisps.of, of: r.report.wisps.of } });
      this.dismiss(world, r);
    }
  }
  /** Members gone alive (see Run.gone), per battle. `now` > 0: this battle cannot be fought at the moment. It holds nobody: he may walk off its
   *  ground as ever, and it is asked for again only while he is on it. `ever` > 0: a fault to look into. */
  missing(): { groupId: number; now: number; ever: number }[] {
    return this.runs.map((r) => ({ groupId: r.spec.groupId, now: r.away.size, ever: r.everGone }));
  }
  reports(): readonly Readonly<BattleReport>[] {
    return this.runs.map((r) => r.report);
  }
  /** Active outside-the-ground countdown from the exact clock that resets the battle. Null when no battle is currently counting down. */
  away(): BattleAway | null {
    return this.awayNow ? { ...this.awayNow } : null;
  }
}
