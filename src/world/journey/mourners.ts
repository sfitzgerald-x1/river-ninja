// THE MOURNERS' GRAVEYARD, THE PLACE ALONE (the user's graveyard in the snowy bamboo valley): on the far bank a clearing, one great
// snow-covered tree in its middle with a roofed well beside it, and east of it, up to a hollow in the rock face, low gravestones round ONE
// FRESH GRAVE, where the five stand together as at a funeral. The well's rule, the fight's rule and all that is drawn are others'.
//  - THE GROUND is not touched: the hollow is World Terrain's. Where it is missing nothing is built, and the record says so.
//  - NOBODY STAYS ON TOP of the tree (a solid tagged 'trunk' is never a standing place), the well, a stone or the grave's post (slide-off caps).
//  - THE FIVE who mourn here come behind a switch of their own (`guards`): two of their classes are not on every branch yet.
//  - THE STONES ARE A LIST THAT GROWS: nothing here counts them.
// ORDER (`leg4.ts`): after the hunters' forest, which clears trees and rocks from its ground. First what goes,
// then what comes. Every height is read from the finished ground; no random number.
import type { Battle, Decor, DecorKind, EnemySpawn, Level, NinjaClass, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { DECOR_SIZE } from '../metrics';
import { FOREST_HUNT, inPolygon } from './forestHunt';
import { heartWellPieces } from './heartWell';
import { GRAVEYARD, GRAVEYARD_HOLLOW, GRAVEYARD_OVAL } from './mournersOn';

type XZ = readonly [x: number, z: number];
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** the plan's degrees (0 north, 90 east) as a yaw, -π … π */
const deg = (d: number) => r3(((d > 180 ? d - 360 : d) * Math.PI) / 180);

/** a gravestone: its middle, its height over the highest ground under it, where its face looks; `lean`: degrees, for the renderer only */
export interface Gravestone { readonly x: number; readonly z: number; readonly h: number; readonly yaw: number; readonly lean?: number }
const stone = (x: number, z: number, h: number, faces: number, lean?: number): Gravestone => ({ x, z, h, yaw: deg(faces), ...(lean === undefined ? {} : { lean }) });

/** the fresh grave's own place, and its long axis, from the headstone toward the way in: its mound lies here, and the wraith rises out of it with its face
 *  that way (`MOURNERS.fresh`, `MOURNERS.wraith`) */
const FRESH_GRAVE = { x: 112.0, z: 560.4, yaw: deg(338) };

export const MOURNERS = {
  /** off: the level is exactly as it is without this file. The forest's clearing and World Terrain's hollow follow the same switch */
  get on(): boolean {
    return GRAVEYARD.on;
  },
  set on(v: boolean) {
    GRAVEYARD.on = v;
  },
  /** for tests only (this file's own, and World Terrain's of the bare hollow, `valleyRecess.test.ts`): the clearing, the hollow and the way in,
   *  without the pieces that stand there */
  bare: false,
  /** the five enemies, separate from the place (only with `on`) */
  guards: true,
  /** the classes whose own part in a battle is still missing (`BATTLE_READY`, mechanics/shared/battle.ts): with `guards` on, the five without these
   *  stand here. A coder is done: his class goes from this list, nothing else changes. All five must be in before the fight counts for the user */
  waiting: [] as string[],
  /** the fight's rules (the lead's): the knight strikes first, nothing of theirs for 1.5 s, only one within 6 m of him for the first 5 s. `strip`: m, how
   *  deep each box of its ground is (`mournersGround`) */
  battle: { gap: 0.4, pressing: { max: 2, within: 6 }, quiet: 1.5, first: 7712, alone: 5, strip: 1.7 },
  /** their one group: FIXED for good, the save keeps the fight's outcome by it */
  group: 7701,
  by: 'the mourners',
  /** the clearing: its middle, and half its size each way */
  oval: GRAVEYARD_OVAL,
  /** the hollow in the rock: how far east its floor reaches, row by row [z, x] */
  hollow: GRAVEYARD_HOLLOW,
  /** the hollow is there when its floor lies at most `rise` m over the clearing's middle */
  hollowTest: { at: [120, 562] as XZ, from: [98, 563] as XZ, rise: 1.5 },
  /** where the wisps rise */
  wisps: { x: 114.9, z: 558.9 },
  /** close together round the fresh grave, each with his face to its middle. THE ORDER IS FIXED: the southern sorcerer (the smaller z) first, the
   *  northern one last. `id`: his own for good, as a saved run and the map's editions know him: never change, swap or give one again. `ground`: where
   *  the ronin fights (his coder: exactly two boxes that touch, [x0, x1, z0, z1]): round his post, and the larger one, his floor, to whose
   *  middle he goes as the fight begins */
  five: [
    { id: 7712, name: 'heavy', x: 112.7, z: 563.8, yaw: deg(192) },
    { id: 7713, name: 'phantom', x: 111.2, z: 562.4, yaw: deg(158) },
    { id: 7714, name: 'wanderer', x: 109.3, z: 562.5, yaw: deg(128), ground: [[104.5, 110.5, 561, 567], [88, 106, 565.5, 577.5]] },
    { id: 7715, name: 'sorcerer', x: 115.2, z: 562.3, yaw: deg(239) },
  ] as readonly { readonly id: number; readonly name: string; readonly x: number; readonly z: number; readonly yaw: number; readonly ground?: readonly (readonly [x0: number, x1: number, z0: number, z1: number])[] }[],
  /** the 3-life tomb wraith (user: "Add this character to what spawns from the grave in the winter wellspring fight on the first conflict"; "Theres supposed to be
   *  a wraith that spawns during the first contact with the funeral scene"): it rises out of the fresh grave the mourners stand round (the captain's ruling).
   *  Lives 2 & 3 rise there or from a grave in `patrol`; the first of those, in front of the stone at (115.8, 560.0), was its post before */
  wraith: { id: 7716, name: 'wisp', ...FRESH_GRAVE, patrol: [[115.2, 559.4], [109.7, 557.7], [111.5, 555.9]] as readonly XZ[] },
  /** Mechanics Lead ruling (two clashes in time via garden-battle ACTS, #755): Act 1 has 4 (knight 7712 opening alone 5 s, wraith 7716 replacing regular wisps, phantom 7713, sorcerer 7711); Act 2 enters when knight 7712 falls (wanderer 7714, sorcerer 7715, regular wisps at the fresh grave) */
  acts: { first: [7712, 7716, 7713] as readonly number[], second: [7714, 7715] as readonly number[] },
  /** the great tree. `seed` 3: the smallest whose drawn trunk is the old, thick one (`trunkVariantIndex` 2). NEVER the tag
   *  'snow-sakura': the palace's renderer looks for its own tree by that tag on the whole level */
  tree: { x: 97.8, z: 560, height: 21, seed: 3, tag: 'mourners-tree', trunk: { r: 1.32, y0: -0.6, y1: 12 } },
  /** the shared heart's well (`heartWell.ts`: one closed body and its roof), its open side toward the way in */
  well: { x: 95.2, z: 563.1, yaw: deg(37) },
  /** the stones (never the tag 'haka': the old cemetery's test counts it). Their boxes stay along the axes, `Solid` cannot be turned: the way
   *  each one faces, and its lean, are in its decor */
  graves: {
    stones: [
      stone(102.5, 550.6, 0.72, 44),
      stone(102.8, 552.8, 0.64, 50),
      stone(102.9, 555.3, 0.78, 61),
      stone(104.9, 551.7, 0.68, 39),
      stone(105.3, 554.3, 0.75, 48),
      stone(107.3, 555.6, 0.62, 44),
      stone(107.4, 553.0, 0.7, 32),
      stone(109.3, 554.4, 0.72, 24),
      stone(109.3, 556.9, 0.64, 38),
      stone(111.4, 555.1, 0.78, 6),
      stone(113.5, 556.5, 0.68, 339),
      stone(113.8, 566.5, 0.75, 196),
      stone(115.7, 567.6, 0.7, 207),
      stone(115.8, 560.0, 0.72, 276),
      stone(116.1, 557.9, 0.64, 301),
      stone(116.2, 565.0, 0.78, 222),
      // (at the back of the hollow, higher. None in its corner by (118, 566): it stood half on the rock's foot, with no room behind it)
      stone(118.0, 559.0, 1.2, 283),
      stone(118.0, 561.3, 1.05, 261),
      stone(120.2, 562.6, 1.12, 255),
      stone(120.4, 560.3, 1.02, 271),
      // THE RING along the clearing's edge, from the hollow behind the tree to the way in; the last six stand in the bamboo's own edge beside
      // the ronin's floor, outside the fight's ground
      stone(98.9, 547.4, 0.62, 353, 6),
      stone(95.9, 547.4, 0.58, 14),
      stone(93.7, 548.5, 0.8, 19),
      stone(91.6, 550.1, 0.78, 33, 10),
      stone(90, 551.6, 0.75, 47),
      stone(89.1, 553.8, 0.72, 51),
      stone(88, 556.6, 0.7, 71),
      stone(87, 559.2, 0.66, 78),
      stone(87.2, 561.9, 0.62, 109),
      stone(86.9, 564.3, 0.58, 108),
      stone(87, 566.5, 0.8, 114, -9),
      stone(97.6, 579, 0.78, 182),
      stone(100.5, 578.4, 0.75, 197),
      stone(99.6, 550.2, 0.72, 358),
      stone(97.1, 550.2, 0.7, 8),
      stone(94.2, 551.3, 0.66, 23),
      stone(92, 553.2, 0.62, 33, 8),
      stone(90.1, 556.1, 0.58, 55, 10),
      stone(89.4, 558.9, 0.8, 88),
      stone(86.6, 569, 0.78, 128, 8),
      stone(86.8, 571.4, 0.75, 133, -9),
      stone(86.5, 573.8, 0.72, 132, 6),
      stone(86.9, 576.3, 0.7, 150),
      stone(89.4, 579.2, 0.66, 159),
      stone(92.6, 579.6, 0.62, 172, 6),
    ] as readonly Gravestone[],
    size: [0.44, 0.62] as XZ,
    bury: 0.4,
    tag: 'mourners-grave',
  },
  /** the fresh grave: a low mound he walks over, so no solid; its headstone at the southern end, and behind that a slim wooden post */
  fresh: {
    ...FRESH_GRAVE,
    length: 3,
    width: 1.6,
    height: 0.3,
    tag: 'mourners-mound',
    headstone: { ...stone(112.7, 558.5, 0.8, 338), tag: 'mourners-headstone' },
    /** (against the headstone's back, no gap between them: a slot just under a body's width would hold somebody) */
    marker: { x: 112.8, z: 558.09, h: 2.2, width: 0.2, tag: 'mourners-marker' },
  },
  /** the graves with a candle, where the wisps rise: the headstone first, its candle `off` m beside it (on the mound's axis it would come to
   *  the mound); the others' `off` m toward the fresh grave */
  candle: { graves: [[112.7, 558.5], [115.8, 560.0], [113.5, 556.5], [109.3, 556.9], [116.1, 557.9], [111.4, 555.1]] as readonly XZ[], off: 0.75, tag: 'mourners-candle' },
  /** candles that mean nothing for the fight: ten at the fresh grave and in the rows (the picture the user approved), then eight along the edge */
  votives: { at: [[111.63, 559.1], [113.13, 559.62], [111.26, 560.12], [112.68, 560.98], [110.96, 560.94], [112.25, 561.78], [113.12, 565.95], [105.26, 555.01], [117.7, 564.31], [102.58, 553.46], [96.1, 548.1], [90.5, 552.1], [87.7, 559.3], [87.6, 566.2], [99.6, 550.9], [92.4, 553.8], [87.2, 568.6], [87.2, 575.7]] as readonly XZ[], tag: 'mourners-votive' },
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
/** THE BATTLE's GROUND as the contract wants it, upright boxes (heights do not count): strips across the clearing and its hollow, each as wide as the
 *  widest place in it, so nothing of the drawn ground is left out (at the narrow ends they reach up to 2.5 m past it); and the ronin's own two boxes */
export function mournersGround(): Box3[] {
  const { oval: { z, rz }, battle: { strip }, five } = MOURNERS;
  const n = Math.ceil((2 * rz) / strip - 1e-9);
  const boxes = Array.from({ length: n }, (_, i) => {
    const [z0, z1] = [z - rz + (2 * rz * i) / n, z - rz + (2 * rz * (i + 1)) / n];
    let [x0, x1] = [Infinity, -Infinity];
    OUTLINE.forEach((a, k) => {
      const b = OUTLINE[(k + 1) % OUTLINE.length];
      const [lo, hi] = [Math.max(z0, Math.min(a.z, b.z)), Math.min(z1, Math.max(a.z, b.z))];
      if (lo > hi) return;
      for (const q of a.z === b.z ? [a.x, b.x] : [lo, hi].map((w) => a.x + ((b.x - a.x) * (w - a.z)) / (b.z - a.z))) [x0, x1] = [Math.min(x0, q), Math.max(x1, q)];
    });
    // (keep the uncut 50.3 deg south-bank corner at (112.8, 553.5), 1.47 m above floor, outside the battle's ground so it cannot be a shelter from the knight)
    const maxX = z1 <= 554.5 ? Math.min(x1, 111.5) : x1;
    return box3(Math.floor(x0 * 1000) / 1000, 50, r3(z0), Math.ceil(maxX * 1000) / 1000, 90, r3(z1));
  });
  return [...boxes, ...five.flatMap((p) => p.ground ?? []).map(([x0, x1, z0, z1]) => box3(x0, 50, z0, x1, 90, z1))];
}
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
  /** in the data's order */
  stones: number[];
  headstone: number;
  marker: number;
  /** decor; `stones`: one for each, in the same order */
  decor: { tree: number; well: number; stones: number[]; headstone: number; mound: number; candles: number[]; votives: number[] };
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
  if (!M.on || M.bare || !stretch?.cuts.length) return;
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
  const W = heartWellPieces([M.well.x, M.well.z], M.well.yaw, feet(M.well.x, M.well.z).y);
  const [ring, roof] = W.solids.map(addSolid);
  const well = addDecor(W.mark);

  // THE STONES: each a box, set into the lowest ground under it and as high as planned over the highest
  const G = M.graves;
  const F = M.fresh;
  const upright = (x: number, z: number, [w, d]: XZ, h: number): Solid['box'] => {
    const [hx, hz] = [w / 2, d / 2];
    let [lo, hi] = [Infinity, -Infinity];
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const y = hf.height(x + (a * hx) / 4, z + (b * hz) / 4); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    return box3(r3(x - hx), r3(lo - G.bury), r3(z - hz), r3(x + hx), r3(hi + h), r3(z + hz));
  };
  const mark = (x: number, z: number, tag: string, yaw = 0, seed = 1) => addDecor({ kind: 'routeMarker', pos: feet(x, z), yaw, scale: 1, seed, tag });
  const grave = (s: Gravestone, tag: string) => addSolid({ box: upright(s.x, s.z, G.size, s.h), material: 'stone', tag, climbable: false, slideTop: true });
  // (which way it faces and how it leans, for the renderer: 100 is upright)
  const face = (s: Gravestone, tag: string) => mark(s.x, s.z, tag, s.yaw, 100 + Math.round(s.lean ?? 0));
  const stones = G.stones.map((s) => grave(s, G.tag));
  const faces = G.stones.map((s) => face(s, G.tag));

  // THE FRESH GRAVE
  const headstone = grave(F.headstone, F.headstone.tag);
  const headFace = face(F.headstone, F.headstone.tag);
  const P = F.marker;
  const marker = addSolid({ box: upright(P.x, P.z, [P.width, P.width], P.h), material: 'wood', tag: P.tag, climbable: false, slideTop: true });
  const mound = mark(F.x, F.z, F.tag, F.yaw);

  // THE CANDLES (the headstone's on its western side, the marker stands to the east)
  const C = M.candle;
  const candles = C.graves.map(([x, z], i) => {
    const d = Math.hypot(F.x - x, F.z - z);
    const [ux, uz] = i === 0 ? [-Math.cos(F.yaw), Math.sin(F.yaw)] : [(F.x - x) / d, (F.z - z) / d];
    return mark(x + ux * C.off, z + uz * C.off, C.tag, 0, i + 1);
  });
  const votives = M.votives.at.map(([x, z], i) => mark(x, z, M.votives.tag, 0, i + 1));

  // THE BAMBOO's SOUTHERN HALF: the hunt ends at z 562, the clearing does not
  const growth = (level.hunts ?? []).reduce((m, h) => Math.max(m, h.id), 0) + 1;
  level.hunts = [
    ...(level.hunts ?? []),
    { id: growth, bounds: M.growth.map(([x, z]) => ({ x, z })), trails: [M.trail], trailHalf: FOREST_HUNT.trailHalf, denseOffTrail: true, clearings: M.open.map(([x, z, radius]) => ({ pos: feet(x, z), radius })) },
  ];

  const rec: MournersPlace = { trunk, ring, roof, stones, headstone, marker, decor: { tree, well, stones: faces, headstone: headFace, mound, candles, votives }, growth, removed: { solids: [...solidGone].map((s) => s.id), decor: [...decorGone].map((d) => d.id) } };

  // THE FIVE, and their fight as one battle (`Level.battles`): at their posts, no patrol and no `ambush`: most of them stand on the hunt's ground, and only a spawn that names the
  // hunt belongs to it
  if (M.guards) {
    const group = M.group;
    const battleGround = mournersGround();
    const five = M.five.filter((p) => !M.waiting.includes(p.name)).map((p): EnemySpawn => ({
      leg: 4, id: p.id, kind: 'ninja', class: p.name as NinjaClass, pos: feet(p.x, p.z), yaw: p.yaw, groupId: group,
      // (their heights do not count: well under and over the floor, which lies at 62)
      ...(p.ground ? { ground: p.ground.map(([x0, x1, z0, z1]) => box3(x0, 58, z0, x1, 70, z1)) } : {}),
      ...(p.name === 'phantom' ? { snowAssassin: true as const } : {}),
    }));
    if (!M.waiting.includes(M.wraith.name)) {
      const w = M.wraith;
      five.push({ leg: 4, id: w.id, kind: 'ninja', class: w.name as NinjaClass, pos: feet(w.x, w.z), yaw: w.yaw, groupId: group, ground: battleGround, patrol: w.patrol.map(([px, pz]) => feet(px, pz)) });
    }
    level.spawns.enemies.push(...five);
    for (const e of five) list('enemy', e.id, 'added');
    rec.guards = { ids: five.map((e) => e.id), group };
    if (five.length) {
      const B = M.battle;
      const standBy = [7714, 7715].filter((id) => five.some((e) => e.id === id)).map((id) => ({ id, fallen: 1 }));
      const battle: Battle = {
        groupId: group,
        gap: B.gap,
        pressing: { ...B.pressing },
        ground: battleGround,
        opening: { quiet: B.quiet, ...(five.some((e) => e.id === B.first) ? { first: B.first } : {}), alone: B.alone, mourning: true },
        ...(standBy.length && standBy.length < five.length ? { standBy } : {}),
        wisps: { from: feet(M.wisps.x, M.wisps.z) },
        well: feet(M.well.x, M.well.z),
      };
      level.battles = [...(level.battles ?? []), battle];
    }
  }
  // (QUIET_PLACES: every hunt carries them, so that no hunter from anywhere strikes into the graveyard)
  const quietDiscs = mournersGround().map((b) => ({
    pos: { x: r3((b.min.x + b.max.x) / 2), y: r3(hf.height((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2)), z: r3((b.min.z + b.max.z) / 2) },
    radius: r3(Math.hypot((b.max.x - b.min.x) / 2, (b.max.z - b.min.z) / 2) + 0.5),
  }));
  for (const h of level.hunts ?? []) h.quiet = [...(h.quiet ?? []), ...quietDiscs];
  MOURNERS_OF.set(level, rec);
};
