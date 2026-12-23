// THE HUNTERS' FOREST ON THE BUILT LEVEL (the lead's fd85add8 (6): the design's three measures as tests, on `buildJourney`;
// seed 1 by default, seeds 1–3 in the long form, the 12 seeds' counts logged):
//  (i)   FIRST NOTICE: the least-noticed WALK and SPRINT crossings from the stair's top to the climb wake ≥ 1 hunter in
//        their first 45 m and ≥ 3 in all (the radii: on a trail — within `trailHalf` of one or in a clearing — walk 9 m,
//        sprint 14 m; off the trails 12 m / 16 m; nothing is heard inside the glade);
//  (ii)  COVERAGE: ≥ 65 % of the floor within a walker's off-trail notice (12 m) of some hunter (the lead, for the bigger valley:
//        quiet ways through the canes are wanted);
//  (iii) THE PACK's REACH: the fewest hunters within 30 m of a floor point outside the glade's keep-out, logged (the lead dropped the
//        old bar of 3);
//  (iv)  NO HIGH TOP: no solid on the floor stands more than 2.0 m over the highest ground beside it (within 1 m) (a top the hunt cannot answer),
//        but the named ones out of everybody's reach (D6's slit: the spur's crest);
//  and the record: 38 hunters (none omitted on seeds 1–3), each a phantom naming the hunt, ≥ the posts' rules; ids kept.
// The route search is the design's (`hex3.py`): a Dijkstra over 1 m floor cells (a step ≤ 1.0 m of rise; diagonals only past
// two open sides), each cell's cost its length + 1000 × the hunters newly in notice there.
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { FOREST_DESIGN } from './forestHunt.design';
import { FOREST_HUNT, FOREST_HUNT_OF, inPolygon } from './forestHunt';
import { longForm } from './mode';
import { grid, leastNoticed, masks, RAD } from './forestHunt.testkit';

const T = { timeout: 900_000 };
const SEEDS = longForm() ? [1, 2, 3] : [1];

