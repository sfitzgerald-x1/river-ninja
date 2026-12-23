// THE THREE BOSSES' GATES, AS BUILT, OVER THE GROUND BEFORE THEIR DOORS (the mechanics lead's rule, 2026-12-23). A gate that sheds the player: its edge stands 8.8 m over
// the highest place he can stand before it — the 5.2 m his feet reached beside a launched red (the movement audit, 20,000 tries, a ceiling) and 3.6 m of air; and no plain
// wall he could run up stands within 14 m before it. A plain gate: 8.7 m. `SEAL_RULE.over` in build.ts is where the builder starts and proves nothing.
// The leaves, which only the running game puts up, have to be of one kind with the posts and the lintel.
//  "Before it" is 12 m on the arena's side between the posts. Not here: places further off (the walls of the King's fort: flown, 5.0 m left on the plain gate of 19.0 m),
//  round pieces, trunks, and what stands behind the gate.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { GateController } from '../../core/gates';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { beyondSeal } from './closure';
import { buildJourney } from './journey';

const NEED = { sheds: 8.8, plain: 8.7 } as const;
interface Gate { fort: number; edge: number; sheds: boolean; leaves: boolean[]; over: number; from: string; walls: string[] }
/** the gate of a fort: its parts, its edge, and the least it stands over a place he can stand on before it */
function gate(l: Level, fort: number): Gate {
  const ph = new PhysicsWorld(l), S = l.forts.find((f) => f.id === fort)!.seal!.at(-1)!;
  const up = beyondSeal(S, l)[4].z > S.max.z ? 1 : -1;
  const own = l.solids.filter((s) => (s.tag === 'seal-post' || s.tag === 'seal-lintel') && s.box.max.x > S.min.x - 3 && s.box.min.x < S.max.x + 3 && s.box.max.z > S.min.z - 3 && s.box.min.z < S.max.z + 3);
  const edge = Math.max(...own.map((s) => s.box.max.y)), x0 = Math.min(...own.map((s) => s.box.min.x)), x1 = Math.max(...own.map((s) => s.box.max.x));
  const face = up > 0 ? Math.min(...own.map((s) => s.box.min.z)) : Math.max(...own.map((s) => s.box.max.z));
  let high = { y: -Infinity, from: '' };
  const put = (y: number, what: string, x: number, z: number) => { if (y > high.y) high = { y, from: `${what} (${x.toFixed(1)}, ${y.toFixed(2)}, ${z.toFixed(1)})` }; };
  for (let x = x0 + 0.4; x <= x1 - 0.4; x += 0.25)
    for (let d = 0.4; d <= 12; d += 0.25) {
      const z = face - up * d;
      // (the way itself, not the rim of a cut beside it: at least 3 m under the edge, and not too steep to stand on)
      if (ph.terrain.slopeDeg(x, z) <= 50 && ph.terrainHeight(x, z) < edge - 3) put(ph.terrainHeight(x, z), 'ground', x, z);
      const q = ph.groundHeight(x, z, edge - 1);
      if (q.solid && !q.solid.slideTop && q.solid.tag !== 'trunk' && !own.includes(q.solid)) put(q.y, q.solid.tag ?? q.solid.material, x, z);
    }
  const away = (b: Box3) => Math.hypot(Math.max(b.min.x - x1, 0, x0 - b.max.x), Math.max(b.min.z - S.max.z, 0, S.min.z - b.max.z));
  const walls = l.solids.filter((s) => s.shape !== 'cylinder' && !s.slideTop && !['trunk', 'vine', 'ward'].includes(s.tag ?? '') && !own.includes(s) && away(s.box) <= 14 && (up > 0 ? s.box.min.z < S.max.z : s.box.max.z > S.min.z)
    && s.box.max.y - Math.max(s.box.min.y, ph.terrainHeight((s.box.min.x + s.box.max.x) / 2, up > 0 ? s.box.min.z - 0.4 : s.box.max.z + 0.4)) >= 1.5).map((s) => `${s.tag ?? s.material} ${s.id}`);
  // (the leaves are no solids of the level: the game's gate controller puts them up)
  const sim = new Sim(l);
  new GateController(sim);
  const leaves = sim.physics.dynamicSolids().filter((s) => s.tag === 'seal' && s.group === fort).map((s) => s.slideTop === true);
  return { fort, edge, leaves, sheds: own.every((s) => s.slideTop === true), over: edge - high.y, from: high.from, walls };
}
const faults = (g: Gate): string[] => [
  ...(!g.leaves.length || g.leaves.some((v) => v !== g.sheds) ? [`gate ${g.fort}: its ${g.leaves.length} leaves do not go with its posts and its lintel (${g.sheds ? 'shedding' : 'plain'})`] : []),
  ...(g.over < (g.sheds ? NEED.sheds : NEED.plain) - 1e-6 ? [`gate ${g.fort}: its edge at ${g.edge.toFixed(2)} is only ${g.over.toFixed(2)} m over ${g.from}`] : []),
  ...(g.sheds && g.walls.length ? [`gate ${g.fort} sheds him, but a plain wall stands beside it: ${g.walls.slice(0, 4).join(', ')}`] : []),
];

describe("the three bosses' gates over the ground before their doors", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: each is high enough; the control, the King's as it was, is not`, { timeout: 300_000 }, () => {
      const l = buildJourney(seed), all = [1, 2, 3].map((k) => gate(l, k));
      for (const g of all) console.log(`BOSS GATE seed ${seed}, fort ${g.fort}: edge ${g.edge.toFixed(2)}, ${g.over.toFixed(2)} m over ${g.from}, ${g.sheds ? 'sheds him' : 'plain'}, ${g.leaves.filter(Boolean).length} of ${g.leaves.length} leaves shed him`);
      expect(all.map((g) => g.sheds)).toEqual([true, false, false]);
      expect(all.flatMap(faults)).toEqual([]);
      const king = (s: Solid) => (s.tag === 'seal-post' || s.tag === 'seal-lintel') && s.slideTop === true;
      const change = (f: (s: Solid) => Solid, more: Solid[] = []): string[] => faults(gate({ ...l, solids: [...l.solids.map((s) => (king(s) ? f(s) : s)), ...more] }, 1));
      const lower = (s: Solid): Solid => ({ ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y - 0.5, s.box.max.z) });
      expect(change(lower)).toHaveLength(1);
      expect(change((s) => ({ ...lower(s), slideTop: undefined }))).toHaveLength(1);
      // (a lintel that is not right over the leaves makes them plain: then they no longer go with their gate)
      expect(change((s) => (s.tag === 'seal-lintel' ? { ...s, box: box3(s.box.min.x, s.box.min.y + 0.3, s.box.min.z, s.box.max.x, s.box.max.y + 0.3, s.box.max.z) } : s))).toContainEqual(expect.stringContaining('leaves do not go with'));
      const S = l.forts.find((f) => f.id === 1)!.seal!.at(-1)!;
      // (he could stand on that wall as well, so it may be named twice)
      expect(change((s) => s, [{ id: 99_901, box: box3(S.min.x - 1, 4, S.min.z - 9, S.min.x, 16, S.min.z - 5), material: 'stone', tag: 'test-wall' }])).toContainEqual(expect.stringContaining('a plain wall stands beside it'));
    });
});
