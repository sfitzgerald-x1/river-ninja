// Combat depth (plan §10.3, enemy side) and the v2.1 review follow-ups S37–S39, the distraction rule, slash
// reservations, and resting (sitting) ninjas.
import { afterEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { angleDiff, box3, distXZ, yawOf } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { COMBAT, NINJA, STEALTH } from '../shared/tuning';
import { NINJA_AI, NinjaActor, Squad, squadFor } from './index';
import { slashReach, TACTICS } from './tactics';
import { at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

const PI = Math.PI;
type W = ReturnType<typeof setup>;
const base = { ...TACTICS };
afterEach(() => Object.assign(TACTICS, base));

const seen = (n: NinjaActor, w: W, s = 0.5) => {
  let any = false;
  w.run(s, emptyInput(), () => (any ||= n.debug().seen));
  return any;
};
const light = (w: W, n: NinjaActor, kind: 'swipe' | 'shuriken' = 'swipe') => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind, damage: 1, knockback: 3 }));
const heavy = (w: W, n: NinjaActor) => deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 9, heavy: true }));
/** One alerted ninja 1.8 m in front of the stub player, stepped to `frac` of its slash telegraph. */
function windupAt(frac: number) {
  const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
  w.run(0.05);
  const n = w.ninjas[0];
  n.notice(w.ctx(), w.player.pos, 'group');
  for (let i = 0; i < 600 && n.debug().action !== 'windup'; i++) {
    w.player.health.invuln = 5;
    w.step();
  }
  expect(n.debug().action).toBe('windup');
  w.run(frac * NINJA.slashTelegraph - 1 / 60, emptyInput(), () => (w.player.health.invuln = 5));
  return { w, n };
}

// ---------------------------------------------------------------------------------------------- A1 committed
describe('A1 — committed strikes', () => {
  it('past commitFrac a LIGHT hit deals damage but the wind-up continues, no back-step, and the slash comes out', () => {
    const { w, n } = windupAt(TACTICS.commitFrac + 0.05);
    expect(n.committedWindup()).toBe(true);
    const hp = n.health.hp;
    light(w, n);
    expect(n.health.hp).toBe(hp - 1);
    expect(n.debug().action).toBe('windup');
    w.run(NINJA.slashTelegraph, emptyInput());
    expect(w.events('swipe', (p) => p.ownerId === 900).length).toBe(1);
  });
  it('a shuriken does not interrupt a committed wind-up either', () => {
    const { w, n } = windupAt(TACTICS.commitFrac + 0.05);
    light(w, n, 'shuriken');
    expect(n.debug().action).toBe('windup');
  });
  it('before commitFrac a light hit still interrupts (hurt or back-step): no slash', () => {
    const { w, n } = windupAt(TACTICS.commitFrac - 0.15);
    expect(n.committedWindup()).toBe(false);
    light(w, n);
    expect(n.debug().action).not.toBe('windup');
    w.run(NINJA.slashTelegraph * 0.6, emptyInput());
    expect(w.events('swipe', (p) => p.ownerId === 900).length).toBe(0);
  });
  it('a HEAVY hit (timed finisher, spin, riposte) interrupts a committed wind-up: stagger', () => {
    const { w, n } = windupAt(TACTICS.commitFrac + 0.2);
    heavy(w, n);
    expect(n.debug().action).toBe('stagger');
  });
  it('an assassination still kills a committed ninja', () => {
    const { w, n } = windupAt(TACTICS.commitFrac + 0.2);
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'assassination', damage: 999, knockback: 0 }));
    expect(n.alive()).toBe(false);
  });
  it('TACTICS.committed off: a light hit interrupts at any point', () => {
    TACTICS.committed = false;
    const { w, n } = windupAt(0.9);
    light(w, n);
    expect(n.debug().action).not.toBe('windup');
  });
  it('the renderer cue: anim windup + telegraph slash + animProgress ≥ commitFrac exactly while committed', () => {
    const { w, n } = windupAt(0.05);
    let frames = 0;
    for (let i = 0; i < 60 && n.debug().action === 'windup'; i++) {
      const v = n.view();
      expect(v.anim === 'windup' && v.telegraph === 'slash' && v.animProgress >= TACTICS.commitFrac - 1e-9).toBe(n.committedWindup());
      frames++;
      w.player.health.invuln = 5;
      w.step();
    }
    expect(frames).toBeGreaterThan(10);
  });
});

