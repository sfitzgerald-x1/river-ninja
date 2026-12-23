// THE ROCK FACE BY THE LANDING (`valleyRock.ts`) on the finished level:
//  - ITS CREST at y 88 or more all along (the journey coder: Phase from the highest roof), over ground nobody stands on: every
//    place the real player could stand lies under a slide-off cap stone; lower than the fortress wall;
//  - THE LANDING's SIDE: 9.5 m or more over the highest place he stands there; and as high as his best jump with Phase takes him
//    AT the rock, from any of them, his feet stay under its bare crest (a Phase step does not pass terrain, however thin);
//  - NO STRIP, NO LEDGE between it and the gorge, none where it meets the landing, no gap at the fortress wall;
//  - on foot the landing leads only round its west end;
//  - NOTHING LOWERED, and nothing but its own cells changed.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { capDrops, realPlayer } from './realTries.testkit';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { lipReachPhase } from './airReach';
import { dropsHeld } from './valleyDrops';
import { buildJourney } from './ascent/journey';
import { realStandable } from './forestGround';
import { longForm } from './journey/mode';
import { NORTH_LIFT } from './northLift';
import { VALLEY_GORGE, VALLEY_GORGE_OF } from './valleyGorge';
import { rockRow, VALLEY_ROCK, VALLEY_ROCK_OF } from './valleyRock';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const T = 2_400_000;
const R = VALLEY_ROCK;
const FLOOR = 9.5;
const CREST = 88;
/** THE ROCK's SOUTHERN CORNER, where its two runs meet, 43 m and more from the fortress wall (the lead's yes by name, 2026-12-22): from no place before the
 *  rock does he get up there (the row on his feet under the crest), but a body let fall onto it can be held between two slide-off stones and the
 *  ground, not on its feet, until the game frees it within 2 s, unhurt, back on the landing it came from. Named here and in `valleyRockTop.test.ts`;
 *  held anywhere else, or put back anywhere else, is a fault */
