// THE JOURNEY — per-leg structures (forest → village → platforming → boss), built on the terrain coder's ground.
// The interface the world coder's assembly calls (proposed in PLAN-leg2.md): a pure function per leg returns what the
// leg adds and what ground items it clears; `applyLeg` stamps ids and `leg` onto a Level.
import type { Checkpoint, Decor, EnemySpawn, Fall, Find, Level, LegId, LevelPath, ParkourRoute, ParkourStep, River, Solid, TerrainData, Zone } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import type { AscentLayout } from '../ascent/layout';
import type { PostStretchJob } from '../ascent/journey';

/** What a leg builder reads: the layout in the level's frame, the final terrain, the relief's lines, the ground built. */
export interface JourneyCtx {
  layout: AscentLayout;
  terrain: TerrainData;
  /** The relief's distance field to the containment lines (per terrain vertex, `grid` layout). */
  info: { containD: Float32Array; grid: { originX: number; originZ: number; cellSize: number; cols: number; rows: number } };
  /** The seals' boxes (`sealBoxes(layout, info)`). */
  seals: Box3[];
  /** What the relief, water, rocks and planting built (read only). */
  ground: { solids: readonly Solid[]; rivers: readonly River[]; falls: readonly Fall[]; decor: readonly Decor[]; zones: readonly Zone[] };
  seed: number;
  /** The cliff road's gap (a placeholder until the lead rules): deck-to-deck length and the optional runnable face. */
  gap?: GapSpec;
}

export interface GapSpec {
  /** Deck to deck along the road (m): the washed-out bridge's stubs overhang the ground gap to make it. */
  length: number;
  /** A straight runnable face along the gap's east side. */
  face?: boolean;
}
/** The lead's ruling (2026-12-19): the natural line's gap 13–14 m lip to lip (the stubs' overhang on the ≈ 16.6 m ground
 *  gap), and the runnable face built in the default too — the wall run is the obvious, offered line. */
export const GAP_DEFAULT: GapSpec = { length: 13.5, face: true };

export type SolidSpec = Omit<Solid, 'id' | 'leg'> & { key?: string };
export interface SquadSpec {
  key: string;
  /** `id`: optional, an explicit spawn id (a named move that keeps its id); otherwise the next in order */
  members: (Omit<EnemySpawn, 'id' | 'groupId' | 'leg'> & { id?: number })[];
  /** A rule this squad is EXCUSED from, by name, with the ruling's reason (never a global switch): `ford` — its trigger's
   *  edge may come within `ambushWater` of water. */
  waive?: { ford?: string };
}

/** A building the validator checks for completeness (body, courses, porch or marker share one group). */
export interface BuildingCheck {
  name: string;
  group: number;
  body: Box3;
}

export interface LegStructures {
  leg: LegId;
  solids: SolidSpec[];
  zones: Omit<Zone, 'id' | 'leg'>[];
  decor: Omit<Decor, 'id' | 'leg'>[];
  squads: SquadSpec[];
  /** squads OMITTED on this seed (a placement with no place under the rules) — RESERVED, not spawned: `apply.ts` skips their
   *  group number and their members' id slots at `at` (their position in `squads`' order, before the squad now there), so
   *  every surviving enemy keeps the id and group it has when nothing is omitted (Sol's review of #428: a save's kill ids and
   *  its heart-pip credit stay on the right enemies) */
  omittedSquads?: { at: number; size: number; key: string }[];
  /** THE STRETCH's POST PHASE (the terrain coder's hook, the lead's ruling f455a486): jobs `buildJourney` runs after
   *  `stretchJourney`, in leg order, on the stretched level, its parts (whose `ctx.terrain` is the stretched ground) and the
   *  stretch's record (undefined with the stretch off) — whatever lives in a strip or straddles a cut is placed there */
  postStretch?: PostStretchJob[];
  checkpoints: Omit<Checkpoint, 'id' | 'leg'>[];
  /** Ink caches. `id` is fixed for good, from 100 up and unique in the whole journey: the save keeps the ids of the spent ones
   *  (RunSave.spent), so a counted id would empty the wrong cache when one is added. An id used twice is an error. */
  pickups?: { id: number; pos: Vec3 }[];
  /** Hidden finds (`Level.finds`). `id` is fixed for good and unique among the finds of the whole journey (a range of their own): the save
   *  keeps it, and the id of a find that is removed is never used again. An id used twice is an error. */
  finds?: Find[];
  paths: Omit<LevelPath, 'leg'>[];
  sections: NonNullable<Level['sections']>;
  /** Authored platforming lines (ParkourRoute without ids; a move's `solidKey` names one of our solids). */
  routes: (Omit<ParkourRoute, 'id' | 'leg' | 'moves'> & { moves: (ParkourStep & { solidKey?: string })[] })[];
  /** Ground items to remove before adding: tree trunks + tree decor, undergrowth decor, grass / thicket zones. */
  /** `rocks`: the terrain's round scenery boulders (`rock` cylinders) whose centre lies in the box go too — fight grounds */
  clear: { box: Box3; trees: boolean; undergrowth: boolean; zones: boolean; rocks?: boolean; /** also the terrain's 'outcrop' pieces (never a runnable face or rock work) */ outcrops?: boolean; /** also the torii tunnel's gates whose centre lies in the box, each with both its posts (a path leaves the tunnel there); no id moves */ gates?: boolean }[];
  checks: JourneyChecks;
  /** Structures applied AFTER everything `buildJourney` adds — its own late solids and its last zone, the spawn catch —
   *  so their ids come above every solid, zone, decor and spawn already built and nothing on main renumbers (the lead,
   *  for the Ronin's cemetery: a leg's own structures are applied with the leg, before the assembly's 23 late solids).
   *  `ninja` / `group`: the enemy id and squad group bases (the enemy base is raised to above every spawn if lower).
   *  (A late structure's checkpoints are not sorted into route order: they come after the route-order renumbering.) */
  late?: { structures: LegStructures; ninja: number; group: number }[];
  /** Set by `applyLeg`: the solid ids it gave (from ≤ id < to) and each squad's group id. */
  applied?: { solids: [number, number]; decor: [number, number]; groups: Record<string, number> };
  /** Pieces of this leg that every pass of the build still sees but the finished level does not have (each is also in `solids` /
   *  `decor` / `routes`): taken off LAST, their ids left unused, so removing them moves nothing else (leg 3's lesson: ./lesson.ts). */
  gone?: { solids: SolidSpec[]; decor: LegStructures['decor']; routes: LegStructures['routes'] };
  /** Structures of ANOTHER leg applied right after this one, each with an EXPLICIT ninja id and group base (so no id or group
   *  number of anything already built moves): leg 1's two ambushers before the Bandit King (ninjas 2300 / 2301, group 300),
   *  carried by leg 4 because only `buildJourney` applies it (today's layout cannot change). */
  also?: { structures: LegStructures; ninja: number; group: number }[];
}

