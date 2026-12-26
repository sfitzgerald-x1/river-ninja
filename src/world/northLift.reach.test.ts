// NOBODY GETS PAST THE CLIFF BUT BY THE CLIMB (`northLift.ts`), on the finished level: a flood of hops at the shared table's own
// reach, without Phase and with it, from the forest's start over every place a body stands, wades or swims south of the line and
// every solid's top. A hop is stopped only by ground higher than its jump could rise. No hop starts from the climb: that is the way.
//  - nothing north of the line is reached, nor either side wall's top (seed 1 had a way up the west one, seed 6 up the east one);
//  - THE FLOOR: at every point of the line but the climb, the edge stands 9.5 m over the highest place reached within 55 m (the
//    lead: 7.95 m is the highest a real player got up a steep earth face, + 1.5);
//  - PHASE: the rock behind the edge, and the wall between the raised ground and the climb, are thicker than its step on open ground, 6 m
//    (3.3 only inside thick bamboo).
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { lipReach, lipReachPhase } from './airReach';
import { buildJourney } from './ascent/journey';
import { realStandable } from './forestGround';
import { longForm } from './journey/mode';
import { WINTER_CAVE } from './journey/winterCave';
import { NORTH_LIFT } from './northLift';
import { cliffSurface, winterCut } from './northLift.testkit';
import { inGorge } from './valleyGorge';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const FLOOR = 9.5;
const STEP = 6;
/** the highest ledge World Construction's rocks may have in the climb's opening */
const LEDGE = 75.2;
const B = { x0: -90, x1: 134, z0: 542, z1: 690 };
type Node = { x: number; z: number; y: number; k: string };

