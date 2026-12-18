import { describe, expect, it } from 'vitest';
import type { GameEvents, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { deliverHit, Health, knockbackFrom, makeHit, poiseOf } from './damage';
import { buildHudView, spawnEnemies, throwShuriken, type EnemyFactory } from './enemy';
import { angleInArc, clearPath, deg, facingArc, frontRect, HitOnce, hostileTo, rectInArc, segmentRectT, targetsInArc, targetsInCircle, targetsInRect } from './hitbox';
import { jumpArc } from './kinematics';
import { assassinationGeometry, assassinationOpening, canHear, canSee, detectionRate, findAssassinationTarget } from './perception';
import { FREE, isPlayerActor, ROOTED, type MotorDirective, type PlayerCombatModule } from './player';
import { StubPlayer, stubShuriken, TrainingDummy } from './testing/stubs';
import { COMBAT, MOVE, NINJA, PLAYER, REACH, SHOGUN } from './tuning';

const G = 1000; // test level ground
const VISION = { range: NINJA.visionRange, halfAngle: NINJA.visionHalfAngle, eyeHeight: NINJA.eyeHeight };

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
    expect(jump.apex).toBeGreaterThan(148);
    expect(jump.apex).toBeLessThan(154);
    expect(jump.apex).toBeGreaterThanOrEqual(REACH.jumpHeight);
    expect(jump.apex + dbl.apex).toBeGreaterThanOrEqual(REACH.doubleJumpHeight);
    expect(REACH.safeStep).toBeLessThanOrEqual(jump.apex - 25);
    expect(REACH.safeDoubleStep).toBeLessThanOrEqual(jump.apex + dbl.apex - 40);
    // releasing jump at once (cut on the next step) gives a short hop
    expect(jumpArc(MOVE.jumpSpeed * MOVE.jumpCutMul, false).apex).toBeLessThan(50);
  });
  it('run/sprint gaps match REACH', () => {
    const air = jumpArc(MOVE.jumpSpeed).airTime;
    expect(air * MOVE.runSpeed).toBeGreaterThanOrEqual(REACH.runGap);
    expect(air * MOVE.sprintSpeed).toBeGreaterThanOrEqual(REACH.sprintGap);
    expect(REACH.safeRunGap).toBeLessThan(REACH.runGap);
    expect(REACH.safeSprintGap).toBeLessThan(REACH.sprintGap);
  });
  it('the StubPlayer really jumps that high', () => {
    const { sim, settle } = world();
    const p = new StubPlayer({ spawn: { x: 300, y: G } });
    sim.add(p);
    settle();
    let top = p.pos.y;
    sim.step(scriptedInput(['jump'], ['jump']), FIXED_DT);
    for (let i = 0; i < 60; i++) {
      sim.step(scriptedInput(['jump']), FIXED_DT);
      top = Math.min(top, p.pos.y);
    }
    expect(G - top).toBeGreaterThan(148);
    expect(G - top).toBeLessThan(154);
  });
  it('dodge i-frames sit inside the dodge and cover every enemy active window', () => {
    const iframes = MOVE.dodgeIFrameEnd - MOVE.dodgeIFrameStart;
    expect(MOVE.dodgeIFrameEnd).toBeLessThan(MOVE.dodgeTime);
    for (const active of [NINJA.slashActive, SHOGUN.sweep.active, SHOGUN.slam.active, SHOGUN.upSlash.active]) expect(iframes).toBeGreaterThan(active + FIXED_DT);
    // the thrust is a moving box: rolling against it crosses box + body inside the i-frame window
    const closing = SHOGUN.thrust.dashSpeed + MOVE.dodgeSpeedEnd;
    expect((SHOGUN.thrust.w + 22) / closing).toBeLessThan(iframes);
    expect(PLAYER.hurtInvuln).toBeGreaterThan(PLAYER.hitstunHeavy);
  });
  it('a full combo deals 34 and kills a ninja; a ninja needs maxHp hits; spin poise outweighs swipes', () => {
    expect(COMBAT.swipes.reduce((s, w) => s + w.damage, 0)).toBe(34);
    expect(NINJA.hp).toBeLessThanOrEqual(34);
    expect(PLAYER.maxHp / NINJA.slashDamage).toBe(5);
    expect(COMBAT.spin.poiseMax).toBeGreaterThan(3 * COMBAT.swipes[0].poise);
  });
});

