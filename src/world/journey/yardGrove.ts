// THE GROVE WEST OF THE STABLES' YARD (the user, 2026-12-22, standing west of the paddock and looking north over bare snow and one
// straight row of canes: "we can also fill this side in with bamboo, it feels a bit barren"): bamboo from the paddock to the western
// cliff, open toward the yard and close at the cliff's foot, as if the yard had been cut out of the forest.
//
// THE LEAD's RULING: ONLY DRAWN. Every piece is `Decor`: no solid, no zone, no change of the ground. The four gatekeepers' fights, their
// sight, the ronin's ground and every way through the yard were measured without a grove and stay exactly as they were. And WHAT IS DRAWN
// HAS TO BE TRUE: this grove hides nobody (there is no thicket zone), so it must not look like a wall of leaves. Hence many TALL stems,
// their leaves above head height, low undergrowth, and gaps between the stems at eye height toward the yard.
//
// HOW A CANE IS DRAWN (src/render/world/grove.ts, trees.ts `cane`; `YARD_GROVE.drawn` holds the numbers): its crown is a fixed shape 8
// units high, stretched to 6.8 m x scale, but never under 6 m nor over 12 m (scale 1.765); its lowest blade tip hangs at 3.27 of the 8
// units, 0.41 of the crown's height, up to 2.2 m from the stem. The stem alone goes on growing (5.78 m x scale) and would stick out
// of the crown's top from scale 2.08 on: `scale.most` stays below that. A cane without a solid bends aside for whoever passes.
//
// Leg 4's last post-stretch job, after the new valley (`newValley.ts`) and the hunters' forest: on the finished ground, and nothing that
// clears bamboo or counts ids runs behind it. Every plant draws from numbers of
// its own (a hash of its cell on a grid laid from the world's origin), so a new outline or one plant more moves no other.
import type { Decor, Level } from '../../core/contract';
import type { PostStretchJob } from '../ascent/journey';
import { Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { hash2, valueNoise } from '../noise';
import { NORTH_LIFT } from '../northLift';
import type { StretchRecord } from '../stretch';
import { GATEKEEPERS, gateLeaves } from './gatekeepers';
import { STABLES } from './stables';

/** the grove is planted. OFF: `addYardGrove` does nothing (today's row of canes stands) */
export const YARD_GROVE_ON = { on: true };
export const YARD_GROVE_BY = 'the yard grove';

export const YARD_GROVE = {
  /** its outline, [x, z]. (South of z 682 nothing east of x -22: from the user's spot the paddock and the fortress wall stay in view) */
  area: [[-14, 684], [-14, 745], [-37, 745], [-37, 711], [-45, 709], [-46.5, 690], [-43.5, 685], [-47, 681], [-47.5, 659], [-22, 659], [-22, 682]] as [number, number][],
  /** KEPT FREE of every piece (m) */
  free: {
    /** round the paddock's rails */
    paddock: 1.5,
    /** round the four's floor and both boxes of the ronin's ground */
    floor: 1.5,
    /** round each of the four posts */
    post: 5,
    /** round the Stables shrine's checkpoint */
    shrine: 12,
    /** from a path's edge (its centre line plus half its width) */
    path: 4,
    /** from the cliff's edge: from any ground more than `drop` below, so that he sees where it ends */
    cliff: { off: 4, drop: 5 },
    /** from the water's edge */
    water: 0.5,
    /** from a solid standing more than `over` above the ground */
    solid: { off: 1, over: 0.5 },
    /** THE SIGHT from both `comesIn` places, and `behind` them, to the posts and the gate's leaves: this far to each side */
    sight: { side: 2.5, behind: 4 },
  },
  /** its own fixed seed: the same grove on every level seed, but for the ground under it */
  seed: 270_745,
  /** THE CANES: a jittered grid of `cell` m, each cell planted with the chance (cell / spacing)², times the clumps */
  cane: {
    cell: 0.9,
    /** m between stems toward the yard, and at the cliff's foot */
    edge: 2.1,
    deep: 1.3,
    /** from edge to deep: beginning `lead` m in from the yard's side, over `across` m, or sooner by `up` m of rise over the yard's floor
     *  (the two are added). Measured on seeds 1-3: 494 to 512 canes, 65 % of the lines at eye height toward the four's floor stay open, and 16 % and more from every place after a step */
    blend: { lead: 4, across: 22, up: 10 },
    /** the clumps and gaps: noise of these wavelengths; under `gap` nothing grows, from `full` on `gain` times the field */
    clumps: { waves: [5, 12] as [number, number], gap: -0.7, full: 0.35, gain: 1.7 },
    /** THE SOUTHERN EDGE, no line but bays and tongues (the user stood before it, at (-21.5, 662)): it lies about z `at`, `sway` m to and fro over
     *  these wavelengths; from it the wood closes over `ease` m. South of it only single stems and small clumps, `stray` of the edge's density,
     *  thinning out toward z `last` */
    south: { at: 677, sway: [[6, 13], [3, 3]] as [number, number][], ease: 15, stray: 0.9, last: 660, wave: 3.3 },
    /** the least distance between two stems */
    apart: 0.55,
    /** NO ROWS: in no `window` x `window` m do more than `most` stems stand in a straight strip `strip` m wide (0.3 m, and what the search
     *  in `turns` directions can miss) */
    rows: { window: 8, most: 5, strip: 0.35, turns: 720 },
    /** steeper ground is the bare face (degrees) */
    slope: 38,
    /** the scale at the edge and deep in, this much more or less, never over `most` */
    scale: { edge: 1.15, deep: 1.6, vary: 0.25, most: 2 },
    /** the lowest leaves hang at least this far over the ground, uphill too (m) */
    leaves: 2.3,
  },
  /** UNDER THEM: one piece to so many m², this share of them rocks; the plant is leg 4's own under snow ('grass' tagged 'sasa'),
   *  the rock relief.ts's mossy one (scale 0.4545 is the most a rock without a solid may have: validate.ts) */
  under: { cell: 2, edge: 20, deep: 6, rocks: 0.18, sasa: [0.3, 0.44] as [number, number], rock: [0.3, 0.45] as [number, number] },
  /** at most so many pieces; more are thinned by each plant's own number */
  most: 1600,
  /** AS THE RENDERER DRAWS THEM: the crown (units high, metres to scale 1, its least and greatest height, its lowest leaf in units, how far
   *  from the stem that hangs at most), sasa's greatest height at scale 1 and the greatest height of any small rock (m) */
  drawn: { crown: 8, perScale: 6.8, min: 6, max: 12, lowest: 3.27, reach: 2.2, sasa: 0.88, rock: 0.135 },
};

export interface YardGroveRecord {
  /** the ids of the bamboo that stood here */
  removed: number[];
  canes: number;
  under: number;
  rocks: number;
  /** the lowest leaf over the ground beneath it (m) */
  lowestLeaf: number;
  /** the first and the last id of the new pieces */
  ids: [number, number] | null;
  /** plants the field gave that are not there: too near another, a sixth in a line, under a bank, over `most` */
  left: { near: number; row: number; bank: number; thinned: number };
}
export const YARD_GROVE_OF = new WeakMap<Level, YardGroveRecord>();

const mm = (v: number) => Math.round(v * 1000) / 1000;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
type Rect = { x0: number; x1: number; z0: number; z1: number };
const toRect = (x: number, z: number, r: Rect) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
const toLine = (x: number, z: number, ax: number, az: number, bx: number, bz: number) => {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
/** where the outline crosses this z, west to east */
const crossings = (area: readonly (readonly [number, number])[], z: number): number[] => {
  const out: number[] = [];
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const [[ax, az], [bx, bz]] = [area[i], area[j]];
    if (az > z !== bz > z) out.push(ax + ((bx - ax) * (z - az)) / (bz - az));
  }
  return out.sort((a, b) => a - b);
};
export const inYardGrove = (x: number, z: number): boolean => crossings(YARD_GROVE.area, z).filter((c) => c > x).length % 2 === 1;

/** how high a cane's crown is drawn, and how far its lowest leaf hangs over the stem's foot (m) */
export const crownHeight = (scale: number): number => Math.max(YARD_GROVE.drawn.min, Math.min(YARD_GROVE.drawn.max, YARD_GROVE.drawn.perScale * scale));
export const leafOverFoot = (scale: number): number => (YARD_GROVE.drawn.lowest * crownHeight(scale)) / YARD_GROVE.drawn.crown;
/** how far the ground under a crown rises over its foot (m, never under 0): a leaf on the uphill side hangs that much lower */
export function riseUnderCrown(ground: (x: number, z: number) => number, x: number, z: number): number {
  const foot = ground(x, z);
  let rise = 0;
  for (const r of [YARD_GROVE.drawn.reach / 2, YARD_GROVE.drawn.reach]) for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    rise = Math.max(rise, ground(x + r * Math.cos(a), z + r * Math.sin(a)) - foot);
  }
  return rise;
}

