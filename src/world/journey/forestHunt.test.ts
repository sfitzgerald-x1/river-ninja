// THE HUNTERS' FOREST ON THE BUILT LEVEL (the lead's fd85add8 (6): the design's three measures as tests, on `buildJourney`;
// seed 1 by default, seeds 1–3 in the long form, the 12 seeds' counts logged):
//  (i)   FIRST NOTICE: the least-noticed WALK and SPRINT crossings from the stair's top to the climb wake ≥ 1 hunter in
//        their first 45 m; the walk is noticed by ≥ 3 in all, camps, blues and ronin counted, ≥ 2 of them hunters, the sprint
//        wakes ≥ 3 hunters (the radii: on a trail — within `trailHalf` of one or in a clearing — walk 9 m,
//        sprint 14 m; off the trails 12 m / 16 m; nothing is heard inside the glade);
//  (ii)  COVERAGE: ≥ 65 % of the floor within a walker's off-trail notice (12 m) of some hunter (the lead, for the bigger valley:
//        quiet ways through the canes are wanted);
//  (iii) THE PACK's REACH: the fewest hunters within 30 m of a floor point outside the glade's keep-out, logged (the lead dropped the
//        old bar of 3);
//  (iv)  NO HIGH TOP: no solid on the floor stands more than 2.0 m over the highest ground beside it (within 1 m) (a top the hunt cannot answer),
//        but the named ones out of everybody's reach (D6's slit: the spur's crest);
//  and the record: 38 hunters (none omitted on seeds 1–3), each a phantom naming the hunt, ≥ the posts' rules; ids and groups the design's own.
// The route search is the design's (`hex3.py`): a Dijkstra over 1 m floor cells (a step ≤ 1.0 m of rise; diagonals only past
// two open sides), each cell's cost its length + 1000 × the hunters newly in notice there.
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { FOREST_DESIGN } from './forestHunt.design';
import { FOREST_HUNT, FOREST_HUNT_OF, huntReach, inPolygon } from './forestHunt';
import { longForm } from './mode';
import { both, grid, leastNoticed, masks, noticedOn, RAD, watched } from './forestHunt.testkit';

const T = { timeout: 900_000 };
const SEEDS = longForm() ? [1, 2, 3] : [1];

