// THE MOURNERS' GRAVEYARD, THE PLACE ALONE (the user's graveyard in the snowy bamboo valley): on the far bank a clearing, one great
// snow-covered tree in its middle with a roofed well beside it, and east of it, in a hollow in the rock face, ten low gravestones,
// six of them with a candle. The well's rule, the fight's rule and all that is drawn are others'.
//  - THE GROUND is not touched: the hollow is World Terrain's. Where it is missing nothing is built, and the record says so.
//  - NOBODY STAYS ON TOP of the tree (a solid tagged 'trunk' is never a standing place) or the well (slide-off caps). The stones are plain,
//    at most 0.8 m over the ground beside them.
//  - THE FIVE who mourn here come behind a switch of their own (`guards`): two of their classes are not on every branch yet.
// ORDER (`leg4.ts`): after the hunters' forest, which clears trees and rocks from its ground. First what goes,
// then what comes. Every height is read from the finished ground; no random number.
import type { Decor, DecorKind, EnemySpawn, Level, NinjaClass, Solid } from '../../core/contract';
import { box3, yawOf } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { DECOR_SIZE } from '../metrics';
import { FOREST_HUNT, inPolygon } from './forestHunt';

type XZ = readonly [x: number, z: number];
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** the stones the five look at, a candle before each */
const FRONT: readonly XZ[] = [[110.4, 555.0], [112.2, 558.2], [113.2, 561.4], [113.3, 564.6], [112.4, 567.8], [110.6, 570.9]];
const BACK: readonly XZ[] = [[114.2, 556.6], [116.0, 560.3], [116.2, 564.0], [114.0, 568.0]];
/** one of the five at his post, his face to the nearest front stone */
const mourner = (name: string, x: number, z: number) => {
  const [sx, sz] = FRONT.reduce((b, s) => (Math.hypot(s[0] - x, s[1] - z) < Math.hypot(b[0] - x, b[1] - z) ? s : b));
  return { name, x, z, yaw: r3(yawOf({ x: sx - x, y: 0, z: sz - z })) };
};

export const MOURNERS = {
  /** off: the level is exactly as it is without this file */
  on: false,
  /** the five enemies, separate from the place (only with `on`) */
  guards: false,
  /** their one group: FIXED for good, the save keeps the fight's outcome by it */
  group: 7701,
  by: 'the mourners',
  /** the clearing: its middle, and half its size each way */
  oval: { x: 98, z: 563, rx: 12, rz: 17 },
  /** the hollow in the rock: how far east its floor reaches, row by row [z, x] */
  hollow: [[552, 112], [554, 116], [556, 118], [558, 122], [560, 122], [562, 122], [564, 122], [566, 122], [568, 118], [570, 116], [572, 114], [574, 112]] as readonly (readonly [z: number, x: number])[],
  /** the hollow is there when its floor lies at most `rise` m over the clearing's middle */
  hollowTest: { at: [120, 562] as XZ, from: [98, 563] as XZ, rise: 1.5 },
  /** where the wisps rise */
  wisps: { x: 114.7, z: 562.2 },
  /** (plain names: 'sorcerer' and 'wanderer' are in no `NinjaClass` on this base) */
  five: [mourner('sorcerer', 107.7, 554.7), mourner('heavy', 109.3, 558.8), mourner('phantom', 110.9, 563.0), mourner('wanderer', 109.4, 567.1), mourner('sorcerer', 107.9, 571.3)] as readonly { readonly name: string; readonly x: number; readonly z: number; readonly yaw: number }[],
  /** the great tree. `seed` 3: the smallest whose drawn trunk is the old, thick one (`trunkVariantIndex` 2). NEVER the tag
   *  'snow-sakura': the palace's renderer looks for its own tree by that tag on the whole level */
  tree: { x: 97.8, z: 560, height: 14, seed: 3, tag: 'mourners-tree', trunk: { r: 0.9, y0: -0.6, y1: 12 } },
  /** the well, its open side toward the way in; heights over the ground at its middle. ONE CLOSED BODY from the ground to the roof: in
   *  a gap between lid and roof nobody could be slid off (the posts are only drawn). A STAND-IN with the outside of the Journey coder's
   *  shared `heartWell`: his function takes its place */
  well: {
    x: 95.5,
    z: 562.9,
    toward: [105.5, 576.6] as XZ,
    tag: 'heart-well',
    ring: { r: 1.15, y0: -0.6, y1: 2.37 },
    roof: { r: 1.35, y0: 2.37, y1: 3.6, tag: 'heart-well-roof' },
  },
  /** the stones (never the tag 'haka': the old cemetery's test counts it). `heights`: over the highest ground under each, the
   *  front six first; at most 0.8 */
  graves: { front: FRONT, back: BACK, size: [0.44, 0.62] as XZ, bury: 0.4, heights: [0.72, 0.64, 0.78, 0.68, 0.75, 0.62, 0.7, 0.65, 0.77, 0.66] as readonly number[], tag: 'mourners-grave' },
  /** a candle's place: this far west of its stone */
  candle: { west: 0.75, tag: 'mourners-candle' },
  /** open ground, no growth: discs [x, z, radius] over the oval and the hollow's mouth (the hunt has those north of its edge) */
  open: [[98, 563, 12], [98, 559, 11.3], [98, 567, 11.3], [98, 556, 9.75], [98, 570, 9.75], [98, 554.47, 8.47], [98, 571.53, 8.47], [107.5, 563, 9], [108.5, 556.5, 4.5], [108.5, 569.5, 4.5], [110.2, 553.4, 2.3], [110.2, 572.6, 2.3]] as readonly (readonly [x: number, z: number, r: number])[],
  /** the bamboo south of the hunt's edge (z 562), from the river's bank to the rock's foot: a hunt nobody belongs to, as the gorge's
   *  east rim is one (`FOREST_HUNT.rim`): the canes are drawn for hunts that name a trail, and for nothing else. `trail`: the way in */
  growth: [[85, 542], [111.5, 542], [111.5, 562], [85, 562]] as readonly XZ[],
  trail: 'forest-trail-J19-D10',
  /** what goes from the ground and this far round it */
  clear: 2,
};

