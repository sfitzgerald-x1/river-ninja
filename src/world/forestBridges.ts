// THE NEW BAMBOO VALLEY's BRIDGES (the user's map: "1. Cross the river", "3. Cross back to the village"): plank decks along x
// over the main river, wide enough to fight on, flush with both banks; and a narrow one along z over the brook, for the maze's short
// way from the start.
// A bridge is ONE LINE of `FOREST_BRIDGES`: the row it crosses on, its two ends (along z: its column, middle and length) and its width. Its TOP is read from the finished
// ground when it is built (2 cm over the highest ground under it), so it stands right on every seed, before the lift or after.
// The banks are the terrain coder's: flat for 3 m beyond each end, at the deck's height. A deck that does not span the water with
// `BEARING` m on dry ground at each end is an error, not a short bridge.
// The trails that cross them are the forest's (`forestHunt.design.ts`): no path here. Call after the valley's ground is shaped.
import type { Crossing, Level, Solid } from '../core/contract';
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
 * THE BROKEN BRIDGE over the gorge above the cliff (the user: it "can only be crossed with a jump plus Phase, over a broken
 * bridge"). One plank deck along x with a piece gone, level from end to end. From the EAST, the side he comes from: the east half
 * out past its rim, the gap, the west half in to its rim.
 *  - THE GAP IS NEAR THE EAST RIM (the forest owner): the open west rim is then out of any jump from the east half, and the only
 *    thing in reach is the west half's own end.
 *  - THE GAP ALONE IS NO LOCK: he can jump it without Phase. THE SPRAY locks it: a thin sheet of boundary water standing in the gap,
 *    thrown up from the river. Whatever touches it is set back, unhurt, on the side it came from; a Phase step moves him past it in
 *    one go. It is wide enough that no jump goes round its ends, and high enough that none goes over it (the movement coder).
 *  - `reach` and `gap` are its two lengths; the west half takes what they leave. Both rims are read from the finished ground.
 *  - `Level.crossings` tells the hint and the drawing where it all is (the contract's `Crossing`).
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
  /** the sheet of spray: its near face from the east half's end, its thickness, its width along z, and its top over the decks */
  spray: { out: number; thick: number; width: number; over: number };
  /** the crossing's jump going west, for its record: his feet, as [m west of the east half's end, m over the deck] */
  jump: {
    /** from the take-off (short of the end: below 0) up to where the Phase step starts */
    rise: readonly (readonly [number, number])[];
    /** where the step ends: past the spray; his own fall takes him on to the west half */
    to: readonly [number, number];
  };
}
/** THE CROSSING AS DECIDED (the captain, 2026-12-22, on the movement coder's measurements: `shots/gorge-spray.md` in his worktree).
 *  - `reach` + `gap` puts the west half's end at x 80: NO FURTHER EAST without the movement coder. The highest ground by the
 *    bridge's east end, (111, 696), 0.8 m over the decks, is a jump without Phase 0.8 … 1.4 m short of it (the terrain coder, 12
 *    seeds).
 *  - THE SPRAY stands off-centre, just `SPRAY_CLEAR` m from the west half, so that going west he meets it after the top of his
 *    jump: in the middle of the gap, who misses the trail's flare makes it 12 % of the time. 33 m is wide enough THERE; nearer the
 *    east half it has to be wider (37 m in the middle).
 *  - THE JUMP is an ordinary run: a sprint, a jump 1.2 m before the end, a second at its top, one Phase step pressed mid-window.
 *    Going back east is another move, with no hint: the step at the deck's edge, then the two jumps. */
export const BROKEN_BRIDGE: BrokenBridge = {
  z: 691,
  width: 4,
  reach: 8,
  gap: 14,
  spray: { out: 10.7, thick: 0.3, width: 37, over: 11.2 },
  jump: {
    rise: [[-1.2, 0], [-1, 0.2], [-0.2, 0.9], [0.7, 1.4], [1.5, 1.8], [2.4, 2.1], [3.2, 2.2], [4, 2.4], [4.9, 2.9], [5.7, 3.4], [6.5, 3.7], [7.4, 3.8], [8, 3.8]],
    to: [14.1, 3.8],
  },
};
const SNAPPED = 2.4;
const BROKEN_THICK = 0.47;
/** of each half on its bank */
const ON_BANK = 1.5;
/** the raised ground's south edge (the cliff's first raised row but one) and the fortress wall's far side, for `Crossing.beyond` */
const BEYOND = { south: 660, wall: 752, /** behind the wall: short of the upper river (its west bank: x 67.8 and east of it) and of the spray's line */ east: 66 };
/** the crossing's id */
export const GORGE_CROSSING = 1;
/** the sheet stands at least this far from both halves (the contract's `Crossing.curtain`) */
export const SPRAY_CLEAR = 3;
const BROKEN_GROUP = 9640;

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
  crossing: Crossing;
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

  // THE SPRAY, from the water (under it the gorge's own boundary water does the same) to `over` m above the decks
  const mm = (v: number) => Math.round(v * 1000) / 1000;
  const face = mm(east.end - b.spray.out);
  const behind = mm(face - b.spray.thick);
  if (Math.min(b.spray.out, behind - west.end) < SPRAY_CLEAR) throw new Error(`the broken bridge: the spray at x ${face} stands less than ${SPRAY_CLEAR} m from a half`);
  const curtain: Box3 = { min: { x: behind, y: 0, z: b.z - b.spray.width / 2 }, max: { x: face, y: top + b.spray.over, z: b.z + b.spray.width / 2 } };
  const water = new PhysicsWorld(level).waterAt((curtain.min.x + curtain.max.x) / 2, b.z);
  if (!water) throw new Error(`the broken bridge: no water under the spray at x ${face}`);
  curtain.min.y = water.surfaceY;
  const zone = level.zones.reduce((m, q) => Math.max(m, q.id), 0) + 1;
  if (rec) (rec.replaced ??= []).push({ kind: 'zone', id: zone, by: BY, added: true });
  level.zones.push({ leg: 4, id: zone, kind: 'deepWater', box: structuredClone(curtain), tag: 'spray' });

  // THE RECORD
  const ground = (x0: number, x1: number): Box3 => ({ min: { x: x0, y: top - 0.5, z: z0 }, max: { x: x1, y: top + 3, z: z1 } });
  const at = ([d, up]: readonly [number, number]) => ({ x: east.end - d, y: top + up, z: b.z });
  const rise = b.jump.rise.map(at);
  const crossing: Crossing = {
    id: GORGE_CROSSING,
    power: 'phase',
    near: ground(east.end, east.bank),
    landing: ground(west.bank, west.end),
    rise,
    step: { from: at(b.jump.rise[b.jump.rise.length - 1]), to: at(b.jump.to) },
    lipY: top,
    curtain,
  };
  // (past the crossing: the raised ground west of the gorge, and all that lies behind the fortress wall; a run that resumes there
  //  has crossed. East of the gorge, south of the wall, he has not)
  const E = level.bounds;
  const low = top - 6;
  crossing.beyond = [
    { min: { x: E.min.x, y: low, z: BEYOND.south }, max: { x: west.bank, y: E.max.y, z: BEYOND.wall } },
    { min: { x: E.min.x, y: low, z: BEYOND.wall }, max: { x: BEYOND.east, y: E.max.y, z: E.max.z } },
  ];
  (level.crossings ??= []).push(crossing);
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
