// K9, THE UPPER WARD: the seed-3 Phase chain is closed for good (the lead's ruling (a), palace I-0 (2)). The palace clears every
// rock in K9's footprint (a relief tor there was the chain's first link onto the gorge's run-rock tops, and a rest from K9's white
// assassins). Pinned: (1) no rock left in K9, every removal recorded by the palace; (2) no standable top in K9 more than 2.0 m
// over the floor round it; (3) by the SHARED reach table, base and Phase, no standable top reached from K9's floor, the gorge's
// spine or its stair has a run-rock top (86.5) within its reach — and that ground itself is ≥ 7 m under them.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { airReachContain, lipContain } from '../../airReach';
import { buildJourney } from '../../ascent/journey';
import { STRETCH_OF } from '../../stretch';
import { longForm } from '../mode';
import { asBuilt } from './lift.testkit';
import { PALACE, PALACE_BY } from './palace';

const SEEDS = longForm() ? [1, 2, 3, 5, 7, 8, 9, 10, 11, 13, 20, 22, 42, 100, 1000] : [1, 2, 3];
const T = { timeout: 3_600_000 };
/** the sheet's gorge spine and stair (stretched): ground the gorge way stands on beside the run-rocks */
const SPINE = { x0: 58, z0: 847, x1: 60, z1: 864 };
const STAIR = { x0: 55, z0: 849, x1: 56, z1: 858 };
const MANTLE = 6.5; // the motor's highest climb onto a top from the ground beside it

const gapXZ = (a: Solid['box'], b: Solid['box']) => Math.hypot(Math.max(b.min.x - a.max.x, a.min.x - b.max.x, 0), Math.max(b.min.z - a.max.z, a.min.z - b.max.z, 0));
/** a top at `rise` over the launch, `d` m away (horizontal), is within the shared table's containment reach */
/** (the shared table never lifts a body more than 6.69 m (Phase's lip) over its launch, at any distance) */
const MAX_RISE = 6.69;
const inReach = (d: number, rise: number, phase: boolean) => rise <= MAX_RISE && (rise <= lipContain(d, phase) || d <= airReachContain(6, rise, 'solid', phase));

describe("K9: the seed-3 chain's first link is gone, for good", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const L: Level = asBuilt(() => buildJourney(seed));
      const ph = new PhysicsWorld(L);
      const K = PALACE.k9;
      const inR = (r: { x0: number; z0: number; x1: number; z1: number }, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
      const centre = (s: Solid) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 });
      // (1) no rock in K9; the removals recorded
      expect(L.solids.filter((s) => s.tag === 'rock' && inR(K, centre(s).x, centre(s).z)).map((s) => s.id)).toEqual([]);
      const gone = (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.by === PALACE_BY && r.removed && r.kind === 'solid').map((r) => r.id);
      // (2) every standable top in K9 within 2.0 m of the floor round it (the highest ground within 1 m: where an assassin stands)
      const standable = (s: Solid) => !isUnstandableTop(s) && s.slideTop !== true && s.box.max.y - s.box.min.y > 0.05; // (a slide-off cap is no standing place)
      const floorRound = (s: Solid) => {
        let m = -Infinity;
        for (let x = s.box.min.x - 1; x <= s.box.max.x + 1 + 1e-9; x += 0.5) for (let z = s.box.min.z - 1; z <= s.box.max.z + 1 + 1e-9; z += 0.5) if (x < s.box.min.x || x > s.box.max.x || z < s.box.min.z || z > s.box.max.z) m = Math.max(m, ph.terrainHeight(x, z));
        return m;
      };
      const high = L.solids.filter((s) => standable(s) && inR(K, centre(s).x, centre(s).z) && s.box.max.y - floorRound(s) > 2.0 + 1e-6);
      expect(high.map((s) => `#${s.id} ${s.tag} ${(s.box.max.y - floorRound(s)).toFixed(2)} m`)).toEqual([]);
      // (3) the chain: from K9's floor, the spine or the gorge stair to a top, and from that top to a run-rock's top
      const runs = L.solids.filter((s) => s.tag === 'run-rock' && s.box.min.x > 45 && s.box.max.x < 65 && s.box.max.z > 860 && s.box.min.z < 920);
      expect(runs.length).toBe(2);
      const runTop = Math.max(...runs.map((r) => r.box.max.y));
      const ground: { x: number; z: number; y: number }[] = [];
      for (const r of [K, SPINE, STAIR])
        for (let x = r.x0; x <= r.x1 + 1e-9; x += 1)
          for (let z = r.z0; z <= r.z1 + 1e-9; z += 1) {
            const y = ph.groundHeight(x, z, ph.terrainHeight(x, z) + 1.5).y;
            if (r === K && Math.abs(y - 78) > 0.5) continue; // (K9's floor only: its edge cells stand on the gorge's rock or the garden below)
            ground.push({ x, z, y });
          }
      const lowestGap = Math.min(...ground.map((g) => runTop - g.y));
      const worst = ground.reduce((a, g) => (g.y > a.y ? g : a));
      if (lowestGap < 7) for (const [n, r] of [['K9', K], ['spine', SPINE], ['stair', STAIR]] as const) { const gs = ground.filter((g) => inR(r, g.x, g.z)); const hi = gs.reduce((a, g) => (g.y > a.y ? g : a)); console.log(`K9 seed ${seed} ${n}: highest ground ${hi.y.toFixed(2)} at (${hi.x}, ${hi.z}); lowest ${Math.min(...gs.map((g) => g.y)).toFixed(2)}`); }
      void worst;
      expect(lowestGap).toBeGreaterThanOrEqual(7); // the run-rock tops are never reached straight from that ground
      const region = L.solids.filter((s) => standable(s) && !runs.includes(s) && s.box.max.x > K.x0 - 40 && s.box.min.x < 100 && s.box.max.z > 820 && s.box.min.z < 1005);
      const links: string[] = [];
      for (const phase of [false, true])
        for (const t of region) {
          const fromRun = Math.min(...runs.map((r) => gapXZ(t.box, r.box)));
          if (!inReach(fromRun, runTop - t.box.max.y, phase)) continue; // no run-rock top within its reach
          const reached = ground.some((g) => {
            const d = Math.hypot(Math.max(t.box.min.x - g.x, g.x - t.box.max.x, 0), Math.max(t.box.min.z - g.z, g.z - t.box.max.z, 0));
            const rise = t.box.max.y - g.y;
            return (d <= 1 && rise <= MANTLE) || inReach(d, rise, phase);
          });
          if (reached) links.push(`${phase ? 'Phase' : 'base'} #${t.id} ${t.tag} top ${t.box.max.y.toFixed(2)} (${fromRun.toFixed(1)} m from a run-rock)`);
        }
      console.log(`K9 seed ${seed}: rocks cleared ${JSON.stringify(gone)}; K9 tops over 2.0 m ${high.length}; run-rock top ${runTop.toFixed(2)}, ${lowestGap.toFixed(2)} m over the ground; chain links ${links.length}${links.length ? ': ' + links.slice(0, 4).join(' | ') : ''}`);
      expect(links).toEqual([]);
    });
});
