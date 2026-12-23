// THE PAGODA (the user: "I like the previous pagoda look"; the lead's ruling): main's pagoda exactly — five tiers, tapering
// walls, the real eaves — with its roofs above the archer's ring (roofs 2–5 and the finial) given the slide-off flag in place.
//  - its records are main's: against the build without the flag, the same ids, tags, materials and boxes; only `slideTop` added,
//    on exactly those five;
//  - no STANDABLE top above the ring (72.77): every pagoda top over it is flagged, or a wall's top covered by the roof above it;
//  - the five are the validator's allowlisted pieces (the fence: no other wide flagged cap);
//  - nothing shed off a flagged roof lands on a barrier top: straight down from just outside each roof's edge, the first top is
//    a pagoda roof below it (flagged again, or the ring) or the garden's ground — the landings listed.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { buildJourney } from '../../ascent/journey';
import { pagodaRoofs, slideTopProblems } from '../../slideTop';
import { longForm } from '../mode';
import { asBuilt } from './lift.testkit';
import { PALACE_STAGES } from './palace';
import { BARRIER_TAGS } from './stage.testkit';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 10, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };
const pagoda = (L: Level): Solid[] => L.solids.filter((s) => s.tag === 'pagoda').sort((a, b) => a.id - b.id);

describe("the pagoda: main's, its roofs above the ring slide-off", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L = asBuilt(() => buildJourney(seed));
      const was = PALACE_STAGES.pagoda;
      PALACE_STAGES.pagoda = false;
      let O: Level;
      try { O = asBuilt(() => buildJourney(seed)); } finally { PALACE_STAGES.pagoda = was; }
      // main's records: the same pieces and boxes, the flag the only change, on exactly roofs 2–5 and the finial
      const P = pagoda(L), Q = pagoda(O);
      expect(P.map((s) => [s.id, s.tag, s.material, s.box])).toEqual(Q.map((s) => [s.id, s.tag, s.material, s.box]));
      expect(Q.filter((s) => s.slideTop).length).toBe(0);
      const roofs = pagodaRoofs(L);
      expect(roofs.length).toBe(6);
      const ring = roofs[0].box.max.y;
      expect(P.filter((s) => s.slideTop).map((s) => s.id).sort()).toEqual(roofs.slice(1).map((s) => s.id).sort());
      // no standable top above the ring: a flagged roof, or a wall whose top the roof above covers
      const covered = (s: Solid) => P.some((r) => r !== s && Math.abs(r.box.min.y - s.box.max.y) < 1e-6 && r.box.min.x <= s.box.min.x + 1e-6 && r.box.max.x >= s.box.max.x - 1e-6 && r.box.min.z <= s.box.min.z + 1e-6 && r.box.max.z >= s.box.max.z - 1e-6);
      expect(P.filter((s) => s.box.max.y > ring + 1e-6 && !s.slideTop && !covered(s)).map((s) => `#${s.id} ${s.box.max.y}`)).toEqual([]);
      // the fence: the five are allowlisted (and nothing else on the level breaks it)
      expect(slideTopProblems(L)).toEqual([]);
      // NO WALL HANGS OVER OPEN GROUND (the moat's bank runs under the west one): every 0.25 m along the foot of the lowest
      // storey's four walls, 5 cm inside, stone or earth stands within 1 cm of it; and the footing makes no step outside the wall
      const tower = P.filter((s) => s.material === 'wood').sort((a, b) => a.box.min.y - b.box.min.y)[0].box;
      const foot = L.solids.filter((s) => s.tag === 'pagoda-foot');
      expect(foot.length).toBe(1);
      const F = foot[0].box;
      expect(F.min.x >= tower.min.x && F.max.x <= tower.max.x && F.min.z >= tower.min.z && F.max.z <= tower.max.z && F.max.y <= tower.min.y).toBe(true);
      const hangs: string[] = [];
      const ground = new PhysicsWorld(L);
      const check = (x: number, z: number) => { const y = Math.max(ground.terrainHeight(x, z), x >= F.min.x && x <= F.max.x && z >= F.min.z && z <= F.max.z ? F.max.y : -Infinity); if (y < tower.min.y - 0.01) hangs.push(`(${x.toFixed(2)}, ${z.toFixed(2)}) ${(tower.min.y - y).toFixed(2)} m`); };
      for (let x = tower.min.x + 0.05; x < tower.max.x; x += 0.25) for (const z of [tower.min.z + 0.05, tower.max.z - 0.05]) check(x, z);
      for (let z = tower.min.z + 0.05; z < tower.max.z; z += 0.25) for (const x of [tower.min.x + 0.05, tower.max.x - 0.05]) check(x, z);
      expect(hangs).toEqual([]);
      // SHED LANDINGS: straight down from 0.5 m outside each flagged roof's edge (its four sides' midpoints and corners)
      const ph = new PhysicsWorld(L);
      const land: string[] = [];
      for (const r of roofs.slice(1)) {
        const b = r.box, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
        for (const [x, z] of [[b.min.x - 0.5, cz], [b.max.x + 0.5, cz], [cx, b.min.z - 0.5], [cx, b.max.z + 0.5], [b.min.x - 0.5, b.min.z - 0.5], [b.max.x + 0.5, b.max.z + 0.5]]) {
          const g = ph.groundHeight(x, z, b.max.y - 0.01);
          const under = L.solids.find((q) => q.box.max.y === g.y && x >= q.box.min.x && x <= q.box.max.x && z >= q.box.min.z && z <= q.box.max.z);
          const what = under ? `${under.tag ?? 'solid'}${under.slideTop ? ' (flagged)' : ''} ${g.y.toFixed(2)}` : `ground ${g.y.toFixed(2)}`;
          land.push(what);
          expect(under && BARRIER_TAGS.has(under.tag ?? '') ? `#${r.id} sheds onto barrier #${under.id}` : 'ok').toBe('ok');
        }
      }
      console.log(`PAGODA seed ${seed}: ring ${ring.toFixed(2)}; flagged ${roofs.slice(1).map((s) => `#${s.id}`).join(' ')}; shed landings: ${[...new Set(land)].join(' | ')}`);
    });
});
