import { describe, expect, it } from 'vitest';
import type { GameEvents, SimContext } from '../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT, FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, norm3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { deliverHit, Health, knockbackFrom, makeHit, poiseOf } from './damage';
import { buildHudView, byClass, classOf, classVariance, spawnEnemies, throwShuriken, type EnemyFactory } from './enemy';
import { boxInWedge, capsuleOverlapsBox, clearPath, facingWedge, HitOnce, hostileTo, rotateAround, swipePlaneNormal, targetsInCapsule, targetsInRing, targetsInSphere, targetsInWedge } from './hitbox';
import { jumpArc, placeOnGround } from './kinematics';
import { assassinationGeometry, assassinationOpening, assassinationSnap, canHear, canSee, concealment, detectionRate, findAssassinationTarget, inPlayerView, movementNoise, type VisionParams } from './perception';
import { canStartAttack, FREE, isPlayerActor, ROOTED, type MotorDirective, type PlayerCombatModule } from './player';
import { separationPush } from './separation';
import { aimPoint, chestOf, lockStillValid, pickLockTarget, pickSoftTarget, stepTowardTarget, throwDirection, yawToward } from './targeting';
import { StubPlayer, stubShuriken, TrainingDummy } from './testing/stubs';
import { ARCHER, CLASS_VARIANCE, COMBAT, DROP, HEAVY, MOVE, NINJA, PHANTOM, PLAYER, REACH, SHOGUN, STEALTH } from './tuning';
import { MOTOR_REACH, lineLimit } from './motorReach';

// Flat meadow of the test range near the spawn (terrain ≈ 0 there).
const AT = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
const VISION: VisionParams = { range: NINJA.visionRange, halfAngleDeg: NINJA.visionHalfAngleDeg, upDeg: NINJA.visionUpDeg, downDeg: NINJA.visionDownDeg, eyeHeight: NINJA.eyeHeight };
const PLAYER_BOX = (x: number, y: number, z: number) => box3(x - 0.35, y, z - 0.35, x + 0.35, y + 1.7, z + 0.35);

function world() {
  const sim = new Sim(makeTestLevel());
  const log: [keyof GameEvents, unknown][] = [];
  sim.events.onAny((t, p) => log.push([t, p]));
  const settle = (n = 30) => {
    for (let i = 0; i < n; i++) sim.step(emptyInput(), FIXED_DT);
  };
  return { sim, log, settle, ctx: (): SimContext => sim.context(emptyInput(), FIXED_DT) };
}

describe('tuning envelope (discrete 60 Hz integration, see kinematics.ts)', () => {
  it('jump heights match the plan and REACH', () => {
    const jump = jumpArc(MOVE.jumpSpeed);
    const dbl = jumpArc(MOVE.doubleJumpSpeed);
    expect(jump.apex).toBeGreaterThanOrEqual(REACH.jumpHeight);
    expect(jump.apex).toBeLessThan(REACH.jumpHeight + 0.15);
    expect(jump.apex + dbl.apex).toBeGreaterThanOrEqual(REACH.doubleJumpHeight);
    expect(REACH.safeStep).toBeLessThanOrEqual(jump.apex - 0.4);
    expect(REACH.safeDoubleStep).toBeLessThanOrEqual(jump.apex + dbl.apex - 0.5);
    expect(REACH.ledgeGrabStep).toBeLessThanOrEqual(jump.apex + BODY_SIZE.player.height + MOVE.ledgeReachUp - 0.6);
    expect(jumpArc(MOVE.jumpSpeed * MOVE.jumpCutMul, false).apex).toBeLessThan(0.6); // released at once: a short hop
  });
  it('run / sprint gaps match REACH', () => {
    const air = jumpArc(MOVE.jumpSpeed).airTime;
    expect(air * MOVE.runSpeed).toBeGreaterThanOrEqual(REACH.runGap);
    expect(air * MOVE.sprintSpeed).toBeGreaterThanOrEqual(REACH.sprintGap);
    expect(REACH.safeRunGap).toBeLessThan(REACH.runGap);
    expect(REACH.safeSprintGap).toBeLessThan(REACH.sprintGap);
    expect(REACH.slideClearance).toBeGreaterThan(CROUCH_HEIGHT);
  });
  it('speeds: sprint is very fast, ninjas are slower than a run, shoguns are slow', () => {
    expect(MOVE.sprintSpeed).toBeGreaterThanOrEqual(12);
    expect(MOVE.sprintSpeed).toBeLessThanOrEqual(13);
    expect(NINJA.chaseSpeed).toBeLessThan(MOVE.runSpeed);
    expect(SHOGUN.walkSpeed).toBeLessThan(NINJA.chaseSpeed / 2);
  });
  it('dodge i-frames sit inside the dodge and cover every enemy active window', () => {
    const iframes = MOVE.dodgeIFrameEnd - MOVE.dodgeIFrameStart;
    expect(MOVE.dodgeIFrameEnd).toBeLessThan(MOVE.dodgeTime);
    for (const active of [NINJA.slashActive, SHOGUN.sweep.active, SHOGUN.slam.active, SHOGUN.upSlash.active]) expect(iframes).toBeGreaterThan(active + FIXED_DT);
    // the thrust is a moving capsule: rolling against it crosses capsule + body inside the i-frame window
    const closing = SHOGUN.thrust.dashSpeed + MOVE.dodgeSpeedEnd;
    expect((SHOGUN.thrust.radius * 2 + 2 * BODY_SIZE.player.radius) / closing).toBeLessThan(iframes);
    // the slam shockwave and the sweep band are cleared by a jump
    expect(jumpArc(MOVE.jumpSpeed).apex).toBeGreaterThan(SHOGUN.sweep.bandHeight + 0.5);
    expect(jumpArc(MOVE.jumpSpeed).apex).toBeGreaterThan(SHOGUN.slam.waveBand + 0.5);
    expect(PLAYER.hurtInvuln).toBeGreaterThan(PLAYER.hitstunHeavy);
  });
  it('timed states stay within ~3x of their animation clips (public/models/clips.json)', () => {
    const total = (w: { startup: number; active: number; recovery: number }) => w.startup + w.active + w.recovery;
    const clip = { lightA: 0.37, lightB: 0.43, lightC: 0.87, aerialA: 0.4, heavyA: 0.73, roll: 1.47, climbLedge: 0.63, vault: 0.73, hitChest: 0.33 };
    const ratio = (clipLen: number, state: number) => clipLen / state;
    expect(ratio(clip.lightA, total(COMBAT.swipes[0]))).toBeLessThan(1.5);
    expect(ratio(clip.lightB, total(COMBAT.swipes[1]))).toBeLessThan(1.5);
    expect(ratio(clip.lightC, total(COMBAT.swipes[2]))).toBeLessThan(2);
    expect(ratio(clip.aerialA, total(COMBAT.airSwipe))).toBeLessThan(1.5);
    expect(ratio(clip.heavyA, COMBAT.spin.active + COMBAT.spin.recovery)).toBeLessThan(1.5);
    expect(ratio(clip.roll, MOVE.dodgeTime)).toBeLessThan(3.5);
    expect(ratio(clip.climbLedge, MOVE.mantleTime)).toBeLessThan(2.1);
    expect(ratio(clip.vault, MOVE.vaultTime)).toBeLessThan(2.6);
    expect(ratio(clip.hitChest, PLAYER.hitstun)).toBeLessThan(1.5);
    // the sword is still quick: 4 frames to the first active frame, and chaining starts when the active frames end
    expect(COMBAT.swipes[0].startup).toBeLessThanOrEqual(4 / 60 + 1e-9);
    expect(COMBAT.comboChainFrom).toBeGreaterThanOrEqual(COMBAT.swipes[0].startup + COMBAT.swipes[0].active - 1e-9);
    expect(MOVE.dodgeCancelFrom).toBeGreaterThanOrEqual(MOVE.dodgeIFrameEnd);
  });
  it('a full combo (34) nearly kills a ninja and a full-charge spin does; a ninja needs maxHp hits; spin poise outweighs swipes', () => {
    const combo = COMBAT.swipes.reduce((s, w) => s + w.damage, 0);
    expect(combo).toBe(34);
    // the combo alone leaves at most one light swipe of health; combo + one swipe, or one full-charge spin, kills
    expect(NINJA.hp).toBeGreaterThan(combo);
    expect(NINJA.hp).toBeLessThanOrEqual(combo + COMBAT.swipes[0].damage);
    expect(COMBAT.spin.damageMax).toBeGreaterThanOrEqual(NINJA.hp);
    expect(Math.ceil(NINJA.hp / COMBAT.shurikenDamage)).toBe(COMBAT.shurikenMax);
    expect(PLAYER.maxHp / NINJA.slashDamage).toBe(5);
    expect(COMBAT.spin.poiseMax).toBeGreaterThan(3 * COMBAT.swipes[0].poise);
  });
});

