// THE LOWER RIVER CAN BE WADED (`valleyRiver.ts`), on the finished journey against the same level without it:
//  - DEPTH: nowhere deeper than 0.7 m from z 550 to 656, every 25 cm across its whole width, nor than a hunter wades (0.8 m) from there to where the
//    gorge's return takes him back: no place in it is his alone;
//  - ONLY THE BED: raised only, only under this river's own water, and never up to its surface; the rivers, falls, zones, solids, paths and
//    checkpoints are the same. The hunters are laid after it: whether one of them stands elsewhere is printed.
// Seeds 1 – 3; JOURNEY_LONG=1: 1 – 12.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { VALLEY_RIVER as R, VALLEY_RIVER_OF } from './valleyRiver';

const built = (seed: number, on: boolean): Level => {
  R.on = on;
  try {
    return buildJourney(seed);
  } finally {
    R.on = true;
  }
};
describe('the lower river is waded', () => {
  for (const seed of longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3])
    it(`seed ${seed}`, () => {
      const [off, on] = [built(seed, false), built(seed, true)];
      const bad: string[] = [];
      const note = (s: string) => bad.length < 30 && bad.push(s);
      const main = (w: ReturnType<PhysicsWorld['waterAt']>) => !!w && Math.max(...w.river.widths) >= 6;
      /** the deepest water of each 10 m, from the old fall to the cliff */
      const depths = (L: Level) => {
        const w = new PhysicsWorld({ ...L, solids: [], zones: [] });
        const out = new Map<number, [number, number, number]>();
        for (let z = 530; z <= R.z1; z += 0.25)
          for (let x = 40; x <= 110; x += 0.25) {
            const q = w.waterAt(x, z);
            const k = Math.floor(z / 10) * 10;
            if (main(q) && q!.depth > (out.get(k)?.[0] ?? 0)) out.set(k, [q!.depth, x, z]);
          }
        return out;
      };
      const [a, b] = [depths(off), depths(on)];
      const water = new PhysicsWorld({ ...on, solids: [], zones: [] });
      for (let z = R.z0; z <= R.z1; z += 0.25)
        for (let x = 40; x <= 110; x += 0.25) {
          const q = water.waterAt(x, z);
          if (main(q) && q!.depth > R.limit + 1e-6) note(`${q!.depth.toFixed(2)} m deep at (${x}, ${z})`);
        }
      const back = on.zones.filter((q) => q.kind === 'deepWater' && (q.tag === 'valley gorge' || q.tag === 'valley gorge mouth'));
      expect(back.length, "the gorge's return and its mouth").toBeGreaterThan(1);
      // (and only the river lies in its first stretch, before the cut: a body on either bank does not touch it)
      const ground = new Heightfield(on.terrain);
      for (const { box: b } of back.filter((q) => q.tag === 'valley gorge mouth'))
        for (let z = b.min.z - 0.35; z <= Math.min(b.max.z, 658); z += 0.1)
          for (let x = b.min.x - 0.35; x <= b.max.x + 0.35; x += 0.1) {
            const y = ground.height(x, z);
            if (y < b.max.y && !water.waterAt(x, z)) note(`dry ground in the return at (${x.toFixed(1)}, ${y.toFixed(2)}, ${z.toFixed(1)})`);
          }
      let mouth = 0;
      for (let z = R.z1; z <= 661; z += 0.05)
        for (let x = 40; x <= 110; x += 0.25) {
          const q = water.waterAt(x, z);
          if (!main(q) || back.some(({ box: b }) => x > b.min.x - 0.35 && x < b.max.x + 0.35 && z > b.min.z - 0.35 && z < b.max.z + 0.35)) continue;
          mouth = Math.max(mouth, q!.depth);
          if (q!.depth > 0.8) note(`${q!.depth.toFixed(2)} m deep at (${x}, ${z.toFixed(2)}), before the gorge's return`);
        }
      const t = on.terrain;
      const hf = new Heightfield(off.terrain);
      const was = new PhysicsWorld({ ...off, solids: [], zones: [] });
      let [n, most, top] = [0, 0, -Infinity];
      t.heights.forEach((h, i) => {
        const d = h - off.terrain.heights[i];
        if (d === 0) return;
        n++;
        most = Math.max(most, d);
        top = Math.max(top, h);
        const [x, z] = [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize];
        const w = was.waterAt(x, z);
        if (d < 0) note(`lowered at (${x}, ${z})`);
        if (z < R.z0 || z > R.z1) note(`changed outside its rows at (${x}, ${z})`);
        if (!main(w)) note(`changed under no water of this river at (${x}, ${z}), ${hf.height(x, z).toFixed(1)}`);
        else if (h > w!.surfaceY - 0.5) note(`the bed comes up to the surface at (${x}, ${z})`);
      });
      expect(VALLEY_RIVER_OF.get(on)?.length).toBe(n);
      expect(n, 'it raised something').toBeGreaterThan(0);
      for (const k of ['rivers', 'falls', 'zones', 'solids', 'paths', 'checkpoints', 'forts', 'pickups', 'bounds'] as const) if (JSON.stringify(off[k]) !== JSON.stringify(on[k])) note(`the level's ${k} changed`);
      const foes = new Map(off.spawns.enemies.map((e) => [e.id, JSON.stringify(e)]));
      const moved = on.spawns.enemies.filter((e) => foes.get(e.id) !== JSON.stringify(e)).length;
      const plants = new Map(off.decor.map((d) => [d.id, JSON.stringify(d)]));
      const decor = on.decor.filter((d) => plants.get(d.id) !== JSON.stringify(d)).length + Math.max(0, off.decor.length - on.decor.length);
      const show = (m: typeof a) => [...m].sort((p, q) => p[0] - q[0]).map(([k, [d]]) => `${k}: ${d.toFixed(2)}`).join(', ');
      console.log(`RIVERBED seed ${seed}: ${n} vertices raised, ≤ ${most.toFixed(2)} m, the highest to ${top.toFixed(1)}; enemies changed ${moved} (${off.spawns.enemies.length} → ${on.spawns.enemies.length}), decor ${decor}; at the gorge's mouth, before its return, ${mouth.toFixed(2)} m; deepest per 10 m before ${show(a)} | after ${show(b)}`);
      expect(bad).toEqual([]);
    }, 1_200_000);
});
