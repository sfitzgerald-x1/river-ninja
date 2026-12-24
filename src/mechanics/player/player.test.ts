// The Player seam (plan §1.1): the shared.test.ts "player seam (StubPlayer reference)" tests re-run against createPlayer,
// plus the receiveHit flow, hazards, checkpoints, regen, events and the animProgress rule (plan §1.6).
import { describe, expect, it, onTestFinished } from 'vitest';
import type { GameEvents } from '../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { deliverHit, makeHit } from '../shared/damage';
import { buildHudView } from '../shared/enemy';
import { FREE, isPlayerActor, ROOTED, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { MOVE, PLAYER, REACH, STEALTH } from '../shared/tuning';
import { createPlayer } from './index';
import { HEALTH_RULES } from './player';
import { rig as moveRig, onTop } from './testkit';

const AT = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
/** Steps a timed state of duration T is shown for (modeTime 0, dt, … while < T). */
const frames = (T: number) => Math.ceil(T / FIXED_DT - 1e-6);

function world() {
  const sim = new Sim(makeTestLevel());
  const log: [keyof GameEvents, unknown][] = [];
  sim.events.onAny((t, p) => log.push([t, p]));
  const settle = (n = 30) => {
    for (let i = 0; i < n; i++) sim.step(emptyInput(), FIXED_DT);
  };
  return { sim, log, settle };
}

describe('player seam (shared.test.ts reference, against createPlayer)', () => {
  function rig(spawn = AT(-15, 0)) {
    const w = world();
    let directive: MotorDirective = FREE;
    const interrupts: string[] = [];
    const combat: PlayerCombatModule = {
      update: () => directive,
      interrupt: (r) => interrupts.push(r),
      hud: () => ({ shuriken: 3, shurikenMax: 5, charge: 0.5, prompt: 'Assassinate', lockOn: { x: 1, y: 2, z: 3 } }),
    };
    const p = createPlayer({ spawn, combat });
    const d = new TrainingDummy({ id: 50, pos: AT(-15, 30) });
    w.sim.add(p);
    w.sim.add(d);
    w.settle();
    return { ...w, p, d, interrupts, set: (x: MotorDirective) => (directive = x) };
  }
  const run = (sim: Sim, n: number, down: Parameters<typeof scriptedInput>[0], yaw = 0) => {
    for (let i = 0; i < n; i++) sim.step(scriptedInput(down, [], [], yaw), FIXED_DT);
  };

  it('moves camera-relative, sprints on held Shift or X, and really jumps to the tuned apex', () => {
    const { sim, p } = rig();
    expect(isPlayerActor(sim.player)).toBe(true);
    run(sim, 40, ['forward'], Math.PI / 2);
    expect(p.vel.x).toBeCloseTo(MOVE.runSpeed, 1);
    expect(Math.abs(p.vel.z)).toBeLessThan(0.01);
    expect(p.yaw).toBeCloseTo(Math.PI / 2, 1);
    run(sim, 30, ['forward', 'sprint'], Math.PI / 2);
    expect(p.vel.x).toBeCloseTo(MOVE.sprintSpeed, 1);
    expect(p.motor.sprinting).toBe(true);
    run(sim, 30, [], 0);
    const y0 = p.pos.y;
    let top = y0;
    sim.step(scriptedInput(['jump'], ['jump']), FIXED_DT);
    for (let i = 0; i < 60; i++) {
      sim.step(scriptedInput(['jump']), FIXED_DT);
      top = Math.max(top, p.pos.y);
    }
    expect(top - y0).toBeGreaterThan(REACH.jumpHeight - 0.05);
    expect(top - y0).toBeLessThan(REACH.jumpHeight + 0.15);
  });

  it('honours the combat directive: root, snapYaw, setVelXZ, faceYaw strafing, anim override, target id, interrupt on dodge', () => {
    const { sim, p, set, interrupts } = rig();
    const x0 = p.pos.x;
    const z0 = p.pos.z;
    set({ ...FREE, moveScale: 0, allowTurn: false, targetId: 50, anim: { anim: 'swipe', time: 0.05, progress: 0.2, comboIndex: 1 } });
    run(sim, 20, ['left']);
    expect(Math.hypot(p.pos.x - x0, p.pos.z - z0)).toBeLessThan(0.01);
    expect(p.yaw).toBeCloseTo(0);
    expect(p.view()).toMatchObject({ anim: 'swipe', comboIndex: 1, animProgress: 0.2, targetId: 50 });
    set({ ...FREE, setVelXZ: { x: 0, z: 6 }, snapYaw: Math.PI });
    sim.step(emptyInput(), FIXED_DT);
    expect(p.yaw).toBeCloseTo(Math.PI);
    expect(p.pos.z - z0).toBeCloseTo(0.1, 2);
    set({ ...FREE, faceYaw: 0 });
    run(sim, 40, ['right']);
    expect(p.yaw).toBeCloseTo(0, 1);
    expect(p.vel.x).toBeCloseTo(-MOVE.strafeSpeed, 1);
    set(FREE);
    sim.step(scriptedInput([], ['dodge']), FIXED_DT);
    expect(interrupts).toContain('dodge');
    expect(p.vel.z).toBeLessThan(-5);
    const hud = buildHudView(sim.actors, sim.player);
    expect(hud).toMatchObject({ hp: PLAYER.maxHp, shuriken: 3, shurikenMax: 5, charge: 0.5, prompt: 'Assassinate', lockOn: { x: 1, y: 2, z: 3 }, boss: null, dead: false });
  });

  it('ROOTED stops a sprinting player dead and refuses jump, dodge and turning (assassination)', () => {
    const { sim, p, set, interrupts } = rig();
    run(sim, 40, ['forward', 'sprint']);
    expect(p.vel.z).toBeGreaterThan(12);
    const z0 = p.pos.z;
    set({ ...ROOTED, invulnerable: true, anim: { anim: 'assassinate', time: 0, progress: 0 } });
    for (let i = 0; i < 20; i++) sim.step(scriptedInput(['left'], i === 3 ? ['jump', 'dodge'] : []), FIXED_DT);
    expect(p.pos.z).toBeCloseTo(z0, 5);
    expect(p.motor.grounded).toBe(true);
    expect(p.yaw).toBeCloseTo(0, 2);
    expect(p.motor.mode).toBe('ground');
    expect(interrupts).toEqual([]);
    expect(p.view()).toMatchObject({ anim: 'assassinate', invulnerable: true });
    set(FREE);
    run(sim, 40, ['forward', 'sprint']);
    const z1 = p.pos.z;
    set({ ...FREE, moveScale: 0 });
    run(sim, 20, ['forward']);
    expect(p.pos.z - z1).toBeGreaterThan(0.5);
  });

  it('death during an attack clears the combat anim, invulnerability and noise', () => {
    const { sim, p, d, set, interrupts } = rig();
    set({ ...FREE, noise: 7, anim: { anim: 'swipe', time: 0, progress: 0.5 } });
    sim.step(emptyInput(), FIXED_DT);
    expect(p.view().anim).toBe('swipe');
    expect(p.stealth().noiseRadius).toBe(7);
    deliverHit(sim.context(emptyInput(), FIXED_DT), p, makeHit(d, p, { kind: 'shogunHeavy', damage: 99, knockback: 9, heavy: true }));
    expect(p.alive()).toBe(false);
    expect(interrupts).toContain('dead');
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), FIXED_DT);
    expect(p.view()).toMatchObject({ anim: 'dead', invulnerable: false, hidden: false });
    expect(p.stealth()).toMatchObject({ noiseRadius: 0, hidden: false, sneaking: false });
  });

  it('a hit clears the combat anim; heavy hits stun longer; respawn during a dodge resets the motor', () => {
    const { sim, p, d, set, interrupts } = rig();
    set({ ...FREE, anim: { anim: 'chargeWindup', time: 0.2, progress: 0, charge: 0.4 } });
    sim.step(emptyInput(), FIXED_DT);
    deliverHit(sim.context(emptyInput(), FIXED_DT), p, makeHit(d, p, { kind: 'shogunHeavy', damage: 2, knockback: 6, heavy: true }));
    expect(p.view()).toMatchObject({ anim: 'hurt', charge: 0 });
    expect(interrupts).toContain('hurt');
    for (let i = 0; i < Math.round(PLAYER.hitstun * 60) + 2; i++) sim.step(emptyInput(), FIXED_DT);
    expect(p.motor.mode).toBe('hurt');
    for (let i = 0; i < 12; i++) sim.step(emptyInput(), FIXED_DT);
    expect(p.motor.mode).not.toBe('hurt');
    set(FREE);
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), FIXED_DT);
    sim.step(scriptedInput(['forward'], ['dodge']), FIXED_DT);
    for (let i = 0; i < 4; i++) sim.step(scriptedInput(['forward']), FIXED_DT);
    expect(p.motor).toMatchObject({ mode: 'dodge', dodgeInvulnerable: true, height: CROUCH_HEIGHT });
    p.respawn(AT(-15, 0, 0.05), sim.context(emptyInput(), FIXED_DT));
    // ground support is resolved on respawn (S-reset): a first-tick Space / Shift is a ground action
    expect(p.motor).toMatchObject({ mode: 'ground', grounded: true, dodgeInvulnerable: false, height: BODY_SIZE.player.height });
    expect(p.view().invulnerable).toBe(false);
    expect(p.hp()).toBe(PLAYER.maxHp);
    for (let i = 0; i < 5; i++) sim.step(emptyInput(), FIXED_DT);
    sim.step(scriptedInput([], ['dodge']), FIXED_DT);
    expect(p.motor.mode).toBe('dodge');
  });

  it('v5.0: boundary water (a deepWater zone) costs nothing and returns the player to safe ground', () => {
    const { sim, p } = rig();
    p.pos.x = -18; // the deep pool of the test stream ('deepWater' zone)
    p.pos.y = -2;
    p.pos.z = 50;
    sim.step(emptyInput(), FIXED_DT);
    expect(p.hp()).toBe(PLAYER.maxHp);
    expect(p.alive()).toBe(true);
    expect(Math.hypot(p.pos.x + 15, p.pos.z)).toBeLessThan(0.1);
  });
});