describe('hit volumes', () => {
  const c = AT(0, 0, 1);
  it('wedge: in front yes, behind / beside / out of reach / above no', () => {
    const w = facingWedge(c, 0, 2.1, 140, 1.0); // facing +Z
    expect(boxInWedge(PLAYER_BOX(0, 0, 1.5), w)).toBe(true);
    expect(boxInWedge(PLAYER_BOX(1.2, 0, 1.0), w)).toBe(true); // 50° off the bisector
    expect(boxInWedge(PLAYER_BOX(0, 0, -1.5), w)).toBe(false);
    expect(boxInWedge(PLAYER_BOX(1.6, 0, -0.9), w)).toBe(false); // well behind the 70° edge
    expect(boxInWedge(PLAYER_BOX(0, 0, 2.9), w)).toBe(false);
    expect(boxInWedge(PLAYER_BOX(0, 2.5, 1.5), w)).toBe(false); // above the ± 1 m slab
    const left = facingWedge(c, -Math.PI / 2, 2.1, 140, 1.0); // facing −X
    expect(boxInWedge(PLAYER_BOX(-1.5, 0, 0), left)).toBe(true);
    expect(boxInWedge(PLAYER_BOX(1.5, 0, 0), left)).toBe(false);
    expect(boxInWedge(PLAYER_BOX(0, 0, -1.5), { ...w, arc: Math.PI * 2 })).toBe(true); // full circle
  });
  it('wedge: a ground band (shogun sweep) is cleared by jumping; thin edge overlaps count', () => {
    const sweep = { ...facingWedge(AT(0, 0, 1.6), 0, SHOGUN.sweep.radius, SHOGUN.sweep.arcDeg, 0), yMin: 0, yMax: SHOGUN.sweep.bandHeight };
    expect(boxInWedge(PLAYER_BOX(0, 0, 3), sweep)).toBe(true);
    expect(boxInWedge(PLAYER_BOX(0, SHOGUN.sweep.bandHeight + 0.2, 3), sweep)).toBe(false);
    const w = facingWedge(c, 0, 2.1, 140, 1.0);
    // footprint whose corner just crosses the +70° edge near the tip
    const tip = { x: Math.sin((70 * Math.PI) / 180) * 2.0, z: Math.cos((70 * Math.PI) / 180) * 2.0 };
    expect(boxInWedge(box3(tip.x - 0.02, 0, tip.z - 0.7, tip.x + 0.68, 1.7, tip.z + 0.0), w)).toBe(true);
  });
  it('capsule and ring', () => {
    const a = AT(0, 0, 1.5);
    const b = AT(0, 2.6, 1.5);
    expect(capsuleOverlapsBox(a, b, 1.2, PLAYER_BOX(0, 0, 4.2))).toBe(false); // 4.2 − 0.35 − 2.6 = 1.25 > 1.2
    expect(capsuleOverlapsBox(a, b, 1.2, PLAYER_BOX(1.3, 0, 1.5))).toBe(true);
    expect(capsuleOverlapsBox(a, b, 1.2, PLAYER_BOX(2.0, 0, 1.5))).toBe(false);
    const { sim, settle, ctx } = world();
    const d = new TrainingDummy({ id: 50, pos: AT(-15, 5) });
    sim.add(d);
    settle();
    const centre = AT(-15, 0, d.pos.y);
    expect(targetsInRing(ctx(), centre, 5, SHOGUN.slam.waveThickness, SHOGUN.slam.waveBand, hostileTo('player'))).toEqual([d]);
    expect(targetsInRing(ctx(), centre, 2, SHOGUN.slam.waveThickness, SHOGUN.slam.waveBand, hostileTo('player'))).toEqual([]);
    d.pos.y += 1.5; // jumping
    expect(targetsInRing(ctx(), centre, 5, SHOGUN.slam.waveThickness, SHOGUN.slam.waveBand, hostileTo('player'))).toEqual([]);
  });
  it('swipe event helpers: rotateAround is right-handed, the plane normal tilts about the bisector', () => {
    const r = rotateAround({ x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 0 }, Math.PI / 2); // +Z about +Y → +X (yaw grows toward +X)
    expect(r.x).toBeCloseTo(1);
    expect(r.z).toBeCloseTo(0);
    expect(swipePlaneNormal({ x: 0, y: 0, z: 1 }, 0)).toEqual({ x: 0, y: 1, z: 0 });
    const n = swipePlaneNormal({ x: 0, y: 0, z: 1 }, 90);
    expect(Math.abs(n.x)).toBeCloseTo(1);
    expect(n.y).toBeCloseTo(0);
  });
  it('walls block melee: wedge, sphere and capsule cannot hit through the shaft wall (x −45..−44)', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-46, 74), yaw: Math.PI / 2 }); // facing +X, toward the wall
    const d = new TrainingDummy({ id: 50, pos: AT(-43, 74) }); // inside the shaft, behind the wall
    sim.add(p);
    sim.add(d);
    settle();
    const cx = ctx();
    const origin = p.center();
    const wedge = facingWedge(origin, p.yaw, 3.6, 140, 1.0);
    expect(boxInWedge(d.bounds(), wedge)).toBe(true); // geometrically in reach…
    expect(clearPath(cx, origin, d.bounds())).toBe(false); // …but behind the wall
    expect(targetsInWedge(cx, wedge, hostileTo('player'))).toEqual([]);
    expect(targetsInSphere(cx, origin, 3.8, hostileTo('player'))).toEqual([]);
    expect(targetsInCapsule(cx, origin, { ...origin, x: origin.x + 3 }, 1.2, hostileTo('player'))).toEqual([]);
    expect(targetsInWedge(cx, wedge, hostileTo('player'), { throughWalls: true })).toEqual([d]);
    // the same distances in the open all connect
    p.pos.x = -15;
    p.pos.z = 5;
    d.pos.x = -12;
    d.pos.z = 5;
    const o2 = p.center();
    expect(targetsInWedge(cx, facingWedge(o2, p.yaw, 3.6, 140, 1.0), hostileTo('player'))).toEqual([d]);
    expect(targetsInSphere(cx, o2, 3.8, hostileTo('player'), { yMin: o2.y - 1.1, yMax: o2.y + 1.1 })).toEqual([d]);
    // feetMin: only bodies whose FEET are at or above the height (overhead attacks spare bodies standing on the ground)
    expect(targetsInSphere(cx, o2, 3.8, hostileTo('player'), { feetMin: d.bounds().min.y })).toEqual([d]);
    expect(targetsInSphere(cx, o2, 3.8, hostileTo('player'), { feetMin: d.bounds().min.y + 0.5 })).toEqual([]);
    expect(targetsInCapsule(cx, o2, { ...o2, x: o2.x + 3 }, 1.2, hostileTo('player'))).toEqual([d]);
    const once = new HitOnce();
    expect(once.first(d.id)).toBe(true);
    expect(once.first(d.id)).toBe(false);
  });
});

describe('damage', () => {
  it('Health clamps, flashes and grants mercy invulnerability', () => {
    const h = new Health(5);
    expect(h.damage(2, 0.8)).toEqual({ damage: 2, killed: false });
    expect(h.invuln).toBeCloseTo(0.8);
    expect(h.flash01).toBe(1);
    expect(h.damage(99)).toEqual({ damage: 3, killed: true });
    expect(h.damage(1)).toEqual({ damage: 0, killed: false });
  });
  it('knockback pushes horizontally away with an upward pop (+Y)', () => {
    const k = knockbackFrom(AT(0, 0), AT(0, 3), 10);
    expect(k.z).toBeCloseTo(10);
    expect(k.y).toBeCloseTo(3.5);
    expect(k.x).toBeCloseTo(0);
    expect(knockbackFrom(AT(0, 0), AT(-2, 0), 10).x).toBeCloseTo(-10);
    expect(knockbackFrom(AT(1, 1), AT(1, 1), 10, 0.35, { x: 1, y: 0, z: 0 }).x).toBeCloseTo(10); // coincident → fallback
  });
  it('poiseDamage travels from HitSpec through makeHit and deliverHit to receiveHit', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const boss = new TrainingDummy({ id: 60, pos: AT(-15, 4), kind: 'shogun', hp: 320, damageTakenMul: 0.5 });
    sim.add(p);
    sim.add(boss);
    settle();
    const fin = COMBAT.swipes[2];
    const res = deliverHit(ctx(), boss, makeHit(p, boss, { kind: 'swipe', damage: fin.damage, poiseDamage: fin.poise, knockback: fin.knockback, heavy: fin.heavy }));
    expect(res.damage).toBe(7); // HP resistance applies to damage…
    expect(poiseOf(boss.log[0])).toBe(16); // …never to poise
    expect(boss.log[0].heavy).toBe(true);
    expect(poiseOf(makeHit(p, boss, { kind: 'hazard', damage: 5, knockback: 0 }))).toBe(5); // default: raw damage
  });
  it('deliverHit emits hit + hit-stop + shake; evaded hits emit perfectDodge but no deflect', () => {
    const { sim, log, settle } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const d = new TrainingDummy({ id: 50, pos: AT(-15, 1.5) });
    sim.add(p);
    sim.add(d);
    settle();
    const ctx = sim.context(emptyInput(), FIXED_DT);
    const res = deliverHit(ctx, d, makeHit(p, d, { kind: 'swipe', damage: 10, knockback: 5 }));
    expect(res).toMatchObject({ applied: true, damage: 10, killed: false });
    expect(d.vel.z).toBeGreaterThan(0);
    expect(d.vel.y).toBeGreaterThan(0);
    expect(log.map((e) => e[0])).toEqual(expect.arrayContaining(['hit', 'timeScale', 'shake']));
    // player dodges through an enemy slash
    log.length = 0;
    sim.step(scriptedInput(['left'], ['dodge']), FIXED_DT);
    for (let i = 0; i < 4; i++) sim.step(scriptedInput(['left']), FIXED_DT);
    expect(p.motor.mode).toBe('dodge');
    expect(p.motor.dodgeInvulnerable).toBe(true);
    const slash = makeHit(d, p, { kind: 'enemySlash', damage: 1, knockback: 7 });
    const ev = deliverHit(sim.context(emptyInput(), FIXED_DT), p, slash);
    expect(ev).toMatchObject({ applied: false, evaded: true });
    expect(p.hp()).toBe(PLAYER.maxHp);
    const types = log.map((e) => e[0]);
    expect(types).toContain('dodge');
    expect(types).toContain('perfectDodge');
    expect(types).not.toContain('deflect');
    // after the dodge the same slash lands, then mercy invulnerability protects
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), FIXED_DT);
    const c2 = sim.context(emptyInput(), FIXED_DT);
    expect(deliverHit(c2, p, slash)).toMatchObject({ applied: true, damage: 1 });
    expect(p.motor.mode).toBe('hurt');
    expect(deliverHit(c2, p, slash)).toMatchObject({ applied: false, evaded: true });
    expect(p.hp()).toBe(PLAYER.maxHp - 1);
  });
});

