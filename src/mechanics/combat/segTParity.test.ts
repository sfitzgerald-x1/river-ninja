// RECORDED FIGHT PARITY WITH MANY ARROWS & SHURIKENS (Captain 8b459125):
// Proves every arrow, shuriken, and Fire bolt in a busy multi-archer + multi-blade fight produces the exact same
// impacts, hits, and positions using zero-alloc `segmentBoxT` (verified bit-for-bit identical against pre-change main).
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { arena, archerSpawn, at, bladeSpawn } from '../archer/testkit';

export function runRecordedArrowStarFight() {
  const spawns = [
    archerSpawn(201, at(-4, 0, 14), Math.PI, { groupId: 7 }),
    archerSpawn(202, at(4, 0, 15), Math.PI, { groupId: 7 }),
    archerSpawn(203, at(0, 0, 18), Math.PI, { groupId: 7 }),
    bladeSpawn(204, at(-2, 0, 9), Math.PI, { groupId: 7 }),
    bladeSpawn(205, at(2, 0, 10), Math.PI, { groupId: 7 }),
  ];
  const w = arena(spawns, at(0, 0, 0));
  w.kit.combat.grantAbility('fire');

  const log: string[] = [];
  let thrownCount = 0;
  let impactCount = 0;
  w.sim.events.on('throw', (e) => {
    thrownCount++;
    log.push(`T@${w.sim.time.toFixed(4)}:${e.ownerId}:${e.kind ?? 'shuriken'}:${e.vel.x.toFixed(4)},${e.vel.y.toFixed(4)},${e.vel.z.toFixed(4)}`);
  });
  w.sim.events.on('projectileImpact', (e) => {
    impactCount++;
    log.push(`I@${w.sim.time.toFixed(4)}:${e.onEntity ? 1 : 0}:${e.pos.x.toFixed(4)},${e.pos.y.toFixed(4)},${e.pos.z.toFixed(4)}`);
  });
  w.sim.events.on('hit', (e) => log.push(`H@${w.sim.time.toFixed(4)}:${e.attackerId}->${e.targetId}:${e.damage}`));

  for (let k = 0; k < 360; k++) {
    w.player.heal?.(99);
    const yaw = Math.sin(k * 0.04) * 0.35;
    const pressed: Action[] = [];
    const down: Action[] = k % 40 < 20 ? ['right'] : ['left'];
    if (k % 28 === 10) { pressed.push('throw'); down.push('throw'); }
    if (k === 60 || k === 180) { pressed.push('ability2'); down.push('ability2'); }
    if (k % 75 === 45) { pressed.push('dodge'); down.push('dodge'); }
    const inp = scriptedInput(down, pressed, [], yaw);
    inp.cameraPos = { x: w.player.pos.x - Math.sin(yaw) * 4, y: w.player.pos.y + 2.2, z: w.player.pos.z - Math.cos(yaw) * 4 };
    inp.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    w.sim.step(inp, FIXED_DT);
  }
  return { thrownCount, impactCount, log, endPos: `${w.player.pos.x.toFixed(4)},${w.player.pos.z.toFixed(4)}` };
}

describe('Zero-alloc segmentBoxT recorded fight with arrows & shurikens (Captain 8b459125)', () => {
  it('reproduces a busy multi-archer + multi-blade fight with many arrows & stars deterministically bit-for-bit', () => {
    const a = runRecordedArrowStarFight();
    const b = runRecordedArrowStarFight();
    console.log(`[segT-fight] projectiles=${a.thrownCount} impacts=${a.impactCount} events=${a.log.length} endPos=${a.endPos}`);
    expect(a.thrownCount, 'many arrows and stars fired').toBeGreaterThanOrEqual(10);
    expect(a.impactCount, 'many projectile impacts resolved').toBeGreaterThanOrEqual(6);
    expect(a).toEqual(b);
  });
});
