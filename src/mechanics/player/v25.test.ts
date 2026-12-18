// MOVEMENT v4: motor support for the new combat moves and the abilities (plan §11.3, §11.9). The real combat kit does
// not do these yet: stand-in combat modules send exactly the directives the seam documents.
import { describe, expect, it } from 'vitest';
import type { Action, HitInfo, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { FREE, type MotorDirective, type MotorView, type PlayerCombatModule } from '../shared/player';
import { COMBAT, MOVE } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const DT = FIXED_DT;
const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
/** A stand-in combat module: `fn(motor, step)` returns this step's directive. */
const scripted = (fn: (m: MotorView, step: number) => MotorDirective): PlayerCombatModule & { interrupts: string[] } => {
  let n = 0;
  const interrupts: string[] = [];
  return { update: (_c, _a, m) => fn(m, n++), interrupt: (why: string) => interrupts.push(why), hud: HUD, interrupts } as PlayerCombatModule & { interrupts: string[] };
};
const anim = (a: NonNullable<MotorDirective['anim']>['anim'], progress = 0.5): MotorDirective['anim'] => ({ anim: a, time: 0, progress, charge: 0 });
const hit = (kind: HitInfo['kind'], damage = 3): HitInfo => ({ attackerId: 77, kind, damage, knockback: { x: 0, y: 3, z: -6 }, pos: { x: 0, y: 1, z: 1 }, heavy: true });

// ================================================================================================= 1. sprint attack
describe('1: the sprint attack hand-over', () => {
  /** Sprint 40 steps, then a lunge: setVelXZ forward at 8 m/s for 6 steps, then planted (0, 0) for 20, then FREE. */
  const lunge = () =>
    scripted((m, i) => {
      if (i < 40) return FREE;
      const a = { ...FREE, moveScale: 0, allowJump: false, allowDodge: false, allowParkour: false, anim: anim('sprintAttack') };
      if (i < 46) return { ...a, setVelXZ: { x: 0, z: 8 } };
      if (i < 66) return { ...a, setVelXZ: { x: 0, z: 0 } };
      return FREE;
    });
  it('the lunge ends the sprint, stays on the ground and leaves no speed once it ends; normal control resumes', () => {
    const c = lunge();
    const r = rig({ x: 0, y: 0, z: -20 }, { settle: 0, yaw: 0, combat: c, level: flatLevel([]) });
    for (let i = 0; i < 40; i++) r.step({ down: ['forward', 'sprint'] });
    expect(r.p.motor.sprinting).toBe(true);
    for (let i = 40; i < 66; i++) {
      r.step({ down: ['forward', 'sprint'] });
      expect(r.p.motor.sprinting, `step ${i}`).toBe(false);
      expect(r.p.motor.grounded, `step ${i}`).toBe(true);
      expect(r.p.motor.mode, `step ${i}`).toBe('ground');
    }
    expect(r.p.body.speedXZ()).toBeLessThan(0.05); // planted: nothing left over
    r.run(30, { down: ['forward', 'sprint'] });
    expect(r.p.motor.sprinting).toBe(true); // control is back (the key is still held)
  });
  it('a lunge into a 1 m wall, a slope edge and shallow water starts no vault, slide, wall run or skim', () => {
    const level = (l: Level) => {
      l.terrain = terrainFromFn(-40, -40, 1, 81, 81, () => -0.5);
      l.rivers = [{ points: [{ x: -40, y: -6 }, { x: 40, y: -6 }], widths: [8, 8], surfaceY: [-0.3, -0.3], flow: 0 }];
      l.solids = [P(9001, -40, -1, -40, 40, 0, -10, { material: 'stone' as Solid['material'] })];
      l.zones = [];
      l.checkpoints = [];
      l.spawns.enemies = [];
      l.forts = [];
      l.decor = [];
    };
    // a lunge at 13 m/s off a deck into a river (the forced speed is above the skim speed)
    const c = scripted((_m, i) => (i < 30 ? FREE : i < 60 ? { ...FREE, moveScale: 0, allowParkour: false, anim: anim('sprintAttack'), setVelXZ: { x: 0, z: 13 } } : FREE));
    const r = rig({ x: 0, y: 0, z: -22 }, { settle: 0, yaw: 0, combat: c, level });
    for (let i = 0; i < 60; i++) {
      // (while the lunge drives the body; once it ends the player's own sprint may run on the water as usual)
      r.step({ down: ['forward', 'sprint'] });
      if (i < 30) continue;
      expect(r.p.motor.skimming, `step ${i}`).toBe(false);
      expect(['slide', 'wallRun', 'mantle'], `step ${i}`).not.toContain(r.p.motor.mode);
    }
  });
});

// ================================================================================================= 2. slide attack
describe('2: the slide attack hand-over', () => {
  /** Sprint, slide (C), then from the slide's 8th step the 'slideAttack' directive for `len` steps. */
  const run = (len: number, drive: boolean, level?: (l: Level) => void) => {
    let start = -1;
    const c = scripted((m, i) => {
      if (start < 0 && m.mode === 'slide' && m.modeTime >= 8 * DT) start = i;
      if (start < 0 || i >= start + len) return FREE;
      const t = i - start;
      const a: MotorDirective = { ...FREE, moveScale: 0, allowJump: false, allowDodge: false, allowParkour: false, anim: anim('slideAttack', t / len) };
      return drive ? { ...a, setVelXZ: { x: 0, z: Math.max(0, 9 - t * 0.5) } } : a;
    });
    const r = rig({ x: 0, y: 0, z: -20 }, { settle: 0, yaw: 0, combat: c, level: level ?? flatLevel([]) });
    for (let i = 0; i < 40; i++) r.step({ down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'sprint', 'sneak'], pressed: ['sneak'] });
    return { r, c, started: () => start };
  };
  it('the slide ends on the attack\u2019s first step without interrupt(\u2019parkour\u2019): ground mode, still crouched; no jump / long jump during it; stands when it ends', () => {
    const { r, c, started } = run(20, false);
    let low = 0;
    let before = -1;
    for (let i = 0; i < 60; i++) {
      const was = r.p.motor.mode;
      const attacking = r.p.view().anim === 'slideAttack';
      r.step({ down: ['forward', ...(attacking ? (['jump'] as Action[]) : [])], pressed: attacking && i % 5 === 0 ? ['jump'] : [] });
      if (started() >= 0 && before < 0) before = c.interrupts.length; // (entering the slide itself interrupts: earlier)
      if (started() >= 0 && r.p.view().anim === 'slideAttack') {
        expect(r.p.motor.mode).toBe('ground');
        expect(r.p.motor.height).toBeLessThan(1.2);
        expect(r.p.motor.grounded).toBe(true);
        expect(was === 'slide' || was === 'ground').toBe(true);
        low++;
      }
    }
    expect(low).toBeGreaterThan(10);
    expect(c.interrupts.slice(Math.max(0, before))).not.toContain('parkour');
    expect(r.events('jump').length).toBe(0);
    r.run(5, {});
    expect(r.p.motor.height).toBeGreaterThan(1.6); // stood up
  });
  it('without a setVelXZ the slide\u2019s own friction carries it; with one, combat\u2019s drive wins', () => {
    const free = run(18, false);
    const z0 = free.r.p.pos.z;
    free.r.run(18, {});
    const coast = free.r.p.pos.z - z0;
    expect(coast).toBeGreaterThan(1);
    const driven = run(18, true);
    const z1 = driven.r.p.pos.z;
    driven.r.run(18, {});
    expect(Math.abs(driven.r.p.pos.z - z1 - coast)).toBeGreaterThan(0.05); // (a different profile: combat's)
  });
  it('under a 1.3 m slot the attack passes under like the slide and stays crouched (sneaking) where there is no headroom', () => {
    const slot = (l: Level) => {
      flatLevel([P(9101, -3, 1.3, -6, 3, 2, 30)])(l);
    };
    const { r } = run(40, false, slot);
    let under = false;
    for (let i = 0; i < 80; i++) {
      r.step({});
      if (r.p.pos.z > -6 && r.p.pos.z < 30) {
        under = true;
        expect(r.p.motor.height).toBeLessThan(1.3);
      }
    }
    expect(under).toBe(true);
    if (r.p.pos.z > -6 && r.p.pos.z < 30) expect(r.p.motor.height).toBeLessThan(1.3); // (no headroom: still crouched)
  });
});

