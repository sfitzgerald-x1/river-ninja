// The jump drivers other modules use to verify crossings with the real Player: they reproduce the measured reach.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { AIR_DECK, airLevel } from './airReach';
import { createPlayer } from './index';
import { flatLevel } from './kickkit';
import { highJump, longJump } from './jumpkit';
import { BODY_R } from './motor';
import { MOTOR_REACH_MEASURED as T } from './reachTable';
import { inp } from './testkit';

/** One idle step to place him. */
const settle = (sim: Sim) => sim.step(inp({}), 1 / 60);

describe('jumpkit: the best-known long jump', () => {
  for (const [runUp, rise, onto, G, tries] of [
    [14, 0, 'solid', 23.5, 1],
    [14, -0.6, 'solid', 17.3, 10],
    [8, 0.8, 'terrain', 14.6, 10],
    [4, 2, 'solid', 22.0, 1],
    [0, 0, 'solid', 15.0, 1],
  ] as [number, number, 'solid' | 'terrain', number, number][])
    it(`run-up ${runUp} m, a ${G} m gap ${rise >= 0 ? 'rising' : 'dropping'} ${Math.abs(rise)} m onto ${onto}: lands standing on the far side${tries > 1 ? ` in ${tries} of ${tries} jittered tries (± 2 ticks, ± 0.05 rad)` : ''}`, () => {
      let ok = 0;
      for (let n = 0; n < tries; n++) {
        const level = makeTestLevel();
        airLevel(runUp, onto, rise, G)(level);
        const sim = new Sim(level);
        const p = createPlayer({ spawn: { x: 0, y: AIR_DECK, z: runUp > 0 ? -runUp : -0.36 }, yaw: 0 });
        sim.add(p);
        settle(sim);
        const r = longJump(sim, p, { target: { x: 0, z: G + 5 }, rise, onto, standing: runUp === 0, jitter: tries > 1 ? { ticks: 2, yaw: 0.05, seed: n + 1 } : undefined });
        // (on the far side by the footprint, as the motor stands a body: since AIR-STEP a low arrival steps up with its
        //  leading edge on the deck — standable, ≥ 0.1 m of footprint over it)
        if (r.standing && r.landed.z + BODY_R >= G + 0.1 && Math.abs(r.landed.y - (AIR_DECK + rise)) < 0.1) ok++;
      }
      expect(ok).toBe(tries);
    }, 60_000);
});

describe('jumpkit: the high jump', () => {
  const face = (h: number): Solid[] => [{ id: 1, box: box3(-0.5, -1, 1, 0.5, h, 6), material: 'stone' } as Solid];
  it('a ledge just under the measured double-jump grab is grabbed and mantled; one above it is not', () => {
    const top = T.jump.ledgeGrab.double.max;
    for (const [h, want] of [[top - 0.15, true], [top + 0.3, false]] as const) {
      const level = makeTestLevel();
      flatLevel(face(h))(level);
      const sim = new Sim(level);
      const p = createPlayer({ spawn: { x: 0, y: 0, z: 0.4 }, yaw: 0 });
      sim.add(p);
      settle(sim);
      const r = highJump(sim, p, { toward: { x: 0, z: 5 }, double: true, grab: true });
      expect(r.standing && r.landed.y > h - 0.1, `ledge ${h.toFixed(2)}`).toBe(want);
    }
  });
});
