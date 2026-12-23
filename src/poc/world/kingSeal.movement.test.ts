// Short seed-1 movement proof. Same real route as the journey walk; the only difference between
// the two runs is removing the King's exit seal, so an unrelated obstacle cannot satisfy the proof.
import { expect, it } from 'vitest';
import { GateController } from '../../core/gates';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { buildJourney, JOURNEY_CUT } from '../../world/ascent/journey';
import { ASCENT_ROUTE } from '../../world/ascent/route';
import { driveRoute } from './routeDriver';

it("seed 1: the real player reaches the King's exit but cannot cross its closed seal", { timeout: 180_000 }, () => {
  const level = buildJourney(1);
  const king = level.forts[0];
  expect(king?.seal?.length, 'a nonempty King exit seal').toBeGreaterThan(0);
  const far = Math.max(...king.seal!.map((box) => box.max.z));
  const cut = ASCENT_ROUTE.findIndex(({ z }) => z >= JOURNEY_CUT - 0.6);
  const route = ASCENT_ROUTE.slice(1, cut < 0 ? undefined : cut);
  expect(route.at(-1)?.z, 'the route deliberately goes beyond the seal').toBeGreaterThan(far + 1.5);

  function walk(open: boolean) {
    const forts = open ? level.forts.map((fort) => fort.id === king.id ? { ...fort, seal: [] } : fort) : level.forts;
    const sim = new Sim({ ...level, forts });
    const gates = new GateController(sim);
    const step = sim.step.bind(sim);
    sim.step = (input, dt) => {
      const result = step(input, dt);
      gates.step();
      return result;
    };
    const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw });
    sim.add(player);
    const run = driveRoute(sim, player, [player.pos, ...route], { legTimeout: 20 });
    return { ...run, z: player.pos.z };
  }

  const open = walk(true);
  expect(open.failure, 'the same route works with the seal removed').toBeNull();
  expect(open.z, 'the unsealed control crosses the line').toBeGreaterThan(far + 0.5);
  const shut = walk(false);
  expect(shut.z, 'the closed run reaches the seal rather than stopping early').toBeGreaterThan(far - 4);
  expect(shut.failure, 'the shut seal stops the same route').not.toBeNull();
  expect(shut.z, 'the closed run stays on the near side').toBeLessThan(far + 0.5);
});