describe('the new valley: no way past the cliff but the climb', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const level = buildJourney(seed);
      const hf = new Heightfield(level.terrain);
      const world = new PhysicsWorld(level);
      const cliff = cliffSurface(level);
      const line = NORTH_LIFT.z;
      const K = NORTH_LIFT.climb;
      const climb = (n: Node) => n.x > K.x0 - 1 && n.x < K.x1 + 1 && n.z > K.z0 - 12;
      const N: Node[] = [];
      for (let z = B.z0; z <= B.z1; z += 2)
        for (let x = B.x0; x <= B.x1; x += 2) {
          if (inGorge(x, z)) continue; // (its boundary water returns him: no place to go on from — `valleyGorge.test`)
          const w = world.waterAt(x, z);
          if (w && w.depth > 0.05) N.push({ x, z, y: w.surfaceY, k: ' water' });
          // D5's floor is below the lip, not over it (winterCave.phase.test).
          else if (!winterCut(x, z) && realStandable(hf, x, z)) N.push({ x, z, y: hf.height(x, z), k: '' });
        }
      for (const s of level.solids) {
        const { min, max } = s.box;
        if (s.tag === 'trunk' || max.x < B.x0 || min.x > B.x1 || max.z < B.z0 || min.z > B.z1 || max.y > 200 || max.x - min.x < 0.5 || max.z - min.z < 0.5) continue;
        const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2;
        // The two interior perches are tried with Phase too. Keep every roof,
        // wall and unrelated solid in the flood, even within the cut.
        if (s.group === WINTER_CAVE.group && winterCut(x, z) && max.y < 70 && (s.tag === 'winter-cave-stone' || s.tag === 'winter-cave-lamp')) continue;
        N.push({ x, z, y: max.y, k: ` #${s.id} ${s.tag ?? s.material}` });
      }
      const cells = new Map<string, number[]>();
      N.forEach((n, i) => {
        const k = `${Math.floor(n.x / 8)},${Math.floor(n.z / 8)}`;
        const c = cells.get(k);
        if (c) c.push(i);
        else cells.set(k, [i]);
      });
      for (const phase of [false, true]) {
        const kit = phase ? 'Phase' : 'base';
        const far = phase ? 35 : 25;
        const lip = (d: number) => (phase ? lipReachPhase(0, d) : lipReach(d));
        const from = new Map<number, number>();
        const q: number[] = [];
        N.forEach((n, i) => {
          if (Math.hypot(n.x - 22, n.z - 566) < 4) (from.set(i, -1), q.push(i));
        });
        expect(q.length, 'the start').toBeGreaterThan(0);
        for (let h = 0; h < q.length; h++) {
          const a = N[q[h]];
          if (climb(a) || a.z >= line) continue;
          for (let ox = -5; ox <= 5; ox++)
            for (let oz = -5; oz <= 5; oz++)
              for (const j of cells.get(`${Math.floor(a.x / 8) + ox},${Math.floor(a.z / 8) + oz}`) ?? []) {
                if (from.has(j)) continue;
                const b = N[j];
                const d = Math.hypot(b.x - a.x, b.z - a.z);
                if (d > far || b.y - a.y > lip(d)) continue;
                const top = Math.max(a.y + lip(d) + 1.5, b.y + 1.5);
                let open = true;
                for (let s = 0.5; open && s < d - 1.5; s++) if (hf.height(a.x + ((b.x - a.x) * s) / d, a.z + ((b.z - a.z) * s) / d) > top) open = false;
                if (open) (from.set(j, q[h]), q.push(j));
              }
        }
        const way = (i: number) => {
          const c: string[] = [];
          for (let k = i; k >= 0 && c.length < 12; k = from.get(k)!) c.unshift(`(${N[k].x.toFixed(0)}, ${N[k].y.toFixed(1)}, ${N[k].z.toFixed(0)})${N[k].k}`);
          return c.join(' → ');
        };
        const first = (f: (n: Node) => boolean) => {
          const i = q.find((j) => f(N[j]));
          return i === undefined ? null : way(i);
        };
        expect(first((n) => n.z >= line && !climb(n)), `${kit}: over the cliff`).toBeNull();
        expect(first((n) => n.z < line && n.x < -48 && n.y > 72), `${kit}: the west wall's top`).toBeNull();
        expect(first((n) => n.z < line && n.x > K.x1 && n.y > 70), `${kit}: the east wall`).toBeNull();
        // (THE LEAD: no perch — a place over the maze he stands on and no hunter answers him; seed 6's hill at (106, 71, 544))
        expect(first((n) => n.z < line && n.x > 84 && n.y > 66 && !climb(n)), `${kit}: a perch on the east bank`).toBeNull();
        if (!phase) continue;
        const S = q.map((i) => N[i]).filter((n) => n.z < line);
        let least = { m: Infinity, x: 0 };
        let thin = { t: Infinity, x: 0 };
        for (let x = -84; x <= 134; x += 2) {
          if ((x >= K.x0 && x <= K.x1) || inGorge(x, line)) continue;
          let top = -Infinity;
          for (const n of S) if (Math.hypot(n.x - x, n.z - (line - 2)) <= NORTH_LIFT.edge.reach) top = Math.max(top, n.y);
          if (top === -Infinity) continue;
          const m = cliff.height(x, line) - top;
          if (m < least.m) least = { m, x };
          let t = 0;
          while (t < 30 && cliff.height(x, line + t) > top + 1.8) t += 0.5;
          if (t < thin.t) thin = { t, x };
        }
        // the wall between the climb and the ground west of it, at the highest ledge beside it, as far north as it stands full
        let wall = { t: Infinity, z: 0 };
        for (let z = line; z <= K.wall.z1; z += 2) {
          let x: number = K.x0;
          while (x > K.x0 - 8 && hf.height(x, z) <= LEDGE) x -= 0.25;
          let t = 0;
          for (; t < 30 && hf.height(x, z) > LEDGE; x -= 0.25) t += 0.25;
          if (t < wall.t) wall = { t, z };
        }
        console.log(`CLIFF REACH seed ${seed}: ${q.length} of ${N.length} places reached; least ${least.m.toFixed(2)} m at x ${least.x}; rock behind the edge ≥ ${thin.t} m (x ${thin.x}); the climb's west wall ≥ ${wall.t} m at y ${LEDGE} (z ${wall.z})`);
        expect(least.m, `the edge over what he reaches, x ${least.x}`).toBeGreaterThanOrEqual(FLOOR);
        expect(thin.t, `the rock behind the edge, x ${thin.x}`).toBeGreaterThan(STEP);
        expect(wall.t, `the climb's west wall, z ${wall.z}`).toBeGreaterThan(STEP);
      }
    }, 2_400_000);
});
