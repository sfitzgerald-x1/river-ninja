// I-1 (iii), THE GARDEN's WALLS AND WALKS, THE MOAT, THE HALL and W5: the ladder, the walks' ways up, no slot / chimney, the moat's
// walk-out (the lead's rule (4)), the garden's arrival listing (rule (3)).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { longForm } from '../mode';
import { GARDEN, GARDEN_COURT, HALL_ROOF } from './garden';
import { hallIsFirst } from './hallIsFirst';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { asBuilt } from './lift.testkit';
import { arrivalList, buried, centreIn, ladder, palaceSolids, slots, waysUp } from './stage.testkit';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };

describe('the garden, the moat and the hall (I-1 (iii))', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L: Level = asBuilt(() => buildJourney(seed));
      const G = GARDEN;
      const { mine } = palaceSolids(L);
      // (A) THE GARDEN's LADDER: its barriers (the hall's walls, its south wall, the x 62 wall) ≥ 8.2 m over its highest standable
      // top — the pagoda left out: its own test (`pagodaCap.test`) holds it, its ring (72.8) the garden's highest standing place
      const garden = { x0: -24, z0: 836.5, x1: 51, z1: 900 };
      const pagoda = (s: { tag?: string }) => s.tag === 'pagoda';
      const lad = ladder(L, garden, { x0: -42, z0: 830, x1: 63, z1: 870 }, pagoda);
      const ringTop = Math.max(...L.solids.filter((s) => s.tag === 'pagoda').map((s) => s.box.max.y).filter((y) => y < 73));
      console.log(`GARDEN seed ${seed}: highest top (pagoda aside) ${lad.highest.toFixed(2)} (${lad.topTag}); the ring ${ringTop.toFixed(2)}; ${lad.barriers} barriers`);
      expect(lad.low).toEqual([]);
      expect(lad.highest).toBeLessThanOrEqual(ringTop + 1e-6);
      // (C) W4 and W5's two parts: each met by a flight ≥ 2 m wide from its court's floor; nothing buried
      const decks = mine.filter((s) => s.tag === 'walk-deck' && (centreIn(s, { x0: G.w4.x0, z0: G.w4.z0, x1: G.w4.x1, z1: G.w4.z1 }) || centreIn(s, { x0: G.w5.x0, z0: G.hall.z0, x1: G.w5.x1, z1: G.hall.z1 })));
      const flights = mine.filter((s) => s.tag === 'walk-stair' && s.box.min.z > 830 && s.box.max.z < 870);
      expect(decks.length).toBe(hallIsFirst(L) ? 2 : 3); // (with the hall before the lane W5's north gallery is gone)
      expect(waysUp(decks.filter((d) => d.box.max.x - d.box.min.x > 10), flights, true)).toEqual([]);
      expect(waysUp(decks.filter((d) => d.box.max.x - d.box.min.x <= 10), flights, false)).toEqual([]);
      expect(buried(L, flights)).toEqual([]);
      // (D) no slot, no chimney
      const near = L.solids.filter((s) => s.box.max.x > -66 && s.box.min.x < 64 && s.box.max.z > 828 && s.box.min.z < 875);
      expect(slots(L, mine.filter((s) => s.box.max.z > 830 && s.box.min.z < 872), near)).toEqual([]);
      // THE MOAT (rule (4)): a body dropped on its floor walks out to the garden — the real player, from its south end, middle and
      // north end, to the garden's floor east of the bank
      const M = G.moat;
      for (const z of [M.z0 + 1.5, (M.z0 + M.z1) / 2, M.z1 - 6]) {
        const sim = new Sim(L);
        const p = createPlayer({ spawn: { x: -26, y: M.floor, z }, yaw: 0 });
        sim.add(p);
        for (let t = 0; t < 20; t++) sim.step(emptyInput(), FIXED_DT);
        const bank = M.bank.reduce((a, c) => (Math.abs(c - z) < Math.abs(a - z) ? c : a));
        const r = driveRoute(sim, p, [{ x: -26, z }, { x: -26, z: bank }, { x: -18, z: bank }], { legTimeout: 20 });
        console.log(`GARDEN seed ${seed} moat from z ${z}: ${r.legs} legs, failure ${r.failure ?? 'none'}, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)})`);
        expect(r.failure ?? null).toBeNull();
        expect(p.pos.y).toBeGreaterThan(67.5);
        expect(p.pos.x).toBeGreaterThan(M.x1 + 2);
      }
      // THE HALL's ROOF (the lead's ruling): drawn, not a solid — nothing solid in its box between the walls; its lowest point ≥ the
      // hall's highest standable top + the shared table's Phase lip rise (6.69) + the body (1.7)
      const R = HALL_ROOF;
      const inRoof = L.solids.filter((q) => q.box.max.x > R.x0 + 1e-6 && q.box.min.x < R.x1 - 1 - 1e-6 && q.box.max.z > R.z0 + 1e-6 && q.box.min.z < R.z1 - 1e-6 && q.box.max.y > R.y);
      expect(inRoof.map((q) => `#${q.id} ${q.tag}`)).toEqual([]);
      const hallTop = Math.max(...L.solids.filter((q) => !isUnstandableTop(q) && q.box.max.x > -41 && q.box.min.x < -29 && q.box.max.z > 833 && q.box.min.z < 869 && q.box.max.y < 75).map((q) => q.box.max.y));
      console.log(`GARDEN seed ${seed} HALL ROOF: the hall's highest standable top ${hallTop.toFixed(2)}; the roof's lowest point ${R.y} ≥ ${(hallTop + 6.69 + 1.7).toFixed(2)}`);
      expect(R.y).toBeGreaterThanOrEqual(hallTop + 6.69 + 1.7 - 1e-6);
      // THE GARDEN's COURT: no rock in it more than 2 m over the floor
      const rocks = L.solids.filter((q) => q.tag === 'rock' && (q.box.min.x + q.box.max.x) / 2 > GARDEN_COURT.x0 && (q.box.min.x + q.box.max.x) / 2 < GARDEN_COURT.x1 && (q.box.min.z + q.box.max.z) / 2 > GARDEN_COURT.z0 && (q.box.min.z + q.box.max.z) / 2 < GARDEN_COURT.z1 && q.box.max.y > 70);
      expect(rocks.map((q) => q.id)).toEqual([]);
      // THE ASSASSINS' ARRIVAL in the garden (rule (3), listed: the hunt's predicate becomes the test at I-3)
      const arr = arrivalList(L, garden, pagoda);
      console.log(`GARDEN seed ${seed} ARRIVAL: tops over 1.0 m ${arr.high.length}: ${arr.high.slice(0, 20).join(', ')} | floor cells walled on 3+ sides ${arr.boxed.length}: ${arr.boxed.slice(0, 30).join(' ')}`);
    });

  for (const seed of [1, 2, 3])
    it(`the moat's north stair ends on a landing: no slot behind its top tread (seed ${seed})`, T, () => {
      const L = asBuilt(() => buildJourney(seed)), landing = L.solids.filter((s) => s.tag === 'moat-landing');
      expect(landing.length).toBe(1);
      const holes = (ph: PhysicsWorld) => {
        const out: string[] = [];
        for (let x = -27.6; x <= -22.4; x += 0.2) for (let z = 868.05; z <= 869.95; z += 0.1) { const y = ph.groundHeight(x, z, 70).y; if (y < 67.5) out.push(`(${x.toFixed(1)}, ${y.toFixed(2)}, ${z.toFixed(2)})`); }
        return out;
      };
      expect(holes(new PhysicsWorld(L))).toEqual([]);
      // THE CONTROL: without it, the slot
      expect(holes(new PhysicsWorld({ ...L, solids: L.solids.filter((s) => s !== landing[0]) })).length).toBeGreaterThan(10);
    });
});
