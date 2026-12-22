// THE ORDER CHECK TRIES EACH ROUTE IN THE STATE THE GAME HAS AT THAT MOMENT (the lead's standing rule; found by the arena audit): when a boss
// has fallen his seal is gone for good, so on the way to the next seal the earlier ones stand OPEN. With them shut the check never looked
// for a way back through an opened seal and round the outside.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { beyondSeal, keepChain, reachClosure } from './closure';
import { ascentOrder } from './validate';

/** A road north through two walls 30 m high, a seal in each. East of a third wall a strip runs from the south ground past both of them;
 *  `strip` false: it is closed half way. `back`: the third wall runs on north, and only from this z on does the strip
 *  meet the road again; between the seal and there the road climbs 10 m and drops off a ledge, so nobody walks back along it. */
function twoSeals(strip: boolean, back = 112): Level {
  const H = 30, S = (id: number, x0: number, z0: number, x1: number, z1: number): Solid => ({ id, box: box3(x0, -1, z0, x1, H, z1), material: 'stone', tag: 'test' });
  const seal = (z: number) => box3(-3, -1, z, 3, H, z + 2);
  const end = back > 112 ? back + 40 : 160;
  const l = makeTestLevel();
  const level = Object.assign(l, {
    terrain: terrainFromFn(-60, -20, 2, 71, Math.ceil((end + 62) / 2), (x, z) => (back > 112 && x <= 20 && z > 115 && z < 153 ? Math.min(10, (z - 115) / 2) : 0)), bounds: box3(-21, -5, -1, 31, 60, end + 1), rivers: [], zones: [], decor: [], checkpoints: [], barredGates: [], paths: [],
    solids: [
      S(1, -21, -1, -20, end + 1), S(2, 30, -1, 31, end + 1), S(3, -21, -1, 31, 0), S(4, -21, end, 31, end + 1),
      S(5, -20, 60, -3, 62), S(6, 3, 60, 20, 62), S(7, -20, 110, -3, 112), S(8, 3, 110, 20, 112), S(9, 20, 60, 21, back),
      ...(strip ? [] : [S(10, 21, 90, 30, 92)]),
    ],
    forts: [1, 2].map((id) => ({ id, name: `fort ${id}`, bounds: box3(-5, 0, id * 50 - 5, 5, 5, id * 50), courtyard: box3(-5, 0, id * 50 - 5, 5, 5, id * 50), entrances: [], seal: [seal(id === 1 ? 60 : 110)] })),
    spawns: { ...l.spawns, player: { x: 0, y: 0, z: 10 }, enemies: [] },
  }) as unknown as Level;
  keepChain(level, [{ x: 0, y: 0, z: 5, s: 0 }, { x: 0, y: 0, z: end - 5, s: end - 10 }]);
  return level;
}

describe('the order check and the state of the seals', () => {
  it('a way past seal 2 that goes back through the opened seal 1 and round the outside is found; closed half way there is none', () => {
    const l = twoSeals(true);
    const r = ascentOrder(l);
    console.log(`ORDER STATE: ${r.stages.map((s) => `from ${s.from}, ${s.state}: ${s.reached ? `past seal ${s.past}` : 'not past'} (${s.surfaces} places)`).join(' | ')}`);
    expect(r.stages.map((s) => !!s.reached)).toEqual([false, true]);
    expect(r.stages.map((s) => s.state)).toEqual(['seals 1 and 2 shut', 'seal 1 open, seal 2 shut']);
    expect(r.problems.join('\n')).toMatch(/from past seal 1, seal 1 open, seal 2 shut, .* reaches past seal 2/);
    // (as it was, with every seal shut at every stage: from between the seals he comes nowhere, and the check was green)
    const B = l.bounds, all = l.forts.flatMap((f) => f.seal!);
    const old = reachClosure(l, { x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z }, [{ x: 0, y: 0, z: 80 }], all);
    expect(old.reachedIn({ x0: -2, z0: 118, x1: 2, z1: 122 })).toEqual([]);
    expect(old.reachedIn({ x0: -2, z0: 98, x1: 2, z1: 102 }).length).toBeGreaterThan(0);
    const shut = ascentOrder(twoSeals(false));
    expect(shut.problems).toEqual([]);
    expect(shut.stages[1].surfaces).toBeGreaterThan(shut.stages[0].surfaces); // (the ground behind the opened seal is in it)
  }, 300_000);
  it("a way round that meets the road again only 46.5 m beyond the seal is found (Sol on #527): the first 40 m past it, all that was looked at, stay untouched", () => {
    const l = twoSeals(true, 157.5), S = l.forts[1].seal![0], r = ascentOrder(l);
    expect(r.stages.map((s) => !!s.reached)).toEqual([false, true]);
    const at = r.stages[1].route[r.stages[1].route.length - 1];
    console.log(`ORDER STATE: seal 2's middle z ${(S.min.z + S.max.z) / 2}; he comes to the road at (${at.x}, ${at.z}); ${r.problems.length} problem(s)`);
    expect(at.z).toBeGreaterThan(111 + 40);
    // (as it was: from between the seals, seal 1 open, he comes nowhere near any of the first 40 m)
    const near = beyondSeal(S, l), B = l.bounds, cl = reachClosure(l, { x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z }, [{ x: 0, y: 0, z: 80 }], [S]);
    expect(Math.max(...near.map((p) => p.z))).toBeLessThanOrEqual(151);
    expect(near.filter((p) => cl.reachedIn({ x0: p.x - 1.5, z0: p.z - 1.5, x1: p.x + 1.5, z1: p.z + 1.5 }).some((q) => q.y >= p.y - 2))).toEqual([]);
  }, 300_000);
});
