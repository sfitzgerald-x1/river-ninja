// Seam-level combat tests run against BOTH players: the StubPlayer reference and the real parkour Player
// (src/mechanics/player — imported here, in a test only; combat code never imports player/**). Pure combat-logic
// tests stay on the stub in combat.test.ts.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { angleDiff, box3 } from '../../core/math';
import { createPlayer } from '../player';
import { makeHit } from '../shared/damage';
import type { PlayerActor, PlayerOptions } from '../shared/player';
import { chestOf, yawToward } from '../shared/targeting';
import { StubPlayer } from '../shared/testing/stubs';
import { COMBAT, MOVE } from '../shared/tuning';
import { STRIKE_PROGRESS } from './playerCombat';
import { AT, dummy, makeArena, stepAt } from './testing';

const PLAYERS: [string, (o: PlayerOptions) => PlayerActor][] = [
  ['stub', (o) => new StubPlayer(o)],
  ['real', (o) => createPlayer(o)],
];

describe.each(PLAYERS)('combat seam with the %s player', (name, make) => {
  const real = name === 'real';

  it('combo: three presses chain 0,1,2 and apply every swipe damage', () => {
    const w = makeArena(make, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { hp: 200 })]);
    w.settle();
    w.clear();
    for (let k = 0; k < 3; k++) {
      w.tap('attack');
      w.step(emptyInput(), stepAt(COMBAT.comboChainFrom) - 1);
    }
    w.step(emptyInput(), 40);
    expect(w.events('swipe').map((e) => e.comboIndex)).toEqual([0, 1, 2]);
    const hits = w.events('hit');
    expect(hits.map((h) => h.damage)).toEqual(COMBAT.swipes.map((s) => s.damage));
    expect(w.p.view().anim).not.toBe('swipe'); // over
  });

  it('the swipe lunge never carries the player off a 3 m ledge', () => {
    const w = makeArena(make, AT(-20, 0, 3.01), 0, [], (l) => l.solids.push({ id: 9001, box: box3(-25, 0, -5, -15, 3, 1), material: 'stone' }));
    w.settle();
    expect(w.m.grounded).toBe(true);
    expect(w.p.pos.y).toBeGreaterThan(2.95);
    for (let k = 0; k < 3; k++) {
      w.tap('attack');
      w.step(emptyInput(), stepAt(COMBAT.comboChainFrom) - 1);
    }
    w.step(emptyInput(), 40);
    expect(w.events('swipe').length).toBe(3);
    expect(w.m.grounded).toBe(true);
    expect(w.p.pos.y).toBeGreaterThan(2.95);
    expect(w.p.pos.z).toBeLessThan(1);
  });

  it('air swipe: half gravity while active, and a hit pogoes the player up', () => {
    const w = makeArena(make, AT(-20, 0, 1.6), 0, [dummy(50, AT(-20, 1.5))]);
    w.step();
    expect(w.m.grounded).toBe(false);
    w.clear();
    w.tap('attack');
    let n = 0;
    while (w.events('hit').length === 0 && n++ < 20) w.step();
    expect(w.events('swipe')[0]).toMatchObject({ air: true });
    expect(w.events('hit')).toHaveLength(1);
    const pogo = w.directives.find((d) => d.setVelY !== undefined)!;
    expect(pogo.setVelY).toBe(COMBAT.airSwipe.pogoVy);
    // the motor applied it (one step of gravity later it is still well above zero)
    expect(w.p.vel.y).toBeGreaterThan(COMBAT.airSwipe.pogoVy * 0.7);
  });

  it('an attack cuts the tail of a dodge roll (canStartAttack) but not its i-frame part', () => {
    const w = makeArena(make, AT(-20, 0), 0);
    w.settle();
    w.step(w.input([], ['dodge']));
    expect(w.m.mode).toBe('dodge');
    w.clear();
    // press while the roll is not cancellable yet: nothing that step
    w.step(w.input([], ['attack']));
    expect(w.m.modeTime).toBeLessThan(MOVE.dodgeCancelFrom);
    expect(w.events('swipe')).toHaveLength(0);
    let n = 0;
    while (w.events('swipe').length === 0 && n++ < 40) w.step(w.input([], ['attack']));
    expect(w.events('swipe')).toHaveLength(1);
    if (real) {
      w.step();
      expect(w.m.mode).not.toBe('dodge'); // the real motor ends the roll when it sees the action's anim
    }
    expect(w.kit.combat.phase()).toBe('swipe');
  });

  it('plunge from the 6.4 m ledge: strike at progress 0.30, kill, then rooted', () => {
    const w = makeArena(make, AT(0, 79.05, 6.45), Math.PI, [dummy(50, AT(0, 77.3), { awareness: 'unaware', yaw: Math.PI, hp: 30 })]);
    w.settle();
    expect(w.p.pos.y).toBeGreaterThan(6.3);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.clear();
    w.step(w.input([], ['interact']));
    let n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    expect(w.ds[0].alive()).toBe(false);
    expect(n * FIXED_DT).toBeLessThan(COMBAT.assassinPlungeMaxTime);
    expect(w.events('assassinate')).toHaveLength(1);
    const k = w.directives.findIndex((d) => d.anim?.anim === 'assassinate' && d.setVelY === undefined);
    expect(w.directives[k].anim!.progress).toBeCloseTo(STRIKE_PROGRESS, 9);
    w.step(emptyInput(), 3);
    expect(Math.hypot(w.p.vel.x, w.p.vel.z)).toBeLessThan(0.05);
  });

  it('hurt interrupts the swipe and clears the charge; death drops the lock', () => {
    const w = makeArena(make, AT(-20, 0), 0, [dummy(50, AT(-20, 6))]);
    w.settle();
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), 30);
    expect(w.kit.combat.phase()).toBe('windup');
    const ctx = w.sim.context(emptyInput(), FIXED_DT);
    w.p.receiveHit(makeHit(w.ds[0], w.p, { kind: 'enemySlash', damage: 1, knockback: 3 }), ctx);
    expect(w.kit.combat.phase()).toBe('idle');
    expect(w.kit.combat.hud().charge).toBe(0);
    w.step(w.input(['attack']), 40);
    w.step(w.input([], [], ['attack']));
    expect(w.events('chargeRelease')).toHaveLength(0);
    // lock on, then die: the lock drops and `lockOn { null }` goes out
    w.step(emptyInput(), 60);
    const i = w.input([], ['lock']);
    i.cameraPos = { x: -20, y: 2.5, z: -5 };
    w.step(i);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.clear();
    w.p.receiveHit(makeHit(w.ds[0], w.p, { kind: 'enemySlash', damage: 99, knockback: 3 }), w.sim.context(emptyInput(), FIXED_DT));
    expect(w.p.alive()).toBe(false);
    expect(w.kit.combat.lock.target).toBeNull();
    expect(w.kit.combat.hud().lockOn).toBeNull(); // the HUD reticle goes at once
    // combat is not stepped while dead: the owed `lockOn { null }` goes out on its first update after the respawn
    let n = 0;
    while (!w.p.alive() && n++ < 200) w.step();
    w.step();
    expect(w.events('lockOn')).toEqual([{ targetId: null }]);
  });

  it('lock strafe: the body keeps facing the target while moving sideways', () => {
    const w = makeArena(make, AT(-20, 0), 0, [dummy(50, AT(-20, 8))]);
    w.settle();
    const i = w.input([], ['lock']);
    i.cameraPos = { x: -20, y: 2.5, z: -5 };
    w.step(i);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    const x0 = w.p.pos.x;
    w.step(w.input(['right']), 40); // camera yaw 0: right = −X
    expect(w.p.pos.x).toBeLessThan(x0 - 1.5);
    expect(Math.abs(angleDiff(w.p.yaw, yawToward(w.p.pos, w.ds[0].pos)))).toBeLessThan(0.25);
    expect(w.p.view().targetId).toBe(50);
    expect(w.directives.at(-1)!.faceYaw).toBeCloseTo(yawToward(w.p.pos, w.ds[0].pos), 1);
    expect(chestOf(w.ds[0]).z).toBeCloseTo(w.kit.combat.hud().lockOn!.z, 5);
  });
});

