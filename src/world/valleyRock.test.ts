// THE ROCK FACE BY THE LANDING (`valleyRock.ts`) on the finished level:
//  - ITS CREST at y 88 or more all along (the journey coder: Phase from the highest roof), over ground nobody stands on: every
//    place the real player could stand lies under a slide-off cap stone; lower than the fortress wall;
//  - THE LANDING's SIDE: 9.5 m or more over the highest place he stands there; thicker than a Phase step in the open, as high as
//    his best jump takes him;
//  - NO STRIP, NO LEDGE between it and the gorge, none where it meets the landing, no gap at the fortress wall;
//  - on foot the landing leads only round its west end;
//  - NOTHING LOWERED, and nothing but its own cells changed.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { lipReachPhase } from './airReach';
import { dropsHeld } from './valleyDrops';
import { buildJourney } from './ascent/journey';
import { realStandable } from './forestGround';
import { longForm } from './journey/mode';
import { VALLEY_GORGE } from './valleyGorge';
import { rockRow, VALLEY_ROCK, VALLEY_ROCK_OF } from './valleyRock';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const T = 2_400_000;
const R = VALLEY_ROCK;
const FLOOR = 9.5;
const PHASE_OPEN = 6;
const CREST = 88;

describe('the rock face by the landing', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const level = buildJourney(seed);
      const rec = VALLEY_ROCK_OF.get(level)!;
      expect(rec, 'the record').toBeTruthy();
      const hf = new Heightfield(level.terrain);
      const rim = VALLEY_GORGE.west;
      const x0 = R.south.to[0];
      const caps = level.solids.filter((s) => s.slideTop && s.tag === R.cap.tag).map((s) => s.box);
      expect(caps.length).toBe(rec.caps.length);
      const capped = (x: number, z: number) => caps.some((c) => x > c.min.x - 0.35 && x < c.max.x + 0.35 && z > c.min.z - 0.35 && z < c.max.z + 0.35 && c.max.y > hf.height(x, z) + 0.3);
      const bad: string[] = [];
      const note = (s: string) => bad.length < 30 && bad.push(s);

      // THE LANDING: what he walks from the bridge's bank, south of the rock and east of its west end
      const seen = new Set<string>();
      const q: [number, number][] = [[rim - 2, 690]];
      seen.add(`${rim - 2},690`);
      let high = -Infinity;
      while (q.length) {
        const [x, z] = q.pop()!;
        high = Math.max(high, hf.height(x, z));
        if (z > rockRow(Math.max(x0, x)) + 2 * R.profile.length && x > x0) note(`walked through to (${x}, ${z})`);
        for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
          const [a, b] = [x + dx, z + dz];
          const k = `${a},${b}`;
          if (seen.has(k) || a < x0 || a > rim || b < 662 || b > 748 || !realStandable(hf, a, b)) continue;
          seen.add(k);
          q.push([a, b]);
        }
      }

      // (and the way past its foot, from the bridge to its open west end)
      if (![...seen].some((k) => Number(k.split(',')[0]) <= x0 + 1)) note('no way along its foot from the bridge to its west end');

      // THE CREST: its line, its stones, and every place on it
      let crest = Infinity;
      for (let x = x0; x <= rim; x += 0.5) {
        let y = -Infinity;
        for (let z = rockRow(x0) - 2; z < 712; z += 0.25) {
          const c = caps.find((b) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z);
          y = Math.max(y, hf.height(x, z), c ? c.max.y : -Infinity);
        }
        crest = Math.min(crest, y);
      }
      for (let z = rockRow(rim); z < 749; z += 0.5) {
        let y = -Infinity;
        for (let x = rim - 10; x <= rim; x += 0.25) y = Math.max(y, hf.height(x, z), ...caps.filter((b) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z).map((b) => b.max.y));
        crest = Math.min(crest, y);
      }
      expect(crest, 'the crest').toBeGreaterThanOrEqual(CREST);
      expect(crest - high, 'over the landing').toBeGreaterThanOrEqual(FLOOR);
      const wall = level.solids.filter((s) => s.tag === 'curtain').map((s) => s.box.max.y);
      expect(Math.min(...wall) - R.cap.y1, 'under the fortress wall').toBeGreaterThan(2);
      for (let x = x0 - 2; x <= rim + 2; x += 0.0625)
        for (let z = rockRow(x0) - 2; z < 749; z += 0.0625) {
          const y = hf.height(x, z);
          if (y > high + 1.2 && y < R.cap.y1 && (z >= rockRow(Math.max(x0, Math.min(rim, x))) - 2 || x > rim) && realStandable(hf, x, z) && !capped(x, z)) note(`he stands at (${x}, ${y.toFixed(1)}, ${z})`);
        }

      // (and the real player, dropped beside and on every cap stone, comes down)
      const spots: [number, number][] = [];
      for (const c of caps)
        for (let z = c.min.z - 0.5; z <= Math.min(748, c.max.z + 0.5); z += Math.max(0.6, (c.max.z - c.min.z) / 12))
          for (const x of [c.min.x - 0.5, c.min.x, (c.min.x + c.max.x) / 2, c.max.x, c.max.x + 0.5]) if (z < 746 || x < VALLEY_GORGE.rib.x0 - 0.4) spots.push([x, z]);
      // (without the houses that stand in its line: the lodging, the storehouse and the watchtower go with the stables' step)
      const house = (q: Level['solids'][number]) => /^(lodging|storehouse|porch|village-roof|bell-tower)$/.test(q.tag ?? '') && q.box.max.x > 4 && q.box.min.x < rim && q.box.max.z > 674 && q.box.min.z < 720;
      for (const h of dropsHeld({ ...level, solids: level.solids.filter((q) => !house(q)) }, spots, R.cap.y1 + 1.5, high + 1.2, [rim - 3, 690])) note(h);

      // THICKNESS, square through it, as high as his best jump from the landing
      const y = high + lipReachPhase(0, 0);
      const { from, to } = R.south;
      const L = Math.hypot(from[0] - to[0], from[1] - to[1]);
      const [ux, uz] = [(from[0] - to[0]) / L, (from[1] - to[1]) / L];
      let thin = Infinity;
      for (let s = 3; s < L - 3; s += 0.5) {
        let w = 0;
        for (let d = -8; d <= 8; d += 0.1) if (hf.height(to[0] + ux * s - uz * d, to[1] + uz * s + ux * d) > y) w += 0.1;
        thin = Math.min(thin, w);
      }
      for (let z = from[1] + 4; z < 748; z += 1) {
        let w = 0;
        for (let x = rim - 14; x <= rim + 2; x += 0.1) if (hf.height(x, z) > y) w += 0.1;
        thin = Math.min(thin, w);
      }
      expect(thin, `its thickness at y ${y.toFixed(1)}`).toBeGreaterThan(PHASE_OPEN);

      // NO STRIP on the rim beside it, and closed on the fortress wall's face
      for (let z = rockRow(rim) + 0.5; z < 749; z += 0.25) for (let x = rim - 1; x <= rim + 2; x += 0.25) if (realStandable(hf, x, z) && !capped(x, z)) note(`a ledge over the gorge at (${x}, ${hf.height(x, z).toFixed(1)}, ${z})`);
      for (let x = rim - 6; x <= rim; x += 0.25) if (hf.height(x, 749) < R.profile[0] - 0.01) note(`a notch at the fortress wall, x ${x}: ${hf.height(x, 749).toFixed(1)}`);
      console.log(`ROCK seed ${seed}: crest ≥ ${crest.toFixed(1)}, ${(crest - high).toFixed(1)} m over the landing (${high.toFixed(1)}); ≥ ${thin.toFixed(1)} m thick at y ${y.toFixed(1)}; ${rec.caps.length} cap stones; ${rec.removed.length} trunks and rocks gone; standing on its line: ${rec.standing.join(', ') || 'none'}`);
      expect(bad).toEqual([]);
    }, T);

  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: raise only, its own cells only`, () => {
      R.on = false;
      let a: Level;
      try {
        a = buildJourney(seed);
      } finally {
        R.on = true;
      }
      const b = buildJourney(seed);
      const own = new Set(VALLEY_ROCK_OF.get(b)!.edited);
      const t = a.terrain;
      const wrong: string[] = [];
      t.heights.forEach((h, i) => {
        const d = b.terrain.heights[i] - h;
        if (d < 0 || (d !== 0 && !own.has(i))) wrong.push(`(${t.originX + (i % t.cols) * t.cellSize}, ${t.originZ + Math.floor(i / t.cols) * t.cellSize}): ${d}`);
      });
      expect(wrong.slice(0, 10)).toEqual([]);
      expect(JSON.stringify(b.rivers)).toBe(JSON.stringify(a.rivers));
    }, T);
});
