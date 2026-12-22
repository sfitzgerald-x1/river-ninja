// THE NEW BAMBOO VALLEY's BRIDGES (the user's map: "1. Cross the river", "3. Cross back to the village"): plank decks along x
// over the main river, wide enough to fight on, flush with both banks.
// A bridge is ONE LINE of `FOREST_BRIDGES`: the row it crosses on, its two ends and its width. Its TOP is read from the finished
// ground when it is built (2 cm over the highest ground under it), so it stands right on every seed, before the lift or after.
// The banks are the terrain coder's: flat for 3 m beyond each end, at the deck's height. A deck that does not span the water with
// `BEARING` m on dry ground at each end is an error, not a short bridge.
// The trails that cross them are the forest's (`forestHunt.design.ts`): no path here. Call after the valley's ground is shaped.
import type { Level, Solid } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import type { StretchRecord } from './stretch';

export interface ForestBridge {
  id: string;
  z: number;
  /** its west and east ends */
  x0: number;
  x1: number;
  width: number;
}

export const FOREST_BRIDGES: readonly ForestBridge[] = [
  { id: 'forest-bridge-lower', z: 630, x0: 68, x1: 86, width: 4 },
  { id: 'forest-bridge-upper', z: 691, x0: 68, x1: 86, width: 4 },
];

/** of deck on dry ground at each end (the shared rule, `bridgeProblems`: 0.75 m of bearing + 0.5 m clear of the water) */
export const BEARING = 1.25;
/** the bank just beyond an end stands at most this far under the deck's top (a step is 0.34 m) */
export const BANK_STEP = 0.3;
const THICK = 0.32;
const GROUP = 9630;

export interface BuiltBridge {
  id: string;
  solid: number;
  box: Solid['box'];
  /** the bank's height just beyond each end: west (low x), east */
  banks: [number, number];
}
export const FOREST_BRIDGES_OF = new WeakMap<Level, BuiltBridge[]>();

/** the stretch's own list of what later jobs put in or took away (`StretchRecord.replaced`) */
const BY = 'the bridges';
const listAdded = (rec: StretchRecord | undefined, id: number): void => void (rec && (rec.replaced ??= []).push({ kind: 'solid', id, by: BY, added: true }));
/** what grew where a deck stands goes, and is listed */
function clearUnder(level: Level, on: (p: { x: number; z: number }) => boolean, rec?: StretchRecord): void {
  level.decor = level.decor.filter((d) => {
    if (!on(d.pos) || !['bamboo', 'grass', 'reeds', 'rock', 'pine', 'maple', 'blossom'].includes(d.kind)) return true;
    if (rec) (rec.replaced ??= []).push({ kind: 'decor', id: d.id, by: BY, removed: true });
    return false;
  });
}

export function addForestBridges(level: Level, bridges: readonly ForestBridge[] = FOREST_BRIDGES, rec?: StretchRecord): BuiltBridge[] {
  const phys = new PhysicsWorld({ ...level, solids: [], zones: [] });
  const t = phys.terrain;
  const built: BuiltBridge[] = [];
  let solidId = level.solids.reduce((m, s) => Math.max(m, s.id), 0) + 1;
  bridges.forEach((b, k) => {
    const z0 = b.z - b.width / 2;
    const z1 = b.z + b.width / 2;
    const rows: number[] = [];
    for (let z = z0; z <= z1 + 1e-6; z += 0.5) rows.push(z);
    const wet = (x: number) => rows.some((z) => !!phys.waterAt(x, z));
    const west = b.x0;
    const east = b.x1;
    for (let d = 0; d < BEARING; d += 0.1) if (wet(west + d) || wet(east - d)) throw new Error(`${b.id}: water ${d.toFixed(1)} m from an end`);
    let crosses = false;
    for (let x = west; x <= east && !crosses; x += 0.5) crosses = wet(x);
    if (!crosses) throw new Error(`${b.id}: no water between x ${west} and ${east} at z ${b.z}`);
    const high = (x: number) => Math.max(...rows.map((z) => t.height(x, z)));
    // (no ground through the boards: over the highest ground under the deck too)
    let ground = -Infinity;
    for (let x = west; x <= east + 1e-6; x += 0.5) ground = Math.max(ground, high(Math.min(x, east)));
    const top = Math.round((ground + 0.02) * 1000) / 1000;
    const box = { min: { x: west, y: Math.round((top - THICK) * 1000) / 1000, z: z0 }, max: { x: east, y: top, z: z1 } };
    const solid: Solid = { leg: 4, id: solidId++, box, material: 'wood', tag: 'bridge', group: GROUP + k };
    level.solids.push(solid);
    listAdded(rec, solid.id);
    // (what grew where the deck stands goes: plants and loose rocks on it and a metre round it)
    const on = (p: { x: number; z: number }) => p.x > west - 1 && p.x < east + 1 && p.z > z0 - 1 && p.z < z1 + 1;
    clearUnder(level, on, rec);
    built.push({ id: b.id, solid: solid.id, box, banks: [t.height(west - 0.3, b.z), t.height(east + 0.3, b.z)] });
  });
  FOREST_BRIDGES_OF.set(level, built);
  return built;
}

