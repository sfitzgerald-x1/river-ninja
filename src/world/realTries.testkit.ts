// TEST HELPER: the REAL player for the world's "can he get there" rows, with his real combat kit (no Phase: that is `phaseKit`, the
// movement coder's), and the chains of moves he tries. A player made without `combat` ignores the attack key, and a spin is a HOLD of
// 0.3 s and a release, not a tap: rows that mean "with a spin" count the spins that really fired in the air (`AirSpins`).
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import type { Sim } from '../core/sim';
import { createCombatKit } from '../mechanics/combat';
import { createPlayer } from '../mechanics/player';

export type RealPlayer = ReturnType<typeof createPlayer>;
/** [ticks of run-up, double jump, dash, wall kicks, attack held from … to]: ticks after take-off; the attack may be held from before it */
export type Chain = readonly [run: number, dj: number | null, dash: number | null, kick: boolean, spin: readonly [number, number] | null];
/** run-up, jump, double jump, dash, kick, and spins let go at the start, the middle and the end of the flight */
export const CHAINS: readonly Chain[] = [
  [0, 14, 30, false, [2, 24]], [18, 30, 18, true, [20, 42]], [30, null, 22, true, [-16, 6]], [18, 40, null, false, [12, 34]], [30, 10, 40, true, [24, 48]],
  [0, 20, 10, true, [28, 50]], [18, null, null, true, [-10, 12]], [30, 8, null, true, [14, 36]], [18, 24, 48, false, [30, 56]], [30, 26, 50, true, null],
];
export function realPlayer(sim: Sim, spawn = { x: 0, y: 100, z: 0 }): { p: RealPlayer; airSpins: () => number } {
  const p = createPlayer({ spawn, yaw: 0, combat: createCombatKit().combat });
  sim.add(p);
  let n = 0;
  sim.events.on('chargeRelease', (e) => {
    // (really in the air: a swimmer is not on his feet either, and a spin in the water moves him nowhere)
    if (e.ownerId === p.id && !p.body.grounded && p.body.mode === 'air') n++;
  });
  return { p, airSpins: () => n };
}
/** one tick of a chain, sprinting towards `yaw`; `k` counts from the start of the run-up. From a ledge he pulls himself up. */
export function chainStep(sim: Sim, p: RealPlayer, yaw: number, k: number, [run, dj, dash, kick, spin]: Chain): void {
  const a = k - run;
  const jump = a === 0 || a === dj || (kick && a > 12 && a % 9 === 0 && !!p.body.wallNormal) || (p.body.mode === 'ledgeHang' && k % 6 === 0);
  const up = a >= 0 && a < 70;
  // (a press asked for before the run-up begins starts with it)
  const from = spin ? Math.max(spin[0], -run) : 0;
  const swing = !!spin && a >= from && a < spin[1];
  const input = { ...emptyInput(), move: { x: 0, y: 1 }, cameraYaw: yaw } as ReturnType<typeof emptyInput>;
  input.down = { ...input.down, forward: true, sprint: true, jump: up, attack: swing };
  input.held = { ...input.held, sprint: 1, jump: up ? a * FIXED_DT : 0, attack: swing ? (a - from) * FIXED_DT : 0 };
  input.pressed = { ...input.pressed, jump, dodge: a === dash, attack: !!spin && a === from };
  input.released = { ...input.released, attack: !!spin && a === spin[1] };
  sim.step(input, FIXED_DT);
}
