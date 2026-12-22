// THE NEW BAMBOO VALLEY's BRIDGES (the user's map: "1. Cross the river", "3. Cross back to the village"): plank decks along x
// over the main river, wide enough to fight on, flush with both banks.
// A bridge is ONE LINE of `FOREST_BRIDGES`: the row it crosses on, its two ends and its width. Its TOP is read from the finished
// ground when it is built (2 cm over the highest ground under it), so it stands right on every seed, before the lift or after.
// The banks are the terrain coder's: flat for 3 m beyond each end, at the deck's height. A deck that does not span the water with
// `BEARING` m on dry ground at each end is an error, not a short bridge.
// The trails that cross them are the forest's (`forestHunt.design.ts`): no path here. Call after the valley's ground is shaped.
import type { Level, Solid } from '../core/contract';
import { PhysicsWorld } from '../core/physics';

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
