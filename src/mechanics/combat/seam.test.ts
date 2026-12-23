// Seam-level combat tests run against BOTH players: the StubPlayer reference and the real parkour Player
// (src/mechanics/player — imported here, in a test only; combat code never imports player/**). Pure combat-logic
// tests stay on the stub in combat.test.ts.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { angleDiff, box3 } from '../../core/math';
import { createPlayer } from '../player';
import { makeHit } from '../shared/damage';
import type { MotorDirective, PlayerActor, PlayerOptions } from '../shared/player';
import { chestOf, yawToward } from '../shared/targeting';
import { StubPlayer } from '../shared/testing/stubs';
import { COMBAT, MOVE } from '../shared/tuning';
import { STRIKE_PROGRESS } from './playerCombat';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';
import { DEPTH, DEPTH_OFF } from './depth';

const PLAYERS: [string, (o: PlayerOptions) => PlayerActor][] = [
  ['stub', (o) => new StubPlayer(o)],
  ['real', (o) => createPlayer(o)],
];

type Arena = ReturnType<typeof makeArena>;
/**
 * Get onto a climbable face the way the player must (user rule: a climb starts only from the AIR): walk toward the face
 * (+Z) without touching it until ≈ 1 m before it, jump, hold toward it until the climb attaches.
 */
/**
 * Step until the motor reports 'climb'; asserts the transition is `air → climb` (never through a wall run or a wall
 * slide — the motor's air-only climb rule). Returns the directive combat sent on the attach step.
 */
function untilClimb(w: Arena, mk: () => ReturnType<Arena['input']>, max = 90): MotorDirective {
  let prev = w.m.mode;
  let n = 0;
  while (w.m.mode !== 'climb' && n++ < max) {
    prev = w.m.mode;
    w.step(mk());
  }
  expect(w.m.mode).toBe('climb');
  expect(prev).toBe('air');
  return w.directives.at(-1)!;
}
const lean = (i: ReturnType<Arena['input']>, y = 0.6) => {
  i.move = { x: 0, y };
  return i;
};

