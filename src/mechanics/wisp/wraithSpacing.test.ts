import { describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { flatLevel } from '../archer/testkit';
import { components } from '../../game/registry';
import { Battles } from '../enemies/battle';
import { createWraith, WraithActor } from './wraith';

function makeBattleSim(spawns: EnemySpawn[]) {
  const ground = [box3(-30, -2, -30, 30, 10, 30)];
  const L = flatLevel();
  L.spawns.player = { x: 0, y: 0, z: 0 };
  L.spawns.enemies = spawns;
  L.battles = [{ groupId: 700, ground, gap: 0.4, pressing: { max: 2, within: 6 } }];
  const sim = new Sim(L);
  const player = components.createPlayer(sim, L);
  const battles = new Battles(L);
  const wraiths: WraithActor[] = [];
  for (const sp of spawns) {
    const w = createWraith(sp, L) as WraithActor;
    sim.add(w);
    wraiths.push(w);
  }
  const camInput = () => {
    const inp = emptyInput();
    inp.cameraYaw = 0;
    inp.cameraPos = { x: 0, y: 2.2, z: -4 };
    inp.aimDir = { x: 0, y: 0, z: 1 };
    inp.fovY = Math.PI / 3;
    inp.aspect = 16 / 9;
    return inp;
  };
  const step = () => {
    const ctx = sim.step(camInput(), FIXED_DT);
    battles.step(ctx);
    return ctx;
  };
  return { sim, player, wraiths, camInput, step };
}

describe('Wraith pickGrave >= 3 m spacing from another living wraith (winter #3365 + #3118)', () => {
  it('1. second wraith never rises within 3 m of a living wraith sharing its graves or open ring ahead', () => {
    const g1: Vec3 = { x: 0, y: 0, z: 8.5 }; // ideal 8.5 m directly ahead
    const g2: Vec3 = { x: 5, y: 0, z: 9.0 }; // 5.0 m away from g1, still in picture
    const ground = [box3(-30, -2, -30, 30, 10, 30)];
    const sp1: EnemySpawn = { id: 3365, kind: 'ninja', class: 'wisp', pos: g1, yaw: Math.PI, groupId: 700, ground, patrol: [g2] };
    const sp2: EnemySpawn = { id: 3118, kind: 'ninja', class: 'wisp', pos: g1, yaw: Math.PI, groupId: 700, ground, patrol: [g2] };
    const { sim, wraiths: [w1, w2], camInput, step } = makeBattleSim([sp1, sp2]);

    // Wake w1 first so it rises at g1 (0, 8.5)
    step();
    w1.notice(sim.context(camInput(), FIXED_DT), { x: 0, y: 0, z: 0 }, 'sight');
    for (let i = 0; i < 40; i++) step();
    expect(distXZ(w1.pos, g1), 'w1 rose at g1 (0, 8.5)').toBeLessThan(0.5);

    // Now wake w2 with identical graves [g1, g2] -> must NOT share g1, must pick g2 (>= 3 m from w1)
    w2.notice(sim.context(camInput(), FIXED_DT), { x: 0, y: 0, z: 0 }, 'sight');
    for (let i = 0; i < 10; i++) step();
    expect(w2.view().anim, 'w2 rose in picture').toBe('rise');
    expect(distXZ(w2.pos, w1.pos), 'w2 rose >= 3 m from w1').toBeGreaterThanOrEqual(3.0 - 1e-6);
    expect(distXZ(w2.pos, g2), 'w2 took the second grave g2').toBeLessThan(0.5);
  });

  it('2. single wraith picks the exact same ideal grave as without the spacing line', () => {
    const g1: Vec3 = { x: 0, y: 0, z: 8.5 };
    const g2: Vec3 = { x: 5, y: 0, z: 9.0 };
    const ground = [box3(-30, -2, -30, 30, 10, 30)];
    const sp1: EnemySpawn = { id: 3118, kind: 'ninja', class: 'wisp', pos: g1, yaw: Math.PI, groupId: 700, ground, patrol: [g2] };
    const { sim, wraiths: [w1], camInput, step } = makeBattleSim([sp1]);

    step();
    w1.notice(sim.context(camInput(), FIXED_DT), { x: 0, y: 0, z: 0 }, 'sight');
    for (let i = 0; i < 10; i++) step();
    expect(w1.view().anim, 'single wraith rose').toBe('rise');
    expect(distXZ(w1.pos, g1), 'single wraith picked g1 (0, 8.5) unchanged').toBeLessThan(0.5);
  });
});
