// THE BIGGER TEMPLE GARDEN's OWN PIECES: a tree of its kind on every place, winter's set rocks in the raked gravel, spring's little bridge and summer's
// stepping stones. Every place and size of the plan is read from `gardenBig.ts` when the garden is built, never while the modules load: a thing moves by its
// own line there. NOTHING CALLS `gardenLayouts` YET; it is built like `gardenParts.ts`.
//
// `bigTrees` and `rakedGravel` are for the drawing too: the solids are made from the same lists, so what he sees and what he runs into are one.
import type { DecorKind } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { trunkBaseRadius } from '../../trunks';
import { GARDEN_BIG, type GardenKind } from './gardenBig';
import { GARDEN_PARTS, type Season } from './gardenParts';
import type { P2, Rect } from './gardenPlan';
import { r3, type Site } from './templeCourt';

/** (the order the drawing gets the trees in, as in `gardenParts.ts`) */
const SEASONS = ['summer', 'autumn', 'spring', 'winter'] as const satisfies readonly Season[];

/** What the plan leaves to the building. */
export const GARDEN_LAYOUTS = {
  /** `turn`: from one tree of a list to the next, so that no two neighbours show the same side */
  tree: { turn: 2.4 },
  /** Each rock's size along x and z and its height, in the plan's order. The highest of a group is its main stone. The sizes keep the gaps in a group under
   *  half a metre or over a whole one: nobody gets stuck between two stones */
  setRocks: [
    [[1.4, 1.1, 1.1], [1.3, 0.8, 0.55], [1.2, 0.8, 0.75]],
    [[1.3, 0.9, 0.9], [1.1, 0.8, 0.5]],
    [[1, 1.4, 0.7], [1.4, 0.9, 1.2], [1.4, 1.4, 0.5]],
    [[0.9, 1.3, 0.65], [1.6, 1.1, 1.15], [1.1, 1.3, 0.5], [1, 1, 0.8]],
    [[1, 1, 0.6], [1.4, 0.8, 0.5], [1.4, 1.2, 1]],
  ] as readonly (readonly (readonly [long: number, deep: number, high: number])[])[],
  /** the outline dips up to `uneven` of its radius into the plan's oval, never out of it */
  gravel: { points: 72, uneven: 0.04 },
  /** `plank`: about so long each. `lip`: the ends lie this much over the bank, so that ground and wood are not drawn in one plane. `thick`: more than a
   *  riser, so that no daylight shows between two planks */
  bridge: { plank: 0.5, lip: 0.02, thick: 0.1 },
  /** `gap`: under half his body's width, so one stone always bears him. `deep`: across the way, stone by stone; `off`: each one's middle beside the line */
  step: { gap: 0.3, lip: 0.02, deep: [0.9, 0.8, 1, 0.85, 0.95], off: [0.04, -0.06, 0.03, 0.07, -0.05] },
} as const;

const of = <T>(list: readonly T[], i: number): T => list[i % list.length];

// ---------------------------------------------------------------------------------------------- the trees
/** A trunk is either as thick as `trunks.ts` makes a tree of this decor kind (`times`: its scale against the others'), or `r` m */
type Trunk = { like: DecorKind; times?: number } | { r: number };
const TRUNKS: Record<GardenKind, Trunk> = {
  summerWood: { like: 'maple' },
  summer: { like: 'maple' },
  cedar: { like: 'pine' },
  red: { like: 'maple' },
  gold: { like: 'maple' },
  cherry: { like: 'blossom' },
  pine: { like: 'pine' },
  giantPine: { like: 'pine', times: 1.3 }, // (the drawing takes a giant pine from 11 m on, a pine is 8.6 m at scale 1)
  // the maze's two cherries stand on thicker trunks than `trunks.ts` gives: its own rule (`trunkRadius` in sakuraMaze.ts, not exported) at scale 1, the middle seed
  trail: { r: 0.416 },
  wall: { r: 0.517 },
  // kinds that stand nowhere in the journey yet, or only much bigger
  bare: { r: 0.15 }, // thin: without leaves a thick stem looks like a post
  ginkgo: { r: 0.17 }, // thin: a slim, upright tree
  weeping: { r: 0.32 }, // as the thickest ordinary trunks: it carries a crown that leans to one side
  den: { r: 0.7 }, // thick: the den's old maple is 1.5; here its top has to stay narrow enough to shed him
  great: { r: 0.6 }, // thick: the widest cherry of the garden, over the maze's
  elder: { r: 0.55 }, // thick: old wood, and nothing else shows its age in winter
};

