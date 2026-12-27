// THE TEMPLE GARDEN's BUILDING BLOCKS: the arched bridge, the cover rocks, the stones at the water and the lanterns as solids; the bamboo and the paths as
// places, for the drawing. (The trees, the set rocks and the small ways over the water are `gardenLayouts.ts`'s.) Every place comes from `gardenPlan.ts` and is read
// when the garden is built, never while the modules load: a thing moves by its own line there. What a thing looks like hangs on its number in its list, not on its
// place, so moving one changes nothing else.
//
// Part of `buildTempleCourt`; the two files import each other, so nothing of templeCourt.ts may be read here while the module loads.
import type { Decor, Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { DECOR_SIZE } from '../../metrics';
import { GARDEN_PLAN, type P2 } from './gardenPlan';
import { MAINS, mid, moveDecor, r3, removeSolids, type Site } from './templeCourt';

/** (the order the drawing gets them in, and the groves are counted in) */
import { GARDEN_PARTS, gardenBamboo, gardenPaths, type GardenCane, type GardenPath, type Season } from './gardenPartsData';
export { GARDEN_PARTS, gardenBamboo, gardenPaths, type GardenCane, type GardenPath, type Season };
export const GARDEN_DECOR_OF = new WeakMap<Level, Set<number>>();

const of = <T>(list: readonly T[], i: number): T => list[i % list.length];

// ---------------------------------------------------------------------------------------------- the bridge
/** One slab per plank, so he walks through under it over the ice; only the ends, over the shore, go down into the bank. */
function bridge(S: Site): void {
  const { b } = S, B = GARDEN_PLAN.bridge, K = GARDEN_PARTS.bridge, floor = GARDEN_PLAN.floor, arch = B.crown - K.lip;
  // (a parabola is steepest at its ends: `half` planks on each side of the middle one keep the first rise within the riser)
  let half = 1;
  while ((arch * (2 * half - 1)) / half ** 2 > K.riser) half++;
  const n = 2 * half + 1, long = (B.z1 - B.z0) / n;
  for (let i = 0; i < n; i++) {
    const z0 = r3(B.z0 + long * i), z1 = i === n - 1 ? B.z1 : r3(B.z0 + long * (i + 1));
    const top = r3(floor + K.lip + arch * (1 - ((i - half) / half) ** 2)), under = r3(top - K.thick), rail = r3(top + K.rail.high);
    b.solid(box3(B.x0, under > floor ? under : r3(b.low(B.x0, z0, B.x1, z1) - 0.6), z0, B.x1, top, z1), 'wood', 'garden-bridge');
    b.solid(box3(B.x0, top, z0, r3(B.x0 + K.rail.wide), rail, z1), 'wood', 'garden-bridge-rail', { slideTop: true });
    b.solid(box3(r3(B.x1 - K.rail.wide), top, z0, B.x1, rail, z1), 'wood', 'garden-bridge-rail', { slideTop: true });
  }
  // Natural stone abutment piers under the two low wedges: one rounded stone at each end across the bridge's width (x 3..7), tucked
  // strictly under the deck (top = floor + 0.28, below plank i=3/27's underside at 68.29). Their curved noses close the low headroom
  // wedge before z 867.81 / 878.69 and deflect a runner smoothly out to either side while leaving 7.5 m of open ice (z 869.5..877.0).
  const d = B.x1 - B.x0;
  for (const [z0, z1] of [[r3(869.5 - d), 869.5], [877.0, r3(877.0 + d)]] as const) {
    b.solid(box3(B.x0, r3(b.low(B.x0, z0, B.x1, z1) - 0.6), z0, B.x1, r3(floor + 0.28), z1), 'rock', 'outcrop', { shape: 'cylinder' });
  }
}

// ---------------------------------------------------------------------------------------------- the rocks and the stones
/** a box round (x, z), `long` along x, or along z when `turned`; `du` and `dv`: its middle off that place, along and across. `high` over the LOWEST ground
 *  under it: on a bank the side toward the water is the one he has to step up */
function boulder(S: Site, [x, z]: P2, turned: boolean, du: number, dv: number, long: number, deep: number, high: number, tag: string): Solid {
  const [cx, cz, hx, hz] = turned ? [x + dv, z + du, deep / 2, long / 2] : [x + du, z + dv, long / 2, deep / 2];
  const x0 = r3(cx - hx), x1 = r3(cx + hx), z0 = r3(cz - hz), z1 = r3(cz + hz);
  const low = S.b.low(x0, z0, x1, z1);
  return S.b.solid(box3(x0, r3(low - 0.6), z0, x1, r3(low + high), z1), 'rock', tag);
}

function rocks(S: Site): void {
  const R = GARDEN_PARTS.rock, tag = 'garden-rock';
  GARDEN_PLAN.rocks.forEach((at, i) => {
    const turned = i % 3 === 1;
    boulder(S, at, turned, 0, of(R.off, i), R.long, R.body, R.high, tag).slideTop = true;
    boulder(S, at, turned, of(R.arm, i), 0, R.across, R.deep, R.high, tag).slideTop = true;
  });
}

function stones(S: Site): void {
  const K = GARDEN_PARTS.stone;
  GARDEN_PLAN.stones.forEach((at, i) => boulder(S, at, i % 2 === 1, 0, 0, K.long, K.deep, K.high, 'garden-stone'));
}

/** autumn's stone platform for two of its archers (`GARDEN_PLAN.bowStand`), solid down into the ground */
function bowStand({ b }: Site): void {
  const { x0, z0, x1, z1, high } = GARDEN_PLAN.bowStand;
  b.clearAround(x0, z0, x1, z1, 1, 1);
  b.solid(box3(x0, r3(GARDEN_PLAN.floor - 0.6), z0, x1, r3(GARDEN_PLAN.floor + high), z1), 'stone', 'court-platform');
}

// ---------------------------------------------------------------------------------------------- the lanterns
/** Is it inside the garden's outer walls? Its south-west corner is not: the audience hall stands there, and what is the hall's stays. */
const inGarden = (x: number, z: number): boolean => {
  const { bounds: B, hallCorner: H } = GARDEN_PLAN;
  return x > B.x0 && x < B.x1 && z > B.z0 && z < B.z1 && !(x < H.x && z < H.z);
};

/** The game's stone lantern as the tea house has it (leg3.ts): a round column of the drawn size. The first is main's own record, moved. */
function lanterns(S: Site, drawn: Set<number>): void {
  const { b, level } = S, M = MAINS.lantern, size = DECOR_SIZE.stoneLantern, r = size.w / 2;
  GARDEN_PLAN.lanterns.forEach(([x, z], i) => {
    const y = r3(b.ph.terrainHeight(x, z));
    b.solid(box3(r3(x - r), r3(y - 0.6), r3(z - r), r3(x + r), r3(y + size.h), r3(z + r)), 'stone', 'garden-lantern', { shape: 'cylinder', slideTop: true });
    if (i === 0) moveDecor(S, 'lantern', { x, y, z });
    else b.addDecor({ ...M, leg: 4, pos: { x, y, z }, seed: M.seed + i, tag: 'garden-lantern' });
    keep(level, drawn, M.kind, x, z);
  });
  // (main's others go: every lantern of the garden is in the plan)
  b.removeDecor((d) => d.kind === M.kind && d.tag === M.tag && !drawn.has(d.id) && inGarden(d.pos.x, d.pos.z));
}

/** remembers the record that stands at a place */
function keep(level: Level, drawn: Set<number>, kind: Decor['kind'], x: number, z: number): void {
  for (const d of level.decor) if (d.kind === kind && Math.hypot(d.pos.x - x, d.pos.z - z) < 0.01) drawn.add(d.id);
}

// ---------------------------------------------------------------------------------------------- the build
const OLD_PLANTS: ReadonlySet<Decor['kind']> = new Set<Decor['kind']>(['grass', 'reeds', 'bamboo']);
/** What grew or lay there before goes first, all of it. */
function clearGround(S: Site): void {
  const { b } = S, P = GARDEN_PLAN, R = GARDEN_PARTS.rock.long / 2, M = MAINS.cherry;
  // (main's snow cherry with its column: the garden's trees are all its own)
  const its = (x: number, z: number) => Math.hypot(x - M.pos.x, z - M.pos.z) < 0.05;
  removeSolids(S, (s) => s.tag === 'trunk' && its(mid(s.box).x, mid(s.box).z));
  b.removeDecor((d) => d.kind === M.kind && d.tag === M.tag && its(d.pos.x, d.pos.z));
  // (every plant of the old ward's, wherever it stands: snowy grass and canes on summer's moss are none of the garden's. A cane's solid goes with it)
  const old = S.level.decor.filter((d) => OLD_PLANTS.has(d.kind) && inGarden(d.pos.x, d.pos.z));
  removeSolids(S, (s) => !b.added.includes(s) && old.some((d) => d.kind === 'bamboo' && Math.hypot(mid(s.box).x - d.pos.x, mid(s.box).z - d.pos.z) < 0.05));
  b.removeDecor((d) => old.includes(d));
  b.clearAround(P.bridge.x0, P.bridge.z0, P.bridge.x1, P.bridge.z1, 1.5, 1.5);
  for (const [x, z] of P.rocks) b.clearAround(x - R, z - R, x + R, z + R, 1.5, 1.5);
  for (const [x, z] of [...P.stones, ...P.lanterns]) b.clearAround(x - 0.5, z - 0.5, x + 0.5, z + 0.5, 1.5, 1.5);
}

export function gardenParts(S: Site): void {
  const drawn = new Set<number>();
  GARDEN_DECOR_OF.set(S.level, drawn);
  clearGround(S);
  bridge(S);
  rocks(S);
  stones(S);
  lanterns(S, drawn);
  bowStand(S);
}

// ---------------------------------------------------------------------------------------------- drawn only
