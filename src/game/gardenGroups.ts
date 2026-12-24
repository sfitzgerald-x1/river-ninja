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
import type { Actor, EnemySpawn, Level, ProjectileLike, SimContext, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { box3, clamp, copy3, dist3, distXZ, forwardFromYaw, lerp3, yawOf, type Box3, type Vec3 } from '../core/math';
import type { Sim } from '../core/sim';
import { isNinja, squadFor, squadsOf, type NinjaActor } from '../mechanics/enemies';
import { warpPost, type Member } from '../mechanics/enemies/battle';
import { WALL_WAVE, WallWave, chooseDescent, type DescentPoint } from '../mechanics/enemies/wallWave';
import { setStandsBy } from '../mechanics/shared/battle';
import { SORCERER } from '../mechanics/sorcerer';
import { GardenWisps, isWisp } from '../mechanics/wisp';
import { doorPlaces } from '../world/journey/palace/gardenDoors';
import { GARDEN_COMPANY, groupStage, type GardenCome, type GardenGroups } from '../world/journey/palace/gardenGroups';
import { GARDEN_PLAN } from '../world/journey/palace/gardenPlan';
import { palaceLift } from '../world/journey/palace/graph';
import type { HeartBattles } from './battles';
import { BossEntrance, type BossEntranceSpec, type EntranceBeat } from './bossEntrance';
import { DROP_S, KEEPER_HEAL_PIPS, LEAVE_S, SHOT_S, type GardenBattle } from './gardenBattle';
import { SPRING_GATE_RETURN_S, openingFromPlan } from './gardenOpening';

export type Season = 1 | 2 | 3 | 4;
/** Only `false` and 'waiting' (shut, and it rattles) are solid. `true` and 'closing' let everybody through: its leaves are still moving, or gone. */
export type DoorState = boolean | 'waiting' | 'closing';
const SEASONS: readonly Season[] = [1, 2, 3, 4];

/** The first keeper's shot: the eye stands `ahead` m before the place he ends on, `up` over it, and looks at him `at` high. */
interface Shot { id: string; ahead: number; up: number; at: number; beat: EntranceBeat }
const SHOTS: Readonly<Record<Season, Shot>> = {
  // the Berserker: his landing shakes the picture
  1: { id: 'garden-berserker', ahead: 3.4, up: 0.72, at: 1.55, beat: { jolt: { at: 0.46, duration: 0.1, amount: 0.2 } } },
  2: { id: 'garden-samurai', ahead: 4, up: 0.8, at: 1.5, beat: { jolt: null } },
  // the Sorceress: from low on the open ground up at her, who hangs 3 m over it
  3: { id: 'garden-sorceress', ahead: 4.5, up: 0.75, at: 2.8, beat: { jolt: null } },
  4: { id: 'garden-ronin', ahead: 3, up: 1.6, at: 1.15, beat: { jolt: null } },
};
/** The season in which the wisps rise. */
const WISPS_ACT = 3;
/** One who is led to his post: m/s, and the most s it takes him. (The runner keeps a place for him for 10 s.) */
const LEAD = { speed: 4.5, most: 8 } as const;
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
}