describe('hitbox', () => {
  it('angleInArc handles wrap and direction', () => {
    expect(angleInArc(0, deg(-75), deg(60))).toBe(true);
    expect(angleInArc(0, deg(60), deg(-75))).toBe(true);
    expect(angleInArc(Math.PI, deg(-75), deg(60))).toBe(false);
    expect(angleInArc(-Math.PI + 0.1, Math.PI - deg(60), Math.PI + deg(75))).toBe(true);
  });
  it('facingArc mirrors for left facing', () => {
    const c = { x: 0, y: 0 };
    const front = { x: 30, y: -20, w: 22, h: 46 };
    const back = { x: -52, y: -20, w: 22, h: 46 };
    const r = facingArc(c, 1, 62, -75, 60);
    const l = facingArc(c, -1, 62, -75, 60);
    expect(rectInArc(front, r)).toBe(true);
    expect(rectInArc(back, r)).toBe(false);
    expect(rectInArc(back, l)).toBe(true);
    expect(rectInArc(front, l)).toBe(false);
    expect(rectInArc({ x: 80, y: -20, w: 22, h: 46 }, r)).toBe(false); // out of reach
    // thin overlap along the slice's upper edge (missed by pure point sampling)
    expect(rectInArc({ x: -4, y: -105.6, w: 22, h: 46 }, r)).toBe(true);
    expect(rectInArc({ x: -4, y: -112, w: 22, h: 46 }, r)).toBe(false); // above the arc's reach
  });
  it('segmentRectT returns the entry parameter', () => {
    const r = { x: 10, y: -5, w: 10, h: 10 };
    expect(segmentRectT({ x: 0, y: 0 }, { x: 40, y: 0 }, r)).toBeCloseTo(0.25);
    expect(segmentRectT({ x: 15, y: 0 }, { x: 40, y: 0 }, r)).toBe(0);
    expect(segmentRectT({ x: 0, y: 20 }, { x: 40, y: 20 }, r)).toBeNull();
    expect(segmentRectT({ x: 0, y: 0 }, { x: 5, y: 0 }, r)).toBeNull();
  });
  it('walls block melee: swipe, spin and boss box cannot hit through the shaft wall (x 3900..3940)', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: { x: 3888, y: G } });
    const d = new TrainingDummy({ id: 50, pos: { x: 3952, y: G } });
    sim.add(p);
    sim.add(d);
    settle();
    const c = ctx();
    const origin = p.center();
    const arc = facingArc(origin, 1, 80, -75, 60);
    expect(rectInArc(d.bounds(), arc)).toBe(true); // geometrically in reach…
    expect(clearPath(c, origin, d.bounds())).toBe(false); // …but behind the wall
    expect(targetsInArc(c, arc, hostileTo('player'))).toEqual([]);
    expect(targetsInCircle(c, origin, 120, hostileTo('player'))).toEqual([]);
    expect(targetsInRect(c, frontRect(p.pos, 1, 11, 170, 70), origin, hostileTo('player'))).toEqual([]);
    expect(targetsInArc(c, arc, hostileTo('player'), { throughWalls: true })).toEqual([d]);
    expect(targetsInRect(c, frontRect(p.pos, 1, 11, 170, 70), null, hostileTo('player'))).toEqual([d]);
    // same distances in the open all connect
    p.pos.x = 300;
    d.pos.x = 364;
    const o2 = p.center();
    expect(targetsInArc(c, facingArc(o2, 1, 80, -75, 60), hostileTo('player'))).toEqual([d]);
    expect(targetsInCircle(c, o2, 120, hostileTo('player'))).toEqual([d]);
    expect(targetsInRect(c, frontRect(p.pos, 1, 11, 170, 70), o2, hostileTo('player'))).toEqual([d]);
  });
  it('targetsInArc finds hostile dummies once', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: { x: 300, y: G } });
    const d = new TrainingDummy({ id: 50, pos: { x: 340, y: G } });
    sim.add(p);
    sim.add(d);
    settle();
    const arc = facingArc(p.center(), 1, 62, -75, 60);
    const hits = targetsInArc(ctx(), arc, hostileTo('player'));
    expect(hits).toEqual([d]);
    const once = new HitOnce();
    expect(once.first(d.id)).toBe(true);
    expect(once.first(d.id)).toBe(false);
    expect(frontRect(p.pos, -1, 11, 100, 50).x).toBeCloseTo(p.pos.x - 111);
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
  it('knockback pushes away with an upward pop', () => {
    expect(knockbackFrom({ x: 0, y: 0 }, { x: 10, y: 0 }, 100)).toEqual({ x: 100, y: -35 });
    expect(knockbackFrom({ x: 0, y: 0 }, { x: -10, y: 0 }, 100).x).toBe(-100);
  });
  it('poiseDamage travels from HitSpec through makeHit and deliverHit to receiveHit', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: { x: 300, y: G } });
    const boss = new TrainingDummy({ id: 60, pos: { x: 360, y: G }, kind: 'shogun', hp: 320, damageTakenMul: 0.5 });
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
    const p = new StubPlayer({ spawn: { x: 300, y: G } });
    const d = new TrainingDummy({ id: 50, pos: { x: 340, y: G } });
    sim.add(p);
    sim.add(d);
    settle();
    const ctx = sim.context(emptyInput(), FIXED_DT);
    const res = deliverHit(ctx, d, makeHit(p, d, { kind: 'swipe', damage: 10, knockback: 240 }));
    expect(res).toMatchObject({ applied: true, damage: 10, killed: false });
    expect(d.vel.x).toBeGreaterThan(0);
    expect(log.map((e) => e[0])).toEqual(expect.arrayContaining(['hit', 'timeScale', 'shake']));
    // player dodges through an enemy slash
    log.length = 0;
    sim.step(scriptedInput(['right'], ['dodge']), FIXED_DT);
    for (let i = 0; i < 4; i++) sim.step(scriptedInput(['right']), FIXED_DT);
    expect(p.motor.mode).toBe('dodge');
    expect(p.motor.dodgeInvulnerable).toBe(true);
    const slash = makeHit(d, p, { kind: 'enemySlash', damage: 1, knockback: 320 });
    const ev = deliverHit(sim.context(emptyInput(), FIXED_DT), p, slash);
    expect(ev).toMatchObject({ applied: false, evaded: true });
    expect(p.hp()).toBe(PLAYER.maxHp);
    const types = log.map((e) => e[0]);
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
  it('honours the combat directive: root, facing, velocity, anim override, interrupt on dodge', () => {
    const { sim, settle } = world();
    const interrupts: string[] = [];
    let directive: MotorDirective = FREE;
    const combat: PlayerCombatModule = {
      update: () => directive,
      interrupt: (r) => interrupts.push(r),
      hud: () => ({ shuriken: 3, shurikenMax: 5, charge: 0.5, prompt: 'Assassinate' }),
    };
    const p = new StubPlayer({ spawn: { x: 300, y: G }, combat });
    sim.add(p);
    settle();
    expect(isPlayerActor(sim.player)).toBe(true);
    directive = { ...FREE, moveScale: 0, allowTurn: false, anim: { anim: 'swipe', time: 0.05, progress: 0.2, comboIndex: 1 } };
    for (let i = 0; i < 20; i++) sim.step(scriptedInput(['left']), FIXED_DT);
    expect(Math.abs(p.pos.x - 300)).toBeLessThan(1);
    expect(p.facing).toBe(1);
    expect(p.view()).toMatchObject({ anim: 'swipe', comboIndex: 1, animProgress: 0.2 });
    directive = { ...FREE, setVelX: 200, face: -1 };
    sim.step(emptyInput(), FIXED_DT);
    expect(p.facing).toBe(-1);
    expect(p.pos.x).toBeGreaterThan(302);
    directive = FREE;
    sim.step(scriptedInput([], ['dodge']), FIXED_DT);
    expect(interrupts).toContain('dodge');
    const hud = buildHudView(sim.actors, sim.player);
    expect(hud).toMatchObject({ hp: PLAYER.maxHp, shuriken: 3, shurikenMax: 5, charge: 0.5, prompt: 'Assassinate', boss: null, dead: false });
  });
});

