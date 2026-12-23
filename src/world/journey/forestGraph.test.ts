// THE FOREST's ROUTE GRAPH (`forestGraph`, the enemies coder's `MazeGraph`) on the built level, seed 1 (seeds 1–3 long):
// its `main` edges join the start to the goal in order; every edge's ends are nodes; every dead end is a leaf; every `walk`
// edge is WALKABLE on the built ground (its trail sampled every 0.5 m: no rise over 0.6 m in a step, no solid standing
// across it at a body's height); each hide is a `thicket` node with its box and two `sneak` edges (in, and on to its
// hunter); GS → GN a plain `walk`.
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { forestGraph } from './forestGraph';
import { FOREST_DESIGN } from './forestHunt.design';
import { longForm } from './mode';

describe("the forest's route graph", () => {
  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: main joins start to goal; leaves are dead ends; every walk walkable; a thicket per hide; GS → GN a walk`, { timeout: 600_000 }, () => {
      const L = buildJourney(seed);
      const G = forestGraph(L);
      const ids = new Set(G.nodes.map((n) => n.id));
      expect(ids.size).toBe(G.nodes.length);
      for (const e of G.edges) expect(ids.has(e.from) && ids.has(e.to), `${e.from} → ${e.to}`).toBe(true);
      // main: one chain from start to goal
      const main = G.edges.filter((e) => e.main);
      let at = G.start;
      const seen = new Set<string>([at]);
      for (;;) {
        const nx = main.find((e) => e.from === at);
        if (!nx) break;
        expect(seen.has(nx.to), `main loops at ${nx.to}`).toBe(false);
        seen.add(nx.to);
        at = nx.to;
      }
      expect(at).toBe(G.goal);
      expect(seen.size - 1).toBe(main.length);
      // dead ends: leaves of the walk graph
      for (const n of G.nodes.filter((q) => q.kind === 'deadEnd')) expect(G.edges.filter((e) => e.kind === 'walk' && (e.from === n.id || e.to === n.id)).length, n.id).toBe(1);
      // every walk walkable
      const phys = new PhysicsWorld(L);
      const hf = new Heightfield(L.terrain);
      const bad: string[] = [];
      // (each trail's walk; GS → GN has no path: `forestRunGap.test.ts` walks it)
      // (the crossing of the gorge is no walk: it keeps its two ends and has its own rows)
      const gaps = new Set(FOREST_DESIGN.trails.filter((t) => t.gap).map((t) => `forest-trail-${t.a}-${t.b}`));
      for (const e of G.edges.filter((q) => q.kind === 'walk' && q.path && !gaps.has(q.path))) {
        const p = (L.paths ?? []).find((q) => q.id === e.path)!;
        let prev: number | null = null;
        for (let i = 0; i + 1 < p.points.length; i++) {
          const a = p.points[i];
          const b = p.points[i + 1];
          const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
          for (let k = 0; k <= n; k++) {
            const x = a.x + ((b.x - a.x) * k) / n;
            const z = a.z + ((b.z - a.z) * k) / n;
            const y: number = phys.groundHeight(x, z, (prev ?? a.y) + 1.2).y;
            if (prev !== null && y - prev > 0.6) bad.push(`${e.path} rises ${(y - prev).toFixed(2)} m at (${x.toFixed(1)}, ${z.toFixed(1)})`);
            // (the ground under an earth trail no steeper than 45°: a walker stops near the 50° limit — the movement coder's row)
            if (p.surface === 'earth' && hf.slopeDeg(x, z) > 45) bad.push(`${e.path} on ${hf.slopeDeg(x, z).toFixed(0)}° ground at (${x.toFixed(1)}, ${z.toFixed(1)})`);
            const block = L.solids.find((s) => x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z && s.box.min.y < y + 1.6 && s.box.max.y > y + 0.6);
            if (block) bad.push(`${e.path} crosses #${block.id} ${block.tag} at (${x.toFixed(1)}, ${z.toFixed(1)})`);
            prev = y;
          }
        }
      }
      const thickets = G.nodes.filter((n) => n.kind === 'thicket');
      const hides = L.zones.filter((z) => z.kind === 'thicket' && z.tag === 'hunter-hide');
      console.log(`GRAPH seed ${seed}: ${G.nodes.length} nodes, ${G.edges.length} edges (${main.length} main, ${G.edges.filter((e) => e.kind === 'walk').length} walk, ${G.edges.filter((e) => e.kind === 'sneak').length} sneak, ${G.edges.filter((e) => e.kind === 'climb').length} climb); ${thickets.length} thickets; unwalkable ${bad.length}${bad.length ? ': ' + bad.slice(0, 6).join('; ') : ''}`);
      expect(bad).toEqual([]);
      expect(thickets.length).toBe(hides.length);
      for (const t of thickets) expect(t.box).toBeTruthy();
      expect(G.edges.filter((e) => e.kind === 'sneak').length).toBe(2 * hides.length);
      // (GS → GN: a plain walk; the run gap is out of the forest — `forestRunGap.ts`)
      const gap = G.edges.find((e) => e.from === 'GS' && e.to === 'GN');
      // (only while the design has it: the bigger valley's step 1 is the lit way alone)
      expect(gap?.kind).toBe(FOREST_DESIGN.gap ? 'walk' : undefined);
      expect(gap?.recipe).toBeUndefined();
    });
});
