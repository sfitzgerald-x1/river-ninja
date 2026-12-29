// THE BRUSH BY THE THOUSAND GATES (the user, 28 December, on the hillside west of the gates' road: "this whole region to the right of the
// gates is clear but acts like theres heavy brush slowing you down. We can fill it in"). The far bank's slow ground (farBank.ts) also lies
// over the gates' own wood, which was planted before it and thinly. Here every open spot of that slow ground gets low growth, hip-high at
// most: ferns, tall grass, low maples and bushes, in irregular groups. Nothing outside the slow ground, so its edge is the edge of the brush.
//
// ON THE FINISHED LEVEL, after everything that builds, plants or numbers: it sees every rock, trunk, house, path and post as they stand.
// Decor only: no solid, no zone, no post; its numbers count down from `firstId`.
import type { Decor, Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { riverSample } from '../../core/physics';
import { Heightfield } from '../../core/terrain';

export const GATES_BRUSH_ON = { on: true };
export const GATES_BRUSH = {
  firstId: -6000,
  /** one try per cell (m); a second round, grass only, closes what the first left open */
  cell: 0.62,
  /** the mix: each kind's share of the groups, its sizes (one of them, give or take 6 %). The low maple is drawn for .28 to .45
   *  (render/world/trees.ts): larger, a single leaf is as large as his head. The grass is the paddies' stroke in rust and straw,
   *  sprawling (grove.ts, tag `autumn`): its size is its height in metres. `overlap`: the share of their widths two neighbours may share */
  mix: {
    scrub: { share: 0.2, sizes: [0.3, 0.37, 0.45], overlap: 0.04 },
    fern: { share: 0.14, sizes: [1.1, 1.3, 1.45], overlap: 0.1 },
    grass: { share: 0.63, sizes: [0.6, 0.78, 0.9, 1], overlap: 0.32 },
    bush: { share: 0.03, sizes: [0.5, 0.62, 0.75], overlap: 0.04 },
  },
  /** a group is about so wide (m), and so many of its plants are of its own kind */
  group: { size: 3.6, own: 0.7 },
  /** the gates' side of the river only: the far bank was planted thickly from the start */
  side: { x1: 64.8, z0: 286 },
  /** up the hillside, seen from afar only: ferns and grass, a little apart */
  shelf: { x: 0, y: 48 },
  /** how much ground a plant hides round its root, per unit of scale (m): as drawn, not as felt */
  hides: { scrub: 1.7, bush: 1.2, fern: 0.6, grass: 0.95 },
  /** m kept clear: inside the slow ground's edge, off a rock or wall, off a trunk's bark, off a post, off a lantern or a shrine */
  clear: { /** (from .. to, drawn for each plant: a ragged edge, not a mown one) */ edge: [0.25, 0.85] as const, solid: 0.35, trunk: 0.15, post: 3, lantern: 1.6 },
  /** the drawing drops a low plant that reaches a path (render/world/grove.ts): its reach per unit of scale */
  drops: { scrub: 2.7, bush: 1.8, fern: 1.03, grass: 1.54 },
  /** degrees: steeper ground is nowhere to stand, and stays bare */
  slope: 45,
} as const;

type Low = keyof typeof GATES_BRUSH.hides;
const lowKind = (d: Decor): Low | null =>
  d.kind === 'maple' && d.tag === 'shrub' ? 'scrub' : d.kind !== 'grass' ? null : d.tag === 'bush' || d.tag === 'shrub' ? 'bush' : d.tag === 'fern' || d.tag === 'sasa' ? 'fern' : 'grass';

/** Fills the slow ground on the gates' side on the finished level */
export function plantGatesBrush(level: Level): void {
  const B = GATES_BRUSH;
  const slow = level.zones.filter((z) => z.dense && z.tag === 'far-bank').map((z) => z.box);
  if (!GATES_BRUSH_ON.on || !slow.length) return;
  const hf = new Heightfield(level.terrain);
  const X0 = Math.min(...slow.map((b) => b.min.x)), X1 = Math.max(...slow.map((b) => b.max.x)), Z0 = Math.min(...slow.map((b) => b.min.z)), Z1 = Math.max(...slow.map((b) => b.max.z));
  const near = (x: number, z: number) => x > X0 - 6 && x < X1 + 6 && z > Z0 - 6 && z < Z1 + 6;
  const inSlow = (x: number, z: number, y: number) => slow.some((b) => x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && y >= b.min.y && y < b.max.y);
  const solids = level.solids.filter(({ box: b }) => b.max.x > X0 && b.min.x < X1 && b.max.z > Z0 && b.min.z < Z1);
  const rivers = level.rivers.filter((r) => r.points.some((p) => near(p.x, p.y)));
  const spots = [
    ...level.spawns.enemies.map((e) => ({ x: e.pos.x, z: e.pos.z, r: B.clear.post })),
    ...level.decor.filter((d) => /lantern|shrine|torii|campfire/i.test(d.kind)).map((d) => ({ x: d.pos.x, z: d.pos.z, r: B.clear.lantern })),
  ].filter((s) => near(s.x, s.z));
  const ways = (level.paths ?? []).flatMap((p) => p.points.slice(1).map((b, i) => ({ a: p.points[i], b, half: (p.width ?? 2) / 2 }))).filter(({ a, b }) => near(a.x, a.z) || near(b.x, b.z));
  const toWay = (x: number, z: number) => {
    let d = Infinity;
    for (const { a, b, half } of ways) {
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      d = Math.min(d, Math.hypot(x - a.x - t * dx, z - a.z - t * dz) - half);
    }
    return d;
  };
  // (what stands there already, and what is planted here, in 3 m squares)
  const squares = new Map<number, { x: number; z: number; r: number }[]>();
  const square = (x: number, z: number) => (Math.floor(x / 3) + 200) * 4096 + Math.floor(z / 3);
  const stand = (x: number, z: number, r: number) => { const k = square(x, z), q = squares.get(k); if (q) q.push({ x, z, r }); else squares.set(k, [{ x, z, r }]); };
  for (const d of level.decor) {
    const k = near(d.pos.x, d.pos.z) ? lowKind(d) : null;
    // (one the drawing leaves out hides nothing)
    if (k && !(k === 'scrub' && toWay(d.pos.x, d.pos.z) < B.drops.scrub * d.scale)) stand(d.pos.x, d.pos.z, B.hides[k] * d.scale);
  }
  const crowded = (x: number, z: number, r: number, overlap: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of squares.get(square(x + 3 * i, z + 3 * j)) ?? []) if (Math.hypot(q.x - x, q.z - z) < (q.r + r) * (1 - overlap)) return true;
    return false;
  };
  const free = (x: number, z: number, y: number, e: number) => {
    if (![[e, 0], [-e, 0], [0, e], [0, -e]].every(([dx, dz]) => inSlow(x + dx, z + dz, y))) return false;
    if (Math.hypot(hf.height(x + 0.5, z) - hf.height(x - 0.5, z), hf.height(x, z + 0.5) - hf.height(x, z - 0.5)) > Math.tan((B.slope * Math.PI) / 180)) return false;
    if (solids.some(({ tag, box: b }) => { const m = tag === 'trunk' ? B.clear.trunk : B.clear.solid; return x > b.min.x - m && x < b.max.x + m && z > b.min.z - m && z < b.max.z + m && b.max.y > y + 0.05 && b.min.y < y + 1.6; })) return false;
    if (rivers.some((r) => { const q = riverSample(r, x, z); return !!q && q.dist < q.halfWidth + 0.3 && q.surfaceY > y - 0.05; })) return false;
    return !spots.some((s) => Math.hypot(s.x - x, s.z - z) < s.r);
  };
  const taken = new Set(level.decor.map((d) => d.id));
  let id: number = B.firstId;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const kinds = Object.keys(B.mix) as (keyof typeof B.mix)[];
  const pick = (k: number, from: readonly (keyof typeof B.mix)[]) => {
    let left = k * from.reduce((n, q) => n + B.mix[q].share, 0);
    return from.find((q) => (left -= B.mix[q].share) < 0) ?? from[0];
  };
  const dice = (i: number, j: number, salt: number) => new Rng((Math.imul(i + salt, 19349663) ^ Math.imul(j, 83492791)) >>> 0 || 1);
  // (the group a spot belongs to: the nearest of the middles strewn one to a square)
  const groupKind = (x: number, z: number) => {
    const g = B.group.size, i0 = Math.floor(x / g), j0 = Math.floor(z / g);
    let best = Infinity, k = 0;
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) {
      const q = dice(i, j, 40009), d = Math.hypot((i + q.next()) * g - x, (j + q.next()) * g - z), own = q.next();
      if (d < best) { best = d; k = own; }
    }
    return k;
  };
  const sow = (salt: number, all: readonly (keyof typeof B.mix)[]) => {
    for (let j = Math.floor(Z0 / B.cell); j * B.cell < Z1; j++)
      for (let i = Math.floor(X0 / B.cell); i * B.cell < X1; i++) {
        const q = dice(i, j, salt);
        const x = r3((i + q.next()) * B.cell), z = r3((j + q.next()) * B.cell), y = hf.height(x, z);
        const own = q.next(), other = q.next(), size = q.next(), vary = q.range(0.94, 1.06), yaw = r3(q.range(0, Math.PI * 2)), seed = q.int(1, 1 << 30), edge = q.range(...B.clear.edge);
        if (x > B.side.x1 || z < B.side.z0 || !inSlow(x, z, y)) continue;
        const shelf = x < B.shelf.x && y > B.shelf.y;
        const from = shelf ? all.filter((k) => k === 'fern' || k === 'grass') : all;
        const kind = pick(own < B.group.own ? groupKind(x, z) : other, from);
        const sizes = B.mix[kind].sizes, scale = r3(sizes[Math.floor(size * sizes.length)] * vary), r = B.hides[kind] * scale;
        if (crowded(x, z, r, shelf ? -0.15 : B.mix[kind].overlap) || toWay(x, z) < B.drops[kind] * scale + 0.1 || !free(x, z, y, edge)) continue;
        if (taken.has(id)) throw new Error(`the brush by the gates: decor id ${id} is taken`);
        level.decor.push({ id: id--, leg: 3, kind: kind === 'scrub' ? 'maple' : 'grass', pos: { x, y, z }, yaw, scale, seed, tag: kind === 'scrub' ? 'shrub' : kind === 'grass' ? 'autumn' : kind });
        stand(x, z, r);
      }
  };
  sow(7919, kinds);
  sow(15887, ['grass']);
}