// ================================================================================================= 3. no skim from forced velocity
describe('3: an attack-forced velocity never starts a water skim', () => {
  // the combat review: a full spin released facing down a 0.15-grade bank into 0.19 m of water
  const bank = (l: Level) => {
    l.terrain = terrainFromFn(-40, -40, 0.5, 161, 161, (_x, z) => -0.15 * z);
    l.rivers = [{ points: [{ x: -40, y: 5 }, { x: 40, y: 5 }], widths: [10, 10], surfaceY: [-0.75 + 0.19, -0.75 + 0.19], flow: 0 }];
    l.solids = [];
    l.zones = [];
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
  it('a spin drive (12 m/s for 0.25 s, then planted) down the bank into 0.19 m of water travels ≈ the drive (≤ 3.5 m), wading', () => {
    const c = scripted((_m, i) => (i < 10 ? FREE : i < 25 ? { ...FREE, moveScale: 0, allowParkour: false, anim: anim('chargeSpin'), setVelXZ: { x: 0, z: 12 } } : i < 60 ? { ...FREE, moveScale: 0, allowParkour: false, anim: anim('chargeSpin'), setVelXZ: { x: 0, z: 0 } } : FREE));
    const r = rig({ x: 0, y: 1, z: 0 }, { settle: 0, yaw: 0, combat: c, level: bank });
    r.run(10, {});
    const z0 = r.p.pos.z;
    let skimmed = false;
    for (let i = 0; i < 80; i++) {
      r.step({});
      if (r.p.motor.skimming) skimmed = true;
    }
    expect(skimmed).toBe(false);
    expect(r.p.pos.z - z0).toBeLessThan(3.5);
    expect(r.p.pos.z - z0).toBeGreaterThan(2);
  });
  it('an ALREADY running skim is kept through an attack\u2019s drive', () => {
    let skimAt = -1;
    const c = scripted((m, i) => {
      if (skimAt < 0 && (m as MotorView & { skimming?: boolean }).skimming) skimAt = i;
      return skimAt >= 0 && i < skimAt + 15 ? { ...FREE, moveScale: 0, anim: anim('swipe'), setVelXZ: { x: 0, z: 5 } } : FREE;
    });
    const level = (l: Level) => {
      l.terrain = terrainFromFn(-40, -40, 1, 81, 121, () => -2);
      l.rivers = [{ points: [{ x: -40, y: 20 }, { x: 40, y: 20 }], widths: [40, 40], surfaceY: [0, 0], flow: 0 }];
      l.solids = [P(9201, -40, -3, -40, 40, 0, 0.5, { material: 'stone' as Solid['material'] })];
      l.zones = [];
      l.checkpoints = [];
      l.spawns.enemies = [];
      l.forts = [];
      l.decor = [];
    };
    const r = rig({ x: 0, y: 0.01, z: -30 }, { settle: 0, yaw: 0, combat: c, level });
    let during = 0;
    for (let i = 0; i < 200; i++) {
      r.step({ down: ['forward', 'sprint'] });
      if (skimAt >= 0 && i < skimAt + 14 && i > skimAt) {
        expect(r.p.motor.skimming, `step ${i}`).toBe(true);
        during++;
      }
    }
    expect(during).toBeGreaterThan(5);
  });
});

// ================================================================================================= 4. dodgeNow, steepContact
describe('4: dodgeNow and steepContact', () => {
  it('dodgeNow rolls exactly like a dodge press (same roll, i-frames); ignored when a dodge is impossible (allowDodge false, cooldown)', () => {
    const roll = (how: 'key' | 'now') => {
      const c = scripted((_m, i) => (how === 'now' && i === 20 ? { ...FREE, dodgeNow: true } : FREE));
      const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, yaw: 0, combat: c, level: flatLevel([]) });
      r.run(20, { down: ['forward'] });
      r.step({ down: ['forward', ...(how === 'key' ? (['dodge'] as Action[]) : [])], pressed: how === 'key' ? ['dodge'] : [] });
      const iframes: boolean[] = [];
      for (let i = 0; i < 40; i++) {
        r.step({ down: ['forward'] });
        iframes.push(r.p.motor.dodgeInvulnerable);
      }
      return { z: r.p.pos.z, iframes, dodged: r.events('dodge').length };
    };
    const a = roll('key');
    const b = roll('now');
    expect(b.dodged).toBe(1);
    expect(b.z).toBeCloseTo(a.z, 3);
    expect(b.iframes).toEqual(a.iframes);
    const blocked = scripted((_m, i) => (i === 20 ? { ...FREE, dodgeNow: true, allowDodge: false } : FREE));
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, combat: blocked, level: flatLevel([]) });
    r.run(30, {});
    expect(r.events('dodge').length).toBe(0);
  });
  it('steepContact is true on a 60° slope (sliding) and false on flat ground and a 30° slope', () => {
    const slope = (deg: number) => (l: Level) => {
      const g = Math.tan((deg * Math.PI) / 180);
      l.terrain = terrainFromFn(-40, -40, 0.5, 161, 161, (_x, z) => Math.max(0, z * g));
      l.rivers = [];
      l.zones = [];
      l.solids = [];
      l.checkpoints = [];
      l.spawns.enemies = [];
      l.forts = [];
      l.decor = [];
    };
    const flat = rig({ x: 0, y: 0, z: -5 }, { level: slope(60) });
    flat.run(20, {});
    expect(flat.p.body.steepContact).toBe(false);
    const mild = rig({ x: 0, y: 3 * Math.tan(Math.PI / 6), z: 3 }, { level: slope(30) });
    mild.run(20, {});
    expect(mild.p.body.steepContact).toBe(false);
    const steep = rig({ x: 0, y: 4 * Math.tan(Math.PI / 3) + 0.5, z: 4 }, { level: slope(60) });
    let seen = false;
    for (let i = 0; i < 60; i++) {
      steep.step({});
      if (steep.p.body.steepContact) seen = true;
    }
    expect(seen).toBe(true);
  });
});