describe('player seam: rooting and stale state', () => {
  function rig() {
    const w = world();
    let directive: MotorDirective = FREE;
    const interrupts: string[] = [];
    const combat: PlayerCombatModule = { update: () => directive, interrupt: (r) => interrupts.push(r), hud: () => ({ shuriken: 0, shurikenMax: 5, charge: 0, prompt: null }) };
    const p = new StubPlayer({ spawn: { x: 300, y: G }, combat });
    const d = new TrainingDummy({ id: 50, pos: { x: 900, y: G } });
    w.sim.add(p);
    w.sim.add(d);
    w.settle();
    return { ...w, p, d, interrupts, set: (x: MotorDirective) => (directive = x) };
  }
  it('ROOTED stops a running player dead and refuses jump, dodge and turning (assassination)', () => {
    const { sim, p, set, interrupts } = rig();
    for (let i = 0; i < 30; i++) sim.step(scriptedInput(['right']), FIXED_DT);
    expect(p.vel.x).toBeGreaterThan(300);
    const x0 = p.pos.x;
    set({ ...ROOTED, invulnerable: true, anim: { anim: 'assassinate', time: 0, progress: 0 } });
    for (let i = 0; i < 20; i++) sim.step(scriptedInput(['left'], i === 3 ? ['jump', 'dodge'] : []), FIXED_DT);
    expect(p.pos.x).toBe(x0);
    expect(p.grounded).toBe(true);
    expect(p.facing).toBe(1);
    expect(p.motor.mode).toBe('ground');
    expect(interrupts).toEqual([]);
    expect(p.view()).toMatchObject({ anim: 'assassinate', invulnerable: true });
    // plain moveScale 0 keeps sliding: that is why assassination must use ROOTED
    set(FREE);
    for (let i = 0; i < 30; i++) sim.step(scriptedInput(['right']), FIXED_DT);
    const x1 = p.pos.x;
    set({ ...FREE, moveScale: 0 });
    for (let i = 0; i < 20; i++) sim.step(scriptedInput(['right']), FIXED_DT);
    expect(p.pos.x - x1).toBeGreaterThan(5);
  });
  it('death during an attack clears the combat anim, invulnerability and noise', () => {
    const { sim, p, d, set, interrupts } = rig();
    set({ ...FREE, noise: 180, anim: { anim: 'swipe', time: 0, progress: 0.5 } });
    sim.step(emptyInput(), FIXED_DT);
    expect(p.view().anim).toBe('swipe');
    expect(p.stealth().noiseRadius).toBe(180);
    const c = sim.context(emptyInput(), FIXED_DT);
    deliverHit(c, p, makeHit(d, p, { kind: 'shogunHeavy', damage: 99, knockback: 500, heavy: true }));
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
    deliverHit(sim.context(emptyInput(), FIXED_DT), p, makeHit(d, p, { kind: 'shogunHeavy', damage: 2, knockback: 300, heavy: true }));
    expect(p.view()).toMatchObject({ anim: 'hurt', charge: 0 });
    expect(interrupts).toContain('hurt');
    for (let i = 0; i < Math.round(PLAYER.hitstun * 60) + 2; i++) sim.step(emptyInput(), FIXED_DT);
    expect(p.motor.mode).toBe('hurt'); // heavy: still stunned after the light hitstun
    for (let i = 0; i < 12; i++) sim.step(emptyInput(), FIXED_DT);
    expect(p.motor.mode).not.toBe('hurt');
    set(FREE);
    sim.step(scriptedInput(['right'], ['dodge']), FIXED_DT);
    for (let i = 0; i < 4; i++) sim.step(scriptedInput(['right']), FIXED_DT);
    expect(p.motor).toMatchObject({ mode: 'dodge', dodgeInvulnerable: true, height: 30 });
    p.respawn({ x: 300, y: G }, sim.context(emptyInput(), FIXED_DT));
    expect(p.motor).toMatchObject({ mode: 'air', dodgeInvulnerable: false, height: 46 });
    expect(p.view().invulnerable).toBe(false);
    expect(p.hp()).toBe(PLAYER.maxHp);
    sim.step(scriptedInput([], ['dodge']), FIXED_DT); // cooldown was reset too
    expect(p.motor.mode).toBe('dodge');
  });
  it('hazards cost one pip and return the player to safe ground; they kill only at 0 HP', () => {
    const { sim, p } = rig();
    p.pos = { x: 2300, y: G + 460 }; // below the gap floor, inside the kill plane
    sim.step(emptyInput(), FIXED_DT);
    expect(p.hp()).toBe(PLAYER.maxHp - PLAYER.hazardDamage);
    expect(p.alive()).toBe(true);
    expect(p.pos.y).toBeLessThanOrEqual(G);
  });
});

