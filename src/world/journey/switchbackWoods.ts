// THE WOODS ON THE STEPPED CLIFF ABOVE THE WAYSTATION's TOP SWITCHBACK (leg 3; the ground is `../switchbackCliff.ts`), so that the place is seen
// from the village to be another than the bare road below:
//  - THE STRIP (level at 51): autumn maples in loose groups, each on the wood's usual trunk column (no climb, no standing on it: `Solid.slideTop`);
//  - THE TWO LEDGES (60.3 to 65): four maples at the edge, DRAWN ONLY. Nobody gets up there, and only a tree without a column may be drawn leaning
//    (World Art's `fitTree`): each is of the crooked cut, turned so that its bend goes south, out over the face;
//  - THE FOOT, THE FACE AND THE EDGES of the rock: red scrub, bushes, ferns and mossy stones; and the verges of the two lower switchbacks. All drawn only.
//
// NO WAY UP: the only solids are the strip's trunks, off the foot of the face, and the cliff over them stays as high as it was (gate 9 stays shut).
// A post-stretch job (all of it lies south of every cut). The trunks bring ids of their own, below 0, and lie beside leg 3's other trunks in the list, not at its end: no other
// solid's id moves, and the palace's coping stays the last solid (as ./bridgePosts.ts). The plants take the next free decor ids.
// Without the stepped cliff (`SWITCHBACK_CLIFF_ON` off) there is no strip and no ledge: then only the verges are planted.
import type { Decor, Level, Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius, trunkVariantIndex } from '../trunks';

type XZ = readonly [number, number];
/** x, z, scale */
type Spot = readonly [number, number, number];
/** on or off (one feature: off, the journey is as before it) */
export const SWITCHBACK_WOODS_ON = { on: true };

export const SWITCHBACK_WOODS = {
  /** the first trunk's id; the others count down from it (the block is kept free to `lastId`; the pond's bridge ends at -2501) */
  firstId: -3200,
  lastId: -3249,
  /** the strip's level, and how far the ground under a trunk may be off it (m) */
  strip: { y: 51, flat: 0.25 },
  /** bark to any other solid, m (the gates' wood's rule: no slot that holds a body) */
  gap: 1.41,
  /** the maples of the strip, in four loose groups; the ambush's blades hide at (40, 430.5) and (48, 430.5) */
  trees: [
    [35.4, 435.0, 1.35], [38.2, 435.8, 1.5], [41.2, 434.9, 1.25],
    [44.2, 433.6, 1.3], [46.6, 435.8, 1.45],
    [51.8, 435.6, 1.4], [54.2, 433.5, 1.25], [55.7, 435.8, 1.5], [58.9, 434.9, 1.3],
    [62.2, 435.8, 1.45], [64.8, 434.7, 1.25],
  ] as readonly Spot[],
  /** the leaning maples of the west ledge and of the east one */
  leaning: [[38.6, 440.9, 1.6], [46, 442.6, 1.45], [56.8, 440.9, 1.55], [61.8, 440.9, 1.65]] as readonly Spot[],
  /** tufts at the foot of the face: each a red scrub, two ferns and a bush */
  foot: [[34.9, 437], [36.6, 437.1], [40, 437.1], [43.4, 436.9], [48.6, 437], [50.2, 436.9], [53.6, 437], [57.6, 437.1], [60.4, 437], [64, 437.1]] as readonly XZ[],
  /** hanging green on the face: each a scrub low, a fern and a bush higher up (the face stands at z 438 … 440, and 2 m deeper in the bay at x 44 … 48) */
  face: [[37.2, 438.5], [40.6, 438.6], [46.2, 440.5], [51, 438.4], [55.6, 438.5], [59.2, 438.6], [63, 438.5]] as readonly XZ[],
  /** ferns over the edges of both ledges */
  lip: [[36.6, 440.2], [40.2, 440.2], [44.8, 442.2], [47.4, 442.2], [55, 440.2], [58.8, 440.2], [60.4, 440.2], [64.2, 440.2]] as readonly XZ[],
  /** mossy stones at the foot */
  stones: [[39.2, 437.5, 0.5], [49.4, 437.4, 0.6], [52.4, 437.5, 0.45], [62.4, 437.5, 0.55]] as readonly Spot[],
  /** tufts on the verges of the two lower switchbacks; the third number: which way the road is not (+1 north, -1 south). Off the two runnable walls,
   *  the landing's fight ground (x 29 … 43) and the sight of the sentry by the first hairpin (26 m) */
  verges: [
    [47.4, 405, 1], [51.2, 405.1, 1], [55, 404.9, 1],
    [26, 409.4, -1], [47.2, 409.5, -1], [51.6, 409.7, -1], [55.4, 409.6, -1],
    [24.6, 418.4, 1], [48.6, 418.8, 1], [53.4, 418.9, 1],
  ] as readonly (readonly [number, number, 1 | -1])[],
  /** single low ferns by the first switchback, where tufts would hide the lower wall's banners */
  ferns: [[30.5, 404.2], [37.5, 404.2], [43.4, 404.2], [26, 398.3], [31.5, 398.3], [38, 398.1]] as readonly XZ[],
} as const;

