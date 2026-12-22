// THE ORDER CHECK TRIES EACH ROUTE IN THE STATE THE GAME HAS AT THAT MOMENT (the lead's standing rule; found by the arena audit): when a boss
// has fallen his seal is gone for good, so on the way to the next seal the earlier ones stand OPEN. With them shut the check never looked
// for a way back through an opened seal and round the outside.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { keepChain, reachClosure } from './closure';
import { ascentOrder } from './validate';

/** A road north through two walls 30 m high, a seal in each. East of a third wall a strip runs from the south ground past both of them;
 *  `strip` false: it is closed half way. */
function twoSeals(strip: boolean): Level {
  const H = 30, S = (id: number, x0: number, z0: number, x1: number, z1: number): Solid => ({ id, box: box3(x0, -1, z0, x1, H, z1), material: 'stone', tag: 'test' });
  const seal = (z: number) => box3(-3, -1, z, 3, H, z + 2);
  const l = makeTestLevel();
  const level = Object.assign(l, {
    terrain: terrainFromFn(-60, -20, 2, 71, 111, () => 0), bounds: box3(-41, -5, -1, 61, 60, 161), rivers: [], zones: [], decor: [], checkpoints: [], barredGates: [], paths: [],
    solids: [
      S(1, -41, -1, -40, 161), S(2, 60, -1, 61, 161), S(3, -41, -1, 61, 0), S(4, -41, 160, 61, 161),
      S(5, -40, 60, -3, 62), S(6, 3, 60, 40, 62), S(7, -40, 110, -3, 112), S(8, 3, 110, 40, 112), S(9, 40, 60, 41, 112),
      ...(strip ? [] : [S(10, 41, 90, 60, 92)]),
    ],
    forts: [1, 2].map((id) => ({ id, name: `fort ${id}`, bounds: box3(-5, 0, id * 50 - 5, 5, 5, id * 50), courtyard: box3(-5, 0, id * 50 - 5, 5, 5, id * 50), entrances: [], seal: [seal(id === 1 ? 60 : 110)] })),
    spawns: { ...l.spawns, player: { x: 0, y: 0, z: 10 }, enemies: [] },
  }) as unknown as Level;
  keepChain(level, [{ x: 0, y: 0, z: 5, s: 0 }, { x: 0, y: 0, z: 155, s: 150 }]);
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
});
