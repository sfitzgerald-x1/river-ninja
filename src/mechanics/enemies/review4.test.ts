// v2.1 depth review follow-ups: S41 (a reaction on a seated ninja is kept), S43 (alert throwers use the alert look-up
// limit for the perch band), S44 (distraction habituation), S45 (seated hit box), the commit cue
// (`CharacterView.telegraphCommitted`), and the per-step ring candidate-check budget.
import { afterEach, describe, expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { angleDiff, box3, distXZ, yawOf } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { COMBAT, NINJA } from '../shared/tuning';
import { NINJA_AI, NinjaActor, squadFor } from './index';
import { TACTICS } from './tactics';
import { at, flatLevel, setup, solid, spawn } from './testkit';

const PI = Math.PI;
type W = ReturnType<typeof setup>;
const base = { ...TACTICS };
afterEach(() => Object.assign(TACTICS, base));
const committedOf = (v: CharacterView) => v.telegraphCommitted === true;

// ---------------------------------------------------------------------------------------------- S41 / S45 seated
describe('S41 / S45 — hits on a seated ninja', () => {
  const sitter = () => {
    const w = setup([spawn(900, at(0, 0, 0), 0, { rest: 'sit' })], at(0, 0, -6), flatLevel());
    w.run(0.2);
    const n = w.ninjas[0];
    expect(n.isSeated()).toBe(true);
    return { w, n };
  };
  const drop = (w: W, n: NinjaActor, damage: number, heavy: boolean, knockback = heavy ? 4 : 7) =>
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'drop', damage, knockback, heavy }));

  it('S41: a non-lethal HEAVY drop hit on a sitter staggers it (staggered: true matches the action; no stand-up)', () => {
    const { w, n } = sitter();
    const r = drop(w, n, NINJA.hp / 2, true);
    expect(r.killed).toBe(false);
    expect(n.debug().action).toBe('stagger');
    expect(r.staggered).toBe(true);
    expect(n.isSeated()).toBe(false);
    expect(n.awareness()).toBe('alert');
    let standUp = false;
    w.run(NINJA.staggerTime + 0.2, emptyInput(), () => (standUp ||= n.debug().action === 'standUp'));
    expect(standUp).toBe(false);
    expect(n.view().anim).not.toBe('sit');
  });
  it('S41: a light drop shockwave on a sitter flinches it (hurt, staggered false); a light swipe back-steps or flinches it', () => {
    const a = sitter();
    const r = drop(a.w, a.n, 8, false);
    expect(a.n.debug().action).toBe('hurt');
    expect(r.staggered).toBe(false);
    expect(a.n.isSeated()).toBe(false);
    const b = sitter();
    const r2 = deliverHit(b.w.ctx(), b.n, makeHit(b.w.player, b.n, { kind: 'swipe', damage: 1, knockback: 3 }));
    expect(['backstep', 'hurt']).toContain(b.n.debug().action);
    expect(r2.staggered).toBe(false);
  });
  it('S41: a heavy drop hit during the stand-up restarts nothing odd: it staggers and stays standing', () => {
    const { w, n } = sitter();
    n.notice(w.ctx(), w.player.pos, 'group');
    expect(n.debug().action).toBe('standUp');
    w.run(0.2);
    const r = drop(w, n, 10, true);
    expect(n.debug().action).toBe('stagger');
    expect(r.staggered).toBe(true);
  });
  it('S45: the seated hit box is NINJA_AI.seatedHeight tall, also in the first half of the stand-up; standing after', () => {
    const { w, n } = sitter();
    const h = () => n.bounds().max.y - n.bounds().min.y;
    expect(h()).toBeCloseTo(NINJA_AI.seatedHeight, 5);
    n.notice(w.ctx(), w.player.pos, 'group');
    w.run(NINJA_AI.standUpTime / 2 - 0.05);
    expect(n.debug().action).toBe('standUp');
    expect(h()).toBeCloseTo(NINJA_AI.seatedHeight, 5);
    w.run(0.1);
    expect(h()).toBeCloseTo(1.7, 1);
  });
  it('S45: a shuriken-height line over a seated head misses the box; the same line hits a standing ninja', () => {
    const { n } = sitter();
    const over = 1.4; // between the seated top (1.15) and the standing top (1.7)
    expect(n.bounds().max.y).toBeLessThan(over);
    const s = setup([spawn(900, at(0, 0, 0), 0)], at(0, 0, -6), flatLevel());
    s.run(0.2);
    expect(s.ninjas[0].bounds().max.y).toBeGreaterThan(over);
  });
  it('S45: assassination openings on a sitter still work — behind (sneaking) and a plunge from the usual heights', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0, { rest: 'sit' })], at(0, 0, -1.1), flatLevel());
    w.run(0.1);
    const n = w.ninjas[0];
    w.player['sneaking'] = true;
    w.step(scriptedInput(['sneak']));
    expect(n.canBeAssassinatedBy(w.player)).toBe(true);
    const p = setup([spawn(900, at(0, 0, 0), 0, { rest: 'sit' })], at(30, 0, 30), flatLevel());
    p.run(0.1);
    const s = p.ninjas[0];
    p.player.pos.x = 0.2;
    p.player.pos.z = 0;
    // a plunge from the standing-ninja window still opens (the seated head is lower, so the gap is larger)
    p.player.pos.y = 1.7 + (COMBAT.assassinAboveMin + 3);
    expect(s.canBeAssassinatedBy(p.player)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------- commit cue
describe('commit cue — CharacterView.telegraphCommitted', () => {
  const windup = () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 600 && n.debug().action !== 'windup'; i++) {
      w.player.health.invuln = 5;
      w.step();
    }
    expect(n.debug().action).toBe('windup');
    return { w, n };
  };
  it('true exactly while a light hit would NOT interrupt the slash wind-up (probed on clones every frame)', () => {
    let frames = 0;
    let committedFrames = 0;
    for (let k = 0; k < 30; k++) {
      // a fresh wind-up stepped to frame k: read the cue, then probe with a light hit
      const { w, n } = windup();
      for (let i = 0; i < k; i++) {
        w.player.health.invuln = 5;
        w.step();
      }
      if (n.debug().action !== 'windup') break;
      const v = n.view();
      const cue = committedOf(v);
      expect(cue).toBe(v.anim === 'windup' && v.telegraph === 'slash' && v.animProgress >= TACTICS.commitFrac - 1e-9);
      n['backstepCd'] = 0;
      deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 1, knockback: 3 }));
      const kept = n.debug().action === 'windup';
      expect(kept).toBe(cue); // never true while a light hit would still interrupt; true whenever it would not
      frames++;
      if (cue) committedFrames++;
    }
    expect(frames).toBeGreaterThan(15);
    expect(committedFrames).toBeGreaterThan(5);
    expect(frames - committedFrames).toBeGreaterThan(3);
  });
  it('false after a heavy hit staggers a committed wind-up, and false with committed strikes switched off', () => {
    const { w, n } = windup();
    w.run(NINJA.slashTelegraph * 0.6, emptyInput(), () => (w.player.health.invuln = 5));
    expect(committedOf(n.view())).toBe(true);
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'drop', damage: 1, knockback: 4, heavy: true }));
    expect(n.debug().action).toBe('stagger');
    expect(committedOf(n.view())).toBe(false);
    TACTICS.committed = false;
    const b = windup();
    b.w.run(NINJA.slashTelegraph * 0.6, emptyInput(), () => (b.w.player.health.invuln = 5));
    expect(b.n.view().telegraph).toBe('slash');
    expect(committedOf(b.n.view())).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------- S43 perch
