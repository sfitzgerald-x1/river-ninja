// LEG 3's LESSON IS GONE AND NOTHING ELSE MOVED (./lesson.ts; the user: "Remove them"): the finished journey with the removal
// on against the same build with it off, record by record —
//  - exactly two solids (its faces) and three decor items (two banners, the flag line) are missing, their ids unused; every other
//    solid, zone, enemy, checkpoint, path, fort, river and section is identical, id and all; decor too, but for what stood in the dip,
//    lifted with the ground;
//  - the terrain differs only inside the lesson's bench, only upward, and there it is level with the bench: no hole, no lip;
//  - the real player walks, runs and sprints across the place, both ways, corner to corner, and in from the road and out,
//    without leaving the ground.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createPlayer } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
import { LESSON_GONE, LESSON_PLACE } from './lesson';

const B = LESSON_PLACE.bench;
const build = (on: boolean, seed: number): Level => {
  LESSON_GONE.on = on;
  try {
    return buildJourney(seed);
  } finally {
    LESSON_GONE.on = true;
  }
};
describe("leg 3's lesson is gone, its dip level, and nothing else moved", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}`, { timeout: 1_800_000 }, () => {
      const was = build(false, seed);
      const now = build(true, seed);
      const ids = new Set(now.solids.map((s) => s.id));
      const gone = was.solids.filter((s) => !ids.has(s.id));
      expect(gone.map((s) => [s.tag, s.box.min.x, s.box.max.x, +s.box.min.z.toFixed(1), +s.box.max.z.toFixed(1)])).toEqual([['run-rock', 21, 32, 430.5, 431.7], ['run-rock', 21, 32, 434.9, 436.1]]);
      expect(now.solids).toEqual(was.solids.filter((s) => ids.has(s.id)));
      const dids = new Set(now.decor.map((d) => d.id));
      expect(was.decor.filter((d) => !dids.has(d.id)).map((d) => `${d.kind}:${d.tag}`)).toEqual(['routeMarker:banner', 'routeMarker:banner', 'routeMarker:flags']);
      const a = new Heightfield(was.terrain);
      const b = new Heightfield(now.terrain);
      const lift = (x: number, z: number) => b.height(x, z) - a.height(x, z);
      const wasDecor = was.decor.filter((d) => dids.has(d.id));
      const lifted = wasDecor.filter((d) => lift(d.pos.x, d.pos.z) > 1e-6);
      now.decor.forEach((d, i) => {
        const w = wasDecor[i];
        const y = w.pos.y + Math.max(0, lift(w.pos.x, w.pos.z));
        if (d.id !== w.id || Math.abs(d.pos.y - y) > 1e-6) expect({ ...d }, `decor ${w.id}`).toEqual({ ...w, pos: { ...w.pos, y } });
      });
      for (const k of Object.keys(was) as (keyof Level)[]) if (!['solids', 'decor', 'terrain'].includes(k)) expect(now[k], `Level.${k}`).toEqual(was[k]);
      // the ground: inside the bench only, up only, level with it
      const t = now.terrain;
      let raised = 0;
      const bad: string[] = [];
      for (let i = 0; i < t.heights.length; i++) {
        const d = t.heights[i] - was.terrain.heights[i];
        if (d === 0) continue;
        raised++;
        const x = t.originX + (i % t.cols) * t.cellSize;
        const z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
        if (d < 0 || x < B.x0 || x > B.x1 || z < B.z0 || z > B.z1 || Math.abs(t.heights[i] - B.y) > 1e-6) bad.push(`(${x}, ${z}) ${was.terrain.heights[i].toFixed(2)} → ${t.heights[i].toFixed(2)}`);
      }
      expect(bad, 'ground changed outside the bench, downward, or not to its height').toEqual([]);
      expect(raised, 'the dip was filled').toBeGreaterThan(0);
      expect({ ...now.terrain, heights: 0 }).toEqual({ ...was.terrain, heights: 0 });
      let lo = Infinity;
      for (let x = B.x0 + 1; x <= B.x1 - 1; x += 0.5) for (let z = B.z0 + 1; z <= B.z1 - 1; z += 0.5) lo = Math.min(lo, b.height(x, z));
      expect(lo, 'the lowest ground left where the dip was').toBeGreaterThan(B.y - 0.05);
      // the real player over it
      const runs: string[] = [];
      // (the place is an alcove in the rim's cliff, x 21 … 35, z … 437, open to the road on its south side: along it both ways,
      // corner to corner, and in from the road and out again)
      const lines: [number, number, number, number][] = [[23, 433.3, 33, 433.3], [33, 433.3, 23, 433.3], [23, 431, 33, 434.8], [33, 431, 23, 434.8], [26, 429, 26, 434.8], [30, 434.8, 30, 429]];
      for (const [x0, z0, x1, z1] of lines)
        for (const gait of ['sneak', 'run', 'sprint'] as const) {
          const yaw = Math.atan2(x1 - x0, z1 - z0);
          const L = Math.hypot(x1 - x0, z1 - z0);
          const sim = new Sim(now);
          const p = createPlayer({ spawn: { x: x0, y: b.height(x0, z0) + 0.02, z: z0 }, yaw });
          sim.add(p);
          let air = 0;
          let far = 0;
          for (let f = 0; f < 900 && far < L; f++) {
            const i = emptyInput();
            i.move = { x: 0, y: 1 };
            i.cameraYaw = yaw;
            i.down.forward = true;
            if (gait !== 'run') i.down[gait] = true;
            sim.step(i, FIXED_DT);
            if (f > 3 && !p.motor.grounded) air++;
            far = (p.pos.x - x0) * Math.sin(yaw) + (p.pos.z - z0) * Math.cos(yaw);
          }
          if (far < L || air) runs.push(`${gait} (${x0}, ${z0}) → (${x1}, ${z1}): ${far.toFixed(1)} of ${L.toFixed(1)} m, ${air} ticks in the air`);
        }
      console.log(`LESSON GONE seed ${seed}: ids left unused ${gone.map((s) => `#${s.id}`).join(' ')}; ${raised} vertices raised; ${lifted.length} decor lifted; lowest ground ${lo.toFixed(2)}`);
      expect(runs, 'a walk across the place stopped or left the ground').toEqual([]);
    });
});