/** the fight's ground: the oval, and where the hollow opens, the hollow's foot (the arc's chords lie within 1 cm of the oval) */
const OUTLINE: readonly { x: number; z: number }[] = (() => {
  const { x, z, rx, rz } = MOURNERS.oval;
  const rows = MOURNERS.hollow;
  // (from the hollow's north end round by the north, west and south to its south end, then up its foot)
  const a0 = Math.asin((rows[rows.length - 1][0] - z) / rz);
  const a1 = 2 * Math.PI + Math.asin((rows[0][0] - z) / rz);
  const N = 96;
  const arc = Array.from({ length: N + 1 }, (_, i) => a0 + ((a1 - a0) * i) / N).map((a) => ({ x: r3(x + rx * Math.cos(a)), z: r3(z + rz * Math.sin(a)) }));
  return [...arc, ...rows.map(([rz0, reach]) => ({ x: reach, z: rz0 }))];
})();
/** the edge as data, one closed polygon: trodden snow inside, fresh snow outside */
export const mournersOutline = (): { x: number; z: number }[] => OUTLINE.map((p) => ({ ...p }));
export const inMourners = (x: number, z: number): boolean => inPolygon(OUTLINE as { x: number; z: number }[], x, z);
/** on the ground, or within `clear` m of its edge */
const nearMourners = (x: number, z: number): boolean =>
  inMourners(x, z) ||
  OUTLINE.some((a, i) => {
    const b = OUTLINE[(i + 1) % OUTLINE.length];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - a.x - t * dx, z - a.z - t * dz) <= MOURNERS.clear;
  });

export interface MournersPlace {
  missing?: undefined;
  /** solids */
  trunk: number;
  ring: number;
  roof: number;
  /** the front six first, in the data's order */
  stones: number[];
  /** decor */
  decor: { tree: number; well: number; candles: number[] };
  /** `Level.hunts`: the bamboo's southern half */
  growth: number;
  /** the five and their group, with `guards` */
  guards?: { ids: number[]; group: number };
  removed: { solids: number[]; decor: number[] };
}
/** `missing`: what was not there to build on; then nothing was built */
export type MournersRecord = MournersPlace | { missing: 'hollow' };
export const MOURNERS_OF = new WeakMap<Level, MournersRecord>();

const TREES = new Set<DecorKind>(['maple', 'pine', 'blossom']);

