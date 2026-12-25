// THE RIVER BETWEEN SPRING AND SUMMER (`GARDEN_PLAN.border`): the small arched bridge, the fallen trunk, the two rows of stepping stones, and the rocks of the waterfall it
// comes from. Plain stone and wood: the artists draw over them by their tags. Every place comes from `gardenPlan.ts` and is read when the garden is built, never while the
// modules load.
//
// Part of `buildTempleCourt`, called from there; the two files import each other, so nothing of templeCourt.ts may be read here while the module loads.
//
// THE BED AND THE WATER ARE NOT MADE HERE: palaceGround.ts cuts the one and lays the other, as it does for the older stream. The seal is only drawn: the lawn there stays bare.
import { box3 } from '../../../core/math';
import { GARDEN_LAYOUTS } from './gardenLayouts';
import { GARDEN_PARTS } from './gardenParts';
import { GARDEN_PLAN } from './gardenPlan';
import { r3, type Site } from './templeCourt';

/** What the plan leaves to the building. */
export const BORDER_PARTS = {
  tag: { bridge: 'border-bridge', rail: 'border-bridge-rail', trunk: 'border-trunk', /** the older crossing's: one drawing for both */ stone: 'garden-step-stone', cascade: 'border-cascade' },
  /** low, so that the camera sees him over it, but over the 0.4 m he steps up: it keeps his feet on the planks. It stands BESIDE them: on them it would leave less than the 3 m
   *  everybody needs to get round */
  rail: { wide: 0.2, high: 0.5 },
  /** so many boxes in a row. `thick`: thin enough that its underside clears the water, only the two ends go down into the banks */
  trunk: { pieces: 10, thick: 0.4 },
  /** `wide`: across the way, stone by stone. The gaps between them are the older crossing's */
  step: { wide: [1, 0.9, 1.1, 0.95, 1.05] },
  cascade: {
    /** the upright face the water falls down. A top that sheds may be 1.5 m deep at most */
    face: { deep: 1.4, wide: 2.8 },
    /** THE LOWER ROCKS on its two sides, `z0` south and `z1` north: one beside it at the wall, one before that, toward the river. `high`: parts of the face's height. `inset`: how far each stays inside
     *  the plan's rect. In the north that leaves him a whole metre to the wall's pier (z 865) and to the cherry at (109.9, 865.8), so that he is never wedged there */
    sides: {
      z0: { beside: { high: 0.45, inset: 0 }, before: { high: 0.2, inset: 0 } },
      z1: { beside: { high: 0.35, inset: 0.5 }, before: { high: 0.15, inset: 0.15 } },
    },
  },
} as const;

/** The red bridge's planks (`gardenParts.ts`), smaller: one slab each, only the ends go down into the bank, the water under it stays free. */
function bridge({ b }: Site): void {
  const { bridge: B } = GARDEN_PLAN.border, { riser, lip, thick } = GARDEN_PARTS.bridge, { rail: R, tag: T } = BORDER_PARTS, floor = GARDEN_PLAN.floor, arch = B.crown - lip;
  b.clearAround(B.x0 - R.wide, B.z0, B.x1 + R.wide, B.z1, 1.5, 1.5);
  // (a parabola is steepest at its ends: `half` planks on each side of the middle one keep the first rise within the riser)
  let half = 1;
  while ((arch * (2 * half - 1)) / half ** 2 > riser) half++;
  const n = 2 * half + 1, long = (B.z1 - B.z0) / n;
  for (let i = 0; i < n; i++) {
    const z0 = r3(B.z0 + long * i), z1 = i === n - 1 ? B.z1 : r3(B.z0 + long * (i + 1));
    const top = r3(floor + lip + arch * (1 - ((i - half) / half) ** 2)), under = r3(top - thick), high = r3(top + R.high);
    b.solid(box3(B.x0, under > floor ? under : r3(b.low(B.x0, z0, B.x1, z1) - 0.6), z0, B.x1, top, z1), 'wood', T.bridge);
    // (no rail at the end planks: whoever comes from the side steps on there too)
    if (i === 0 || i === n - 1) continue;
    b.solid(box3(r3(B.x0 - R.wide), under, z0, B.x0, high, z1), 'wood', T.rail, { slideTop: true });
    b.solid(box3(B.x1, under, z0, r3(B.x1 + R.wide), high, z1), 'wood', T.rail, { slideTop: true });
  }
}