/**
 * THE BROKEN BRIDGE over the gorge above the cliff (the user: it "can only be crossed with a jump plus Phase, over a broken
 * bridge"). One plank deck along x with a piece gone, level from end to end. From the EAST, the side he comes from: the east half
 * out past its rim, the gap, the west half in to its rim.
 *  - THE GAP IS NEAR THE EAST RIM (the forest owner): the open west rim is then out of any jump from the east half, and the only
 *    thing in reach is the west half's own end.
 *  - THE GAP ALONE IS NO LOCK: he can jump it without Phase. What locks it is a wall of spray in the gap, which is not here yet.
 *  - `reach` and `gap` are its two lengths; the west half takes what they leave. Both rims are read from the finished ground.
 *  - NOTHING ELSE: no pier, no posts, no rails, no struts. Anything beside or under the gap is a wall to run along or a foothold.
 * Two pieces a half: the sound planks (`bridge-span`) and the snapped end (`broken-bridge`, the last `SNAPPED` m, toward the gap),
 * touching, of one width and top: World Art draws the break from that. Neither is a 'bridge': that tag's rule is a deck that spans
 * its water.
 * Call on the finished rims: after the gorge is cut.
 */
export interface BrokenBridge {
  z: number;
  width: number;
  /** how far the east half reaches past its rim */
  reach: number;
  gap: number;
  /** the crossing's jump, for its record: his feet, as [m west of the take-off, m over the deck] */
  jump: {
    /** false: drawn by hand, not to be shown to a player */
    measured: boolean;
    /** the take-off, m short of the east half's end */
    takeOff: number;
    /** from the take-off up to the top, where the Phase step starts */
    path: readonly (readonly [number, number])[];
    /** the step's length */
    step: number;
  };
}
/** The lengths are the forest owner's (07:55 UTC). PROVISIONAL: the jump's path, until the movement coder's measurement is in */
export const BROKEN_BRIDGE: BrokenBridge = {
  z: 691,
  width: 4,
  reach: 8,
  gap: 14,
  jump: { measured: false, takeOff: 0.5, path: [[0, 0], [2.5, 1.4], [5, 2.4], [7.5, 3.1], [9.5, 3.5]], step: 6 },
};
const SNAPPED = 2.4;
const BROKEN_THICK = 0.47;
/** of each half on its bank */
const ON_BANK = 1.5;
const BROKEN_GROUP = 9640;

/** THE CROSSING'S RECORD (the Mechanics Lead's `gorge-crossing-frame.md`, section 4), for the hint and the wisps along its path. A
 *  plain value until the contract has a field for it. */
export interface CrossingRecord {
  id: string;
  /** false until the path comes from the movement coder's measured jump: draw nothing from it */
  measured: boolean;
  /** the ground the hint shows on: the east half */
  hint: Box3;
  takeOff: Vec3;
  /** his feet, from the take-off up to the top */
  path: Vec3[];
  /** where the Phase step starts (the path's last point) and ends */
  step: { from: Vec3; to: Vec3 };
  /** the far edge he has to reach: the west half's end, and its height */
  lip: { x: number; y: number };
}