describe('player seam (StubPlayer reference)', () => {
  function rig(spawn = AT(-15, 0)) {
    const w = world();
    let directive: MotorDirective = FREE;
    const interrupts: string[] = [];
    const combat: PlayerCombatModule = {
      update: () => directive,
      interrupt: (r) => interrupts.push(r),
      hud: () => ({ shuriken: 3, shurikenMax: 5, charge: 0.5, prompt: 'Assassinate', lockOn: { x: 1, y: 2, z: 3 } }),
    };
    const p = new StubPlayer({ spawn, combat });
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
    run(sim, 40, ['forward'], Math.PI / 2); // camera looks along +X → forward = +X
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
    // lock-on strafe: moving sideways while the body keeps facing faceYaw, capped at strafeSpeed
    set({ ...FREE, faceYaw: 0 });
    run(sim, 40, ['right']); // camera yaw 0 → right = −X
    expect(p.yaw).toBeCloseTo(0, 1);
    expect(p.vel.x).toBeCloseTo(-MOVE.strafeSpeed, 1);
    set(FREE);
    sim.step(scriptedInput([], ['dodge']), FIXED_DT);
    expect(interrupts).toContain('dodge');
    expect(p.vel.z).toBeLessThan(-5); // no input: back-step away from the facing (+Z)
    const hud = buildHudView(sim.actors, sim.player);
    expect(hud).toMatchObject({ hp: PLAYER.maxHp, shuriken: 3, shurikenMax: 5, charge: 0.5, prompt: 'Assassinate', lockOn: { x: 1, y: 2, z: 3 }, boss: null, dead: false });
  });
  it('canStartAttack: attack modes, and the tail of a dodge roll after the i-frames', () => {
    expect(canStartAttack({ mode: 'ground', modeTime: 0 })).toBe(true);
    expect(canStartAttack({ mode: 'air', modeTime: 0 })).toBe(true);
    expect(canStartAttack({ mode: 'dodge', modeTime: MOVE.dodgeCancelFrom - FIXED_DT })).toBe(false);
    expect(canStartAttack({ mode: 'dodge', modeTime: MOVE.dodgeCancelFrom })).toBe(true);
    expect(canStartAttack({ mode: 'airDash', modeTime: 1 })).toBe(false);
    expect(canStartAttack({ mode: 'climb', modeTime: 1 })).toBe(false);
  });
  it('ROOTED stops a sprinting player dead and refuses jump, dodge and turning (assassination)', () => {
    const { sim, p, set, interrupts } = rig();
    run(sim, 40, ['forward', 'sprint']);
    expect(p.vel.z).toBeGreaterThan(12);
    const z0 = p.pos.z;
    set({ ...ROOTED, invulnerable: true, anim: { anim: 'assassinate', time: 0, progress: 0 } });
    for (let i = 0; i < 20; i++) sim.step(scriptedInput(['left'], i === 3 ? ['jump', 'dodge'] : []), FIXED_DT);
    expect(p.pos.z).toBeCloseTo(z0, 5);
    expect(p.grounded).toBe(true);
    expect(p.yaw).toBeCloseTo(0, 2);
    expect(p.motor.mode).toBe('ground');
    expect(interrupts).toEqual([]);
    expect(p.view()).toMatchObject({ anim: 'assassinate', invulnerable: true });
    // plain moveScale 0 keeps sliding: that is why assassination must use ROOTED
    set(FREE);
    run(sim, 40, ['forward', 'sprint']);
    const z1 = p.pos.z;
    set({ ...FREE, moveScale: 0 });
    run(sim, 20, ['forward']);
    expect(p.pos.z - z1).toBeGreaterThan(0.5);
  });
  it('a quiet directive silences the motor\'s own noise (assassinations), not the directive\'s', () => {
    const { sim, p, set } = rig();
    set(FREE);
    run(sim, 30, ['forward']);
    expect(p.stealth().noiseRadius).toBeGreaterThan(0); // running is heard
    set({ ...FREE, quiet: true });
    run(sim, 5, ['forward']);
    expect(Math.hypot(p.motor.vel.x, p.motor.vel.z)).toBeGreaterThan(3); // still running …
    expect(p.stealth().noiseRadius).toBe(0); // … silently
    set({ ...FREE, quiet: true, noise: 4 });
    run(sim, 1, ['forward']);
    expect(p.stealth().noiseRadius).toBe(4);
    set(FREE);
    run(sim, 2, ['forward']);
    expect(p.stealth().noiseRadius).toBeGreaterThan(0);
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
    expect(p.motor.mode).toBe('hurt'); // heavy: still stunned after the light hitstun
    for (let i = 0; i < 12; i++) sim.step(emptyInput(), FIXED_DT);
    expect(p.motor.mode).not.toBe('hurt');
    set(FREE);
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), FIXED_DT);
    sim.step(scriptedInput(['forward'], ['dodge']), FIXED_DT);
    for (let i = 0; i < 4; i++) sim.step(scriptedInput(['forward']), FIXED_DT);
    expect(p.motor).toMatchObject({ mode: 'dodge', dodgeInvulnerable: true, height: CROUCH_HEIGHT });
    p.respawn(AT(-15, 0, 0.05), sim.context(emptyInput(), FIXED_DT));
    expect(p.motor).toMatchObject({ mode: 'air', dodgeInvulnerable: false, height: BODY_SIZE.player.height });
    expect(p.view().invulnerable).toBe(false);
    expect(p.hp()).toBe(PLAYER.maxHp);
    for (let i = 0; i < 5; i++) sim.step(emptyInput(), FIXED_DT);
    sim.step(scriptedInput([], ['dodge']), FIXED_DT); // cooldown was reset too
    expect(p.motor.mode).toBe('dodge');
  });
  it('water never hurts: a deepWater zone returns the player to safe ground with no pip lost and no playerDamaged', () => {
    const { sim, p } = rig();
    let damaged = 0;
    sim.events.on('playerDamaged', () => damaged++);
    p.pos.x = -18; // the deep pool of the test stream ('deepWater' zone)
    p.pos.y = -2;
    p.pos.z = 50;
    sim.step(emptyInput(), FIXED_DT);
    expect(p.hp()).toBe(PLAYER.maxHp);
    expect(damaged).toBe(0);
    expect(p.alive()).toBe(true);
    expect(Math.hypot(p.pos.x + 15, p.pos.z)).toBeLessThan(0.1);
  });
  it('a kill volume still costs one pip and returns the player to safe ground; it kills only at 0 HP', () => {
    const level = makeTestLevel();
    level.zones.push({ id: 9_901, kind: 'killVolume', box: { min: { x: -19, y: -4, z: 20 }, max: { x: -11, y: 6, z: 26 } } });
    const sim = new Sim(level);
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    sim.add(p);
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), FIXED_DT);
    p.pos.z = 23;
    sim.step(emptyInput(), FIXED_DT);
    expect(p.hp()).toBe(PLAYER.maxHp - PLAYER.hazardDamage);
    expect(p.alive()).toBe(true);
    expect(Math.hypot(p.pos.x + 15, p.pos.z)).toBeLessThan(0.1);
  });
});