/** THE FALLEN TRUNK, a second way across: solids lie along x and z, the trunk does not, so each box stands a little beside the one before it. It runs more along z than along x. */
function trunk({ b }: Site): void {
  const { from, to, wide, up } = GARDEN_PLAN.border.trunk, { pieces: n, thick } = BORDER_PARTS.trunk, top = r3(GARDEN_PLAN.floor + up);
  const dx = to[0] - from[0], dz = to[1] - from[1];
  // (measured along x a slanting trunk is wider than across itself)
  const across = ((wide / 2) * Math.hypot(dx, dz)) / Math.abs(dz);
  b.clearAround(Math.min(from[0], to[0]) - across, Math.min(from[1], to[1]), Math.max(from[0], to[0]) + across, Math.max(from[1], to[1]), 1.5, 1.5);
  for (let i = 0; i < n; i++) {
    const za = r3(from[1] + (dz * i) / n), zb = r3(from[1] + (dz * (i + 1)) / n), z0 = Math.min(za, zb), z1 = Math.max(za, zb), x = from[0] + (dx * (i + 0.5)) / n;
    const x0 = r3(x - across), x1 = r3(x + across), end = i === 0 || i === n - 1;
    b.solid(box3(x0, end ? r3(b.low(x0, z0, x1, z1) - 0.6) : r3(top - thick), z0, x1, top, z1), 'wood', BORDER_PARTS.tag.trunk);
  }
}

/** Two rows of stones along z, built as the older one along x (`steppingStones`, gardenLayouts.ts): the first and the last lie on the banks, the plan's two ends in their middles. */
function crossings({ b }: Site): void {
  const K = GARDEN_LAYOUTS.step, wides = BORDER_PARTS.step.wide;
  // (a bank never counts as lower than the garden's floor: it is cut soft, and an end on its slope would take the last stone down with it)
  const bank = (x: number, z: number) => Math.max(b.ph.terrainHeight(x, z), GARDEN_PLAN.floor);
  for (const { from, to, stones } of GARDEN_PLAN.border.crossings) {
    b.clearAround(Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.max(from[0], to[0]), Math.max(from[1], to[1]), 1.5, 1.5);
    const apart = (to[1] - from[1]) / (stones - 1), half = (Math.abs(apart) - K.gap) / 2, g0 = bank(...from), g1 = bank(...to);
    for (let i = 0; i < stones; i++) {
      const t = i / (stones - 1), x = from[0] + (to[0] - from[0]) * t + K.off[i % K.off.length], z = from[1] + apart * i, wide = wides[i % wides.length] / 2;
      const [x0, z0, x1, z1] = [r3(x - wide), r3(z - half), r3(x + wide), r3(z + half)];
      b.solid(box3(x0, r3(b.low(x0, z0, x1, z1) - 0.6), z0, x1, r3(g0 + (g1 - g0) * t + K.lip), z1), 'rock', BORDER_PARTS.tag.stone);
    }
  }
}

/** THE WATERFALL's ROCKS: an upright face against the outer wall, right behind the river's first point, lower rocks on both sides of it. He may stand on those; the face's top sheds
 *  him, or he would be a step nearer to the wall's top. */
function cascade({ b }: Site): void {
  const { x0, z0, x1, z1, high } = GARDEN_PLAN.border.cascade, { face, sides } = BORDER_PARTS.cascade, mid = (z0 + z1) / 2, f0 = r3(mid - face.wide / 2), f1 = r3(mid + face.wide / 2), front = r3(x1 - face.deep);
  b.clearAround(x0, z0, x1, z1, 1.5, 1.5);
  const rock = (a0: number, c0: number, a1: number, c1: number, part: number, sheds = false) =>
    b.solid(box3(a0, r3(b.low(a0, c0, a1, c1) - 0.6), c0, a1, r3(GARDEN_PLAN.floor + high * part), c1), 'stone', BORDER_PARTS.tag.cascade, sheds ? { slideTop: true } : {});
  rock(front, f0, x1, f1, 1, true);
  rock(front, r3(z0 + sides.z0.beside.inset), x1, f0, sides.z0.beside.high);
  rock(x0, r3(z0 + sides.z0.before.inset), front, f0, sides.z0.before.high);
  rock(front, f1, x1, r3(z1 - sides.z1.beside.inset), sides.z1.beside.high);
  rock(x0, f1, front, r3(z1 - sides.z1.before.inset), sides.z1.before.high);
}

export function gardenBorder(S: Site): void {
  bridge(S);
  trunk(S);
  crossings(S);
  cascade(S);
}