describe('receiveHit flow + health', () => {
  function setup() {
    const r = moveRig({ x: -15, y: 0, z: 0 });
    const d = new TrainingDummy({ id: 50, pos: AT(-15, 3) });
    r.sim.add(d);
    r.run(5);
    r.log.length = 0;
    const slash = (heavy = false) => deliverHit(r.sim.context(emptyInput(), FIXED_DT), r.p, makeHit(d, r.p, { kind: heavy ? 'shogunHeavy' : 'enemySlash', damage: 1, knockback: 5, heavy }));
    return { ...r, d, slash };
  }

  it('dodge i-frames evade with one perfectDodge per dodge and no deflect; then hits land; mercy window evades', () => {
    const r = setup();
    r.step({ down: ['forward'], pressed: ['dodge'] });
    r.run(3, { down: ['forward'] });
    expect(r.slash()).toMatchObject({ applied: false, evaded: true });
    expect(r.slash()).toMatchObject({ applied: false, evaded: true });
    expect(r.events('perfectDodge')).toHaveLength(1);
    expect(r.events('deflect')).toHaveLength(0);
    expect(r.p.hp()).toBe(PLAYER.maxHp);
    r.run(40);
    expect(r.slash()).toMatchObject({ applied: true, damage: 1 });
    expect(r.p.motor.mode).toBe('hurt');
    expect(r.events('playerDamaged')).toEqual([{ hp: PLAYER.maxHp - 1, maxHp: PLAYER.maxHp, amount: 1 }]);
    expect(r.slash()).toMatchObject({ applied: false, evaded: true }); // mercy
    r.run(Math.ceil(PLAYER.hitstun / FIXED_DT) + 1);
    expect(r.p.motor.mode).toBe('ground');
    r.run(Math.ceil((PLAYER.hurtInvuln - PLAYER.hitstun) / FIXED_DT));
    expect(r.slash(true)).toMatchObject({ applied: true });
    r.run(Math.ceil(PLAYER.hitstun / FIXED_DT) + 1);
    expect(r.p.motor.mode).toBe('hurt'); // heavy: longer
    // a second dodge gets its own perfectDodge
    r.run(60);
    r.step({ down: ['forward'], pressed: ['dodge'] });
    r.run(3, { down: ['forward'] });
    r.slash();
    expect(r.events('perfectDodge')).toHaveLength(2);
  });

  it('death at 0 HP, respawn at the last checkpoint after respawnDelay with full HP', () => {
    const r = setup();
    // touch checkpoint 1 at the spawn (0, 0, 0)
    r.until(() => r.events('checkpoint').length > 0, { down: ['right'], yaw: Math.PI }, 300);
    expect(r.events('checkpoint')[0]).toMatchObject({ id: 1 });
    r.run(60, { down: ['left'], yaw: Math.PI }); // walk away: standing on a checkpoint heals
    r.until(() => r.p.motor.mode === 'ground' && r.p.body.speedXZ() < 0.1, {}, 120);
    for (let i = 0; i < PLAYER.maxHp; i++) {
      r.slash();
      r.run(Math.ceil(PLAYER.hurtInvuln / FIXED_DT) + 1);
    }
    expect(r.p.alive()).toBe(false);
    expect(r.events('playerDied')).toHaveLength(1);
    expect(r.p.view().anim).toBe('dead');
    expect(r.p.hud().dead).toBe(true);
    expect(r.slash()).toMatchObject({ applied: false });
    r.until(() => r.events('playerRespawn').length > 0, {}, 200);
    expect(r.p.hp()).toBe(PLAYER.maxHp);
    expect(Math.hypot(r.p.pos.x, r.p.pos.z)).toBeLessThan(0.01);
    expect(r.p.motor.mode).toBe('ground');
  });

  it('regenerates one pip per regenInterval after regenDelay without damage (HEALTH: the REWARD numbers)', () => {
    HEALTH_RULES.regenByWaiting = true; // (off in the game: REWARD.regenByWaiting)
    onTestFinished(() => { HEALTH_RULES.regenByWaiting = false; });
    const r = setup();
    r.slash();
    (r.d as unknown as { aware: string }).aware = 'unaware'; // (HEALTH: an alert dummy is an engaged hostile — no regen)
    r.run(Math.ceil((HEALTH_RULES.regenDelay + HEALTH_RULES.regenInterval) / FIXED_DT) - 5);
    expect(r.p.hp()).toBe(PLAYER.maxHp - 1);
    r.run(10);
    expect(r.p.hp()).toBe(PLAYER.maxHp);
  });

  // B1: the return point keeps a margin from the hazard; the mercy window protects; nothing re-damages
  const POOL = box3(-24, -4, 44, -12, -0.4, 56); // the test stream's 'deepWater' pool
  const overlapsPool = (b: ReturnType<typeof box3>) => b.min.x < POOL.max.x && b.max.x > POOL.min.x && b.min.y < POOL.max.y && b.max.y > POOL.min.y && b.min.z < POOL.max.z && b.max.z > POOL.min.z;
  it('B1 / v5.0: walking into the deep pool returns him to safe ground outside the pool margin; no damage at all', () => {
    const r = moveRig({ x: -18, y: 0, z: 36 });
    r.until(() => r.p.hazardReturns > 0, { down: ['forward'] }, 400);
    expect(r.p.hp()).toBe(PLAYER.maxHp);
    const back = { ...r.p.pos };
    expect(r.p.body.isSafeSpot(back)).toBe(true);
    // margin measured against the zone box for the standing body (0.5 m sideways, 0.1 m below the feet): a bank above
    // the zone top may be closer than 0.5 m horizontally (v2 review B1 / world-review addendum)
    const b = r.p.bounds();
    expect(overlapsPool({ min: { x: b.min.x - 0.5, y: b.min.y - 0.1, z: b.min.z - 0.5 }, max: { x: b.max.x + 0.5, y: b.max.y, z: b.max.z + 0.5 } })).toBe(false);
    expect(back.z).toBeLessThan(POOL.min.z); // on the south bank
    for (let i = 0; i < Math.ceil((PLAYER.hurtInvuln + 1) / FIXED_DT); i++) {
      r.step();
      expect(overlapsPool(r.p.bounds())).toBe(false);
    }
    expect(r.events('playerDamaged')).toHaveLength(0);
    expect(r.p.hazardReturns).toBe(1);
    expect(r.p.hp()).toBe(PLAYER.maxHp);
  });

  it('B1: when the only recent ground is a 0.6 m rock beside the pool, the return falls back to a valid spot', () => {
    const r = moveRig({ x: -11.6, y: -0.8, z: 50 }, { level: (l) => l.solids.push({ id: 990, box: box3(-11.95, -1.4, 49.6, -11.25, -0.8, 50.4), material: 'rock', tag: 'rock' }) });
    expect(r.p.pos.y).toBeCloseTo(-0.8, 1);
    expect(r.p.body.isSafeSpot(r.p.pos)).toBe(false); // deep river around it, and inside the pool margin
    r.until(() => r.p.hazardReturns > 0, { down: ['right'] }, 120); // camera yaw 0: right = −X, into the pool
    expect(r.events('playerDamaged')).toHaveLength(0);
    expect(r.p.hazardReturns).toBe(1);
    expect(r.p.body.isSafeSpot(r.p.pos)).toBe(true);
    expect(Math.hypot(r.p.pos.x - r.sim.level.spawns.player.x, r.p.pos.z - r.sim.level.spawns.player.z)).toBeLessThan(0.1);
    for (let i = 0; i < Math.ceil((PLAYER.hurtInvuln + 1) / FIXED_DT); i++) r.step();
    expect(r.events('playerDamaged')).toHaveLength(0);
    expect(r.p.hazardReturns).toBe(1);
  });

  it('v5.0: at 1 HP, walking into the deep pool for 400 ticks: returned again and again, never hurt, never dead', () => {
    const r = moveRig({ x: -18, y: 0, z: 36 });
    r.p.health.hp = 1;
    r.run(400, { down: ['forward'] });
    expect(r.p.alive()).toBe(true);
    expect(r.p.hp()).toBeGreaterThanOrEqual(1); // (regen may restore it; nothing takes it)
    expect(r.events('playerDied')).toHaveLength(0);
    expect(r.events('playerDamaged')).toHaveLength(0);
    expect(r.p.hazardReturns).toBeGreaterThan(1);
  });
});

