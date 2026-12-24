import { describe, expect, it } from 'vitest';
import type { GameEvents, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn } from '../../core/terrain';
import { fireField } from './fire';
import { leadPoint, isThrowEligible, pickThrowTarget, throwAim } from './targeting';
import type { Actor } from '../../core/contract';
import { StubPlayer, TrainingDummy } from './testing/stubs';
import { COMBAT, FIRE, PLAYER } from './tuning';

const AT = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });

function world(level = makeTestLevel()) {
  const sim = new Sim(level);
  const log: [keyof GameEvents, unknown][] = [];
  sim.events.onAny((t, p) => log.push([t, p]));
  const ctx = (): SimContext => sim.context(emptyInput(), FIXED_DT);
  const fire = fireField(sim.physics);
  /** One fixed step of the Sim, then the fire registry (as a fire-using actor would call it). */
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      sim.step(emptyInput(), FIXED_DT);
      fire.update(ctx());
    }
  };
  const count = (t: keyof GameEvents) => log.filter(([k]) => k === t).length;
  return { sim, log, ctx, fire, run, count };
}

describe('fire field (shared/fire.ts)', () => {
  it('wallBlocks (optional, default off): a patch never burns THROUGH a wall; off, it burns as before; a body on its own side burns either way', () => {
    const lvl = makeTestLevel();
    lvl.solids.push({ box: { min: AT(-16.3, 3, 0), max: AT(-16.1, 7, 3) }, material: 'stone', tag: 'test wall' } as (typeof lvl.solids)[number]);
    const rows: string[] = [];
    for (const [wallBlocks, side] of [[false, 'far'], [true, 'far'], [true, 'near']] as const) {
      const w = world(lvl);
      const p = new StubPlayer({ spawn: side === 'far' ? AT(-16.9, 5) : AT(-15.6, 5) });
      w.sim.add(p);
      w.run(0.3);
      w.fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: AT(-15, 5), radius: 2.2, duration: 6, hitKind: 'enemyFire', ...(wallBlocks ? { wallBlocks } : {}) });
      const burnsNow = w.fire.burns(w.ctx(), { ...p.pos }, 'player');
      w.run(3);
      rows.push(`${wallBlocks ? 'wallBlocks' : 'default'} / ${side} side: burns() ${burnsNow}, hp ${p.hp()}`);
      if (wallBlocks && side === 'far') {
        expect(burnsNow).toBe(false);
        expect(p.hp()).toBe(PLAYER.maxHp);
      } else {
        expect(burnsNow).toBe(true);
        expect(p.hp()).toBeLessThan(PLAYER.maxHp);
      }
    }
    console.log(`[fire] ${rows.join(' · ')}`);
  });

  it('one registry per Sim; a patch lives exactly its duration and brackets it with fireZone / fireZoneEnd', () => {
    const w = world();
    expect(fireField(w.sim.physics)).toBe(w.fire);
    expect(fireField(new Sim(makeTestLevel()).physics)).not.toBe(w.fire);
    const id = w.fire.ignite(w.ctx(), { ownerId: 1, faction: 'enemy', pos: AT(-15, 5), radius: 2, duration: 1.5, hitKind: 'enemyFire' });
    expect(id).not.toBeNull();
    expect(w.count('fireZone')).toBe(1);
    expect(w.fire.views()).toMatchObject([{ id, radius: 2, duration: 1.5, faction: 'enemy' }]);
    w.run(1.4);
    expect(w.fire.views()).toHaveLength(1);
    expect(w.fire.views()[0].age).toBeCloseTo(1.4, 2);
    w.run(0.15);
    expect(w.fire.views()).toHaveLength(0);
    expect(w.log.filter(([k]) => k === 'fireZoneEnd').map(([, p]) => (p as { id: number }).id)).toEqual([id]);
  });

  it('update is idempotent per step (several fire users may call it)', () => {
    const w = world();
    w.fire.ignite(w.ctx(), { ownerId: 1, faction: 'enemy', pos: AT(-15, 5), radius: 2, duration: 5, hitKind: 'enemyFire' });
    w.sim.step(emptyInput(), FIXED_DT);
    const c = w.ctx();
    w.fire.update(c);
    w.fire.update(c);
    w.fire.update(w.ctx());
    expect(w.fire.views()[0].age).toBeCloseTo(FIXED_DT, 6);
  });

  it("hostile fire costs the player 1 pip per second after a grace; his own fire never burns him", () => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 5) });
    w.sim.add(p);
    w.run(0.5);
    w.fire.ignite(w.ctx(), { ownerId: 1, faction: 'player', pos: { ...p.pos }, radius: 3, duration: 6, hitKind: 'fire' });
    w.run(2);
    expect(p.hp()).toBe(PLAYER.maxHp);
    w.fire.clear(w.ctx());
    w.fire.ignite(w.ctx(), { ownerId: 900, faction: 'enemy', pos: { ...p.pos }, radius: 3, duration: 6, hitKind: 'enemyFire' });
    w.run(FIRE.graceFirst - 0.05);
    expect(p.hp()).toBe(PLAYER.maxHp); // the grace: time to step out of a fresh patch
    w.run(0.1);
    expect(p.hp()).toBe(PLAYER.maxHp - 1);
    w.run(2);
    expect(p.hp()).toBe(PLAYER.maxHp - 3); // ticks at ≈ 0.35, 1.35, 2.35 s
    expect(w.fire.burns(w.ctx(), p.pos, 'player')).toBe(true);
    expect(w.fire.burns(w.ctx(), p.pos, 'enemy')).toBe(false);
  });

  it('an admission gate can hold a burn tick back: it is delivered on the first step the gate opens, not an interval later', () => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 5) });
    w.sim.add(p);
    w.run(0.5);
    let open = false;
    let asked = 0;
    w.fire.ignite(w.ctx(), {
      ownerId: 900,
      faction: 'enemy',
      pos: { ...p.pos },
      radius: 3,
      duration: 6,
      hitKind: 'enemyFire',
      admit: (_c, victim) => {
        asked++;
        return victim !== p || open;
      },
    });
    w.run(FIRE.graceFirst + 0.5); // well past the grace: every step asks, every tick is held back
    expect(p.hp()).toBe(PLAYER.maxHp);
    expect(asked).toBeGreaterThan(10);
    open = true;
    w.run(2 / 60); // the gate opens: the held tick lands at once
    expect(p.hp()).toBe(PLAYER.maxHp - 1);
  });

  it("the player's fire burns enemies at FIRE.playerTick; overlapping patches do not stack; leaving resets the grace", () => {
    const w = world();
    const d = new TrainingDummy({ id: 50, pos: AT(-15, 5), hp: 100 });
    const far = new TrainingDummy({ id: 51, pos: AT(-15, 12), hp: 100 });
    w.sim.add(d);
    w.sim.add(far);
    w.run(0.2);
    for (const dx of [0, 0.5]) w.fire.ignite(w.ctx(), { ownerId: 1, faction: 'player', pos: AT(-15 + dx, 5, d.pos.y), radius: 2.5, duration: 2, hitKind: 'fire' });
    w.run(2.2);
    // ticks at ≈ 0.35, 0.85, 1.35, 1.85 s → 4 × 3 (one burn clock per body, however many patches)
    expect(100 - d.hp()).toBe(4 * FIRE.playerTick.damage);
    expect(far.hp()).toBe(100);
    expect(w.fire.views()).toHaveLength(0);
    expect(w.count('fireZoneEnd')).toBe(2);
  });

  it('fire never lights on water, and coverage reports the burning share of a floor', () => {
    const w = world();
    let wet: Vec3 | null = null;
    for (let x = -60; x <= 60 && !wet; x += 1)
      for (let z = -20; z <= 160 && !wet; z += 1) {
        const q = w.sim.physics.waterAt(x, z);
        if (q && q.depth > 0.2) wet = { x, y: q.surfaceY - q.depth, z };
      }
    expect(wet, 'the test range has water').not.toBeNull();
    expect(w.fire.ignite(w.ctx(), { ownerId: 1, faction: 'enemy', pos: wet!, radius: 3, duration: 4, hitKind: 'enemyFire' })).toBeNull();
    expect(w.count('fireZone')).toBe(0);
    w.fire.ignite(w.ctx(), { ownerId: 1, faction: 'enemy', pos: AT(-15, 5), radius: 3, duration: 4, hitKind: 'enemyFire' });
    const cov = w.fire.coverage({ x0: -20, z0: 0, x1: -10, z1: 10 }, 'enemy');
    expect(cov).toBeGreaterThan(0.22);
    expect(cov).toBeLessThan(0.34); // π·3² / 100 ≈ 0.28
    expect(w.fire.coverage({ x0: -20, z0: 0, x1: -10, z1: 10 }, 'player')).toBe(0);
  });
});