// ---------------------------------------------------------------------------------------------- A2 punish recovery
describe('A2 — punish recovery', () => {
  /** A ring ninja 2.7 m off the player's left (re-arm pending, no throw): the player swipes to his right, at air. */
  const scene = () => {
    const w = setupReal([spawn(900, at(-2.7, 0, 0), PI / 2)], at(0, 0, 0), flatLevel(), PI / 2);
    w.run(0.1);
    const n = w.ninjas[0];
    let pin = false;
    const hold = () => {
      w.player.health.invuln = 5;
      n['throwCooldown'] = 99;
      if (pin && n.debug().action === 'none') {
        // a unit test of the decision: keep the ninja inside its slash reach, facing the player (a ringer would walk
        // out to the exposure ring), and the player where he is (his swipe steps him away)
        n.pos.x = -2.7;
        n.pos.z = 0;
        n.yaw = n['wantYaw'] = PI / 2;
        w.player.pos.x = 0;
        w.player.pos.z = 0;
      }
    };
    n['meleeRearm'] = 5; // it attacked just now: no token for a while — unless the player gives it an opening
    n.notice(w.ctx(), w.player.pos, 'group');
    w.run(0.6, emptyInput(), hold);
    expect(n.debug().role).toBe('ring');
    pin = true;
    let windupAt = -1;
    let recoverAt = -1;
    for (let i = 0; i < 40; i++) {
      hold();
      w.step(scriptedInput([], i === 0 ? ['attack'] : [], [], PI / 2));
      const v = w.player.view();
      if (recoverAt < 0 && v.anim === 'swipe' && v.animTime >= COMBAT.swipes[0].startup + COMBAT.swipes[0].active) recoverAt = i;
      if (windupAt < 0 && n.debug().action === 'windup') windupAt = i;
    }
    return { recoverAt, windupAt, dist: distXZ(n.pos, w.player.pos) };
  };
  it('a ring ninja that sees the real player whiff inside its slash reach takes a free token at once (re-arm waived) and winds up', () => {
    const r = scene();
    expect(r.recoverAt).toBeGreaterThanOrEqual(0);
    expect(r.windupAt).toBeGreaterThanOrEqual(r.recoverAt);
    expect(r.windupAt - r.recoverAt).toBeLessThanOrEqual(3);
  });
  it('with TACTICS.punishRecovery off the same ninja waits for its re-arm', () => {
    TACTICS.punishRecovery = false;
    expect(scene().windupAt).toBe(-1);
  });
  it('slashReach is where it may start from', () => expect(slashReach()).toBeGreaterThan(NINJA.meleeRange));
});

