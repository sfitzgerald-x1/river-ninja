// The scripted run's measurement window, driven THROUGH the instrumentation's driver hooks (CPU-only): whatever a hook
// throws — an Error, 0, undefined — the window settles, the re-key counter is restored, and the failure surfaces.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { emptyInput } from '../core/input';
import { makeTestLevel } from '../core/testLevel';
import { FIXED_DT } from '../core/contract';
import { stubCanvas } from './headless';

stubCanvas(); // the instrumented renderers' modules expect a document
const G = globalThis as Record<string, unknown>;
G.requestAnimationFrame ??= (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 1) as unknown as number;
G.cancelAnimationFrame ??= (h: number) => clearTimeout(h);

const { instrument } = await import('./instrument');
const { Probe } = await import('./probe');
const { describeError, guardRun, measureWindow } = await import('./window');
const { Loop } = await import('../core/loop');
const { Sim } = await import('../core/sim');

const probe = new Probe(600);
const cap = instrument(probe); // patches Loop / Sim / … for this test file's module graph
const tick = (cb: () => void) => void setTimeout(cb, 1);
const ORIG = THREE.Material.prototype.customProgramCacheKey;

type Hook = 'beforeStep' | 'afterFrame' | 'beforeFollow';
const THROWN: [string, () => unknown][] = [
  ['an Error', () => new Error('boom')],
  ['0', () => 0],
  ['undefined', () => undefined],
];

/** Trigger one call of the hook through the real wrapped game code. */
function fire(hook: Hook): () => void {
  if (hook === 'beforeStep') {
    const sim = new Sim(makeTestLevel());
    return () => sim.step(emptyInput(), FIXED_DT);
  }
  if (hook === 'afterFrame') {
    const loop = new Loop({ step() {}, render() {} });
    return () => {
      loop.start(); // the wrapped render hook runs afterFrame on the first frame
      setTimeout(() => loop.stop(), 30);
    };
  }
  return () => cap.camera?.follow({ x: 0, y: 0, z: 0 }, FIXED_DT, null);
}

