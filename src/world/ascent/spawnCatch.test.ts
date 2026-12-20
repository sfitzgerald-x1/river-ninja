// A CATCH BEHIND THE SPAWN's GATE LINE (the lead): a kill volume over the low floor behind the gate and its palisade, so a
// body that ever got behind the line is returned to the spawn's ground — and the spawn side can never touch it.
import { describe, expect, it } from 'vitest';
import { buildJourney } from './journey';
import { reachClosure } from './closure';

const T = { timeout: 1_200_000 };
describe('the journey: the catch behind the spawn gate', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: x 46…86, z −460…−436.5, y −3…20; no solid in it; the spawn's closure reaches none of it`, T, () => {
      const l = buildJourney(seed);
      const k = l.zones.find((z) => z.kind === 'killVolume' && z.tag === 'behind the spawn gate')!;
      expect(k).toBeTruthy();
      expect([k.box.min.x, k.box.min.y, k.box.min.z, k.box.max.x, k.box.max.y, k.box.max.z]).toEqual([46, -3, -460, 86, 20, -436.5]);
      const B = k.box;
      expect(l.solids.filter((s) => s.box.min.x < B.max.x && s.box.max.x > B.min.x && s.box.min.y < B.max.y && s.box.max.y > B.min.y && s.box.min.z < B.max.z && s.box.max.z > B.min.z).map((s) => `${s.id} ${s.tag}`)).toEqual([]);
      const sp = l.spawns.player;
      expect(sp.z).toBeGreaterThan(B.max.z + 5);
      // every spawn-side solid by the gate line ends ≥ 1 m in front of it and stands above its top
      const line = l.solids.filter((s) => s.box.max.x > B.min.x && s.box.min.x < B.max.x && s.box.min.z < -430 && s.box.max.z > -437);
      expect(line.length).toBeGreaterThan(0);
      for (const s of line) expect(s.box.min.z).toBeGreaterThanOrEqual(B.max.z + 1 - 1e-6);
      const cl = reachClosure(l, { x0: 20, z0: -460, x1: 110, z1: -380 }, [{ x: sp.x, z: sp.z, y: sp.y }]);
      const inside = cl.nodes.filter((n, i) => cl.reached[i] && n.x > B.min.x - 0.35 && n.x < B.max.x + 0.35 && n.z < B.max.z + 0.35 && n.y < B.max.y);
      console.log(`spawn catch, seed ${seed}: line solids ${line.length}; reached from the spawn inside the catch: ${inside.length}`);
      expect(inside).toEqual([]);
    });
});