function jumpOnto(w: Arena, faceZ: number): void {
  const walk = (i: ReturnType<Arena['input']>) => {
    i.move = { x: 0, y: 0.3 }; // a slow approach: no run-up, so no wall run — a plain jump-attach
    return i;
  };
  let n = 0;
  while (faceZ - (w.p.pos.z + 0.35) > 0.8 && n++ < 240) w.step(walk(w.input()));
  w.step(w.input(['forward', 'jump'], ['jump']));
  untilClimb(w, () => w.input(['forward', 'jump'])); // attached from the air, straight from 'air'
}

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
    w.step(w.input([], ['attack']));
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

  it('lock-on no longer strafes: locked and idle the body faces where it runs; during a swipe and lockFaceHold after it, the target', () => {
    const w = makeArena(make, AT(-20, 0), 0, [dummy(50, AT(-20, 8))]);
    w.settle();
    const i = w.input([], ['lock']);
    i.cameraPos = { x: -20, y: 2.5, z: -5 };
    w.step(i);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    const x0 = w.p.pos.x;
    w.step(w.input(['right']), 40); // camera yaw 0: right = −X
    expect(w.p.pos.x).toBeLessThan(x0 - 1.5);
    expect(w.directives.at(-1)!.faceYaw).toBeUndefined();
    expect(Math.abs(angleDiff(w.p.yaw, -Math.PI / 2))).toBeLessThan(0.25); // facing −X: where it runs
    expect(w.p.view().targetId).toBe(50); // the lock itself is kept
    expect(chestOf(w.ds[0]).z).toBeCloseTo(w.kit.combat.hud().lockOn!.z, 5);
    // a swipe faces the target (snapYaw on its first frame, faceYaw while it runs and lockFaceHold after)
    w.step(w.input(['right'], ['attack']));
    expect(w.directives.at(-1)!.snapYaw).toBeCloseTo(yawToward(w.p.pos, w.ds[0].pos), 1);
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 60) w.step();
    const end = w.directives.length;
    w.step(emptyInput(), stepAt(COMBAT.lockFaceHold) + 3);
    const after = w.directives.slice(end);
    expect(after.slice(0, stepAt(COMBAT.lockFaceHold) - 1).every((d) => d.faceYaw !== undefined)).toBe(true);
    expect(after.at(-1)!.faceYaw).toBeUndefined();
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

  it('charging while jumping INTO a climbable face: the climb attaches only on the way down and cancels the charge', () => {
    const w = makeArena(real, AT(15, 78.4), 0); // the climbable cliff face is at z 80
    w.settle();
    w.step(w.input([], ['attack']));
    let k = 0;
    while (w.kit.combat.phase() !== 'windup' && k++ < 60) w.step(w.input(['attack'])); // the swipe (a whiff: longer) ends, the hold winds up
    expect(w.kit.combat.phase()).toBe('windup');
    w.clear();
    w.step(w.input(['attack', 'forward', 'jump'], ['jump']));
    let rising = 0;
    let attachedVy: number | null = null;
    let prevMode = w.m.mode;
    for (let n = 0; n < 90 && attachedVy === null; n++) {
      const vy = w.p.vel.y;
      prevMode = w.m.mode;
      w.step(w.input(['attack', 'forward', 'jump']));
      if (w.m.mode === 'climb') attachedVy = vy;
      else if (w.p.vel.y > 0) rising++;
    }
    expect(prevMode).toBe('air'); // air → climb, never through a wall run / slide
    expect(rising).toBeGreaterThan(5); // it really jumped
    expect(attachedVy).not.toBeNull();
    expect(attachedVy!).toBeLessThan(0); // attached on the descending part only (wind-up allows parkour only then)
    expect(w.kit.combat.phase()).toBe('idle'); // interrupt('parkour'): the charge is gone
    w.step(w.input([], [], ['attack']));
    w.step(w.input(['forward']), 20);
    expect(w.events('chargeRelease')).toHaveLength(0);
    expect(w.m.mode).toBe('climb');
  });

  it('an air swipe while jumping onto the face: the attach (in its recovery) interrupts it — no late hit, idle', () => {
    const w = makeArena(real, AT(15, 78.4), 0, [dummy(50, AT(14, 77.0))]);
    w.settle();
    w.clear();
    // a 0.6 stick: no wall-run speed, so the jump attaches straight from the air while the air swipe still runs
    w.step(lean(w.input(['forward', 'jump'], ['jump'])));
    w.step(lean(w.input(['forward', 'jump'])), 3);
    w.step(lean(w.input(['forward', 'jump'], ['attack'])));
    expect(w.events('swipe')[0]).toMatchObject({ air: true });
    const attach = untilClimb(w, () => lean(w.input(['forward', 'jump'])));
    expect(attach.anim?.anim).toBe('airSwipe'); // the air swipe was still running when the climb attached
    w.step(w.input(['forward']));
    const hitsAtAttach = w.events('hit').length;
    expect(w.kit.combat.phase()).toBe('idle');
    w.step(w.input(['forward']), 30);
    expect(w.events('hit').length).toBe(hitsAtAttach);
    expect(w.kit.combat.phase()).toBe('idle');
  });

  it('no new attack while climbing (attached modes do not start swipes)', () => {
    const w = makeArena(real, AT(15, 78), 0);
    w.settle();
    jumpOnto(w, 80);
    w.clear();
    w.tap('attack', ['forward']); // attached: attacks do not start on a wall
    w.step(w.input(['forward']), 5);
    expect(w.events('swipe')).toHaveLength(0);
    expect(w.kit.combat.phase()).toBe('idle');
  });

  it('a jump onto the cliff mid-swipe: the jump cancels the swipe (from the chain point), the climb attaches, nothing comes back', () => {
    // far enough from the face (z 80) that the lunge cannot reach it; the off-centre dummy takes a real hit and brakes
    // the lunge (no wall-run speed) without blocking the jumping lane
    const w = makeArena(real, AT(15, 77.4), 0, [dummy(50, AT(13.8, 79.1))]);
    w.settle();
    w.clear();
    w.step(w.input(['forward'], ['attack']));
    expect(w.events('swipe')).toHaveLength(1);
    expect(w.kit.combat.phase()).toBe('swipe');
    const s0 = COMBAT.swipes[0];
    const from = stepAt(Math.max(COMBAT.comboChainFrom, s0.startup + s0.active));
    w.step(w.input(['forward'], [], ['attack']));
    w.step(w.input(['forward']), from - 2);
    expect(w.kit.combat.phase()).toBe('swipe'); // still mid-swipe at the cancel point
    w.step(lean(w.input(['forward', 'jump'], ['jump'])));
    expect(w.kit.combat.phase()).toBe('idle');
    expect(w.events('jump')).toHaveLength(1);
    expect(w.events('hit').length).toBeGreaterThan(0); // the swipe really hit before the cancel
    untilClimb(w, () => lean(w.input(['forward', 'jump'])));
    w.step(w.input(['forward']), 60);
    expect(w.kit.combat.phase()).toBe('idle');
    expect(w.events('chargeStart')).toHaveLength(0);
    expect(w.events('chargeRelease')).toHaveLength(0);
  });

  it('a charging player still makes an emergency ledge grab when falling past a ledge (charge cancelled, no hazard)', () => {
    for (const y0 of [10, 13]) {
      for (const charging of [false, true]) {
        // a 6 m block (face at z 10) with deep water in front of it; the player falls straight past its edge — the body
        // clears the face by a real 0.15 m gap (box max z 9.85), so no ground probe can stand it on the edge — and pushes
        // toward the face once below its top
        const w = makeArena(real, AT(0, 9.5, y0), 0, [], (l) => {
          l.solids.push({ id: 9001, box: box3(-2, 0, 10, 2, 6, 12), material: 'stone' });
          l.zones.push({ id: 9002, kind: 'deepWater', box: box3(-3, -1, 6, 3, 1.2, 10) });
        });
        const toward = (i: ReturnType<typeof w.input>) => {
          // push from 7.5 m down: with vel.y = 5 at y0 = 13 he fell past 6.8 m too fast to reach the face before the ledge
          // and slid into deepWater (only passing before #689 because safeReturn teleported him from the water onto the block)
          i.move = { x: 0, y: w.p.pos.y < 7.5 ? 1 : 0 };
          return i;
        };
        // the charge starts from an air swipe pressed while RISING (a press while falling from this height would be the
        // drop attack): a short upward kick, then the press, then the hold
        if (charging) w.p.vel.y = 5;
        w.step(toward(w.input([], charging ? ['attack'] : [])));
        let n = 0;
        let charged = false;
        let grabbed = false;
        while (n++ < 180 && !(w.m.grounded && w.p.pos.y > 5.9)) {
          w.step(toward(w.input(charging ? ['attack'] : [])));
          if (w.kit.combat.phase() === 'windup') charged = true;
          if (w.m.mode === 'wallSlide' || w.m.mode === 'ledgeHang' || w.m.mode === 'mantle') grabbed = true;
        }
        expect(charged, `y0 ${y0}: the wind-up was on before the grab`).toBe(charging);
        expect(grabbed, `y0 ${y0} charging ${charging}`).toBe(true);
        expect(w.p.pos.y).toBeGreaterThan(5.9); // mantled onto the block
        expect((w.p as { hazardReturns?: number }).hazardReturns ?? 0, `y0 ${y0} charging ${charging}: no water return`).toBe(0);
        expect(w.events('playerDamaged')).toHaveLength(0);
        if (charging) {
          expect(w.kit.combat.phase()).not.toBe('windup'); // the grab (a parkour mode change) interrupted the charge
          w.step(w.input([], [], ['attack']));
          expect(w.events('chargeRelease')).toHaveLength(0);
        }
      }
    }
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
    jumpOnto(w, 80);
    w.tap('throw', ['forward']);
    w.step(w.input(['forward']), 10);
    expect(w.m.mode).toBe('climb');
    expect(w.events('throw')).toHaveLength(0);
    expect(w.kit.combat.hud().shuriken).toBe(COMBAT.shurikenMax);
  });

  it('from a climb: the prompt shows above an unaware target, attack lets go and plunges to the kill', () => {
    // climbing, the feet are at z ≈ 79.65: the target stands 2.25 m out from the wall (within assassinAboveRadius)
    const w = makeArena(real, AT(15, 78.4), 0, [dummy(50, AT(15, 77.4), { awareness: 'unaware', hp: 30 })]);
    w.settle();
    jumpOnto(w, 80); // a jump-attach: the prompt may already be valid on the attach
    let n = 0;
    while (w.kit.combat.hud().prompt === null && n++ < 200) w.step(w.input(['forward']));
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    expect(w.m.mode).toBe('climb');
    w.clear();
    w.step(w.input([], ['attack']));
    expect(w.m.mode).not.toBe('climb'); // let go
    n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
  });

  it('from a ledge hang under the 6.4 m ledge: attack lets go and plunges to the kill', () => {
    const w = makeArena(real, AT(0, 78.4), 0, [dummy(50, AT(0, 77.4), { awareness: 'unaware', hp: 30 })]);
    w.settle();
    jumpOnto(w, 80);
    let n = 0;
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
    w.step(w.input([], ['attack']));
    expect(w.m.mode).not.toBe('ledgeHang');
    n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    expect(w.events('assassinate')).toHaveLength(1);
  });
});