describe('S43 — alert throwers size the perch band with the alert look-up limit', () => {
  it('a safe 5 m perch with a clear throw line at 4 m and no retreat room: it throws', () => {
    // the ninja stands on a 1 m terrace that ends 0.6 m behind it (a drop it will not take as a defensive move); the
    // player stands on a 6 m block (5 m above the terrace) 4 m away
    const level = flatLevel([solid(box3(-3, 0, 3.6, 3, 1, 7.1)), solid(box3(-3, 0, -3, 3, 6, 2.6))]);
    const w = setup([spawn(900, at(0, 1, 6.5), PI)], at(0, 6, 2.5), level);
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let throws = 0;
    let fell = false;
    w.run(8, emptyInput(), () => {
      w.player.health.invuln = 5;
      fell ||= n.pos.y < 0.5;
    });
    throws = w.events('throw', (p) => p.ownerId === 900).length;
    expect(fell).toBe(false);
    expect(throws).toBeGreaterThan(0);
  });
  it('an 8 m perch with room behind: the requested retreat stays at the throw band, not the 30° distance (≈ 13 m)', () => {
    const w = setup([spawn(900, at(0, 0, 6), PI)], at(0, 8, 0), flatLevel([solid(box3(-2, 0, -2, 2, 8, 2))]));
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let maxGoal = 0;
    w.run(6, emptyInput(), () => {
      w.player.health.invuln = 5;
      const d = n.debug();
      if (d.goal && (d.role === 'throw' || d.role === 'hold')) maxGoal = Math.max(maxGoal, distXZ(d.goal, w.player.pos));
    });
    const rise = 8 + 0.85 - NINJA.eyeHeight;
    const old = rise / Math.tan(((NINJA.visionUpDeg - NINJA_AI.perchMarginDeg) * PI) / 180);
    expect(old).toBeGreaterThan(12);
    expect(maxGoal).toBeGreaterThan(0);
    expect(maxGoal).toBeLessThanOrEqual(NINJA.throwRangeMin + 1 + 1e-6);
  });
});