describe('bodies', () => {
  it('sprinting at a dummy from 6 m never gets past it (hard separation)', () => {
    const r = moveRig({ x: -15, y: 0, z: 0 });
    const d = new TrainingDummy({ id: 50, pos: AT(-15, 6) });
    r.sim.add(d);
    r.run(5);
    let maxZ = -Infinity;
    for (let i = 0; i < 120; i++) {
      r.step({ down: ['forward', 'sprint'] });
      maxZ = Math.max(maxZ, r.p.pos.z);
      expect(r.p.pos.z).toBeLessThan(d.pos.z);
    }
    expect(Math.hypot(r.p.pos.x - d.pos.x, r.p.pos.z - d.pos.z)).toBeGreaterThan(0.6);
    expect(maxZ).toBeGreaterThan(d.pos.z - 1.2); // it did reach the dummy
  });
  it('a dodge roll passes through a dummy and ends on the far side', () => {
    const r = moveRig({ x: -15, y: 0, z: 0 });
    const d = new TrainingDummy({ id: 50, pos: AT(-15, 6) });
    r.sim.add(d);
    r.until(() => r.p.pos.z > 3.6, { down: ['forward'], move: { x: 0, y: 0.4 } }, 200); // the i-frames (≈ 2.9 m of roll) must carry it into the dummy
    r.step({ down: ['forward'], pressed: ['dodge'] });
    r.until(() => r.p.motor.mode !== 'dodge', { down: ['forward'] }, 60);
    expect(r.p.pos.z).toBeGreaterThan(d.pos.z + 0.6);
  });
});

