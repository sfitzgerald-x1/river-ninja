// ON FOOT FIRST, two more things the Mechanics Lead asked for:
//  1. K3 ASSERTED DIRECTLY (its strike-time test passed on main because a route search happened to fail): with the player
//     walking away on open ground, blade 2106 is on his level within about 4 s of the spring and throws at most once from the
//     terrace edge — on the level as it is, and with leg 3's two practice walls taken out (journey seeds 1–3).
//  2. THE OPPOSITE FAULT: going on foot first never takes a blade off a deep drop or into deep water to reach him.
import { describe, expect, it } from 'vitest';
import type { Level, Solid, Zone } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { at, flatLevel, setup, setupReal, spawn, zone } from './testkit';

const PI = Math.PI;
/** The two practice walls of leg 3 (x 21–32, z 430.5–436.1), gone already or taken out here. */
const wallsOut = (L: Level): Level => ({ ...L, solids: L.solids.filter((s) => !(s.box.min.x > 20.5 && s.box.max.x < 32.5 && s.box.min.z > 430 && s.box.max.z < 436.6)) });

describe('K3 asserted directly: he walks away, 2106 comes down to him', () => {
  for (const seed of [1, 2, 3]) {
    const level = buildJourney(seed);
    for (const [what, L] of [['the level as it is', level], ['the two practice walls out', wallsOut(level)]] as const)
      it(`seed ${seed}, ${what}: on his level within 4.3 s, at most one throw from the edge`, () => {
        const w = setupReal(L.spawns.enemies.filter((e) => e.id === 2105 || e.id === 2106), at(36, 47.85, 409.5), L, 0);
        w.run(0.05);
        let spring = -1, down = -1, throws = 0, throwing = false;
        for (let i = 0; i < 20 * 60 && (spring < 0 || w.sim.time - spring < 7); i++) {
          const inp = spring < 0 ? scriptedInput(['forward'], [], [], 0) : scriptedInput(['forward'], [], [], PI);
          if (spring >= 0) inp.move = { x: 0, y: 0.45 };
          w.player.health.invuln = 5;
          w.step(inp);
          if (spring < 0 && w.events('ambush').length) spring = w.sim.time;
          if (spring < 0) continue;
          const n = w.ninjas.find((b) => b.id === 2106)!;
          if (down < 0 && n.pos.y < 49) down = w.sim.time - spring;
          const now = n.debug().action === 'throwWindup';
          if (now && !throwing && down < 0) throws++;
          throwing = now;
        }
        expect(spring).toBeGreaterThan(0);
        expect(down, 'down on his level').toBeGreaterThan(0);
        expect(down).toBeLessThan(4.3);
        expect(throws, 'throws from the edge').toBeLessThanOrEqual(1);
      });
  }
});

describe('on foot first never means over a deep drop or through deep water', () => {
  /** The deck of footFirst.test.ts, with something between it and the blade's terrace. */
  const deck = { id: 1, box: box3(-6, -1, -3, 6, 3.05, 2), material: 'wood' } as Solid;
  const run = (L: Level, y: number, z: number) => {
    const w = setup([spawn(7501, at(0, y, z), PI)], at(0, 3.1, 0), L, 0);
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let lowest = n.pos.y, wet = false;
    for (let i = 0; i < 900; i++) {
      w.player.health.invuln = 5;
      w.step(emptyInput());
      lowest = Math.min(lowest, n.pos.y);
      wet = wet || w.sim.physics.inZone(n.bounds(), 'deepWater');
    }
    return { n, lowest, wet };
  };
  it('a 9 m gorge between them: it stays up, alive', () => {
    const r = run(flatLevel([deck], [], (_x, z) => (z >= 12 ? 6.2 : z >= 8 ? 3 : z >= 4 ? -6 : z >= 2 ? 3 : 0)), 6.2, 18);
    expect(r.lowest, 'never into the gorge').toBeGreaterThan(2.5);
    expect(r.n.alive()).toBe(true);
  });
  it('deep water between them: never in it', () => {
    const water: Zone = zone('deepWater', box3(-60, -3, 4, 60, 2.4, 8));
    const r = run(flatLevel([deck], [water], (_x, z) => (z >= 12 ? 6.2 : z >= 8 ? 3 : z >= 4 ? 0.5 : z >= 2 ? 3 : 0)), 6.2, 18);
    expect(r.wet).toBe(false);
    expect(r.n.alive()).toBe(true);
  });
});