export interface BigTree {
  season: Season;
  kind: GardenKind;
  x: number;
  z: number;
  /** its crown, in m, whatever `scale` says */
  width: number;
  /** its trunk's, and how tall it is beside the others of its kind */
  scale: number;
  seed: number;
  /** a weeping cherry's front (+z of its own) is the side it leans to */
  yaw: number;
}

/** THE TREES, season by season in the plan's order. Scale, seed and turn hang on a tree's number in its list, so moving one changes nothing else. */
export function bigTrees(): BigTree[] {
  const T = GARDEN_PARTS.tree, to = GARDEN_BIG.weepingLeans;
  return SEASONS.flatMap((season, s) => {
    const K: { scales: readonly number[]; seed: number } = T[season];
    return GARDEN_BIG.trees[season].map(([x, z, kind], i) => ({
      season, kind, x, z,
      width: GARDEN_BIG.kindWide[kind],
      scale: of(K.scales, i),
      seed: K.seed + T.seedStep * i,
      yaw: r3(kind === 'weeping' ? Math.atan2(to[0] - x, to[1] - z) : (s + i * GARDEN_LAYOUTS.tree.turn) % (2 * Math.PI)),
    }));
  });
}

/** a tree's solid column, half its thickness in m */
export function bigTrunkRadius({ kind, scale, seed }: Pick<BigTree, 'kind' | 'scale' | 'seed'>): number {
  const T = TRUNKS[kind];
  return 'r' in T ? T.r : trunkBaseRadius(T.like, scale * (T.times ?? 1), seed)!;
}

/** Solid is only the lowest `trunk` m, a round column whose top sheds him. NO DRAWN RECORD: the drawing sets the whole tree on each of these solids, and a
 *  record would give it a second one. */
function trees({ b }: Site): void {
  for (const t of bigTrees()) {
    const { x, z } = t, r = bigTrunkRadius(t), y = r3(b.ph.terrainHeight(x, z));
    b.solid(box3(r3(x - r), r3(y - 0.6), r3(z - r), r3(x + r), r3(y + GARDEN_BIG.trunk), r3(z + r)), 'wood', GARDEN_PARTS.tree.tag + t.season, { shape: 'cylinder', slideTop: true, cameraTag: 'fades' }); // (the camera looks past it, as past every slim trunk)
  }
}

// ---------------------------------------------------------------------------------------------- winter's gravel and its rocks
export interface SetRock extends Rect { /** the rocks of one group share it */ group: number; /** over the gravel */ high: number }
export interface RakedGravel { /** the last point is the first again */ outline: P2[]; rocks: SetRock[] }

/** THE RAKED GRAVEL for the drawing: its edge, and what the rake goes round. */
export function rakedGravel(): RakedGravel {
  const { x0, z0, x1, z1 } = GARDEN_BIG.gravel, { points, uneven } = GARDEN_LAYOUTS.gravel;
  const outline = Array.from({ length: points }, (_, k): P2 => {
    // (whole waves only, so that the end meets the beginning)
    const a = (2 * Math.PI * k) / points, wave = (Math.sin(3 * a + 0.7) + 0.6 * Math.sin(5 * a + 2.1)) / 1.6, f = 1 - (uneven * (1 + wave)) / 2;
    return [r3((x0 + x1) / 2 + ((x1 - x0) / 2) * f * Math.sin(a)), r3((z0 + z1) / 2 + ((z1 - z0) / 2) * f * Math.cos(a))];
  });
  const rocks = GARDEN_BIG.setRocks.flatMap((places, group) => places.map(([x, z], i): SetRock => {
    const [long, deep, high] = of(of(GARDEN_LAYOUTS.setRocks, group), i);
    return { group, high, x0: r3(x - long / 2), z0: r3(z - deep / 2), x1: r3(x + long / 2), z1: r3(z + deep / 2) };
  }));
  return { outline: [...outline, outline[0]], rocks };
}