// ================================================================================================= 5. berserk
describe('5: berserk refuses every hit', () => {
  const berserk = (on: (i: number) => boolean) => scripted((_m, i) => (on(i) ? { ...FREE, berserk: true, invulnerable: true } : FREE));
  it('enemy hits of every kind and burning-ground hazard ticks: not applied, no damage, no hurt, no knockback; the view shows berserk', () => {
    const c = berserk(() => true);
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, combat: c, level: flatLevel([]) });
    r.run(3, {});
    const hp = r.p.health.hp;
    for (const kind of ['enemySlash', 'enemyShuriken', 'enemyArrow', 'shogunHeavy', 'enemyRush', 'enemyFire', 'hazard', 'fire'] as HitInfo['kind'][]) {
      const res = r.p.receiveHit(hit(kind), r.sim.context(inp({}), DT));
      expect(res.applied, kind).toBe(false);
      expect((res as { evaded?: boolean }).evaded, kind).toBeFalsy(); // (deflected, not evaded)
      r.step({});
      expect(r.p.motor.mode, kind).not.toBe('hurt');
      expect(r.p.body.speedXZ(), kind).toBeLessThan(0.1);
    }
    expect(r.p.health.hp).toBe(hp);
    expect(r.p.view().berserk).toBe(true);
    expect(c.interrupts).not.toContain('hurt');
  });
  it('without berserk the same hit lands (control)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, combat: berserk(() => false), level: flatLevel([]) });
    r.run(3, {});
    expect(r.p.receiveHit(hit('enemySlash'), r.sim.context(inp({}), DT)).applied).toBe(true);
    expect(r.p.view().berserk).toBeFalsy();
  });
  it('berserk survives a dodge strip of the combat action (still refusing hits on the dodge step)', () => {
    const c = berserk(() => true);
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, combat: c, level: flatLevel([]) });
    r.run(3, { down: ['forward'] });
    r.step({ down: ['forward', 'dodge'], pressed: ['dodge'] });
    expect(r.p.currentDirective().berserk).toBe(true);
    expect(r.p.receiveHit(hit('enemySlash'), r.sim.context(inp({}), DT)).applied).toBe(false);
  });
  it('hazard ZONES (deep water) still return him to safe ground and cost no pip — Berserk or not (v5.0: water never hurts)', () => {
    const pool = (l: Level) => {
      l.terrain = terrainFromFn(-40, -40, 1, 81, 81, (_x, z) => (z > 4 ? -3 : 0));
      l.rivers = [{ points: [{ x: -40, y: 10 }, { x: 40, y: 10 }], widths: [12, 12], surfaceY: [-0.5, -0.5], flow: 0 }];
      l.zones = [{ id: 950, kind: 'deepWater', box: box3(-40, -4, 4.5, 40, -1, 16) }];
      l.solids = [];
      l.checkpoints = [];
      l.spawns.enemies = [];
      l.forts = [];
      l.decor = [];
    };
    for (const on of [true, false]) {
      const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, combat: berserk(() => on), level: pool });
      const hp = r.p.health.hp;
      let entered = false;
      let returned = false;
      for (let i = 0; i < 400 && !returned; i++) {
        r.step({ down: ['forward'] });
        if (r.p.pos.z > 4 && r.p.pos.y < -0.1) entered = true; // (off the bank, dropping into the pool)
        returned = entered && r.p.pos.z < 4 && r.p.motor.grounded;
      }
      r.run(5, {});
      expect(returned, `berserk ${on}`).toBe(true);
      expect(r.p.health.hp, `berserk ${on}`).toBe(hp);
      expect(r.events('playerDamaged'), `berserk ${on}`).toHaveLength(0);
    }
  });
});