describe('events, stealth and view', () => {
  it('emits jump / land / footstep / dodge / wallContact at the feet with sensible payloads', () => {
    const r = moveRig({ x: -15, y: 0, z: 0 });
    r.run(40, { down: ['forward'] });
    const steps = r.events('footstep');
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(steps[steps.length - 1]).toMatchObject({ run: true, surface: 'terrain' });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.motor.grounded, { down: ['forward', 'jump'] }, 120);
    expect(r.events('jump')[0]).toMatchObject({ kind: 'ground' });
    expect(r.events('land')[0].impact).toBeGreaterThan(5);
    r.step({ down: ['forward'], pressed: ['dodge'] });
    expect(r.events('dodge')[0]).toMatchObject({ air: false, dir: { x: 0, y: 0, z: 1 } });
  });

  it('noise radii: silent when sneaking or idle, walk < run < sprint; hidden only sneaking in grass', () => {
    const r = moveRig({ x: -15, y: 12, z: 87 }); // grass field on the plateau
    r.run(10);
    expect(r.p.stealth().noiseRadius).toBe(0);
    r.run(30, { down: ['forward'], move: { x: 0, y: 0.3 } });
    expect(r.p.stealth().noiseRadius).toBe(STEALTH.noiseWalk);
    r.run(30, { down: ['forward'] });
    expect(r.p.stealth().noiseRadius).toBe(STEALTH.noiseRun);
    r.run(30, { down: ['forward', 'sprint'] });
    expect(r.p.stealth().noiseRadius).toBe(STEALTH.noiseSprint);
    r.run(40, { down: ['sneak'] });
    expect(r.p.stealth()).toEqual({ sneaking: true, hidden: true, noiseRadius: 0 });
    expect(r.p.view().hidden).toBe(true);
    expect(r.p.hud().hidden).toBe(true);
  });

  it('animProgress: every timed state runs 0 → 1 over its duration; looping states report 0', () => {
    const r = moveRig({ x: -15, y: 0, z: 0 });
    const sample = (anim: string, n: number, s: Parameters<typeof r.step>[0] = {}) => {
      const out: number[] = [];
      for (let i = 0; i < n; i++) {
        r.step(s);
        if (r.p.view().anim === anim) out.push(r.p.view().animProgress);
      }
      return out;
    };
    const rising = (xs: number[]) => xs.every((x, i) => i === 0 || x >= xs[i - 1]);
    // dodge
    r.step({ down: ['forward'], pressed: ['dodge'] });
    const dodge = [r.p.view().animProgress, ...sample('dodge', 40, { down: ['forward'] })];
    expect(dodge[0]).toBe(0);
    expect(rising(dodge)).toBe(true);
    expect(dodge[dodge.length - 1]).toBeGreaterThan(0.9);
    expect(dodge.length).toBe(frames(MOVE.dodgeTime));
    // looping: run / sprint report 0
    expect(sample('run', 20, { down: ['forward'] }).every((x) => x === 0)).toBe(true);
    // air dash
    r.run(40);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(5, { down: ['jump'] });
    r.step({ down: ['forward'], pressed: ['dodge'] });
    const dash = [r.p.view().animProgress, ...sample('airDash', 20)];
    expect(rising(dash)).toBe(true);
    expect(dash[dash.length - 1]).toBeGreaterThan(0.9);
    // hard landing → land progress (4.5 m drop: above hardLandSpeed 16 m/s, below autoRollMinFall 5.0 m)
    const r2 = moveRig({ x: -15, y: 4.5, z: 0 }, { settle: 0 });
    r2.until(() => r2.p.motor.grounded, {}, 200);
    const land: number[] = [];
    for (let i = 0; i < 12 && r2.p.view().anim === 'land'; i++) {
      land.push(r2.p.view().animProgress);
      r2.step();
    }
    expect(land.length).toBeGreaterThan(3);
    expect(rising(land)).toBe(true);
    // vault + wall run up + mantle + hurt
    const r3 = moveRig({ x: 4, y: 0, z: 13 });
    const vault: number[] = [];
    r3.until(() => r3.p.pos.z > 21, () => {
      if (r3.p.view().anim === 'vault') vault.push(r3.p.view().animProgress);
      return { move: { x: 0, y: 0.7 } }; // (a normal vault: a full-speed one is a shorter speed vault, see v12)
    }, 200);
    expect(vault.length).toBe(frames(MOVE.vaultTime));
    expect(rising(vault)).toBe(true);
    expect(vault[vault.length - 1]).toBeGreaterThan(0.9);
    const r4 = moveRig({ x: 39, y: 0, z: 85 }, { yaw: -Math.PI / 2 });
    const up: number[] = [];
    const mantle: number[] = [];
    r4.until(() => onTop(r4, 5, (s) => s.tag === 'wall'), () => {
      const v = r4.p.view();
      if (v.anim === 'wallRunUp') up.push(v.animProgress);
      if (v.anim === 'mantle') mantle.push(v.animProgress);
      if (v.anim === 'ledgeHang' || v.anim === 'climb') expect(v.animProgress).toBe(0);
      return { down: ['forward', 'sprint'], yaw: -Math.PI / 2 };
    }, 200);
    expect(up.length).toBeGreaterThan(5);
    expect(rising(up)).toBe(true);
    expect(mantle.length).toBe(frames(MOVE.mantleTime));
    expect(rising(mantle)).toBe(true);
    expect(mantle[mantle.length - 1]).toBeGreaterThan(0.9);
    // heavy hurt runs over hitstunHeavy
    const d = new TrainingDummy({ id: 50, pos: AT(-15, 3) });
    r.sim.add(d);
    r.run(60);
    deliverHit(r.sim.context(emptyInput(), FIXED_DT), r.p, makeHit(d, r.p, { kind: 'shogunHeavy', damage: 1, knockback: 3, heavy: true }));
    const hurt = [r.p.view().animProgress, ...sample('hurt', 40)];
    expect(hurt.length).toBe(frames(PLAYER.hitstunHeavy));
    expect(rising(hurt)).toBe(true);
    expect(hurt[hurt.length - 1]).toBeGreaterThan(0.9);
  });
});