/** AFTER `placeGardenGroups(level)` and BEFORE `new HeartBattles` and `new Sim(level)`: takes the leaves of all four doors (and Spring's niche shutter) out of the level. Null: it has no such garden, and nothing is touched. */
export function prepareGardenGroupDoors(level: Level): GardenGroupsSetup | null {
  const stage = groupStage(level); // (once, and first: it reads the leaves)
  if (!stage) return null;
  const leaves = (g: Season): Solid[] => level.solids.filter((s) => s.tag === stage.doors[g].tag);
  const doorSolids: Record<Season, Solid[]> = { 1: leaves(1), 2: leaves(2), 3: leaves(3), 4: leaves(4) };
  const shutterTag = stage.doors[1].shutter?.tag;
  const shutterSolids = shutterTag ? level.solids.filter((s) => s.tag === shutterTag) : [];
  const all = new Set([...SEASONS.flatMap((g) => doorSolids[g]), ...shutterSolids]);
  level.solids = level.solids.filter((s) => !all.has(s));
  // THE FOOT OF THE STEPS BEGINS IT TOO: the Shogun's scene chains into spring, and after a death the same place opens it again (gardenOpening.ts), but the level's mark begins some metres farther in
  const battle = level.battles?.find((b) => b.groupId === stage.groupId);
  if (battle?.starts) {
    const { min: a, max: b } = battle.starts, { min: c, max: d } = openingFromPlan(level).trigger;
    battle.starts = box3(Math.min(a.x, c.x), Math.min(a.y, c.y), Math.min(a.z, c.z), Math.max(b.x, d.x), Math.max(b.y, d.y), Math.max(b.z, d.z));
  }
  return { stage, doorSolids, shutterSolids };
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
  battles: Pick<HeartBattles, 'held' | 'holdEntrance' | 'releaseEntrance' | 'setClearedActs'>;
  /** Spawn these exactly as at a load, into the sim at once. */
  spawn(spawns: EnemySpawn[]): void;
  /** This one stands somewhere else at once (drawn there, not sliding there). */
  placed?(id: number): void;
  /** What the picture shows of a door, whenever it changes. (All four are shut at the start, which nobody is told.) */
  onDoorChange?(group: Season, state: DoorState): void;
  /** Spring's niche shutter: `true` open, `'closing'` 0.5 s drop once clear, `false` seated shut. */
  onShutterChange?(state: boolean | 'closing'): void;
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

export interface GardenGroupsBattle extends GardenBattle {
  readonly wonSeasons: number;
  readonly shutterDown: boolean;
  doorState(group: Season): DoorState;
  /** After a death has put the level's people back (worldReset.ts does so AFTER `rewind`): the keepers of the seasons he has won go again. */
  settle(): void;
}

/** One on his way to his post, over `path`; the last leg is an arc where `leaps`. `wait`: s before he sets out, `secs`: how long he takes, `t`: s since he was called, `len`: m of it. */
interface Lead { man: Actor; path: Vec3[]; leaps: boolean; len: number; wait: number; secs: number; t: number; hp: number }
/** The entrance under way. `wait`: s until his door is open, `secs`: how long his own part takes, `t`: how much of it has run. */
interface Shown { act: Season; keeper: Member; wait: number; secs: number; t: number; doorStep?: { from: Vec3; to: Vec3; yaw: number; climbFrom: Vec3; total: number; t: number } }
/** A white on its way down a wall; `t`: for how many s. */
interface Drop { man: Actor; from: Vec3; to: Vec3; t: number }
/** A door that says somebody is about to come out of it. */
interface Sign { act: Season; left: number }
/** One who runs home through his season's door. `goal`: where he is running to now, `runs`: he is not waiting for the door. */
interface Leaving { man: Actor; act: Season; goal: Vec3; runs: boolean; t: number; fade: number }
/** A doorway and the room behind it, seen from above, under `top`; and along the way out (`f`, counted from the room's middle) the leaves' two faces and the ground before the door. */
interface Doorway { x0: number; x1: number; z0: number; z1: number; top: number; f: Vec3; back: number; front: number; out: number }

export function createGardenGroupsBattle(opts: GardenGroupsOptions): GardenGroupsBattle {
  const { sim, battles } = opts, { stage, doorSolids, shutterSolids } = opts.setup, { groupId } = stage;
  const battle = sim.level.battles?.find((b) => b.groupId === groupId);
  if (!battle?.acts || battle.acts.length !== SEASONS.length) throw new Error("the garden's groups: their battle is not on this level (placeGardenGroups comes first)");
  const acts = battle.acts;
  /** The mains of each season, whose fall gives hearts. */
  const mainsOf = (act: Season): readonly number[] => acts[act - 1].mains ?? stage.entrances[act].map((e) => e.id);
  /** Everybody who comes with a season but not by a wall, a spell or out of a grave. */
  const comers = (act: Season): GardenCome[] => [...stage.arrivals[act], ...stage.entrances[act].slice(1)];
  const back = SEASONS.flatMap((g) => (stage.returns[g] ?? []).map((c) => ({ act: g, c })));
  const keepers: readonly number[] = SEASONS.map((g) => stage.entrances[g][0].id);
  const latecomers: ReadonlySet<number> = new Set([...(battle.waves ?? []).flatMap((w) => w.ids), ...acts.flatMap((a) => a.company ?? []), ...back.map(({ c }) => c.id)].filter((id) => !keepers.includes(id)));
  const entranceActors: ReadonlySet<number> = new Set(SEASONS.flatMap((g) => [...stage.entrances[g], ...stage.arrivals[g]].map((c) => c.id)));
  const lampIds: readonly number[] = GARDEN_COMPANY[3].posted;
  const descents = (act: Season): DescentPoint[] => stage.descents[act].map((d) => ({ top: d.top, floor: d.foot, yaw: d.yaw }));

  let wonSeasons = clamp(Math.floor(opts.wonSeasons ?? 0), 0, SEASONS.length);
  const doors: Record<Season, DoorState> = { 1: false, 2: false, 3: false, 4: false };
  /** s until a door that opens is out of the way, until one that shuts is seated, and s one has stood open with nobody in it. */
  const openingLeft: Record<Season, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }, closingLeft: Record<Season, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }, clearFor: Record<Season, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let signs: Sign[] = [];
  const leads = new Map<number, Lead>();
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
    for (const id of [...(keeper === undefined ? [] : [keeper]), ...company, ...(refill?.ids ?? []), ...(battle.waves?.[g - 1]?.ids ?? [])]) seasonOf.set(id, g);
  }
  /** Autumn's wisps, made as autumn opens. `wispsDue`: its entrance is over, and they rise in the next step of the fight. */
  let wisps: GardenWisps | null = null;
  let wispsDue = false;
  let shown: Shown | null = null;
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
  /** s into Spring's entrance when the shutter is allowed to start its 0.5 s drop (subject to niche clearance). */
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
    const berserker = inSim(stage.entrances[1][0]?.id ?? -1);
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
  ];
  function composeSolids(): void {
    const mine = new Set([...SEASONS.flatMap((g) => [...doorSolids[g], ...openSolids[g]]), ...shutterSolids]);
    sim.physics.setDynamicSolids([...sim.physics.dynamicSolids().filter((s) => !mine.has(s)), ...solids()]);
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
    else if (state === 'waiting') sim.events.emit('gardenDoor', { group: g, state: 'waiting', pos });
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

  // ---------------------------------------------------------------- who comes and goes
  function bringIn(spawn: EnemySpawn): Actor {
    opts.spawn([spawn]);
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
      try {
        own(c);
      } finally {
        setStandsBy(c.physics, man.id, false);
      }
    };
  }

  /** He comes in as the level says: at his post at once, or led there from behind his door, which opens for him if it is not open. `opening`: with the season's first keeper, as its door begins to open. */
  function comeIn(act: Season, c: GardenCome, opening: boolean): void {
    if (inSim(c.id)) return;
    // (he is made at his post: he goes home to where he was made)
    const man = bringIn({ id: c.id, kind: 'ninja', class: c.class, pos: copy3(c.to), yaw: c.yaw, groupId, ...(c.fodder ? { fodder: true } : {}), ...(c.class === 'archer' ? { patrol: [copy3(c.to)] } : {}) });
    // (an archer's post is where she first lands, unless it is named: without this it would be the room behind the door)
    if (dist3(c.from, c.to) < 0.05) return;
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
    const len = path.reduce((s, p, i) => (i ? s + dist3(path[i - 1], p) : 0), 0), secs = Math.max(0.2, Math.min(len / LEAD.speed, LEAD.most));
    const lead: Lead = { man, path, leaps, len, wait, secs, t: 0, hp: man.hp() };
    leads.set(c.id, lead);
    put(man, c.from);
    standsByWhile(man, () => leads.get(c.id) === lead);
  }
  const share = (l: Lead): number => clamp((l.t - l.wait) / l.secs, 0, 1);
  /** Where he is after the share `u` of his way, and is he in his leap? */
  function wayAt({ path, leaps }: Lead, u: number): { pos: Vec3; leaping: boolean } {
    const legs = path.slice(1).map((p, i) => dist3(path[i], p));
    let left = u * legs.reduce((a, b) => a + b, 0);
    for (let i = 0; i < legs.length; i++) {
      const last = i === legs.length - 1;
      if (left > legs[i] && !last) {
        left -= legs[i];
        continue;
      }
      const v = legs[i] > 1e-6 ? clamp(left / legs[i], 0, 1) : 1, pos = lerp3(path[i], path[i + 1], v), leaping = leaps && last && v < 1;
      if (leaping) pos.y += 4 * LEAP.arc * v * (1 - v);
      return { pos, leaping };
    }
    return { pos: copy3(path[path.length - 1]), leaping: false };
  }
  /** `ctx`: the fight's step; without one an entrance plays, and nobody can touch him. */
  function stepLeads(dt: number, ctx?: SimContext): void {
    for (const [id, l] of leads) {
      if (!(l.man.hp() >= l.hp)) {
        leads.delete(id); // (struck on his way: he goes on by himself, or falls)
        continue;
      }
      l.t += dt;
      const u = share(l), { pos } = wayAt(l, u), was = l.man.pos;
      put(l.man, pos, u > 0 && u < 1 ? { x: (pos.x - was.x) / dt, y: (pos.y - was.y) / dt, z: (pos.z - was.z) / dt } : undefined);
      if (ctx) squadFor(ctx.physics, groupId).turn?.hold(id, ctx.time + WALL_WAVE.landingQuiet);
      if (u >= 1) leads.delete(id);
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

  /** m between men coming side by side out of a hiding place (each hide has checked room for three abreast). */
  const HIDE_ABREAST_M = 1.2;

  /** The runner calls these of a season: each comes by the way the level has for him. `opening`: with its first keeper, as its door begins to open. */
  function arrive(act: Season, ids: readonly number[], caster: number | undefined, hideId: string | undefined, opening: boolean): void {
    if (hideId !== undefined) endSigns(act);
    const ret = hideId === undefined ? null : (stage.returns[act] ?? []);
    const fromHideIds = hideId === undefined ? [] : ids.filter((id) => id !== caster && stage.classOf(id) !== 'wisp' && !ret!.some((q) => q.id === id));
    let hideSlot = 0;
    for (const id of ids) {
      if (id === caster) {
        warping = id;
        continue;
      }
      if (stage.classOf(id) === 'wisp') {
        if (!inSim(id)) raise(act, id);
        continue;
      }
      const c = (hideId === undefined ? comers(act) : ret!).find((q) => q.id === id)
        ?? fromHide(id, hideId, hideSlot++, fromHideIds.length);
      if (!c) {
        if (hideId === undefined && stage.classOf(id) === 'phantom') {
          whites.push({ id, act });
          continue;
        }
        throw new Error(`the garden's groups: the level has no way in for ${id} in season ${act}`);
      }
      comeIn(act, c, opening);
    }
  }
  /** One the level has no place for in `returns`: out of his hiding place, spread side by side 1.2 m apart when several come together. */
  function fromHide(id: number, hideId: string | undefined, slot = 0, total = 1): GardenCome | undefined {
    const hide = stage.hides.find((h) => h.id === hideId), cls = stage.classOf(id);
    if (!hide || !cls) return undefined;
    const yaw = yawOf({ x: hide.exit.x - hide.at.x, y: 0, z: hide.exit.z - hide.at.z });
    const off = (slot - (total - 1) / 2) * HIDE_ABREAST_M;
    const rx = Math.cos(yaw) * off, rz = -Math.sin(yaw) * off;
    const from = { x: hide.at.x + rx, y: hide.at.y, z: hide.at.z + rz };
    const to = { x: hide.exit.x + rx, y: hide.exit.y, z: hide.exit.z + rz };
    return { id, class: cls, from, to, yaw, after: 0, fodder: true };
  }
  /** Winter's wraith: it waits in the ground and rises by itself, from the grave in his view. */
  function raise(act: Season, id: number): void {
    const at = stage.graves[0];
    if (!at) throw new Error("the garden's groups: its wraith has no grave");
    bringIn({ id, kind: 'ninja', class: 'wisp', pos: copy3(at), yaw: 0, groupId, patrol: stage.graves.map(copy3), ground: stage.grounds[act] });
  }

  /** A wave is called: its reds stand up on a wall as soon as places fit, and leap down in his view. WallWave takes reds: a white has its own way. */
  function callWave(act: Season, called: readonly number[]): void {
    const white = (id: number): boolean => stage.classOf(id) === 'phantom', ids = called.filter((id) => !white(id));
    whites.push(...called.filter(white).map((id) => ({ id, act })));
    if (!ids.length) return;
    // (the game's spawner puts him into the sim itself: see stepWaves)
    const make = (s: EnemySpawn): NinjaActor => {
      const red = bringIn({ ...s, class: stage.classOf(s.id) });
      if (!isNinja(red)) throw new Error(`the garden's groups: ${s.id} is no red, and only reds come down a wall`);
      return red;
    };
    choosing.push({ ids, wave: new WallWave({ groupId, ids, points: descents(act) }, make) });
  }
  function stepWaves(ctx: SimContext): void {
    if (!choosing.length) return;
    const own: SimContext = { ...ctx, actors: sim.actors, spawnActor: () => undefined }; // (he is in already)
    for (const { wave } of choosing) wave.step(own);
    standing.push(...choosing.filter(({ wave }) => wave.members.length).map(({ wave }) => wave));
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
    const taken = [...standing.flatMap((w) => w.members.filter((m) => m.phase === 'sign' || m.phase === 'coming').map((m) => m.point.top)), ...[...drops.values()].map((d) => d.from)];
    const point = chooseDescent(ctx, descents(act).filter((d) => taken.every((p) => dist3(p, d.top) >= WALL_WAVE.minSpacing)), 1)?.[0];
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
    if (wispsDue) {
      const { door, wall } = GARDEN_COMPANY[WISPS_ACT];
      wisps ??= new GardenWisps(sim.level, { groupId, spots: stage.wisps, members: [...door, ...wall], keeper: stage.entrances[WISPS_ACT][0].id });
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
      leads.delete(id);
      const man = inSim(id);
      const act = seasonOf.get(id);
      if (man && man.hp() > 0 && act) leaving.set(id, { man, act, goal: copy3(stage.doors[act].inside), runs: false, t: 0, fade: 0 });
    }
    wisps?.leaves(ids);
  }
  function stepLeaving(dt: number): void {
    const gone = new Set<Actor>();
    for (const [id, l] of leaving) {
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
      l.runs = false;
      if (l.fade === 0) {
        if (off <= LEAVE.opens || (lined && at <= way.out)) openDoor(act);
        // (from the side he runs to the ground before the door first: through the doorway, not through the wall beside it)
        l.goal = copy3(lined ? inside : out);
        const dx = l.goal.x - p.x, dz = l.goal.z - p.z, d = Math.hypot(dx, dz), step = Math.min(d, LEAVE.speed * dt);
        const nx = d > 1e-6 ? p.x + (dx / d) * step : p.x, nz = d > 1e-6 ? p.z + (dz / d) * step : p.z;
        const free = doors[act] === true && openingLeft[act] <= 0;
        if (!free && lined && at > way.back && ahead(nx, nz) < way.front + LEAVE.stop) put(man, copy3(p)); // (he waits before the leaves until they are out of his way)
        else if (d > 0.6) {
          l.runs = true;
          put(man, { x: nx, y: sim.physics.groundHeight(nx, nz, p.y + 1).y, z: nz }, { x: (dx / d) * LEAVE.speed, y: 0, z: (dz / d) * LEAVE.speed });
        }
      }
      if (l.fade > 0 || distXZ(man.pos, inside) <= 1.2 || (!near && l.t >= LEAVE_S + 0.8) || l.t >= LEAVE.last) {
        l.fade += dt;
        if (l.fade >= LEAVE.fade - 1e-9) {
          leaving.delete(id);
          gone.add(man);
        }
      }
    }
    remove(gone);
  }

  // ---------------------------------------------------------------- the entrance
  /** Nothing of an enemy's stays in the air, or it would fly on at him as time runs again. Silently, and cut first: its owner may still hold it. */
  function dropEnemyShots(): void {
    sim.projectiles = sim.projectiles.filter((p: ProjectileLike & { cut?(): void }) => {
      const { owner, stuck } = p.view();
      if (owner !== 'enemy' || stuck) return true;
      p.cut?.();
      return false;
    });
  }
  function fightOpens(act: Season): void {
    if (act === 1) {
      shutterWanted = true;
      stepShutter(0);
    }
    if (act === WISPS_ACT) wispsDue = true;
  }
  const entrance = new BossEntrance({
    seen: opts.seen,
    reducedMotion: opts.reducedMotion,
    hooks: {
      onStep: (spec, progress, dt) => {
        if (!shown) return; // (the Shogun's opening scene plays on this one too)
        if (shown.wait > 1e-9) {
          shown.wait -= dt;
          const ds = shown.doorStep;
          if (ds) {
            ds.t = Math.min(ds.total, ds.t + dt);
            put(shown.keeper, lerp3(ds.from, ds.to, ds.total > 1e-6 ? ds.t / ds.total : 1));
            if (shown.wait <= 1e-9) {
              put(shown.keeper, ds.climbFrom);
              opts.placed?.(shown.keeper.id);
              shown.doorStep = undefined;
            }
          }
        } else if (shown.t < shown.secs - 1e-9) {
          // (only as long as his own part: after it he would already fight. The clock moves on by next to nothing: he advances his pose only when it has moved since his last step)
          shown.t += dt;
          shown.keeper.update({ ...context(dt), time: sim.time + shown.t * 1e-6 });
        }
        stepLeads(dt);
        stepLeaving(dt); // (whoever still runs home from the season before)
        stepDoors(dt);
        if (shown.act === 1) {
          if (progress * spec.duration >= SHUTTER_CUE_S - 1e-9) shutterWanted = true;
          stepShutter(dt);
        }
      },
      onSkip: () => {
        if (!shown) return;
        shown.keeper.skipEnter?.(context());
        settleLeads();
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
        const { act, keeper } = shown;
        shown = null; // (who is still on his way walks on in the fight)
        battles.releaseEntrance(context(), groupId);
        fightOpens(act);
        opts.placed?.(keeper.id);
      },
    },
  });
  /** A season opens: its first keeper comes in, its door opens if he or any of them comes through it, and `called`, whoever the runner lets in with him. */
  function begin(act: Season, called: readonly { ids: readonly number[]; caster?: number }[]): void {
    const { id, from, to, yaw } = stage.entrances[act][0], shot = SHOTS[act], keeper = inSim(id) as Member | undefined;
    const summerClimb = act === 2 ? GARDEN_PLAN.tower.climb : null;
    if (keeper && (summerClimb || inDoorway(act, from, DOOR_BODY))) openDoor(act);
    for (const { ids, caster } of called) arrive(act, ids, caster, undefined, true);
    const ctx = context();
    battles.holdEntrance(ctx, groupId); // (after they are in, for it holds whoever is there, and before he enters, for it calls everybody off)
    dropEnemyShots();
    const secs = keeper?.enter?.(ctx, copy3(from), copy3(to)) ?? 0;
    // Summer's two-shot entrance (door opening 0..0.8 s, knight climbing tower 0.8..2.5 s, return 2.5..3.0 s):
    // during shot 1 he stands 0.8 m behind the sliding leaves at (54, 828.1) and steps out toward the camera; at the cut to shot 2 he starts climbing from `from`.
    const up = summerClimb ? palaceLift(sim.level) : 0;
    const lifted = ([x, y, z]: readonly [number, number, number]): Vec3 => ({ x, y: y + up, z });
    const shots = summerClimb?.shots.map((s) => ({ until: s.until, camPos: s.camPos.map(lifted), lookAt: s.lookAt.map(lifted) }));
    // (the Samurai steps out of the door during shot 1 and starts climbing at shot 2; who comes through a door waits until it is open; the Berserker leaps from over his, the Sorceress floats from her balcony)
    const wait = shots ? shots[0].until : inDoorway(act, from, DOOR_BODY) ? openingLeft[act] : 0;
    const duration = summerClimb ? summerClimb.seconds : Math.max(SHOT_S, wait + secs);
    if (!keeper || !(secs > 0)) {
      // (he cannot come in: no shot, and the fight goes on)
      battles.releaseEntrance(context(), groupId);
      fightOpens(act);
      return;
    }
    let doorStep: Shown['doorStep'];
    if (summerClimb && shots) {
      const door = stage.doors[2];
      const doorFrom: Vec3 = { x: door.inside.x, y: door.inside.y, z: 828.1 };
      const doorTo: Vec3 = { x: door.inside.x, y: door.inside.y, z: 830.3 };
      put(keeper, doorFrom);
      doorStep = { from: doorFrom, to: doorTo, yaw: door.yaw, climbFrom: copy3(from), total: wait, t: 0 };
    }
    opts.placed?.(id);
    for (const l of leads.values()) l.secs = Math.min(l.secs, Math.max(0.5, duration - l.wait - 0.1)); // (within the shot, if they can)
    shown = { act, keeper, wait, secs, t: 0, doorStep };
    const spec: BossEntranceSpec = {
      id: shot.id,
      keeperId: id,
      camPos: shots ? shots[0].camPos[0] : { x: to.x + Math.sin(yaw) * shot.ahead, y: to.y + shot.up, z: to.z + Math.cos(yaw) * shot.ahead },
      lookAt: shots ? shots[0].lookAt[0] : { x: to.x, y: to.y + shot.at, z: to.z },
      duration,
      ...(shots ? { shots } : {}),
    };
    entrance.trigger(spec, shot.beat);
    sim.events.emit('bossEntrance', spec);
  }
  /** Broken off, not ended: nobody is put anywhere, and one he has not seen to its end counts as not seen. */
  function cancelEntrance(): void {
    shown = null; // (its hooks have nothing left to do)
    const spec = entrance.current;
    if (!spec) return;
    const known = entrance.seen.has(spec.id);
    entrance.seen.add(spec.id); // (only a known one can be cut short)
    entrance.requestSkip();
    if (!known) entrance.seen.delete(spec.id);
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
  /** As before the first season he has not won. */
  function startOver(): void {
    cancelEntrance();
    signs = [];
    leads.clear();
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
    lampsCame = false;
    wisps?.reset(context()); // (it ends them first)
    remove(new Set(sim.actors.filter((a) => a.faction === 'enemy' && (latecomers.has(a.id) || (isWisp(a) && a.groupId === groupId)))));
    settle();
    battles.setClearedActs(groupId, wonSeasons);
    shutterWanted = wonSeasons >= 1;
    shutterDropLeft = 0;
    setShutter(shutterWanted ? false : true, shutterSolids.length > 0 && shutterWanted);
    setDoors();
    stepLamps();
  }

  battles.setClearedActs(groupId, wonSeasons);
  settle();
  if (shutterSolids.length) opts.onShutterChange?.(shutterState);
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
    get pagodaLit() {
      return lit;
    },
    get wonSeasons() {
      return wonSeasons;
    },
    doorState: (g) => doors[g],
    settle,
    onStep(out, ctx) {
      stepLeaving(ctx.dt);
      payForMains(ctx);
      stepSigns(ctx.dt);
      const mine = <T extends { groupId: number }>(calls?: readonly T[]): T[] => (calls ?? []).filter((c) => c.groupId === groupId);
      for (const { act } of mine(out.actWon)) winSeason(asSeason(act), ctx);
      for (const { ids } of mine(out.breakOff)) breakOff(ids);
      const arrivals = mine(out.arrivals), opening = mine(out.entrance);
      for (const { act } of opening) begin(asSeason(act), arrivals.filter((a) => a.act === act && a.hideId === undefined));
      for (const { act, ids, caster, hideId } of arrivals) if (hideId !== undefined || !opening.some((e) => e.act === act)) arrive(asSeason(act), ids, caster, hideId, false);
      for (const { ids, forSec, sign } of mine(out.hideSigns)) {
        const of = back.find(({ c }) => ids.includes(c.id));
        if (of && sign === 'door') signs.push({ act: of.act, left: forSec });
      }
      for (const { wave, ids } of mine(out.waves)) callWave(asSeason(wave), ids);
      stepArrivals(ctx);
      stepWisps(ctx);
      stepShutter(ctx.dt);
      stepDoors(ctx.dt); // (last: whoever has come or gone in this step has)
      stepLamps();
    },
    stepEntrance(input, dt, tapSkip = false) {
      const { ended } = entrance.step(dt, input, tapSkip);
      return { still: entrance.active || ended, ended };
    },
    pose(v) {
      const l = leaving.get(v.id);
      if (l) {
        if (l.fade > 0) v.presence = Math.min(v.presence ?? 1, clamp(1 - l.fade / LEAVE.fade, 0, 1));
        const dx = l.goal.x - l.man.pos.x, dz = l.goal.z - l.man.pos.z;
        if (l.runs && l.fade === 0) Object.assign(v, { anim: 'run', animTime: l.t, animProgress: 0, grounded: true, yaw: yawOf({ x: dx, y: 0, z: dz }) });
      }
      const c = leads.get(v.id), u = c ? share(c) : 0;
      if (c && c.man.hp() > 0 && u > 0 && u < 1) {
        const { pos, leaping } = wayAt(c, u), next = wayAt(c, Math.min(1, u + 0.02)).pos;
        Object.assign(v, { anim: leaping ? 'jump' : c.len / c.secs > RUNS_FROM ? 'run' : 'walk', animTime: c.t - c.wait, animProgress: 0, grounded: !leaping, yaw: yawOf({ x: next.x - pos.x, y: 0, z: next.z - pos.z }) });
      }
      const ds = shown?.doorStep;
      if (ds && v.id === shown!.keeper.id) Object.assign(v, { anim: 'walk', animTime: ds.t, animProgress: 0, grounded: true, yaw: ds.yaw });
      const d = drops.get(v.id);
      if (d && d.man.hp() > 0) Object.assign(v, { anim: 'fall', animTime: d.t, animProgress: 0, grounded: false });
    },
    onReset(id) {
      if (id === groupId) startOver();
    },
    rewind: startOver,
  };
}
