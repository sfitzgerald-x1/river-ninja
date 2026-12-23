// CUTTING THROUGH THE BAMBOO IS NO SHORTCUT (Hunt Bench: straight from the start to the first bridge took a runner 17 s and no heart,
// the lit way 37 s and one). The row, from the forest owner and the mechanics lead: between ANY two points of the short way the
// quickest line through the bamboo saves at most 1.0 s at a run and nothing at a sprint. Both sides are measured by the same
// ruler (`quickWay`) and both may use the inside of every bend: the trail is the open ground alone, the cut is open ground and bamboo.
import { describe, expect, it } from 'vitest';
import { Sim } from '../../core/sim';
import { buildJourney } from '../ascent/journey';
import { FOREST_DESIGN } from './forestHunt.design';
import { quickMap, quickWay, wayText, type QuickMap, type QuickWay, type XZ } from './quickWay.testkit';
import { evenly } from './smoothWay';

const RUN = 8.5;
const SPRINT = 12.5;
/** m of depth that slow him as wading does (about 5 m/s), at a run and at a sprint: the search itself knows no water */
const WADE: Record<number, number> = { [RUN]: 2.24, [SPRINT]: 2.37 };
/** m: ground this shallow still counts as the trail's own edge */
const EDGE = 0.35;
/** the pairs of places a player is most tempted to cut between (the map the captain approved) */
const PAIRS = [['S0', 'B1W'], ['S0', 'J12'], ['S0', 'J13'], ['S0', 'J8'], ['J1', 'J3'], ['J1', 'J8'], ['J3', 'J13'], ['J8', 'J12'], ['J8', 'J13'], ['J5', 'B1W']] as const;

describe('no shortcut through the bamboo', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the short way costs what its quickest cut costs`, { timeout: 900_000 }, () => {
      const L = buildJourney(seed);
      const sim = new Sim(L);
      const wet = (x: number, z: number) => !!sim.physics.waterAt(x, z) && !L.solids.some((s) => s.tag === 'bridge' && x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z);
      const m = quickMap(sim, { x0: -66, z0: 557, x1: 92, z1: 657 }, { cell: 0.5 });
      const cell = (x: number, z: number) => Math.min(m.rows - 1, Math.max(0, Math.floor((z - m.bounds.z0) / m.cell))) * m.cols + Math.min(m.cols - 1, Math.max(0, Math.floor((x - m.bounds.x0) / m.cell)));
      const water = Array.from(m.depth, (_, i) => wet(m.bounds.x0 + ((i % m.cols) + 0.5) * m.cell, m.bounds.z0 + (Math.floor(i / m.cols) + 0.5) * m.cell));
      const shut = (x: number, z: number) => water[cell(x, z)] || m.depth[cell(x, z)] > EDGE;
      const maps = Object.fromEntries([RUN, SPRINT].map((pace) => [pace, { ...m, depth: Float64Array.from(m.depth, (d, i) => (water[i] ? Math.max(d, WADE[pace]) : d)) }])) as Record<number, QuickMap>;
      const way = (pace: number, p: XZ, q: XZ, trailOnly = false): QuickWay | null => quickWay(maps[pace], p, q, { pace, ...(trailOnly ? { blocked: shut } : {}) });
      const points = (W: readonly string[]) => {
        const out: XZ[] = [];
        for (let i = 0; i + 1 < W.length; i++) {
          const t = FOREST_DESIGN.trails.find((q) => (q.a === W[i] && q.b === W[i + 1]) || (q.b === W[i] && q.a === W[i + 1]))!;
          const p = L.paths!.find((q) => q.id === `forest-trail-${t.a}-${t.b}`)!.points.map((q): XZ => [q.x, q.z]);
          out.push(...(t.a === W[i] ? p : p.reverse()).slice(i ? 1 : 0));
        }
        return out;
      };
      const line = evenly(points(FOREST_DESIGN.secondWay) as [number, number][], 1);
      const metres = line.length - 1;
      const stops = [...Array.from({ length: Math.floor(metres / 12) + 1 }, (_, i) => i * 12).filter((i) => i < metres - 6), metres];
      const worst: Record<number, { saves: number; text: string }> = { [RUN]: { saves: 0, text: '' }, [SPRINT]: { saves: 0, text: '' } };
      const lost: string[] = [];
      for (const pace of [RUN, SPRINT])
        for (let a = 0; a < stops.length; a++)
          for (let b = a + 1; b < stops.length; b++) {
            if (stops[b] - stops[a] < 14) continue;
            const [p, q] = [line[stops[a]], line[stops[b]]];
            const trail = way(pace, p, q, true);
            const any = way(pace, p, q)!;
            if (!trail) { lost.push(`${stops[a]} to ${stops[b]} m`); continue; }
            const saves = trail.secs - any.secs;
            if (saves > worst[pace].saves) worst[pace] = { saves, text: `${stops[a]} to ${stops[b]} m: trail ${trail.secs.toFixed(1)} s, cut ${wayText(any)}` };
          }
      const all = way(RUN, line[0], line[metres])!;
      console.log(`CUT seed ${seed}: the short way ${metres} m, quickest ${all.secs.toFixed(1)} s at a run; the best cut between any two of its points saves ${worst[RUN].saves.toFixed(2)} s at a run (${worst[RUN].text}), ${worst[SPRINT].saves.toFixed(2)} s at a sprint (${worst[SPRINT].text})`);
      // (for the record, not a bar: the ten tempting pairs)
      const at = (id: string): XZ => { const n = FOREST_DESIGN.nodes.find((q) => q.id === id)!; return [n.x, n.z]; };
      for (const [a, b] of PAIRS) {
        const trail = way(RUN, at(a), at(b), true);
        const any = way(RUN, at(a), at(b));
        const thick = any ? any.path.filter(([x, z]) => shut(x, z)).length / any.path.length : 0;
        console.log(`PAIR seed ${seed} ${a} to ${b}: straight ${Math.hypot(at(a)[0] - at(b)[0], at(a)[1] - at(b)[1]).toFixed(0)} m; open ground ${trail?.secs.toFixed(1) ?? 'none'} s, any ${wayText(any)}, ${(thick * 100).toFixed(0)} % of it in bamboo`);
      }
      expect(lost, 'the short way is open from end to end').toEqual([]);
      expect(worst[RUN].saves, worst[RUN].text).toBeLessThanOrEqual(1.0);
      // (0.1 s: one cell's rounding at the edge of the open ground)
      expect(worst[SPRINT].saves, worst[SPRINT].text).toBeLessThanOrEqual(0.1);
    });
});
