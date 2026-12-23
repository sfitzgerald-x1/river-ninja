// THE NEW BAMBOO VALLEY's BRIDGES (the user's map: "1. Cross the river", "3. Cross back to the village"): plank decks along x
// over the main river, wide enough to fight on, flush with both banks; and a narrow one along z over the brook, for the maze's short
// way from the start.
// A bridge is ONE LINE of `FOREST_BRIDGES`: the row it crosses on, its two ends (along z: its column, middle and length) and its width. Its TOP is read from the finished
// ground when it is built (2 cm over the highest ground under it), so it stands right on every seed, before the lift or after.
// The banks are the terrain coder's: flat for 3 m beyond each end, at the deck's height. A deck that does not span the water with
// `BEARING` m on dry ground at each end is an error, not a short bridge.
// The trails that cross them are the forest's (`forestHunt.design.ts`): no path here. Call after the valley's ground is shaped.
import type { Level, Solid } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import type { StretchRecord } from './stretch';

export type ForestBridge = {
  id: string;
  /** along x: the row it crosses on; along z: its middle */
  z: number;
  width: number;
  /** of the planks (0.32) */
  thick?: number;
} & ({ along?: 'x'; /** its west and east ends */ x0: number; x1: number } | { along: 'z'; x: number; length: number });

export const FOREST_BRIDGES: readonly ForestBridge[] = [
  { id: 'forest-bridge-lower', z: 630, x0: 68, x1: 86, width: 4 },
  { id: 'forest-bridge-upper', z: 691, x0: 68, x1: 86, width: 4 },
  { id: 'forest-bridge-brook', along: 'z', x: 58, z: 620.8, length: 8, width: 2.5, thick: 0.2 }, // (its landings: `FOREST_BROOK.landing`)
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
  /** the bank's height just beyond each end: west, east (along z: the low z end, the high one) */
  banks: [number, number];
}
export const FOREST_BRIDGES_OF = new WeakMap<Level, BuiltBridge[]>();

/** the stretch's own list of what later jobs put in or took away (`StretchRecord.replaced`) */
export const BY = 'the bridges';
export const listAdded = (rec: StretchRecord | undefined, id: number): void => void (rec && (rec.replaced ??= []).push({ kind: 'solid', id, by: BY, added: true }));
/** what grew where a deck stands goes, and is listed */
export function clearUnder(level: Level, on: (p: { x: number; z: number }) => boolean, rec?: StretchRecord): void {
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
    // (u: along the deck; v: across it)
    const turned = b.along === 'z';
    const [u0, u1, mid] = b.along === 'z' ? [b.z - b.length / 2, b.z + b.length / 2, b.x] : [b.x0, b.x1, b.z];
    const [v0, v1] = [mid - b.width / 2, mid + b.width / 2];
    const at = (u: number, v: number): [number, number] => (turned ? [v, u] : [u, v]);
    const rows: number[] = [];
    for (let v = v0; v <= v1 + 1e-6; v += 0.5) rows.push(v);
    const wet = (u: number) => rows.some((v) => !!phys.waterAt(...at(u, v)));
    for (let d = 0; d < BEARING; d += 0.1) if (wet(u0 + d) || wet(u1 - d)) throw new Error(`${b.id}: water ${d.toFixed(1)} m from an end`);
    let crosses = false;
    for (let u = u0; u <= u1 && !crosses; u += 0.5) crosses = wet(u);
    if (!crosses) throw new Error(`${b.id}: no water between ${turned ? 'z' : 'x'} ${u0} and ${u1} at ${turned ? 'x' : 'z'} ${mid}`);
    const high = (u: number) => Math.max(...rows.map((v) => t.height(...at(u, v))));
    // (no ground through the boards: over the highest ground under the deck too)
    let ground = -Infinity;
    for (let u = u0; u <= u1 + 1e-6; u += 0.5) ground = Math.max(ground, high(Math.min(u, u1)));
    const top = Math.round((ground + 0.02) * 1000) / 1000;
    const [x0, z0] = at(u0, v0);
    const [x1, z1] = at(u1, v1);
    const box = { min: { x: x0, y: Math.round((top - (b.thick ?? THICK)) * 1000) / 1000, z: z0 }, max: { x: x1, y: top, z: z1 } };
    const solid: Solid = { leg: 4, id: solidId++, box, material: 'wood', tag: 'bridge', group: GROUP + k };
    level.solids.push(solid);
    listAdded(rec, solid.id);
    // (what grew where the deck stands goes: plants and loose rocks on it and a metre round it)
    const on = (p: { x: number; z: number }) => p.x > x0 - 1 && p.x < x1 + 1 && p.z > z0 - 1 && p.z < z1 + 1;
    clearUnder(level, on, rec);
    built.push({ id: b.id, solid: solid.id, box, banks: [t.height(...at(u0 - 0.3, mid)), t.height(...at(u1 + 0.3, mid))] });
  });
  FOREST_BRIDGES_OF.set(level, built);
  return built;
}
