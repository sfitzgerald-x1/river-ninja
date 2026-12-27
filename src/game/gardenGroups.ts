// THE GARDEN's BATTLE IN FOUR SEASONS, THE GAME's SIDE (Palace Garrison bb5f9539). WHO, FROM WHERE and TO WHERE is the level's (world/journey/palace/gardenGroups.ts: `groupStage`), WHEN is
// the runner's (mechanics/enemies/battle.ts, through battles.ts); here it is done: a season's door opens, its keeper comes in while time stands still, his people stand at their posts or run
// out, spring's crowd comes back once out of its door, whites and reds come down the walls, and each season won is told to the save. No Three.js, no DOM.
// (`gardenBattle.ts` is the battle in its first order. It stays as it is beside this one, and what both need is written here again: nothing of it but three numbers is exported.)
//
// THE FOUR DOORS' LEAVES leave the level before the Sim is built (`prepareGardenGroupDoors`), or they would stand in the static ground for good. A shut door's are dynamic solids. THAT LIST
// HAS ANOTHER OWNER (GateController): whoever composes it anew has to ask `solids()` too.
//
// A SEASON WON STAYS WON: nobody of it comes again, and the next attempt opens with the one after it, also after a death or a load.
//
// THE DOORS' RULE (Palace Garrison e2937056: "the gates open with no enemies jumping out", "the area behind the gate after it opens is a magic wall"): a door opens only for somebody who goes through it, out or home, and shuts
// behind the last of them, never on anybody. WHAT STOPS HIM HE SEES: its leaves are solid only while they are drawn shut. All four are shut at a load and after a death, those of the seasons he has won too.
import type { Actor, CharacterView, EnemySpawn, Level, ProjectileLike, SimContext, Solid } from '../core/contract';
import { BODY_SIZE, FIXED_DT } from '../core/contract';
import { bodyBox } from '../core/physics';
import { emptyInput } from '../core/input';
import { box3, clamp, copy3, dist3, distXZ, forwardFromYaw, lerp3, yawOf, type Box3, type Vec3 } from '../core/math';
import type { Sim } from '../core/sim';
import { isNinja, squadFor, squadsOf, type NinjaActor } from '../mechanics/enemies';
import { navFor, supportAt } from '../mechanics/enemies/nav';
import { tideEye } from '../mechanics/enemies/tidePlaces';
import { GARDEN, warpPost, type ArrivalCall, type BattleStep, type Member } from '../mechanics/enemies/battle';
import { WALL_WAVE, WallWave, chooseDescent, type DescentPoint } from '../mechanics/enemies/wallWave';
import { onGround, setStandsBy } from '../mechanics/shared/battle';
import { SORCERER } from '../mechanics/sorcerer';
import { GardenWisps, isWisp } from '../mechanics/wisp';
import { doorPlaces } from '../world/journey/palace/gardenDoorsData';
import { GARDEN_COMPANY, groupStage, type GardenCome, type GardenGroups, seasonOfGroups } from '../world/journey/palace/gardenGroups';
import { AUTUMN_GHOST_AREAS, tideForm } from '../world/journey/palace/gardenWaves';
import { GARDEN_PLAN } from '../world/journey/palace/gardenPlan';
import { palaceLift } from '../world/journey/palace/courtData';
import type { HeartBattles } from './battles';
import { BossEntrance, type BossEntranceSpec, type EntranceBeat } from './bossEntrance';
/** Health pips restored when a season's keeper falls. */
export const KEEPER_HEAL_PIPS = 2;
/** s an entrance lasts at least. */
export const SHOT_S = 2.3;
/** s a white takes from a wall's top to the floor. */
export const DROP_S = 1.8;

export interface GardenBattle {
  readonly entrance: BossEntrance;
  /** Whoever comes in with the entrance: the picture says that he is there, so no "!" hangs over him. */
  readonly entranceActors: ReadonlySet<number>;
  /** Ids of all who come later than the load: none of them is a spawn of the level. */
  readonly latecomers: ReadonlySet<number>;
  /** The leaves that stand now: for whoever composes the dynamic solids. */
  solids(): readonly Solid[];
  readonly gateOpen: boolean;
  readonly pagodaLit: boolean;
  /** `BattleHost.onStep`: what the runner asks for in this step, right after the sim's. */
  onStep(out: BattleStep, ctx: SimContext): void;
  /** Once per fixed step BEFORE the sim's, with the raw input. `still`: do not step the sim now. `ended`: the entrance is over with this step
   *  (give the player his camera back: `entrance.applyCamera`). */
  stepEntrance(input: SimContext['input'], dt: number, tapSkip?: boolean): { still: boolean; ended: boolean };
  /** What the picture shows of one who is led in or fades away: his own view does not know of it. */
  pose(v: CharacterView): void;
  /** `BattleHost.onReset`: it has started over while the player lives. */
  onReset(groupId: number): void;
  /** `BattleHost.onRewind`: his death takes the world back. */
  rewind(): void;
}

import { SPRING_GATE_RETURN_S, openingFromPlan } from './gardenOpening';
import { GARDEN_SEAL_XZ } from './gardenSeasonSave';

export type Season = 1 | 2 | 3 | 4;
/** Only `false` and 'waiting' (shut, and it rattles) are solid. `true` and 'closing' let everybody through: its leaves are still moving, or gone. */
export type DoorState = boolean | 'waiting' | 'closing';
const SEASONS: readonly Season[] = [1, 2, 3, 4];

/** The first keeper's shot: the eye stands `ahead` m before the place he ends on, `up` over it, and looks at him `at` high. */
interface Shot { id: string; ahead: number; up: number; at: number; beat: EntranceBeat; title: NonNullable<EntranceBeat['title']> }
const SHOTS: Readonly<Record<Season, Shot>> = {
  // the Berserker: his landing shakes the picture
  1: { id: 'garden-berserker', ahead: 3.4, up: 0.72, at: 1.55, beat: { jolt: { at: 0.46, duration: 0.1, amount: 0.2 } }, title: { name: 'THE BLOSSOM BUTCHER', line: 'Warden of the Spring Garden', season: 1, from: 0.14 } },
  2: { id: 'garden-samurai', ahead: 4, up: 0.8, at: 1.5, beat: { jolt: null }, title: { name: 'THE LORD OF THE TOWER', line: 'Warden of the Summer Garden', season: 2 } },
  // the Sorceress: from low on the open ground up at her, who hangs 3 m over it
  3: { id: 'garden-sorceress', ahead: 4.5, up: 0.75, at: 2.8, beat: { jolt: null }, title: { name: 'THE LADY OF LEAVES', line: 'Warden of the Autumn Garden', season: 3 } },
  4: { id: 'garden-ronin', ahead: 3, up: 1.6, at: 1.15, beat: { jolt: null }, title: { name: 'THE SNOWBOUND BLADES', line: 'Wardens of the Winter Garden', season: 4 } },
};
/** SPRING OPENS WITHOUT HIM: its gate bursts and four bandits storm out, then up along the cherry walk to the Butcher, who watches from his niche. An id of its own: whoever has seen this has not seen his leap (SHOTS[1]).
 *  Heights as built, the niche's floor at `floor`. */
type Point = readonly [number, number, number];
const SPRING_OPENING: { id: string; duration: number; floor: number; shots: readonly { until: number; camPos: readonly Point[]; lookAt: readonly Point[]; fov: number }[] } = {
  // Hard cut back behind the player at 3.0 s (duration === last shot's until) so the return never clips through the cherry walk's planks (Garrison 3b15abca).
  id: 'garden-spring-opening', duration: 3.85, floor: 73,
  shots: [
    // +0.35 s longer & 1 m wider so all six (3 bandits + 3 red ninjas 3283..3285 overtaking them) are clearly out on the plaza before the cut (Garrison 4b70f322).
    { until: 2.35, camPos: [[100.0, 70.4, 879.0], [102.0, 70.4, 879.5]], lookAt: [[111.4, 70.6, 880]], fov: 48 },
    { until: 3.85, camPos: [[84, 76.5, 880.5], [104, 75, 880]], lookAt: [[112.6, 74.3, 880]], fov: 46 },
  ],
};
/** m between those who come out of one door together and have no places of their own there. */
const ABREAST = 1.6;
/** The season in which the wisps rise. */
const WISPS_ACT = 3;
/** s after the cut back to him before the first of autumn's ghosts rise: the scene ends on the seven and the archers (the captain, 25 Dec) */
const WISPS_AFTER_S = 3;
/** One who is led to his post: m/s, and the most s it takes him. (The runner keeps a place for him for 10 s.) */
const LEAD = { speed: 4.5, crossing: 7.5, most: 8 } as const;
/** m/s from which he is drawn running. */
const RUNS_FROM = 3;
/** A post higher than this over the way to it is leapt up to, from so many m before it, over an arc so high. */
const LEAP = { over: 1.5, from: 5, arc: 2 } as const;
/** m round a door's leaves and the room behind them in which the player may not be as it shuts, and an enemy. (Less for them: one of winter's ronins has her post 0.7 m before the stone.) */
const DOOR_CLEAR = 1.5;
const DOOR_BODY = 0.6;
/** s a door stands open with nobody in it before it begins to shut. */
const CLOSE_HOLD_S = 0.4;
/** s of a sign that must be left for its door to rattle, and s after its end by which its people have come, or nobody does. */
const SIGN_LEAST_S = 1;
const SIGN_LATE_S = 0.5;
/** WHOEVER RUNS HOME: m/s, s of his fading, m from the ground before his door from which it opens for him, and from which he goes in however long it takes, s after which he fades wherever he is,
 *  m before the leaves where he waits for them, and m beside a door's middle line within which he can go straight in. */
const LEAVE = { speed: 6.5, fade: 0.5, opens: 3.5, near: 4, last: 8, stop: 0.8, lined: 2.4 } as const;
/** Ids of the solids of winter's stone where it lies rolled aside. (The gates' are 900,000 and up.) */
const OPEN_SOLID_ID = 890_000;
/** A white's landing speed (m/s) its puff is drawn for, and its way down in shares of DROP_S: clear of the wall by `out`, falling from `falls` on. */
const DROP_IMPACT = 4;
const DROP = { out: 0.3, falls: 0.2 } as const;
/** s the smoke lasts in which summer's sorcerer warps in. */
const WARP_S = 0.5;

export interface GardenGroupsSetup {
  stage: GardenGroups;
  /** the four doors' shut leaves, as the level had them */
  doorSolids: Record<Season, Solid[]>;
  /** Spring's niche shutter solid (taken out of level.solids before Sim, down once the Berserker is out and player is clear). */
  shutterSolids: Solid[];
  /** Autumn's pagoda door leaves + balcony shutters (taken out of level.solids before Sim; shut in spring and summer, open from autumn on; Garrison 45caba5c, the user 27 Dec). */
  pagodaSolids: Solid[];
  /** The maple hall's two sliding screens (taken out of level.solids before Sim; shut until autumn's last wave comes out, open from then on). */
  hallSolids: Solid[];
}

/** AFTER `placeGardenGroups(level)` and BEFORE `new HeartBattles` and `new Sim(level)`: takes the leaves of all four doors (plus Spring's niche shutter and Autumn's pagoda door/shutters) out of the level, and posts the Butcher in his niche. Null: it has no such garden, and nothing is touched. */
export function prepareGardenGroupDoors(level: Level): GardenGroupsSetup | null {
  const stage = groupStage(level); // (once, and first: it reads the leaves)
  if (!stage) return null;
  const leaves = (g: Season): Solid[] => level.solids.filter((s) => s.tag === stage.doors[g].tag);
  const doorSolids: Record<Season, Solid[]> = { 1: leaves(1), 2: leaves(2), 3: leaves(3), 4: leaves(4) };
  const shutterTag = stage.doors[1].shutter?.tag;
  const shutterSolids = shutterTag ? level.solids.filter((s) => s.tag === shutterTag) : [];
  const pagodaSolids = stage.pagoda
    ? [...level.solids.filter((s) => s.tag === stage.pagoda.tag), ...level.solids.filter((s) => s.tag === stage.pagoda.shutters.tag)]
    : [];
  const hallSolids = level.solids.filter((s) => s.tag === stage.hall.tag);
  const all = new Set([...SEASONS.flatMap((g) => doorSolids[g]), ...shutterSolids, ...pagodaSolids, ...hallSolids]);
  level.solids = level.solids.filter((s) => !all.has(s));
  // THE BUTCHER's POST IS HIS NICHE (the level has him in the yard behind the gate): there he stands at a load, after a death and as the battle starts over, and he would walk off to any other
  const butcher = stage.entrances[1][0];
  level.spawns.enemies = level.spawns.enemies.map((e) => (e.id === butcher.id ? { ...e, pos: copy3(butcher.from), yaw: butcher.yaw } : e));
  // THE FOOT OF THE STEPS BEGINS IT TOO: the Shogun's scene chains into spring, and after a death the same place opens it again (gardenOpening.ts), but the level's mark begins some metres farther in
  const battle = level.battles?.find((b) => b.groupId === stage.groupId);
  if (battle?.starts) {
    const { min: a, max: b } = battle.starts, { min: c, max: d } = openingFromPlan(level).trigger;
    battle.starts = box3(Math.min(a.x, c.x), Math.min(a.y, c.y), Math.min(a.z, c.z), Math.max(b.x, d.x), Math.max(b.y, d.y), Math.max(b.z, d.z));
  }
  return { stage, doorSolids, shutterSolids, pagodaSolids, hallSolids };
}

/** THE OPENING SCENE's CONTROLLER IN A GARDEN WITHOUT A BATTLE: no season follows the Shogun's scene, so its last shot leads nowhere. The camera glides back behind the player, and no gate opens.
 *  (`openingSpec` chains for the battle's sake, gardenOpening.ts.) */
export class SceneOnlyEntrance extends BossEntrance {
  override trigger(spec: BossEntranceSpec, beat?: EntranceBeat): void {
    super.trigger(spec.chain ? { ...spec, chain: false, duration: spec.duration + SPRING_GATE_RETURN_S } : spec, beat);
  }
}

export interface GardenGroupsOptions {
  sim: Sim;
  setup: GardenGroupsSetup;
  battles: Pick<HeartBattles, 'held' | 'holdEntrance' | 'releaseEntrance' | 'setClearedActs' | 'list'>;
  /** Spawn these exactly as at a load, into the sim at once. */
  spawn(spawns: EnemySpawn[]): void;
  /** This one stands somewhere else at once (drawn there, not sliding there). */
  placed?(id: number): void;
  /** What the picture shows of a door, whenever it changes. (All four are shut at the start, which nobody is told.) */
  onDoorChange?(group: Season, state: DoorState): void;
  /** Spring's niche shutter: `true` open, `'closing'` 0.5 s drop once clear, `false` seated shut. */
  onShutterChange?(state: boolean | 'closing'): void;
  /** What the picture shows of the pagoda's door & balcony shutters (open from autumn on, through winter and after the win, the user: "when autumn ends, dont close up the pagoda"). */
  onPagodaOpen?(state: boolean | 'closing'): void;
  /** The maple hall's screens: true as the last wave comes out of it, and stays; false as autumn starts over. */
  onMapleHallOpen?(open: boolean): void;
  /** The pagoda's lights: out once all of autumn's archers on its balcony have fallen. */
  onPagodaLit?(lit: boolean): void;
  /** Seasons won before (RunSave.gardenSeasons). */
  wonSeasons?: number;
  /** One more is won, and he is healed: the save is due. */
  onSeasonWon?(wonSeasons: Season): void;
  /** Entrances he has watched already (RunSave.seenEntrances). */
  seen?: Iterable<string>;
  reducedMotion?: boolean;
}

/** One who has not come yet, as the drawing tells its figures apart (render/characters, UpcomingCharacter). */
export interface GardenNext { id: number; kind: 'ninja'; variant: ReturnType<NonNullable<ReturnType<typeof groupStage>>['classOf']>; armoured: boolean; guardian: boolean }
/** Figures are built ahead only so near the seal (m; the garden reaches 90 m east of it), and of a season under way only so many of a kind beside the next season's first. */
const NEXT_WITHIN_M = 110, NEXT_OF_A_KIND = 4;