describe('perception', () => {
  it('sees inside the cone with line of sight; not behind, too far, too high, or through walls', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 8) });
    sim.add(p);
    settle();
    const c = ctx();
    expect(canSee(c, { pos: AT(-15, 0), yaw: 0 }, p, VISION).seen).toBe(true);
    expect(canSee(c, { pos: AT(-15, 0), yaw: Math.PI }, p, VISION).seen).toBe(false); // looking away
    expect(canSee(c, { pos: AT(-15, 0), yaw: Math.PI / 2 }, p, VISION).seen).toBe(false); // 90° off
    expect(canSee(c, { pos: AT(-15, -10), yaw: 0 }, p, VISION).seen).toBe(false); // 18 m > range
    expect(canSee(c, { pos: AT(-15, -10), yaw: 0 }, p, { ...VISION, range: NINJA.visionRangeAlert }).seen).toBe(true);
    // on a perch well above the guard: outside the vertical field of view
    p.pos.y += 7;
    expect(canSee(c, { pos: AT(-15, 4), yaw: 0 }, p, VISION).seen).toBe(false);
    p.pos.y -= 7;
    // shaft wall (x −45..−44) blocks sight
    p.pos.x = -42.5;
    p.pos.z = 74;
    expect(canSee(c, { pos: AT(-47, 74), yaw: Math.PI / 2 }, p, VISION).seen).toBe(false);
  });
  it('a sneaking player in grass is hidden; sneaking halves detection; running is heard', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-10, 93, 12.05) }); // grass field on the plateau
    sim.add(p);
    for (let i = 0; i < 30; i++) sim.step(scriptedInput(['sneak']), FIXED_DT);
    expect(p.stealth()).toMatchObject({ sneaking: true, hidden: true, noiseRadius: 0 });
    const far = { pos: AT(-10, 85, 12), yaw: 0 };
    expect(canSee(ctx(), far, p, VISION).seen).toBe(false);
    expect(canSee(ctx(), { pos: AT(-10, 91.2, 12), yaw: 0 }, p, VISION).seen).toBe(true); // within the reveal range
    const sneakSight = { seen: true, dist: 8, range: NINJA.visionRange };
    const sneakRate = detectionRate(sneakSight, p, NINJA);
    for (let i = 0; i < 30; i++) sim.step(scriptedInput(['right']), FIXED_DT);
    expect(p.stealth().hidden).toBe(false);
    const s = canSee(ctx(), { pos: { x: p.pos.x, y: 12, z: p.pos.z - 8 }, yaw: 0 }, p, VISION);
    expect(s.seen).toBe(true);
    expect(detectionRate(s, p, NINJA)).toBeCloseTo(sneakRate * 2, 1);
    expect(detectionRate({ seen: true, dist: 2, range: 16 }, p, NINJA)).toBeCloseTo(1 / NINJA.detectTimeNear);
    expect(canHear({ x: p.pos.x + 5, y: 12, z: p.pos.z }, p)).toBe(true);
    expect(canHear({ x: p.pos.x + 12, y: 12, z: p.pos.z }, p)).toBe(false);
  });
  it('assassination from a box top: the opening is seen over the edge (line tested from the head too)', () => {
    const { sim, ctx } = world();
    // on the test range's top crate (top at y 5), 1.8 m back from the target standing at its foot
    const p = new StubPlayer({ spawn: { x: 10.6, y: 5, z: 28 } });
    const d = new TrainingDummy({ id: 50, pos: { x: 12.4, y: 0, z: 28 }, yaw: 0, awareness: 'unaware' });
    sim.add(p);
    sim.add(d);
    p.pos.x = 10.6;
    p.pos.y = 5;
    p.pos.z = 28;
    const pb = p.bounds();
    const chest = { x: 10.6, y: (pb.min.y + pb.max.y) / 2, z: 28 };
    const db = d.bounds();
    // the chest-level lines are cut by the crate edge …
    expect(sim.physics.lineOfSight(chest, { x: 12.4, y: (db.min.y + db.max.y) / 2, z: 28 })).toBe(false);
    // … but the opening is found
    expect(assassinationGeometry(p, d)).toBe('above');
    expect(findAssassinationTarget(ctx(), p)).toMatchObject({ target: d, kind: 'above' });
    // a real wall between them still blocks it
    sim.physics.setDynamicSolids([{ id: 9001, box: { min: { x: 11.4, y: 0, z: 26 }, max: { x: 11.6, y: 9, z: 30 } }, material: 'stone' } as never]);
    expect(findAssassinationTarget(ctx(), p)).toBeNull();
    sim.physics.setDynamicSolids([]);
  });
  it('assassination: behind needs sneaking, above does not, never from the front or when alert', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 8.5) });
    const d = new TrainingDummy({ id: 50, pos: AT(-15, 10), yaw: 0, awareness: 'unaware' }); // faces +Z: the player is behind it
    sim.add(p);
    sim.add(d);
    const stand = () => {
      for (let i = 0; i < 30; i++) sim.step(emptyInput(), FIXED_DT);
    };
    const sneak = () => {
      for (let i = 0; i < 30; i++) sim.step(scriptedInput(['sneak']), FIXED_DT);
    };
    // standing behind: geometry fits, but no sneak → refused
    stand();
    expect(assassinationGeometry(p, d)).toBe('behind');
    expect(assassinationOpening(p, d)).toBeNull();
    expect(d.canBeAssassinatedBy(p)).toBe(false);
    expect(findAssassinationTarget(ctx(), p)).toBeNull();
    // sneaking behind → allowed, and the snap puts the attacker right behind, facing the target's back
    sneak();
    expect(p.stealth().sneaking).toBe(true);
    expect(findAssassinationTarget(ctx(), p)).toMatchObject({ target: d, kind: 'behind' });
    const snap = assassinationSnap(d, BODY_SIZE.player.radius);
    expect(snap.pos.z).toBeCloseTo(10 - 0.85);
    expect(snap.yaw).toBe(0);
    // sneaking to the SIDE or in FRONT → refused
    d.yaw = Math.PI / 2;
    expect(findAssassinationTarget(ctx(), p)).toBeNull();
    d.yaw = Math.PI;
    expect(findAssassinationTarget(ctx(), p)).toBeNull();
    // plunging from above, not sneaking → allowed
    d.yaw = 0;
    stand();
    p.pos.x = -14;
    p.pos.y = d.pos.y + 1.7 + 3;
    p.pos.z = 10.5;
    p.grounded = false;
    sim.step(emptyInput(), FIXED_DT);
    expect(p.stealth().sneaking).toBe(false);
    expect(findAssassinationTarget(ctx(), p)).toMatchObject({ target: d, kind: 'above' });
    // alert target → refused
    d.notice(ctx(), p.pos, 'hit');
    expect(findAssassinationTarget(ctx(), p)).toBeNull();
  });
});

describe('targeting', () => {
  function rig() {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const centre = new TrainingDummy({ id: 50, pos: AT(-15, 10) });
    const side = new TrainingDummy({ id: 51, pos: AT(-11, 6) });
    const far = new TrainingDummy({ id: 52, pos: AT(-15, 40) });
    for (const a of [p, centre, side, far]) w.sim.add(a);
    w.settle();
    // camera behind and above the player, looking forward (+Z) and slightly down
    const view = { cameraPos: AT(-15, -6, 2.6), aimDir: norm3({ x: 0, y: -0.1, z: 1 }) };
    return { ...w, p, centre, side, far, view };
  }
  it('lock-on ranks strictly by screen-centre angle: a nearer but less centred enemy never wins (both actor orders)', () => {
    for (const order of [0, 1]) {
      const w = world();
      const p = new StubPlayer({ spawn: AT(-15, 0) });
      w.sim.add(p);
      w.settle();
      const cam = AT(-15, -6, 1.4);
      const chestY = chestOf(p).y;
      const view = { cameraPos: { x: cam.x, y: chestY, z: cam.z }, aimDir: { x: 0, y: 0, z: 1 } };
      // candidates placed at exact screen angles from the camera, at the camera's height
      const at = (id: number, angDeg: number, dist: number) => {
        const a = (angDeg * Math.PI) / 180;
        const pos = { x: view.cameraPos.x + Math.sin(a) * dist, y: p.pos.y, z: view.cameraPos.z + Math.cos(a) * dist };
        return new TrainingDummy({ id, pos });
      };
      const farCentred = at(51, 0.2, 22); // ≈ 16 m from the player, dead centre
      const nearOff = at(52, 1, 9); // ≈ 3 m from the player, 1° off: a distance-weighted score would wrongly prefer it
      const list = order === 0 ? [farCentred, nearOff] : [nearOff, farCentred];
      for (const a of list) w.sim.add(a);
      const ctx = w.ctx();
      expect(pickLockTarget(ctx, p, view)).toBe(farCentred);
      expect(pickLockTarget(ctx, p, view, farCentred)).toBe(nearOff);
    }
  });
  it('lock-on picks the enemy nearest the screen centre within range, angle and sight', () => {
    const { ctx, p, centre, side, far, view } = rig();
    expect(pickLockTarget(ctx(), p, view)).toBe(centre);
    expect(pickLockTarget(ctx(), p, view, centre)).toBe(side); // switching skips the current target
    // looking toward the side dummy flips the choice
    const toSide = { cameraPos: view.cameraPos, aimDir: norm3({ x: chestOf(side).x - view.cameraPos.x, y: chestOf(side).y - view.cameraPos.y, z: chestOf(side).z - view.cameraPos.z }) };
    expect(pickLockTarget(ctx(), p, toSide)).toBe(side);
    // the far dummy (40 m) is out of lock range even when centred; behind the camera nothing is picked
    centre.health.damage(999);
    side.health.damage(999);
    expect(pickLockTarget(ctx(), p, view)).toBeNull();
    expect(lockStillValid(p, far)).toBe(false);
    expect(lockStillValid(p, centre)).toBe(false); // dead
  });
  it('soft target follows the wanted direction; the swipe step stops at strike distance', () => {
    const { ctx, p, centre, side, view } = rig();
    centre.pos.z = 3.5; // 3.5 m ahead
    side.pos.x = -12; // 3 m to the +X side
    side.pos.z = 0;
    expect(pickSoftTarget(ctx(), p, { x: 0, y: 0, z: 1 })).toBe(centre);
    expect(pickSoftTarget(ctx(), p, { x: 1, y: 0, z: 0 })).toBe(side);
    expect(pickSoftTarget(ctx(), p, { x: 0, y: 0, z: -1 })).toBeNull();
    expect(yawToward(p.pos, side.pos)).toBeCloseTo(Math.PI / 2);
    const gap = 3.5 - 0.7; // surface to surface
    expect(stepTowardTarget(p, centre, 5, 0.25)).toBeCloseTo(Math.min(5, (gap - COMBAT.strikeDistance) / 0.25));
    centre.pos.z = 1.5;
    expect(stepTowardTarget(p, centre, 5, 0.25)).toBe(0);
    void view;
  });
  it('shuriken aim: lock target, else aim assist near the camera ray, else the point under the screen centre', () => {
    const { ctx, p, centre, side, view } = rig();
    const origin = p.center();
    const ground = aimPoint(ctx(), view, origin); // the ray hits the meadow ahead
    expect(ground.y).toBeLessThan(0.3);
    expect(ground.z).toBeGreaterThan(10);
    const locked = throwDirection(ctx(), p, origin, view, side);
    const toSide = norm3({ x: chestOf(side).x - origin.x, y: chestOf(side).y - origin.y, z: chestOf(side).z - origin.z });
    expect(locked.x).toBeCloseTo(toSide.x);
    expect(locked.z).toBeCloseTo(toSide.z);
    // unlocked, camera ray passes within the assist angle of the centre dummy's chest → aims at the chest
    const atChest = { cameraPos: view.cameraPos, aimDir: norm3({ x: 0.02, y: chestOf(centre).y - view.cameraPos.y, z: chestOf(centre).z - view.cameraPos.z }) };
    const assisted = throwDirection(ctx(), p, origin, atChest, null);
    expect(assisted.x).toBeCloseTo(0, 5);
    expect(assisted.y).toBeCloseTo((chestOf(centre).y - origin.y) / Math.hypot(chestOf(centre).y - origin.y, chestOf(centre).z - origin.z), 3);
    // looking up at the sky: no assist, straight along the ray's far point
    const sky = { cameraPos: view.cameraPos, aimDir: norm3({ x: 0, y: 0.5, z: 1 }) };
    const free = throwDirection(ctx(), p, origin, sky, null);
    expect(free.y).toBeGreaterThan(0.3);
  });
});