describe('perception', () => {
  it('sees in the cone with line of sight, not behind, not through walls', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: { x: 800, y: G } });
    sim.add(p);
    settle();
    const c = ctx();
    expect(canSee(c, { pos: { x: 500, y: G }, facing: 1 }, p, VISION).seen).toBe(true);
    expect(canSee(c, { pos: { x: 500, y: G }, facing: -1 }, p, VISION).seen).toBe(false);
    expect(canSee(c, { pos: { x: 300, y: G }, facing: 1 }, p, VISION).seen).toBe(false); // 500 px > range
    // wall-jump shaft wall at x 3900..3940 blocks sight
    p.pos.x = 3960;
    expect(canSee(c, { pos: { x: 3800, y: G }, facing: 1 }, p, VISION).seen).toBe(false);
  });
  it('a sneaking player in grass is hidden; sneaking halves detection; running is heard', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: { x: 4400, y: G } }); // grass zone 4200..4600
    sim.add(p);
    for (let i = 0; i < 30; i++) sim.step(scriptedInput(['sneak']), FIXED_DT);
    expect(p.stealth()).toMatchObject({ sneaking: true, hidden: true, noiseRadius: 0 });
    const obs = { pos: { x: 4250, y: G }, facing: 1 as const };
    expect(canSee(ctx(), obs, p, VISION).seen).toBe(false);
    expect(canSee(ctx(), { pos: { x: 4370, y: G }, facing: 1 }, p, VISION).seen).toBe(true); // within reveal range
    for (let i = 0; i < 30; i++) sim.step(scriptedInput(['right']), FIXED_DT);
    expect(p.stealth().hidden).toBe(false);
    const s = canSee(ctx(), obs, p, VISION);
    expect(s.seen).toBe(true);
    expect(detectionRate(s, p, NINJA)).toBeGreaterThan(1 / NINJA.detectTimeFar - 1e-6);
    expect(canHear({ x: p.pos.x + 150, y: G }, p)).toBe(true);
    expect(canHear({ x: p.pos.x + 400, y: G }, p)).toBe(false);
  });
  it('assassination: behind needs sneaking, above does not, never from the front or when alert', () => {
    const { sim, ctx } = world();
    const p = new StubPlayer({ spawn: { x: 300, y: G } });
    const d = new TrainingDummy({ id: 50, pos: { x: 350, y: G }, facing: 1, awareness: 'unaware' });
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
    // sneaking behind → allowed
    sneak();
    expect(p.stealth().sneaking).toBe(true);
    expect(findAssassinationTarget(ctx(), p)).toMatchObject({ target: d, kind: 'behind' });
    // sneaking in FRONT → refused
    d.facing = -1;
    expect(findAssassinationTarget(ctx(), p)).toBeNull();
    // dropping from above, not sneaking → allowed
    stand();
    p.pos = { x: 355, y: G - 46 - 60 };
    sim.step(emptyInput(), FIXED_DT);
    expect(p.grounded).toBe(false);
    expect(p.stealth().sneaking).toBe(false);
    expect(findAssassinationTarget(ctx(), p)).toMatchObject({ target: d, kind: 'above' });
    // alert target → refused
    d.notice(ctx(), p.pos, 'hit');
    expect(findAssassinationTarget(ctx(), p)).toBeNull();
  });
});