function setRocks({ b }: Site): void {
  for (const { x0, z0, x1, z1, high } of rakedGravel().rocks) {
    const low = b.low(x0, z0, x1, z1);
    b.solid(box3(x0, r3(low - 0.6), z0, x1, r3(low + high), z1), 'rock', 'garden-set-rock');
  }
}

// ---------------------------------------------------------------------------------------------- the two ways over the water
/** How high the two banks count for what lies on them: never under the garden's floor. The banks are cut soft, and an end that stood on their slope took the last
 *  stone under the water with it. */
const banks = ({ b }: Site, from: P2, to: P2): [number, number] => [Math.max(b.ph.terrainHeight(...from), GARDEN_BIG.floor), Math.max(b.ph.terrainHeight(...to), GARDEN_BIG.floor)];

/** One slab per plank, each a little beside the one before it: solids lie along x and z, the bridge does not. The water under it stays free; only the ends go
 *  down into the bank. It runs more along x than along z. */
function littleBridge(S: Site): void {
  const { b } = S, { from, to, wide, crown } = GARDEN_BIG.littleBridge, K = GARDEN_LAYOUTS.bridge;
  const dx = to[0] - from[0], dz = to[1] - from[1], long = Math.hypot(dx, dz), [g0, g1] = banks(S, from, to);
  // (an odd number: one plank is the crown. Measured along z a slanting bridge is wider than across itself)
  const half = Math.round(long / K.plank / 2), n = 2 * half + 1, across = ((wide / 2) * long) / Math.abs(dx);
  for (let i = 0; i < n; i++) {
    const xa = r3(from[0] + (dx * i) / n), xb = r3(from[0] + (dx * (i + 1)) / n), t = (i + 0.5) / n, z = from[1] + dz * t;
    const x0 = Math.min(xa, xb), x1 = Math.max(xa, xb), z0 = r3(z - across), z1 = r3(z + across), ground = g0 + (g1 - g0) * t;
    const top = r3(ground + K.lip + (crown - K.lip) * (1 - ((i - half) / half) ** 2)), under = r3(top - K.thick);
    // (only the two ends go down into the banks: all between them leaves the water free)
    b.solid(box3(x0, i > 0 && i < n - 1 ? under : r3(b.low(x0, z0, x1, z1) - 0.6), z0, x1, top, z1), 'wood', 'garden-little-bridge');
  }
}

/** The first and the last stone lie on the banks, the plan's two ends in their middles. The way runs along x. */
function steppingStones(S: Site): void {
  const { b } = S, { from, to, stones } = GARDEN_BIG.stream.crossing, K = GARDEN_LAYOUTS.step, [g0, g1] = banks(S, from, to);
  const apart = (to[0] - from[0]) / (stones - 1), half = (Math.abs(apart) - K.gap) / 2;
  for (let i = 0; i < stones; i++) {
    const t = i / (stones - 1), x = from[0] + apart * i, z = from[1] + (to[1] - from[1]) * t + of(K.off, i), deep = of(K.deep, i) / 2;
    const [x0, z0, x1, z1] = [r3(x - half), r3(z - deep), r3(x + half), r3(z + deep)];
    b.solid(box3(x0, r3(b.low(x0, z0, x1, z1) - 0.6), z0, x1, r3(g0 + (g1 - g0) * t + K.lip), z1), 'rock', 'garden-step-stone');
  }
}

// ---------------------------------------------------------------------------------------------- the build
/** The journey's own trees and rocks go first, wherever a piece will stand. */
function clearGround({ b }: Site): void {
  const { littleBridge: B, stream: { crossing: C } } = GARDEN_BIG;
  const clear = (x0: number, z0: number, x1: number, z1: number) => b.clearAround(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), 1.5, 1.5);
  for (const { x, z } of bigTrees()) clear(x - 0.5, z - 0.5, x + 0.5, z + 0.5);
  for (const { x0, z0, x1, z1 } of rakedGravel().rocks) clear(x0, z0, x1, z1);
  for (const { from, to } of [B, C]) clear(from[0], from[1], to[0], to[1]);
}

export function gardenLayouts(S: Site): void {
  clearGround(S);
  trees(S);
  setRocks(S);
  littleBridge(S);
  steppingStones(S);
}