describe('the POC plunge demo is reachable by parkour', () => {
  it('get up the crate stack at (10, 28) by jumping onto each crate (dummy already in place), then attack plunges onto it', () => {
    const w = makeArena((o) => createPlayer(o), AT(14, 28.85), -Math.PI / 2, [dummy(62, AT(12.4, 28), { awareness: 'unaware', yaw: Math.PI / 2, hp: 30 })]);
    w.setCamera(-Math.PI / 2); // facing −X: forward = −X
    w.settle();
    /**
     * User rule: nothing starts going up a climbable face unless you jump. Walk slowly to ≈ 0.8 m from the face at
     * x = faceX, jump, hold toward it (0.6 stick) — the attach (a climb or a direct ledge grab) must come straight from
     * the air — then hold forward until standing on top (y > topY).
     */
    const jumpUp = (faceX: number, topY: number) => {
      let n = 0;
      while (w.p.bounds().min.x - faceX > 0.8 && n++ < 240) w.step(lean(w.input(), 0.3));
      expect(w.m.grounded).toBe(true);
      w.step(lean(w.input(['forward', 'jump'], ['jump'])));
      let prev = w.m.mode;
      n = 0;
      while (w.m.mode !== 'climb' && w.m.mode !== 'ledgeHang' && w.m.mode !== 'mantle' && n++ < 90) {
        prev = w.m.mode;
        w.step(lean(w.input(['forward', 'jump'])));
      }
      expect(['climb', 'ledgeHang', 'mantle']).toContain(w.m.mode);
      expect(prev).toBe('air'); // air → attach: never a grounded run-up into a wall run / climb
      n = 0;
      while (!(w.m.grounded && w.p.pos.y > topY - 0.1) && n++ < 240) w.step(w.input(['forward'])); // attached: full stick up / over
      expect(w.p.pos.y).toBeGreaterThan(topY - 0.1);
    };
    jumpUp(11.5, 3); // the 3 m crate (x 8.5–11.5)
    jumpUp(11, 5); // the 2 m crate on top (x 9–11)
    expect(w.p.pos.y).toBeGreaterThan(4.9);
    w.step(emptyInput(), 5);
    expect(w.ds[0].alive()).toBe(true);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    w.clear();
    w.step(w.input([], ['attack']));
    let n = 0;
    while (w.ds[0].alive() && n++ < 60) w.step();
    expect(w.events('assassinate')).toHaveLength(1);
    expect(w.ds[0].alive()).toBe(false);
  });

  it('on the top crate the overhead prompt shows from x ≈ 10.2 (head sight line); a wall in between still blocks it', () => {
    for (const [x, wallIn, expected] of [[10.2, false, 'Assassinate'], [10.6, false, 'Assassinate'], [10.2, true, null], [10.6, true, null]] as const) {
      const w = makeArena((o) => createPlayer(o), AT(x, 28, 5.01), -Math.PI / 2, [dummy(62, AT(12.4, 28), { awareness: 'unaware', yaw: Math.PI / 2, hp: 30 })], (l) => {
        if (wallIn) l.solids.push({ id: 9001, box: box3(11.6, 0, 26, 11.7, 7, 30), material: 'stone' });
      });
      w.settle();
      expect(w.p.pos.y).toBeGreaterThan(4.9);
      expect(w.kit.combat.hud().prompt, `x ${x} wall ${wallIn}`).toBe(expected);
    }
  });
});