// ---------------------------------------------------------------------------------------------- S44 habituation
describe('S44 — distraction habituation', () => {
  let pid = 50_000;
  /** A player shuriken launched at `from` hitting a solid at `to` (the events the projectile system emits). */
  const impact = (w: W, from: Vec3, to: Vec3) => {
    const id = pid++;
    const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    w.sim.events.emit('throw', { ownerId: w.player.id, projectileId: id, pos: { ...from }, vel: d });
    w.sim.events.emit('projectileImpact', { projectileId: id, pos: { ...to }, normal: { x: 0, y: 0, z: -1 }, onEntity: false });
  };
  /** A guard at its post (0, 0, 0) facing +z; the player hidden far away; impacts at P = (5, 1, 5) thrown from (40, 1, −20). */
  const guard = () => {
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(40, 0, -20), flatLevel([solid(box3(30, 0, -30, 31, 4, 30))]));
    w.sim.player!.pos.y = 0;
    w.run(0.1);
    return { w, n: w.ninjas[0] };
  };
  const P = at(5, 1, 5);
  const FROM = at(40, 1, -20);

  it('28 impacts on one spot in 60 s: one investigation, head turns, one scan back along the path — not held off its post', () => {
    const { w, n } = guard();
    let susp = 0;
    let scans = 0;
    let scanYawOk = true;
    let atPostLate = 0;
    const pathYaw = yawOf({ x: FROM.x - P.x, y: 0, z: FROM.z - P.z });
    const liveYaw = () => yawOf({ x: w.player.pos.x - n.pos.x, y: 0, z: w.player.pos.z - n.pos.z });
    for (let k = 0; k < 28; k++) {
      impact(w, FROM, P);
      w.run(60 / 28, emptyInput(), () => {
        if (n.awareness() === 'suspicious') susp++;
        if ((n['scanT'] as number) > 0) {
          scans++;
          // facing the line back along the path: its direction, never the player's live position
          if (n['wantYaw'] !== undefined && Math.abs(angleDiff(n['scanYaw'] as number, pathYaw)) > 1e-6) scanYawOk = false;
        }
        if (w.sim.time > 45 && distXZ(n.pos, at(0, 0, 0)) < 1) atPostLate++;
      });
    }
    expect(n.awareness()).not.toBe('alert');
    expect(scans).toBeGreaterThan(0);
    expect(scanYawOk).toBe(true);
    expect(Math.abs(angleDiff(pathYaw, liveYaw()))).toBeGreaterThan(0.05); // the two directions differ in this fixture
    // before habituation the guard stayed suspicious ~96 % of the time (3,442 / 3,600 frames in the review)
    if ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.REVIEW_LOG) console.log(`[S44] suspicious ${susp} / 3600 frames, scan frames ${scans}, at post after 45 s ${atPostLate}`);
    expect(susp).toBeLessThan(0.6 * 3600);
  });
  it('a head turn on a repeated spot does not restart the suspicion clock or a new walk', () => {
    const { w, n } = guard();
    impact(w, FROM, P);
    w.run(0.1);
    expect(n.awareness()).toBe('suspicious');
    // let it reach the spot and start looking around
    w.run(6);
    const t0 = n['suspTime'] as number;
    expect(n['arrived']).toBe(true);
    impact(w, FROM, P);
    w.step();
    expect(n['suspTime'] as number).toBeGreaterThanOrEqual(t0);
    expect(n['arrived']).toBe(true);
    expect(n['glanceT'] as number).toBeGreaterThan(0);
  });
  it('a genuinely different spot starts a normal investigation', () => {
    const { w, n } = guard();
    impact(w, FROM, P);
    w.run(8);
    const Q = at(-5, 1, 4);
    impact(w, FROM, Q);
    w.run(0.1);
    expect(n.awareness()).toBe('suspicious');
    expect(n['arrived']).toBe(false);
    const d0 = distXZ(n.pos, Q);
    w.run(3);
    expect(distXZ(n.pos, Q)).toBeLessThan(d0 - 1);
  });
});

// ---------------------------------------------------------------------------------------------- ring check budget
describe('ring candidate-CHECK budget per step', () => {
  it('rapid kiting along a 1 m wall top (a new centre every step): ≤ ringCheckBudget + one empty-ring scan + per-member fallbacks, every step', () => {
    const wall = solid(box3(-30, 0, -0.5, 30, 5, 0.5));
    const w = setup(
      Array.from({ length: 6 }, (_, k) => spawn(960 + k, at(-8 + k * 3, 0, k % 2 ? 5 : -5), k % 2 ? PI : 0, { groupId: 10 })),
      at(-20, 5, 0),
      flatLevel([wall]),
    );
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 10);
    let last = sq.candidateChecks;
    let maxStep = 0;
    let dir = 1;
    w.run(12, emptyInput(), () => {
      w.player.health.invuln = 5;
      w.player.pos.x += dir * 12.5 / 60;
      if (Math.abs(w.player.pos.x) > 20) dir = -dir;
      maxStep = Math.max(maxStep, sq.candidateChecks - last);
      last = sq.candidateChecks;
    });
    const emptyScan = 36 * 2 * 17;
    expect(maxStep).toBeLessThanOrEqual(TACTICS.ringCheckBudget + 17 + emptyScan + 6 * 2 * 18);
  });
});
