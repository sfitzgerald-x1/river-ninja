// THE STONE BRIDGE over the gorge above the cliff (the user: "The bridge should be stone, and there should not be the structures in the
// middle, it can have a single platform with its support in the river below that you jump to, requiring a second jump on the other
// side. The distance without the two platforms is perfect"). A slab out from each rim, two gaps, and between them one platform on a
// pillar that stands on the river's bed, all of one height, along x.
//  - THE GAPS ARE 14 m (the user's distance). Measured on this shape, the real player, every press up to 0.15 s off: with a Phase step
//    98 of 100 get over the whole bridge at the first try; without it 17 to 21, by a full sprint and two jumps; whoever only runs, none
//    without Phase. So Phase is the way over and still no lock: an expert needs none, and the lock on the way to the fortress is the
//    stables' gate.
//  - THE EDGES HE CANNOT GRAB (`crumble`; with holds it was 73 to 76 of 100 without Phase): under each edge that faces a gap a strip
//    of broken stone stands out, too low to trip him as he takes off and nothing to stand on or hold (`Solid.slideTop`).
//  - THE PLATFORM is 5 m long: it holds a jump with Phase 98 times of 100 (4 m: 84) and leaves the run-up for the second.
//  - A FALL PUTS HIM BACK ON THE HALF HE CAME FROM, unhurt, never on the platform. A box's top is safe ground to return to, so a thin
//    sheet of boundary water lies INSIDE the platform's stone (`NO_RETURN`): no body ever touches it, and the ground over it just never
//    counts as a place to return to.
//  - THE PILLAR gives him nothing: no hold, no wall to run along, no kick (`Solid.slideTop`; its top is under the platform).
//  - `Level.crossings` holds its four jumps, two each way (`chain`): after three falls on his way (`lineAfter`) the hint says how to
//    use Phase (the user: "If the player falls 3 times, add a reminder cue that they can phase shift when running").
//  - NOTHING ELSE IS SOLID: anything beside or under a gap is a wall to run along or a foothold.
// The rims are read from the finished ground: call after the gorge is cut.
import type { Crossing, Level, Solid } from '../core/contract';
import type { Box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { BY, clearUnder, listAdded } from './forestBridges';
import type { StretchRecord } from './stretch';

export interface StoneBridge {
  z: number;
  width: number;
  /** how far each slab reaches out over its rim */
  reach: number;
  gap: number;
  /** in the middle: its length along x, and how much its top stands over the slabs' */
  platform: { length: number; up: number };
  /** the strip under each edge that faces a gap: its top this far `under` the slab's, `out` into the gap, `deep` */
  crumble: { under: number; out: number; deep: number };
  /** the jump its hint teaches (Movement's measured ordinary jump): his feet, as [m past the slab's end, m over it] */
  jump: { rise: readonly (readonly [number, number])[]; to: readonly [number, number] };
  /** falls before the hint shows */
  lineAfter: number;
}
/** The shape is the forest owner's, its numbers measured (see above): change one, measure again. */
export const STONE_BRIDGE: StoneBridge = {
  z: 691,
  width: 4,
  reach: 5.5,
  gap: 14,
  platform: { length: 5, up: 0 },
  crumble: { under: 0.3, out: 0.4, deep: 0.6 },
  jump: { rise: [[-1.2, 0], [-1, 0.2], [0.7, 1.4], [2.4, 2.1], [4, 2.4], [5.7, 3.4], [7.4, 3.8], [8, 3.8]], to: [14.1, 3.8] },
  lineAfter: 3,
};
/** one group for all of it, as World Art finds it: slabs and platform are 'bridge-span', the pillar is 'bridge-pillar', the broken edges are 'bridge-crumble', all stone */
export const STONE_GROUP = 9640;
/** the crossings' ids: west by way of the platform, then east */
export const STONE_CROSSINGS = { west: [11, 12], east: [13, 14] } as const;
const THICK = 0.6;
/** of each slab on its bank */
const ON_BANK = 1.5;
/** across, and into the bed */
const PILLAR = { width: 1.5, sunk: 0.5 };
/** the sheet inside the platform: this far under its top, its depth, and in from its sides */
const NO_RETURN = { under: 0.04, deep: 0.2, inset: 0.05, tag: 'no-return' };

export interface BuiltStoneBridge {
  /** each slab along x, from its bank to its end over the gorge */
  east: { bank: number; end: number };
  west: { bank: number; end: number };
  platform: { solid: number; box: Box3 };
  pillar: { solid: number; box: Box3 };
  rims: { west: number; east: number };
  /** of the slabs */
  top: number;
  /** all of its solids */
  solids: number[];
  /** how far the slabs stand over the ground just behind them */
  steps: { west: number; east: number };
}
export const STONE_BRIDGE_OF = new WeakMap<Level, BuiltStoneBridge>();

/** `rims.east`: the gorge's east rim at the bridge's rows; the west one is found from it. */
export function addStoneBridge(level: Level, rims: { east: number }, b: StoneBridge = STONE_BRIDGE, rec?: StretchRecord): BuiltStoneBridge {
  const t = new Heightfield(level.terrain);
  const cs = level.terrain.cellSize;
  const mm = (v: number) => Math.round(v * 1000) / 1000;
  const z0 = b.z - b.width / 2;
  const z1 = b.z + b.width / 2;
  // (the west rim: from the east one across the cut, the first column of ground as high as the east bank less a step, all the
  //  slab's width; its face is the cell beyond it)
  const near = t.height(rims.east, b.z);
  let rim = rims.east - 2 * cs;
  while (![z0, b.z, z1].every((z) => t.height(rim, z) > near - 0.3)) if ((rim -= cs) < rims.east - 60) throw new Error('the stone bridge: no far side within 60 m');
  const east = { bank: rims.east + ON_BANK, end: rims.east - b.reach };
  const west = { bank: rim - ON_BANK, end: rim + b.reach };
  const p1 = mm(east.end - b.gap);
  const p0 = mm(p1 - b.platform.length);
  if (Math.abs(p0 - west.end - b.gap) > 0.01) throw new Error(`the stone bridge: ${rims.east - rim} m from rim to rim leave a second gap of ${(p0 - west.end).toFixed(2)} m, not ${b.gap}`);
  const high = (x0: number, x1: number) => {
    let h = -Infinity;
    for (let x = x0; x <= x1 + 1e-6; x += 0.25) for (let z = z0; z <= z1 + 1e-6; z += 0.25) h = Math.max(h, t.height(x, z));
    return h;
  };
  const top = mm(Math.max(high(west.bank, rim), high(rims.east, east.bank)) + 0.02);
  let id = level.solids.reduce((m, s) => Math.max(m, s.id), 0) + 1;
  const solids: number[] = [];
  const add = (box: Box3, more: Partial<Solid>) => {
    level.solids.push({ leg: 4, id, box, material: 'stone', group: STONE_GROUP, ...more });
    listAdded(rec, id);
    solids.push(id);
    return { solid: id++, box };
  };
  const slab = (x0: number, x1: number, y: number) => add({ min: { x: x0, y: mm(y - THICK), z: z0 }, max: { x: x1, y, z: z1 } }, { tag: 'bridge-span' });
  slab(west.bank, west.end, top);
  slab(east.end, east.bank, top);
  const deck = mm(top + b.platform.up);
  const platform = slab(p0, p1, deck);
  const mid = (p0 + p1) / 2;
  const half = PILLAR.width / 2;
  const phys = new PhysicsWorld(level);
  if (!phys.waterAt(mid, b.z)) throw new Error(`the stone bridge: no river under its platform at x ${mid}`);
  let bed = Infinity;
  for (const x of [mid - half, mid, mid + half]) for (const z of [b.z - half, b.z, b.z + half]) bed = Math.min(bed, t.height(x, z));
  const pillar = add({ min: { x: mid - half, y: mm(bed - PILLAR.sunk), z: b.z - half }, max: { x: mid + half, y: platform.box.min.y, z: b.z + half } }, { tag: 'bridge-pillar', slideTop: true });

  const K = b.crumble;
  const crumble = (edge: number, dir: 1 | -1, y: number) =>
    add({ min: { x: mm(Math.min(edge, edge + dir * K.out)), y: mm(y - K.under - K.deep), z: z0 }, max: { x: mm(Math.max(edge, edge + dir * K.out)), y: mm(y - K.under), z: z1 } }, { tag: 'bridge-crumble', slideTop: true });
  crumble(west.end, 1, top);
  crumble(p0, -1, deck);
  crumble(p1, 1, deck);
  crumble(east.end, -1, top);

  const N = NO_RETURN;
  const zone = level.zones.reduce((m, q) => Math.max(m, q.id), 0) + 1;
  if (rec) (rec.replaced ??= []).push({ kind: 'zone', id: zone, by: BY, added: true });
  level.zones.push({ leg: 4, id: zone, kind: 'deepWater', tag: N.tag, box: { min: { x: p0 + N.inset, y: mm(deck - N.under - N.deep), z: z0 + N.inset }, max: { x: p1 - N.inset, y: mm(deck - N.under), z: z1 - N.inset } } });
  // (what grew where the slabs stand goes)
  const on = (p: { x: number; z: number }) => p.z > z0 - 1 && p.z < z1 + 1 && ((p.x > west.bank - 1 && p.x < west.end + 1) || (p.x > east.end - 1 && p.x < east.bank + 1));
  clearUnder(level, on, rec);

  // THE FOUR JUMPS
  const ground = (x0: number, x1: number, y: number): Box3 => ({ min: { x: x0, y: y - 0.5, z: z0 }, max: { x: x1, y: y + 3, z: z1 } });
  const places = { east: ground(east.end, east.bank, top), platform: ground(p0, p1, deck), west: ground(west.bank, west.end, top) };
  const jump = (n: number, chain: number, from: keyof typeof places, onto: keyof typeof places, edge: number, dir: 1 | -1): Crossing => {
    const y = from === 'platform' ? deck : top;
    const at = ([d, up]: readonly [number, number]) => ({ x: mm(edge + d * dir), y: mm(y + up), z: b.z });
    const rise = b.jump.rise.map(at);
    return { id: n, power: 'phase', near: places[from], landing: places[onto], rise, step: { from: { ...rise[rise.length - 1] }, to: at(b.jump.to) }, lipY: onto === 'platform' ? deck : top, chain, lineAfter: b.lineAfter };
  };
  const C = STONE_CROSSINGS;
  (level.crossings ??= []).push(
    jump(C.west[0], 1, 'east', 'platform', east.end, -1),
    jump(C.west[1], 1, 'platform', 'west', p0, -1),
    jump(C.east[0], 2, 'west', 'platform', west.end, 1),
    jump(C.east[1], 2, 'platform', 'east', p1, 1),
  );
  const built: BuiltStoneBridge = { east, west, platform, pillar, rims: { west: rim, east: rims.east }, top, solids, steps: { west: top - t.height(west.bank - 0.3, b.z), east: top - t.height(east.bank + 0.3, b.z) } };
  STONE_BRIDGE_OF.set(level, built);
  return built;
}