export interface SwitchbackWoodsRecord {
  /** the trunks' ids, and by place the ids of what is drawn */
  trunks: number[];
  strip: number[];
  ledges: number[];
  rock: number[];
  verges: number[];
  /** strip trees left out: the ground there is not the strip's, or another solid stands too near */
  skipped: string[];
}
/** what was planted (for the tests) */
export const SWITCHBACK_WOODS_OF = new WeakMap<Level, SwitchbackWoodsRecord>();

const BY = 'the switchback woods';
const r3 = (v: number): number => Math.round(v * 1000) / 1000;
/** the first seed from `from` on that draws one of the wood's two maples (World Art's cultivar hash, as farBank.ts); `crooked`: on the trunk that bends most */
function mapleSeed(from: number, crooked: boolean): number {
  let s = from;
  while (((Math.imul(s ^ (s >>> 16), 0x45d9f3b) >>> 0) >>> 7) % 6 >= 2 || (crooked && trunkVariantIndex(s) !== 1)) s++;
  return s;
}

export const switchbackWoodsAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  if (!SWITCHBACK_WOODS_ON.on) return;
  const W = SWITCHBACK_WOODS;
  const hf = new Heightfield(level.terrain);
  const h = (x: number, z: number) => hf.height(x, z);
  const rng = new Rng(0x5b1c7);
  const out: SwitchbackWoodsRecord = { trunks: [], strip: [], ledges: [], rock: [], verges: [], skipped: [] };
  const replaced = stretch ? (stretch.replaced ??= []) : [];

  let id = 0;
  for (const d of level.decor) id = Math.max(id, d.id);
  for (const q of replaced) if (q.kind === 'decor') id = Math.max(id, Number(q.id));
  const plant = (to: number[], kind: Decor['kind'], x: number, z: number, scale: number, tag: string, o: { seed?: number; yaw?: number } = {}): void => {
    const yaw = o.yaw ?? rng.range(0, Math.PI * 2);
    const seed = o.seed ?? rng.int(1, 1 << 30);
    level.decor.push({ leg: 3, id: ++id, kind, pos: { x: r3(x), y: r3(h(x, z)), z: r3(z) }, yaw: r3(yaw), scale: r3(scale), seed, tag });
    to.push(id);
    replaced.push({ kind: 'decor', id, by: BY, added: true });
  };
  /** a red scrub, two ferns on the open side and a bush behind; `back`: +1 when the open side is south */
  const tuft = (to: number[], x: number, z: number, back: 1 | -1): void => {
    plant(to, 'maple', x, z, rng.range(0.5, 0.62), 'shrub');
    plant(to, 'grass', x - 0.9, z - 0.5 * back, rng.range(0.7, 0.85), 'fern');
    plant(to, 'grass', x + 0.8, z - 0.7 * back, rng.range(0.7, 0.85), 'fern');
    plant(to, 'grass', x + 0.5, z + 0.5 * back, rng.range(0.65, 0.85), 'bush');
  };

  // THE VERGES (on ground the cliff's edit leaves alone)
  for (const [x, z, back] of W.verges) tuft(out.verges, x, z, back);
  for (const [x, z] of W.ferns) plant(out.verges, 'grass', x, z, rng.range(0.65, 0.8), 'fern');

  const level51 = (x: number, z: number) => Math.abs(h(x, z) - W.strip.y) <= W.strip.flat;
  const stepped = [36, 50, 64].every((x) => level51(x, 436)) && [39, 60].every((x) => h(x, 442) > W.strip.y + 8.8);
  if (stepped) {
    // THE STRIP
    const near = level.solids.filter(({ box: { min, max } }) => max.x > 30 && min.x < 70 && max.z > 429 && min.z < 442 && max.y > W.strip.y - 1 && min.y < W.strip.y + 3);
    const trunks: Solid[] = [];
    W.trees.forEach(([x, z, scale], i) => {
      const seed = mapleSeed(4101 + 977 * i, false);
      const r = trunkBaseRadius('maple', scale, seed) as number;
      const at = `(${x}, ${z})`;
      if (![[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].every(([a, b]) => level51(x + a * (r + 0.2), z + b * (r + 0.2)))) return void out.skipped.push(`${at}: the ground`);
      const by = near.find(({ box: { min, max } }) => Math.hypot(Math.max(min.x - x, 0, x - max.x), Math.max(min.z - z, 0, z - max.z)) < W.gap + r);
      if (by) return void out.skipped.push(`${at}: solid ${by.id} ${by.tag ?? by.material}`);
      plant(out.strip, 'maple', x, z, scale, 'gates-wood', { seed });
      const y = h(x, z);
      trunks.push({
        leg: 3, id: W.firstId - trunks.length, box: box3(r3(x - r), r3(y - 0.6), r3(z - r), r3(x + r), r3(y + TRUNK_COLUMN_HEIGHT), r3(z + r)),
        material: 'wood', tag: 'trunk', shape: 'cylinder', climbable: false, slideTop: true,
      });
    });
    const taken = new Set(level.solids.map((s) => s.id));
    for (const s of trunks) {
      if (taken.has(s.id) || s.id < W.lastId) throw new Error(`the switchback woods: solid id ${s.id} is taken or past the block's end`);
      out.trunks.push(s.id);
      replaced.push({ kind: 'solid', id: s.id, by: BY, added: true });
    }
    const last = level.solids.map((s) => s.leg === 3 && s.tag === 'trunk').lastIndexOf(true);
    level.solids.splice(last < 0 ? level.solids.length : last + 1, 0, ...trunks);

    // THE LEDGES (a trunk's bend goes to (cos yaw, -sin yaw): a quarter turn sends it south)
    W.leaning.forEach(([x, z, scale], i) => plant(out.ledges, 'maple', x, z, scale, 'gates-wood', { seed: mapleSeed(9203 + 1009 * i, true), yaw: Math.PI / 2 + rng.range(-0.3, 0.3) }));

    // THE ROCK
    for (const [x, z] of W.foot) tuft(out.rock, x, z, 1);
    for (const [x, z] of W.face) {
      plant(out.rock, 'maple', x, z, rng.range(0.5, 0.7), 'shrub');
      plant(out.rock, 'grass', x + 0.8, z + 0.6, rng.range(0.8, 1.05), 'fern');
      plant(out.rock, 'grass', x - 0.7, z + 1, rng.range(0.65, 0.85), 'bush');
    }
    for (const [x, z] of W.lip) plant(out.rock, 'grass', x, z, rng.range(0.85, 1.1), 'fern');
    for (const [x, z, scale] of W.stones) plant(out.rock, 'rock', x, z, scale, 'moss');
  }
  SWITCHBACK_WOODS_OF.set(level, out);
};