describe('silent assassinations on the real player (directive side; the motor-side noise check is movement\'s)', () => {
  it('every assassinate step of a ledge plunge and of a behind kill carries quiet: true and no noise', () => {
    const w = makeArena((o) => createPlayer(o), AT(0, 79.05, 6.45), Math.PI, [dummy(50, AT(0, 77.3), { awareness: 'unaware', yaw: Math.PI, hp: 30 })]);
    w.settle();
    w.clear();
    w.step(w.input([], ['attack']));
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 120) w.step();
    expect(w.events('assassinate')).toHaveLength(1);
    const steps = w.directives.filter((d) => d.anim?.anim === 'assassinate');
    expect(steps.length).toBeGreaterThan(stepAt(COMBAT.assassinTime));
    expect(steps.every((d) => d.quiet === true && d.noise === undefined)).toBe(true);
    expect(w.directives.at(-1)!.quiet).toBeUndefined();

    const b = makeArena((o) => createPlayer(o), AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    b.settle();
    b.step(b.input(['sneak']), 15);
    b.clear();
    b.step(b.input(['sneak'], ['attack']));
    n = 0;
    while (b.kit.combat.phase() !== 'idle' && n++ < 120) b.step(b.input(['sneak']));
    expect(b.events('assassinate')).toHaveLength(1);
    const bs = b.directives.filter((d) => d.anim?.anim === 'assassinate');
    expect(bs.length).toBe(stepAt(COMBAT.assassinTime));
    expect(bs.every((d) => d.quiet === true && d.noise === undefined)).toBe(true);
  });
});

