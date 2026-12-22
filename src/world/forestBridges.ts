// THE NEW BAMBOO VALLEY's BRIDGES (the user's map: "1. Cross the river", "3. Cross back to the village"): plank decks along x
// over the main river, wide enough to fight on, flush with both banks; and a narrow one along z over the brook, for the maze's short
// way from the start.
// A bridge is ONE LINE of `FOREST_BRIDGES`: the row it crosses on, its two ends (along z: its column, middle and length) and its width. Its TOP is read from the finished
// ground when it is built (2 cm over the highest ground under it), so it stands right on every seed, before the lift or after.
// The banks are the terrain coder's: flat for 3 m beyond each end, at the deck's height. A deck that does not span the water with
// `BEARING` m on dry ground at each end is an error, not a short bridge.
// The trails that cross them are the forest's (`forestHunt.design.ts`): no path here. Call after the valley's ground is shaped.
import type { Level, Solid } from '../core/contract';
import type { Box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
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

/**
 * THE BROKEN BRIDGE over the gorge above the cliff (the user's collapsed bridge). One plank deck along x with a piece gone, level from end to end. From the EAST, the side he comes from: the east half
 * out past its rim, the gap, the west half in to its rim.
 *  - THE GAP IS NEAR THE EAST RIM (the forest owner): the open west rim is then out of any jump from the east half, and the only
 *    thing in reach is the west half's own end.
 *  - IT IS NO LOCK: he jumps the gap with a run and two jumps, no power needed. (A wall of spray stood in it for a day, passed only by
 *    a Phase step: 56fa153e. The user could not tell how to cross, so it went.)
 *  - `reach` and `gap` are its two lengths; the west half takes what they leave. Both rims are read from the finished ground.
 *  - WHAT IS LEFT OF IT IN THE GAP (the user: "Make it look more like a collapsed bridge too"; the forest owner's choice, sketch 1): a
 *    PIER and a LOOSE PIECE of deck, `pieces`, each a little under the decks, seen one behind the other from the east half's end. An
 *    ordinary player gets over from piece to piece, or in one leap, 94 of 100 times at the first try (Movement's: every press up to
 *    0.15 s off), both ways. Their numbers are the measured ones: change one, measure again.
 *  - A FALL PUTS HIM BACK ON THE HALF HE LEFT, never on a piece or over on the other half. A box's top is safe ground to return to, and a
 *    return looks 3 m round where he last stood: so a thin sheet of boundary water lies INSIDE the wood (`NO_RETURN`) of both
 *    pieces and of each half's last metre. No body ever touches it; the ground over it just never counts as a place to return to.
 *  - NOTHING ELSE IS SOLID: no posts, rails or struts. Anything beside or under the gap is a wall to run along or a foothold. What
 *    carries the pieces is only drawn.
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
  /** in the gap: from `out[0]` to `out[1]` m west of the east half's end, the top `down` m under the decks', `width` along z */
  pieces: readonly { out: readonly [number, number]; down: number; width: number }[];
}
/** The lengths are the forest owner's (07:55 UTC) */
export const BROKEN_BRIDGE: BrokenBridge = {
  z: 691,
  width: 4,
  reach: 8,
  gap: 14,
  pieces: [
    { out: [2.8, 6], down: 0.3, width: 3.2 }, // the pier
    { out: [8.2, 11.4], down: 0.6, width: 3.2 }, // the loose piece of deck
  ],
};
const PIECE_THICK = 0.5;
/** the sheet inside the wood: this far under the top, its depth, in from the sides; and how much of each half's end it takes */
const NO_RETURN = { under: 0.04, deep: 0.2, inset: 0.05, end: 1, tag: 'no-return' };
const SNAPPED = 2.4;
const BROKEN_THICK = 0.47;
/** of each half on its bank */
const ON_BANK = 1.5;
const BROKEN_GROUP = 9640;

export interface BuiltBrokenBridge {
  /** each half along x, from its bank to its end over the gorge */
  east: { bank: number; end: number };
  west: { bank: number; end: number };
  /** the two rims, and the decks' one top */
  rims: { west: number; east: number };
  top: number;
  /** the two halves' four pieces; then what stands in the gap, from the east */
  solids: number[];
  pieces: { solid: number; box: Box3 }[];
  /** how far the deck stands over the ground just behind each half */
  steps: { west: number; east: number };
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
  const pieces = b.pieces.map(({ out, down, width }) => {
    const [x1, x0] = out.map((d) => Math.round((east.end - d) * 1000) / 1000);
    if (x1 >= east.end || x0 <= west.end) throw new Error(`the broken bridge: a piece at x ${x0} … ${x1} is not in the gap`);
    const y = Math.round((top - down) * 1000) / 1000;
    const box: Box3 = { min: { x: x0, y: y - PIECE_THICK, z: b.z - width / 2 }, max: { x: x1, y, z: b.z + width / 2 } };
    level.solids.push({ leg: 4, id, box, material: 'wood', tag: 'bridge-span', group: BROKEN_GROUP });
    listAdded(rec, id);
    return { solid: id++, box };
  });
  let zone = level.zones.reduce((m, q) => Math.max(m, q.id), 0) + 1;
  const N = NO_RETURN;
  const noReturn = (x0: number, x1: number, q: Box3) => {
    if (rec) (rec.replaced ??= []).push({ kind: 'zone', id: zone, by: BY, added: true });
    level.zones.push({ leg: 4, id: zone++, kind: 'deepWater', tag: N.tag, box: { min: { x: x0 + N.inset, y: q.max.y - N.under - N.deep, z: q.min.z + N.inset }, max: { x: x1 - N.inset, y: q.max.y - N.under, z: q.max.z - N.inset } } });
  };
  for (const { box } of pieces) noReturn(box.min.x, box.max.x, box);
  const deck: Box3 = { min: { x: 0, y: 0, z: z0 }, max: { x: 0, y: top, z: z1 } };
  noReturn(west.end - N.end, west.end, deck);
  noReturn(east.end, east.end + N.end, deck);
  // (what grew where the halves stand goes)
  const on = (p: { x: number; z: number }) => p.z > z0 - 1 && p.z < z1 + 1 && ((p.x > west.bank - 1 && p.x < west.end + 1) || (p.x > east.end - 1 && p.x < east.bank + 1));
  clearUnder(level, on, rec);
  const built: BuiltBrokenBridge = {
    east,
    west,
    rims: { west: rim, east: rims.east },
    top,
    solids,
    pieces,
    steps: { west: top - t.height(west.bank - 0.3, b.z), east: top - t.height(east.bank + 0.3, b.z) },
  };
  BROKEN_BRIDGE_OF.set(level, built);
  return built;
}