describe("the hunters' forest on the built level", () => {
  // (the bigger valley's step 1 is the lit way alone: no post in the design, nothing for these measures to read)
  for (const seed of SEEDS)
    it.skipIf(!FOREST_DESIGN.posts.length)(`seed ${seed}: ${FOREST_DESIGN.posts.length} hunters as drawn; first notice on every walking and sprinting crossing; ≥ 65 % covered; no high top`, T, () => {
      const L = buildJourney(seed);
      const rec = FOREST_HUNT_OF.get(L)!;
      const hunt = L.hunts!.find((q) => q.id === FOREST_HUNT.id)!;
      // the record
      const hunters = L.spawns.enemies.filter((e) => e.ambush?.hunt === FOREST_HUNT.id);
      expect(hunters.length).toBe(FOREST_DESIGN.posts.length);
      expect(rec.omitted).toEqual([]);
      for (const e of hunters) {
        expect(e.class).toBe('phantom');
        expect(inPolygon(hunt.bounds, e.pos.x, e.pos.z)).toBe(true);
        // (nobody within 30 m of either end of the crossing, within 24 m under the lookout, or within 20 m of a shrine)
        for (const [x, z, d] of [[103, 691, 30], [57, 691, 30], [53.5, 662.5, 24], ...L.checkpoints.filter((c) => c.shrine).map((c) => [c.pos.x, c.pos.z, 20])]) expect(Math.hypot(e.pos.x - x, e.pos.z - z), `#${e.id} and (${x}, ${z})`).toBeGreaterThanOrEqual(d);
      }
      for (const id of FOREST_HUNT.oldIds) expect(hunters.some((e) => e.id === id), `id ${id} re-posted`).toBe(true);
      expect(new Set(L.spawns.enemies.map((e) => e.id)).size).toBe(L.spawns.enemies.length);
      expect(hunt.trails.every((id) => (L.paths ?? []).filter((p) => p.id === id).length === 1)).toBe(true);
      expect(L.decor.filter((d) => d.kind === 'bamboo' && inPolygon(hunt.bounds, d.pos.x, d.pos.z))).toEqual([]);
      // (i) first notice
      const G = grid(L);
      const posts = hunters.map((e) => ({ x: e.pos.x, z: e.pos.z }));
      const S0 = FOREST_DESIGN.nodes.find((n) => n.id === 'S0')!;
      const walk = leastNoticed(G, masks(G, posts, 'walk'), S0.x, S0.z + 1);
      const sprint = leastNoticed(G, masks(G, posts, 'sprint'), S0.x, S0.z + 1);
      // (ii) coverage at a walker's off-trail notice; (iii) the pack's reach outside the glade's keep-out
      let floorN = 0;
      let covered = 0;
      let worst = { n: 99, at: '' };
      const glade = hunt.glades![0];
      for (let r = 0; r < G.R; r++)
        for (let c = 0; c < G.C; c++) {
          const k = r * G.C + c;
          if (!G.floor[k]) continue;
          const x = G.x0 + c + 0.5;
          const z = G.z0 + r + 0.5;
          floorN++;
          if (posts.some((p) => Math.hypot(p.x - x, p.z - z) <= RAD.walk[1])) covered++;
          if (r % 2 || c % 2 || Math.hypot(x - glade.pos.x, z - glade.pos.z) < glade.radius + FOREST_HUNT.post.gladeEdge) continue;
          const n = posts.filter((p) => Math.hypot(p.x - x, p.z - z) <= 30).length;
          if (n < worst.n) worst = { n, at: `(${x}, ${z})` };
        }
      // (iv) no high top: every solid on the floor, its top over the lowest ground within 1 m round it
      const hf = new Heightfield(L.terrain);
      const high: string[] = [];
      for (const s of L.solids) {
        const cx = (s.box.min.x + s.box.max.x) / 2;
        const cz = (s.box.min.z + s.box.max.z) / 2;
        if (!inPolygon(hunt.bounds, cx, cz) || s.tag === 'spur-slit') continue;
        // (the ground a body strikes from: the highest ground in the 1 m ring round it — a run gap's face, flush with its rim,
        // is no top over the rim, whatever the channel below)
        let lo = -Infinity;
        for (let x = s.box.min.x - 1; x <= s.box.max.x + 1 + 1e-9; x += 0.5)
          for (let z = s.box.min.z - 1; z <= s.box.max.z + 1 + 1e-9; z += 0.5) if (x < s.box.min.x || x > s.box.max.x || z < s.box.min.z || z > s.box.max.z) lo = Math.max(lo, hf.height(x, z));
        if (s.box.max.y - lo > 2.0) high.push(`#${s.id} ${s.tag} ${(s.box.max.y - lo).toFixed(2)} m at (${cx.toFixed(1)}, ${cz.toFixed(1)})`);
      }
      const cov = covered / floorN;
      console.log(
        `FOREST seed ${seed}: ${hunters.length} hunters (moved ${rec.hunters.filter((q) => q.moved > 0).length}, ≤ ${Math.max(...rec.hunters.map((q) => q.moved)).toFixed(1)} m); ` +
          `walk ${walk.len.toFixed(0)} m wakes ${walk.first45} in 45 m / ${walk.woken}; sprint ${sprint.len.toFixed(0)} m wakes ${sprint.first45} / ${sprint.woken}; ` +
          `covered ${(cov * 100).toFixed(1)} %; worst ${worst.n} within 30 m at ${worst.at}; high tops ${high.length}${high.length ? ': ' + high.join('; ') : ''}; ` +
          `hides plantable ≥ ${Math.min(...rec.hunters.map((q) => q.hide)).toFixed(2)}; removed ${rec.removed.solids.length} solids, ${rec.removed.decor} decor (bamboo ${rec.removed.bamboo}, buried outside ${rec.removed.buried}), ${rec.removed.zones.length} thickets`,
      );
      // (no bamboo stem left buried by the forest's ground: within 45 m of the bounds every stem's base is on the final ground)
      const sunk = L.decor.filter((d) => d.kind === 'bamboo' && Math.abs(d.pos.x - 4) < 120 && d.pos.z > 520 && d.pos.z < 730 && d.pos.y < hf.height(d.pos.x, d.pos.z) - 0.02);
      expect(sunk.map((d) => `#${d.id} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) ${(hf.height(d.pos.x, d.pos.z) - d.pos.y).toFixed(2)} m under`)).toEqual([]);
      expect(walk.first45).toBeGreaterThanOrEqual(1);
      expect(walk.woken).toBeGreaterThanOrEqual(3);
      expect(sprint.first45).toBeGreaterThanOrEqual(1);
      expect(sprint.woken).toBeGreaterThanOrEqual(3);
      expect(cov).toBeGreaterThanOrEqual(0.65);
      expect(high).toEqual([]);
      // (the hides: each with ≥ 40 % (10 m²) of its 5 × 5 m box plantable floor — off the trails and the clearings: World
      // Art's canes; it asks ≥ 4 m²)
      expect(rec.hunters.filter((q) => q.hide < 0.4).map((q) => `${q.id} ${q.hide}`)).toEqual([]);
    });
});
