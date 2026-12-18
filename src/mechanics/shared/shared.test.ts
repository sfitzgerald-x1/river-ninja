import { describe, expect, it } from 'vitest';
import type { GameEvents, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { deliverHit, Health, knockbackFrom, makeHit } from './damage';
import { buildHudView, spawnEnemies, throwShuriken, type EnemyFactory } from './enemy';
import { angleInArc, deg, facingArc, frontRect, HitOnce, hostileTo, rectInArc, targetsInArc } from './hitbox';
import { assassinationGeometry, canHear, canSee, detectionRate, findAssassinationTarget } from './perception';
import { FREE, isPlayerActor, type MotorDirective, type PlayerCombatModule } from './player';
import { StubPlayer, stubShuriken, TrainingDummy } from './testing/stubs';
import { COMBAT, MOVE, NINJA, PLAYER, REACH } from './tuning';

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

describe('tuning envelope', () => {
  const apex = (v: number) => (v * v) / (2 * MOVE.gravity);
  it('jump heights match REACH', () => {
    expect(apex(MOVE.jumpSpeed)).toBeGreaterThan(REACH.jumpHeight - 3);
    expect(apex(MOVE.jumpSpeed) + apex(MOVE.doubleJumpSpeed)).toBeGreaterThan(REACH.doubleJumpHeight);
    expect(REACH.safeStep).toBeLessThan(REACH.jumpHeight - 20);
  });
  it('run/sprint gaps match REACH', () => {
    const h = apex(MOVE.jumpSpeed);
    const air = MOVE.jumpSpeed / MOVE.gravity + Math.sqrt((2 * h) / (MOVE.gravity * MOVE.fallGravityMul));
    expect(air * MOVE.runSpeed).toBeGreaterThan(REACH.runGap - 2);
    expect(air * MOVE.sprintSpeed).toBeGreaterThan(REACH.sprintGap);
    expect(REACH.safeRunGap).toBeLessThan(REACH.runGap);
  });
  it('dodge i-frames sit inside the dodge and beat every enemy active window', () => {
    const iframes = MOVE.dodgeIFrameEnd - MOVE.dodgeIFrameStart;
    expect(MOVE.dodgeIFrameEnd).toBeLessThan(MOVE.dodgeTime);
    expect(iframes).toBeGreaterThan(NINJA.slashActive);
    expect(PLAYER.hurtInvuln).toBeGreaterThan(PLAYER.hitstun);
  });
  it('a full combo kills a ninja; a ninja needs maxHp hits', () => {
    expect(COMBAT.swipes.reduce((s, w) => s + w.damage, 0)).toBeGreaterThanOrEqual(NINJA.hp);
    expect(PLAYER.maxHp / NINJA.slashDamage).toBe(5);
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
  it('assassination: behind or above an unaware target only', () => {
    const { sim, settle, ctx } = world();
    const p = new StubPlayer({ spawn: { x: 300, y: G } });
    const d = new TrainingDummy({ id: 50, pos: { x: 350, y: G }, facing: 1, awareness: 'unaware' });
    sim.add(p);
    sim.add(d);
    settle();
    expect(assassinationGeometry(p, d)).toBe('behind');
    expect(findAssassinationTarget(ctx(), p)).toMatchObject({ target: d, kind: 'behind' });
    d.facing = -1; // now the player is in front
    expect(findAssassinationTarget(ctx(), p)).toBeNull();
    p.pos = { x: 355, y: G - 46 - 60 }; // dropping from above
    expect(findAssassinationTarget(ctx(), p)).toMatchObject({ kind: 'above' });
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
});
