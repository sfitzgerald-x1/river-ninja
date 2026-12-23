// LEG 3's LESSON IS GONE AND NOTHING ELSE MOVED (./lesson.ts; the user: "Remove them"): the finished journey with the removal
// on against the same build with it off (which is the level before the removal, record for record: its route too), record by record —
//  - exactly two solids (its faces) and three decor items (two banners, the flag line) are missing, their ids unused; every other
//    solid, zone, enemy, checkpoint, path, fort, river and section is identical, id and all; decor too, but for the brush that
//    stood in the dip, which stands on the new ground (the only heights that may change);
//  - the `lesson` route is missing and no other route changed, its number neither (Sol on #490: in the composed preview the two
//    gorge routes had slid down by one);
//  - the terrain differs only inside the lesson's bench, only upward, and there it is level with the bench: no hole, no lip;
//  - the real player walks, runs and sprints across the place, both ways, corner to corner, and in from the road and out,
//    without leaving the ground.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { createPlayer } from '../../mechanics/player';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { composeLeg3 } from './compose';
import { LESSON_GONE, LESSON_PLACE, removeLesson } from './lesson';

const B = LESSON_PLACE.bench;
const build = (on: boolean, seed: number, make: (seed: number) => Level = buildJourney): Level => {
  LESSON_GONE.on = on;
  try {
    return make(seed);
  } finally {
    LESSON_GONE.on = true;
  }
};
/** every route but the lesson's as it was, in its order, under its own number; the lesson's own number unused. (Only the composed
 *  preview lists the legs' routes; the finished journey never listed this one.) */
const routesKept = (was: Level, now: Level, listed: boolean) => {
  const lesson = (was.routes ?? []).filter((r) => r.kind === 'lesson');
  expect(lesson.length, 'the lesson in the level before').toBe(listed ? 1 : 0);
  expect(now.routes).toEqual((was.routes ?? []).filter((r) => r.kind !== 'lesson'));
  if (!listed) return;
  expect((now.routes ?? []).some((r) => r.id === lesson[0].id), 'its number is not used again').toBe(false);
  expect((now.routes ?? []).some((r) => r.id > lesson[0].id), 'routes numbered after it').toBe(true);
};
type Decor = Level['decor'][number];
/** the ids of the decor that is not what it was in every field, its height raised with the ground under it */
const decorMoved = (was: readonly Decor[], now: readonly Decor[], lift: (x: number, z: number) => number): number[] => {
  expect(now.length, 'decor items').toBe(was.length);
  const flat = (d: Decor) => JSON.stringify({ ...d, pos: { ...d.pos, y: 0 } });
  return was.filter((w, i) => flat(w) !== flat(now[i]) || Math.abs(now[i].pos.y - w.pos.y - Math.max(0, lift(w.pos.x, w.pos.z))) > 1e-6).map((w) => w.id);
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
      routesKept(was, now, false);
      if (seed === 1) routesKept(build(false, seed, (q) => composeLeg3(q).level), build(true, seed, (q) => composeLeg3(q).level), true);
      const a = new Heightfield(was.terrain);
      const b = new Heightfield(now.terrain);
      const lift = (x: number, z: number) => b.height(x, z) - a.height(x, z);
      const wasDecor = was.decor.filter((d) => dids.has(d.id));
      const lifted = wasDecor.filter((d) => lift(d.pos.x, d.pos.z) > 1e-6);
      expect(lifted.length, 'brush stood in the dip').toBeGreaterThan(0);
      // (only plants are lifted: a tree there would stand on the new ground with its trunk's solid buried under it)
      const mid = (s: Level['solids'][number], k: 'x' | 'z') => (s.box.min[k] + s.box.max[k]) / 2;
      expect(now.solids.filter((s) => s.tag === 'trunk' && lift(mid(s, 'x'), mid(s, 'z')) > 1e-6).map((s) => s.id), 'trunks on raised ground').toEqual([]);
      // (THE REMOVAL CHECKS ITSELF: it knows its pieces by identity, so on a level whose boxes are copies it must fail, not pass them by)
      const copies = { ...was, solids: was.solids.map((s) => ({ ...s, box: structuredClone(s.box) })) };
      expect(() => removeLesson(copies, JOURNEY_PARTS.get(was)!.legs)).toThrow(/found 0 of 2 solids/);
      expect(now.decor.filter((d, i) => d.pos.y !== wasDecor[i].pos.y && !lifted.includes(wasDecor[i])).map((d) => d.id), 'a height changed off the fill').toEqual([]);
      // (every field of every plant and flag that stays, not only its number and height: Sol on #490)
      expect(decorMoved(wasDecor, now.decor, lift), 'decor that is not as it was').toEqual([]);
      const k = Math.floor(now.decor.length / 2);
      const with1 = (d: Decor) => now.decor.map((q, i) => (i === k ? d : q));
      const one = now.decor[k];
      for (const [what, d] of [['moved', { ...one, pos: { ...one.pos, x: one.pos.x + 0.1 } }], ['resized', { ...one, scale: (one.scale ?? 1) * 1.1 }], ['of another tag', { ...one, tag: 'something-else' }]] as [string, Decor][])
        expect(decorMoved(wasDecor, with1(d), lift), `one ${what}`).toEqual([one.id]);
      for (const k of Object.keys(was) as (keyof Level)[]) if (!['solids', 'decor', 'terrain', 'routes'].includes(k)) expect(now[k], `Level.${k}`).toEqual(was[k]);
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