// ================================================================================================= 6. phase
describe('6: phase', () => {
  it('(a) the directional step (phaseStep +x) with invulnerable — horizontal speed then ≤ run speed along the travel; the wall budget and air resources untouched', () => {
    let at = -1;
    const c = scripted((m, i) => {
      if (at < 0 && !m.grounded && m.vel.y < 0.5 && i > 30) at = i;
      return i === at ? ({ ...FREE, phaseStep: { x: 1, z: 0 }, invulnerable: true } as MotorDirective) : at >= 0 && i < at + 12 ? { ...FREE, invulnerable: true } : FREE;
    });
    const r = rig({ x: -10, y: 0, z: 0 }, { settle: 0, yaw: 0, combat: c, level: flatLevel([]) });
    r.run(25, { down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'sprint', 'jump'], pressed: ['jump'] });
    r.step({ down: ['forward', 'sprint', 'jump'], pressed: ['jump'] }); // (a double jump: used)
    let before: { x: number; kicks: number; baseY: number; dj: boolean; dash: boolean } | null = null;
    for (let i = 0; i < 60 && at < 0; i++) {
      before = { x: r.p.pos.x, kicks: r.p.body.kickCount, baseY: r.p.body.wallHistory.baseY, dj: r.p.body.airJumpAvailable, dash: r.p.body.airDashAvailable };
      r.step({ down: ['forward', 'sprint'] });
    }
    expect(at).toBeGreaterThan(0);
    expect(r.p.pos.x - before!.x).toBeGreaterThan(5);
    expect(Math.hypot(r.p.vel.x, r.p.vel.z)).toBeLessThanOrEqual(MOVE.runSpeed + 1e-6);
    expect(r.p.vel.x / Math.hypot(r.p.vel.x, r.p.vel.z)).toBeGreaterThan(0.99); // along the travel (+x)
    expect(r.p.body.kickCount).toBe(before!.kicks);
    expect(r.p.body.wallHistory.baseY).toBe(before!.baseY);
    expect(r.p.body.airJumpAvailable).toBe(before!.dj);
    expect(r.p.body.airDashAvailable).toBe(before!.dash);
    expect(r.p.receiveHit(hit('enemySlash'), r.sim.context(inp({}), DT)).applied).toBe(false); // the i-frames
  });
  it('(b) still phase: hidden, untargetable, phased, silent (footsteps, sprint, landing, thicket rustle), presence 0.25, full speed', () => {
    const c = scripted(() => ({ ...FREE, phased: true }));
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, yaw: 0, combat: c, level: flatLevel([]) });
    r.run(5, {});
    for (let i = 0; i < 60; i++) {
      r.step({ down: ['forward', 'sprint'], ...(i === 30 ? { pressed: ['jump'] as Action[] } : {}) });
      const st = r.p.stealth();
      expect(st.hidden && st.untargetable && st.phased).toBe(true);
      expect(st.noiseRadius).toBe(0);
    }
    expect(r.p.body.speedXZ()).toBeGreaterThan(MOVE.sprintSpeed - 0.5);
    const v = r.p.view();
    expect(v.phased).toBe(true);
    expect(v.presence).toBe(0.25);
  });
  it('(b) a phased player passes through enemy bodies (shared passesThroughBodies)', async () => {
    const { passesThroughBodies } = await import('../shared/separation');
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, combat: scripted(() => ({ ...FREE, phased: true })), level: flatLevel([]) });
    r.run(3, {});
    expect(passesThroughBodies(r.p)).toBe(true);
  });
});

// ================================================================================================= sanity: tuning used
it('the seam numbers this file relies on exist', () => {
  expect(COMBAT.sprintAttack.minSprint).toBeGreaterThan(0);
  expect(COMBAT.slideAttack.minSlideTime).toBeGreaterThan(0);
});