describe('measurement window through the driver hooks', () => {
  for (const hook of ['beforeStep', 'afterFrame'] as Hook[])
    for (const [label, value] of THROWN)
      it(`${hook} throwing ${label}: the window rejects, the counter is restored, completion is reported once`, async () => {
        const errors: [unknown, boolean][] = [];
        const run = guardRun(cap, (e, inRun) => errors.push([e, inRun]));
        const thrown = value();
        cap.driver = {
          [hook]() {
            throw thrown;
          },
        };
        const window = measureWindow(run, cap.countRekeys(), tick);
        expect(THREE.Material.prototype.customProgramCacheKey).not.toBe(ORIG); // the counter is installed
        fire(hook)();
        let rejected = false;
        let reason: unknown = 'none';
        try {
          await window;
        } catch (e) {
          rejected = true;
          reason = e;
        }
        expect(rejected).toBe(true);
        expect(Object.is(reason, thrown)).toBe(true);
        expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
        expect(run.failedFlag).toBe(true);
        expect(cap.driver).toBe(null); // instrument detached the failing driver
        expect(errors).toHaveLength(1);
        expect(Object.is(errors[0][0], thrown)).toBe(true);
        expect(errors[0][1]).toBe(true); // reported as a failure INSIDE the window
      });

  it('a hook throwing Object.create(null) (unprintable) still settles the window and the loop keeps rendering', async () => {
    const weird = Object.create(null);
    expect(() => String(weird)).toThrow(TypeError); // what used to escape driverError
    const reports: string[] = [];
    // the page's reporter: describes the error (must not throw)
    const run = guardRun(cap, (e) => reports.push(describeError(e)));
    cap.driver = {
      afterFrame() {
        throw weird;
      },
    };
    const window = measureWindow(run, cap.countRekeys(), tick);
    let frames = 0;
    const loop = new Loop({
      step() {},
      render() {
        frames++;
      },
    });
    loop.start();
    await expect(window).rejects.toBe(weird);
    const at = frames;
    await new Promise((r) => setTimeout(r, 40));
    loop.stop();
    expect(frames).toBeGreaterThan(at); // later frames rendered: the failure did not escape the loop
    expect(reports).toEqual(['[object Object]']);
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
  });

  it('even a reporter that throws cannot stop the loop or the window', async () => {
    const run = guardRun(cap, (e) => {
      throw new Error(`reporter broke on ${String(e)}`); // String(null-proto) throws inside the reporter itself
    });
    cap.driver = {
      afterFrame() {
        throw Object.create(null);
      },
    };
    const window = measureWindow(run, cap.countRekeys(), tick);
    let frames = 0;
    const loop = new Loop({ step() {}, render: () => void frames++ });
    loop.start();
    await expect(window).rejects.toBeTruthy();
    const at = frames;
    await new Promise((r) => setTimeout(r, 40));
    loop.stop();
    expect(frames).toBeGreaterThan(at);
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
  });

  it('describeError never throws', () => {
    expect(describeError(new Error('x'))).toContain('Error: x');
    expect(describeError(0)).toBe('0');
    expect(describeError(undefined)).toBe('undefined');
    expect(describeError(null)).toBe('null');
    expect(describeError(Object.create(null))).toBe('[object Object]');
    expect(describeError({ stack: Object.create(null) })).toBe('[object Object]');
  });

  it('a failure outside a window is reported as such (the page publishes completion at once)', () => {
    const errors: [unknown, boolean][] = [];
    guardRun(cap, (e, inRun) => errors.push([e, inRun]));
    cap.driver = {
      beforeStep() {
        throw 0;
      },
    };
    fire('beforeStep')();
    expect(errors).toEqual([[0, false]]);
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
  });

  it('a NaN, infinite or non-positive deadline is refused before the window opens, counter restored', async () => {
    for (const d of [NaN, 0, -1, Infinity, 1e308 * 1000]) {
      const run = guardRun(cap, () => undefined);
      await expect(measureWindow(run, cap.countRekeys(), tick, d)).rejects.toThrow(RangeError);
      expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
      expect(run.active).toBe(false);
    }
  });

  it('a window that can never finish rejects at its deadline, counter restored', async () => {
    const run = guardRun(cap, () => undefined);
    cap.driver = {};
    let t = 0;
    const window = measureWindow(run, cap.countRekeys(), tick, 1000, () => (t += 100));
    await expect(window).rejects.toThrow(/deadline/);
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
    expect(run.active).toBe(false);
  });

  it('arrival resolves with the counts and restores the counter', async () => {
    const run = guardRun(cap, () => undefined);
    cap.driver = {};
    const window = measureWindow(run, cap.countRekeys(), tick);
    const m = new THREE.MeshBasicMaterial();
    m.customProgramCacheKey();
    setTimeout(() => (run.finished = true), 5);
    const counts = await window;
    expect(counts.get(m)).toBe(1);
    expect(THREE.Material.prototype.customProgramCacheKey).toBe(ORIG);
  });
});

describe('the attack workload (cap.invulnerable)', () => {
  it('an incoming hit LANDS (applied, damage dealt) but never kills; refill tops HP back up', async () => {
    const { createPlayer } = await import('../mechanics/player');
    const level = makeTestLevel();
    const sim = new Sim(level);
    const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw });
    sim.add(player);
    expect(cap.player).toBe(player);
    sim.step(emptyInput(), FIXED_DT);
    const ctx = sim.context(emptyInput(), FIXED_DT);
    const blow = { attackerId: 99, kind: 'shogunHeavy' as const, damage: 50, knockback: { x: 0, y: 0, z: 0 }, pos: { ...player.pos }, heavy: true };
    cap.invulnerable = true;
    try {
      const r = player.receiveHit(blow, ctx);
      expect(r.applied).toBe(true); // it lands: the attacker's landed-hit logic runs as in play
      expect(r.killed).toBe(false);
      expect(player.alive()).toBe(true);
      expect(player.hp()).toBe(player.maxHp());
      (player as unknown as { health: { hp: number } }).health.hp = 1; // a hazard took pips
      cap.refill();
      expect(player.hp()).toBe(player.maxHp());
    } finally {
      cap.invulnerable = false;
    }
    // off (and past the landed hit's mercy window): the same blow kills
    (player as unknown as { health: { invuln: number } }).health.invuln = 0;
    const r = player.receiveHit({ ...blow }, ctx);
    expect(r.killed).toBe(true);
  });
});

