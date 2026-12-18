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
import { NINJA_AI, NinjaActor, Squad, squadFor } from './index';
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
  it('S48: a wind-up inside flinch immunity (as right after a hurt) shows the cue on every frame a light hit is shrugged off', () => {
    let frames = 0;
    let early = 0;
    for (let k = 0; k < 20; k++) {
      const { w, n } = windup();
      // the post-hurt state: the flinch ended just before this wind-up started, its immunity still runs
      n['flinchImmunity'] = NINJA.hurtImmunity;
      for (let i = 0; i < k; i++) {
        w.player.health.invuln = 5;
        w.step();
      }
      if (n.debug().action !== 'windup') break;
      const cue = committedOf(n.view());
      if (!n.committedWindup()) early++;
      deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 1, knockback: 3 }));
      expect(n.debug().action === 'windup').toBe(cue);
      frames++;
    }
    expect(frames).toBeGreaterThan(10);
    expect(early).toBeGreaterThan(3); // frames before commitFrac, where only the immunity keeps the wind-up going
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

  it('28 impacts on one spot in 60 s (3,600 frames): one investigation, head turns, one scan per 30 s back along the path — home at the end', () => {
    const { w, n } = guard();
    let susp = 0;
    let scans = 0;
    let scanYawOk = true;
    let atPostLast900 = 0;
    const pathYaw = yawOf({ x: FROM.x - P.x, y: 0, z: FROM.z - P.z });
    const liveYaw = () => yawOf({ x: w.player.pos.x - n.pos.x, y: 0, z: w.player.pos.z - n.pos.z });
    const FRAMES = 3600;
    const due = new Set(Array.from({ length: 28 }, (_, k) => Math.floor((k * FRAMES) / 28)));
    for (let f = 0; f < FRAMES; f++) {
      if (due.has(f)) impact(w, FROM, P);
      w.step();
      if (n.awareness() === 'suspicious') susp++;
      if ((n['scanT'] as number) > 0) {
        scans++;
        // facing the line back along the path: its direction, never the player's live position
        if (Math.abs(angleDiff(n['scanYaw'] as number, pathYaw)) > 1e-6) scanYawOk = false;
      }
      if (f >= FRAMES - 900 && distXZ(n.pos, at(0, 0, 0)) < 1) atPostLast900++;
    }
    expect(n.awareness()).not.toBe('alert');
    expect(scans).toBeGreaterThan(0);
    expect(scans).toBeLessThanOrEqual(2 * Math.round(NINJA_AI.habitScanTime * 60) + 2); // ≤ one scan per 30 s
    expect(scanYawOk).toBe(true);
    expect(Math.abs(angleDiff(pathYaw, liveYaw()))).toBeGreaterThan(0.05); // the two directions differ in this fixture
    if ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.REVIEW_LOG)
      console.log(`[S44] suspicious ${susp} / ${FRAMES} frames, scan frames ${scans}, at post ${atPostLast900} / 900 of the last 900`);
    // before habituation the guard stayed suspicious ~96 % of the time (3,442 / 3,600 frames in the review)
    expect(susp).toBeLessThan(0.6 * FRAMES);
    // and it spends most of the last 15 s at its post
    expect(atPostLast900).toBeGreaterThanOrEqual(600);
  });
  it('three DIFFERENT points, each repeated once, never add up to a scan (the repeat counter is per point)', () => {
    const { w, n } = guard();
    let scanned = false;
    const pts = [at(5, 1, 5), at(-5, 1, 5), at(0, 1, 8)];
    for (const q of pts) {
      impact(w, FROM, q);
      w.run(7, emptyInput(), () => (scanned ||= (n['scanT'] as number) > 0));
    }
    for (const q of pts) {
      impact(w, FROM, q);
      w.run(1, emptyInput(), () => (scanned ||= (n['scanT'] as number) > 0));
    }
    expect(scanned).toBe(false);
  });
  it('S49: an alert ends a scan and a glance for good; a glance never overrides an ACTIVE scan; no retrigger within 30 s', () => {
    const { w, n } = guard();
    impact(w, FROM, P);
    w.run(8);
    impact(w, FROM, P);
    w.run(0.3);
    impact(w, FROM, P);
    w.run(0.3);
    impact(w, FROM, P); // the 3rd repeat: scan
    w.step();
    expect(n['scanT'] as number).toBeGreaterThan(0);
    // a 4th repeat during the scan: no glance, the scan direction is kept
    impact(w, FROM, P);
    w.step();
    expect(n['glanceT'] as number).toBe(0);
    expect(Math.abs(angleDiff(n['wantYaw'] as number, n['scanYaw'] as number))).toBeLessThan(1e-9);
    // an unrelated alert (a squad-mate's shout) mid-scan
    n.notice(w.ctx(), at(-20, 0, 0), 'group');
    expect(n['scanT'] as number).toBe(0);
    expect(n['glanceT'] as number).toBe(0);
    // through alert → searching → unaware the scan never resumes; repeats within the 30 s cooldown do not retrigger it
    let resumed = false;
    w.run(15, emptyInput(), () => (resumed ||= (n['scanT'] as number) > 0));
    for (let k = 0; k < 3; k++) {
      impact(w, FROM, P);
      w.run(0.3, emptyInput(), () => (resumed ||= (n['scanT'] as number) > 0));
    }
    expect(resumed).toBe(false);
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

// ---------------------------------------------------------------------------------------------- S47 ring search
describe('S47 — an unfinished ring search resumes; every member gets its turn', () => {
  const members = (ids: number[]) => ids.map((id, k) => ({ id, pos: at(0, 0, -5 - k), alive: () => true }));
  const platforms = () => {
    const w = setup([], at(40, 0, 40), flatLevel([solid(box3(-0.5, 0, -0.5, 0.5, 5, 0.5)), solid(box3(-0.5, 0, 5.5, 0.5, 5, 6.5))]));
    return w.sim.physics;
  };
  it('two 1 × 1 m tops at y 5: the far top (an outer slot) is assigned in the end', () => {
    const phys = platforms();
    const sq = new Squad(10);
    const ms = members([1, 2, 3, 4]);
    for (const m of ms) sq.join(m);
    sq.share(at(0, 5, 0), 0, 0);
    let t = 0;
    for (let f = 0; f < 180; f++, t += 1 / 60) for (const m of ms) sq.ringSlot(m.id, t, phys);
    const assigned = ms.filter((m) => !sq.isHolding(m.id) && sq.slots.get(m.id));
    expect(assigned.length).toBeGreaterThanOrEqual(1);
    const slot = sq.slots.get(assigned[0].id)!;
    expect(slot.y).toBeCloseTo(5, 1);
    expect(slot.z).toBeGreaterThan(5.5);
    if ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.REVIEW_LOG)
      console.log(`[S47] ${sq.candidateChecks} candidate checks in 180 steps; assigned ${assigned.length}, slot ${JSON.stringify(slot)}`);
    expect(sq.candidateChecks).toBeLessThan(200_000); // was 544,630 before the fix
  });
  it('a deliberately tiny per-step budget: every member still completes a search (resumed across steps, queue rotated)', () => {
    TACTICS.ringCheckBudget = 150;
    const phys = platforms();
    const sq = new Squad(10);
    const ms = members([1, 2, 3, 4]);
    for (const m of ms) sq.join(m);
    sq.share(at(0, 5, 0), 0, 0);
    const searched = new Set<number>();
    let t = 0;
    for (let f = 0; f < 1200 && searched.size < ms.length; f++, t += 1 / 60) {
      for (const m of ms) sq.ringSlot(m.id, t, phys);
      for (const m of ms) if ((sq['failed'] as Map<number, unknown>).has(m.id) || !sq.isHolding(m.id)) searched.add(m.id);
    }
    expect(searched.size).toBe(ms.length);
  });
});

// ---------------------------------------------------------------------------------------------- hasCorpse
describe('body discovery across classes (hasCorpse)', () => {
  /** A non-ninja enemy corpse (an archer, say), joined to the blade's squad; `expired` / `withCorpse` steer the stub. */
  const stub = (id: number, pos: Vec3, o: { expired?: boolean; withCorpse?: boolean } = {}) => {
    const a = {
      id,
      kind: 'archer',
      faction: 'enemy' as const,
      groupId: 1,
      pos: { ...pos },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      alive: () => false,
      bounds: () => ({ min: { x: pos.x - 0.35, y: pos.y, z: pos.z - 0.35 }, max: { x: pos.x + 0.35, y: pos.y + 0.4, z: pos.z + 0.35 } }),
      notice: () => {},
      awareness: () => 'unaware' as const,
      update: () => {},
      receiveHit: () => ({ applied: false, damage: 0, killed: false }),
      view: () => ({ id, kind: 'archer', pos: { ...pos }, anim: 'dead' }),
      ...(o.withCorpse === false ? {} : { corpseExpired: () => !!o.expired }),
    };
    return a;
  };
  const run = (o: { expired?: boolean; withCorpse?: boolean }) => {
    const w = setup([spawn(900, at(0, 0, 0), 0, { groupId: 1 })], at(40, 0, -40), flatLevel());
    w.run(0.05);
    const sq = squadFor(w.sim.physics, 1);
    const corpse = stub(5000, at(0, 0, 6), o);
    sq.join(corpse as unknown as Parameters<typeof sq.join>[0]);
    w.sim.add(corpse as unknown as Parameters<typeof w.sim.add>[0]); // a real actor of the Sim (placeholders are not)
    w.run(12);
    return w.events('awareness', (p) => p.enemyId === 900).map((e) => `${e.p.level}:${e.p.reason}`);
  };
  it('a dead non-ninja corpse in view is discovered — once — and found (alert: body)', () => {
    const seq = run({});
    expect(seq.filter((s) => s === 'suspicious:body').length).toBe(1);
    expect(seq).toContain('alert:body');
  });
  it('an expired corpse is not discovered', () => {
    expect(run({ expired: true })).toEqual([]);
  });
  it('a phantom that is merely gone (alive() false, no corpseExpired) is not a body', () => {
    expect(run({ withCorpse: false })).toEqual([]);
  });
});