// ------------------------------------------------------------------------------------------------ real player only
describe('combat on the real parkour player', () => {
  const real = (o: PlayerOptions) => createPlayer(o);

  it('a charge survives a jump (air can attack) and releases into a spin after landing', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 6))]);
    w.settle();
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), 30);
    expect(w.kit.combat.phase()).toBe('windup');
    w.step(w.input(['attack', 'jump'], ['jump']));
    w.step(w.input(['attack', 'jump']), 5);
    expect(w.m.grounded).toBe(false);
    expect(w.kit.combat.phase()).toBe('windup');
    let n = 0;
    while (!w.m.grounded && n++ < 120) w.step(w.input(['attack']));
    expect(w.kit.combat.phase()).toBe('windup');
    w.step(w.input([], [], ['attack']));
    expect(w.events('chargeRelease')).toHaveLength(1);
    expect(w.events('chargeRelease')[0].charge).toBeGreaterThan(0.5);
  });

  it('a charge blocks wall runs / climbing (allowParkour false) instead of being cancelled by them', () => {
    // run at the climbable cliff (z 80) while charging: no climb, the charge survives
    const w = makeArena(real, AT(15, 74), 0);
    w.settle();
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), 25);
    expect(w.kit.combat.phase()).toBe('windup');
    w.step(w.input(['attack', 'forward']), 120);
    expect(w.m.mode).toBe('ground');
    expect(w.p.pos.z).toBeGreaterThan(79);
    expect(w.kit.combat.phase()).toBe('windup');
    // released, the same press into the wall climbs it
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), 40);
    let n = 0;
    while (w.m.mode !== 'climb' && n++ < 120) w.step(w.input(['forward']));
    expect(w.m.mode).toBe('climb');
  });

  it("entering a parkour mode cancels a swipe (interrupt('parkour')) and the action never comes back", () => {
    const w = makeArena(real, AT(15, 78), 0);
    w.settle();
    let n = 0;
    while (w.m.mode !== 'climb' && n++ < 120) w.step(w.input(['forward']));
    expect(w.m.mode).toBe('climb');
    w.clear();
    w.tap('attack', ['forward']); // attached: attacks do not start on a wall
    w.step(w.input(['forward']), 5);
    expect(w.events('swipe')).toHaveLength(0);
    expect(w.kit.combat.phase()).toBe('idle');
  });

  it('throws while sprinting (the run keeps its speed) and while sliding', () => {
    const w = makeArena(real, AT(-20, -30), 0);
    w.settle();
    w.step(w.input(['forward', 'sprint']), 70);
    expect(w.m.sprinting).toBe(true);
    const v0 = Math.hypot(w.p.vel.x, w.p.vel.z);
    expect(v0).toBeGreaterThan(MOVE.sprintSpeed * 0.9);
    w.step(w.input(['forward', 'sprint'], ['throw']));
    w.step(w.input(['forward', 'sprint']), stepAt(COMBAT.throwStartup) + 2);
    expect(w.events('throw')).toHaveLength(1);
    expect(Math.hypot(w.p.vel.x, w.p.vel.z)).toBeGreaterThan(v0 * 0.95);
    // slide: sneak at speed, then throw
    w.step(w.input(['forward', 'sneak'], ['sneak']));
    expect(w.m.mode).toBe('slide');
    w.step(w.input(['forward', 'sneak']), 20);
    w.step(w.input(['forward', 'sneak'], ['throw']));
    w.step(w.input(['forward', 'sneak']), stepAt(COMBAT.throwStartup) + 1);
    expect(w.events('throw')).toHaveLength(2);
  });

  it('no throw while climbing', () => {
    const w = makeArena(real, AT(15, 78), 0);
    w.settle();
    let n = 0;
    while (w.m.mode !== 'climb' && n++ < 120) w.step(w.input(['forward']));
    w.tap('throw', ['forward']);
    w.step(w.input(['forward']), 10);
    expect(w.m.mode).toBe('climb');
    expect(w.events('throw')).toHaveLength(0);
    expect(w.kit.combat.hud().shuriken).toBe(COMBAT.shurikenMax);
  });

  it('from a climb: the prompt shows above an unaware target, E lets go and plunges to the kill', () => {
    // climbing, the feet are at z ≈ 79.65: the target stands 2.25 m out from the wall (within assassinAboveRadius)
    const w = makeArena(real, AT(15, 78.4), 0, [dummy(50, AT(15, 77.4), { awareness: 'unaware', hp: 30 })]);
    w.settle();
    let n = 0;
    while (w.m.mode !== 'climb' && n++ < 120) w.step(w.input(['forward']));
    expect(w.m.mode).toBe('climb');
    n = 0;
    while (w.kit.combat.hud().prompt === null && n++ < 200) w.step(w.input(['forward']));
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    expect(w.m.mode).toBe('climb');
    w.clear();
    w.step(w.input([], ['interact']));
    expect(w.m.mode).not.toBe('climb'); // let go
    n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
  });

  it('from a ledge hang under the 6.4 m ledge: E lets go and plunges to the kill', () => {
    const w = makeArena(real, AT(0, 78.4), 0, [dummy(50, AT(0, 77.4), { awareness: 'unaware', hp: 30 })]);
    w.settle();
    let n = 0;
    while (w.m.mode !== 'climb' && n++ < 120) w.step(w.input(['forward']));
    n = 0;
    while (w.p.pos.y <= 3.3 && n++ < 200) w.step(w.input(['forward']));
    w.step(emptyInput(), 2);
    w.step(w.input(['jump'], ['jump']));
    n = 0;
    while (w.m.mode !== 'ledgeHang' && n++ < 30) w.step();
    expect(w.m.mode).toBe('ledgeHang');
    w.step(); // entering the hang is a mode change: interrupt('parkour') clears the cached opening for that one step
    expect(w.m.mode).toBe('ledgeHang');
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.clear();
    w.step(w.input([], ['interact']));
    expect(w.m.mode).not.toBe('ledgeHang');
    n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    expect(w.events('assassinate')).toHaveLength(1);
  });
});

describe('the POC plunge demo is reachable by parkour', () => {
  it('climb the crate stack at (10, 28) by holding forward, step to its edge, E plunges onto the dummy below', () => {
    const w = makeArena((o) => createPlayer(o), AT(14, 28), -Math.PI / 2, [dummy(62, AT(12.4, 40), { awareness: 'unaware', yaw: Math.PI / 2, hp: 30 })]);
    w.setCamera(-Math.PI / 2); // facing −X: forward = −X, back = +X
    w.settle();
    let n = 0;
    while (!(w.m.grounded && w.p.pos.y > 4.9) && n++ < 200) w.step(w.input(['forward']));
    expect(w.p.pos.y).toBeGreaterThan(4.9); // wall run → ledge hang → mantle, twice
    w.step(emptyInput(), 10);
    w.ds[0].pos.z = 28; // the dummy steps in below the crate's +X face (it was out of the climbing path)
    n = 0;
    while (w.kit.combat.hud().prompt === null && n++ < 60) w.step(w.input(['back']));
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.clear();
    w.step(w.input([], ['interact']));
    n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
  });
});
