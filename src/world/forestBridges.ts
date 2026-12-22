// THE NEW BAMBOO VALLEY's BRIDGES (the user's map: "1. Cross the river", "3. Cross back to the village"): plank decks along x
// over the main river, wide enough to fight on, flush with both banks.
// A bridge is ONE LINE of `FOREST_BRIDGES`: the row it crosses on, its two ends and its width. Its TOP is read from the finished
// ground when it is built (2 cm over the highest ground under it), so it stands right on every seed, before the lift or after.
// The banks are the terrain coder's: flat for 3 m beyond each end, at the deck's height. A deck that does not span the water with
// `BEARING` m on dry ground at each end is an error, not a short bridge.
// The trails that cross them are the forest's (`forestHunt.design.ts`): no path here. Call after the valley's ground is shaped.
import type { Level, Solid } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';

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

export function addForestBridges(level: Level, bridges: readonly ForestBridge[] = FOREST_BRIDGES): BuiltBridge[] {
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
    // (what grew where the deck stands goes: plants and loose rocks on it and a metre round it)
    const on = (p: { x: number; z: number }) => p.x > west - 1 && p.x < east + 1 && p.z > z0 - 1 && p.z < z1 + 1;
    level.decor = level.decor.filter((d) => !(on(d.pos) && ['bamboo', 'grass', 'reeds', 'rock', 'pine', 'maple', 'blossom'].includes(d.kind)));
    built.push({ id: b.id, solid: solid.id, box, banks: [t.height(west - 0.3, b.z), t.height(east + 0.3, b.z)] });
  });
  FOREST_BRIDGES_OF.set(level, built);
  return built;
}

/**
 * THE BROKEN BRIDGE over the gorge above the cliff (the user: it "can only be crossed with a jump plus Phase, over a broken
 * bridge"). Along x, from the EAST, the side he comes from: the east half out past its rim, the first gap, the one pier that still
 * stands, the second gap, the west half in to its rim. Each length is its own number in `BROKEN_BRIDGE`; the west half's reach is
 * what they leave of the gorge (its rims are the terrain coder's: `valleyGorge.ts`).
 *  - Both decks have ONE height, 2 cm over the higher bank. The pier's top stands `pier.over` above them: he grabs its edge, pulls
 *    himself up and starts the long jump from a standstill — what makes Phase necessary (the Mechanics Lead). Its sides are sheer
 *    and square, so every edge of its top is one he can grab.
 *  - Each half lies back on its bank as far as its `deck` needs.
 *  - A FALL FROM EITHER GAP PUTS HIM BACK ON THE HALF HE CAME FROM, never on the pier (the Mechanics Lead). The game returns him to
 *    the last firm ground he stood on, and firm ground touches no hazard zone 10 cm under his feet (`safePose`): so a boundary-
 *    water zone is sealed INSIDE the pier's rock, 5 cm under its top. No body can touch it; the pier is just no place to return to.
 *  - NOTHING ELSE: no posts, no rails, no struts. Anything beside or under a gap is a wall to run along or a foothold.
 * Two pieces a half: the sound planks (`bridge-span`) and the snapped end (`broken-bridge`, the last `snapped` m, toward the gap),
 * touching, of one width and top: World Art draws the break from that. Neither is a 'bridge': that tag's rule is a deck that spans
 * its water.
 * Call on the finished rims: after the gorge is cut.
 */
export interface BrokenBridge {
  z: number;
  width: number;
  /** each half's whole length at the least, on its bank and past its rim */
  deck: { east: number; west: number };
  /** how far the east half reaches past its rim */
  east: number;
  /** from the east half's end to the pier — or to the west half, with no pier */
  firstGap: number;
  /** its size along x and z, and how far its top stands over the decks' */
  pier: { x: number; z: number; over: number } | null;
  /** from the pier to the west half's end (0 with no pier) */
  secondGap: number;
}
/** PROVISIONAL (the forest owner, 07:15 UTC): the movement coder's measurements set the two gaps and the pier's height */
export const BROKEN_BRIDGE: BrokenBridge = { z: 691, width: 4, deck: { east: 4, west: 4 }, east: 2.5, firstGap: 10, pier: { x: 2, z: 3, over: 2.5 }, secondGap: 24 };
/** the pier along the line of the jump (the Mechanics Lead): no room to sprint or slide off it */
export const PIER_MAX = 3;
const SNAPPED = 2.4;
const BROKEN_THICK = 0.47;
/** of each half on its bank, at the least */
const ON_BANK = 1.5;
const BROKEN_GROUP = 9640;