describe('auto-target for throws (targeting.ts)', () => {
  const view = (yaw: number) => ({ cameraPos: AT(-15, -4, 2), aimDir: { x: Math.sin(yaw), y: -0.2, z: Math.cos(yaw) } });
  it('an enemy that has NOT noticed the player is auto-targeted only when the crosshair is on it (distraction throws fly where aimed)', () => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const guard = new TrainingDummy({ id: 60, pos: AT(-19, 12) }); // ≈ 18° left of straight ahead, 12.6 m
    let aw = 'unaware';
    (guard as unknown as { awareness: () => string }).awareness = () => aw;
    for (const a of [p, guard]) w.sim.add(a);
    w.run(0.3);
    const origin = p.motor.center();
    const at = (yaw: number) => ({ cameraPos: origin, aimDir: { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) } });
    expect(pickThrowTarget(w.ctx(), p, origin, at(0))).toBeNull(); // aiming past him: free aim
    aw = 'suspicious';
    expect(pickThrowTarget(w.ctx(), p, origin, at(0))).toBeNull();
    const onHim = Math.atan2(guard.pos.x - origin.x, guard.pos.z - origin.z);
    aw = 'unaware';
    expect(pickThrowTarget(w.ctx(), p, origin, at(onHim))?.id).toBe(60); // crosshair on him: the deliberate stealth shot
    expect(pickThrowTarget(w.ctx(), p, origin, at(onHim + ((COMBAT.throwAutoUnawareDeg + 3) * Math.PI) / 180))).toBeNull();
    aw = 'alert';
    expect(pickThrowTarget(w.ctx(), p, origin, at(0))?.id).toBe(60); // once he has noticed: the full cone
    aw = 'searching';
    expect(pickThrowTarget(w.ctx(), p, origin, at(0))?.id).toBe(60);
  });
  it('AIM first: the enemy on the aim ray beats a nearer one outside the cone; an empty cone falls back to the NEAREST on screen; never one behind; sticky inside a tier', () => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const far = new TrainingDummy({ id: 50, pos: AT(-15, 14) }); // dead ahead, 14 m
    const side = new TrainingDummy({ id: 51, pos: AT(-10, 5) }); // 45° right, 7.1 m: nearer, but off the aim
    const behind = new TrainingDummy({ id: 52, pos: AT(-15, -3) });
    const out = new TrainingDummy({ id: 53, pos: AT(-15, COMBAT.throwAutoRange + 4) });
    for (const a of [p, far, side, behind, out]) w.sim.add(a);
    w.run(0.3);
    const origin = p.motor.center();
    const at = (deg: number) => ({ cameraPos: origin, aimDir: { x: Math.sin((deg * Math.PI) / 180), y: 0, z: Math.cos((deg * Math.PI) / 180) } });
    const pick = (deg: number, prev: Actor | null = null, range?: number) => pickThrowTarget(w.ctx(), p, origin, at(deg), prev, range)?.id ?? null;
    // tier 1: aimed at the far one — it beats the nearer enemy that is outside the aim cone, with or without a previous pick
    expect(pick(0)).toBe(50);
    expect(pick(0, side)).toBe(50); // a new AIM candidate replaces a NEAREST pick at once
    expect(pick(45)).toBe(51);
    // a margin of error: a few degrees off still locks (9° + 1.2 m at 14 m ≈ 13.9°), well off does not
    expect(pick(10)).toBe(50);
    // tier 2: looking between them (22°) nobody is in the aim cone → the NEAREST valid enemy on screen
    expect(pick(22)).toBe(51);
    // never one behind the camera; facing back it is the only one
    expect(pick(180)).toBe(52);
    expect(pick(22, behind)).toBe(51);
    // range: the one past throwAutoRange only counts for a weapon that reaches it (Fire passes its own range)
    far.pos = AT(-15, 60);
    expect(pick(0)).toBe(51);
    expect(pick(0, null, COMBAT.throwAutoRange + 6)).toBe(53);
    // sticky inside tier 2: a rival only slightly nearer does not take the pick; a clearly nearer one does
    far.pos = AT(-15, 8.5);
    expect(pick(22)).toBe(51);
    expect(pick(22, far)).toBe(50);
    side.pos = AT(-12, 4); // 5 m: below 0.75 × 8.5
    expect(pick(22, far)).toBe(51);
    // nobody valid → null → throwAim falls back to the aim ray
    far.pos = AT(-15, 60);
    side.pos = AT(40, 5);
    expect(pick(0)).toBeNull();
    const d = throwAim(w.ctx(), origin, at(0), null, null);
    expect(d.z).toBeGreaterThan(0.9);
  });

  it('AIM is strictly angle-first, the range has no float edge, and NEAREST only counts enemies the camera frames', () => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const a = new TrainingDummy({ id: 50, pos: AT(-15, 19) });
    const b = new TrainingDummy({ id: 51, pos: AT(-15, 5) });
    for (const x of [p, a, b]) w.sim.add(x);
    w.run(0.3);
    const origin = p.motor.center();
    a.pos.y = b.pos.y = p.pos.y;
    // b is 10° off the ray at 5 m, a 2° off it at 19 m (neither stands in the other's line): the angle decides, not the distance
    b.pos.x = -15 - 5 * Math.tan((10 * Math.PI) / 180);
    a.pos.x = -15 + 19 * Math.tan((2 * Math.PI) / 180);
    const ahead = { cameraPos: origin, aimDir: { x: 0, y: 0, z: 1 } };
    expect(pickThrowTarget(w.ctx(), p, origin, ahead)?.id).toBe(50);
    a.pos.x = -15;
    // a target at exactly the range, a few degrees off: in (no floating-point edge)
    b.pos = AT(40, 5, p.pos.y);
    const deg3 = (3 * Math.PI) / 180;
    const chestUp = a.bounds().min.y + (a.bounds().max.y - a.bounds().min.y) * 0.6 - origin.y;
    const flat = Math.sqrt(COMBAT.throwAutoRange ** 2 - chestUp ** 2);
    a.pos = { x: origin.x + flat * Math.sin(deg3), y: p.pos.y, z: origin.z + flat * Math.cos(deg3) };
    expect(pickThrowTarget(w.ctx(), p, origin, ahead)?.id).toBe(50);
    // an over-the-shoulder camera: the nearer enemy is 54° off the camera's centre (the HUD could not mark it), the
    // farther one is framed — NEAREST takes the framed one
    p.pos.x = -20;
    p.pos.z = 0;
    const o2 = p.motor.center();
    a.pos = AT(-12.81, 3.51, p.pos.y);
    b.pos = AT(-24.09, 8.02, p.pos.y);
    const shoulder = { cameraPos: { x: -20.45, y: o2.y + 0.4, z: -2 }, aimDir: { x: 0, y: 0, z: 1 } };
    expect(pickThrowTarget(w.ctx(), p, o2, shoulder)?.id).toBe(51);
    // steep pitch: an enemy ahead of the player but far above the frame is not NEAREST-eligible
    const down = { cameraPos: { x: -20, y: o2.y + 6, z: -1 }, aimDir: { x: 0, y: -0.94, z: 0.342 } }; // looking 70° down
    b.pos = AT(40, 5, p.pos.y);
    a.pos = AT(-20, 14, p.pos.y);
    expect(pickThrowTarget(w.ctx(), p, o2, down)).toBeNull();
  });

  it('the pick is the AIM, not the first contact (combat previews the trajectories); ON SCREEN follows the real projection when the view gives it, in both tiers', () => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-20, 0) });
    const back = new TrainingDummy({ id: 50, pos: AT(-20, 12) }); // dead ahead, 12 m
    const front = new TrainingDummy({ id: 51, pos: AT(-19.4, 6) }); // 0.6 m off the line at 6 m
    for (const a of [p, back, front]) w.sim.add(a);
    w.run(0.3);
    p.pos.x = -20;
    p.pos.z = 0;
    back.pos.y = front.pos.y = p.pos.y;
    const origin = p.motor.center();
    const ahead = { cameraPos: origin, aimDir: { x: 0, y: 0, z: 1 } };
    // the one on the crosshair is the pick; whether a fat bolt would clip the nearer body is the caller's preview to say
    expect(pickThrowTarget(w.ctx(), p, origin, ahead)?.id).toBe(50);
    // isThrowEligible: a candidate in either tier, sight line not required; never an oblivious enemy off the crosshair,
    // never anyone off screen or out of range
    expect(isThrowEligible(w.ctx(), p, origin, ahead, back)).toBe(true);
    expect(isThrowEligible(w.ctx(), p, origin, ahead, front)).toBe(true);
    expect(isThrowEligible(w.ctx(), p, origin, ahead, p)).toBe(false);
    front.pos = AT(-19.6, 1.1, p.pos.y); // beside the player, ≈ 20° off the aim ray
    const unaware = new TrainingDummy({ id: 52, pos: AT(-19.6, 1.1), awareness: 'unaware' });
    w.sim.add(unaware);
    unaware.pos.y = p.pos.y;
    expect(isThrowEligible(w.ctx(), p, origin, ahead, front)).toBe(true); // alert: in the cone at that distance, or tier 2
    expect(isThrowEligible(w.ctx(), p, origin, ahead, unaware)).toBe(false); // has not noticed him and is off the crosshair
    expect(isThrowEligible(w.ctx(), p, origin, { cameraPos: origin, aimDir: { x: 0, y: 0, z: -1 } }, back)).toBe(false); // behind the camera
    expect(isThrowEligible(w.ctx(), p, origin, ahead, back, 10)).toBe(false); // out of range
    unaware.pos = AT(60, 60, p.pos.y);
    front.pos = AT(-19.4, 6, p.pos.y);
    // ON SCREEN by the real projection: the same layout at three window shapes (camera 3 m behind, looking +Z, 60° FOV)
    const cam = { x: -20, y: origin.y + 0.4, z: -3 };
    const view = (aspect: number) => ({ cameraPos: cam, aimDir: { x: 0, y: 0, z: 1 }, fovY: Math.PI / 3, aspect });
    back.pos = AT(40, 5, p.pos.y);
    front.pos = AT(-13.48, 3.3, p.pos.y); // 46° off the camera's centre: outside a 4:3 window (42.7°), inside 16:9 (50.9°)
    expect(pickThrowTarget(w.ctx(), p, origin, view(4 / 3))).toBeNull();
    expect(pickThrowTarget(w.ctx(), p, origin, view(16 / 9))?.id).toBe(51);
    front.pos = AT(-9.27, 6, p.pos.y); // 50° off: inside 16:9 and 21:9 (58.3°), outside 4:3
    expect(pickThrowTarget(w.ctx(), p, origin, view(21 / 9))?.id).toBe(51);
    expect(pickThrowTarget(w.ctx(), p, origin, view(4 / 3))).toBeNull();
    // with no projection on the view: the 16:9 constants
    expect(pickThrowTarget(w.ctx(), p, origin, { cameraPos: cam, aimDir: { x: 0, y: 0, z: 1 } })?.id).toBe(51);
    // the AIM tier is gated too: a PORTRAIT window (9:16) cuts off a target 22° off-centre that the aim cone would take
    front.pos = AT(-20 + 3 * Math.tan((22 * Math.PI) / 180), 0, p.pos.y); // 3 m in front of the camera, 22° to the side: inside the aim cone at that distance (25°)
    const fwd = { x: 0, y: 0, z: 1 };
    const wide = { cameraPos: cam, aimDir: fwd, fovY: Math.PI / 3, aspect: 16 / 9 };
    const portrait = { cameraPos: cam, aimDir: fwd, fovY: Math.PI / 3, aspect: 9 / 16 }; // horizontal bound 21.3°
    expect(pickThrowTarget(w.ctx(), p, origin, wide)?.id).toBe(51);
    expect(pickThrowTarget(w.ctx(), p, origin, portrait)).toBeNull();
  });

  it('an enemy behind a wall is skipped, in both tiers', () => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const hidden = new TrainingDummy({ id: 50, pos: AT(-47, 74) }); // beyond the shaft wall (x −45…−44)
    const open = new TrainingDummy({ id: 51, pos: AT(-42.5, 84) });
    for (const a of [p, hidden, open]) w.sim.add(a);
    w.run(0.3);
    p.pos.x = -42.5;
    p.pos.z = 74;
    hidden.pos.y = open.pos.y = p.pos.y;
    const origin = p.motor.center();
    const west = { cameraPos: origin, aimDir: { x: -1, y: 0, z: 0 } };
    expect(w.sim.physics.lineOfSight(origin, { x: -47, y: origin.y, z: 74 })).toBe(false);
    expect(pickThrowTarget(w.ctx(), p, origin, west)).toBeNull(); // aimed straight at him through the wall; `open` is 90° off: outside the screen cone
    const north = { cameraPos: origin, aimDir: { x: -0.7, y: 0, z: 0.714 } }; // 44° west of north: both on screen (the hidden one 46° off, nearer; the open one 44° off)
    expect(pickThrowTarget(w.ctx(), p, origin, north)?.id).toBe(51);
  });

  it('leads a moving target (capped) and a lock-on target overrides the auto-target', () => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 0) });
    const a = new TrainingDummy({ id: 50, pos: AT(-15, 12) });
    const b = new TrainingDummy({ id: 51, pos: AT(-12, 6) });
    for (const x of [p, a, b]) w.sim.add(x);
    w.run(0.3);
    const origin = p.motor.center();
    a.vel = { x: 4, y: 0, z: 0 };
    const lp = leadPoint(origin, a);
    const t = Math.hypot(lp.x - origin.x, lp.y - origin.y, lp.z - origin.z) / COMBAT.shurikenSpeed;
    expect(lp.x - a.pos.x).toBeCloseTo(4 * t, 2);
    a.vel = { x: 30, y: 0, z: 0 };
    expect(leadPoint(origin, a).x - a.pos.x).toBeLessThan(COMBAT.throwLeadSpeedCap * 0.4);
    a.vel = { x: 0, y: 0, z: 0 };
    const toA = throwAim(w.ctx(), origin, view(0), a, b);
    expect(Math.abs(toA.x)).toBeLessThan(0.02); // the lock (a, dead ahead) wins over the auto pick (b)
    const toB = throwAim(w.ctx(), origin, view(0), null, b);
    expect(toB.x).toBeGreaterThan(0.3);
  });
});

