// THE HUNT's BOUNDS COVER EVERY PLACE A BODY CAN BE (the lead's ruling, 2026-12-21: along the closed edges the polygon had
// stopped short of the walls, and the strip between was a rest — out of every hunter's hearing, and a hunt on him ended).
// On the 12 seeds, independently of the build's own flood:
//  - every 0.5 m cell a body can stand on (terrain within the motor's limit, 50° + its 0.74° hysteresis) or wade (water ≤ 0.8 m),
//    connected to the stair top's S0 without crossing the open edges (the south edge on the stair's top step, z 562; the north
//    edge across the village openings, z 684), is INSIDE `Level.hunts[0].bounds` and ≥ 3 m from every CLOSED edge (the west
//    foot, the east side along the spur and its channel, the stair top's ridge) — the polygon runs into the rock or the deep
//    water;
//  - the open edges stay on their lines (the polygon's southernmost and northernmost vertices at z 562 and 684);
//  - THE GLADE (the lead's rule from the boss reviewer's read): no hunter's post within 3 m of a glade's edge (the phantom's
//    "found" radius 2 m + 1 m), no `hunter-hide` thicket overlapping a glade — the smallest gap printed;
//  - THE STEP (the lead's ruling (a)): north of the spur's tip (z > 678) and east of its crest there, the ground opens straight
//    onto the village bank — the open north edge steps round the tip (stated per seed: x = the crest's, z 678 … 684). A body
//    cell beyond it passes only if it reaches the village bank (z ≥ 684) without passing through the forest's cells (a pocket
//    reached only from the forest that leads nowhere still fails); and from beyond it nobody gets SOUTH of the tip outside the
//    bounds, on foot or wading (the channel behind the spur is deep: a swimmer there is outside and going backwards).
// AND THE LEVEL's REPORT (the lead: the accepted limit — from a top no hunter can reach he can hit each hunter within 24 m
// once and kill none; a report line, not a failing test): per seed, every standable solid top OUTSIDE the bounds within 24 m
// of a post and more than 2.0 m above the ground a hunter can arrive on (the highest walkable ground within 1.5 m), with its
// height and nearest post.
import { describe, expect, it } from 'vitest';
import { MAX_WALK_SLOPE_DEG, type Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../ascent/journey';
import { FOREST_DESIGN } from './forestHunt.design';
import { FOREST_HUNT, FOREST_HUNT_OF, huntStep, inPolygon } from './forestHunt';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const Z0 = 562;
const Z1 = 684;
const MARGIN = 3;
const CELL = 0.5;

/** the body's reach between the open edges: standable or wadeable 0.5 m cells connected to S0 */
function bodyReach(L: Level, o: { z1?: number; seeds?: (x: number, z: number) => boolean; keep?: (x: number, z: number) => boolean } = {}): { x: number; z: number }[] {
  const hf = new Heightfield(L.terrain);
  const water = new PhysicsWorld({ terrain: L.terrain, solids: [], zones: [], rivers: [...L.rivers] } as unknown as Level);
  const S0 = FOREST_DESIGN.nodes.find((n) => n.id === 'S0')!;
  const X0 = -130;
  const C = Math.round(260 / CELL) + 1;
  const ZT = o.z1 ?? Z1;
  const R = Math.round((ZT - Z0) / CELL) + 1;
  const X = (c: number) => X0 + c * CELL;
  const Z = (r: number) => Z0 + r * CELL;
  const slope = MAX_WALK_SLOPE_DEG + 0.74;
  const ok = (c: number, r: number) => {
    const w = water.waterAt(X(c), Z(r));
    return (!o.keep || o.keep(X(c), Z(r))) && hf.slopeDeg(X(c), Z(r)) <= slope && (!w || w.depth <= 0.8);
  };
  const seen = new Uint8Array(C * R);
  const q: number[] = [];
  if (o.seeds) {
    for (let k = 0; k < C * R; k++) if (o.seeds(X(k % C), Z(Math.floor(k / C))) && ok(k % C, Math.floor(k / C))) (seen[k] = 1), q.push(k);
  } else {
    const s = Math.round((S0.z - Z0) / CELL) * C + Math.round((S0.x - X0) / CELL);
    q.push(s);
    seen[s] = 1;
  }
  while (q.length) {
    const k = q.pop()!;
    const c = k % C;
    const r = (k - c) / C;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc;
      const nr = r + dr;
      const nk = nr * C + nc;
      if (nc < 0 || nr < 0 || nc >= C || nr >= R || seen[nk] || !ok(nc, nr)) continue;
      seen[nk] = 1;
      q.push(nk);
    }
  }
  const out: { x: number; z: number }[] = [];
  for (let k = 0; k < C * R; k++) if (seen[k]) out.push({ x: X(k % C), z: Z(Math.floor(k / C)) });
  return out;
}

