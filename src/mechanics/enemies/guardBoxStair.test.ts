// GUARD BOX, the way home down a stair (the palace's last stair, seed 1): a boxed red that let him go stood still for good a
// few centimetres short of the next step — at the end of a 'walk' link but still borne by the step it came from.
import { expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { NORTH_LIFT_OF } from '../../world/northLift';
import type { NinjaActor } from './index';
import { at, setupReal, type World } from './testkit';

it('3031 and 3032 walk home from where they used to stand still, and stay there', { timeout: 60_000 }, () => {
  const l = buildJourney(1), dy = NORTH_LIFT_OF.get(l)?.dy ?? 0, spawns = l.spawns.enemies.filter((e) => e.id === 3031 || e.id === 3032);
  expect(spawns.map((s) => !!s.guardBox)).toEqual([true, true]);
  for (const [id, x, y, z] of [[3031, -27.237, 75.526, 924.322], [3032, -23.984, 78.001, 919.818], [3032, -23.966, 78.001, 919.745]] as const) {
    const w = setupReal(spawns.map((s) => ({ ...s })), at(26, 70 + dy, 772), l, 0) as unknown as World;
    const n = w.ninjas.find((a) => a.id === id)! as NinjaActor;
    w.step(scriptedInput());
    Object.assign(n.pos, { x, y: y + dy, z }); // (the valley lifts the palace)
    (n as unknown as { returning: boolean }).returning = true;
    let home = -1;
    for (let i = 0; i < 40 * 60; i++) {
      w.step(scriptedInput());
      if (home < 0 && distXZ(n.pos, n.spawnPos) < 0.6 && Math.abs(n.pos.y - n.spawnPos.y) < 0.6) home = w.sim.time;
    }
    expect(home, `${id} from (${x}, ${z}): it is at ${JSON.stringify(n.pos)}`).toBeGreaterThan(0);
    expect(home).toBeLessThan(20);
    expect(distXZ(n.pos, n.spawnPos), 'and stays').toBeLessThan(0.6);
  }
});
