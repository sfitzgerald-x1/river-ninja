// THE KING's WARM GATE (Perf's hitch hunt; the lead 7b38d3cc, the captain f245dc64): while he is dormant he samples his
// ground-path grids (his body's and his henchmen's, KING_AI.warmRadius round his post, KING_AI.warmBudget cells a step)
// only once the player is within KING_AI.warmStartRange (300 m, measured in XZ) of his post — not from the run's first
// step with the player 700 m away.
//
// THE WARM CAN CHANGE A ROUTE'S TIE-BREAK (measured: 18 of 48 queries round his fort pick a different route of the same
// length cold than warm — a fresh sample's floor height is a float64, a cached one the grid's Float32Array, and equal-cost
// routes are then expanded in a different order). So the gate must not change WHEN the warm runs in any fight: with the
// player inside warmStartRange from the run's first step (his spawn is 296.7 m from the post; every shrine and checkpoint
// round his fort nearer) it starts on step 0 as before; from farther away both grids are warm while he is still dormant —
// before he asks his planner anything.
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { scriptedInput } from '../../core/input';
import { buildAscent } from '../../world/ascent';
import { KING_AI } from './king';
import { at, setupReal } from './kingkit';

type Warm = { warmed: boolean; planner: object | null; henchPlanner: object | null; post: Vec3 };
const lv0 = buildAscent(1);
const ksp = lv0.spawns.enemies.find((e) => e.id === 900)!;
const post = ksp.pos;
const w0 = setupReal([], at(post.x, post.y, post.z - 400), buildAscent(1), 0, { autoRespawn: false, check: false });
const ground = (x: number, z: number) => at(x, w0.sim.physics.groundHeight(x, z, 60).y + 0.02, z);

describe('the King warms his path grids only with the player within warmStartRange of his post (XZ)', () => {
  it('beyond 300 m: no warm at all; inside it: the warm starts that step and completes; the distance is XZ only', () => {
    // a player 310 m due south in XZ, raised 400 m (would be under 300 m in 3D? no — XZ alone decides): no planner made
    expect(KING_AI.warmStartRange).toBe(300);
    const far = { x: post.x, y: post.y + 400, z: post.z - 310 };
    const w = setupReal([{ ...ksp }], far, buildAscent(1), 0, { autoRespawn: false, check: false });
    const k = w.king() as unknown as Warm;
    for (let i = 0; i < 120; i++) {
      w.player.pos.x = far.x; w.player.pos.y = far.y; w.player.pos.z = far.z;
      w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
      w.step(scriptedInput([]));
    }
    expect(k.planner).toBeNull();
    expect(k.henchPlanner).toBeNull();
    expect(k.warmed).toBe(false);
    // 290 m in XZ but 400 m above him: inside (XZ) — the warm starts on that step
    const near = { x: post.x, y: post.y + 400, z: post.z - 290 };
    w.player.pos.x = near.x; w.player.pos.y = near.y; w.player.pos.z = near.z;
    w.step(scriptedInput([]));
    expect(k.planner).not.toBeNull();
    let steps = 1;
    while (!k.warmed && steps < 20 * 60) {
      w.player.pos.x = near.x; w.player.pos.y = near.y; w.player.pos.z = near.z;
      w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
      w.step(scriptedInput([]));
      steps++;
    }
    console.log(`[warmgate] beyond 310 m: no warm in 2 s; at 290 m (XZ; 400 m above): both grids warm after ${(steps / 60).toFixed(2)} s`);
    expect(k.warmed).toBe(true);
  });

  it('a player sprinting and Phasing straight at his camp from 299 m: both grids are warm while he is still dormant', () => {
    // the straightest line in: from 300 m due south (XZ) of his post toward it
    const start = ground(post.x, post.z - 299);
    const w = setupReal([{ ...ksp }], start, buildAscent(1), 0, { autoRespawn: false, check: false });
    const k = w.king() as unknown as Warm & { bossInfo(): { engaged: boolean } };
    let warmAt = -1;
    let engagedAt = -1;
    let stateAtWarm = '';
    let distAtWarm = -1;
    for (let i = 0; i < 60 * 60 && engagedAt < 0; i++) {
      const p = w.player.pos;
      const yaw = Math.atan2(post.x - p.x, post.z - p.z);
      w.player.health.hp = w.player.health.max;
      w.step(scriptedInput(['forward', 'sprint'], i % 90 === 0 ? ['ability3'] : [], [], yaw));
      if (warmAt < 0 && k.warmed) {
        warmAt = w.sim.time;
        stateAtWarm = (k as unknown as { currentState(): string }).currentState();
        distAtWarm = Math.hypot(w.player.pos.x - post.x, w.player.pos.z - post.z);
      }
      if (k.bossInfo().engaged) engagedAt = w.sim.time;
    }
    console.log(`[warmgate] sprint + Phase from 299 m: both grids warm at ${warmAt.toFixed(2)} s with the player ${distAtWarm.toFixed(1)} m (XZ) from his post and him ${stateAtWarm}; engaged ${engagedAt < 0 ? 'not within 60 s' : `at ${engagedAt.toFixed(2)} s`}`);
    expect(warmAt).toBeGreaterThan(0);
    expect(stateAtWarm).toBe('dormant'); // warm before he asks his planner anything
    expect(engagedAt < 0 || warmAt < engagedAt).toBe(true);
  });
});