const corner = (q: { x: number; y: number; z: number }) => q.x > 48 && q.x < 57 && q.z > 700.5 && q.z < 707 && q.y > 84 && q.y < 88;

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
      // (the wall's top with its slide-off coping, `fortressCap.ts`: the curtain's own boxes end 0.3 m lower under it)
      const wall = level.solids.filter((s) => s.tag === 'curtain' || s.tag === 'fortress-coping').map((s) => s.box.max.y);
      expect(Math.max(...wall) - R.cap.y1, 'under the fortress wall').toBeGreaterThan(2);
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
      const bareRock = { ...level, solids: level.solids.filter((q) => !house(q)) };
      for (const h of dropsHeld(bareRock, spots, R.cap.y1 + 1.5, high + 1.2, [rim - 3, 690])) note(h);
      // (and on every stone with a real touch, then his double jump and dash: `capDrops`, the lead's rule for such drops)
      const onto = new Sim(bareRock);
      const stones = capDrops(onto, realPlayer(onto).p, caps, 3, (q) => q.y > high + 1.2 && (capped(q.x, q.z) || caps.some((c) => q.x > c.min.x - 5 && q.x < c.max.x + 5 && q.z > c.min.z - 5 && q.z < c.max.z + 5 && hf.height(q.x, q.z) > high + 1.2)), {
        // (back on the landing's side in every case: out of the gorge's water, as everybody who falls in there, or out of the named corner)
        back: {
          from: { x: rim - 3, y: hf.height(rim - 3, 690), z: 690 },
          ok: (q, stuck) => q.z < 700 && q.y < high + 1.2 && (corner(stuck) || stuck.y < VALLEY_GORGE_OF.get(level)!.water + 1.5),
          wide: "the rock's southern corner, named by the lead: a small stone there may give back more than one drop in ten",
        },
      });
      // (THE LONG STONE along the gorge sheds him at its far end only: one who lands on its middle line slides 40 m north and falls into the gorge, whose water
      // brings him back to the landing after 8 s; a drop is watched for 7. In the open air over the gorge, far under the crest: printed, no fault)
      const gliding = stones.faults.filter((f) => {
        const q = /still not at rest after 7 s: \(([-\d.]+), ([-\d.]+), ([-\d.]+)\), air$/.exec(f);
        return !!q && +q[1] > rim + 0.3 && +q[2] < R.cap.y0 + 2;
      });
      for (const f of gliding) console.log(`ROCK GLIDE seed ${seed}: ${f}`);
      expect(gliding.length).toBeLessThan(5);
      for (const f of stones.faults) if (!gliding.includes(f)) note(f);
      console.log(`ROCK STONES seed ${seed}: put back ${stones.rescued} times, to ${[...stones.backAt].map(([k, n]) => `${k} ×${n}`).join(' ') || 'nowhere'}; at most ${Math.max(...stones.pieces.map((q) => q.returns / Math.max(1, q.drops))).toFixed(3)} of one stone's drops`);
      console.log(`ROCK STONES seed ${seed}: ${stones.drops} drops, ${stones.touched} touched, ${stones.moves} moves after it; highest ${stones.highest.toFixed(1)}; the highest place he came to rest (${stones.rest.x.toFixed(1)}, ${stones.rest.y.toFixed(1)}, ${stones.rest.z.toFixed(1)}); ${stones.faults.length} faults`);

      // HOW HIGH HE GETS AT IT, with Phase, from every place in front of it: the landing, the snow bank, the lookout's ledge. HOW THICK THE ROCK IS IS NOT
      // TESTED, on purpose: a Phase step stops at terrain as at a wall, however thin (`phaseEnd` tests the heightfield at five points per
      // 0.1 m and takes the exact highest ground on the way), and it keeps his height. So his feet must stay under the crest: 2 m under it
      // with its stones, and under the bare ground too where that sags between two corners of the grid (87.6 at nine places).
      // `PLUS`: the lead's extra distance with Phase
      const PLUS = 4.5;
      const { from, to } = R.south;
      const L = Math.hypot(from[0] - to[0], from[1] - to[1]);
      const [ux, uz] = [(from[0] - to[0]) / L, (from[1] - to[1]) / L];
      const places: [number, number, number][] = [];
      for (let x = 14; x <= rim; x += 1) for (let z = NORTH_LIFT.z; z < rockRow(x) - 0.5; z += 1) if (realStandable(hf, x, z)) places.push([x, hf.height(x, z), z]);
      for (const q of level.solids) if (!q.slideTop && q.tag !== 'trunk' && q.box.min.x > 12 && q.box.max.x <= rim + 0.5 && q.box.min.z > 650 && q.box.max.z < rockRow(q.box.min.x)) places.push([(q.box.min.x + q.box.max.x) / 2, q.box.max.y, (q.box.min.z + q.box.max.z) / 2]);
      let under = Infinity;
      let bare = Infinity;
      let where = '';
      for (let s = 3; s < L - 3; s += 0.5) {
        const [px, pz] = [to[0] + ux * s, to[1] + uz * s];
        let ground = -Infinity;
        let top = -Infinity;
        for (let d = -3; d <= 3; d += 0.1) {
          const [qx, qz] = [px - uz * d, pz + ux * d];
          ground = Math.max(ground, hf.height(qx, qz));
          for (const c of caps) if (qx > c.min.x && qx < c.max.x && qz > c.min.z && qz < c.max.z) top = Math.max(top, c.max.y);
        }
        top = Math.max(top, ground);
        for (const [x, y, z] of places) {
          // (from the face's front, 4 m before the crest's line)
          const far = Math.max(0, Math.hypot(x - (px + uz * 4), z - (pz - ux * 4)) - PLUS);
          const up = far <= 35 ? lipReachPhase(0, far) : Math.max(0, (lipReachPhase(0, 35) * (40.5 - far)) / 5.5);
          if (far <= 40.5) bare = Math.min(bare, ground - y - up);
          if (far <= 40.5 && top - y - up < under) (under = top - y - up), (where = `(${x.toFixed(0)}, ${y.toFixed(1)}, ${z.toFixed(0)}) at (${px.toFixed(0)}, ${pz.toFixed(0)}), ${(y + up).toFixed(1)} m`);
        }
      }
      expect(under, `the crest over his feet at it, from ${where}`).toBeGreaterThanOrEqual(2);
      expect(bare, 'the bare ground of the crest over his feet at it').toBeGreaterThan(0);

      // NO STRIP on the rim beside it, and closed on the fortress wall's face
      for (let z = rockRow(rim) + 0.5; z < 749; z += 0.25) for (let x = rim - 1; x <= rim + 2; x += 0.25) if (realStandable(hf, x, z) && !capped(x, z)) note(`a ledge over the gorge at (${x}, ${hf.height(x, z).toFixed(1)}, ${z})`);
      for (let x = rim - 6; x <= rim; x += 0.25) if (hf.height(x, 749) < R.profile[0] - 0.01) note(`a notch at the fortress wall, x ${x}: ${hf.height(x, 749).toFixed(1)}`);
      console.log(`ROCK seed ${seed}: crest ≥ ${crest.toFixed(1)}, ${(crest - high).toFixed(1)} m over the landing (${high.toFixed(1)}); over his feet at it with Phase ≥ ${under.toFixed(1)} m (its bare ground ≥ ${bare.toFixed(1)}), from ${where}; ${rec.caps.length} cap stones; ${rec.removed.length} trunks and rocks gone; standing on its line: ${rec.standing.join(', ') || 'none'}`);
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