export interface BuiltBrokenBridge {
  /** each half along x, from its bank to its end over the gorge */
  east: { bank: number; end: number };
  west: { bank: number; end: number };
  /** the two rims, and the decks' one top */
  rims: { west: number; east: number };
  top: number;
  solids: number[];
  /** how far the deck stands over the ground just behind each half */
  steps: { west: number; east: number };
  crossing: CrossingRecord;
}
export const BROKEN_BRIDGE_OF = new WeakMap<Level, BuiltBrokenBridge>();

/** `rims.east`: the gorge's east rim at the bridge's rows; the west one is found from it. */
export function addBrokenBridge(level: Level, rims: { east: number }, b: BrokenBridge = BROKEN_BRIDGE, rec?: StretchRecord): BuiltBrokenBridge {
  const t = new Heightfield(level.terrain);
  const cs = level.terrain.cellSize;
  const z0 = b.z - b.width / 2;
  const z1 = b.z + b.width / 2;
  // (the west rim: from the east one across the cut, the first column of ground as high as the east bank less a step, all the
  //  deck's width; its face is the cell beyond it)
  const near = t.height(rims.east, b.z);
  let rim = rims.east - 2 * cs;
  while (![z0, b.z, z1].every((z) => t.height(rim, z) > near - 0.3)) if ((rim -= cs) < rims.east - 60) throw new Error('the broken bridge: no far side within 60 m');
  const east = { bank: rims.east + ON_BANK, end: rims.east - b.reach };
  const west = { bank: rim - ON_BANK, end: rims.east - b.reach - b.gap };
  if (b.reach < SNAPPED || west.end - rim < SNAPPED) throw new Error(`the broken bridge: ${b.reach} m past the east rim and a ${b.gap} m gap leave ${(west.end - rim).toFixed(1)} m past the west one (at least ${SNAPPED} each)`);
  const high = (x0: number, x1: number) => {
    let h = -Infinity;
    for (let x = x0; x <= x1 + 1e-6; x += 0.25) for (let z = z0; z <= z1 + 1e-6; z += 0.25) h = Math.max(h, t.height(x, z));
    return h;
  };
  const top = Math.round((Math.max(high(west.bank, rim), high(rims.east, east.bank)) + 0.02) * 1000) / 1000;
  let id = level.solids.reduce((m, s) => Math.max(m, s.id), 0) + 1;
  const solids: number[] = [];
  const add = (x0: number, x1: number, tag: string) => {
    level.solids.push({ leg: 4, id, box: { min: { x: x0, y: top - BROKEN_THICK, z: z0 }, max: { x: x1, y: top, z: z1 } }, material: 'wood', tag, group: BROKEN_GROUP });
    listAdded(rec, id);
    solids.push(id++);
  };
  add(west.bank, west.end - SNAPPED, 'bridge-span');
  add(west.end - SNAPPED, west.end, 'broken-bridge');
  add(east.end, east.end + SNAPPED, 'broken-bridge');
  add(east.end + SNAPPED, east.bank, 'bridge-span');
  // (what grew where the halves stand goes)
  const on = (p: { x: number; z: number }) => p.z > z0 - 1 && p.z < z1 + 1 && ((p.x > west.bank - 1 && p.x < west.end + 1) || (p.x > east.end - 1 && p.x < east.bank + 1));
  clearUnder(level, on, rec);

  const from = east.end + b.jump.takeOff;
  const path = b.jump.path.map(([d, up]) => ({ x: from - d, y: top + up, z: b.z }));
  const start = path[path.length - 1];
  const crossing: CrossingRecord = {
    id: 'gorge-bridge',
    measured: b.jump.measured,
    hint: { min: { x: east.end, y: top - 0.2, z: z0 }, max: { x: east.bank, y: top + 2.2, z: z1 } },
    takeOff: { x: from, y: top, z: b.z },
    path,
    step: { from: { ...start }, to: { ...start, x: start.x - b.jump.step } },
    lip: { x: west.end, y: top },
  };
  const built: BuiltBrokenBridge = {
    east,
    west,
    rims: { west: rim, east: rims.east },
    top,
    solids,
    steps: { west: top - t.height(west.bank - 0.3, b.z), east: top - t.height(east.bank + 0.3, b.z) },
    crossing,
  };
  BROKEN_BRIDGE_OF.set(level, built);
  return built;
}
