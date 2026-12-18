// THE A3 SEAL-TOP LONG JUMPS (always on, real motor, cut 1A-2b): the exact `longJump` tries (movement's jumpkit,
// rn/movement d2959c6) that landed STANDING on A3's old seal top (4.68 m up, ≈ 24 m from the standing wall pair's top),
// recorded tick by tick and replayed here with plain `sim.step` — no jumpkit needed. With the gate raised by the hard-line
// rule (its top ≥ 7.5 m over every standable surface within AIR_REACH_MAX + 2 m), none may land on or beyond the line.
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { arenasOf } from '../../world/ascent/arenas';
import { ascentOf } from '../../world/ascent/memo';
import { closedLevel } from './motorAttempts';
import JUMPS from './fixtures/a3SealJumps.json';

interface Tick { d: string[]; p: string[]; r: string[]; h: Record<string, number>; m: [number, number]; y: number; pi: number; a: [number, number, number]; c: [number, number, number]; dt: number }
interface Jump { seed: number; spot: number; standing: boolean; k: number; start: { x: number; y: number; z: number }; yaw0: number; landed: { x: number; y: number; z: number }; ticks: Tick[] }

function input(t: Tick): InputState {
  const i = emptyInput();
  for (const a of t.d) (i.down as Record<string, boolean>)[a] = true;
  for (const a of t.p) (i.pressed as Record<string, boolean>)[a] = true;
  for (const a of t.r) (i.released as Record<string, boolean>)[a] = true;
  for (const [a, v] of Object.entries(t.h)) (i.held as Record<string, number>)[a] = v;
  i.move = { x: t.m[0], y: t.m[1] };
  i.cameraYaw = t.y;
  i.cameraPitch = t.pi;
  i.aimDir = { x: t.a[0], y: t.a[1], z: t.a[2] };
  i.cameraPos = { x: t.c[0], y: t.c[1], z: t.c[2] };
  return i;
}

describe('A3: the recorded seal-top long jumps (real motor, replayed)', () => {
  for (const j of JUMPS as unknown as Jump[])
    it(`seed ${j.seed}, spot ${j.spot} (${j.start.x.toFixed(2)}, ${j.start.z.toFixed(2)}), jitter ${j.k}: lands neither on the line nor beyond it`, { timeout: 120_000 }, () => {
      const L = ascentOf(j.seed);
      const A = arenasOf(L).find((a) => a.stop === 'A3')!;
      const f = L.forts.find((ff) => ff.id === A.fortId)!;
      const seal = f.seal![0];
      const lv = closedLevel(L);
      const sim = new Sim(lv);
      const p = createPlayer({ spawn: j.start, yaw: j.yaw0 });
      sim.add(p);
      sim.step(inp({}), 1 / 60);
      let worst = -Infinity;
      let beyond = false;
      for (const t of j.ticks) {
        sim.step(input(t), t.dt);
        worst = Math.max(worst, p.pos.y);
        // standing on the line's solids (over the seal's span) or past the seal on the way on
        if (p.motor.grounded && p.pos.z > seal.min.z - 1.5 && p.pos.y > seal.min.y + 1.5) beyond = true;
      }
      for (let k = 0; k < 120; k++) {
        sim.step(inp({}), 1 / 60);
        if (p.motor.grounded && p.pos.z > seal.min.z - 1.5 && p.pos.y > seal.min.y + 1.5) beyond = true;
      }
      console.log(`A3 seal jump (seed ${j.seed}, spot ${j.spot}): recorded landing (${j.landed.x.toFixed(2)}, ${j.landed.y.toFixed(2)}, ${j.landed.z.toFixed(2)}); replay ends (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}), peak ${worst.toFixed(2)}, seal top ${seal.max.y.toFixed(2)}, on/beyond the line ${beyond}`);
      expect(beyond).toBe(false);
    });
});