for (const [label, cfg, whiffLock] of [
  ['plain swipes (depth off): the ordinary cancel point', DEPTH_OFF, false],
  ['depth ON: a whiff moves the cancel point to the end of its dodge / jump lock (extended boundary)', { whiffCost: true, rhythm: true, riposte: true, footPlant: true }, true],
] as const)
describe(`buffered jump-cancel on the real player (the motor keeps a press for MOVE.jumpBuffer) — ${label}`, () => {
  // pins the cancel / buffer ORDERING on swipes swung at air, chained at their cancel points
  useDepth(cfg);
  const real = (o: PlayerOptions) => createPlayer(o);
  const extra = whiffLock ? DEPTH.whiffRecoverExtra : 0;
  const total = (k: number) => COMBAT.swipes[k].startup + COMBAT.swipes[k].active + COMBAT.swipes[k].recovery + extra;
  const cancelAt = (k: number) =>
    stepAt(Math.max(COMBAT.comboChainFrom, COMBAT.swipes[k].startup + COMBAT.swipes[k].active + (whiffLock ? DEPTH.whiffDodgeLock : 0)));
  /** Ground swipe `k` of the combo started this step (tick 0); returns the arena. */
  const atEntry = (k: number) => {
    const w = makeArena(real, AT(-20, 0, -6), 0);
    w.settle();
    for (let i = 0; i < k; i++) {
      w.tap('attack');
      let n = 0;
      while (w.kit.combat.phase() !== 'idle' && n++ < 60) w.step();
    }
    w.clear();
    w.step(w.input([], ['attack']));
    expect(w.events('swipe')[0]).toMatchObject({ comboIndex: k, air: false });
    w.step(w.input([], [], ['attack']));
    return w;
  };

  for (const k of [0, 1, 2]) {
    for (const before of [2, 0]) {
      it(`combo entry ${k}: jump pressed ${before} tick(s) before the cancel point → on the jump step combat is idle (index advanced) and the next attack is an air swipe`, () => {
        const w = atEntry(k);
        const from = cancelAt(k);
        w.step(emptyInput(), from - before - 2);
        w.step(w.input(['jump'], ['jump'])); // tick from − before
        if (before > 0) {
          expect(w.kit.combat.phase()).toBe('swipe');
          expect(w.events('jump')).toHaveLength(0);
          w.step(w.input(['jump']), before); // held; the motor fires its buffered press when allowJump turns true
        }
        expect(w.events('jump')).toHaveLength(1); // the motor jumped on the cancel-point step…
        expect(w.kit.combat.phase()).toBe('idle'); // …and combat cancelled the swipe on the same step
        expect(w.kit.combat.comboIndex()).toBe((k + 1) % 3);
        w.step(w.input(['jump'], ['attack']));
        expect(w.events('swipe').at(-1)).toMatchObject({ air: true });
        expect(w.kit.combat.phase()).toBe('swipe');
      });
    }

    it(`combo entry ${k}: a jump pressed more than MOVE.jumpBuffer before the cancel point never fires; the swipe completes`, () => {
      const w = atEntry(k);
      const from = cancelAt(k);
      const early = from - stepAt(MOVE.jumpBuffer) - 1;
      expect(early).toBeGreaterThan(0);
      w.step(emptyInput(), early - 2);
      w.step(w.input(['jump'], ['jump']));
      w.step(emptyInput(), from + 2 - early);
      expect(w.kit.combat.phase()).toBe('swipe'); // not cancelled at the cancel point: still running past it
      let n = 0;
      while (w.kit.combat.phase() === 'swipe' && n++ < 60) w.step();
      const ran = w.directives.filter((d) => d.anim?.anim === 'swipe');
      expect(ran.at(-1)!.anim!.progress).toBeGreaterThan(0.9); // it ran (almost) to its end
      expect(stepAt(total(k)) - ran.length).toBeLessThanOrEqual(1);
      expect(w.events('jump')).toHaveLength(0);
      expect(w.m.grounded).toBe(true);
    });
  }
});