export interface BuiltBrokenBridge {
  /** the halves' ends over the gorge, the pier's two sides, and the one top */
  eastEnd: number;
  westEnd: number;
  pier: [number, number] | null;
  top: number;
  solids: number[];
  /** how far the deck stands over the ground just behind each half: west, east */
  steps: [number, number];
}
export const BROKEN_BRIDGE_OF = new WeakMap<Level, BuiltBrokenBridge>();

/** `rims`: the gorge's, at the bridge's rows */
export function addBrokenBridge(level: Level, rims: { west: number; east: number }, b: BrokenBridge = BROKEN_BRIDGE): BuiltBrokenBridge {
  const t = new Heightfield(level.terrain);
  const z0 = b.z - b.width / 2;
  const z1 = b.z + b.width / 2;
  const eastEnd = rims.east - b.east;
  if (b.pier && b.pier.x > PIER_MAX) throw new Error(`the broken bridge: a pier ${b.pier.x} m along the jump gives a run-up (at most ${PIER_MAX})`);
  const pier: [number, number] | null = b.pier ? [eastEnd - b.firstGap - b.pier.x, eastEnd - b.firstGap] : null;
  const westEnd = pier ? pier[0] - b.secondGap : eastEnd - b.firstGap;
  const west = westEnd - rims.west;
  if (west < 1 || b.east < 1) throw new Error(`the broken bridge: the gaps leave ${west.toFixed(1)} m of the west half and ${b.east} m of the east past the rims (x ${rims.west}, ${rims.east})`);
  const backW = Math.max(ON_BANK, b.deck.west - west);
  const backE = Math.max(ON_BANK, b.deck.east - b.east);
  const high = (x0: number, x1: number) => {
    let h = -Infinity;
    for (let x = x0; x <= x1 + 1e-6; x += 0.25) for (let z = z0; z <= z1 + 1e-6; z += 0.25) h = Math.max(h, t.height(Math.min(x, x1), Math.min(z, z1)));
    return h;
  };
  const top = Math.round((Math.max(high(rims.west - backW, rims.west), high(rims.east, rims.east + backE)) + 0.02) * 1000) / 1000;
  let id = level.solids.reduce((m, s) => Math.max(m, s.id), 0) + 1;
  const solids: number[] = [];
  const add = (x0: number, x1: number, y0: number, y1: number, zz0: number, zz1: number, material: Solid['material'], tag: string) => {
    level.solids.push({ leg: 4, id, box: { min: { x: x0, y: y0, z: zz0 }, max: { x: x1, y: y1, z: zz1 } }, material, tag, group: BROKEN_GROUP });
    solids.push(id++);
  };
  const wood = (x0: number, x1: number, tag: string) => add(x0, x1, top - BROKEN_THICK, top, z0, z1, 'wood', tag);
  wood(rims.west - backW, westEnd - SNAPPED, 'bridge-span');
  wood(westEnd - SNAPPED, westEnd, 'broken-bridge');
  wood(eastEnd, eastEnd + SNAPPED, 'broken-bridge');
  wood(eastEnd + SNAPPED, rims.east + backE, 'bridge-span');
  if (pier && b.pier) {
    const y = top + b.pier.over;
    const inside = 0.02;
    level.zones.push({
      leg: 4,
      id: level.zones.reduce((m, q) => Math.max(m, q.id), 0) + 1,
      kind: 'deepWater',
      box: { min: { x: pier[0] + inside, y: y - 1, z: b.z - b.pier.z / 2 + inside }, max: { x: pier[1] - inside, y: y - 0.05, z: b.z + b.pier.z / 2 - inside } },
      tag: 'broken-bridge-pier',
    });
  }
  if (pier && b.pier) add(pier[0], pier[1], t.height((pier[0] + pier[1]) / 2, b.z) - 1, top + b.pier.over, b.z - b.pier.z / 2, b.z + b.pier.z / 2, 'stone', 'broken-bridge-pier');
  // (what grew where the halves stand goes)
  const on = (p: { x: number; z: number }) => p.z > z0 - 1 && p.z < z1 + 1 && ((p.x > rims.west - backW - 1 && p.x < westEnd + 1) || (p.x > eastEnd - 1 && p.x < rims.east + backE + 1));
  level.decor = level.decor.filter((d) => !(on(d.pos) && ['bamboo', 'grass', 'reeds', 'rock', 'pine', 'maple', 'blossom'].includes(d.kind)));
  const built: BuiltBrokenBridge = { eastEnd, westEnd, pier, top, solids, steps: [top - t.height(rims.west - backW - 0.3, b.z), top - t.height(rims.east + backE + 0.3, b.z)] };
  BROKEN_BRIDGE_OF.set(level, built);
  return built;
}