export interface GardenGroupsBattle extends GardenBattle {
  readonly wonSeasons: number;
  readonly shutterDown: boolean;
  readonly pagodaOpen: boolean | 'closing';
  /** Non-null after a live garden restart (`onReset` while alive) until the player steps back on the seal/mark; null after death, reload, during any entrance, or once all four seasons are won (Garrison deb03081). */
  readonly returnToSeal: { pos: Vec3 } | null;
  /** Same as `returnToSeal`, adding `hidden` (sampled at 4 Hz via `lineOfSight` from `camPos` to 0.3 m over the seal, ignoring leaves; Garrison b3bc5310). */
  returnToSealFor(camPos: Vec3, now: number): { pos: Vec3; hidden: boolean } | null;
  doorState(group: Season): DoorState;
  /** Who comes next: a new list only when it has changed (main.ts hands it to the drawing, which builds these figures one a picture). */
  upcoming(): readonly GardenNext[];
  /** Who opens the season he stands before, wherever he is: the kinds to warm up behind the boot veil. */
  openers(): readonly GardenNext[];
  /** After a death has put the level's people back (worldReset.ts does so AFTER `rewind`): the keepers of the seasons he has won go again. */
  settle(): void;
}

/** One on his way to his post, over `path`; if `dropSecs > 0`, the first leg (`path[0] -> path[1]`) is a real DROP_S wall drop before running the rest; the last leg is an arc where `leaps`. */
interface Lead { crossingLane?: number; wallSign?: number; man: Actor; path: Vec3[]; dropSecs: number; leaps: boolean; len: number; wait: number; secs: number; t: number; hp: number }
/** The entrance under way. `wait`: s until his door is open, `secs`: how long his own part takes, `t`: how much of it has run. `watches`: spring's opening, in which he only looks on.
 *  `amid`: he comes into a fight under way, and nobody else moves meanwhile. */
interface EntranceCue { at: number; cue: 'leap' | 'land' | 'scrape' | 'roar' | 'run' | 'draw' | 'swipe' | 'slide' | 'wave'; seconds?: number; pos?: Vec3; fired?: boolean }
/** Derived Butcher mid-fight entrance timings (s): crouch in niche -> heavy 1.30 s flight -> landing impact & roaring hold (Captain 4e93e88f). */
const BUTCHER_CROUCH_S = 0.55;
const BUTCHER_FLIGHT_S = 1.3;
const BUTCHER_LAND_S = BUTCHER_CROUCH_S + BUTCHER_FLIGHT_S; // 1.85 s
const BUTCHER_HOLD_S = 1.75;
const BUTCHER_TOTAL_S = BUTCHER_LAND_S + BUTCHER_HOLD_S; // 3.60 s
interface Shown { act: Season; keeper?: Member; wait: number; secs: number; t: number; watches?: true; amid?: true; /** Butcher's mid-fight hold: faces the chosen camera from landing to end of hold (never his back). */ faceYaw?: number; /** Butcher's re-staged 3.60 s leap clock (scales BerserkerActor.enter()'s 0.35 / 0.85 / 1.20 s phases cleanly). */ butcherElapsed?: number; /** Lead-in seconds before Butcher begins crouching/leaping inside the unified Spring opening (2.50 s). */ butcherStart?: number; /** Timed audio/VFX cues fired on the entrance's own clock (never on load/reset). */ cues?: EntranceCue[]; cueSkipped?: boolean; /** Lord of the Tower 4-shot entrance (Captain 14d0f6e8 / cbbf2486): 4.80 s total, no climbing. */ towerLord?: { start: Vec3; edge: Vec3; fight: Vec3; inFight: boolean; yaw: number; elapsed: number; gateOpened: boolean; pendingCalls: readonly { ids: readonly number[]; caster?: number }[] }; /** Lady of Leaves gate-glide + rise + show leaf wave + pagoda archer pan (Captain d0a8a1f1 / a9bef4ac): 5.70 s total. */ autumnLady?: { elapsed: number; gateOpened: boolean; fightersCalled: boolean; start: Vec3; lowOut: Vec3; highOut: Vec3; yaw: number; pendingCalls: readonly { ids: readonly number[]; caster?: number }[] }; /** Snowbound Blades slide-cut entrance (Captain cbbf2486 / a9bef4ac): 4.00 s total, both Ronins (3080, 3115) cross 11 m out of Winter's stone gate. */ snowBlades?: { elapsed: number; gateOpened: boolean; r1: { id: number; start: Vec3; end: Vec3; slideYaw: number; faceYaw: number; at: number }; r2: { id: number; start: Vec3; end: Vec3; slideYaw: number; faceYaw: number; at: number } }; }
/** A white on its way down a wall; `t`: for how many s. */
interface Drop { man: Actor; from: Vec3; to: Vec3; t: number }
/** A door that says somebody is about to come out of it. */
interface Sign { act: Season; left: number }
/** One who runs home through his season's door along a staggered nav route at LEAVE.speed (or vanishes in an ink-smoke puff before the next season's scene). */
interface Leaving { man: Actor; act: Season; goal: Vec3; path?: Vec3[]; wp: number; routed?: boolean; puff?: boolean; runs: boolean; t: number; fade: number; lastPos: Vec3; stuckFor: number }
/** A doorway and the room behind it, seen from above, under `top`; and along the way out (`f`, counted from the room's middle) the leaves' two faces and the ground before the door. */
interface Doorway { x0: number; x1: number; z0: number; z1: number; top: number; f: Vec3; back: number; front: number; out: number }