export const mournersAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  const M = MOURNERS;
  if (!M.on || !stretch?.cuts.length) return;
  const had = MOURNERS_OF.get(level);
  if (had && !had.missing) return;
  const hf = new Heightfield(level.terrain);
  const T = M.hollowTest;
  if (hf.height(...T.at) - hf.height(...T.from) > T.rise) return void MOURNERS_OF.set(level, { missing: 'hollow' });

  const replaced = (stretch.replaced ??= []);
  const list = (kind: 'solid' | 'decor' | 'enemy', id: number, how: 'removed' | 'added') => void replaced.push({ kind, id, by: M.by, ...(how === 'removed' ? { removed: true } : { added: true }) });
  // (past the last one, the removed ones too: an id once used names one thing only)
  const fresh = (kind: 'solid' | 'decor' | 'enemy', xs: readonly { id: number }[]) => {
    let n = [...xs.map((q) => q.id), ...replaced.filter((q) => q.kind === kind).map((q) => Number(q.id))].reduce((m, id) => Math.max(m, id), 0) + 1;
    return () => n++;
  };
  const solidId = fresh('solid', level.solids);
  const decorId = fresh('decor', level.decor);

  // (1) WHAT GOES: the trees with their trunks, the loose rocks, and an old bamboo stem on the ground itself (the ring keeps its own)
  const mid = (s: Solid): XZ => [(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2];
  const decorGone = new Set(level.decor.filter((d) => ((TREES.has(d.kind) || d.kind === 'rock') && nearMourners(d.pos.x, d.pos.z)) || (d.kind === 'bamboo' && inMourners(d.pos.x, d.pos.z))));
  const felled = [...decorGone].filter((d) => TREES.has(d.kind));
  const solidGone = new Set(
    level.solids.filter((s) => {
      const [x, z] = mid(s);
      if (s.tag === 'rock') return nearMourners(x, z);
      return s.tag === 'trunk' && felled.some((d) => Math.hypot(d.pos.x - x, d.pos.z - z) <= 0.02);
    }),
  );
  for (const s of solidGone) list('solid', s.id, 'removed');
  for (const d of decorGone) list('decor', d.id, 'removed');
  level.solids = level.solids.filter((s) => !solidGone.has(s));
  level.decor = level.decor.filter((d) => !decorGone.has(d));

  // (2) WHAT COMES
  const addSolid = (s: Omit<Solid, 'id' | 'leg'>): number => {
    const id = solidId();
    level.solids.push({ leg: 4, id, ...s });
    list('solid', id, 'added');
    return id;
  };
  const addDecor = (d: Omit<Decor, 'id' | 'leg'>): number => {
    const id = decorId();
    level.decor.push({ leg: 4, id, ...d });
    list('decor', id, 'added');
    return id;
  };
  const feet = (x: number, z: number) => ({ x: r3(x), y: r3(hf.height(x, z)), z: r3(z) });
  /** an upright round piece, its heights over `ground` */
  const round = (x: number, z: number, ground: number, p: { r: number; y0: number; y1: number }): Pick<Solid, 'box' | 'shape' | 'climbable'> => ({
    box: box3(r3(x - p.r), r3(ground + p.y0), r3(z - p.r), r3(x + p.r), r3(ground + p.y1), r3(z + p.r)),
    shape: 'cylinder',
    climbable: false,
  });

  // THE TREE (`cameraTag`: men fight round it, the camera looks past its bole)
  const E = M.tree;
  const foot = feet(E.x, E.z);
  const tree = addDecor({ kind: 'blossom', pos: foot, yaw: 0, scale: E.height / DECOR_SIZE.blossom.h, seed: E.seed, tag: E.tag });
  const trunk = addSolid({ ...round(E.x, E.z, foot.y, E.trunk), material: 'wood', tag: 'trunk', cameraTag: 'duel-tree' });

  // THE WELL
  const W = M.well;
  const at = feet(W.x, W.z);
  const yaw = r3(yawOf({ x: W.toward[0] - W.x, y: 0, z: W.toward[1] - W.z }));
  const ring = addSolid({ ...round(W.x, W.z, at.y, W.ring), material: 'stone', tag: W.tag, slideTop: true });
  const roof = addSolid({ ...round(W.x, W.z, at.y, W.roof), material: 'roof', tag: W.roof.tag, slideTop: true });
  // (its place and yaw for the renderer; a tag it does not know on this kind draws nothing)
  const well = addDecor({ kind: 'routeMarker', pos: at, yaw, scale: 1, seed: 1, tag: W.tag });

  // THE STONES, and a candle before each of the front six
  const G = M.graves;
  const stones = [...G.front, ...G.back].map(([x, z], i) => {
    const [hx, hz] = [G.size[0] / 2, G.size[1] / 2];
    let [lo, hi] = [Infinity, -Infinity];
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const h = hf.height(x + (a * hx) / 4, z + (b * hz) / 4); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    return addSolid({ box: box3(r3(x - hx), r3(lo - G.bury), r3(z - hz), r3(x + hx), r3(hi + G.heights[i]), r3(z + hz)), material: 'stone', tag: G.tag });
  });
  const candles = G.front.map(([x, z], i) => addDecor({ kind: 'routeMarker', pos: feet(x - M.candle.west, z), yaw: 0, scale: 1, seed: i + 1, tag: M.candle.tag }));

  // THE BAMBOO's SOUTHERN HALF: the hunt ends at z 562, the clearing does not
  const growth = (level.hunts ?? []).reduce((m, h) => Math.max(m, h.id), 0) + 1;
  level.hunts = [
    ...(level.hunts ?? []),
    { id: growth, bounds: M.growth.map(([x, z]) => ({ x, z })), trails: [M.trail], trailHalf: FOREST_HUNT.trailHalf, denseOffTrail: true, clearings: M.open.map(([x, z, radius]) => ({ pos: feet(x, z), radius })) },
  ];

  const rec: MournersPlace = { trunk, ring, roof, stones, decor: { tree, well, candles }, growth, removed: { solids: [...solidGone].map((s) => s.id), decor: [...decorGone].map((d) => d.id) } };

  // THE FIVE: at their posts, no patrol and no `ambush`: three of them stand on the hunt's ground, and only a spawn that names the
  // hunt belongs to it
  if (M.guards) {
    const enemyId = fresh('enemy', level.spawns.enemies);
    const group = M.group;
    const five = M.five.map((p): EnemySpawn => ({ leg: 4, id: enemyId(), kind: 'ninja', class: p.name as NinjaClass, pos: feet(p.x, p.z), yaw: p.yaw, groupId: group }));
    level.spawns.enemies.push(...five);
    for (const e of five) list('enemy', e.id, 'added');
    rec.guards = { ids: five.map((e) => e.id), group };
  }
  MOURNERS_OF.set(level, rec);
};