describe('enemy seams', () => {
  it('actors spawned slightly under the terrain are placed on it instead of falling through the world', () => {
    const { sim, settle } = world();
    const onHill = new TrainingDummy({ id: 70, pos: AT(6, 34) }); // test-level spawn 900: terrain is ≈ 0.19 m above y = 0 here
    const p = new StubPlayer({ spawn: AT(20, 14) }); // hillside
    sim.add(p);
    sim.add(onHill);
    settle(60);
    expect(Math.abs(onHill.pos.y - sim.physics.terrainHeight(6, 34))).toBeLessThan(0.15);
    expect(Math.abs(p.pos.y - sim.physics.terrainHeight(p.pos.x, p.pos.z))).toBeLessThan(0.25);
    expect(p.grounded).toBe(true);
    const air = placeOnGround(sim.physics, AT(-15, 0, 5));
    expect(air.y).toBe(5); // feet in the air are left alone
  });
  it('spawnEnemies uses spawn ids; throwShuriken spawns, emits and hits', () => {
    const { sim, log, settle } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    sim.add(p);
    const factory: EnemyFactory = (s) => new TrainingDummy({ id: s.id, pos: s.pos, kind: s.kind, yaw: s.yaw, groupId: s.groupId });
    const made = spawnEnemies(sim.level, { ninja: factory, shogun: factory }, { shuriken: stubShuriken }, (a) => sim.add(a));
    expect(made.map((a) => a.id)).toEqual([900, 901, 902, 903, 904, 905, 950]);
    const d = new TrainingDummy({ id: 50, pos: AT(-15, 12) });
    sim.add(d);
    settle();
    const ctx = sim.context(emptyInput(), FIXED_DT);
    throwShuriken(ctx, stubShuriken, { ownerId: p.id, faction: 'player', pos: p.center(), vel: { x: 0, y: 0, z: COMBAT.shurikenSpeed }, damage: COMBAT.shurikenDamage, poiseDamage: COMBAT.shurikenPoise, hitKind: 'shuriken' });
    for (let i = 0; i < 40; i++) sim.step(emptyInput(), FIXED_DT);
    expect(log.map((e) => e[0])).toEqual(expect.arrayContaining(['throw', 'projectileImpact', 'hit']));
    expect(d.hp()).toBe(d.maxHp() - COMBAT.shurikenDamage); // the training dummy keeps its own fixed HP
    expect(poiseOf(d.log[0])).toBe(COMBAT.shurikenPoise);
  });
  it('a shuriken resolves its earliest impact: nearest body first, and a wall before a body behind it', () => {
    const { sim, settle } = world();
    const far = new TrainingDummy({ id: 51, pos: AT(-15, 1.9) }); // inserted first, but farther
    const near = new TrainingDummy({ id: 50, pos: AT(-15, 1.1) });
    const walled = new TrainingDummy({ id: 52, pos: AT(-43, 74) }); // behind the shaft wall (x −45..−44)
    const p = new StubPlayer({ spawn: AT(-15, -3) });
    for (const a of [p, far, near, walled]) sim.add(a);
    settle();
    const spec = { ownerId: p.id, faction: 'player' as const, damage: COMBAT.shurikenDamage, hitKind: 'shuriken' as const };
    // a slow sim step (hit-stop excluded): 38 m/s × 1/15 s = 2.5 m spans both bodies in one segment
    throwShuriken(sim.context(emptyInput(), 1 / 15), stubShuriken, { ...spec, pos: AT(-15, 0.2, 1), vel: { x: 0, y: 0, z: COMBAT.shurikenSpeed } });
    sim.step(emptyInput(), 1 / 15);
    expect(near.log.length).toBe(1);
    expect(far.log.length).toBe(0);
    throwShuriken(sim.context(emptyInput(), FIXED_DT), stubShuriken, { ...spec, pos: AT(-46, 74, 1), vel: { x: COMBAT.shurikenSpeed, y: 0, z: 0 } });
    for (let i = 0; i < 5; i++) sim.step(emptyInput(), FIXED_DT);
    expect(walled.log.length).toBe(0);
    expect(sim.projectiles[0].view().stuck).toBe(true);
  });
});

describe('classes, thickets, arrows (plan §4 Classes)', () => {
  it('a thicket hides a standing or running player; grass only a sneaking one; StubPlayer follows it', () => {
    const level = makeTestLevel();
    level.zones.push({ id: 9001, kind: 'thicket', box: box3(-30, -1, -10, -20, 4, 0) });
    const sim = new Sim(level);
    const inThicket = PLAYER_BOX(-25, 0, -5);
    const inGrass = PLAYER_BOX(-10, 12.05, 93);
    const open = PLAYER_BOX(-15, 0, 5);
    expect(concealment(sim.physics, inThicket, false)).toBe('thicket');
    expect(concealment(sim.physics, inThicket, true)).toBe('thicket');
    expect(concealment(sim.physics, inGrass, false)).toBeNull();
    expect(concealment(sim.physics, inGrass, true)).toBe('grass');
    expect(concealment(sim.physics, open, true)).toBeNull();
    const p = new StubPlayer({ spawn: AT(-25, -5) });
    sim.add(p);
    for (let i = 0; i < 30; i++) sim.step(emptyInput(), FIXED_DT);
    expect(p.stealth().hidden).toBe(true); // standing upright in the bamboo
    const ctx = sim.context(emptyInput(), FIXED_DT);
    const watcher = (dist: number) => ({ pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z - dist }, yaw: 0 });
    expect(canSee(ctx, watcher(8), p, VISION).seen).toBe(false);
    expect(canSee(ctx, watcher(STEALTH.hiddenRevealRange - 0.6), p, VISION).seen).toBe(true);
  });
  it('movement noise: silent sneaking, walk / run / sprint bands, and a louder rustle sprinting through a thicket', () => {
    const n = (speed: number, sneaking: boolean, thicket: boolean) => movementNoise(speed, sneaking, thicket, MOVE.runSpeed, MOVE.walkSpeed);
    expect(n(MOVE.sneakSpeed, true, true)).toBe(0);
    expect(n(0, false, true)).toBe(0);
    expect(n(MOVE.walkSpeed, false, true)).toBe(STEALTH.noiseWalk);
    expect(n(MOVE.runSpeed, false, false)).toBe(STEALTH.noiseRun);
    expect(n(MOVE.runSpeed, false, true)).toBe(STEALTH.noiseThicketRun);
    expect(n(MOVE.sprintSpeed, false, false)).toBe(STEALTH.noiseSprint);
    expect(n(MOVE.sprintSpeed, false, true)).toBe(STEALTH.noiseThicketSprint);
    expect(STEALTH.noiseThicketSprint).toBeGreaterThan(STEALTH.noiseSprint);
  });
  it('byClass dispatches on EnemySpawn.class and falls back to blade; classVariance is stable and bounded', () => {
    const made: string[] = [];
    const mk = (tag: string): EnemyFactory => (s) => {
      made.push(`${tag}:${s.id}`);
      return new TrainingDummy({ id: s.id, pos: s.pos });
    };
    const level = makeTestLevel();
    const f = byClass({ blade: mk('blade'), archer: mk('archer') });
    const spawn = (id: number, cls?: 'blade' | 'archer' | 'phantom') => ({ ...level.spawns.enemies.find((e) => e.kind === 'ninja')!, id, class: cls });
    f(spawn(200), level, { shuriken: stubShuriken });
    f(spawn(201, 'archer'), level, { shuriken: stubShuriken });
    f(spawn(202, 'phantom'), level, { shuriken: stubShuriken }); // no phantom factory yet → blade
    expect(made).toEqual(['blade:200', 'archer:201', 'blade:202']);
    expect(classOf(spawn(203))).toBe('blade');
    let lo = 2;
    let hi = 0;
    for (let id = 100; id < 400; id++) {
      const v = classVariance(id);
      expect(v).toEqual(classVariance(id));
      expect(Math.abs(v.speed - 1)).toBeLessThanOrEqual(CLASS_VARIANCE.speed + 1e-9);
      expect(Math.abs(v.cooldown - 1)).toBeLessThanOrEqual(CLASS_VARIANCE.aggression + 1e-9);
      lo = Math.min(lo, v.speed);
      hi = Math.max(hi, v.speed);
    }
    expect(hi - lo).toBeGreaterThan(CLASS_VARIANCE.speed); // it actually varies
  });
  it('an arrow is a projectile of kind arrow through the same factory; the archer and phantom numbers hold together', () => {
    const { sim, ctx } = world();
    const { sim: s0, log, ctx: c0 } = world();
    void s0;
    throwShuriken(c0(), stubShuriken, { ownerId: 301, faction: 'enemy', pos: AT(-15, 0, 1.4), vel: { x: 0, y: 0, z: 10 }, damage: 1, hitKind: 'enemyShuriken' });
    throwShuriken(c0(), stubShuriken, { kind: 'arrow', ownerId: 301, faction: 'enemy', pos: AT(-15, 0, 1.4), vel: { x: 0, y: 0, z: 10 }, damage: 1, hitKind: 'enemyArrow' });
    expect(log.filter((e) => e[0] === 'throw').map((e) => (e[1] as GameEvents['throw']).kind)).toEqual(['shuriken', 'arrow']);
    const p = throwShuriken(ctx(), stubShuriken, { kind: 'arrow', radius: ARCHER.arrowRadius, ownerId: 300, faction: 'enemy', pos: AT(-15, 0, 1.4), vel: { x: 0, y: 0, z: ARCHER.arrowSpeed }, damage: ARCHER.arrowDamage, hitKind: 'enemyArrow', gravity: ARCHER.arrowGravity, flatTime: ARCHER.arrowFlatTime, life: ARCHER.arrowLife });
    expect(p.view().kind).toBe('arrow');
    expect(sim.projectiles.length).toBe(1);
    // an arrow crosses the preferred band inside its life, and the draw is long enough to read
    expect(ARCHER.arrowSpeed * ARCHER.arrowLife).toBeGreaterThan(ARCHER.maxRange);
    expect(ARCHER.drawTelegraph).toBeGreaterThanOrEqual(0.8);
    expect(ARCHER.retreatWithin).toBeLessThan(ARCHER.preferMin);
    expect(ARCHER.chaseSpeed).toBeLessThan(MOVE.runSpeed);
    // the phantom's tell is at least 0.4 s and its leap reaches from the farthest appear point
    expect(PHANTOM.appearTell).toBeGreaterThanOrEqual(0.4);
    expect(PHANTOM.leapSpeedMax * PHANTOM.leapTime + PHANTOM.strikeRadius).toBeGreaterThanOrEqual(PHANTOM.appearDistMax);
    expect(PHANTOM.appearDistMin).toBeGreaterThan(PHANTOM.strikeRadius + 1);
  });
  it('the heavy samurai numbers hold together: slow and readable, armour breaks to a charge spin, spam is answered', () => {
    const swipes = COMBAT.swipes;
    const combo = swipes.reduce((t, w) => t + w.damage, 0);
    const comboPoise = swipes.reduce((t, w) => t + w.poise, 0);
    expect(comboPoise).toBeLessThan(HEAVY.poise); // one combo never breaks it…
    expect(comboPoise + COMBAT.spin.poiseMax).toBeGreaterThanOrEqual(HEAVY.poise); // …a combo then a full spin does
    expect(COMBAT.spin.poiseMax + COMBAT.spin.poiseMin).toBeGreaterThanOrEqual(HEAVY.poise); // or two spins
    expect(combo * HEAVY.damageTaken * 3).toBeLessThan(HEAVY.hp); // three armoured combos do not kill: spam is slow
    expect(Math.ceil(HEAVY.hp / (combo * HEAVY.damageTaken * HEAVY.staggeredTaken))).toBeLessThanOrEqual(6); // staggered combos do: two poise breaks' worth
    for (const a of [HEAVY.cleave, HEAVY.sweep, HEAVY.thrust]) {
      expect(a.telegraph).toBeGreaterThanOrEqual(0.6); // every 2-pip attack is readable
      expect(a.recover).toBeGreaterThanOrEqual(swipes[0].startup + swipes[0].active + swipes[1].startup + swipes[1].active); // a whiff is punishable by two swipes
    }
    expect(HEAVY.damage).toBe(2);
    expect(HEAVY.shove.damage).toBe(0);
    expect(HEAVY.walkSpeed).toBeLessThan(MOVE.walkSpeed + 0.01);
    expect(HEAVY.turnRate).toBeLessThan(NINJA.turnRate / 2);
  });
  it('inPlayerView: a point in front of the camera is in view, one behind it or behind a wall is not', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    sim.add(p);
    settle();
    const cam = { pos: { x: p.pos.x, y: p.pos.y + 2.2, z: p.pos.z - 4 }, yaw: 0 };
    const withCam = Object.assign(Object.create(Object.getPrototypeOf(p)), p, { camera: () => cam });
    const ahead = { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z + 6 };
    const behind = { x: p.pos.x, y: p.pos.y + 1, z: p.pos.z - 9 };
    const side = { x: p.pos.x + 8, y: p.pos.y + 1, z: p.pos.z - 3.5 }; // ≈ 86° off the camera yaw
    expect(inPlayerView(ctx(), withCam, ahead, PHANTOM.appearViewHalfDeg)).toBe(true);
    expect(inPlayerView(ctx(), withCam, behind, PHANTOM.appearViewHalfDeg)).toBe(false);
    expect(inPlayerView(ctx(), withCam, side, PHANTOM.appearViewHalfDeg)).toBe(false);
    // without a camera the body's yaw and eye are used
    expect(inPlayerView(ctx(), p, ahead, PHANTOM.appearViewHalfDeg)).toBe(true);
    expect(inPlayerView(ctx(), p, behind, PHANTOM.appearViewHalfDeg)).toBe(false);
  });
});

