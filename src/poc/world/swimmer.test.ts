// Real swimmer vs the valley's water hazards: a 'deepWater' zone sends the player back to safe ground (on the motor
// before "water never hurts" it also costs one pip; after it, none) — the return is detected by POSITION, so these hold
// under either rule; calm deep water without a zone is swum for free. With the REAL player (createPlayer), in memory.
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
  let hits = 0;
  let died = false;
  const returns: Vec3[] = [];
  sim.events.on('playerDamaged', (e: GameEvents['playerDamaged']) => ((damage += e.amount), hits++));
  sim.events.on('playerDied', () => (died = true));
  let prev = { ...player.motor.pos };
  let swam = 0;
  // the last SAFE ground and the first return to safe ground: a jump of > 1.5 m in one step that lands standing outside
  // every 'deepWater' zone (the hazard's return, whatever it costs)
  let lastSafe: Vec3 = { ...prev };
  let firstReturn: { from: Vec3; to: Vec3; lastSafe: Vec3; nearestOnTrail: number } | null = null;
  // (safe = standing outside every 'deepWater' zone, wading included; the trail: every safe spot he stood on)
  const safe = () => player.motor.grounded && !sim.physics.inZone(player.bounds(), 'deepWater');
  const trail: Vec3[] = [{ ...prev }];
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
    const safeBefore = { ...lastSafe };
    sim.step(i, FIXED_DT);
    if (player.motor.mode === 'swim') swam++;
    const q = player.motor.pos;
    if (Math.hypot(q.x - prev.x, q.z - prev.z) > 1.5) {
      returns.push({ ...q });
      // (the landing settles over a few steps: give it up to 0.5 s to stand)
      for (let s = 0; s < 30 && !player.motor.grounded; s++) sim.step(emptyInput(), FIXED_DT);
      if (!firstReturn && safe()) {
        const to = { ...player.motor.pos };
        firstReturn = { from: { ...prev }, to, lastSafe: safeBefore, nearestOnTrail: Math.min(...trail.map((t) => Math.hypot(t.x - to.x, t.z - to.z))) };
      }
      if (firstReturn) break;
    }
    if (safe()) {
      lastSafe = { ...q };
      trail.push({ ...q });
    }
    prev = { ...q };
  }
  const end = player.motor.pos;
  return { damage, hits, died, returns, end, swam, firstReturn, hp: player.hp(), maxHp: player.maxHp(), inDeep: sim.physics.inZone(player.bounds(), 'deepWater') };
}

/** Rule-agnostic: he was returned to safe ground (standing outside every 'deepWater' zone, within 10 m of ground he had
 *  stood on safely), not dead, and it cost at most one pip. */
function expectReturned(r: ReturnType<typeof swim>) {
  expect(r.died).toBe(false);
  expect(r.firstReturn, `returned to safe ground (jumps ${r.returns.length})`).not.toBeNull();
  const f = r.firstReturn!;
  expect(f.nearestOnTrail, `back at (${f.to.x.toFixed(1)}, ${f.to.z.toFixed(1)}), last safe (${f.lastSafe.x.toFixed(1)}, ${f.lastSafe.z.toFixed(1)})`).toBeLessThan(10);
  expect(r.inDeep).toBe(false);
  expect(r.hp).toBeGreaterThanOrEqual(r.maxHp - 1);
  expect(r.hits).toBeLessThanOrEqual(1);
}

describe('water hazards with the real swimmer', () => {
  it('plunge-pool bank → into the pool: returned to safe ground, not a death', () => {
    expectReturned(swim({ x: -8, z: 212.5 }, { x: 4, z: 212.5 }, 6));
  });

  it('plunge-pool bank → into the pool: back on THAT bank (the nearest safe ground)', () => {
    const r = swim({ x: -8, z: 212.5 }, { x: 4, z: 212.5 }, 6);
    expect(Math.hypot(r.end.x - -8, r.end.z - 212.5), `back at (${r.end.x.toFixed(1)}, ${r.end.z.toFixed(1)})`).toBeLessThan(10);
  });

  it('over the falls from CP7: returned to safe ground, not a death', () => {
    const cp7 = level.checkpoints[6].pos;
    expectReturned(swim({ x: cp7.x, z: cp7.z }, { x: 2, z: 205 }, 12, { respawnAt: cp7 }));
  });

  it('calm deep water at z 40 (no hazard zone): swum for free', () => {
    const r = swim({ x: -10, z: 40 }, { x: 8, z: 40 }, 6);
    expect(r.damage).toBe(0);
    expect(r.died).toBe(false);
    expect(r.swam, 'it actually swam').toBeGreaterThan(0);
    expect(r.end.x, 'and crossed').toBeGreaterThan(6);
  });

  it('down the river toward the south mouth: returned to safe ground before the world clamp, not a death', () => {
    const r = swim({ x: 36, z: -250 }, { x: 37, z: -300 }, 20);
    expectReturned(r);
    expect(r.firstReturn!.from.z, 'the hazard before the clamp').toBeGreaterThan(level.bounds.min.z + 4);
  });
});