/** Is a place free for a piece, or kept free by one of `YARD_GROVE.free`? */
function openGround(level: Level, hf: Heightfield): (x: number, z: number) => boolean {
  const F = YARD_GROVE.free;
  const ground = (x: number, z: number) => hf.height(x, z);
  const [xs, zs] = [YARD_GROVE.area.map((p) => p[0]), YARD_GROVE.area.map((p) => p[1])];
  const all: Rect = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  const rects: [Rect, number][] = [[STABLES.paddock, F.paddock], [GATEKEEPERS.floor, F.floor], ...GATEKEEPERS.roninGround.map((r) => [r, F.floor] as [Rect, number])];
  const rounds: [number, number, number][] = Object.values(GATEKEEPERS.posts).map(({ at: [x, z] }) => [x, z, F.post]);
  const names: readonly string[] = STABLES.names.shrine;
  for (const c of level.checkpoints) if (c.name !== undefined && names.includes(c.name)) rounds.push([c.pos.x, c.pos.z, F.shrine]);
  const lines: [number, number, number, number, number][] = [];
  for (const p of level.paths ?? []) for (let i = 1; i < p.points.length; i++) lines.push([p.points[i - 1].x, p.points[i - 1].z, p.points[i].x, p.points[i].z, F.path + p.width / 2]);
  // (to each leaf's two ends: the lock hangs where they meet)
  const marks: (readonly [number, number])[] = Object.values(GATEKEEPERS.posts).map((p) => p.at);
  if (level.solids.some((s) => s.tag === 'g0-gatehouse-lintel')) for (const b of gateLeaves(level, ground)) marks.push([b.min.x, b.min.z], [b.max.x, b.min.z]);
  for (const [ax, az] of GATEKEEPERS.comesIn) for (const [bx, bz] of marks) {
    const l = Math.hypot(bx - ax, bz - az);
    lines.push([ax - ((bx - ax) / l) * F.sight.behind, az - ((bz - az) / l) * F.sight.behind, bx, bz, F.sight.side]);
  }
  const solids = level.solids
    .map((s) => ({ x0: s.box.min.x, x1: s.box.max.x, z0: s.box.min.z, z1: s.box.max.z, top: s.box.max.y }))
    .filter((s) => s.x1 > all.x0 - F.solid.off && s.x0 < all.x1 + F.solid.off && s.z1 > all.z0 - F.solid.off && s.z0 < all.z1 + F.solid.off);
  const water = new PhysicsWorld({ terrain: level.terrain, solids: [], zones: [], rivers: [...level.rivers] } as unknown as Level);
  return (x, z) => {
    if (rects.some(([r, m]) => toRect(x, z, r) < m) || rounds.some(([cx, cz, m]) => Math.hypot(x - cx, z - cz) < m)) return false;
    if (lines.some(([ax, az, bx, bz, m]) => toLine(x, z, ax, az, bx, bz) < m)) return false;
    // (its height over the ground where it stands nearest)
    if (solids.some((s) => toRect(x, z, s) < F.solid.off && s.top - ground(Math.max(s.x0, Math.min(s.x1, x)), Math.max(s.z0, Math.min(s.z1, z))) > F.solid.over)) return false;
    for (let k = 0; k < 24; k++) for (let d = 1; d <= F.cliff.off; d++) if (ground(x + d * Math.cos((k * Math.PI) / 12), z + d * Math.sin((k * Math.PI) / 12)) < ground(x, z) - F.cliff.drop) return false;
    return [[0, 0], [F.water, 0], [-F.water, 0], [0, F.water], [0, -F.water]].every(([dx, dz]) => !water.waterAt(x + dx, z + dz));
  };
}