describe('drop attack + spawn-in rules', () => {
  it('the drop attack numbers hold together: it kills a blade from height, breaks a heavy only from the top, and a miss costs', () => {
    expect(DROP.directDamageMax).toBeGreaterThanOrEqual(NINJA.hp); // a full-height dive kills a blade outright
    expect(DROP.directDamageMin).toBeLessThan(NINJA.hp); // a low one does not
    expect(DROP.directPoiseMax).toBeGreaterThanOrEqual(HEAVY.poise);
    expect(DROP.directPoiseMin).toBeLessThan(HEAVY.poise);
    expect(DROP.waveDamageMax).toBeLessThan(DROP.directDamageMin);
    expect(DROP.landMiss).toBeGreaterThan(NINJA.slashTelegraph); // a whiffed dive beside an attacker is punishable
    expect(DROP.landHit).toBeLessThan(DROP.landMiss);
    expect(DROP.minHeight).toBeGreaterThan(2.2); // above an ordinary jump's apex: a plain hop is never a dive
  });
  it('an untargetable target is never seen, even point blank', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    sim.add(p);
    settle();
    const watcher = { pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z - 1.5 }, yaw: 0 };
    expect(canSee(ctx(), watcher, p, VISION).seen).toBe(true);
    const stealth = p.stealth.bind(p);
    p.stealth = () => ({ ...stealth(), untargetable: true, noiseRadius: 0 });
    expect(canSee(ctx(), watcher, p, VISION).seen).toBe(false);
  });
});

describe('HUD cues', () => {
  it('buildHudView passes the player affordances through and omits the field when the player publishes none', () => {
    const { sim, settle } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    sim.add(p);
    settle(5);
    expect('affordances' in buildHudView(sim.actors, p)).toBe(false);
    const hud = p.hud.bind(p);
    p.hud = () => ({ ...hud(), affordances: ['jump', 'attack'] });
    expect(buildHudView(sim.actors, p).affordances).toEqual(['jump', 'attack']);
  });
});

describe('separation', () => {
  it('equal bodies share the push, a shogun never yields, a dodging player passes through', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const ninja = new TrainingDummy({ id: 50, pos: AT(-15, 0.3) }); // overlapping the player by 0.4 m
    const boss = new TrainingDummy({ id: 60, pos: AT(-20, 5), kind: 'shogun', hp: 320 });
    const nearBoss = new TrainingDummy({ id: 51, pos: AT(-20, 5.8) }); // inside the shogun's 0.85 m radius
    for (const a of [ninja, boss, nearBoss]) sim.add(a); // the player is not stepped yet: probe the raw overlap
    settle(5);
    p.pos.y = ninja.pos.y;
    const c = { ...ctx(), actors: [p, ninja, boss, nearBoss] };
    const pushP = separationPush(c, p);
    const pushN = separationPush(c, ninja);
    expect(pushP.z).toBeLessThan(0); // player is pushed back (−Z), the ninja forward
    expect(pushN.z).toBeCloseTo(-pushP.z, 5);
    expect(pushP.z * FIXED_DT).toBeCloseTo(-0.2, 5); // each takes half of the 0.4 m overlap in one step
    expect(separationPush(c, boss)).toEqual({ x: 0, y: 0, z: 0 });
    expect(separationPush(c, nearBoss).z).toBeCloseTo(14, 5); // it takes nearly the whole 0.4 m correction: capped at maxSpeed
  });
  it('a vanished actor (noBodyContact) pushes nobody and is pushed by nobody; contact returns with its body', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const boss = new TrainingDummy({ id: 60, pos: AT(-15, 0.05), kind: 'shogun', hp: 320 }); // 5 cm from the player
    sim.add(boss);
    settle(5);
    p.pos.y = boss.pos.y;
    const c = { ...ctx(), actors: [p, boss] };
    expect(Math.hypot(separationPush(c, p).x, separationPush(c, p).z)).toBeGreaterThan(1);
    Object.defineProperty(boss, 'noBodyContact', { value: true, configurable: true });
    expect(separationPush(c, p)).toEqual({ x: 0, y: 0, z: 0 });
    expect(separationPush(c, boss)).toEqual({ x: 0, y: 0, z: 0 });
    Object.defineProperty(boss, 'noBodyContact', { value: false, configurable: true });
    expect(Math.hypot(separationPush(c, p).x, separationPush(c, p).z)).toBeGreaterThan(1);
  });
  it('nobody runs through a body: a sprinting player is stopped by a ninja and by the shogun; a roll passes through', () => {
    const { sim, settle } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const ninja = new TrainingDummy({ id: 50, pos: AT(-15, 8) });
    sim.add(p);
    sim.add(ninja);
    settle();
    for (let i = 0; i < 90; i++) sim.step(scriptedInput(['forward', 'sprint']), FIXED_DT);
    expect(p.pos.z).toBeLessThan(ninja.pos.z - 0.6); // still on the near side (the dummy is shoved along slowly)
    // a shogun is not moved at all
    const boss = new TrainingDummy({ id: 60, pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z + 6 }, kind: 'shogun', hp: 320 });
    ninja.health.damage(999);
    sim.add(boss);
    settle(10);
    const bz = boss.pos.z;
    for (let i = 0; i < 90; i++) sim.step(scriptedInput(['forward', 'sprint']), FIXED_DT);
    expect(boss.pos.z).toBeCloseTo(bz, 2);
    expect(p.pos.z).toBeLessThan(bz - 1.1);
    expect(p.pos.z).toBeGreaterThan(bz - 1.4); // touching: 0.85 + 0.35
    // rolling forward goes through him
    for (let i = 0; i < 40; i++) sim.step(emptyInput(), FIXED_DT);
    sim.step(scriptedInput(['forward'], ['dodge']), FIXED_DT);
    for (let i = 0; i < 16; i++) sim.step(scriptedInput(['forward']), FIXED_DT);
    expect(p.pos.z).toBeGreaterThan(bz - 0.6); // inside / past his body during the i-frames
  });
});