describe('the attack workload and REAL hazards (the test range deep-water pool)', () => {
  it('water returns the player to safe ground (rule-agnostic: at most one pip); a real pip (direct hit) is refilled; the stand point never picks the pool', async () => {
    const { createPlayer } = await import('../mechanics/player');
    const { StandPoint } = await import('./engage');
    const level = makeTestLevel();
    const sim = new Sim(level);
    const player = createPlayer({ spawn: level.spawns.player, yaw: level.spawns.playerYaw });
    cap.player = null; // (this file's earlier test instrumented another player: instrument THIS one, as the page does)
    sim.add(player);
    expect(cap.player).toBe(player);
    sim.step(emptyInput(), FIXED_DT);
    const damaged: number[] = [];
    sim.events.on('playerDamaged', (e) => damaged.push(e.hp));
    const body = player as unknown as { pos: { x: number; y: number; z: number }; health: { invuln: number } };
    const inWater = () => sim.physics.inZone(player.bounds(), 'deepWater');
    // 1. into the pool (zone x −24…−12, z 44…56, y −4…−0.4): wait for the RETURN by position — whatever the water rule
    //    (a pip, or none: "water never hurts the player"), he ends on safe ground outside every deep-water zone
    body.pos.x = -18;
    body.pos.z = 50;
    body.pos.y = -1.5;
    expect(inWater()).toBe(true);
    cap.invulnerable = true;
    try {
      for (let i = 0; i < 10 && inWater(); i++) sim.step(emptyInput(), FIXED_DT);
      expect(inWater()).toBe(false); // returned to safe ground
      expect(player.alive()).toBe(true);
      expect(damaged.length).toBeLessThanOrEqual(1);
      expect(player.hp()).toBeGreaterThanOrEqual(player.maxHp() - 1);
      // 2. a REAL pip loss (a direct hit through the real handler, the workload off), then the workload's refill
      cap.refill(); // (back to full first, whatever step 1 took)
      expect(player.hp()).toBe(player.maxHp());
      body.health.invuln = 0; // (past any mercy window from step 1)
      cap.invulnerable = false;
      const before = damaged.length;
      const r = player.receiveHit({ attackerId: 99, kind: 'enemySlash', damage: 1, knockback: { x: 0, y: 0, z: 0 }, pos: { ...player.pos }, heavy: false }, sim.context(emptyInput(), FIXED_DT));
      expect(r.applied).toBe(true);
      expect(damaged.length).toBe(before + 1);
      expect(player.hp()).toBe(player.maxHp() - 1);
      cap.invulnerable = true;
      cap.refill();
      expect(player.hp()).toBe(player.maxHp());
    } finally {
      cap.invulnerable = false;
    }
    // the stand point: never in the pool, and the pool itself is not a safe fallback
    const stand = new StandPoint(sim.physics, level);
    const floor = sim.physics.groundHeight(-18, 50).y;
    expect(stand.safe(-18, 50, floor)).toBe(false);
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const p = stand.near({ x: -18, y: floor, z: 50 }, yaw);
      if (!p) continue;
      const b = { min: { x: p.x - 0.35, y: p.y + 0.05, z: p.z - 0.35 }, max: { x: p.x + 0.35, y: p.y + 1.7, z: p.z + 0.35 } };
      expect(sim.physics.inZone(b, 'deepWater') || sim.physics.inZone(b, 'killVolume')).toBe(false);
    }
  });
});