import { armourMul, launchOf } from './damage';
import { HEAVY, STROKES } from './tuning';
describe('strokes: pierce / launch helpers and the numbers the design leans on', () => {
  const base = { attackerId: 1, kind: 'swipe', damage: 10, heavy: false, pos: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 }, knockback: { x: 0, y: 0, z: 0 } } as never as import('../../core/contract').HitInfo;
  it('a piercing hit ignores an armour reduction but keeps an exposure bonus', () => {
    expect(armourMul(base, 0.6)).toBe(0.6);
    expect(armourMul({ ...base, pierce: true } as never, 0.6)).toBe(1);
    expect(armourMul({ ...base, pierce: true } as never, 1.5)).toBe(1.5);
    expect(launchOf(base)).toBe(0);
    expect(launchOf({ ...base, launch: 9.5 } as never)).toBe(9.5);
  });
  it('two heavies, or light-light-launcher, break a fresh heavy samurai; one heavy does not', () => {
    expect(STROKES.heavy.poise).toBeLessThan(HEAVY.poise);
    expect(2 * STROKES.heavy.poise).toBeGreaterThanOrEqual(HEAVY.poise);
    expect(8 + 8 + STROKES.launcher.poise).toBeGreaterThanOrEqual(HEAVY.poise);
  });
});