describe('a queued attack never eats the jump-cancel (real player)', () => {
  // the same ordering rules on plain swipes; see the note on the block above
  useDepth(DEPTH_OFF);
  const real = (o: PlayerOptions) => createPlayer(o);
  const cancelAt = (k: number) => stepAt(Math.max(COMBAT.comboChainFrom, COMBAT.swipes[k].startup + COMBAT.swipes[k].active));
  const total = (k: number) => stepAt(COMBAT.swipes[k].startup + COMBAT.swipes[k].active + COMBAT.swipes[k].recovery);
  type Act = 'attack' | 'jump';
  /** Run a scripted sequence: `presses[tick]` are pressed on that tick (held while pressed, released on the next). */
  const play = (w: Arena, presses: Record<number, Act[]>, until: number, onTick?: (t: number) => void) => {
    let held: Act[] = [];
    for (let t = 0; t <= until; t++) {
      const p = presses[t] ?? [];
      const released = held.filter((a) => !p.includes(a));
      w.step(w.input([...p], p, released));
      held = p;
      onTick?.(t);
    }
  };
  /** Ground swipe k of the combo started on tick 0 (earlier entries chained at their cancel points). */
  const entry = (k: number): { w: Arena; base: number } => {
    const w = makeArena(real, AT(-20, 0, -6), 0);
    w.settle();
    w.clear();
    const presses: Record<number, Act[]> = { 0: ['attack'] };
    let t = 0;
    for (let i = 0; i < k; i++) {
      t += cancelAt(i);
      presses[t] = ['attack'];
    }
    play(w, presses, t);
    expect(w.events('swipe').at(-1)).toMatchObject({ comboIndex: k, air: false });
    return { w, base: t };
  };

  for (const k of [0, 1, 2]) {
    for (const jump of ['direct', 'buffered'] as const) {
      for (const attack of ['direct', 'buffered'] as const) {
        it(`combo entry ${k}, jump ${jump}, attack ${attack}: one jump, idle on the jump step, an air swipe next step`, () => {
          const { w, base } = entry(k);
          const from = base + cancelAt(k);
          const presses: Record<number, Act[]> = {};
          const add = (t: number, a: Act) => (presses[t] = [...(presses[t] ?? []), a]);
          add(jump === 'direct' ? from : from - 2, 'jump');
          add(attack === 'direct' ? from : from - 3, 'attack');
          const jumpsBefore = w.events('jump').length;
          let atJump: { phase: string; jumps: number } | null = null;
          let next: { phase: string; air: boolean | undefined } | null = null;
          play(
            w,
            // this second script starts on absolute tick base + 1
            Object.fromEntries(Object.entries(presses).map(([t, a]) => [Number(t) - base - 1, a])),
            from - base + 20,
            (t) => {
              if (t + base + 1 === from) atJump = { phase: w.kit.combat.phase(), jumps: w.events('jump').length - jumpsBefore };
              if (t + base + 1 === from + 1) next = { phase: w.kit.combat.phase(), air: w.events('swipe').at(-1)?.air };
            },
          );
          expect(atJump).toEqual({ phase: 'idle', jumps: 1 });
          expect(next).toEqual({ phase: 'swipe', air: true });
          expect(w.events('jump').length - jumpsBefore).toBe(1);
        });
      }
    }
  }

  // hit-stop (0.1× steps) between the buffered attack and the jump leaves the buffer nearly spent on the jump step: it
  // must survive the one deferred step and become the air swipe
  for (const [k, attackAt, hit, jumpAt] of [
    [0, 2, [5, 6, 7], 13],
    [1, 2, [5, 6, 7], 13],
    [2, 6, [9, 10, 11], 17],
  ] as [number, number, number[], number][]) {
    it(`combo entry ${k}: an attack buffered at tick ${attackAt} with hit-stop on ${hit.join(', ')} survives the jump at ${jumpAt} and becomes an air swipe`, () => {
      const { w } = entry(k);
      const jumpsBefore = w.events('jump').length;
      for (let t = 1; t <= jumpAt + 1; t++) {
        const pressed: Act[] = t === attackAt ? ['attack'] : t === jumpAt ? ['jump'] : [];
        const released: Act[] = t === attackAt + 1 ? ['attack'] : [];
        w.step(w.input([...pressed], pressed, released), 1, hit.includes(t) ? 0.1 * FIXED_DT : FIXED_DT);
        if (t === jumpAt) {
          expect(w.kit.combat.phase()).toBe('idle');
          expect(w.events('jump').length - jumpsBefore).toBe(1);
        }
      }
      expect(w.kit.combat.phase()).toBe('swipe');
      expect(w.events('swipe').at(-1)).toMatchObject({ air: true });
    });
  }

  it("the finisher's recovery cannot be skipped on the ground by any jump + attack timing", () => {
    const fin = cancelAt(0) + cancelAt(1); // the finisher starts here; its normal end is fin + total(2)
    const normal = fin + total(2);
    for (const jumpAt of [fin + cancelAt(2) - 2, fin + cancelAt(2)]) {
      for (const attackAt of [fin + cancelAt(2) - 3, fin + cancelAt(2), fin + cancelAt(2) + 1]) {
        const w = makeArena(real, AT(-20, 0, -6), 0);
        w.settle();
        w.clear();
        const presses: Record<number, Act[]> = { 0: ['attack'], [cancelAt(0)]: ['attack'], [fin]: ['attack'] };
        presses[jumpAt] = [...(presses[jumpAt] ?? []), 'jump'];
        presses[attackAt] = [...(presses[attackAt] ?? []), 'attack'];
        let early = 0;
        play(w, presses, normal - 1, () => {
          early = w.events('swipe').filter((e) => !e.air).length;
        });
        expect(early, `jump ${jumpAt}, attack ${attackAt}`).toBe(3); // no fourth GROUND swipe before the normal tick
        expect(w.events('jump').length, `jump ${jumpAt}, attack ${attackAt}`).toBe(1);
      }
    }
  });
});