const segD = (x: number, z: number, a: { x: number; z: number }, b: { x: number; z: number }) => {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
};

describe("the hunt's bounds run past every place a body can stand or wade (the lead's closed-edge ruling)", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: every standable / wadeable cell between the open edges is inside, ≥ ${MARGIN} m from every closed edge; the open edges on their lines; the high tops outside reported`, { timeout: 1_800_000 }, () => {
      const L = buildJourney(seed);
      const hunt = L.hunts!.find((h) => h.id === FOREST_HUNT.id)!;
      const B = hunt.bounds;
      expect(Math.min(...B.map((p) => p.z))).toBe(Z0);
      expect(Math.max(...B.map((p) => p.z))).toBe(Z1);
      // (the closed edges: every polygon edge but the two lying on the open lines)
      // (the open north edge's STEP round the spur's tip, the lead's ruling (a): north of the tip and east of the crest)
      const step = huntStep(L);
      const onStep = (p: { x: number; z: number }) => !!step && p.z >= step.z - 1e-6 && p.x >= step.x - 1e-6;
      const closed = B.map((a, i) => [a, B[(i + 1) % B.length]] as const).filter(
        ([a, b]) => !((a.z === Z0 && b.z === Z0) || (a.z === Z1 && b.z === Z1) || (onStep(a) && onStep(b))),
      );
      const beyond = (x: number, z: number) => !!step && z > step.z && x > step.x;
      // (the FOREST's cells: reached from S0 without crossing an open edge or the step; every OTHER cell the body reaches
      // between the lines is beyond the step, and passes only if it reaches the village bank (z ≥ 684) without passing
      // through the forest's cells: a pocket reached only from the forest that leads nowhere still fails)
      const all = bodyReach(L);
      const cells = bodyReach(L, { keep: (x, z) => !beyond(x, z) });
      const forest = new Set(cells.map((p) => `${p.x},${p.z}`));
      const village = new Set(bodyReach(L, { z1: Z1 + 16, seeds: (x, z) => z >= Z1, keep: (x, z) => !forest.has(`${x},${z}`) }).map((p) => `${p.x},${p.z}`));
      const strayed = all.filter((p) => !forest.has(`${p.x},${p.z}`) && !village.has(`${p.x},${p.z}`)).map((p) => `(${p.x}, ${p.z})`);
      // (from the strip nobody gets SOUTH of the tip east of the crest, on foot or wading: the channel behind the spur is deep)
      const south = step
        ? bodyReach(L, { z1: Z1 + 16, seeds: (x, z) => z > step.z && z <= Z1 && x > step.x, keep: (x, z) => x > step.x }).filter((p) => p.z < step.z && !inPolygon(B, p.x, p.z))
        : [];
      const strip = all.length - cells.length;
      const outside: string[] = [];
      const near: string[] = [];
      let least = Infinity;
      for (const p of cells) {
        // (a cell ON an open edge's line is that edge itself: the open edges are where a hunt may end)
        if (p.z <= Z0 || p.z >= Z1 || (!!step && p.z > step.z && p.x >= step.x)) continue;
        if (!inPolygon(B, p.x, p.z)) {
          outside.push(`(${p.x}, ${p.z})`);
          continue;
        }
        let d = Infinity;
        for (const [a, b] of closed) d = Math.min(d, segD(p.x, p.z, a, b));
        least = Math.min(least, d);
        if (d < MARGIN) near.push(`(${p.x}, ${p.z}) ${d.toFixed(2)} m`);
      }
      // THE REPORT: standable tops outside the bounds, within 24 m of a post, > 2.0 m over a hunter's ground
      const hf = new Heightfield(L.terrain);
      const rec = FOREST_HUNT_OF.get(L)!;
      const posts = rec.hunters;
      const tops: string[] = [];
      for (const s of L.solids) {
        const b = s.box;
        if (Math.min(b.max.x - b.min.x, b.max.z - b.min.z) < 0.6) continue;
        const cx = (b.min.x + b.max.x) / 2;
        const cz = (b.min.z + b.max.z) / 2;
        if (inPolygon(B, cx, cz)) continue;
        let best = Infinity;
        let who = 0;
        for (const q of posts) {
          const d = Math.hypot(Math.max(b.min.x - q.x, 0, q.x - b.max.x), Math.max(b.min.z - q.z, 0, q.z - b.max.z));
          if (d < best) (best = d), (who = q.id);
        }
        if (best > 24) continue;
        if (L.solids.some((o) => o !== s && o.box.min.y >= b.max.y - 0.05 && o.box.min.y <= b.max.y + 1.8 && o.box.min.x < b.max.x && o.box.max.x > b.min.x && o.box.min.z < b.max.z && o.box.max.z > b.min.z)) continue;
        let ground = -Infinity;
        for (let x = b.min.x - 1.5; x <= b.max.x + 1.5 + 1e-9; x += 0.5)
          for (let z = b.min.z - 1.5; z <= b.max.z + 1.5 + 1e-9; z += 0.5)
            if ((x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z) && hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG) ground = Math.max(ground, hf.height(x, z));
        const over = b.max.y - ground;
        if (over > 2.0) tops.push(`#${s.id} ${s.tag ?? s.material ?? ''} (${cx.toFixed(1)}, ${b.max.y.toFixed(1)}, ${cz.toFixed(1)}) ${over.toFixed(1)} m over; post #${who} ${best.toFixed(1)} m`);
      }
      console.log(
        `BOUNDS seed ${seed}: ${B.length} vertices; the open step round the spur's tip at x ${step?.x}, z ${step?.z}…${Z1} (the strip beyond it: ${strip} cells of 0.5 m); ${cells.length} forest cells, ${outside.length} outside, ${strayed.length} beyond the step not the village's, least to a closed edge ${least.toFixed(2)} m; south of the tip from the strip: ${south.length}\n` +
          `  HIGH TOPS OUTSIDE (the accepted limit, ${tops.length}): ${tops.join('; ') || 'none'}`,
      );
      expect(outside.slice(0, 20)).toEqual([]);
      expect(strayed.slice(0, 20)).toEqual([]);
      expect(near.slice(0, 20)).toEqual([]);
      expect(step).not.toBeNull();
      expect(B.some((p) => p.x === step!.x && p.z === Z1)).toBe(true);
      expect(south.slice(0, 20).map((p) => `(${p.x}, ${p.z}) ${hf.height(p.x, p.z).toFixed(1)}`)).toEqual([]);
      // THE GLADE IS CLEAR OF EVERY HUNTER's REACH TO BE FOUND (the lead's rule, from the boss reviewer's read): no post within
      // the phantom's "found" radius (2 m) + 1 m of any glade's edge, and no `hunter-hide` thicket overlapping a glade
      const glades = hunt.glades ?? [];
      let gap = Infinity;
      let gapAt = '';
      for (const g of glades)
        for (const q of posts) {
          const d = Math.hypot(q.x - g.pos.x, q.z - g.pos.z) - g.radius;
          if (d < gap) (gap = d), (gapAt = `#${q.id}`);
        }
      const hides = L.zones.filter((z) => z.tag === 'hunter-hide');
      const overlap = hides.filter((z) =>
        glades.some((g) => Math.hypot(Math.max(z.box.min.x - g.pos.x, 0, g.pos.x - z.box.max.x), Math.max(z.box.min.z - g.pos.z, 0, g.pos.z - z.box.max.z)) < g.radius),
      );
      console.log(`GLADE seed ${seed}: the smallest gap from a post to a glade's edge ${gap.toFixed(2)} m (${gapAt}); hides overlapping a glade ${overlap.length} of ${hides.length}`);
      expect(gap).toBeGreaterThanOrEqual(3);
      expect(overlap.map((z) => `#${z.id}`)).toEqual([]);
    });
});