export function createGardenGroupsBattle(opts: GardenGroupsOptions): GardenGroupsBattle {
  const { sim, battles } = opts, { stage, doorSolids, shutterSolids, pagodaSolids, hallSolids } = opts.setup, { groupId } = stage;
  /** The pagoda's door & balcony shutters: shut in spring and summer, open from autumn on. They only shut again, in 1.2 s, if the garden starts over from before autumn while he stands in there, and never on him: once he is outside. */
  const PAGODA_CLOSE_S = 1.2;
  let pagodaState: boolean | 'closing' = false;
  let pagodaWanted = false;
  let hallOpen = false, hallWanted = false;
  let pagodaCloseLeft = 0;
  /** Seal center for `HudView.battleReturn` ("Return to the seal") after a live restart while alive (Garrison deb03081). */
  const sealPos: Vec3 = {
    x: GARDEN_SEAL_XZ.x,
    y: sim.physics.groundHeight(GARDEN_SEAL_XZ.x, GARDEN_SEAL_XZ.z, openingFromPlan(sim.level).seal.y + 1).y,
    z: GARDEN_SEAL_XZ.z,
  };
  const sealTarget: Vec3 = { x: sealPos.x, y: sealPos.y + 0.3, z: sealPos.z };
  let needReturn = false;
  let sealHidden = false;
  let sealCheckedAt = -Infinity;
  const battle = sim.level.battles?.find((b) => b.groupId === groupId);
  if (!battle?.acts || battle.acts.length !== SEASONS.length) throw new Error("the garden's groups: their battle is not on this level (placeGardenGroups comes first)");
  const acts = battle.acts;
  /** The mains of each season, whose fall gives hearts. */
  const mainsOf = (act: Season): readonly number[] => acts[act - 1].mains ?? stage.entrances[act].map((e) => e.id);
  /** Everybody who comes with a season but not by a wall, a spell or out of a grave. */
  const comers = (act: Season): GardenCome[] => [...stage.arrivals[act], ...stage.entrances[act].slice(1)];
  const back = SEASONS.flatMap((g) => (stage.returns[g] ?? []).map((c) => ({ act: g, c })));
  const keepers: readonly number[] = SEASONS.map((g) => stage.entrances[g][0].id);
  const butcher = stage.entrances[1][0];
  /** Who comes later in a season (`later`): spring's Butcher, its lieutenant and its reds. */
  /** the members of every season's tides (`Battle.acts[].tides`) */
  const inTide: ReadonlySet<number> = new Set(acts.flatMap((a) => (a.tides?.of ?? []).flat()));
  /** whoever comes in the course of a season: its tides in their order, then the others */
  const laterOf = (act: Season): number[] => [...(acts[act - 1].tides?.of ?? []).flat(), ...(acts[act - 1].later ?? []).flatMap((l) => l.ids)];
  /** ... and of them those who are one of many. */
  const laterFodder: ReadonlySet<number> = new Set(SEASONS.flatMap((g) => laterOf(g).filter((id) => !mainsOf(g).includes(id))));
  const latecomers: ReadonlySet<number> = new Set([...(battle.waves ?? []).flatMap((w) => w.ids), ...acts.flatMap((a) => a.company ?? []), ...SEASONS.flatMap(laterOf), ...back.map(({ c }) => c.id)].filter((id) => !keepers.includes(id)));
  const entranceActors: ReadonlySet<number> = new Set(SEASONS.flatMap((g) => [...stage.entrances[g], ...stage.arrivals[g]].map((c) => c.id)));
  const lampIds: readonly number[] = GARDEN_COMPANY[3].posted;
  const descents = (act: Season): DescentPoint[] => stage.descents[act].map((d) => ({ top: d.top, floor: d.foot, yaw: d.yaw }));

  let wonSeasons = clamp(Math.floor(opts.wonSeasons ?? 0), 0, SEASONS.length);
  const doors: Record<Season, DoorState> = { 1: false, 2: false, 3: false, 4: false };
  /** s until a door that opens is out of the way, until one that shuts is seated, and s one has stood open with nobody in it. */
  const openingLeft: Record<Season, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }, closingLeft: Record<Season, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }, clearFor: Record<Season, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let signs: Sign[] = [];
  const leads = new Map<number, Lead>();
  let shore: ArrivalCall[] = [];
  const crossings = new Set<ArrivalCall>();
  const crossing = new Map<number, Season>();
  const deck: { y: number; solid: Solid | null } = { y: 0, solid: null };
  const fighting = new Set<number>();
  const ledTides = new Map<number, NonNullable<ArrivalCall['tide']>['handBack']>();
  function handBack(all = false): void {
    for (const [id, release] of ledTides) if (all || !leads.has(id)) {
      ledTides.delete(id);
      release(id);
    }
  }
  /** Reds that have been called and have no place on a wall yet. Once they stand there, each is led by his own wave (wallWave.ts). */
  let choosing: { ids: readonly number[]; wave: WallWave }[] = [];
  let standing: WallWave[] = [];
  /** Whites that have been called and have no place on a wall yet, and those on their way down. */
  let whites: { id: number; act: Season }[] = [];
  const drops = new Map<number, Drop>();
  /** The sorcerer who has been called and has not warped in yet. */
  let warping: number | null = null;
  /** Mains who have been seen alive in this attempt, those who have fallen in it, and those whose fall has been looked at. */
  const seenUp = new Set<number>(), fallen = new Set<number>(), paid = new Set<number>();
  /** Who has broken off, running home through their season's door before fading out. */
  const leaving = new Map<number, Leaving>();
  /** Whose season is whose. */
  const seasonOf = new Map<number, Season>();
  for (const g of SEASONS) {
    const { keeper, company = [], refill } = acts[g - 1];
    for (const id of [...(keeper === undefined ? [] : [keeper]), ...company, ...(refill?.ids ?? []), ...laterOf(g), ...(battle.waves?.[g - 1]?.ids ?? [])]) seasonOf.set(id, g);
  }
  /** Autumn's wisps, made as autumn opens. `wispsDue`: its entrance is over, and they rise in the next step of the fight. */
  let wisps: GardenWisps | null = null, wispsFrom = 0;
  let wispsDue = false;
  let shown: Shown | null = null;
  /** Has spring's opening been shown in this attempt? */
  let springOpened = wonSeasons >= 1;
  /** The reds who stand in spring's open gate as the Butcher leaps, and run as he has landed. */
  let atGate: readonly number[] = [];
  let lit = true, lampsCame = false;

  const won = (): boolean => battles.held.won.has(groupId);
  const isWon = (g: Season): boolean => g <= wonSeasons || won();
  /** (made anew: whoever starts a battle over replaces the sim's list of actors within the step) */
  const context = (dt = FIXED_DT): SimContext => sim.context(emptyInput(), dt);
  const inSim = (id: number): Actor | undefined => sim.actors.find((a) => a.id === id && a.faction === 'enemy');
  const asSeason = (act: number): Season => {
    const g = SEASONS.find((s) => s === act);
    if (!g) throw new Error(`the garden's groups: there is no season ${act}`);
    return g;
  };
  const put = (man: Actor, p: Vec3, vel: Vec3 = { x: 0, y: 0, z: 0 }): void => {
    Object.assign(man.pos, p);
    Object.assign(man.vel, vel);
  };

  // ---------------------------------------------------------------- the doors & Spring's niche shutter
  const SHUTTER_DROP_S = 0.5;
  /** s into the Butcher's leap when the shutter is allowed to start its 0.5 s drop (subject to niche clearance). */
  const SHUTTER_CUE_S = 0.6;
  const shutterSpec = stage.doors[1].shutter;
  let shutterWanted = wonSeasons >= 1;
  let shutterState: boolean | 'closing' = wonSeasons >= 1 ? false : true;
  let shutterDown = shutterSolids.length > 0 && wonSeasons >= 1;
  let shutterDropLeft = 0;
  const boxesOverlap = (a: Box3, b: Box3): boolean =>
    a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;
  function nicheOccupied(): boolean {
    if (!shutterSpec) return false;
    const hit = (b: Box3): boolean => boxesOverlap(b, shutterSpec.room) || shutterSpec.leaves.some((l) => boxesOverlap(b, l));
    if (sim.player && hit(sim.player.bounds())) return true;
    const berserker = inSim(butcher.id);
    if (berserker && berserker.hp() > 0 && hit(berserker.bounds())) return true;
    return false;
  }
  function setShutter(next: boolean | 'closing', seatSolid: boolean): void {
    const solidChanged = shutterDown !== seatSolid;
    const stateChanged = shutterState !== next;
    shutterDown = seatSolid;
    shutterState = next;
    if (solidChanged) composeSolids();
    if (stateChanged) opts.onShutterChange?.(next);
  }
  function stepShutter(dt: number): void {
    if (!shutterSolids.length) return;
    if (!shutterWanted) {
      shutterDropLeft = 0;
      setShutter(true, false);
      return;
    }
    if (shutterDown) return;
    if (nicheOccupied()) {
      shutterDropLeft = 0;
      setShutter(true, false);
      return;
    }
    if (shutterState === true) {
      shutterDropLeft = SHUTTER_DROP_S;
      setShutter('closing', false);
      return;
    }
    if (shutterState === 'closing') {
      shutterDropLeft -= dt;
      if (shutterDropLeft <= 1e-9) {
        shutterDropLeft = 0;
        setShutter(false, true);
      }
    }
  }
  const doorwayOf = (g: Season): Doorway => {
    const { leaves, inside, out, yaw } = stage.doors[g], room = doorPlaces().find((d) => d.group === g)?.inside;
    if (!room) throw new Error(`the garden's groups: door ${g} has no room`);
    const xs = [room.x0, room.x1, ...leaves.flatMap((b) => [b.min.x, b.max.x])], zs = [room.z0, room.z1, ...leaves.flatMap((b) => [b.min.z, b.max.z])];
    const f = forwardFromYaw(yaw), ahead = (x: number, z: number): number => (x - inside.x) * f.x + (z - inside.z) * f.z, faces = leaves.flatMap((b) => [ahead(b.min.x, b.min.z), ahead(b.max.x, b.max.z)]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), top: Math.max(...leaves.map((b) => b.max.y)), f, back: Math.min(...faces), front: Math.max(...faces), out: ahead(out.x, out.z) };
  };
  const doorways: Readonly<Record<Season, Doorway>> = { 1: doorwayOf(1), 2: doorwayOf(2), 3: doorwayOf(3), 4: doorwayOf(4) };
  /** Where a door's leaves lie once they are open, if the level says so (winter's stone, rolled aside; Garrison bfb6034b): solid from when it has come to rest until it begins to shut. A tag of their own: they are no shut leaves. */
  const openSolidsOf = (g: Season): Solid[] => {
    const openBoxes = (stage.doors[g] as { open?: readonly Box3[] }).open;
    return (openBoxes ?? []).map((box, i) => ({ id: OPEN_SOLID_ID + g * 100 + i, box, material: doorSolids[g][0]?.material ?? 'stone', tag: `${stage.doors[g].tag}-open` }));
  };
  const openSolids: Readonly<Record<Season, Solid[]>> = { 1: openSolidsOf(1), 2: openSolidsOf(2), 3: openSolidsOf(3), 4: openSolidsOf(4) };
  /** Do they stand in the world? */
  const openStands: Record<Season, boolean> = { 1: false, 2: false, 3: false, 4: false };
  const solids = (): Solid[] => [
    ...SEASONS.flatMap((g) => (doors[g] === false || doors[g] === 'waiting' ? doorSolids[g] : openStands[g] ? openSolids[g] : [])),
    ...(shutterDown ? shutterSolids : []),
    ...(pagodaState === false ? pagodaSolids : []),
    ...(hallOpen ? [] : hallSolids),
  ];
  function composeSolids(): void {
    const mine = new Set([...SEASONS.flatMap((g) => [...doorSolids[g], ...openSolids[g]]), ...shutterSolids, ...pagodaSolids, ...hallSolids]);
    sim.physics.setDynamicSolids([...sim.physics.dynamicSolids().filter((s) => !mine.has(s)), ...solids()]);
  }
  function playerInPagoda(): boolean {
    const he = sim.player?.alive() ? sim.player.bounds() : null;
    if (!he || !stage.pagoda) return false;
    const m = 0.4;
    for (const b of stage.pagoda.places) {
      if (he.max.x > b.min.x - m && he.min.x < b.max.x + m && he.max.y > b.min.y - 0.1 && he.min.y < b.max.y + 0.1 && he.max.z > b.min.z - m && he.min.z < b.max.z + m) return true;
    }
    return pagodaSolids.some((s) => boxesOverlap(he, s.box));
  }
  /** THE MAPLE HALL's SCREENS: solids and picture in the same step. They shut again only as autumn starts over, and never on him: then once he is out of the hall. */
  function setHall(open: boolean): void {
    hallWanted = open;
    if (hallOpen === open || !hallSolids.length || (!open && playerInHall())) return;
    hallOpen = open;
    composeSolids();
    opts.onMapleHallOpen?.(open);
  }
  function playerInHall(): boolean {
    const he = sim.player?.alive() ? sim.player.bounds() : null;
    return !!he && stage.hall.places.some((b) => boxesOverlap(he, b));
  }
  function setPagoda(state: boolean | 'closing', forceNotify = false): void {
    const changed = pagodaState !== state;
    pagodaState = state;
    if (changed) composeSolids();
    if (changed || forceNotify) opts.onPagodaOpen?.(state);
  }
  function stepPagoda(dt: number): void {
    if (!pagodaSolids.length) return;
    if (pagodaWanted) {
      pagodaCloseLeft = 0;
      setPagoda(true);
      return;
    }
    if (pagodaState === true) {
      if (!playerInPagoda()) {
        pagodaCloseLeft = PAGODA_CLOSE_S;
        setPagoda('closing');
      }
    } else if (pagodaState === 'closing') {
      if (playerInPagoda()) {
        pagodaCloseLeft = 0;
        setPagoda(true);
      } else {
        pagodaCloseLeft -= dt;
        if (pagodaCloseLeft <= 1e-9) {
          pagodaCloseLeft = 0;
          setPagoda(false);
        }
      }
    }
  }
  function doorCenter(g: Season): Vec3 {
    const ls = stage.doors[g].leaves;
    if (!ls.length) return copy3(stage.doors[g].inside);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const b of ls) {
      if (b.min.x < x0) x0 = b.min.x;
      if (b.min.y < y0) y0 = b.min.y;
      if (b.min.z < z0) z0 = b.min.z;
      if (b.max.x > x1) x1 = b.max.x;
      if (b.max.y > y1) y1 = b.max.y;
      if (b.max.z > z1) z1 = b.max.z;
    }
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 };
  }
  function setDoor(g: Season, state: DoorState, silent = false): void {
    const prev = doors[g];
    if (prev === state) return;
    doors[g] = state;
    clearFor[g] = 0;
    if (state !== true) {
      openingLeft[g] = 0;
      openStands[g] = false;
    }
    if (state !== 'closing') closingLeft[g] = 0;
    composeSolids();
    opts.onDoorChange?.(g, state);
    if (silent) return;
    // Only emit for live visible movements — never on load/reset/snap; no duplicate 'open'; 'open' during 'closing' cancels the shutting sound.
    const pos = doorCenter(g), seconds = stage.doors[g].opens;
    if (state === true) sim.events.emit('gardenDoor', { group: g, state: 'open', pos, seconds });
    else if (state === 'closing') sim.events.emit('gardenDoor', { group: g, state: 'closing', pos, seconds });
    else if (state === 'waiting') sim.events.emit('gardenDoor', { group: g, state: 'waiting', pos, seconds: Math.max(0, signs.find((s) => s.act === g)?.left ?? 0) });
    else if (state === false && prev === 'closing') sim.events.emit('gardenDoor', { group: g, state: 'shut', pos });
  }
  /** Somebody has to go through: it opens, or opens again. Its way is free in `openingLeft` s. */
  function openDoor(g: Season): void {
    if (doors[g] === true) return;
    openingLeft[g] = stage.doors[g].opens;
    setDoor(g, true);
  }
  const inDoorway = (g: Season, p: Vec3, m: number): boolean => {
    const d = doorways[g];
    return p.y < d.top && p.x > d.x0 - m && p.x < d.x1 + m && p.z > d.z0 - m && p.z < d.z1 + m;
  };
  const playerInDoor = (g: Season): boolean => !!sim.player && inDoorway(g, sim.player.pos, DOOR_CLEAR);
  /** Is nobody in the doorway or in the room behind it, not the player either? (Whoever is led out of the room, or waits in there for the door, is in it: that is who is due.) */
  const doorClear = (g: Season): boolean => !playerInDoor(g) && !sim.actors.some((a) => a !== sim.player && a.hp() > 0 && inDoorway(g, a.pos, DOOR_BODY));
  /** Once per step, also while an entrance plays: each door goes on opening, stands open for as long as anybody needs it, and shuts behind them. */
  function stepDoors(dt: number): void {
    for (const g of SEASONS) {
      openingLeft[g] = openingLeft[g] > dt + 1e-9 ? openingLeft[g] - dt : 0;
      const sign = signs.find((s) => s.act === g);
      if (doors[g] === 'waiting' && !sign) setDoor(g, false); // (nobody has come after all)
      else if (doors[g] === 'closing') {
        closingLeft[g] -= dt;
        if (!doorClear(g)) openDoor(g);
        else if (closingLeft[g] <= 1e-9) setDoor(g, sign ? 'waiting' : false);
      } else if (doors[g] === true) stepOpenDoor(g, sign, dt);
    }
  }
  function stepOpenDoor(g: Season, sign: Sign | undefined, dt: number): void {
    if (openingLeft[g] > 0) return;
    const he = sim.player?.bounds();
    if (!openStands[g] && openSolids[g].length && !(he && openSolids[g].some((s) => boxesOverlap(he, s.box)))) {
      openStands[g] = true;
      composeSolids();
    }
    if (!doorClear(g) || [...leaving.values()].some((l) => l.act === g)) {
      clearFor[g] = 0;
      return;
    }
    clearFor[g] += dt;
    // (the next ones are due before it could shut, rattle and open again: it stays open for them)
    if (clearFor[g] < CLOSE_HOLD_S - 1e-9 || (sign && sign.left < stage.doors[g].opens + SIGN_LEAST_S)) return;
    closingLeft[g] = stage.doors[g].opens;
    setDoor(g, 'closing');
  }
  /** THE SIGN BEFORE THE REFILL: the shut door rattles until they come. (One that stands open shuts first, if there is time: stepDoors.) The sign never opens it: those who come do. */
  function stepSigns(dt: number): void {
    for (const s of signs) {
      s.left -= dt;
      if (doors[s.act] === false && s.left >= SIGN_LEAST_S) setDoor(s.act, 'waiting');
    }
    signs = signs.filter((s) => s.left > -SIGN_LATE_S);
  }
  /** Its people come now, or it is over. */
  function endSigns(act: Season): void {
    signs = signs.filter((s) => s.act !== act);
  }

  // ---------------------------------------------------------------- the pagoda's lamps
  function stepLamps(): void {
    const up = lampIds.some((id) => (inSim(id)?.hp() ?? 0) > 0);
    lampsCame ||= up;
    const next = !isWon(3) && (up || !lampsCame);
    if (lit === next) return;
    lit = next;
    opts.onPagodaLit?.(next);
  }

  // ---------------------------------------------------------------- who comes next (for the picture alone)
  const brought = new Set<number>();
  /** everybody who opens a season with its keeper, and all who come later in it, in the order in which they are due */
  const openersOf = (act: Season): number[] => {
    const { company = [], tides } = acts[act - 1];
    return [...stage.entrances[act].map((e) => e.id), ...(tides?.entrance ? tides.of.slice(0, tides.opening ?? 1).flat() : []), ...company]; // (an opening that comes with the entrance's film stands in no company)
  };
  const dueIn = (act: Season): number[] => [...new Set([...openersOf(act), ...laterOf(act), ...(acts[act - 1].refill?.ids ?? [])])];
  /** With halfFirst the gate four can arrive on the very tick the lake wall four start their sign: three blades each. */
  const fewOfEach = (ids: readonly number[], halfFirst: boolean): number[] => ids.filter((id, i) => {
    const kind = stage.classOf(id), limit = halfFirst && kind === 'blade' ? 6 : NEXT_OF_A_KIND;
    return ids.slice(0, i).filter((q) => stage.classOf(q) === kind).length < limit;
  });
  let next: readonly GardenNext[] = [], nextFor = '';
  /** Changes nothing and decides nothing: the drawing builds these figures ahead of time, one a picture. The same list until somebody has come. */
  const asNext = (id: number): GardenNext => {
    const variant = stage.classOf(id);
    return { id, kind: 'ninja', variant, armoured: variant === 'heavy', guardian: variant === 'wisp' };
  };
  /** The people who open the season he stands before, however far away he is (for the warm-up behind the veil). */
  const openers = (): readonly GardenNext[] => (wonSeasons < SEASONS.length ? openersOf((wonSeasons + 1) as Season).filter((id) => !inSim(id)).map(asNext) : []);
  function upcoming(): readonly GardenNext[] {
    const p = sim.player?.pos, state = opts.battles.list().find((b) => b.groupId === groupId)?.state, fighting = state === 'fighting';
    const near = !!p && wonSeasons < SEASONS.length && Math.hypot(p.x - sealPos.x, p.z - sealPos.z) < NEXT_WITHIN_M;
    if (!fighting) brought.clear(); // (it starts over: all of them come again)
    const key = `${near} ${fighting} ${wonSeasons} ${brought.size}`;
    if (key === nextFor) return next;
    nextFor = key;
    if (!near) return (next = []); // (nor after the fourth season)
    const now = (wonSeasons + 1) as Season, out = (ids: readonly number[]): number[] => ids.filter((id) => !brought.has(id) && !inSim(id));
    // (the next season's people only once this one's opening has come in whole: until then these are enough)
    const first = out(openersOf(now)), later = fewOfEach(out(dueIn(now).filter((id) => !openersOf(now).includes(id))), !!acts[now - 1].tides?.halfFirst);
    const ids = !fighting ? first : [...first, ...later, ...(first.length || now === SEASONS.length ? [] : out(openersOf((now + 1) as Season)))];
    return (next = ids.map(asNext));
  }

  // ---------------------------------------------------------------- who comes and goes
  function bringIn(spawn: EnemySpawn): Actor {
    opts.spawn([spawn]);
    brought.add(spawn.id);
    const man = inSim(spawn.id);
    if (!man) throw new Error(`the garden's groups: nobody came in as ${spawn.id}`);
    opts.placed?.(spawn.id);
    return man;
  }
  /** Out of the sim for good, with everything they hold. */
  function remove(who: ReadonlySet<Actor>): void {
    if (!who.size) return;
    const ctx = context(), squads = squadsOf(sim.physics);
    for (const a of who) {
      a.retire?.(ctx);
      for (const sq of squads) {
        sq.release(a.id);
        sq.members.delete(a.id);
      }
    }
    sim.actors = sim.actors.filter((a) => !who.has(a));
  }
  /** While `led()`, he stands by in his own step (as a red does in wallWave.ts): he begins nothing, and everybody else's blows find him. */
  function standsByWhile(man: Actor, led: () => boolean): void {
    const own = man.update.bind(man);
    man.update = (c: SimContext): void => {
      if (!led()) return own(c);
      setStandsBy(c.physics, man.id, true);
      const red = leads.get(man.id)?.wallSign && isNinja(man) ? man : undefined;
      if (red) red.ledDrop = red.pinnedOnWall = true;
      try {
        own(c);
      } finally {
        if (red) red.ledDrop = red.pinnedOnWall = false;
        setStandsBy(c.physics, man.id, false);
      }
    };
  }

  /** While true, whoever comes in stands at his post at once, and no door opens for him: his way in was skipped (`handOver`). */
  let atPosts = false;
  /** He comes in as the level says: at his post at once, or led there from behind his door, which opens for him if it is not open. `opening`: with the season's first keeper, as its door begins to open. */
  function comeIn(act: Season, c: GardenCome, opening: boolean, wallSign?: number): void {
    if (inSim(c.id)) return;
    // (he is made at his post: he goes home to where he was made)
    const man = bringIn({
      id: c.id, kind: 'ninja', class: c.class, pos: copy3(c.to), yaw: c.yaw, groupId,
      ...(c.fodder ? { fodder: true } : {}),
      ...(c.tightFriendArc ? { tightFriendArc: true } : {}),
      ...(c.guardBox ? { guardBox: c.guardBox } : {}),
      ...(c.gardenLeader ? { gardenLeader: c.gardenLeader } : {}),
      ...(c.hpMul !== undefined ? { hpMul: c.hpMul } : {}),
      ...(c.class === 'archer' ? { patrol: [copy3(c.to)] } : {}),
    });
    // (an archer's post is where she first lands, unless it is named: without this it would be the room behind the door)
    if (atPosts || dist3(c.from, c.to) < 0.05) return;
    const through = inDoorway(act, c.from, DOOR_BODY);
    if (through) openDoor(act);
    /** s until he sets out */
    const wait = (through ? openingLeft[act] : opening ? stage.doors[act].opens : 0) + c.after;
    const path = [copy3(c.from), ...(c.by ?? []).map(copy3)], last = path[path.length - 1], way = Math.hypot(c.to.x - last.x, c.to.z - last.z);
    const leaps = !!c.leap || c.to.y - last.y > LEAP.over;
    if (leaps && way > LEAP.from) {
      const p = lerp3(last, c.to, 1 - LEAP.from / way);
      path.push({ x: p.x, y: sim.physics.groundHeight(p.x, p.z, last.y + 0.6).y, z: p.z });
    }
    path.push(copy3(c.to));
    const drops = Boolean((c as { drops?: true }).drops) || (path.length >= 2 && path[0].y - path[1].y > 3);
    const dropSecs = drops ? DROP_S : 0;
    const runPath = drops ? path.slice(1) : path;
    const len = runPath.reduce((s, p, i) => (i ? s + dist3(runPath[i - 1], p) : 0), 0);
    const speed = crossing.has(c.id) ? LEAD.crossing : LEAD.speed;
    const runSecs = len > 0.05 ? Math.max(0.2, Math.min(len / speed, Math.max(0.2, LEAD.most - dropSecs))) : 0;
    const secs = dropSecs + runSecs;
    const lead: Lead = { man, path, dropSecs, leaps, len, wait: wallSign ?? wait, wallSign, secs, t: 0, hp: man.hp() };
    leads.set(c.id, lead);
    if (wallSign) climbLip(lead);
    else put(man, c.from);
    standsByWhile(man, () => leads.get(c.id) === lead && !fighting.has(c.id));
  }
  /** Climb the far face first. Only swing the feet forward once they clear the coping. */
  function climbLip({ man, path: [top, foot], t }: Lead): void {
    const u = clamp(t / 0.55, 0, 1), v = clamp((u - 0.62) / 0.38, 0, 1);
    WallWave.pin(man, top, u / 0.62);
    const back = 1.2 * (1 - v * v * (3 - 2 * v)) / Math.max(0.01, distXZ(top, foot));
    man.pos.x += (top.x - foot.x) * back;
    man.pos.z += (top.z - foot.z) * back;
    man.pos.y += 0.2 * Math.sin(Math.PI * v);
  }
  const share = (l: Lead): number => clamp((l.t - l.wait) / l.secs, 0, 1);
  /** Where he is after the share `u` of his way, and is he in his leap/drop? */
  function wayAt({ path, dropSecs, leaps, secs }: Lead, u: number): { pos: Vec3; leaping: boolean } {
    const e = u * secs;
    if (dropSecs > 0 && path.length >= 2 && e < dropSecs) {
      const v = clamp(e / dropSecs, 0, 1), h = clamp(v / DROP.out, 0, 1), f = clamp((v - DROP.falls) / (1 - DROP.falls), 0, 1);
      const a = path[0], b = path[1];
      return { pos: { x: a.x + (b.x - a.x) * h, y: a.y + (b.y - a.y) * f * f, z: a.z + (b.z - a.z) * h }, leaping: true };
    }
    const runPath = dropSecs > 0 ? path.slice(1) : path;
    const runU = dropSecs > 0 ? (secs > dropSecs + 1e-6 ? clamp((e - dropSecs) / (secs - dropSecs), 0, 1) : 1) : u;
    const legs = runPath.slice(1).map((p, i) => dist3(runPath[i], p));
    let left = runU * legs.reduce((a, b) => a + b, 0);
    for (let i = 0; i < legs.length; i++) {
      const last = i === legs.length - 1;
      if (left > legs[i] && !last) {
        left -= legs[i];
        continue;
      }
      const v = legs[i] > 1e-6 ? clamp(left / legs[i], 0, 1) : 1, pos = lerp3(runPath[i], runPath[i + 1], v), leaping = leaps && last && v < 1;
      if (leaping) pos.y += 4 * LEAP.arc * v * (1 - v);
      return { pos, leaping };
    }
    return { pos: copy3(runPath[runPath.length - 1]), leaping: false };
  }
  /** At an occupied bridge exit run past him on the lawn before handing back.
   * Keep the two files apart, checking the whole short leg, not just its end. */
  function runPast(l: Lead, from: Vec3, he: Vec3): boolean {
    const lane = l.crossingLane;
    if (lane === undefined || distXZ(from, he) >= 4) return false;
    l.crossingLane = undefined; // one extension, never chase a moving player on the lead
    const far = Math.abs(lane) > 1;
    for (const side of [Math.sign(lane), -Math.sign(lane)]) {
      // On a blocked side, take a second pair of places behind the first, not the same two.
      const extra = side === Math.sign(lane) ? 2.4 : 0;
      const to = { x: he.x + side * 5, y: from.y, z: from.z - (far ? 0.7 : 1.9) - extra };
      const steps = Math.ceil(distXZ(from, to) / 0.4);
      let free = true;
      for (let n = 1; n <= steps; n++) {
        const p = lerp3(from, to, n / steps);
        p.y = sim.physics.groundHeight(p.x, p.z, from.y + 0.5, deck).y;
        if (!onGround(stage.grounds[crossing.get(l.man.id)!], p.x, p.z) || Math.abs(p.y - from.y) > 0.5 || sim.physics.waterAt(p.x, p.z)
          || !sim.physics.isFree(bodyBox({ pos: p, ...BODY_SIZE.ninja }))) { free = false; break; }
        if (n === steps) to.y = p.y;
      }
      if (!free) continue;
      l.path = [from, to];
      l.t = l.wait = 0;
      l.len = dist3(from, to);
      l.secs = l.len / LEAD.crossing;
      return true;
    }
    return false;
  }
  /** At sword reach on the approach, give back just this fighter. Check both
   * before a bridge fight can hold him and after moving him onto the strip. */
  function defend(l: Lead, he: Actor): boolean {
    const { id, pos } = l.man;
    if (distXZ(pos, he.pos) > 6 || !onGround(stage.grounds[crossing.get(id)!], pos.x, pos.z, battle!.strip)) return false;
    const above = sim.physics.groundHeight(he.pos.x, he.pos.z, Infinity, deck).solid;
    if (above?.tag?.startsWith('garden-bridge') && he.pos.y < above.box.min.y) return false; // under a plank or rail, not beside it on the low bank
    leads.delete(id);
    fighting.delete(id);
    ledTides.get(id)!(id, true);
    ledTides.delete(id);
    return true;
  }
  /** `ctx`: the fight's step; without one an entrance plays, and nobody can touch him. */
  function stepLeads(dt: number, ctx?: SimContext): void {
    if (ctx?.player && crossings.size) {
      const { x, y, z } = ctx.player.pos;
      for (const call of crossings) {
        // Last two waypoints: one metre beyond the north abutment, then midspan.
        // Read earlier bends only for walking, never as part of the four-metre deck.
        const by = call.tide!.by!, north = by[by.length - 2], mid = by[by.length - 1];
        const b = { x0: mid.x - 2, x1: mid.x + 2, z0: mid.z - 11, z1: north.z - 1 };
        const living = call.ids.map(id => leads.get(id)).filter((l): l is Lead => !!l && l.man.hp() > 0);
        if (!living.length) {
          for (const id of call.ids) { crossing.delete(id); fighting.delete(id); }
          crossings.delete(call);
          continue;
        }
        const engaged = living.some(l => fighting.has(l.man.id));
        // He can stand one riser (0.21 m plus skin) above the plank at his centre.
        // Once met, keep jumps and steps over the deck, but not the ice below.
        let onBridge = !call.tide!.meetingExpired && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1
          && !onGround(stage.grounds[asSeason(call.act)], x, z);
        if (onBridge) {
          onBridge = (engaged || ctx.player.view().grounded)
            && sim.physics.groundHeight(engaged ? mid.x : x, z, y + 0.1, deck).solid?.tag === 'garden-bridge'
            && y >= deck.y - 0.1 && (engaged || y <= deck.y + 0.22);
        }
        if (engaged && !onBridge) {
          // Finish the way from where they fought, not from a stale point in the film.
          call.tide!.meet!();
          for (const l of living) if (fighting.delete(l.man.id)) {
            const target = l.path[l.path.length - 1];
            l.path = [copy3(l.man.pos), target];
            l.t = l.wait = 0;
            l.secs = Math.max(0.2, dist3(l.man.pos, target) / LEAD.crossing);
          }
          continue;
        }
        if (!onBridge || (!engaged && !living.some(l => distXZ(l.man.pos, ctx.player!.pos) <= 6 && l.man.pos.z <= b.z1))) continue;
        const floor = living[0].path[living[0].path.length - 1].y;
        if (!engaged) call.tide!.meet!(box3(b.x0, floor - 0.1, b.z0, b.x1, floor + 5, b.z1));
        for (const l of living) {
          // Those still behind the pines keep crossing. Nobody can back off onto winter's bank.
          const p = l.man.pos;
          if (!fighting.has(l.man.id) && p.z > b.z1) continue;
          fighting.add(l.man.id);
          p.x = clamp(p.x, b.x0 + 0.35, b.x1 - 0.35);
          p.z = clamp(p.z, b.z0 + 1.1, b.z1);
        }
      }
    }
    for (const [id, l] of leads) {
      // A white has no body during a vanish, but still belongs to the crossing.
      if (crossing.has(id) && !l.man.alive() && l.man.hp() > 0) continue;
      if (fighting.has(id) && l.man.hp() > 0) {
        if (ctx?.player) defend(l, ctx.player);
        continue;
      }
      // A wound on the coping cannot shorten the sign or strand a survivor in midair.
      const before = share(l) * l.secs;
      const mustFinish = (l.wallSign && before < l.dropSecs) || crossing.has(id);
      if (mustFinish ? l.man.hp() <= 0 : !(l.man.hp() >= l.hp)) {
        leads.delete(id);
        continue;
      }
      if (ctx && crossing.has(id) && ctx.player?.alive()) {
        const exit = l.path[l.path.length - 1];
        if (isNinja(l.man)) l.man.followCall(ctx, exit);
        else if (!l.t) (l.man as Member).notice?.(ctx, exit, 'group');
      }
      l.t += dt;
      if (l.wallSign && l.t <= l.wait + 1e-9) {
        climbLip(l);
        continue;
      }
      const u = share(l), { pos, leaping } = wayAt(l, u), was = l.man.pos;
      // A chord between waypoints cuts through the arch. Sample only the walking feet.
      if (crossing.has(id) && !leaping) pos.y = sim.physics.groundHeight(pos.x, pos.z, pos.y + 0.6, deck).y;
      put(l.man, pos, u > 0 && u < 1 ? { x: (pos.x - was.x) / dt, y: (pos.y - was.y) / dt, z: (pos.z - was.z) / dt } : undefined);
      if (ctx && l.wallSign && before < l.dropSecs && u * l.secs >= l.dropSecs) {
        ctx.events.emit('land', { id, pos: copy3(l.path[1]), impact: DROP_IMPACT });
      }
      if (ctx?.player && crossing.has(id) && defend(l, ctx.player)) continue;
      if (ctx) squadFor(ctx.physics, groupId).turn?.hold(id, ctx.time + WALL_WAVE.landingQuiet);
      if (u >= 1 && !(ctx?.player && runPast(l, pos, ctx.player.pos))) leads.delete(id);
    }
  }
  /** Everybody who is led stands where his way ends. */
  function settleLeads(): void {
    for (const [id, l] of leads) {
      put(l.man, l.path[l.path.length - 1]);
      opts.placed?.(id);
    }
    leads.clear();
  }

  /** The return camera is not the film camera, nor the input recorded before the film. */
  function covered(call: ArrivalCall, eye = tideEye(sim.player!)): void {
    const { ids, hideId, tide } = call, act = asSeason(call.act);
    endSigns(act);
    const places = tide!.spots!(eye);
    for (const [k, id] of ids.entries()) {
      const c = fromHide(id, hideId, k, ids.length, ids)!;
      // A shore fighter fans directly from cover. On the bridge keep four narrow lanes.
      const dx = (k - (ids.length - 1) / 2) * 0.85;
      const lane = (p: Vec3) => ({ ...p, x: p.x + dx });
      const by = tide!.by?.map(lane);
      const to = by ? lane(stage.hides.find(h => h.id === hideId)!.exit) : places[k];
      if (by) crossing.set(id, act);
      comeIn(act, { ...c, from: places[k], to, by }, false);
      const lead = leads.get(id);
      if (by && lead) lead.crossingLane = dx;
    }
    if (tide!.by) crossings.add(call);
  }
  /** The runner calls these of a season: each comes by the way the level has for him, and a red without one down the wall. `opening`: as the season opens, and its door with it. */
  function arrive(act: Season, ids: readonly number[], caster: number | undefined, hideId: string | undefined, opening: boolean): void {
    if (hideId !== undefined) endSigns(act);
    const wallReds: number[] = [];
    for (const [k, id] of ids.entries()) {
      if (id === caster) {
        warping = id;
        continue;
      }
      if (stage.classOf(id) === 'wisp') {
        if (!inSim(id)) raise(act, id);
        continue;
      }
      const c = (hideId === undefined ? [...comers(act), ...(stage.returns[act] ?? [])] : (stage.returns[act] ?? [])).find((q) => q.id === id) ?? fromHide(id, hideId, k, ids.length, ids);
      if (!c && hideId === undefined && stage.classOf(id) === 'blade') {
        wallReds.push(id);
        continue;
      }
      if (!c) throw new Error(`the garden's groups: the level has no way in for ${id} in season ${act}`);
      const wall = hideId && ledTides.has(id) && stage.hides.find(h => h.id === hideId)?.sign === 'wall';
      comeIn(act, c, opening, wall ? GARDEN.hideSignSec : undefined);
    }
    if (wallReds.length) callWave(act, wallReds);
  }
  /** One the level has no place for in `returns`: out of his hiding place, and he stands at its exit; if a lieutenant leads a door group, he walks center-front with his escorts fanned 0.35 s behind him (Garrison c6e4c743). */
  function fromHide(id: number, hideId: string | undefined, k: number, n: number, group: readonly number[] = []): GardenCome | undefined {
    const hide = stage.hides.find((h) => h.id === hideId), cls = stage.classOf(id);
    if (!hide || !cls) return undefined;
    const yaw = yawOf({ x: hide.exit.x - hide.at.x, y: 0, z: hide.exit.z - hide.at.z }), f = forwardFromYaw(yaw);
    const hasLead = hide.sign === 'door' && n > 1 && group.some((gId) => stage.classOf(gId) === 'lieutenant');
    let u = 0, after = 0;
    if (hasLead) {
      if (cls !== 'lieutenant') {
        const escorts = group.filter((gId) => stage.classOf(gId) !== 'lieutenant');
        const ei = Math.max(0, escorts.indexOf(id));
        u = (ei - (escorts.length - 1) / 2) * 1.2;
        after = 0.35;
      }
    } else if (hide.sign === 'door') {
      u = (k - (n - 1) / 2) * ABREAST;
    }
    // (a tide out of wood and bamboo comes as its place has room for it, or its four would come out as one body)
    let behind = 0;
    if (hide.sign !== 'door' && inTide.has(id)) [u, behind] = tideForm(hide, n)[k];
    const beside = (p: Vec3): Vec3 => ({ x: p.x + f.z * u - f.x * behind, y: p.y, z: p.z - f.x * u - f.z * behind });
    return { id, class: cls, from: beside(hide.at), to: beside(hide.exit), ...(hide.by ? { by: hide.by.map(beside) } : {}), yaw, after, ...(cls !== 'lieutenant' ? { fodder: true } : {}) };
  }
  /** Winter's wraith: it waits in the ground and rises by itself, from the grave in his view. */
  function raise(act: Season, id: number): void {
    const at = stage.graves[0];
    if (!at) throw new Error("the garden's groups: its wraith has no grave");
    bringIn({ id, kind: 'ninja', class: 'wisp', pos: copy3(at), yaw: 0, groupId, patrol: stage.graves.map(copy3), ground: stage.grounds[act] });
  }

  /** The places on a season's walls that nobody stands on or comes down from now. */
  function freeDescents(act: Season): DescentPoint[] {
    const taken = [...standing.flatMap((w) => w.members.filter((m) => m.phase === 'sign' || m.phase === 'coming').map((m) => m.point.top)), ...[...drops.values()].map((d) => d.from)];
    return descents(act).filter((d) => taken.every((p) => dist3(p, d.top) >= WALL_WAVE.minSpacing));
  }
  /** A wave is called: its reds stand up on a wall as soon as places fit, and leap down in his view. WallWave takes reds: a white has its own way. */
  function callWave(act: Season, called: readonly number[]): void {
    const white = (id: number): boolean => stage.classOf(id) === 'phantom', ids = called.filter((id) => !white(id));
    whites.push(...called.filter(white).map((id) => ({ id, act })));
    if (!ids.length) return;
    // (the game's spawner puts him into the sim itself: see stepWaves)
    const make = (s: EnemySpawn): NinjaActor => {
      const red = bringIn({ ...s, class: stage.classOf(s.id), ...(laterFodder.has(s.id) ? { fodder: true } : {}) });
      if (!isNinja(red)) throw new Error(`the garden's groups: ${s.id} is no red, and only reds come down a wall`);
      return red;
    };
    // (A WallWave WAITS UNTIL ALL OF ITS REDS HAVE A PLACE AT ONCE. More of them than the wall has places, spring's three and four on two, would wait for ever: then each comes for himself, as one is free)
    const parties = ids.length <= Math.min(stage.descents[act].length, WALL_WAVE.waveSize) ? [ids] : ids.map((id) => [id]);
    for (const party of parties) choosing.push({ ids: party, wave: new WallWave({ groupId, ids: party, get points() { return freeDescents(act); } }, make) });
  }
  function stepWaves(ctx: SimContext): void {
    if (!choosing.length) return;
    const own: SimContext = { ...ctx, actors: sim.actors, spawnActor: () => undefined }; // (he is in already)
    for (const { wave } of choosing) {
      wave.step(own);
      if (wave.members.length) standing.push(wave); // (at once: the next one asks which places are free)
    }
    choosing = choosing.filter(({ wave }) => !wave.members.length);
  }

  /** Where a white is after the share `u` of its way: over the edge first, then down before the wall's face. */
  function dropAt({ from, to }: Drop, u: number): Vec3 {
    const o = clamp(u / DROP.out, 0, 1), out = o * o * (3 - 2 * o), fall = clamp((u - DROP.falls) / (1 - DROP.falls), 0, 1) ** 2;
    return { x: from.x + (to.x - from.x) * out, y: from.y + (to.y - from.y) * fall, z: from.z + (to.z - from.z) * out };
  }
  /** One white stands up on a wall nobody is using, where he sees it, and drops. False: there is no such place now. */
  function dropIn({ id, act }: { id: number; act: Season }, ctx: SimContext): boolean {
    if (!ctx.player?.alive()) return false;
    const point = chooseDescent(ctx, freeDescents(act), 1)?.[0];
    if (!point) return false;
    // (it is made at the foot: that is its post, or it would go home into the wall)
    const man = bringIn({ id, kind: 'ninja', class: 'phantom', pos: copy3(point.floor), yaw: point.yaw, groupId });
    const drop: Drop = { man, from: copy3(point.top), to: copy3(point.floor), t: 0 };
    drops.set(id, drop);
    put(man, drop.from);
    standsByWhile(man, () => drops.get(id) === drop);
    return true;
  }
  function stepDrops(ctx: SimContext): void {
    for (const [id, d] of drops) {
      if (!(d.man.hp() > 0)) {
        drops.delete(id); // (struck down in the air: it falls as any body does)
        continue;
      }
      const was = dropAt(d, d.t / DROP_S);
      d.t += ctx.dt;
      const landed = d.t >= DROP_S - 1e-9, p = landed ? copy3(d.to) : dropAt(d, d.t / DROP_S);
      put(d.man, p, landed ? undefined : { x: (p.x - was.x) / ctx.dt, y: (p.y - was.y) / ctx.dt, z: (p.z - was.z) / ctx.dt });
      // (told in every step: the runner's own hold counts from the ground's edge, which it passes high up)
      squadFor(ctx.physics, groupId).turn?.hold(id, ctx.time + WALL_WAVE.landingQuiet);
      if (!landed) continue;
      drops.delete(id);
      ctx.events.emit('land', { id, pos: copy3(p), impact: DROP_IMPACT });
    }
  }

  /** Summer's sorcerer stands at his post in a puff of smoke. */
  function warpIn(id: number, ctx: SimContext): void {
    const post = warpPost(ctx, stage.warps) ?? stage.warps[0], he = ctx.player;
    if (!post) throw new Error("the garden's groups: their sorcerer has no post to warp to");
    bringIn({ id, kind: 'ninja', class: stage.classOf(id), pos: copy3(post), yaw: he ? yawOf({ x: he.pos.x - post.x, y: 0, z: he.pos.z - post.z }) : 0, groupId });
    ctx.events.emit('teleport', { actorId: id, phase: 'vanish', from: { x: post.x, y: post.y + SORCERER.height, z: post.z }, to: copy3(post), duration: WARP_S });
  }

  /** Whoever has been called and is not at his place yet. Not while an entrance is on: they come once it is over. */
  function stepArrivals(ctx: SimContext): void {
    if (shown) return;
    stepLeads(ctx.dt, ctx);
    stepWaves(ctx);
    stepDrops(ctx);
    whites = whites.filter((w) => !dropIn(w, ctx));
    if (warping === null) return;
    warpIn(warping, ctx);
    warping = null;
  }

  /** Once per step of the fight, with the step's own context: they ask what is in his picture. (`step` ends them by itself as the Sorceress falls or he dies.) */
  function stepWisps(ctx: SimContext): void {
    if (wispsDue && ctx.time < wispsFrom - 1e-9) return;
    if (wispsDue) {
      const { door, wall } = GARDEN_COMPANY[WISPS_ACT];
      wisps ??= new GardenWisps(sim.level, { groupId, spots: stage.wisps, areas: AUTUMN_GHOST_AREAS, members: [...door, ...wall], keeper: stage.entrances[WISPS_ACT][0].id });
      wisps.start(ctx);
    } else wisps?.step(ctx);
    wispsDue = false;
  }

  // ---------------------------------------------------------------- hearts, and a season won
  function heal(pips: number, ctx: SimContext): void {
    const he = sim.player as (Actor & { heal?(pips: number): number }) | null;
    const amount = he?.alive() ? (he.heal?.(pips) ?? 0) : 0;
    if (amount > 0) ctx.events.emit('heal', { amount, source: 'boss' });
  }
  /** A main falls while another of his season still stands (or has yet to come): once in an attempt, and only for a player who lives. The last one's fall wins the season, which heals him wholly. */
  function payForMains(ctx: SimContext): void {
    for (const g of SEASONS) {
      const mains = mainsOf(g);
      for (const id of mains) {
        const him = inSim(id);
        if (him && him.hp() > 0) seenUp.add(id);
        else if (him && seenUp.has(id)) fallen.add(id);
      }
      for (const id of mains) {
        if (!fallen.has(id) || paid.has(id)) continue;
        paid.add(id);
        if (mains.some((q) => !fallen.has(q))) heal(KEEPER_HEAL_PIPS, ctx);
      }
    }
  }
  /** He is healed first, and then it is saved. */
  function winSeason(act: Season, ctx: SimContext): void {
    endSigns(act);
    if (sim.player) heal(sim.player.maxHp(), ctx);
    if (act <= wonSeasons) return;
    wonSeasons = act;
    if (act === 3) setHall(true); // (won before the wave came out of it: it stands open all the same)
    if (wonSeasons >= SEASONS.length) needReturn = false;
    battles.setClearedActs(groupId, wonSeasons);
    opts.onSeasonWon?.(act);
  }

  /** They fight no more (the runner holds them back from now on): each runs home through their season's door and fades out in the room behind it. Who is still far from it after a while fades where he is. */
  function breakOff(ids: readonly number[]): void {
    choosing = choosing.filter((c) => !c.ids.some((id) => ids.includes(id)));
    whites = whites.filter((w) => !ids.includes(w.id));
    if (warping !== null && ids.includes(warping)) warping = null;
    for (const id of ids) {
      drops.delete(id);
      // A season can end while they crouch. Finish the silent descent, then take
      // the same way home as every other survivor, never steer from the coping.
      if (!leads.get(id)?.wallSign) leads.delete(id);
      const man = inSim(id);
      const act = seasonOf.get(id);
      if (man && man.hp() > 0 && act) leaving.set(id, { man, act, goal: copy3(stage.doors[act].inside), wp: 0, runs: false, t: 0, fade: 0, lastPos: copy3(man.pos), stuckFor: 0 });
    }
    wisps?.leaves(ids);
  }
  function stepLeaving(dt: number): void {
    const gone = new Set<Actor>();
    let routedOne = false; // at most one nav.route() per 60 Hz step to avoid any frame hitch (Garrison 258a58b2)
    const nav = navFor(sim.physics);
    const vanishPuff = (id: number, l: Leaving, to: Vec3): void => {
      if (l.puff) return;
      l.puff = true;
      sim.events.emit('teleport', { actorId: id, phase: 'vanish', from: copy3(l.man.pos), to: copy3(to), duration: 0.45 });
    };
    for (const [id, l] of leaving) {
      if (leads.has(id)) continue;
      l.t += dt;
      const fell = !(l.man.hp() > 0); // (he was struck down on his way: his body stays, as anybody's)
      if (fell) {
        leaving.delete(id);
        continue;
      }
      const { act, man } = l, { inside, out } = stage.doors[act], way = doorways[act], { f } = way;
      const ahead = (x: number, z: number): number => (x - inside.x) * f.x + (z - inside.z) * f.z;
      const p = man.pos, at = ahead(p.x, p.z), lined = Math.abs((p.x - inside.x) * f.z - (p.z - inside.z) * f.x) <= LEAVE.lined;
      /** m to the ground before the door, and is he there or nearer to the door? */
      const off = distXZ(p, out), near = off <= LEAVE.near || (lined && at <= way.out);
      // Stagger one nav.route() per frame and never interrupt an enemy's active resumable search (Enemies / Garrison 084caeb5)
      if (!l.routed && !near && !routedOne && nav.pendingAsker(sim.time) === -1) {
        l.routed = true;
        routedOne = true;
        const fromSup = supportAt(sim.physics, p.x, p.z, p.y).id ?? -1;
        const toSup = supportAt(sim.physics, out.x, out.z, out.y).id ?? -1;
        const links = nav.route(p, fromSup, out, toSup);
        if (links && links.length) {
          l.path = links.flatMap((lk) => [copy3(lk.start), copy3(lk.end)]);
          l.wp = 0;
        }
      }
      l.runs = false;
      if (l.fade === 0) {
        if (off <= LEAVE.opens || (lined && at <= way.out)) openDoor(act);
        if (!near && l.path && l.wp < l.path.length) {
          while (l.wp < l.path.length - 1 && distXZ(p, l.path[l.wp]) < 0.9) l.wp++;
          l.goal = copy3(l.path[l.wp]);
        } else {
          l.goal = copy3(lined ? inside : out);
        }
        const dx = l.goal.x - p.x, dz = l.goal.z - p.z, d = Math.hypot(dx, dz), step = Math.min(d, LEAVE.speed * dt);
        const nx = d > 1e-6 ? p.x + (dx / d) * step : p.x, nz = d > 1e-6 ? p.z + (dz / d) * step : p.z;
        const free = doors[act] === true && openingLeft[act] <= 0;
        if (!free && lined && at > way.back && ahead(nx, nz) < way.front + LEAVE.stop) put(man, copy3(p)); // (he waits before the leaves until they are out of his way)
        else if (d > 0.35) {
          l.runs = true;
          // Zero vel on put(): stepLeaving already moved pos by LEAVE.speed * dt (passing vel doubled speed to ~13 m/s; Garrison 258a58b2).
          put(man, { x: nx, y: sim.physics.groundHeight(nx, nz, p.y + 1).y, z: nz }, { x: 0, y: 0, z: 0 });
        }
        const moved = distXZ(man.pos, l.lastPos);
        l.lastPos = copy3(man.pos);
        l.stuckFor = moved < 0.02 ? l.stuckFor + dt : 0;
      }
      const inRoom = distXZ(man.pos, inside) <= 1.2;
      const stuck = !near && l.stuckFor >= 0.45 && l.t >= 0.7;
      // Clear everyone cleanly before the next season's scene (~4 s after win): ninja ink-smoke puff if still outside the doorway!
      const timeUp = (!near && l.t >= 2.8) || l.t >= 3.4;
      if (l.fade > 0 || inRoom || stuck || timeUp) {
        if (!inRoom && l.fade === 0) vanishPuff(id, l, inside);
        l.fade += dt;
        const fadeDur = l.puff ? 0.25 : LEAVE.fade;
        if (l.fade >= fadeDur - 1e-9) {
          leaving.delete(id);
          gone.add(man);
        }
      }
    }
    remove(gone);
  }

  // ---------------------------------------------------------------- the entrance
  /** Nothing stays in the air, his own neither, or it would fly on and land as time runs again. Silently, and cut first: its owner may still hold it. What sticks somewhere stays. */
  function dropAirShots(): void {
    sim.projectiles = sim.projectiles.filter((p: ProjectileLike & { cut?(): void }) => {
      if (p.view().stuck) return true;
      p.cut?.();
      return false;
    });
  }
  /** Summer's knight and his two guards go from where the scene shows them to where the fight begins: at the cut to the gate, or as the scene ends before it. */
  function leaveScene(): void {
    const tl = shown?.towerLord, keeper = shown?.keeper;
    if (!tl || !keeper || tl.inFight) return;
    tl.inFight = true;
    put(keeper, tl.fight);
    opts.placed?.(keeper.id);
    for (const c of comers(2)) {
      const man = c.id === 3222 || c.id === 3223 ? inSim(c.id) : undefined;
      if (man) { put(man, c.to); opts.placed?.(c.id); }
    }
  }
  /** A SCENE THAT CALLS ITS PEOPLE IN THE MIDDLE (summer's, autumn's) AND ENDS BEFORE THAT, skipped or without a shot for them: they are in the fight all the same, each at his post, and their gate stays as it is. */
  function handOver(): void {
    leaveScene();
    const tl = shown?.towerLord, al = shown?.autumnLady, calls = tl && !tl.gateOpened ? tl.pendingCalls : al && !al.fightersCalled ? al.pendingCalls : null;
    if (!shown || !calls) return;
    if (tl) tl.gateOpened = true;
    if (al) al.fightersCalled = true;
    atPosts = true;
    try {
      for (const { ids, caster } of calls) arrive(shown.act, ids, caster, undefined, true);
    } finally {
      atPosts = false;
    }
  }
  function fightOpens(act: Season): void {
    if (act === 1) {
      shutterWanted = true;
      stepShutter(0);
    }
    if (act === WISPS_ACT) [wispsDue, wispsFrom] = [true, sim.time + WISPS_AFTER_S];
  }
  const entrance = new BossEntrance({
    seen: opts.seen,
    reducedMotion: opts.reducedMotion,
    hooks: {
      onStep: (spec, progress, dt) => {
        if (!shown) return; // (the Shogun's opening scene plays on this one too)
        if (shown.towerLord && shown.keeper) {
          const tl = shown.towerLord;
          tl.elapsed += dt;
          if (tl.elapsed < 0.6) put(shown.keeper, tl.start);
          else if (tl.elapsed < 1.25) put(shown.keeper, lerp3(tl.start, tl.edge, (tl.elapsed - 0.6) / 0.65));
          else if (!tl.inFight) put(shown.keeper, tl.edge);
          if (tl.elapsed >= 3.1 - 1e-9) leaveScene(); // (0.1 s after the cut to the gate, so that no picture shows him jump)
          if (!tl.gateOpened && tl.elapsed >= 3.15 - 1e-9) {
            tl.gateOpened = true;
            openDoor(2);
            const openS = stage.doors[2].opens;
            for (const { ids, caster } of tl.pendingCalls) {
              arrive(2, ids, caster, undefined, true);
              // Honor SUMMER_ROW's exact 0.55..1.55 s stagger from gate open (3.15 s) so all 8 stream out cleanly in two rows before the 6.15 s cut (Garrison 1e270fbe).
              for (const id of ids) {
                const l = leads.get(id);
                if (l) {
                  l.wait = Math.max(0.25, l.wait - openS);
                  l.secs = Math.min(l.secs, 1.15);
                }
              }
            }
          }
          clearFor[2] = 0; // keep Summer's gate open throughout Shot 4 so it never starts closing while reds are in the doorway (Garrison 0ed9a827)
        } else if (shown.autumnLady && shown.keeper) {
          const al = shown.autumnLady;
          al.elapsed += dt;
          if (!al.gateOpened && al.elapsed >= 0.15 - 1e-9) {
            al.gateOpened = true;
            openDoor(3);
          }
          if (al.elapsed < 0.3) put(shown.keeper, al.start);
          else if (al.elapsed < 1.4) put(shown.keeper, lerp3(al.start, al.lowOut, (al.elapsed - 0.3) / 1.1));
          else if (al.elapsed < 2.3) {
            const u = (al.elapsed - 1.4) / 0.9, ease = u * u * (3 - 2 * u);
            put(shown.keeper, lerp3(al.lowOut, al.highOut, ease));
          } else put(shown.keeper, al.highOut);
          if (!al.fightersCalled && al.elapsed >= 2.35 - 1e-9) {
            al.fightersCalled = true;
            let waveIdx = 0;
            const door = stage.doors[3];
            for (const { ids, caster } of al.pendingCalls) {
              arrive(3, ids, caster, undefined, false);
              // Five fighters pour out through the thinning leaf wave: first 2 at once, next 3 follow 0.30 s behind (Captain 2b5c5132).
              for (const id of ids) {
                const l = leads.get(id);
                if (l) {
                  l.wait = waveIdx < 2 ? 0.05 : 0.35;
                  l.secs = Math.min(l.secs, 1.3);
                  waveIdx++;
                } else if (waveIdx < 5) {
                  const man = inSim(id);
                  // Keep pagoda balcony archers (y > door.out.y + 2) standing ready on the pagoda for the closing pan (Captain a9bef4ac)!
                  if (man && man.hp() > 0 && man.pos.y <= door.out.y + 2) {
                    const goal = copy3(man.pos);
                    const spread = (waveIdx - 3) * 1.1;
                    const start: Vec3 = { x: door.inside.x + spread, y: door.inside.y, z: door.inside.z };
                    const mid: Vec3 = { x: door.out.x + spread, y: door.out.y, z: door.out.z + 2.2 };
                    const path = [start, mid, goal];
                    const len = dist3(start, mid) + dist3(mid, goal);
                    const lead: Lead = { man, path, dropSecs: 0, leaps: false, len, wait: 0.35, secs: 1.35, t: 0, hp: man.hp() };
                    leads.set(id, lead);
                    put(man, start);
                    standsByWhile(man, () => leads.get(id) === lead);
                    waveIdx++;
                  }
                }
              }
            }
          }
          clearFor[3] = 0; // hold Autumn's gate open continuously from 0.15 s until her fighters pour out (Captain 05dcfa89)
        } else if (shown.snowBlades) {
          const sb = shown.snowBlades;
          sb.elapsed += dt;
          if (!sb.gateOpened && sb.elapsed >= 0.05 - 1e-9) {
            sb.gateOpened = true;
            openDoor(4);
          }
          for (const r of [sb.r1, sb.r2]) {
            const man = inSim(r.id);
            if (!man) continue;
            const s = sb.elapsed - r.at;
            if (s <= 0) put(man, r.start);
            else if (s < 0.95) put(man, lerp3(r.start, r.end, s / 0.95));
            else put(man, r.end);
          }
          clearFor[4] = 0; // hold Winter's round stone gate open through the entire entrance until the cut back (Garrison ba4598b6)
        } else if (shown.butcherElapsed !== undefined && shown.keeper) {
          // Unified Spring opening + Butcher leap (Captain 7b5b3975):
          // 0..2.50 s: gate bursts & bandits storm out while Butcher watches in his niche;
          // 2.50..3.05 s (0.55 s): crouches with cleavers spread at the end of the cherry-walk glide;
          // 3.05..4.35 s (1.30 s): heavy parabolic flight; 4.35..6.10 s (1.75 s): landing, roar, scrape & title hold.
          const e = shown.butcherElapsed;
          shown.butcherElapsed += dt;
          const leadIn = shown.butcherStart ?? 0;
          const be = e - leadIn;
          if (be >= 0 && shown.t < shown.secs - 1e-9) {
            const scale = be < BUTCHER_CROUCH_S ? 0.35 / BUTCHER_CROUCH_S : be < BUTCHER_LAND_S ? 0.85 / BUTCHER_FLIGHT_S : 1.2 / BUTCHER_HOLD_S;
            const sdt = dt * scale;
            shown.t += sdt;
            shown.keeper.update({ ...context(sdt), time: sim.time + shown.t * 1e-6 });
          }
        } else if (shown.wait > 1e-9) shown.wait -= dt;
        else if (shown.keeper && shown.t < shown.secs - 1e-9) {
          // (only as long as his own part: after it he would already fight. The clock moves on by next to nothing: he advances his pose only when it has moved since his last step)
          shown.t += dt;
          shown.keeper.update({ ...context(dt), time: sim.time + shown.t * 1e-6 });
        }
        if (!shown.amid) {
          stepLeads(dt);
          stepLeaving(dt); // (whoever still runs home from the season before)
        }
        stepDoors(dt);
        if (shown.cues && !shown.cueSkipped && shown.keeper) {
          const elapsed = progress * spec.duration;
          for (const c of shown.cues) {
            if (c.fired || elapsed < c.at - 1e-9) continue;
            c.fired = true;
            sim.events.emit('bossEntranceCue', { id: spec.id, cue: c.cue, pos: copy3(c.pos ?? shown.keeper.pos), ...(c.seconds !== undefined ? { seconds: c.seconds } : {}) });
          }
        }
        if (shown.act === 1 && !shown.watches) {
          const shutterAt = (shown.butcherStart ?? 0) + BUTCHER_CROUCH_S + SHUTTER_CUE_S;
          if (progress * spec.duration >= shutterAt - 1e-9) shutterWanted = true;
          stepShutter(dt);
        }
      },
      onSkip: () => {
        if (!shown || shown.watches) return; // (spring's opening: onEnd does it all)
        if (shown.cues && !shown.cueSkipped) {
          shown.cueSkipped = true;
          const pos = shown.keeper ? copy3(shown.keeper.pos) : copy3(stage.entrances[shown.act][0].to);
          sim.events.emit('bossEntranceCue', { id: entrance.current?.id ?? SHOTS[shown.act].id, cue: 'skipped', pos });
        }
        shown.keeper?.skipEnter?.(context());
        handOver();
        if (!shown.amid) settleLeads();
        if (shown.act === 1) {
          shutterWanted = true;
          if (!nicheOccupied()) {
            shutterDropLeft = 0;
            setShutter(false, shutterSolids.length > 0);
          }
        }
      },
      onEnd: () => {
        if (!shown) return;
        handOver();
        const { act, keeper, watches } = shown;
        shown = null; // (who is still on his way walks on in the fight)
        if (watches) settleLeads();
        for (const id of atGate) {
          const l = leads.get(id);
          if (l) l.wait = l.t + openingLeft[act]; // (the gate has opened while he leapt)
        }
        atGate = [];
        if (act === 1 && sim.player && sim.player.alive() && sim.player.pos.z < 862) {
          // Step past the steps' grey rock onto the open seal approach so the first frame after cut-back shows lawn, gate & Butcher cleanly (Garrison 1147d967).
          const gy = sim.physics.groundHeight(31, 864, sim.player.pos.y + 2).y;
          put(sim.player, { x: 31, y: gy, z: 864 });
          opts.placed?.(sim.player.id);
        }
        for (const call of shore) covered(call, entrance.returnEye);
        shore = [];
        handBack();
        battles.releaseEntrance(context(), groupId);
        if (!watches) fightOpens(act);
        if (keeper) opts.placed?.(keeper.id);
      },
    },
  });
  /** A season opens: its first keeper comes in, its door opens if he or any of them comes through it, and `called`, whoever the runner lets in with him. */
  function begin(act: Season, called: readonly { ids: readonly number[]; caster?: number }[]): void {
    needReturn = false;
    if (act === 3) {
      pagodaWanted = true;
      pagodaCloseLeft = 0;
      setPagoda(true);
    }
    if (act === 1) {
      // Unified Spring opening + Butcher leap right at the start (Captain 7b5b3975).
      openSpring(called);
      return;
    }
    const { id, from } = stage.entrances[act][0];
    if (act === 2 || act === 3) {
      // Summer's gate stays shut until Shot 4 (3.45 s); Autumn's fighters stay behind the gate until after the Lady's leaf wave (2.45 s).
      showKeeper(act, undefined, called);
      return;
    }
    if (inSim(id) && inDoorway(act, from, DOOR_BODY)) openDoor(act);
    for (const { ids, caster } of called) arrive(act, ids, caster, undefined, true);
    showKeeper(act);
  }
  /** SPRING OPENS, which has no keeper then: the gate bursts, its first four run out, and the Butcher looks on from his open niche. */
  /** UNIFIED SPRING OPENING + BUTCHER LEAP (Captain 7b5b3975): 6.10 s unbroken sequence (chained straight after Shogun's Shots A-D on first run, or standalone after death / ?spring=1).
   *  Shot 1 (0.00..1.50 s): gate bursts, bandits storm out.
   *  Shot 2 (1.50..3.05 s): glides along cherry walk up to Butcher in his niche; during 2.50..3.05 s (0.55 s) he crouches with cleavers spread (one shot, not shown twice).
   *  Shot 3 (3.05..6.10 s): exact 61-step derived parabolic flight (1.30 s) -> heavy landing at 4.35 s + jolt + THE BLOSSOM BUTCHER title card + roar/scrape hold -> hard cut back at 6.10 s. */
  function openSpring(called: readonly { ids: readonly number[]; caster?: number }[]): void {
    needReturn = false;
    springOpened = true;
    openDoor(1);
    for (const { ids, caster } of called) arrive(1, ids.filter((id) => id !== butcher.id), caster, undefined, true);
    shutterWanted = false;
    stepShutter(0);
    seatButcher();
    const keeper = inSim(butcher.id) as Member | undefined;
    const to = chooseButcherLand(butcher.to);
    const ctx = context();
    battles.holdEntrance(ctx, groupId);
    dropAirShots();
    const secs = keeper?.enter?.(ctx, copy3(butcher.from), copy3(to)) ?? 0;
    const WALK_S = 3.35;
    const LEAP_AT = WALK_S + BUTCHER_CROUCH_S; // 3.90 s
    const LAND_AT = WALK_S + BUTCHER_LAND_S; // 5.20 s
    const TOTAL_S = WALK_S + BUTCHER_TOTAL_S; // 6.95 s
    const { floor } = SPRING_OPENING, up = butcher.from.y - floor, lifted = ([x, y, z]: Point): Vec3 => ({ x, y: y + up, z });
    for (const l of leads.values()) l.secs = Math.min(l.secs, Math.max(0.5, WALK_S - l.wait));
    const { camPos, faceYaw } = pickClearButcherCam(to, butcher.from, butcher.id);
    const dx = to.x - camPos.x, dz = to.z - camPos.z, d = Math.hypot(dx, dz) || 1;
    const lx = dz / d, lz = -dx / d;
    const landLook: Vec3 = { x: to.x + lx * 0.85, y: to.y + SHOTS[1].at - 0.3, z: to.z + lz * 0.85 };
    const flightStartCam: Vec3 = { x: to.x + (dx / d) * 5.2, y: to.y + 3.6, z: to.z + (dz / d) * 5.2 };
    const shot3Cam: Vec3[] = [];
    const shot3Look: Vec3[] = [];
    const steps = 61;
    for (let k = 0; k <= steps; k++) {
      const tk = BUTCHER_CROUCH_S + (k / steps) * (BUTCHER_TOTAL_S - BUTCHER_CROUCH_S);
      if (tk >= BUTCHER_LAND_S - 1e-6) {
        shot3Cam.push(camPos);
        shot3Look.push(landLook);
      } else {
        const u = (tk - BUTCHER_CROUCH_S) / BUTCHER_FLIGHT_S;
        const fy = butcher.from.y + (to.y - butcher.from.y) * u + 4 * 4.5 * u * (1 - u);
        const camU = u * u * (3 - 2 * u);
        shot3Cam.push(lerp3(flightStartCam, camPos, camU));
        shot3Look.push({
          x: butcher.from.x + (to.x - butcher.from.x) * u + lx * (0.4 + 0.45 * u),
          y: fy + 1.35,
          z: butcher.from.z + (to.z - butcher.from.z) * u + lz * (0.4 + 0.45 * u),
        });
      }
    }
    const [s1, s2] = SPRING_OPENING.shots;
    const nicheCloseCam: Vec3 = { x: butcher.from.x - 3.0, y: butcher.from.y + 0.55, z: butcher.from.z + 0.35 };
    const nicheCloseLook: Vec3 = { x: butcher.from.x, y: butcher.from.y + 1.3, z: butcher.from.z };
    const shots = [
      { until: s1.until, camPos: s1.camPos.map(lifted), lookAt: s1.lookAt.map(lifted), fov: s1.fov },
      // Single merged cherry-walk + niche crouch shot (1.50..3.05 s): glides straight up to the crouching Butcher without showing the niche twice.
      { until: LEAP_AT, camPos: [lifted(s2.camPos[0]), lifted(s2.camPos[1]), nicheCloseCam], lookAt: [lifted(s2.lookAt[0]), nicheCloseLook, nicheCloseLook], fov: 45 },
      { until: TOTAL_S, camPos: shot3Cam, lookAt: shot3Look, fov: 44 },
    ];
    const cues: EntranceCue[] = [
      { at: LEAP_AT, cue: 'leap', seconds: BUTCHER_FLIGHT_S },
      { at: LAND_AT, cue: 'land' },
      { at: LAND_AT + 0.07, cue: 'roar', seconds: 0.75 },
      { at: LAND_AT + 0.4, cue: 'scrape', seconds: 0.9 },
    ];
    shown = { act: 1, keeper, wait: 0, secs, t: 0, faceYaw, butcherElapsed: 0, butcherStart: WALK_S, cues };
    const spec: BossEntranceSpec = { id: SHOTS[1].id, keeperId: butcher.id, camPos: shots[0].camPos[0], lookAt: shots[0].lookAt[0], duration: TOTAL_S, shots };
    const jolt = { at: LAND_AT / TOTAL_S, duration: 0.1, amount: 0.22 };
    // Skippable on repeat viewing (no noSkip) — plays in full first time, skippable after 0.8 s after a death (Captain 7b5b3975).
    entrance.trigger(spec, { jolt, title: { ...SHOTS[1].title, from: LAND_AT / TOTAL_S } });
    sim.events.emit('bossEntrance', spec);
  }
  /** THE BUTCHER IS CALLED into the fight: he leaps from his niche while everything else stands still. `called`: who comes in the same step; `signed`: whom the gate has just announced. They stand in it, open, as he
   *  leaps, and run as he has landed; the runner calls them as their sign is over. `ctx`: the step's own, for the reds on the wall ask what is in his picture. */
  function butcherLeaps(called: readonly { ids: readonly number[]; caster?: number }[], signed: readonly { ids: readonly number[]; hideId: string }[], ctx: SimContext): void {
    springOpened = true;
    for (const { ids, caster } of called) arrive(1, ids.filter((id) => id !== butcher.id), caster, undefined, false);
    for (const { ids, hideId } of signed) arrive(1, ids, undefined, hideId, false);
    atGate = signed.flatMap(({ ids }) => ids);
    stepWaves(ctx);
    showKeeper(1, true);
  }
  /** Shift the Butcher's landing point 3.5 m beside the player if the player stands right on `to` (Captain 6847bb0e). */
  function chooseButcherLand(to: Vec3): Vec3 {
    const pp = sim.player?.pos;
    if (!pp || Math.hypot(pp.x - to.x, pp.z - to.z) >= 3.0) return copy3(to);
    const tries: readonly [number, number][] = [[0, 3.5], [0, -3.5], [-3.5, 0], [0, 4.2], [0, -4.2], [-4.0, 2.0], [-4.0, -2.0]];
    for (const [dx, dz] of tries) {
      const cx = to.x + dx, cz = to.z + dz;
      if (Math.hypot(pp.x - cx, pp.z - cz) < 3.0) continue;
      const g = sim.physics.groundHeight(cx, cz, to.y + 1.5);
      if (Math.abs(g.y - to.y) <= 0.6) return { x: cx, y: g.y, z: cz };
    }
    return copy3(to);
  }
  /** First unobstructed low hero camera on the west/player side of `landTo` (gate & blossoms behind him, left 38% clear for title card,
   *  checking lines to head, chest, cleavers, and mid-leap against all living actors and static solids; Captain 6847bb0e + 93a822c8). */
  function pickClearButcherCam(landTo: Vec3, from: Vec3, keeperId: number): { camPos: Vec3; lookAt: Vec3; faceYaw: number } {
    const offsets: readonly [number, number, number][] = [
      [-3.6, 0.72, 0], [-3.5, 0.72, 1.5], [-3.5, 0.72, -1.5], [-3.2, 0.72, 2.6], [-3.2, 0.72, -2.6],
      [-4.4, 0.78, 0.8], [-4.4, 0.78, -0.8], [-2.8, 0.68, 1.2], [-2.8, 0.68, -1.2],
    ];
    const targets: Vec3[] = [
      { x: landTo.x, y: landTo.y + 2.1, z: landTo.z }, // head
      { x: landTo.x, y: landTo.y + 1.3, z: landTo.z }, // chest
      { x: landTo.x, y: landTo.y + 1.6, z: landTo.z }, // cleavers
      { x: (from.x + landTo.x) / 2, y: Math.max(from.y, landTo.y) + 1.5, z: (from.z + landTo.z) / 2 }, // leap
    ];
    const others = sim.actors.filter((a) => a.id !== keeperId && a.hp() > 0);
    const actorClear = (c: Vec3, t: Vec3): number => {
      const dx = t.x - c.x, dz = t.z - c.z, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) return Infinity;
      let best = Infinity;
      for (const a of others) {
        const u = ((a.pos.x - c.x) * dx + (a.pos.z - c.z) * dz) / l2;
        if (u <= 0.04 || u >= 0.96) continue;
        const rayY = c.y + (t.y - c.y) * u;
        if (rayY < a.pos.y - 0.2 || rayY > a.pos.y + 2.1) continue;
        const d = Math.hypot(a.pos.x - (c.x + dx * u), a.pos.z - (c.z + dz * u));
        if (d < best) best = d;
      }
      return best;
    };
    const solidClear = (c: Vec3, t: Vec3): boolean => {
      const hit = sim.physics.raycast(c, t);
      return !hit || hit.t >= dist3(c, t) - 0.35;
    };
    let chosen: Vec3 | null = null;
    let fallback: { c: Vec3; score: number } | null = null;
    for (const [ox, oy, oz] of offsets) {
      const c = { x: landTo.x + ox, y: landTo.y + oy, z: landTo.z + oz };
      let minAct = Infinity;
      let hitWall = false;
      for (const t of targets) {
        if (!solidClear(c, t)) { hitWall = true; break; }
        minAct = Math.min(minAct, actorClear(c, t));
      }
      if (!hitWall && minAct >= 0.85) { chosen = c; break; }
      const score = (hitWall ? -10 : 0) + minAct;
      if (!fallback || score > fallback.score) fallback = { c, score };
    }
    const camPos = chosen ?? fallback!.c;
    // Shift lookAt +0.85 m along camera-left so the Butcher & cleavers sit in the right 62%, leaving the left 38% & upper third clear for the title card.
    const dx = landTo.x - camPos.x, dz = landTo.z - camPos.z, d = Math.hypot(dx, dz) || 1;
    const lx = dz / d, lz = -dx / d;
    const lookAt = { x: landTo.x + lx * 0.85, y: landTo.y + SHOTS[1].at, z: landTo.z + lz * 0.85 };
    const faceYaw = yawOf({ x: camPos.x - landTo.x, y: 0, z: camPos.z - landTo.z });
    return { camPos, lookAt, faceYaw };
  }

  /** The first keeper of a season comes in, and time stands still for it. `amid`: into a fight under way. */
  function showKeeper(act: Season, amid?: true, deferredCalls: readonly { ids: readonly number[]; caster?: number }[] = []): void {
    const { id, from, to: rawTo, yaw } = stage.entrances[act][0], shot = SHOTS[act], keeper = inSim(id) as Member | undefined;
    const to = act === 1 && amid ? chooseButcherLand(rawTo) : rawTo;
    const ctx = context();
    battles.holdEntrance(ctx, groupId); // (after they are in, for it holds whoever is there, and before he enters, for it calls everybody off)
    dropAirShots();
    const secs = keeper?.enter?.(ctx, copy3(from), copy3(to)) ?? 0;
    // (the Samurai and the Ronin come through the door: not before it is open. The Berserker leaps from over his, the Sorceress floats from her balcony)
    const wait = inDoorway(act, from, DOOR_BODY) ? openingLeft[act] : 0;
    const holdExtra = act === 1 && amid ? 0.5 : 0; // +0.5 s longer hold for the Butcher's title card (Captain 14d0f6e8 / 6847bb0e)
    const duration = Math.max(SHOT_S, wait + secs) + holdExtra;
    if (!keeper || !(secs > 0)) {
      // (he cannot come in: no shot, and the fight goes on)
      atGate = [];
      battles.releaseEntrance(context(), groupId);
      fightOpens(act);
      return;
    }
    opts.placed?.(id);
    if (!amid) for (const l of leads.values()) l.secs = Math.min(l.secs, Math.max(0.5, duration - l.wait - 0.1)); // (within the shot, if they can)
    if (act === 1 && amid) {
      // Re-staged Butcher mid-fight leap (3.60 s, Captain 4e93e88f / Garrison 473812d4):
      // Shot A (0..0.55 s): close niche crouch (~55% frame height, zero blossoms blocking him).
      // Shot B (0.55..3.60 s): 11-point derived parabolic flight tracking (0.305 s steps) + 20% closer apex framing (fov 44) -> landing with 0.30 m foot room, then hard cut back.
      const { camPos, faceYaw } = pickClearButcherCam(to, from, id);
      const dx = to.x - camPos.x, dz = to.z - camPos.z, d = Math.hypot(dx, dz) || 1;
      const lx = dz / d, lz = -dx / d;
      const nicheCam: Vec3 = { x: from.x - 3.0, y: from.y + 0.55, z: from.z + 0.35 };
      const nicheLook: Vec3 = { x: from.x, y: from.y + 1.3, z: from.z };
      const landLook: Vec3 = { x: to.x + lx * 0.85, y: to.y + SHOTS[1].at - 0.3, z: to.z + lz * 0.85 };
      const flightStartCam: Vec3 = { x: to.x + (dx / d) * 5.2, y: to.y + 3.6, z: to.z + (dz / d) * 5.2 };
      const shotBCam: Vec3[] = [];
      const shotBLook: Vec3[] = [];
      const steps = 61;
      for (let k = 0; k <= steps; k++) {
        const tk = BUTCHER_CROUCH_S + (k / steps) * (BUTCHER_TOTAL_S - BUTCHER_CROUCH_S);
        if (tk >= BUTCHER_LAND_S - 1e-6) {
          shotBCam.push(camPos);
          shotBLook.push(landLook);
        } else {
          const u = (tk - BUTCHER_CROUCH_S) / BUTCHER_FLIGHT_S;
          const fy = from.y + (to.y - from.y) * u + 4 * 4.5 * u * (1 - u);
          const camU = u * u * (3 - 2 * u);
          shotBCam.push(lerp3(flightStartCam, camPos, camU));
          shotBLook.push({
            x: from.x + (to.x - from.x) * u + lx * (0.4 + 0.45 * u),
            y: fy + 1.35,
            z: from.z + (to.z - from.z) * u + lz * (0.4 + 0.45 * u),
          });
        }
      }
      const shots = [
        { until: BUTCHER_CROUCH_S, camPos: [nicheCam], lookAt: [nicheLook], fov: 44 },
        { until: BUTCHER_TOTAL_S, camPos: shotBCam, lookAt: shotBLook, fov: 44 },
      ];
      const cues: EntranceCue[] = [
        { at: BUTCHER_CROUCH_S, cue: 'leap', seconds: BUTCHER_FLIGHT_S },
        { at: BUTCHER_LAND_S, cue: 'land' },
        { at: BUTCHER_LAND_S + 0.07, cue: 'roar', seconds: 0.75 },
        { at: BUTCHER_LAND_S + 0.4, cue: 'scrape', seconds: 0.9 },
      ];
      shown = { act, keeper, wait: 0, secs, t: 0, amid, faceYaw, butcherElapsed: 0, cues };
      const spec: BossEntranceSpec = { id: shot.id, keeperId: id, camPos: nicheCam, lookAt: nicheLook, duration: BUTCHER_TOTAL_S, shots };
      const jolt = { at: BUTCHER_LAND_S / BUTCHER_TOTAL_S, duration: 0.1, amount: 0.22 };
      entrance.trigger(spec, { jolt, title: { ...shot.title, from: BUTCHER_LAND_S / BUTCHER_TOTAL_S }, noSkip: true });
      sim.events.emit('bossEntrance', spec);
      return;
    }
    if (act === 2 && keeper) {
      // Lord of the Tower rush-and-air-swipe entrance (Captain cbbf2486): 4.00 s total, short and violent.
      // Shot 1 (0.00..0.90 s): wide rising shot of all 3 tower platforms & guards.
      // Shot 2 (0.90..2.10 s): low shot against mountain/sky — rushes from back of top (0.90..1.55 s), plants at edge, draws (1.55..1.85 s), huge air swipe & roar (1.85 s).
      // Shot 3 (2.10..3.20 s): wider low shot showing Lord + all 3 ledges as leaves tear off, guards draw, title card appears (upper-left free).
      // Shot 4 (3.20..4.00 s): Summer's stone gate bursts open with reds storming out, then hard cut back behind player.
      const up = palaceLift(sim.level), L = (x: number, y: number, z: number): Vec3 => ({ x, y: y + up, z });
      // `dy`: offset from the 78.5 m top height the entrance shots were originally framed at
      const topY = GARDEN_PLAN.tower.platforms[2].top, dy = topY - 78.5;
      // (`edge`: where the battlement is open since the tower's collapse, 20 to 122 degrees round, so that the lens sees him whole; `fight`: where the fight has always found him, behind the battlement. He is there from the cut to the gate on)
      const start = L(95.5, topY, 843.5), edge = L(90.98, topY, 849.74), fight = L(88.4, topY, 847.9);
      const faceYaw = yawOf({ x: 31 - edge.x, y: 0, z: 866 - edge.z });
      const swipePos: Vec3 = { x: edge.x + Math.sin(faceYaw) * 1.0, y: edge.y + 1.5, z: edge.z + Math.cos(faceYaw) * 1.0 };
      // THE TWO GUARDS stand beside him from the first picture on (they are called with the season like the gate's eight, and were on the tower only at 3.15 s): made at their posts, as after a skipped scene, and set out to his left and right.
      const beside = [{ id: 3222, at: L(93.6, topY, 849.6) }, { id: 3223, at: L(86.6, topY, 845.0) }], isGuard = (who: number): boolean => beside.some((g) => g.id === who);
      atPosts = true;
      try {
        for (const { ids } of deferredCalls) arrive(2, ids.filter(isGuard), undefined, undefined, true);
      } finally {
        atPosts = false;
      }
      const pendingCalls = deferredCalls.map((c) => ({ ...c, ids: c.ids.filter((who) => !isGuard(who)) })).filter((c) => c.ids.length);
      for (const g of beside) {
        const man = inSim(g.id);
        if (man) { put(man, g.at); opts.placed?.(g.id); }
      }
      put(keeper, start);
      opts.placed?.(id);
      const shots = [
        // Shot 1 (0.00..0.60 s): shorter wide rising shot of all 3 tower platforms & guards (Captain 73fb8298)
        { until: 0.6, camPos: [L(62, 71.0 + dy, 862), L(64, 75.5 + dy, 860)], lookAt: [L(81.5, 73.5 + dy, 850.5), L(83.5, 77.5 + dy, 849.5)], fov: 52 },
        // Shot 2 (0.60..2.15 s): above the top stone rim so he is seen WHOLE from frame 1 as he rushes forward, plants, and cuts wide (Captain 73fb8298)
        { until: 2.15, camPos: [L(86.8, topY + 1.1, 853.4), L(87.6, topY + 0.6, 852.4)], lookAt: [L(92.4, topY + 1.4, 848.8), L(91.2, topY + 1.6, 849.6)], fov: 44 },
        // Shot 3 (2.15..3.00 s): the Lord and his two guards against the light wall, not before the tree's dark trunk, as the gust runs down the tower. (From 75, 864 the coping pulls the lens in, onto the tower: `clearCamera`)
        { until: 3.0, camPos: [L(82, 76.0 + dy, 867), L(83, 77.4 + dy, 865)], lookAt: [L(90.3, topY + 0.9, 848.6)], fov: 46 },
        // Shot 4 (3.00..6.15 s): bamboo-free elevated path (y 71.3..72.0, z 845.6..848.0, fov 48) so all 8 SUMMER_ROW red ninjas stay clear & large without bamboo leaves (Garrison 5e3f4191)
        { until: 6.15, camPos: [L(52.9, 71.3, 845.6), L(53.2, 71.7, 846.6), L(53.7, 72.0, 848.0)], lookAt: [L(54, 70.2, 834), L(54, 70.1, 836), L(54, 69.7, 838)], fov: 48 },
      ];
      // (THE GATE IS SHOWN ONLY WITH PEOPLE IN IT, the user: "the doors open with no ninjas there". Without anybody who comes through it the scene ends with the tower, and it stays shut)
      if (!deferredCalls.some(({ ids }) => ids.some((who) => !inSim(who) && comers(2).some((c) => c.id === who && inDoorway(2, c.from, DOOR_BODY))))) shots.pop();
      const duration = shots[shots.length - 1].until;
      const cues: EntranceCue[] = [
        { at: 0.6, cue: 'run', seconds: 0.65 },
        { at: 1.25, cue: 'draw', seconds: 0.3, pos: swipePos },
        { at: 1.55, cue: 'swipe', seconds: 0.45, pos: swipePos },
        { at: 1.55, cue: 'roar', seconds: 0.75, pos: swipePos },
      ];
      shown = { act: 2, keeper, wait: duration, secs: 0, t: 0, cues, towerLord: { start, edge, fight, inFight: false, yaw: faceYaw, elapsed: 0, gateOpened: false, pendingCalls } };
      const spec: BossEntranceSpec = { id: shot.id, keeperId: id, camPos: shots[0].camPos[0], lookAt: shots[0].lookAt[0], duration, shots };
      entrance.trigger(spec, { jolt: { at: 1.6 / duration, duration: 0.1, amount: 0.2 }, title: { ...shot.title, from: 1.55 / duration, to: 3.0 / duration } });
      sim.events.emit('bossEntrance', spec);
      return;
    }
    if (act === 3 && keeper) {
      // Lady of Leaves gate-glide + rise against calm grey wall + show leaf wave with fighters pouring out (Captain d0a8a1f1 / 05dcfa89): 4.30 s total.
      const door = stage.doors[3], gy = door.out.y, gx = door.out.x, outZ = door.out.z, inZ = door.inside.z;
      const start: Vec3 = { x: door.inside.x, y: gy + 0.35, z: inZ };
      const lowOut: Vec3 = { x: gx, y: gy + 0.35, z: outZ + 2.2 };
      const highOut: Vec3 = { x: gx, y: gy + 2.2, z: outZ + 2.2 }; // gate-roof height: silhouette clear against calm grey wall, below red maple crown!
      const wavePos: Vec3 = { x: gx, y: gy, z: outZ };
      put(keeper, start);
      opts.placed?.(id);
      // Pagoda balcony archers pan (Shot 4, 4.25..5.75 s, Garrison 0ed9a827): clean elevated camera in the open garden outside the SE corner,
      // high enough to look over the maples with zero solid push-in, slowly panning along all balcony archers from head to rail.
      const balconyArchers = stage.arrivals[3].filter((c) => c.class === 'archer' && c.to.y > gy + 2);
      const by = balconyArchers.length ? balconyArchers[0].to.y : gy + 6.4;
      const pBox = stage.pagoda.places[0];
      const px = (pBox.min.x + pBox.max.x) / 2, pz = (pBox.min.z + pBox.max.z) / 2;
      const shots = [
        // Shot 1 (0.00..1.40 s): in front of both maple trunks (z = outZ + 5.6..6.0) looking into the opening gate as she glides out low
        { until: 1.4, camPos: [{ x: gx, y: gy + 1.05, z: outZ + 5.6 }, { x: gx, y: gy + 1.05, z: outZ + 6.0 }], lookAt: [{ x: gx, y: gy + 1.25, z: outZ - 0.8 }, { x: gx, y: gy + 1.25, z: outZ + 2.0 }], fov: 48 },
        // Shot 2 (1.40..2.75 s): tilts up as she rises in front of the grey wall & casts the leaf wave (2.30 s), title card in upper-left
        { until: 2.75, camPos: [{ x: gx, y: gy + 1.05, z: outZ + 6.0 }, { x: gx, y: gy + 1.25, z: outZ + 6.4 }], lookAt: [{ x: gx, y: gy + 1.5, z: outZ + 2.2 }, { x: gx, y: gy + 2.35, z: outZ + 2.2 }], fov: 48 },
        // Shot 3 (2.75..4.25 s): low garden view of the thinning leaf wave & reds pouring out behind it
        { until: 4.25, camPos: [{ x: gx + 2.0, y: gy + 1.15, z: outZ + 7.2 }, { x: gx + 2.0, y: gy + 1.2, z: outZ + 7.8 }], lookAt: [{ x: gx + 0.3, y: gy + 2.05, z: outZ + 1.8 }, { x: gx + 0.3, y: gy + 2.05, z: outZ + 3.6 }], fov: 54 },
        // Shot 4 (4.25..5.75 s): Garrison's measured maple-free gap at (12.4, by+1.9, 858.6), fov 60, with a slow turn of the look along all four balcony archers (Garrison d97dbe09)
        { until: 5.75, camPos: [{ x: px + 12.4, y: by + 1.9, z: pz + 8.6 }, { x: px + 12.2, y: by + 1.9, z: pz + 8.8 }], lookAt: [{ x: px + 8.0, y: by + 1.1, z: pz + 4.2 }, { x: px + 5.6, y: by + 1.1, z: pz + 7.0 }], fov: 60 },
      ];
      const duration = 5.75;
      const cues: EntranceCue[] = [{ at: 2.3, cue: 'wave', seconds: 1.5, pos: wavePos }];
      shown = {
        act: 3, keeper, wait: duration, secs: 0, t: 0, cues,
        autumnLady: { elapsed: 0, gateOpened: false, fightersCalled: false, start, lowOut, highOut, yaw: door.yaw, pendingCalls: deferredCalls },
      };
      const spec: BossEntranceSpec = { id: shot.id, keeperId: id, camPos: shots[0].camPos[0], lookAt: shots[0].lookAt[0], duration, shots };
      entrance.trigger(spec, { jolt: null, title: { ...shot.title, from: 1.4 / duration, to: 4.25 / duration } });
      sim.events.emit('bossEntrance', spec);
      return;
    }
    if (act === 4 && keeper) {
      // Snowbound Blades 2-shot close-to-snow slide-cut entrance (Captain 05dcfa89, Sorcerer ed9d6718): 3.20 s total (0.4 s tighter hold), >= 10 m into field!
      const door = stage.doors[4], gy = door.out.y, gz = door.out.z, outX = door.out.x, inX = door.inside.x;
      const r1Start: Vec3 = { x: inX, y: gy, z: gz + 1.0 }, r1End: Vec3 = { x: outX + 11.0, y: gy, z: gz - 2.3 };
      const r2Start: Vec3 = { x: inX, y: gy, z: gz - 1.0 }, r2End: Vec3 = { x: outX + 11.0, y: gy, z: gz + 2.3 };
      const r1SlideYaw = yawOf({ x: r1End.x - r1Start.x, y: 0, z: r1End.z - r1Start.z });
      const r2SlideYaw = yawOf({ x: r2End.x - r2Start.x, y: 0, z: r2End.z - r2Start.z });
      const faceYaw = Math.PI / 2;
      const m1 = inSim(3080), m2 = inSim(3115);
      leads.delete(3080);
      leads.delete(3115);
      if (m1) { put(m1, r1Start); opts.placed?.(3080); }
      if (m2) { put(m2, r2Start); opts.placed?.(3115); }
      const shots = [
        // Shot 1 (0.00..1.35 s): one-third nearer to Winter's stone gate (outX + 8.2..9.0) so cuts & spraying snow read large from the first dash out (Captain 2b5c5132)
        { until: 1.35, camPos: [{ x: outX + 8.2, y: gy + 1.45, z: gz + 0.8 }, { x: outX + 9.0, y: gy + 1.35, z: gz + 0.5 }], lookAt: [{ x: outX + 0.5, y: gy + 1.35, z: gz }, { x: outX + 3.8, y: gy + 1.25, z: gz }], fov: 46 },
        // Shot 2 (1.35..4.00 s): +0.80 s longer pose hold after both rise from the slide, side by side with blades out and name standing (Captain a9bef4ac); hard cut back at 4.00 s
        { until: 4.0, camPos: [{ x: outX + 16.0, y: gy + 1.35, z: gz - 2.4 }, { x: outX + 16.8, y: gy + 1.35, z: gz - 2.0 }, { x: outX + 17.1, y: gy + 1.35, z: gz - 1.9 }], lookAt: [{ x: outX + 9.5, y: gy + 1.2, z: gz + 0.2 }, { x: outX + 11.0, y: gy + 1.25, z: gz + 0.2 }, { x: outX + 11.0, y: gy + 1.25, z: gz + 0.2 }], fov: 44 },
      ];
      const duration = 4.0;
      const mid1: Vec3 = { x: (r1Start.x + r1End.x) / 2, y: gy + 1.0, z: (r1Start.z + r1End.z) / 2 };
      const mid2: Vec3 = { x: (r2Start.x + r2End.x) / 2, y: gy + 1.0, z: (r2Start.z + r2End.z) / 2 };
      const cues: EntranceCue[] = [
        { at: 1.0, cue: 'slide', seconds: 0.95, pos: r1Start },
        { at: 1.4, cue: 'swipe', seconds: 0.35, pos: mid1 },
        { at: 1.45, cue: 'slide', seconds: 0.95, pos: r2Start },
        { at: 1.85, cue: 'swipe', seconds: 0.35, pos: mid2 },
      ];
      shown = {
        act: 4, keeper, wait: duration, secs: 0, t: 0, cues,
        snowBlades: {
          elapsed: 0, gateOpened: false,
          r1: { id: 3080, start: r1Start, end: r1End, slideYaw: r1SlideYaw, faceYaw, at: 1.0 },
          r2: { id: 3115, start: r2Start, end: r2End, slideYaw: r2SlideYaw, faceYaw, at: 1.45 },
        },
      };
      const spec: BossEntranceSpec = { id: shot.id, keeperId: id, camPos: shots[0].camPos[0], lookAt: shots[0].lookAt[0], duration, shots };
      entrance.trigger(spec, { jolt: null, title: { ...shot.title, from: 1.8 / duration, to: 1 } });
      sim.events.emit('bossEntrance', spec);
      return;
    }
    shown = { act, keeper, wait, secs, t: 0, ...(amid ? { amid } : {}) };
    const spec: BossEntranceSpec = {
      id: shot.id,
      keeperId: id,
      camPos: { x: to.x + Math.sin(yaw) * shot.ahead, y: to.y + shot.up, z: to.z + Math.cos(yaw) * shot.ahead },
      lookAt: { x: to.x, y: to.y + shot.at, z: to.z },
      duration,
    };
    entrance.trigger(spec, { ...shot.beat, title: shot.title });
    sim.events.emit('bossEntrance', spec);
  }
  /** Broken off, not ended: nobody is put anywhere, and one he has not seen to its end counts as not seen. */
  function cancelEntrance(): void {
    shown = null; // (its hooks have nothing left to do)
    entrance.abort();
  }

  /** The Butcher stands in his niche and looks out, as before he was called. */
  function seatButcher(): void {
    const man = inSim(butcher.id);
    if (!man || !(man.hp() > 0)) return;
    (man as Member).skipEnter?.(context()); // (a leap that was broken off is over)
    put(man, butcher.from);
    Object.assign(man, { yaw: butcher.yaw });
    opts.placed?.(man.id);
  }
  /** The keepers of the seasons he has won are not there. (The runner expects none of them: setClearedActs.) */
  function settle(): void {
    const gone = new Set(SEASONS.filter(isWon).flatMap((g) => stage.entrances[g].map((e) => e.id)));
    remove(new Set(sim.actors.filter((a) => a.faction === 'enemy' && gone.has(a.id))));
  }
  /** All four are shut, at the start and as it starts over. (But not on a living player who stands in one as the battle starts over without his death: it shuts behind him, or he would be locked in.) */
  function setDoors(): void {
    for (const g of SEASONS) {
      const open = doors[g] === true || doors[g] === 'closing', stays = open && !!sim.player?.alive() && playerInDoor(g);
      if (!stays) setDoor(g, false, true); // silent on load / reset / death: no gate sound when snapping to initial state
      else openDoor(g);
    }
    composeSolids(); // (also where nothing has changed: somebody else may have made the list anew)
  }
  /** As before the first season he has not won. `liveRestart`: true when the player left the ground while alive (`onReset`); false on death/rewind. */
  function startOver(liveRestart = false): void {
    shore = [];
    crossings.clear();
    crossing.clear();
    fighting.clear();
    cancelEntrance();
    needReturn = liveRestart && !!sim.player?.alive() && wonSeasons < SEASONS.length;
    sealCheckedAt = -Infinity;
    signs = [];
    leads.clear();
    handBack(true);
    choosing = [];
    standing = [];
    whites = [];
    drops.clear();
    warping = null;
    leaving.clear();
    seenUp.clear();
    fallen.clear();
    paid.clear();
    wispsDue = false;
    atGate = [];
    springOpened = wonSeasons >= 1;
    lampsCame = false;
    wisps?.reset(context()); // (it ends them first)
    remove(new Set(sim.actors.filter((a) => a.faction === 'enemy' && (latecomers.has(a.id) || (isWisp(a) && a.groupId === groupId)))));
    settle();
    seatButcher(); // (after a death he is not here yet: he comes back at his post, which is the niche)
    battles.setClearedActs(groupId, wonSeasons);
    shutterWanted = wonSeasons >= 1;
    shutterDropLeft = 0;
    setShutter(shutterWanted ? false : true, shutterSolids.length > 0 && shutterWanted);
    pagodaWanted = wonSeasons >= 2;
    setHall(wonSeasons >= 3);
    pagodaCloseLeft = 0;
    setPagoda(pagodaWanted || (pagodaState !== false && playerInPagoda()) ? true : false);
    setDoors();
    stepLamps();
  }

  battles.setClearedActs(groupId, wonSeasons);
  settle();
  if (shutterSolids.length) opts.onShutterChange?.(shutterState);
  pagodaWanted = wonSeasons >= 2;
  pagodaState = pagodaWanted ? true : false;
  if (pagodaSolids.length) opts.onPagodaOpen?.(pagodaState);
  hallOpen = hallWanted = wonSeasons >= 3;
  if (hallSolids.length) opts.onMapleHallOpen?.(hallOpen);
  setDoors();
  stepLamps();
  return {
    entrance,
    entranceActors,
    latecomers,
    solids,
    get gateOpen() {
      return doors[1] === true;
    },
    get shutterDown() {
      return shutterDown;
    },
    get pagodaOpen() {
      return pagodaState;
    },
    get returnToSeal() {
      return needReturn && !entrance.active && !entrance.chaining && wonSeasons < SEASONS.length && !!sim.player?.alive() ? { pos: copy3(sealPos) } : null;
    },
    returnToSealFor(camPos, now) {
      if (!(needReturn && !entrance.active && !entrance.chaining && wonSeasons < SEASONS.length && !!sim.player?.alive())) return null;
      if (now - sealCheckedAt >= 0.25 - 1e-9 || now < sealCheckedAt) {
        sealCheckedAt = now;
        sealHidden = !sim.physics.lineOfSight(camPos, sealTarget);
      }
      return { pos: copy3(sealPos), hidden: sealHidden };
    },
    get pagodaLit() {
      return lit;
    },
    get wonSeasons() {
      return wonSeasons;
    },
    doorState: (g) => doors[g],
    upcoming,
    openers,
    settle,
    onStep(out, ctx) {
      stepLeaving(ctx.dt);
      payForMains(ctx);
      stepSigns(ctx.dt);
      const mine = <T extends { groupId: number }>(calls?: readonly T[]): T[] => (calls ?? []).filter((c) => c.groupId === groupId);
      for (const { act } of mine(out.actWon)) winSeason(asSeason(act), ctx);
      for (const { ids } of mine(out.breakOff)) breakOff(ids);
      const arrivals = mine(out.arrivals), opening = mine(out.entrance);
      for (const { tide, ids } of arrivals) if (tide) for (const id of ids) ledTides.set(id, tide.handBack);
      for (const { act } of opening) begin(asSeason(act), arrivals.filter((a) => a.act === act && a.hideId === undefined));
      if (opening.some((e) => e.act === 1)) springOpened = true;
      const direct = arrivals.filter((a) => a.hideId !== undefined || !opening.some((e) => e.act === a.act)), doorSigns = mine(out.hideSigns).filter((h) => h.sign === 'door');
      for (const { hideId, sign, at, exit, ids, forSec } of mine(out.hideSigns)) if (sign !== 'door') ctx.events.emit('hidingSign', { hideId, sign, at: copy3(at), exit: copy3(exit), seconds: forSec, count: ids.length });
      // (spring's: those who come with its opening, or with the Butcher's leap)
      const spring = direct.filter((a) => a.act === 1 && a.hideId === undefined), leaps = spring.some((a) => a.ids.includes(butcher.id)), opens = !leaps && !springOpened && spring.length > 0;
      if (leaps) butcherLeaps(spring, doorSigns.filter((h) => h.ids.every((id) => seasonOf.get(id) === 1)), ctx);
      else if (opens) openSpring(spring);
      for (const a of direct) if (!((leaps || opens) && spring.includes(a))) {
        if (a.hideId === stage.hall.hide) setHall(true);
        if (a.tide?.spots) {
          if (a.tide.opening && entrance.active) shore.push(a);
          else covered(a);
        } else arrive(asSeason(a.act), a.ids, a.caster, a.hideId, false);
      }
      for (const { ids, forSec, hideId } of doorSigns) {
        if (hideId === stage.hall.hide) continue; // (its own screens, not the season's gate)
        const act = seasonOf.get(ids[0]);
        if (act) signs.push({ act, left: forSec });
      }
      for (const { wave, ids } of mine(out.waves)) callWave(asSeason(wave), ids);
      stepArrivals(ctx);
      if (!entrance.active) handBack();
      stepWisps(ctx);
      stepShutter(ctx.dt);
      stepPagoda(ctx.dt);
      if (hallOpen && !hallWanted) setHall(false);
      stepDoors(ctx.dt); // (last: whoever has come or gone in this step has)
      stepLamps();
    },
    stepEntrance(input, dt, tapSkip = false) {
      const { ended } = entrance.step(dt, input, tapSkip);
      return { still: entrance.active || ended, ended };
    },
    pose(v) {
      const season = seasonOfGroups(v.id);
      if (season) v.gardenSeason = season;
      const l = leaving.get(v.id);
      if (l) {
        if (l.fade > 0) v.presence = Math.min(v.presence ?? 1, clamp(1 - l.fade / LEAVE.fade, 0, 1));
        const dx = l.goal.x - l.man.pos.x, dz = l.goal.z - l.man.pos.z;
        if (l.runs && l.fade === 0) Object.assign(v, { anim: 'run', animTime: l.t, animProgress: 0, grounded: true, yaw: yawOf({ x: dx, y: 0, z: dz }) });
      }
      const c = fighting.has(v.id) ? undefined : leads.get(v.id), u = c ? share(c) : 0;
      if (c?.wallSign && c.man.alive() && u === 0) {
        Object.assign(v, { anim: c.t < 0.55 ? 'climb' : 'crouch', animTime: c.t, animProgress: clamp(c.t / 0.55, 0, 1), grounded: c.t >= 0.55 });
      }
      if (c && c.man.hp() > 0 && u > 0 && u < 1) {
        const { pos, leaping } = wayAt(c, u), next = wayAt(c, Math.min(1, u + 0.02)).pos;
        Object.assign(v, { anim: leaping ? 'jump' : c.len / c.secs > RUNS_FROM ? 'run' : 'walk', animTime: c.t - c.wait, animProgress: 0, grounded: !leaping, yaw: yawOf({ x: next.x - pos.x, y: 0, z: next.z - pos.z }) });
      }
      if (shown?.faceYaw !== undefined && v.id === shown.keeper?.id) {
        if (shown.butcherElapsed !== undefined) {
          const be = shown.butcherElapsed - (shown.butcherStart ?? 0);
          if (be >= 0) {
            v.yaw = shown.faceYaw;
            if (be < BUTCHER_CROUCH_S) Object.assign(v, { anim: 'windup', animProgress: clamp(be / BUTCHER_CROUCH_S, 0, 1) * 0.7, grounded: true });
          }
        } else {
          v.yaw = shown.faceYaw;
        }
      }
      const tl = shown?.towerLord;
      if (tl && (v.id === shown!.keeper?.id || v.id === 3222 || v.id === 3223)) {
        // Offset +0.30 s because Shot 1 shortened from 0.90 s -> 0.60 s (keeps Characters' 0.90..1.55 rush & 1.85..2.30 swipe 100% in sync!).
        (v as { towerEntranceS?: number }).towerEntranceS = tl.elapsed + 0.3;
        v.yaw = tl.yaw;
        if (v.id === shown!.keeper?.id) {
          if (tl.elapsed >= 0.6 && tl.elapsed < 1.25) Object.assign(v, { anim: 'run', animTime: tl.elapsed - 0.6, animProgress: 0, grounded: true });
          else Object.assign(v, { anim: 'idle', animTime: tl.elapsed, animProgress: 0, grounded: true });
        } else {
          Object.assign(v, { anim: 'idle', animTime: tl.elapsed, animProgress: 0, grounded: true });
        }
      }
      const al = shown?.autumnLady;
      if (al && v.id === shown!.keeper?.id) {
        (v as { autumnEntranceS?: number }).autumnEntranceS = al.elapsed;
        // Keep invulnerable=true while inside the gate (< 1.15 s) so her magic ring never pokes through closed wood!
        Object.assign(v, { anim: 'idle', animTime: al.elapsed, animProgress: 0, grounded: false, yaw: al.yaw, invulnerable: al.elapsed < 1.15, vel: { x: 0, y: 0, z: 0 } });
      }
      const sb = shown?.snowBlades;
      if (sb && (v.id === sb.r1.id || v.id === sb.r2.id)) {
        const r = v.id === sb.r1.id ? sb.r1 : sb.r2;
        const s = sb.elapsed - r.at;
        if (s >= 0) {
          (v as { winterEntranceS?: number }).winterEntranceS = Math.min(1.15, s);
          const u = clamp((s - 0.8) / 0.35, 0, 1), ease = u * u * (3 - 2 * u);
          const dyaw = Math.atan2(Math.sin(r.faceYaw - r.slideYaw), Math.cos(r.faceYaw - r.slideYaw));
          Object.assign(v, { anim: 'idle', animTime: s, animProgress: 0, grounded: true, awareness: 'alert', guard: 'deflect', yaw: r.slideYaw + dyaw * ease, vel: { x: 0, y: 0, z: 0 } });
        } else {
          Object.assign(v, { presence: 0 }); // hidden behind gate until his slide begins (Sorcerer artist d78027d9)
        }
      }
      const d = drops.get(v.id);
      if (d && d.man.hp() > 0) Object.assign(v, { anim: 'fall', animTime: d.t, animProgress: 0, grounded: false });
    },
    onReset(id) {
      if (id === groupId) startOver(true);
    },
    rewind: () => startOver(false),
  };
}