/** The validator's inputs: what each rule of `journeyProblems` checks, as the builder declared it. */
export interface JourneyChecks {
  buildings: BuildingCheck[];
  /** Fight grounds (12 × 12 m) by squad key; `ambush`: the squad springs from cover; `stealth`: a deliberate stealth
   *  set-up off the road (no sight-line rule for either). */
  fights: { key: string; x: number; z: number; ambush?: boolean; stealth?: boolean }[];
  /** `zones`: the shrine's `Checkpoint.activateZones` when it cannot stand within 2.5 m of the road (each holds a road point). */
  shrines: { name: string; x: number; z: number; zones?: Box3[] }[];
  /** The leg's walked line (south → north), for arcs, road distances and sight lines. */
  road: { x: number; y: number; z: number }[];
  roadWidth: number;
  /** Houses whose roofs chain (by name, in order) and the archer post on the last one. */
  roofLines: { name: string; houses: string[]; archerOn?: string }[];
  /** Plank decks: the box and the travel axis. */
  /** bridges (an ORIENTED deck — the stream deck along its road — carries `oriented`: its centre, yaw (from +z), length and width, and its tops at its near and far ends when it rises from bank to bank; `box` is then its bounding box) */
  bridges: { name: string; box: Box3; axis: 'x' | 'z'; oriented?: { cx: number; cz: number; yaw: number; length: number; width: number; tops?: [number, number] } }[];
  /** Stepping-stone lines in order. */
  stones: { name: string; boxes: Box3[] }[];
  /** The washed-out gap: its stubs, its runnable face (if built), the road height. */
  gap?: { south: Box3; north: Box3; face?: Box3; road: number; length: number };
  /** Containment's far-side allowance (pending the terrain coder's and the lead's yes): a 'torii-post' within 30 m of a
   *  line may stand outside these arenas' pads (+ 2 m) when its top is ≥ the arena's floor + `above` (the motor's 6.65 m
   *  grab cap + 0.8 m: unreachable from inside). */
  farSide?: { pad: { x0: number; z0: number; x1: number; z1: number }; floor: number; above: number }[];
  /** A slot gorge: its two runnable faces' boxes, the entry and far decks and the pit. */
  /** the fallen bridge's first spans at a slot gorge's lips (slab + its abutment; the lead's ruling: decks flat to the lip) */
  /** leg 4's assassin forest: canes placed and ambushes built (for the tests and the report) */
  forest?: { canes: number; ambushes: number };
  /** the forest loop's palisade across the old stretch: its box, the highest standable ground within 10 m, its top */
  palisade?: { box: Box3; groundMax: number; top: number };
  /** the Shogun's fortress shell's late structure: which landing of step 2 it carries (2a, 2b, 2c) */
  fortressShell?: { step: string };
  /** F3's hides re-placed on the forest loop (a named move, ids kept): old → new posts */
  /** a forest ambush OMITTED on this seed (its placement found no place under the rules, either pass): which, and why — the
   *  builder never throws for a placement; the journey's enemy count is per seed (the lead's rule) */
  forestOmitted?: { key: string; why: string }[];
  /** F5's hides the stretch's first cut carried north of their trigger, re-placed beside it on the stretched ground (a
   *  named move, ids kept): the carried posts → the new ones */
  f5Stretched?: { from: { x: number; z: number }[]; to: { x: number; z: number; yaw: number }[] };
  /** which pass of the two-pass search placed each forest-loop ambush (1: the rules as built; 2: the widened fight-square test) */
  forestPlaced?: { key: string; pass: number }[];
  f3Moved?: { from: { x: number; z: number }[]; to: { x: number; z: number; yaw: number }[] };
  /** F3's fight square moved south to clear the forest loop's palisade (a named move, 12 × 12 m kept) */
  f3FightMoved?: { from: { x: number; z: number }; to: { x: number; z: number } };
  /** a frozen lake: walkable ice (ground), its outline (x, z), the island, the garden's and the ice's heights, the island's
   *  rise over the ice (min, max), and boxes it keeps `d` m from */
  /** leg 3's gates' wood (LEG3.wood): what it planted round the thousand gates (trees with trunk columns; understory decor) */
  /** the far bank's planting (farBank.ts), for its test and the report */
  farBank?: { maples: number; pines: number; scrub: number; under: number; reeds: number; refused: Record<string, number> };
  gatesWood?: { trees: number; maples: number; pines: number; under: number; scrub: number; stepped: number; reject?: Record<string, number> };
  lake?: { outline: [number, number][]; island: { x: number; z: number; r: number; top?: number; gentle?: number }; /** the island's flat square top and its footprint (sides included) */ islandTop?: Box3; islandFoot?: Box3; /** the crossings: the only corridors where a path may near or cross the ice, and the only `lake-bridge`s */ crossings?: { name: string; boxes: Box3[] }[]; groundY: number; iceY: number; rise: [number, number]; keepOut: { name: string; box: Box3; d: number }[] };
  /** THE DEN's PLACE (den.ts): the ground pieces it took out and what it planted, by the ids and places of the ground it was built on.
   *  `trunk`: the id of a tree's trunk solid (absent: it had none). A boulder the assembly drops later by its own rules is named too */
  den?: {
    counts: { maples: number; boulders: number; again: number; greened: number; more: number };
    /** out of the great crown's lane; the boulders also off the trail */
    maples: { id: number; trunk?: number; x: number; z: number }[];
    boulders: { id: number; x: number; z: number }[];
    /** the summer tree planted for each maple taken (`of`: its id; `off`: m from it), and the maples no place was found for */
    again: { of: number; x: number; z: number; off: number }[];
    noPlace: number[];
    /** the two ordinary trees at the clearing's edge */
    rim: { x: number; z: number }[];
    /** autumn maples round the great tree, put back as summer trees where they stood */
    greened: { id: number; trunk?: number; x: number; z: number }[];
    /** further trees in the open meadow (`room`: m to the nearest tree when it was planted) */
    more: { x: number; z: number; room: number }[];
  };
  /** the leg's tree species: every tree decor of ours is `kind` but the named exceptions (by tag, one tree each) */
  species?: { kind: string; exceptions: string[] };
  spans?: { slab: Box3; pieces: Box3[]; abutment: Box3 }[];
  gorge?: {
    east: Box3;
    west: Box3;
    entryFace: 'east' | 'west';
    entry: { z0: number; z1: number; y: number };
    far: { z0: number; z1: number; y: number };
    pit: { z0: number; z1: number; floor: number };
    /** this leg's sizes over `SLOT_GORGE` (leg 4: a 46 m pit, Phase's lip 6.70 over its decks at 78) */
    sizes?: { pit?: { min: number; max: number }; width?: { min: number; max: number }; reachTop?: number; lift?: number };
  };
  /** The leg's kit is PHASE (leg 4, `kitForLeg`): containment's far distance 40 m (KIT_PHASE.lipMax) and the Phase perch rule. */
  phase?: boolean;
  /** Surfaces nothing of ours may give a way onto (the Phase perch rule): every top of ours within 40 m of one stands
   *  below its top − KIT_PHASE.lip(d) (walkways, stair treads and decks on the road excepted). */
  protected?: { name: string; box: Box3 }[];
  /** Enemy keep-outs (the lead: none within 40 m of A4's court walls and the far deck; no fight ground or patrol within
   *  30 m of the gorge's stair, entry deck or way-back ramp). */
  enemyKeepOut?: { name: string; box: Box3; d: number }[];
  /** The boss court this leg ends at: its fort box, its entrance (gate centre) and the boss's and guards' posts. */
  court?: { box: Box3; gate: { x: number; z: number }; posts: { x: number; y: number; z: number; reach: number }[] };
}

/** Id bases for `applyLeg` (the world coder's assembly owns the numbering). */
export interface LegIds {
  solid: number;
  zone: number;
  decor: number;
  ninja: number;
  group: number;
  checkpoint: number;
}