describe('fire field: the optional per-patch grace and low fire (hurtHeight) — absent, every patch behaves as before', () => {
  const patchAt = (w: ReturnType<typeof world>, p: StubPlayer, extra: { grace?: number; hurtHeight?: number }) =>
    w.fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: { ...p.pos }, radius: 1.5, duration: 5, hitKind: 'enemyFire', ...extra });
  const firstTick = (extra: { grace?: number; hurtHeight?: number }, lift = 0): number => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 5) });
    w.sim.add(p);
    w.run(0.1);
    const ground = p.pos.y;
    patchAt(w, p, extra);
    const t0 = w.sim.time;
    let at = -1;
    w.sim.events.on('hit', (e) => {
      if (at < 0 && e.targetId === p.id) at = w.sim.time - t0;
    });
    for (let i = 0; i < 120 && at < 0; i++) {
      if (lift) Object.assign(p.pos, { y: ground + lift });
      w.sim.step(emptyInput(), FIXED_DT);
      if (lift) Object.assign(p.pos, { y: ground + lift });
      w.fire.update(w.ctx());
    }
    return at;
  };
  it('grace absent: the first tick after FIRE.graceFirst; grace 0.5: after 0.5 s; the fireZone event and the view carry dangerStart only when set', () => {
    const a = firstTick({});
    const b = firstTick({ grace: 0.5 });
    expect(a).toBeGreaterThanOrEqual(FIRE.graceFirst - 1e-6);
    expect(a).toBeLessThan(FIRE.graceFirst + 0.04);
    expect(b).toBeGreaterThanOrEqual(0.5 - 1e-6);
    expect(b).toBeLessThan(0.54);
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 5) });
    w.sim.add(p);
    const evs: GameEvents['fireZone'][] = [];
    w.sim.events.on('fireZone', (e) => evs.push(e));
    patchAt(w, p, {});
    patchAt(w, p, { grace: 0.5, hurtHeight: 0.6 });
    expect('dangerStart' in evs[0] || 'hurtHeight' in evs[0]).toBe(false);
    expect(evs[1].dangerStart).toBe(0.5);
    expect(evs[1].hurtHeight).toBe(0.6);
    const v = w.fire.views();
    expect('dangerStart' in v[0] || 'hurtHeight' in v[0]).toBe(false);
    expect(v[1].hurtHeight).toBe(0.6);
  });
  it('a fresh `grace` patch never burns inside its own warning, even a body that was already burning in an older patch (Sol, #394)', () => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 5) });
    w.sim.add(p);
    w.run(0.1);
    const old = patchAt(w, p, {})!;
    w.run(1.0); // he is burning: his own timer is running and a tick is due again soon
    expect(p.hp()).toBeLessThan(PLAYER.maxHp);
    w.fire.quench(w.ctx(), old);
    patchAt(w, p, { grace: 0.5 });
    const t0 = w.sim.time;
    const hp0 = p.hp();
    let at = -1;
    w.sim.events.on('hit', (e) => {
      if (at < 0 && e.targetId === p.id) at = w.sim.time - t0;
    });
    w.run(0.45);
    expect(p.hp()).toBe(hp0); // nothing inside the fresh patch's 0.5 s warning
    w.run(2.0);
    expect(at).toBeGreaterThanOrEqual(0.5 - 1e-6); // and it does burn once lit
    expect(p.hp()).toBeLessThan(hp0);
  });
  it('low fire on the GROUND is measured from the terrain: a body standing on a 1 m platform over it does not burn; beside the platform, on the ground, it does (Sol, #394)', () => {
    const lvl = makeTestLevel();
    const probe = world(lvl);
    const g = probe.sim.physics.terrainHeight(-15, 5);
    lvl.solids.push({ box: { min: AT(-15.6, 4.4, g - 0.2), max: AT(-14.4, 5.6, g + 1) }, material: 'stone', tag: 'test platform' } as (typeof lvl.solids)[number]);
    const burnsIn3s = (spawn: Vec3, expectY: number): boolean => {
      const w = world(lvl);
      const p = new StubPlayer({ spawn });
      w.sim.add(p);
      w.run(0.3);
      expect(p.pos.y).toBeCloseTo(expectY, 1);
      w.fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: AT(-15, 5, g), radius: 2.5, duration: 6, hitKind: 'enemyFire', hurtHeight: 0.6 });
      const hp0 = p.hp();
      w.run(3);
      return p.hp() < hp0;
    };
    expect(burnsIn3s(AT(-15, 5, g + 1.02), g + 1)).toBe(false); // on the platform, 1 m over the fire
    expect(burnsIn3s(AT(-13.4, 5, g), g)).toBe(true); // on the ground in the same patch
  });
  it('low fire is TERRAIN ONLY: a `hurtHeight` patch ignited 3 m up (as on a top) burns nobody at that height, and nobody on the ground under it', () => {
    const burnsAt = (lift: number): boolean => {
      const w = world();
      const p = new StubPlayer({ spawn: AT(-15, 5) });
      w.sim.add(p);
      w.run(0.1);
      const ground = p.pos.y;
      w.fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: { ...p.pos, y: ground + 3 }, radius: 1.5, duration: 5, hitKind: 'enemyFire', hurtHeight: 0.6 });
      const hp0 = p.hp();
      for (let i = 0; i < 120; i++) {
        Object.assign(p.pos, { y: ground + lift });
        w.sim.step(emptyInput(), FIXED_DT);
        Object.assign(p.pos, { y: ground + lift });
        w.fire.update(w.ctx());
      }
      return p.hp() < hp0;
    };
    expect([burnsAt(3), burnsAt(0)]).toEqual([false, false]);
  });
  it('the warning is SIM TIME from ignition: ignite() before update() in the same step does not light a frame early (Sol, #394 round 2)', () => {
    for (const grace of [0.5, 0.2]) {
      const w = world();
      const p = new StubPlayer({ spawn: AT(-15, 5) });
      w.sim.add(p);
      w.run(0.1);
      let at = -1;
      let t0 = 0;
      w.sim.events.on('hit', (e) => {
        if (at < 0 && e.targetId === p.id) at = w.sim.time - t0;
      });
      for (let i = 0; i < 120 && at < 0; i++) {
        w.sim.step(emptyInput(), FIXED_DT);
        if (i === 0) {
          t0 = w.sim.time;
          patchAt(w, p, { grace }); // ignited in this step, BEFORE this step's update
        }
        w.fire.update(w.ctx());
      }
      // a body in it from its ignition: the first tick AS IT LIGHTS: never before `grace`, and no later than one step after
      expect(at).toBeGreaterThanOrEqual(grace - 1e-6);
      expect(at).toBeLessThan(grace + FIXED_DT + 1e-6);
    }
  });
  it('a body that walks into a patch still WARNING is not ticked before it lights, nor sooner than FIRE.graceFirst after he entered', () => {
    const w = world();
    const p = new StubPlayer({ spawn: AT(-15, 5) });
    w.sim.add(p);
    w.run(0.1);
    const home = { ...p.pos };
    Object.assign(p.pos, { x: home.x + 6 }); // away
    w.fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: home, radius: 1.5, duration: 5, hitKind: 'enemyFire', grace: 0.5 });
    const t0 = w.sim.time;
    let at = -1;
    w.sim.events.on('hit', (e) => {
      if (at < 0 && e.targetId === p.id) at = w.sim.time - t0;
    });
    let entered = -1;
    for (let i = 0; i < 180 && at < 0; i++) {
      const away = w.sim.time - t0 < 0.4 - 1e-9;
      Object.assign(p.pos, away ? { x: home.x + 6 } : { x: home.x });
      w.sim.step(emptyInput(), FIXED_DT);
      Object.assign(p.pos, away ? { x: home.x + 6 } : { x: home.x });
      if (!away && entered < 0) entered = w.sim.time - t0;
      w.fire.update(w.ctx());
    }
    expect(entered).toBeGreaterThan(0.39);
    expect(at).toBeGreaterThanOrEqual(entered + FIRE.graceFirst - FIXED_DT - 1e-6);
    expect(at).toBeGreaterThanOrEqual(0.5 - 1e-6);
  });
  describe('Sol, #394 round 3: each `grace` patch keeps its own clock and its own list of who is inside', () => {
    /** a world with the player settled at `home`; `hits` = seconds after `t0()` of every hit he takes */
    const setup = () => {
      const w = world();
      const p = new StubPlayer({ spawn: AT(-15, 5) });
      w.sim.add(p);
      w.run(0.1);
      const home = { ...p.pos };
      let t0 = 0;
      const hits: number[] = [];
      w.sim.events.on('hit', (e) => {
        if (e.targetId === p.id) hits.push(w.sim.time - t0);
      });
      const light = (grace: number, duration = 5) => {
        t0 = w.sim.time;
        return w.fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: home, radius: 1.5, duration, hitKind: 'enemyFire', grace })!;
      };
      /** one step with the player held `away` (6 m off) or at home; the field updated after the step */
      const step = (away = false) => {
        Object.assign(p.pos, { x: home.x + (away ? 6 : 0) });
        w.sim.step(emptyInput(), FIXED_DT);
        Object.assign(p.pos, { x: home.x + (away ? 6 : 0) });
        w.fire.update(w.ctx());
      };
      return { w, p, home, hits, light, step, t0: () => t0 };
    };
    it('a body OUTSIDE at ignition that enters on the next step is not ticked as it lights: FIRE.graceFirst after its entry (grace 0.2 → ≥ 0.35 after entering)', () => {
      const s = setup();
      Object.assign(s.p.pos, { x: s.home.x + 6 });
      s.light(0.2);
      s.step(true); // still outside on the ignition's first step
      for (let i = 0; i < 60 && !s.hits.length; i++) s.step();
      const entered = 2 * FIXED_DT; // the first step he is found inside
      expect(s.hits[0]).toBeGreaterThanOrEqual(entered + FIRE.graceFirst - 1e-6);
      expect(s.hits[0]).toBeLessThan(entered + FIRE.graceFirst + FIXED_DT + 1e-6);
    });
    it('a body PRESENT at ignition with a one-step warning is ticked on the next step, even when the field had already updated on the ignition step', () => {
      const s = setup();
      s.step(); // this step's update has run
      s.light(FIXED_DT); // lit AFTER it, the body standing in it
      for (let i = 0; i < 30 && !s.hits.length; i++) s.step();
      expect(s.hits[0]).toBeGreaterThanOrEqual(FIXED_DT - 1e-6);
      expect(s.hits[0]).toBeLessThan(2 * FIXED_DT + 1e-6);
    });
    it('overlapping warnings of 0.5 s and 0.2 s, the body in both from their ignition: the first hit comes at 0.2 s (one patch\'s warning never delays another\'s)', () => {
      const s = setup();
      s.light(0.5);
      s.light(0.2);
      for (let i = 0; i < 60 && !s.hits.length; i++) s.step();
      expect(s.hits[0]).toBeGreaterThanOrEqual(0.2 - 1e-6);
      expect(s.hits[0]).toBeLessThan(0.2 + FIXED_DT + 1e-6);
    });
    it('the view\'s age of a `grace` patch is sim time since ignition (never a step ahead), so the view says "warning" exactly while damage does', () => {
      const s = setup();
      s.w.sim.step(emptyInput(), FIXED_DT);
      const id = s.light(0.19); // lit BEFORE this step's update
      s.w.fire.update(s.w.ctx());
      for (let i = 0; i < 20; i++) {
        const v = s.w.fire.views().find((x) => x.id === id)!;
        expect(v.age).toBeCloseTo(s.w.sim.time - s.t0(), 9);
        if (v.age < 0.19 - 1e-9) expect(s.hits.length).toBe(0); // the view says warning: nothing has burned
        s.step();
      }
      expect(s.hits[0]).toBeGreaterThanOrEqual(0.19 - 1e-6);
    });
    it('a patch with a 0.2 s warning and ONE step of lit time ticks the body in it once before it expires', () => {
      const s = setup();
      s.light(0.2, 0.2 + FIXED_DT);
      for (let i = 0; i < 40; i++) s.step();
      expect(s.hits.length).toBe(1);
      expect(s.hits[0]).toBeGreaterThanOrEqual(0.2 - 1e-6);
      expect(s.w.fire.views().length).toBe(0);
    });
  });
  describe('Sol, #394 round 4: the whole matrix: (plain / grace / both, in both orders) × (in it at ignition / enters in the ignition\'s own step / enters later)', () => {
    const GRACE = 0.2;
    const LATER = 6; // steps away before he enters
    type Kind = 'plain' | 'grace' | 'plain+grace' | 'grace+plain';
    type Presence = 'ignition' | 'sameStep' | 'later';
    /** the first hit, in seconds after the ignition; the patches are lit BEFORE the first step's field update */
    const firstHit = (kind: Kind, presence: Presence, graceDuration = 5): number => {
      const w = world();
      const p = new StubPlayer({ spawn: AT(-15, 5) });
      w.sim.add(p);
      w.run(0.1);
      const home = { ...p.pos };
      const place = (away: boolean) => Object.assign(p.pos, { x: home.x + (away ? 6 : 0) });
      let t0 = 0;
      let at = -1;
      w.sim.events.on('hit', (e) => {
        if (at < 0 && e.targetId === p.id) at = w.sim.time - t0;
      });
      const spec = { ownerId: 999, faction: 'enemy' as const, pos: home, radius: 1.5, hitKind: 'enemyFire' as const };
      const light = (k: 'plain' | 'grace') =>
        w.fire.ignite(w.ctx(), k === 'plain' ? { ...spec, duration: 5 } : { ...spec, duration: graceDuration, grace: GRACE });
      place(presence !== 'ignition');
      w.sim.step(emptyInput(), FIXED_DT);
      place(presence !== 'ignition');
      t0 = w.sim.time;
      for (const k of kind.split('+') as ('plain' | 'grace')[]) light(k);
      if (presence === 'sameStep') place(false); // crosses the edge after the ignition, before this step's update
      w.fire.update(w.ctx());
      for (let i = 1; i < 120 && at < 0; i++) {
        const away = presence === 'later' && i < LATER;
        place(away);
        w.sim.step(emptyInput(), FIXED_DT);
        place(away);
        w.fire.update(w.ctx());
      }
      return at;
    };
    const entry = (presence: Presence) => (presence === 'later' ? LATER * FIXED_DT : 0);
    const expected = (kind: Kind, presence: Presence): number => {
      const afterEntry = entry(presence) + FIRE.graceFirst; // a plain patch, or a grace patch for a body not in it at ignition
      if (kind === 'plain') return afterEntry;
      return presence === 'ignition' ? GRACE : Math.max(GRACE, afterEntry);
    };
    for (const kind of ['plain', 'grace', 'plain+grace', 'grace+plain'] as Kind[])
      for (const presence of ['ignition', 'sameStep', 'later'] as Presence[])
        it(`${kind}, ${presence}: the first hit ${expected(kind, presence).toFixed(3)} s after the ignition`, () => {
          const at = firstHit(kind, presence);
          expect(at).toBeGreaterThanOrEqual(expected(kind, presence) - 1e-6);
          expect(at).toBeLessThan(expected(kind, presence) + FIXED_DT + 1e-6);
        });
    it('a 0.2 s warning with ONE lit step, overlapping plain fire lit with it under a standing body, still gets its hit (either order)', () => {
      for (const kind of ['plain+grace', 'grace+plain'] as Kind[]) {
        const at = firstHit(kind, 'ignition', GRACE + FIXED_DT);
        expect(at).toBeGreaterThanOrEqual(GRACE - 1e-6);
        expect(at).toBeLessThan(GRACE + FIXED_DT + 1e-6);
      }
    });
    it('stepping from a warning-only area into overlapping PLAIN fire does not burn on entry: FIRE.graceFirst after entering the plain fire', () => {
      const w = world();
      const p = new StubPlayer({ spawn: AT(-15, 5) });
      w.sim.add(p);
      w.run(0.1);
      const home = { ...p.pos };
      const hits: number[] = [];
      const t0 = w.sim.time;
      w.sim.events.on('hit', (e) => {
        if (e.targetId === p.id) hits.push(w.sim.time - t0);
      });
      // a wide patch still warning for 3 s under him; a small plain patch 2.5 m to the side, inside the wide one
      w.fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: home, radius: 5, duration: 6, hitKind: 'enemyFire', grace: 3 });
      w.fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: { ...home, x: home.x + 2.5 }, radius: 1, duration: 6, hitKind: 'enemyFire' });
      let entered = -1;
      for (let i = 0; i < 90 && !hits.length; i++) {
        const inPlain = i >= 12;
        Object.assign(p.pos, { x: home.x + (inPlain ? 2.5 : 0) });
        w.sim.step(emptyInput(), FIXED_DT);
        Object.assign(p.pos, { x: home.x + (inPlain ? 2.5 : 0) });
        if (inPlain && entered < 0) entered = w.sim.time - t0;
        w.fire.update(w.ctx());
      }
      expect(hits[0]).toBeGreaterThanOrEqual(entered + FIRE.graceFirst - 1e-6);
      expect(hits[0]).toBeLessThan(entered + FIRE.graceFirst + FIXED_DT + 1e-6);
    });
  });
  it('hurtHeight absent: feet 1.0 m over the patch still burn (the FIRE.height slab); hurtHeight 0.6: feet 0.5 m over burn, 1.0 m over do not', () => {
    expect(firstTick({}, 1.0)).toBeGreaterThanOrEqual(0);
    expect(firstTick({ hurtHeight: 0.6 }, 0.5)).toBeGreaterThanOrEqual(0);
    expect(firstTick({ hurtHeight: 0.6 }, 1.0)).toBe(-1);
  });

  it('deck lip: a body 0.1 m past the deck edge inside the patch circle is not burned; 0.1 m inside is; in the air over the deck up to FIRE.height still burns', () => {
    const DECK_Y = 20;
    const base = makeTestLevel();
    const level = {
      ...base,
      solids: [{ id: 1, material: 'wood' as const, box: { min: { x: -5, y: DECK_Y - 1, z: -5 }, max: { x: 5, y: DECK_Y, z: 5 } }, climbable: false }],
    };
    const probe = (px: number, py: number) => {
      const w = world(level);
      const p = new StubPlayer({ spawn: { x: px, y: py, z: 0 } });
      w.sim.add(p);
      let hit = false;
      w.sim.events.on('hit', (e) => { if (e.targetId === p.id) hit = true; });
      w.fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: { x: 4.2, y: DECK_Y, z: 0 }, radius: 1.5, duration: 4, hitKind: 'enemyFire' });
      for (let i = 0; i < 40 && !hit; i++) {
        Object.assign(p.pos, { x: px, y: py, z: 0 });
        w.sim.step(emptyInput(), FIXED_DT);
        w.fire.update(w.ctx());
      }
      return hit;
    };
    expect(probe(5.1, DECK_Y - 0.1), '0.1 m past lip, 0.1 m below floor: NOT burned').toBe(false);
    expect(probe(4.9, DECK_Y), '0.1 m inside deck lip: burned').toBe(true);
    expect(probe(4.5, DECK_Y + FIRE.height - 0.1), 'in the air over patch own floor up to FIRE.height: still burned').toBe(true);
  });

  it('flat ground and 30-degree slope: every sampled point inside the patch circle burns identically to cylinder (no regression on terrain)', () => {
    const slope = Math.tan((30 * Math.PI) / 180);
    const base = makeTestLevel();
    for (const [name, fn] of [['flat', () => 0], ['30-deg slope', (x: number) => x * slope]] as [string, (x: number) => number][]) {
      const level = { ...base, terrain: terrainFromFn(-20, -20, 40, 40, 2, (x: number) => fn(x)), solids: [] };
      const pts: string[] = [];
      for (const dx of [-1.0, -0.5, 0, 0.5, 1.0]) {
        const py = fn(dx);
        const w = world(level);
        const p = new StubPlayer({ spawn: { x: dx, y: py, z: 0 } });
        w.sim.add(p);
        let hit = false;
        w.sim.events.on('hit', (e) => { if (e.targetId === p.id) hit = true; });
        w.fire.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: { x: 0, y: 0, z: 0 }, radius: 1.2, duration: 4, hitKind: 'enemyFire' });
        for (let i = 0; i < 40 && !hit; i++) {
          Object.assign(p.pos, { x: dx, y: py, z: 0 });
          w.sim.step(emptyInput(), FIXED_DT);
          w.fire.update(w.ctx());
        }
        const inSlab = py >= -FIRE.below && py <= FIRE.height;
        expect(hit, `${name} dx=${dx} (y=${py.toFixed(2)})`).toBe(inSlab);
        pts.push(`${dx}:${hit ? 'Y' : 'N'}`);
      }
      console.log(`[fire] ${name} circle table: ${pts.join(' ')}`);
    }
  });
});