/** Would a stem at (x, z) be one too many in a straight line, or too near another? (`stems`: those that stand) */
function crowded(stems: readonly { x: number; z: number }[], x: number, z: number): 'near' | 'row' | null {
  const { apart, rows: R } = YARD_GROVE.cane;
  // each neighbour, listed under every direction in which it lies within the strip's width of (x, z)
  const by: { dx: number; dz: number }[][] = [];
  for (const s of stems) {
    const dx = s.x - x, dz = s.z - z;
    if (Math.abs(dx) > R.window || Math.abs(dz) > R.window) continue;
    const d = Math.hypot(dx, dz);
    if (d < apart) return 'near';
    const at = Math.atan2(dz, dx), wide = Math.asin(R.strip / d);
    for (let k = Math.ceil(((at - wide) / Math.PI) * R.turns); k <= Math.floor(((at + wide) / Math.PI) * R.turns); k++) (by[((k % R.turns) + R.turns) % R.turns] ??= []).push({ dx, dz });
  }
  for (let k = 0; k < R.turns; k++) {
    if (!by[k] || by[k].length < R.most) continue;
    const c = Math.cos((k * Math.PI) / R.turns), s = Math.sin((k * Math.PI) / R.turns);
    // (along the strip, and across it; the longest stretch of it that fits into one window)
    const p = [{ dx: 0, dz: 0 }, ...by[k]].map((q) => ({ t: q.dx * c + q.dz * s, d: q.dz * c - q.dx * s })).sort((a, b) => a.t - b.t);
    const long = (R.window + R.strip) / Math.max(Math.abs(c), Math.abs(s));
    for (const { d: lo } of p) {
      if (lo > 0) continue;
      const line = p.filter((q) => q.d >= lo && q.d <= lo + R.strip);
      for (let i = 0; i + R.most < line.length; i++) if (line[i].t <= 0 && line[i + R.most].t >= 0 && line[i + R.most].t - line[i].t <= long) return 'row';
    }
  }
  return null;
}