describe('ink caches: PlayerActor.heal', () => {
  it('heals a living player by up to the pips asked, never above the maximum, and says how much', () => {
    const p = new StubPlayer({ spawn: { x: 0, y: 0, z: 0 } });
    expect(p.heal(1)).toBe(0); // full HP: nothing healed, so the game keeps the cache
    p.health.hp = p.health.max - 2;
    expect(p.heal(1)).toBe(1);
    expect(p.heal(3)).toBe(1); // only one pip was missing
    expect(p.hp()).toBe(p.maxHp());
    p.health.hp = 0;
    expect(p.heal(1)).toBe(0); // a dead player is not healed
  });
});

describe('MOTOR_REACH: design limits for parkour lines', () => {
  it('a mandatory move stays within 65 % of the measured max and within the comfortable value; optional within 85 %', () => {
    const sprint = MOTOR_REACH.jump.gap.sprint['0'];
    expect(lineLimit(sprint, true)).toBeCloseTo(sprint.max * 0.65, 5);
    expect(lineLimit(sprint, true)).toBeLessThanOrEqual(sprint.comfortable);
    expect(lineLimit(sprint, false)).toBe(sprint.comfortable); // 85 % of max would exceed what jittered inputs reach
    // every measured pair is ordered, so no limit can exceed the motor
    const walk = (o: unknown): void => {
      if (o && typeof o === 'object') {
        const r = o as Record<string, unknown>;
        if (typeof r.max === 'number' && typeof r.comfortable === 'number') expect(r.comfortable).toBeLessThanOrEqual(r.max);
        else for (const v of Object.values(r)) walk(v);
      }
    };
    walk(MOTOR_REACH);
  });
});

describe('thrown hits (projectile rule for receivers)', () => {
  it('a shuriken is thrown by its kind; any other hit only when marked', async () => {
    const { isThrownHit } = await import('./damage');
    const base = { attackerId: 1, damage: 8, pos: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 } };
    expect(isThrownHit({ ...base, kind: 'shuriken' } as never)).toBe(true);
    expect(isThrownHit({ ...base, kind: 'fire' } as never)).toBe(false); // a burn tick, an enemy's fire
    expect(isThrownHit({ ...base, kind: 'fire', thrown: true } as never)).toBe(true); // the player's Fire bolt / burst
    expect(isThrownHit({ ...base, kind: 'swipe' } as never)).toBe(false);
  });
});

describe('leadPoint: the projectile speed', () => {
  it('a slower projectile leads a strafing target further', async () => {
    const { leadPoint } = await import('./targeting');
    const target = { id: 9, alive: () => true, bounds: () => ({ min: { x: -0.35, y: 0, z: 9.65 }, max: { x: 0.35, y: 1.7, z: 10.35 } }), vel: { x: 6, y: 0, z: 0 } } as never;
    const o = { x: 0, y: 1.2, z: 0 };
    const fast = leadPoint(o, target);
    const slow = leadPoint(o, target, 24);
    expect(fast.x).toBeGreaterThan(1);
    expect(slow.x).toBeGreaterThan(fast.x * 1.4);
  });
});

describe('MOTOR_REACH.air: the measured air reach and its safe lookup', () => {
  it('max rounds toward MORE reach, comfort toward LESS; terrain above the double jump is never landed on', async () => {
    const { airReach, MOTOR_REACH, AIR_REACH_MAX } = await import('./motorReach');
    expect(airReach(2, 0, 'solid', 'max')).toBeCloseTo(24.36, 2);
    expect(airReach(0, 0, 'solid', 'max')).toBeCloseTo(15.57, 2);
    // between grid points: max takes the next larger run-up and the next lower rise; comfort the opposite
    expect(airReach(1, 0.5, 'solid', 'max')).toBeCloseTo(24.36, 2);
    expect(airReach(1, 0.5, 'solid', 'comfort')).toBeCloseTo(14.9, 2);
    expect(airReach(14, 4, 'terrain', 'max')).toBe(0);
    expect(airReach(14, 3.75, 'terrain', 'max')).toBeCloseTo(16.61, 2);
    expect(airReach(14, 4.01, 'solid', 'max')).toBe(0);
    let top = 0;
    for (const t of [MOTOR_REACH.air.maxSolid, MOTOR_REACH.air.maxTerrain]) for (const row of t) for (const v of row) top = Math.max(top, v);
    expect(AIR_REACH_MAX).toBeCloseTo(top, 2);
    // monotone in rise for max (reach never grows with the landing's height)
    for (const row of MOTOR_REACH.air.maxSolid) for (let k = 1; k < row.length; k++) expect(row[k]).toBeLessThanOrEqual(row[k - 1] + 1e-9);
  });
});

describe('MOTOR_REACH.lip: the highest top reached by distance', () => {
  it('is the vertical budget near the face, falls with distance, and is an upper bound between grid points', async () => {
    const { lipReach, LINE_TOP_MARGIN, AIR_REACH_MAX } = await import('./motorReach');
    expect(lipReach(0)).toBeCloseTo(6.7, 2); // never less than a farther point's
    expect(lipReach(5)).toBeCloseTo(6.7, 2);
    expect(lipReach(12)).toBeCloseTo(5.89, 2);
    expect(lipReach(18)).toBeCloseTo(5.81, 2);
    expect(lipReach(22)).toBeCloseTo(3.93, 2);
    expect(lipReach(27)).toBeCloseTo(-0.65, 2);
    expect(lipReach(AIR_REACH_MAX + 2.01)).toBe(-Infinity);
    expect(lipReach(3) + LINE_TOP_MARGIN).toBeCloseTo(7.5, 2);
    for (let d = 0; d < 29; d += 0.5) expect(lipReach(d + 0.5)).toBeLessThanOrEqual(lipReach(d) + 1e-9);
  });
});

import { WALL_RUN_CONTAINMENT, WALL_RUN_DESIGN, WALL_RUN_MEASURED, wallBridgeReach } from './wallReach';
describe('wall-run reach (shared/wallReach.ts)', () => {
  it('the design numbers sit inside the measured comfortable values, and the bridge reach covers the measured maxima', () => {
    const m = WALL_RUN_MEASURED;
    expect(WALL_RUN_DESIGN.required.gorgeRunSpeed).toBeLessThanOrEqual(m.gorge.run.same.run.comfortable);
    expect(WALL_RUN_DESIGN.required.gorgeSprint).toBeLessThanOrEqual(m.gorge.run.same.sprint.comfortable);
    expect(WALL_RUN_DESIGN.required.kickAwaySame).toBeLessThanOrEqual(m.kickAway.kick.same.comfortable);
    expect(WALL_RUN_DESIGN.required.jumpOffSame).toBeLessThanOrEqual(m.jumpOff.run.same.comfortable);
    expect(WALL_RUN_DESIGN.optional.gorgeFull).toBeLessThanOrEqual(m.gorge.full.same.run.comfortable);
    expect(wallBridgeReach(0)).toBeGreaterThanOrEqual(m.gorge.full.same.jump.max);
    expect(wallBridgeReach(2)).toBeGreaterThanOrEqual(m.gorge.full.down2.jump.max);
    expect(wallBridgeReach(4)).toBeGreaterThan(wallBridgeReach(2));
    expect(wallBridgeReach(-3)).toBe(wallBridgeReach(0)); // a far side up to 4 m higher: the level value (conservative)
    expect(wallBridgeReach(-5)).toBe(0);
    expect(WALL_RUN_CONTAINMENT.lineClearance).toBeGreaterThan(WALL_RUN_CONTAINMENT.topMantle);
    expect(m.slot.maxFeet).toBeLessThanOrEqual(WALL_RUN_CONTAINMENT.liftCap);
  });
});

import { castBreakOf } from './damage';
import { ABILITY as AB, EMPRESS as EMP, SHOGUN_MASTER as SM } from './tuning';
describe('castBreakOf: one cast-break rule for casting bosses', () => {
  const base = { attackerId: 1, damage: 10, heavy: false, pos: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 }, knockback: { x: 0, y: 0, z: 0 } };
  const hit = (o: object) => ({ ...base, ...o }) as never as import('../../core/contract').HitInfo;
  it('a shuriken 1; a direct Fire 2 / 3 / 4 by level (absent = 1); splash, burn ticks and swords 0', () => {
    expect(castBreakOf(hit({ kind: 'shuriken' }))).toBe(1);
    expect(castBreakOf(hit({ kind: 'fire', thrown: true }))).toBe(AB.fire.levels[0].castBreakWeight);
    expect(castBreakOf(hit({ kind: 'fire', thrown: true, level: 2 }))).toBe(AB.fire.levels[1].castBreakWeight);
    expect(castBreakOf(hit({ kind: 'fire', thrown: true, level: 3 }))).toBe(AB.fire.levels[2].castBreakWeight);
    expect(castBreakOf(hit({ kind: 'fire', thrown: true, level: 3, splash: true }))).toBe(0);
    expect(castBreakOf(hit({ kind: 'fire' }))).toBe(0); // a burn tick: not thrown
    expect(castBreakOf(hit({ kind: 'swipe' }))).toBe(0);
    expect(AB.fire.levels[0].castBreakWeight).toBe(AB.fire.castBreakWeight);
  });
  it('a level-3 bolt breaks a cast alone; a tap never does', () => {
    for (const need of [SM.fire.breakShurikens, EMP.levitate.breakShurikens]) {
      expect(AB.fire.levels[2].castBreakWeight).toBeGreaterThanOrEqual(need);
      expect(AB.fire.levels[0].castBreakWeight).toBeLessThan(need);
    }
  });
});