describe('enemy seams', () => {
  it('spawnEnemies uses spawn ids; throwShuriken spawns, emits and hits', () => {
    const { sim, log, settle } = world();
    const factory: EnemyFactory = (s) => new TrainingDummy({ id: s.id, pos: s.pos, kind: s.kind, facing: s.facing, groupId: s.groupId });
    const made = spawnEnemies(sim.level, { ninja: factory, shogun: factory }, { shuriken: stubShuriken }, (a) => sim.add(a));
    expect(made.map((a) => a.id)).toEqual([900, 901, 902, 903, 904]);
    const p = new StubPlayer({ spawn: { x: 900, y: G } });
    sim.add(p);
    settle();
    const ctx = sim.context(emptyInput(), FIXED_DT);
    throwShuriken(ctx, stubShuriken, { ownerId: p.id, faction: 'player', pos: p.center(), vel: { x: COMBAT.shurikenSpeed, y: 0 }, damage: COMBAT.shurikenDamage, hitKind: 'shuriken' });
    for (let i = 0; i < 40; i++) sim.step(emptyInput(), FIXED_DT);
    expect(log.map((e) => e[0])).toEqual(expect.arrayContaining(['throw', 'projectileImpact', 'hit']));
    expect(made[0].hp()).toBe(NINJA.hp - COMBAT.shurikenDamage);
  });
  it('a shuriken resolves its earliest impact: nearest body first, and a wall before a body behind it', () => {
    const { sim, settle } = world();
    const far = new TrainingDummy({ id: 51, pos: { x: 440, y: G } }); // inserted first, but farther
    const near = new TrainingDummy({ id: 50, pos: { x: 410, y: G } });
    const walled = new TrainingDummy({ id: 52, pos: { x: 3960, y: G } }); // behind the shaft wall (x 3900..3940)
    const p = new StubPlayer({ spawn: { x: 300, y: G } });
    for (const a of [p, far, near, walled]) sim.add(a);
    settle();
    const spec = { ownerId: p.id, faction: 'player' as const, vel: { x: COMBAT.shurikenSpeed, y: 0 }, damage: COMBAT.shurikenDamage, hitKind: 'shuriken' as const };
    throwShuriken(sim.context(emptyInput(), FIXED_DT), stubShuriken, { ...spec, pos: { x: 395, y: G - 25 } }); // one step spans both bodies
    for (let i = 0; i < 5; i++) sim.step(emptyInput(), FIXED_DT);
    expect(near.log.length).toBe(1);
    expect(far.log.length).toBe(0);
    throwShuriken(sim.context(emptyInput(), FIXED_DT), stubShuriken, { ...spec, pos: { x: 3890, y: G - 25 } });
    for (let i = 0; i < 5; i++) sim.step(emptyInput(), FIXED_DT);
    expect(walled.log.length).toBe(0);
    expect(sim.projectiles[0].view().stuck).toBe(true);
  });
});
