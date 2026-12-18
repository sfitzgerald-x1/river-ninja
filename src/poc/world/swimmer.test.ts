// Real swimmer vs the valley's water hazards: 'deepWater' zones cost one pip and send the player back to the bank;
// calm deep water without a zone is swum for free. With the REAL player (createPlayer), in memory.
import { describe, expect, it, vi } from 'vitest';
import type { GameEvents } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { buildRiverValley } from '../../world';

// these suites build the valley and step real physics: a loaded machine must not trip vitest's 5 s default
vi.setConfig({ testTimeout: 60_000 });

const level = buildRiverValley();

/** Start at `from`, hold toward `to` (sprint optional) for up to `seconds`; record damage, deaths and big position jumps. */
function swim(from: { x: number; z: number }, to: { x: number; z: number }, seconds: number, opts: { sprint?: boolean; respawnAt?: { x: number; z: number } } = {}) {
  const sim = new Sim(structuredClone(level));
  const player = createPlayer({ spawn: level.spawns.player, yaw: 0 });
  sim.add(player);
  for (let k = 0; k < 20; k++) sim.step(emptyInput(), FIXED_DT);
  const ctx = sim.context(emptyInput(), FIXED_DT);
  player.teleport({ x: from.x, y: sim.physics.groundHeight(from.x, from.z).y + 0.02, z: from.z }, ctx, yawOf({ x: to.x - from.x, y: 0, z: to.z - from.z }));
  if (opts.respawnAt) {
    // stand on a checkpoint first so it is the respawn point
    for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
  }
  let damage = 0;
  let died = false;
  const returns: Vec3[] = [];
  sim.events.on('playerDamaged', (e: GameEvents['playerDamaged']) => (damage += e.amount));
  sim.events.on('playerDied', () => (died = true));
  let prev = { ...player.motor.pos };
  let swam = 0;
  let firstDamageAt: Vec3 | null = null;
  for (let k = 0; k < seconds / FIXED_DT; k++) {
    const p = player.motor.pos;
    const i = emptyInput();
    i.down.forward = true;
    if (opts.sprint) {
      i.down.sprint = true;
      i.held.sprint = 1;
    }
    i.move = { x: 0, y: 1 };
    i.cameraYaw = yawOf({ x: to.x - p.x, y: 0, z: to.z - p.z });
    const before = damage;
    sim.step(i, FIXED_DT);
    if (player.motor.mode === 'swim') swam++;
    const q = player.motor.pos;
    if (damage > before && !firstDamageAt) firstDamageAt = { ...prev };
    if (Math.hypot(q.x - prev.x, q.z - prev.z) > 1.5) returns.push({ ...q });
    prev = { ...q };
    if (damage > 0 && returns.length) break;
  }
  const end = player.motor.pos;
  return { damage, died, returns, end, swam, firstDamageAt, inDeep: sim.physics.inZone(player.bounds(), 'deepWater') };
}

describe('water hazards with the real swimmer', () => {
  it('plunge-pool bank → into the pool: one pip, back on safe ground (no death)', () => {
    const r = swim({ x: -8, z: 212.5 }, { x: 4, z: 212.5 }, 6);
    expect(r.died).toBe(false);
    expect(r.damage).toBe(1);
    expect(r.returns.length).toBeGreaterThanOrEqual(1);
    expect(r.inDeep).toBe(false);
  });

  it('plunge-pool bank → into the pool: back on THAT bank (the nearest safe ground)', () => {
    const r = swim({ x: -8, z: 212.5 }, { x: 4, z: 212.5 }, 6);
    expect(Math.hypot(r.end.x - -8, r.end.z - 212.5), `back at (${r.end.x.toFixed(1)}, ${r.end.z.toFixed(1)})`).toBeLessThan(10);
  });

  it('over the falls from CP7: one pip and back up on safe ground — not a death', () => {
    const cp7 = level.checkpoints[6].pos;
    const r = swim({ x: cp7.x, z: cp7.z }, { x: 2, z: 205 }, 12, { respawnAt: cp7 });
    expect(r.died).toBe(false);
    expect(r.damage).toBe(1);
    expect(r.returns.length).toBeGreaterThanOrEqual(1);
    expect(r.inDeep).toBe(false);
  });

  it('calm deep water at z 40 (no hazard zone): swum for free', () => {
    const r = swim({ x: -10, z: 40 }, { x: 8, z: 40 }, 6);
    expect(r.damage).toBe(0);
    expect(r.died).toBe(false);
    expect(r.swam, 'it actually swam').toBeGreaterThan(0);
    expect(r.end.x, 'and crossed').toBeGreaterThan(6);
  });

  it('down the river toward the south mouth: one pip and back to the bank before the world clamp', () => {
    const r = swim({ x: 36, z: -250 }, { x: 37, z: -300 }, 20);
    expect(r.died).toBe(false);
    expect(r.damage).toBe(1);
    expect(r.returns.length).toBeGreaterThanOrEqual(1);
    expect(r.firstDamageAt!.z, 'hazard before the clamp').toBeGreaterThan(level.bounds.min.z + 4);
  });
});