// ---------------------------------------------------------------------------------------------- S38, S39
describe('S38 / S39', () => {
  it('S38: a placed pincer shuffling its feet keeps facing the observed player', () => {
    const w = setup([spawn(900, at(0, 0, 2.6), PI), spawn(901, at(0.9, 0, -2.6), 0)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    let waiting = 0;
    let away = 0;
    w.run(6, emptyInput(), () => {
      w.player.health.invuln = 5;
      const sq = squadFor(w.sim.physics, 1);
      const lead = sq.leadAttacker();
      for (const n of w.ninjas) {
        if (!sq.melee.has(n.id) || !lead || lead.id === n.id || n.debug().action !== 'none' || !n.debug().seen) continue;
        waiting++;
        if (Math.abs(angleDiff(n.yaw, yawOf({ x: w.player.pos.x - n.pos.x, y: 0, z: w.player.pos.z - n.pos.z }))) > PI / 2) away++;
      }
    });
    expect(waiting).toBeGreaterThan(10);
    expect(away).toBe(0);
  });
  const cornered = (d: number) => {
    // a thrower backed against a 5 m terrace edge (+z) with the player d m in front (toward −z): it cannot retreat
    const w = setup([spawn(900, at(0, 5, 9.4), PI)], at(0, 5, 9.4 - d), flatLevel([solid(box3(-10, 0, -10, 10, 5, 10))]));
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 1);
    // keep the melee tokens busy so it takes the throw role
    sq.join({ id: 999, pos: at(50, 0, 50), alive: () => true });
    sq.join({ id: 998, pos: at(-50, 0, -50), alive: () => true });
    sq.requestMelee(999);
    sq.requestMelee(998);
    let throws = 0;
    let heldThrow = 0;
    w.run(4, emptyInput(), () => {
      w.player.health.invuln = 5;
      w.player.pos.x = 0;
      w.player.pos.z = 9.4 - d;
      throws = w.events('throw', (p) => p.ownerId === 900).length;
      if (sq.throwers.has(900)) heldThrow++;
    });
    return { throws, heldThrow };
  };
  it('S39: cornered at 1 m: no throw from body-contact range', () => {
    const r = cornered(1);
    expect(r.throws).toBe(0);
  });
  it('S39: cornered at 2.5 m: a legal close throw', () => {
    const r = cornered(2.5);
    expect(r.throws).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------- S36, S37
describe('S36 / S37 — ring work is bounded; the flank point stays on the attacker\'s surface', () => {
  const pillar = () => {
    // the player on a 1 × 1 m, 5 m pillar: no ring slot within 1 m of his height exists anywhere
    const w = setup(
      Array.from({ length: 6 }, (_, k) => spawn(960 + k, at(Math.sin((k * PI) / 3) * 6, 0, Math.cos((k * PI) / 3) * 6), (k * PI) / 3 + PI, { groupId: 10 })),
      at(0, 5, 0),
      flatLevel([solid(box3(-0.5, 0, -0.5, 0.5, 5, 0.5))]),
    );
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 10);
    let ringerSteps = 0;
    let maxStep = 0;
    let holdsSeen = 0;
    w.run(10, emptyInput(), () => (w.player.health.invuln = 5));
    const total = sq.candidateChecks;
    // per-step maximum, measured in a second pass
    const w2 = setup(
      Array.from({ length: 6 }, (_, k) => spawn(960 + k, at(Math.sin((k * PI) / 3) * 6, 0, Math.cos((k * PI) / 3) * 6), (k * PI) / 3 + PI, { groupId: 10 })),
      at(0, 5, 0),
      flatLevel([solid(box3(-0.5, 0, -0.5, 0.5, 5, 0.5))]),
    );
    w2.run(0.05);
    for (const n of w2.ninjas) n.notice(w2.ctx(), w2.player.pos, 'group');
    const sq2 = squadFor(w2.sim.physics, 10);
    let last = sq2.candidateChecks;
    w2.run(10, emptyInput(), () => {
      w2.player.health.invuln = 5;
      // (after the first second: every member's FIRST search runs at once, only retries are budgeted)
      if (w2.sim.time > 1.1) maxStep = Math.max(maxStep, sq2.candidateChecks - last);
      last = sq2.candidateChecks;
      ringerSteps += sq2.ringers.size;
      for (const id of sq2.ringers) if (sq2.isHolding(id)) holdsSeen++;
    });
    return { total, maxStep, ringerSteps, holdsSeen };
  };
  it('S36: with no legal slot anywhere, members HOLD (not a destination) and the candidate work stays bounded', () => {
    const cached = pillar();
    expect(cached.holdsSeen).toBeGreaterThan(0);
    // per step: ≤ ringRepairBudget full searches (72 bearings × 2 rings × 17 inward samples each) plus, per member,
    // one kept-bearing march (17) and one fallback revalidation
    expect(cached.maxStep).toBeLessThanOrEqual(base.ringRepairBudget * 72 * 2 * 17 + 6 * (17 + 1) * 2);
    // over 10 s (600 steps, up to 6 ringers): one empty-ring scan for the centre, then holds — ≈ a dozen checks a step
    expect(cached.total).toBeLessThan(600 * 20);
  });
  it('S37: six ninjas on a 3 m-wide, 5 m-high terrace with the player never walk off it in 15 s', () => {
    const w = setup(
      [-6, -4, -2, 2, 4, 6].map((z, k) => spawn(960 + k, at(k % 2 ? 0.8 : -0.8, 5, z), z > 0 ? PI : 0, { groupId: 10 })),
      at(0, 5, 0),
      flatLevel([solid(box3(-1.5, 0, -20, 1.5, 5, 20))]),
    );
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    let minY = Infinity;
    w.run(15, emptyInput(), () => {
      w.player.health.invuln = 5;
      for (const n of w.ninjas) if (n.alive()) minY = Math.min(minY, n.pos.y);
    });
    expect(minY).toBeGreaterThan(5 - TACTICS.defensiveMaxDrop - 1e-6);
  });
});

// ---------------------------------------------------------------------------------------------- distraction
describe('distraction — a shuriken hitting a solid (STEALTH.noiseImpact)', () => {
  const throwAt = (from: Vec3, to: Vec3) => {
    const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    const l = Math.hypot(d.x, d.y, d.z);
    const input = scriptedInput([], ['throw'], [], yawOf(d));
    input.aimDir = { x: d.x / l, y: d.y / l, z: d.z / l };
    input.cameraPos = { x: from.x - (d.x / l) * 0.5, y: from.y - (d.y / l) * 0.5, z: from.z - (d.z / l) * 0.5 };
    input.cameraPitch = Math.asin(d.y / l);
    return input;
  };
  it('draws a patrolling blade to the impact point (suspicious, walks there), away from the player', () => {
    // wall at z 20; the patrol walks x −6…6 at z 14 facing +x; the player hides 14 m behind it
    const level = flatLevel([solid(box3(-10, 0, 20, 10, 4, 21))]);
    const w = setupReal([spawn(900, at(-6, 0, 14), PI / 2, { patrol: [at(-6, 0, 14), at(6, 0, 14)] })], at(0, 0, 0), level, 0);
    w.run(0.1);
    const n = w.ninjas[0];
    w.step(throwAt({ x: 0, y: 1.4, z: 0 }, { x: -2, y: 1.5, z: 20 }));
    w.run(1.2);
    const impacts = w.events('projectileImpact', (p) => p.onEntity === false);
    expect(impacts.length).toBe(1);
    const imp = impacts[0].p.pos as Vec3;
    expect(distXZ(imp, n.pos)).toBeLessThanOrEqual(STEALTH.noiseImpact + 1);
    expect(n.awareness()).toBe('suspicious');
    expect(w.events('awareness', (p) => p.enemyId === 900)[0].p.reason).toBe('noise');
    let closest = Infinity;
    w.run(5, emptyInput(), () => (closest = Math.min(closest, distXZ(n.pos, imp))));
    expect(closest).toBeLessThan(2);
    expect(n.awareness()).not.toBe('alert');
  });
  it('an alert squad ignores it', () => {
    const level = flatLevel([solid(box3(-10, 0, 20, 10, 4, 21))]);
    const w = setupReal([spawn(900, at(-6, 0, 14), PI / 2)], at(0, 0, 0), level, 0);
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    const before = n.debug().lastKnown;
    w.step(throwAt({ x: 0, y: 1.4, z: 0 }, { x: -2, y: 1.5, z: 20 }));
    w.run(1);
    expect(n.awareness()).toBe('alert');
    expect(w.events('awareness', (p) => p.enemyId === 900 && p.reason === 'noise').length).toBe(0);
    const lk = n.debug().lastKnown;
    expect(lk && before ? distXZ(lk, { x: -2, y: 0, z: 20 }) > 3 : true).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------- reservations
describe('slash reservations are authoritative (phantoms, heavy attackers)', () => {
  it('a member that reports alive() false still blocks the spacing window until cancelSlash', () => {
    const sq = new Squad(1);
    let alive = true;
    sq.join({ id: 1, pos: at(0, 0, 0), alive: () => alive });
    sq.join({ id: 2, pos: at(3, 0, 0), alive: () => true });
    sq.reserveSlash(1, 10);
    alive = false; // a phantom between portals
    expect(sq.canSlash(2, 10 + TACTICS.slashSpacing / 2)).toBe(false);
    expect(sq.canSlash(2, 10 + TACTICS.slashSpacing + 0.01)).toBe(true);
    sq.cancelSlash(1);
    expect(sq.canSlash(2, 10 + TACTICS.slashSpacing / 2)).toBe(true);
  });
  it('a reservation 0.8 s ahead (a heavy attacker\'s wind-up) is honoured the same way', () => {
    const sq = new Squad(1);
    sq.join({ id: 1, pos: at(0, 0, 0), alive: () => true });
    sq.join({ id: 2, pos: at(3, 0, 0), alive: () => true });
    sq.reserveSlash(1, 0.8);
    expect(sq.canSlash(2, 0.8 - 0.1)).toBe(false);
    expect(sq.canSlash(2, NINJA.slashTelegraph)).toBe(true); // a ninja slash landing 0.38 s earlier is fine
  });
  it('a ninja that dies or is interrupted mid wind-up cancels its reservation', () => {
    const { w, n } = windupAt(0.2);
    const sq = squadFor(w.sim.physics, 1);
    const landAt = w.sim.time + NINJA.slashTelegraph * 0.8;
    expect(sq.canSlash(12345, landAt)).toBe(false);
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 999, knockback: 3 }));
    expect(n.alive()).toBe(false);
    expect(sq.canSlash(12345, landAt)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------- resting
describe('resting ninjas (EnemySpawn.rest sit)', () => {
  const sitter = (id: number, pos: Vec3, yaw: number, groupId = 1) => spawn(id, pos, yaw, { rest: 'sit', groupId });
  it('sits at its post facing its yaw (anim sit), standing box kept', () => {
    const w = setup([sitter(900, at(0, 0, 0), 0)], at(40, 0, 40), flatLevel());
    w.run(0.5);
    const n = w.ninjas[0];
    expect(n.isSeated()).toBe(true);
    expect(n.view().anim).toBe('sit');
    expect(n.bounds().max.y - n.bounds().min.y).toBeCloseTo(1.7, 1);
  });
  it('relaxed cone: a player 10 m in front is seen by a standing guard but not by a sitter (16 × 0.6 = 9.6 m); 5 m is seen seated', () => {
    const far = at(0, 0, 10);
    const a = setup([spawn(900, at(0, 0, 0), 0)], far, flatLevel());
    expect(seen(a.ninjas[0], a)).toBe(true);
    const b = setup([sitter(900, at(0, 0, 0), 0)], far, flatLevel());
    expect(seen(b.ninjas[0], b)).toBe(false);
    const c = setup([sitter(900, at(0, 0, 0), 0)], at(0, 0, 5), flatLevel());
    expect(seen(c.ninjas[0], c)).toBe(true);
    // the narrower cone: 45° off-axis at 4 m is outside 40°
    const d = setup([sitter(900, at(0, 0, 0), 0)], at(Math.sin(PI / 4) * 4, 0, Math.cos(PI / 4) * 4), flatLevel());
    expect(seen(d.ninjas[0], d)).toBe(false);
  });
  it('stand-up window: on alert it plays standUp for standUpTime — no move or attack before it ends; a swipe lands; heavy staggers', () => {
    const w = setup([sitter(900, at(0, 0, 1.5), PI)], at(0, 0, 0), flatLevel());
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    expect(n.debug().action).toBe('standUp');
    w.step();
    expect(n.view().anim).toBe('standUp');
    const p0 = { ...n.pos };
    let windup = false;
    w.run(NINJA_AI.standUpTime - 2 / 60, emptyInput(), () => {
      w.player.health.invuln = 5;
      windup ||= n.debug().action === 'windup';
    });
    expect(windup).toBe(false);
    expect(distXZ(n.pos, p0)).toBeLessThan(0.05);
    expect(n.debug().action).toBe('standUp');
    const hp = n.health.hp;
    light(w, n, 'shuriken');
    expect(n.health.hp).toBe(hp - 1);
    const w2 = setup([sitter(900, at(0, 0, 1.5), PI)], at(0, 0, 0), flatLevel());
    w2.run(0.1);
    w2.ninjas[0].notice(w2.ctx(), w2.player.pos, 'group');
    w2.run(0.2);
    heavy(w2, w2.ninjas[0]);
    expect(w2.ninjas[0].debug().action).toBe('stagger');
  });
  it('suspicious: it only turns to look (stays seated), then stands if the suspicion lasts sitStandAfter', () => {
    const w = setup([sitter(900, at(0, 0, 0), 0)], at(40, 0, 40), flatLevel());
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), at(-4, 0, 2), 'noise');
    w.run(NINJA_AI.sitStandAfter - 0.1);
    expect(n.isSeated()).toBe(true);
    expect(n.view().anim).toBe('sit');
    expect(Math.abs(angleDiff(n.yaw, yawOf({ x: -4, y: 0, z: 2 })))).toBeLessThan(0.3);
    w.run(0.2);
    expect(n.isSeated()).toBe(false);
    expect(n.debug().action === 'standUp' || n.debug().action === 'none').toBe(true);
  });
  it('a group alert stands every sitter', () => {
    const ids = [900, 901, 902, 903];
    const w = setup(ids.map((id, k) => sitter(id, at(Math.sin((k * PI) / 2) * 1.5, 0, 20 + Math.cos((k * PI) / 2) * 1.5), (k * PI) / 2 + PI)), at(0, 0, 0), flatLevel());
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'hit'); // its own alert → shouts after NINJA.shoutDelay
    w.run(NINJA.shoutDelay + 0.1);
    for (const n of w.ninjas) expect(n.isSeated()).toBe(false);
  });
  it('assassinable from behind (sneaking) and by a plunge, like a standing ninja', () => {
    const w = setup([sitter(900, at(0, 0, 0), 0)], at(0, 0, -1.1), flatLevel());
    w.run(0.1);
    const n = w.ninjas[0];
    w.player['sneaking'] = true;
    w.step(scriptedInput(['sneak']));
    expect(n.canBeAssassinatedBy(w.player)).toBe(true);
    // a plunge: the attacker's feet above the sitter's head (the standing box is kept, so the same heights apply)
    const p = setup([sitter(900, at(0, 0, 0), 0)], at(30, 0, 30), flatLevel());
    p.run(0.1);
    const s = p.ninjas[0];
    p.player.pos.x = 0.2;
    p.player.pos.z = 0;
    p.player.pos.y = s.bounds().max.y + (COMBAT.assassinAboveMin + COMBAT.assassinAboveMax) / 2;
    expect(s.canBeAssassinatedBy(p.player)).toBe(true);
    // …and the kill is silent
    deliverHit(p.ctx(), s, makeHit(p.player, s, { kind: 'assassination', damage: 999, knockback: 0 }));
    p.step();
    expect(s.view().anim).toBe('assassinated');
  });
  it('after an unresolved search it walks back to its post and sits down again', () => {
    const w = setup([sitter(900, at(0, 0, 0), 0)], at(40, 0, 40), flatLevel());
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), at(0, 0, 8), 'hit');
    let stood = false;
    w.run(30, emptyInput(), () => (stood ||= !n.isSeated()));
    expect(stood).toBe(true);
    expect(n.awareness()).toBe('unaware');
    expect(distXZ(n.pos, at(0, 0, 0))).toBeLessThan(0.5);
    expect(n.isSeated()).toBe(true);
    expect(n.view().anim).toBe('sit');
  });
});

// ---------------------------------------------------------------------------------------------- drop attack
describe('drop attack (plan §10.4) — hand-built hits until the contract has kind drop', () => {
  /** One alerted ninja on flat ground (stub player far away). */
  const one = (extra: Parameters<typeof flatLevel>[1] = []) => {
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(0, 0, -8), flatLevel([], extra));
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    w.run(0.5, emptyInput(), () => (w.player.health.invuln = 5));
    return { w, n };
  };
  const direct = (w: W, n: NinjaActor, damage: number) =>
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage, knockback: 4, heavy: true }));
  const shock = (w: W, n: NinjaActor, kb: { x: number; z: number } = { x: 0, z: 7 }) => {
    const h = makeHit(w.player, n, { kind: 'swipe', damage: 8, knockback: 0 });
    h.knockback = { x: kb.x, y: 2, z: kb.z };
    return deliverHit(w.ctx(), n, h);
  };
  it('the direct hit staggers a blade like any heavy hit, and kills at 40', () => {
    const a = one();
    direct(a.w, a.n, 20);
    expect(a.n.debug().action).toBe('stagger');
    const b = one();
    direct(b.w, b.n, 40);
    expect(b.n.alive()).toBe(NINJA.hp > 40);
  });
  it('the shockwave is an ordinary light hit: a flinch (or a back-step), and it does NOT interrupt a committed strike', () => {
    const a = one();
    a.n['backstepCd'] = 5;
    shock(a.w, a.n);
    expect(a.n.debug().action).toBe('hurt');
    const { w, n } = windupAt(TACTICS.commitFrac + 0.1);
    shock(w, n);
    expect(n.debug().action).toBe('windup');
  });
  it('knockback toward deep water never carries the blade into it', () => {
    const { w, n } = one([{ id: 7100, kind: 'deepWater', box: box3(-5, -2, 1.2, 5, 0.5, 6) }]);
    n['backstepCd'] = 5;
    shock(w, n, { x: 0, z: 9 });
    let inside = false;
    w.run(1.5, emptyInput(), () => (inside ||= w.sim.physics.inZone(n.bounds(), 'deepWater')));
    expect(inside).toBe(false);
  });
  it('a blow from straight above leaves a sane facing (no snap to an arbitrary yaw, no NaN)', () => {
    const { w, n } = one();
    const yaw0 = n.yaw;
    const h = makeHit({ id: 77, pos: { x: n.pos.x, y: n.pos.y + 3, z: n.pos.z } }, n, { kind: 'swipe', damage: 1, knockback: 0, heavy: true });
    h.knockback = { x: 0, y: -2, z: 0 };
    h.pos = { x: n.pos.x, y: n.pos.y + 1.7, z: n.pos.z };
    deliverHit(w.ctx(), n, h);
    w.run(0.3);
    expect(Number.isFinite(n.yaw)).toBe(true);
    expect(Math.abs(angleDiff(n.yaw, yaw0))).toBeLessThan(0.5);
  });
  it('an ALERT squad looks up: a player standing on a 5 m roof edge 4 m away is seen; an unaware one does not', () => {
    const roof = solid(box3(-4, 0, 4, 4, 5, 10));
    const a = setup([spawn(900, at(0, 0, 0), 0)], at(0, 5, 4.4), flatLevel([roof]));
    a.run(0.05);
    a.ninjas[0].notice(a.ctx(), a.player.pos, 'group');
    expect(seen(a.ninjas[0], a, 1)).toBe(true);
    const b = setup([spawn(900, at(0, 0, 0), 0)], at(0, 5, 4.4), flatLevel([roof]));
    expect(seen(b.ninjas[0], b, 1)).toBe(false);
    expect(NINJA_AI.alertUpDeg).toBeGreaterThan(NINJA.visionUpDeg);
  });
});

describe('campfire: four sitters round a fire', () => {
  it('a sneaking player reaches one sitter\'s back through grass unnoticed and kills it; what the other three do is reported', () => {
    // sitters on a 1.6 m circle round (0, 0, 20), facing the fire; grass all round; the player sneaks in from −z
    const level = flatLevel([], [{ id: 7001, kind: 'grass', box: box3(-6, 0, 12, 6, 1.2, 28) }]);
    const ids = [900, 901, 902, 903];
    const w = setup(
      ids.map((id, k) => spawn(id, at(Math.sin((k * PI) / 2 + PI) * 1.6, 0, 20 + Math.cos((k * PI) / 2 + PI) * 1.6), (k * PI) / 2, { rest: 'sit', groupId: 7 })),
      at(0, 0, 10),
      level,
    );
    w.run(0.1);
    const victim = w.ninjas[0]; // at (0, 0, 18.4) facing +z (the fire): its back is toward the player
    let noticed = false;
    for (let i = 0; i < 600 && distXZ(w.player.pos, victim.pos) > 1.0; i++) {
      w.step(scriptedInput(['forward', 'sneak'], [], [], 0));
      noticed ||= w.ninjas.some((n) => n.awareness() !== 'unaware');
    }
    expect(noticed).toBe(false);
    expect(victim.canBeAssassinatedBy(w.player)).toBe(true);
    deliverHit(w.ctx(), victim, makeHit(w.player, victim, { kind: 'assassination', damage: 999, knockback: 0 }));
    expect(victim.alive()).toBe(false);
    const after: string[] = [];
    w.run(4, scriptedInput(['sneak']), () => {
      for (const n of w.ninjas.slice(1)) after.push(`${n.id}:${n.awareness()}`);
    });
    // the sitter facing the victim across the fire sees the body (12 m, inside its 40° cone) → body alarm
    const levels = new Set(after.map((a) => a.split(':')[1]));
    if (LOG) console.log('[campfire]', [...new Set(after)].join(' '), '| final', w.ninjas.slice(1).map((n) => `${n.id}:${n.awareness()}/${n.isSeated() ? 'seated' : 'up'}`).join(' '));
    expect(levels.size).toBeGreaterThan(0);
  });
});

const LOG = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.DEPTH_LOG === '1';
export const _unused = (a: Actor) => a;