import { anyEngaged } from './engagement';
import { REWARD } from './tuning';
describe('anyEngaged (regeneration only out of combat)', () => {
  it('true while a living hostile reports any awareness but unaware; actors without awareness(), the dead and allies never count', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const ally = new StubPlayer({ spawn: AT(-18, 0) }); // same faction: never counts
    const guard = new TrainingDummy({ id: 70, pos: AT(-15, 9), awareness: 'unaware' });
    const prop = new TrainingDummy({ id: 71, pos: AT(-12, 9) });
    (prop as unknown as { awareness?: unknown }).awareness = undefined; // a prop: publishes no awareness
    for (const a of [p, ally, guard, prop]) sim.add(a);
    expect(anyEngaged(ctx(), p)).toBe(false);
    for (const s of ['suspicious', 'searching', 'alert'] as const) {
      (guard as unknown as { aware: string }).aware = s;
      expect(guard.awareness()).toBe(s);
      expect(anyEngaged(ctx(), p)).toBe(true);
    }
    guard.receiveHit({ attackerId: p.id, kind: 'swipe', damage: 9_999, heavy: true, pos: guard.pos, dir: { x: 0, y: 0, z: 1 }, knockback: { x: 0, y: 0, z: 0 } } as never, ctx());
    expect(guard.alive()).toBe(false);
    expect(anyEngaged(ctx(), p)).toBe(false); // the dead do not count
  });
  it('an ordinary hostile counts only within REWARD.regen.engageRadius of the player (a far squad is not his fight)', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const far = new TrainingDummy({ id: 72, pos: AT(-15, 0 + REWARD.regen.engageRadius + 1), awareness: 'alert' });
    for (const a of [p, far]) sim.add(a);
    expect(anyEngaged(ctx(), p)).toBe(false);
    far.pos.z = p.pos.z + REWARD.regen.engageRadius - 1;
    expect(anyEngaged(ctx(), p)).toBe(true);
  });
  it('a boss counts by bossInfo().engaged alone: alert while waiting at its post after a disengage does not stop regeneration', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const boss = new TrainingDummy({ id: 80, pos: AT(-15, 12), awareness: 'alert' });
    let engaged = false;
    (boss as unknown as { bossInfo: () => unknown }).bossInfo = () => ({ name: 'Boss', fortId: 1, engaged, phase: 1 });
    for (const a of [p, boss]) sim.add(a);
    expect(boss.awareness()).toBe('alert');
    expect(anyEngaged(ctx(), p)).toBe(false); // waiting at its post, reporting alert, not in its fight
    engaged = true;
    expect(anyEngaged(ctx(), p)).toBe(true);
    (boss as unknown as { aware: string }).aware = 'unaware'; // a boss that has lost an invisible player is still engaged
    expect(anyEngaged(ctx(), p)).toBe(true);
    engaged = false;
    expect(anyEngaged(ctx(), p)).toBe(false);
  });
});

describe('MOTOR_REACH with Phase: two air steps add distance, never height', () => {
  it('airReachPhase: beyond the plain air reach at every rise; max ≥ comfort; safe between grid points', async () => {
    const { airReach, airReachPhase, MOTOR_REACH, AIR_REACH_PHASE_MAX, AIR_REACH_MAX } = await import('./motorReach');
    expect(AIR_REACH_PHASE_MAX).toBe(Math.max(...MOTOR_REACH.airPhase.maxSolid));
    expect(AIR_REACH_PHASE_MAX).toBeGreaterThan(AIR_REACH_MAX + 9);
    for (const rise of MOTOR_REACH.airPhase.rise) {
      expect(airReachPhase(rise, 'solid', 'max')).toBeGreaterThan(airReach(2, rise, 'solid', 'max') + 9);
      for (const onto of ['solid', 'terrain'] as const) expect(airReachPhase(rise, onto, 'max')).toBeGreaterThanOrEqual(airReachPhase(rise, onto, 'comfort'));
    }
    expect(airReachPhase(0, 'solid', 'max')).toBe(34.99);
    expect(airReachPhase(0.5, 'solid', 'max')).toBe(34.99); // between 0 and 1: the lower rise's (larger) reach
    expect(airReachPhase(0.5, 'solid', 'comfort')).toBeLessThanOrEqual(28.8); // …and a lower bound for a parkour line
    expect(airReachPhase(4.5, 'solid', 'max')).toBe(0);
    expect(airReachPhase(4, 'terrain', 'max')).toBe(0); // terrain 4 m up is never reached, with or without steps
    expect(airReachPhase(-6, 'solid', 'max')).toBeGreaterThan(37.91);
    expect(airReachPhase(-6, 'solid', 'comfort')).toBe(26.4);
  });
  it('lipReachPhase: launch + 6.7 m at most; an 8.2 m line is safe from its foot, not from a deck 2 m up within 20 m', async () => {
    const { lipReachPhase, lipReach, LINE_TOP_MARGIN, MOTOR_REACH } = await import('./motorReach');
    const L = MOTOR_REACH.lipPhase;
    for (let r = 0; r < L.launch.length; r++) for (const v of L.top[r]) if (Number.isFinite(v)) expect(v).toBeLessThanOrEqual(Math.max(L.launch[r], 0) + 6.7 + 1e-9); // from below the foot he can first reach the foot's own ground
    // from the foot (launch 0): never above the plain vertical rule
    for (const d of [0, 3, 8, 12, 18, 24, 33]) expect(lipReachPhase(0, d)).toBeLessThanOrEqual(6.7);
    expect(8.2).toBeGreaterThan(lipReachPhase(0, 0) + LINE_TOP_MARGIN);
    expect(8.2).toBeGreaterThan(lipReachPhase(-3, 12) + LINE_TOP_MARGIN);
    // from a deck 2 m up: unsafe out to 20 m (8.57 at 20 m), safe again from 25 m (7.05 + 0.8 < 8.2)
    expect(lipReachPhase(2, 18)).toBeGreaterThan(8.2 - LINE_TOP_MARGIN);
    expect(lipReachPhase(2, 20)).toBe(8.57);
    expect(8.2).toBeGreaterThan(lipReachPhase(2, 25) + LINE_TOP_MARGIN);
    // farther than the plain reach holds: at 20 m plain = launch + 3.93, with Phase launch + 6.57
    expect(lipReachPhase(0, 20)).toBeGreaterThan(lipReach(20) + 2);
    // conservative between rows and beyond the table
    expect(lipReachPhase(1, 10)).toBe(lipReachPhase(2, 10));
    expect(lipReachPhase(-3, 10)).toBe(5.87); // not monotone below the foot: the larger of the −4 and −2 rows
    expect(lipReachPhase(8, 10)).toBeCloseTo(lipReachPhase(6, 10) + 2, 9);
    expect(lipReachPhase(-9, 10)).toBe(lipReachPhase(-4, 10));
    expect(lipReachPhase(0, 40)).toBe(-Infinity);
    expect(lipReachPhase(-4, 36)).toBe(-Infinity);
  });
});

import { bodyNearby, memberAtRest, SLEEP_BODY_CLEARANCE, SLEEP_OVERLAP } from './rest';
describe('memberAtRest (the group check of every canSleep)', () => {
  it('unaware and motionless only; a moving unaware mate, an aware one and a mate that says so keep the group awake; the dead do not', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const mate = new TrainingDummy({ id: 73, pos: AT(-15, 9), awareness: 'unaware' });
    for (const a of [p, mate]) sim.add(a);
    expect(memberAtRest(mate)).toBe(true);
    mate.vel.x = 0.4; // walking home, unaware: it still pushes its neighbours
    expect(memberAtRest(mate)).toBe(false);
    mate.vel.x = 0;
    (mate as unknown as { aware: string }).aware = 'suspicious';
    expect(memberAtRest(mate)).toBe(false);
    (mate as unknown as { aware: string }).aware = 'unaware';
    let rest = false;
    (mate as unknown as { atRest: () => boolean }).atRest = () => rest; // a class that answers for itself
    expect(memberAtRest(mate)).toBe(false);
    rest = true;
    mate.vel.x = 3; // …is believed even while moving (its own rule knows why)
    expect(memberAtRest(mate)).toBe(true);
    rest = false;
    mate.receiveHit({ attackerId: p.id, kind: 'swipe', damage: 9_999, heavy: true, pos: mate.pos, dir: { x: 0, y: 0, z: 1 }, knockback: { x: 0, y: 0, z: 0 } } as never, ctx());
    expect(mate.alive()).toBe(false);
    expect(memberAtRest(mate)).toBe(true);
  });
  it('bodyNearby: any other living body within the clearance (any group, any faction) keeps a sleeper awake; the dead and the far do not', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const sleeper = new TrainingDummy({ id: 74, pos: AT(10, 40), awareness: 'unaware' });
    const walker = new TrainingDummy({ id: 75, pos: AT(10, 40 + SLEEP_BODY_CLEARANCE + 0.2), awareness: 'unaware' });
    for (const a of [p, sleeper, walker]) sim.add(a);
    expect(bodyNearby(ctx(), sleeper)).toBe(false);
    walker.pos.z -= 0.4; // inside the clearance, but standing still and unaware: two bodies at rest do not move each other
    expect(bodyNearby(ctx(), sleeper)).toBe(false);
    const z0 = walker.pos.z;
    walker.pos.z = sleeper.pos.z + SLEEP_OVERLAP - 0.1; // overlapping: separation is still moving them, at rest or not
    expect(bodyNearby(ctx(), sleeper)).toBe(true);
    walker.pos.z = z0;
    expect(bodyNearby(ctx(), sleeper)).toBe(false);
    walker.vel.z = -1.2; // …walking: it will push
    expect(bodyNearby(ctx(), sleeper)).toBe(true);
    walker.vel.z = 0;
    (walker as unknown as { aware: string }).aware = 'suspicious'; // …or stirred: it is about to move
    expect(bodyNearby(ctx(), sleeper)).toBe(true);
    (walker as unknown as { aware: string }).aware = 'unaware';
    walker.vel.z = -1.2;
    walker.pos.y += 3.5; // on a deck above: not a body that can touch it
    expect(bodyNearby(ctx(), sleeper)).toBe(false);
    walker.pos.y -= 3.5;
    walker.receiveHit({ attackerId: p.id, kind: 'swipe', damage: 9_999, heavy: true, pos: walker.pos, dir: { x: 0, y: 0, z: 1 }, knockback: { x: 0, y: 0, z: 0 } } as never, ctx());
    expect(bodyNearby(ctx(), sleeper)).toBe(false); // a corpse does not push (a class's own body-discovery rule is separate)
  });
});