describe("the hunters' forest on the built level", () => {
  it('every hunter has an id and a group of his own for good, none of the old forest phantoms among them', () => {
    const P = FOREST_DESIGN.posts;
    expect(new Set(P.map((p) => p.id)).size, 'every id once').toBe(P.length);
    expect(P.filter((p) => p.id < 2400 || (FOREST_HUNT.oldIds as readonly number[]).includes(p.id)).map((p) => p.id), 'from 2400 up, no old one').toEqual([]);
    expect(P.filter((p) => p.kind === 'lone' && P.some((q) => q !== p && q.group === p.group)).map((p) => p.id), 'a lone hunter shares his group with nobody').toEqual([]);
    // (the save knows them by these numbers: the pairs as they were first given. A post may move or go; its number stays his)
    expect(P.filter((p) => p.id < 2438 && p.group !== p.id - 2000).map((p) => p.id)).toEqual([]);
  });

  // (the bigger valley's step 1 is the lit way alone: no post in the design, nothing for these measures to read)
  for (const seed of SEEDS)
    it.skipIf(!FOREST_DESIGN.posts.length)(`seed ${seed}: ${FOREST_DESIGN.posts.length} hunters as drawn; first notice on every walking and sprinting crossing; ≥ 65 % covered; no high top`, T, () => {
      const L = buildJourney(seed);
      const rec = FOREST_HUNT_OF.get(L)!;
      const hunt = L.hunts!.find((q) => q.id === FOREST_HUNT.id)!;
      // the record
      const ground = new Heightfield(L.terrain);
      const hunters = L.spawns.enemies.filter((e) => e.ambush?.hunt === FOREST_HUNT.id);
      expect(rec.omitted).toEqual([]);
      expect(hunters.length).toBe(FOREST_DESIGN.posts.length);
      for (const e of hunters) {
        expect(e.class).toBe('phantom');
        // (on the FINISHED ground: steps that run after this one still shape it)
        expect(Math.abs(e.pos.y - ground.height(e.pos.x, e.pos.z)), `#${e.id} off the ground at (${e.pos.x}, ${e.pos.z})`).toBeLessThan(0.1);
        expect(inPolygon(hunt.bounds, e.pos.x, e.pos.z)).toBe(true);
        // (nobody within 30 m of either end of the crossing, within 24 m under the lookout, or within 20 m of a shrine)
        for (const [x, z, d] of [[103, 691, 30], [57, 691, 30], [53.9, 658.5, 28], ...L.checkpoints.filter((c) => c.shrine).map((c) => [c.pos.x, c.pos.z, 20])]) expect(Math.hypot(e.pos.x - x, e.pos.z - z), `#${e.id} and (${x}, ${z})`).toBeGreaterThanOrEqual(d);
      }
      // (the save knows them by these: each hunter has the id and the group the design writes for him, none of the old phantoms' comes back)
      for (const e of hunters) {
        const p = FOREST_DESIGN.posts.find((q) => q.id === e.id);
        expect(p?.group, `#${e.id}: his own group`).toBe(e.groupId);
        expect(Math.hypot(e.pos.x - p!.x, e.pos.z - p!.z), `#${e.id} at his own post`).toBeLessThanOrEqual(FOREST_HUNT.post.search + 0.01);
      }
      // (the quiet place where he comes back after the Hollow Ronin's fall: the hunt's circle lies on the level's own exit, clear of
      // the glade, and no hunter's post is inside: the hunt's rule does not look at posts)
      const exit = L.checkpoints.find((c) => c.bossExit === 3)!;
      const quiet = hunt.quiet ?? [];
      expect(quiet.map((q) => [q.pos.x, q.pos.z, q.radius])).toEqual([[exit.pos.x, exit.pos.z, 24]]);
      for (const q of quiet) {
        for (const g of hunt.glades!) expect(Math.hypot(g.pos.x - q.pos.x, g.pos.z - q.pos.z)).toBeGreaterThan(g.radius + q.radius);
        const far = hunters.map((e) => ({ id: e.id, d: Math.hypot(e.pos.x - q.pos.x, e.pos.z - q.pos.z) })).sort((a, b) => a.d - b.d);
        console.log(`FOREST seed ${seed}: nearest to the Hollow Ronin's exit ${far.slice(0, 4).map((f) => `#${f.id} ${f.d.toFixed(1)} m`).join(', ')}`);
        expect(far.filter((f) => f.d <= q.radius)).toEqual([]);
      }
      expect(L.spawns.enemies.filter((e) => (FOREST_HUNT.oldIds as readonly number[]).includes(e.id)).map((e) => e.id)).toEqual([]);
      expect(new Set(L.spawns.enemies.map((e) => e.id)).size).toBe(L.spawns.enemies.length);
      expect(hunt.trails.every((id) => (L.paths ?? []).filter((p) => p.id === id).length === 1)).toBe(true);
      expect(L.decor.filter((d) => d.kind === 'bamboo' && inPolygon(hunt.bounds, d.pos.x, d.pos.z))).toEqual([]);
      // (i) first notice
      const G = grid(L);
      const posts = hunters.map((e) => ({ x: e.pos.x, z: e.pos.z }));
      const S0 = FOREST_DESIGN.nodes.find((n) => n.id === 'S0')!;
      // (the lead, 2026-12-22: the quietest WALK is sought with everybody counted — each hunter one, each camp, blue and ronin one)
      const N = posts.length;
      const M = both(masks(G, posts, 'walk'), watched(L, G, 'walk'), N);
      const walk = leastNoticed(G, M, S0.x, S0.z + 1);
      const met = noticedOn(G, M, walk.points, N);
      // (for information: the sneak is the stealth the bamboo rewards)
      const MS = both(masks(G, hunters.map((e) => ({ x: e.pos.x, z: e.pos.z, yaw: e.yaw })), 'sneak'), watched(L, G, 'sneak'), N);
      const sneak = leastNoticed(G, MS, S0.x, S0.z + 1);
      const missed = noticedOn(G, MS, sneak.points, N);
      console.log(
        `QUIET seed ${seed}: walk ${walk.len.toFixed(0)} m, noticed by ${met.hunters} hunters + ${met.watchers.join(', ') || 'nobody else'}; sneak ${sneak.len.toFixed(0)} m, ${missed.hunters} hunters + ${missed.watchers.join(', ') || 'nobody else'}; ` +
          `the walk ${walk.points.filter((_, i) => i % 8 === 0).map((q) => `(${Math.round(q.x)}, ${Math.round(q.z)})`).join(' ')}`,
      );
      const sprint = leastNoticed(G, masks(G, posts, 'sprint'), S0.x, S0.z + 1);
      // (ii) COVERED GROUND, the lead's definition: the share of the floor on which a hunter's strike may open on the player, at a walker's
      // off-trail notice. Left out of both halves is only what the rules close to a strike: the lantern glade, the quiet place at the Hollow
      // Ronin's exit, and the Mourners' bank, x over
      // 80 and z under 595 (a heart battle's ground; also while the graveyard is off: the dead end of a side trail, off both ways to the
      // first bridge, so a quiet pocket and no quiet way through). Where merely no hunter stands (the lookout, round the cave) it counts.
      // (iii) the pack's reach outside the glade's keep-out
      const closed = (x: number, z: number) => (x > 80 && z < 595) || [...hunt.glades!, ...(hunt.quiet ?? [])].some((q) => Math.hypot(q.pos.x - x, q.pos.z - z) <= q.radius);
      let floorN = 0;
      let covered = 0;
      const all = { n: 0, covered: 0 };
      let worst = { n: 99, at: '' };
      const glade = hunt.glades![0];
      for (let r = 0; r < G.R; r++)
        for (let c = 0; c < G.C; c++) {
          const k = r * G.C + c;
          if (!G.floor[k]) continue;
          const x = G.x0 + c + 0.5;
          const z = G.z0 + r + 0.5;
          const heard = posts.some((p) => Math.hypot(p.x - x, p.z - z) <= RAD.walk[1]) ? 1 : 0;
          all.n++;
          all.covered += heard;
          if (!closed(x, z)) {
            floorN++;
            covered += heard;
          }
          if (r % 2 || c % 2 || Math.hypot(x - glade.pos.x, z - glade.pos.z) < glade.radius + FOREST_HUNT.post.gladeEdge) continue;
          const n = posts.filter((p) => Math.hypot(p.x - x, p.z - z) <= 30).length;
          if (n < worst.n) worst = { n, at: `(${x}, ${z})` };
        }
      // (iv) no high top: every solid on the floor, its top over the lowest ground within 1 m round it
      const hf = new Heightfield(L.terrain);
      const reach = huntReach(L);
      const high: string[] = [];
      for (const s of L.solids) {
        const cx = (s.box.min.x + s.box.max.x) / 2;
        const cz = (s.box.min.z + s.box.max.z) / 2;
        if (!inPolygon(hunt.bounds, cx, cz) || s.tag === 'spur-slit') continue;
        // (up on the cliff's edge, over the bounds' margin: ≥ 6.8 m sheer over all the maze's ground beside it, out of the
        // player's reach from below, as forestTops has it: the lookout's ledge is no top of the maze's)
        let foot = -Infinity;
        for (let x = s.box.min.x - 1.5; x <= s.box.max.x + 1.5 + 1e-9; x += 0.5)
          for (let z = s.box.min.z - 1.5; z <= s.box.max.z + 1.5 + 1e-9; z += 0.5) if (reach.has(x, z)) foot = Math.max(foot, hf.height(x, z));
        if (s.box.max.y - foot >= 6.8) continue;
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
          `covered ${(cov * 100).toFixed(1)} % of the floor open to a strike (${((all.covered / all.n) * 100).toFixed(1)} % of all); worst ${worst.n} within 30 m at ${worst.at}; high tops ${high.length}${high.length ? ': ' + high.join('; ') : ''}; ` +
          `hides plantable ≥ ${Math.min(...rec.hunters.map((q) => q.hide)).toFixed(2)}; removed ${rec.removed.solids.length} solids, ${rec.removed.decor} decor (bamboo ${rec.removed.bamboo}, buried outside ${rec.removed.buried}), ${rec.removed.zones.length} thickets`,
      );
      // (no bamboo stem left buried by the forest's ground: within 45 m of the bounds every stem's base is on the final ground)
      const sunk = L.decor.filter((d) => d.kind === 'bamboo' && Math.abs(d.pos.x - 4) < 120 && d.pos.z > 520 && d.pos.z < 730 && d.pos.y < hf.height(d.pos.x, d.pos.z) - 0.02);
      expect(sunk.map((d) => `#${d.id} (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) ${(hf.height(d.pos.x, d.pos.z) - d.pos.y).toFixed(2)} m under`)).toEqual([]);
      expect(walk.first45).toBeGreaterThanOrEqual(1);
      expect(met.hunters + met.watchers.length).toBeGreaterThanOrEqual(3);
      expect(met.hunters).toBeGreaterThanOrEqual(2);
      expect(sprint.first45).toBeGreaterThanOrEqual(1);
      expect(sprint.woken).toBeGreaterThanOrEqual(3);
      expect(cov).toBeGreaterThanOrEqual(0.65);
      expect(high).toEqual([]);
      // (the hides: each with ≥ 40 % (10 m²) of its 5 × 5 m box plantable floor — off the trails and the clearings: World
      // Art's canes; it asks ≥ 4 m²)
      expect(rec.hunters.filter((q) => q.hide < 0.4).map((q) => `${q.id} ${q.hide}`)).toEqual([]);
    });
});