/** (the yard it belongs to stands on the lifted ground of the new valley: without that there is nothing to plant round) */
export const yardGroveAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  if (NORTH_LIFT.on && stretch?.cuts.length) addYardGrove(level, stretch);
};

export function addYardGrove(level: Level, stretch?: StretchRecord): YardGroveRecord | null {
  if (!YARD_GROVE_ON.on) return null;
  const { cane: C, under: U, drawn: D, area, seed } = YARD_GROVE;
  const hf = new Heightfield(level.terrain);
  const ground = (x: number, z: number) => hf.height(x, z);
  const replaced = stretch ? (stretch.replaced ??= []) : [];

  // 1. OUT: the bamboo that stands here today
  const removed: number[] = [];
  level.decor = level.decor.filter((d) => {
    if (d.kind !== 'bamboo' || !inYardGrove(d.pos.x, d.pos.z)) return true;
    removed.push(d.id);
    replaced.push({ kind: 'decor', id: d.id, by: YARD_GROVE_BY, removed: true });
    return false;
  });

  // 2. THE FIELD: 0 at the yard's side ... 1 at the cliff's foot
  const open = openGround(level, hf);
  const F = GATEKEEPERS.floor;
  const yardY = ground((F.x0 + F.x1) / 2, (F.z0 + F.z1) / 2);
  const depth = (x: number, z: number) => {
    const east = Math.max(...crossings(area, z));
    return smooth(0, 1, Math.max(0, east - x - C.blend.lead) / C.blend.across + Math.max(0, ground(x, z) - yardY) / C.blend.up);
  };
  /** the southern edge: how far a place lies inside it (0 ... 1), and the share of the field that grows there */
  const S = C.south;
  const south = (x: number, z: number): { deep: number; share: number } => {
    const edge = S.sway.reduce((sum, [wave, m], i) => sum + m * valueNoise(x / wave, 0.5, seed + 307 * (i + 1)), S.at);
    if (z >= edge) return { deep: smooth(0, S.ease, z - edge), share: 1 };
    return { deep: 0, share: S.stray * smooth(S.last, edge, z) * smooth(-0.1, 0.5, valueNoise(x / S.wave, z / S.wave, seed + 911)) };
  };
  const clumps = (x: number, z: number) => {
    const n = C.clumps.waves.reduce((sum, w, i) => sum + valueNoise(x / w, z / w, seed + 101 * (i + 1)), 0) / C.clumps.waves.length;
    return C.clumps.gain * smooth(C.clumps.gap, C.clumps.full, n);
  };
  const [xs, zs] = [area.map((p) => p[0]), area.map((p) => p[1])];
  /** every cell of a grid over the outline: a place in it and the plant's own numbers */
  const cells = (cell: number, salt: number) => {
    const out: { x: number; z: number; rng: Rng }[] = [];
    for (let i = Math.floor(Math.min(...xs) / cell); i * cell < Math.max(...xs); i++) for (let j = Math.floor(Math.min(...zs) / cell); j * cell < Math.max(...zs); j++) {
      const rng = new Rng(Math.floor(hash2(i, j, seed + salt) * 4294967296));
      const x = mm((i + rng.next()) * cell), z = mm((j + rng.next()) * cell);
      if (inYardGrove(x, z) && hf.slopeDeg(x, z) < C.slope) out.push({ x, z, rng });
    }
    return out;
  };
  /** `turn`: who stands first where two are too near; `keep`: who goes where the whole grove is thinned */
  type Plant = Omit<Decor, 'id'> & { turn: number; keep: number };
  const left = { near: 0, row: 0, bank: 0, thinned: 0 };

  // 3. THE CANES. (Each plant's numbers are drawn before anything is asked of it; who stands first where two are too near is its own number)
  const wanted: Plant[] = [];
  for (const { x, z, rng } of cells(C.cell, 1)) {
    const [chance, turn, keep, vary, yaw, own] = [rng.next(), rng.next(), rng.next(), rng.range(-1, 1), rng.range(0, Math.PI * 2), rng.int(1, 1 << 30)];
    const side = south(x, z), t = depth(x, z) * side.deep;
    if (chance >= (C.cell / mix(C.edge, C.deep, t)) ** 2 * clumps(x, z) * side.share || !open(x, z)) continue;
    // (so tall that its leaves hang clear of the ground uphill; under a bank too high for the tallest crown no cane stands)
    const crown = ((C.leaves + riseUnderCrown(ground, x, z)) * D.crown) / D.lowest;
    if (crown > D.max) {
      left.bank++;
      continue;
    }
    const least = Math.ceil((crown / D.perScale) * 1000 + 1) / 1000;
    const scale = Math.max(least, Math.min(C.scale.most, mm(mix(C.scale.edge, C.scale.deep, t) * (1 + C.scale.vary * vary))));
    wanted.push({ leg: 4, kind: 'bamboo', pos: { x, y: mm(ground(x, z)), z }, yaw: mm(yaw), scale, seed: own, tag: 'cane', turn, keep });
  }
  const canes: Plant[] = [];
  const stems: { x: number; z: number }[] = [];
  for (const c of [...wanted].sort((a, b) => a.turn - b.turn)) {
    const why = crowded(stems, c.pos.x, c.pos.z);
    if (why) {
      left[why]++;
      continue;
    }
    canes.push(c);
    stems.push({ x: c.pos.x, z: c.pos.z });
  }

  // 4. UNDER THEM
  const low: Plant[] = [];
  for (const { x, z, rng } of cells(U.cell, 2)) {
    const [chance, keep, what, size, yaw, own] = [rng.next(), rng.next(), rng.next(), rng.next(), rng.range(0, Math.PI * 2), rng.int(1, 1 << 30)];
    if (chance >= U.cell ** 2 * mix(1 / U.edge, 1 / U.deep, depth(x, z) * south(x, z).deep) || !open(x, z)) continue;
    const rock = what < U.rocks;
    low.push({ leg: 4, kind: rock ? 'rock' : 'grass', pos: { x, y: mm(ground(x, z)), z }, yaw: mm(yaw), scale: mm(mix(...(rock ? U.rock : U.sasa), size)), seed: own, tag: rock ? 'moss' : 'sasa', turn: 0, keep });
  }

  // 5. INTO THE LEVEL: ids above every one used or left unused so far
  let pieces = [...canes, ...low];
  if (pieces.length > YARD_GROVE.most) {
    const last = pieces.map((p) => p.keep).sort((a, b) => a - b)[YARD_GROVE.most];
    left.thinned = pieces.length;
    pieces = pieces.filter((p) => p.keep < last);
    left.thinned -= pieces.length;
  }
  let first = 0;
  for (const d of level.decor) first = Math.max(first, d.id);
  for (const q of replaced) if (q.kind === 'decor') first = Math.max(first, Number(q.id));
  first++;
  let lowestLeaf = Infinity;
  pieces.forEach(({ turn: _turn, keep: _keep, ...p }, i) => {
    level.decor.push({ ...p, id: first + i });
    replaced.push({ kind: 'decor', id: first + i, by: YARD_GROVE_BY, added: true });
    if (p.kind === 'bamboo') lowestLeaf = Math.min(lowestLeaf, leafOverFoot(p.scale) - riseUnderCrown(ground, p.pos.x, p.pos.z));
  });
  const count = (kind: Decor['kind']) => pieces.filter((p) => p.kind === kind).length;
  const record: YardGroveRecord = {
    removed, canes: count('bamboo'), under: count('grass'), rocks: count('rock'), lowestLeaf,
    ids: pieces.length ? [first, first + pieces.length - 1] : null, left,
  };
  YARD_GROVE_OF.set(level, record);
  return record;
}
