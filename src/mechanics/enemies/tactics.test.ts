// v2.1: review should-fix S23–S25 and the squad tactics (exposure, pincer, fairness, back-step, turtling).
import { afterEach, describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, yawOf } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { NINJA } from '../shared/tuning';
import { Squad, squadFor } from './index';
import { playerReach, ringRadius, TACTICS } from './tactics';
import { at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

const PI = Math.PI;
const saved = { ...TACTICS };
afterEach(() => Object.assign(TACTICS, saved));
type W = ReturnType<typeof setup> | ReturnType<typeof setupReal>;
const alertAll = (w: W) => {
  w.run(0.05);
  for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
};
const angle = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const squadOf = (n: number, r = 3.5) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i * 2 * PI) / n;
    return spawn(960 + i, at(Math.sin(a) * r, 0, Math.cos(a) * r), a + PI, { groupId: 10 });
  });

describe('S23 — a corpse is found only by really reaching it (3D)', () => {
  for (const h of [3, 4, 5]) {
    it(`a corpse on a suspended ${h} m platform: arriving underneath is no find — suspicious only, no alarm, no shout`, () => {
      const level = flatLevel([solid(box3(-10, h - 0.3, 6, 10, h, 12))]);
      const w = setup([spawn(900, at(0, 0, -4), 0), spawn(901, at(0, h, 6.2), 0), spawn(902, at(8, 0, -8), PI)], at(-50, 0, -50), level);
      w.sim.player = null;
      w.run(0.1);
      expect(w.ninjas[1].pos.y).toBeGreaterThan(h - 0.05);
      deliverHit(w.ctx(), w.ninjas[1], makeHit(w.player, w.ninjas[1], { kind: 'assassination', damage: NINJA.hp, knockback: 0, heavy: true }));
      w.run(15);
      const seq = w.events('awareness', (p) => p.enemyId === 900).map((e) => `${e.p.level}:${e.p.reason}`);
      expect(seq[0]).toBe('suspicious:body');
      expect(seq.some((x) => x.startsWith('alert'))).toBe(false);
      expect(w.awarenessOf(902)).toEqual([]);
    });
  }
});

describe('S24 — a low climbable wall: the hop never snaps the body down', () => {
  for (const hgt of [2.2, 2.4]) {
    it(`${hgt} m: no downward step > 0.03 m between the airborne grab and the landing on top`, () => {
      const wall: Solid = { ...solid(box3(-9, 0, 4, 9, hgt, 18)), climbable: true };
      const w = setup([spawn(900, at(0, 0, 0), 0)], at(0, hgt, 9), flatLevel([wall]));
      alertAll(w);
      const n = w.ninjas[0];
      let grabbed = false;
      let landed = false;
      let worst = 0;
      let lastY = n.pos.y;
      w.run(6, emptyInput(), () => {
        const a = n.debug().action;
        if (!grabbed && (a === 'climb' || a === 'mantle')) grabbed = true;
        if (grabbed && !landed) {
          worst = Math.max(worst, lastY - n.pos.y);
          if (n.pos.y > hgt - 0.05 && n.view().grounded) landed = true;
        }
        lastY = n.pos.y;
      });
      expect(grabbed).toBe(true);
      expect(landed).toBe(true);
      expect(worst).toBeLessThanOrEqual(0.03);
    });
  }
});

export interface TellRun {
  id: number;
  kind: string;
  start: number;
  end: number;
}
export interface Release {
  id: number;
  t: number;
  kind: 'slash' | 'throw';
  projectileId?: number;
}
export interface PlayerHit {
  attackerId: number;
  t: number;
  kind: string;
}
/**
 * S31 / S33 fairness check (pure, so a negative control can feed it synthetic data). Returns the violations.
 * - every release consumes exactly ONE telegraph run of its own kind by the same ninja, which must END at the release
 *   (|end − t| ≤ dt: the run closes on the frame the release replaces it) and last the real telegraph (± dt);
 * - every slash hit on the player falls inside the strike interval of a paired slash release by its attacker;
 * - every shuriken hit belongs to a paired throw release by its attacker whose projectile vanished on that step.
 */
export function fairnessViolations(runs: TellRun[], releases: Release[], hits: PlayerHit[], gone: Map<number, number>, dt: number): string[] {
  const bad: string[] = [];
  const used = new Set<TellRun>();
  const paired: Release[] = [];
  for (const r of [...releases].sort((a, b) => a.t - b.t)) {
    const need = r.kind === 'slash' ? NINJA.slashTelegraph : NINJA.throwTelegraph;
    const run = runs.find((x) => !used.has(x) && x.id === r.id && x.kind === r.kind && Math.abs(x.end - r.t) <= dt + 1e-6);
    if (!run) {
      bad.push(`${r.kind} release by ${r.id} at ${r.t.toFixed(3)} without its own telegraph ending there`);
      continue;
    }
    used.add(run);
    if (Math.abs(run.end - run.start - need) > dt + 1e-6) bad.push(`${r.kind} by ${r.id} at ${r.t.toFixed(3)}: tell ${(run.end - run.start).toFixed(3)} s ≠ ${need}`);
    else paired.push(r);
  }
  for (const h of hits) {
    if (h.kind === 'enemySlash') {
      const ok = paired.some((r) => r.kind === 'slash' && r.id === h.attackerId && h.t >= r.t - 1e-9 && h.t <= r.t + NINJA.slashActive + dt + 1e-6);
      if (!ok) bad.push(`slash hit by ${h.attackerId} at ${h.t.toFixed(3)} outside a paired strike`);
    } else if (h.kind === 'enemyShuriken') {
      const ok = paired.some((r) => r.kind === 'throw' && r.id === h.attackerId && r.projectileId !== undefined && gone.has(r.projectileId) && Math.abs(gone.get(r.projectileId)! - h.t) <= dt + 1e-6);
      if (!ok) bad.push(`shuriken hit by ${h.attackerId} at ${h.t.toFixed(3)} not from a paired throw`);
    }
  }
  return bad;
}

describe('fairness', () => {
  for (const size of [4, 6]) {
    it(`${size}-squad: each release consumes its own telegraph of the real duration (CharacterView.telegraph); hits tie to their strike / projectile; slashes of different ninjas never land within ${TACTICS.slashSpacing} s; ≥ 2 attackers completed attacks`, () => {
      const w = setup(squadOf(size), at(0, 0, 0), flatLevel());
      alertAll(w);
      const runs: TellRun[] = [];
      const open = new Map<number, { kind: string; start: number } | null>();
      const live = new Set<number>();
      const gone = new Map<number, number>();
      const stepStart = () => w.sim.time - 1 / 60; // events of the step just run carry the step's start time
      w.run(20, emptyInput(), () => {
        for (const n of w.ninjas) {
          const k = n.view().telegraph;
          const cur = open.get(n.id) ?? null;
          if (cur && cur.kind !== k) {
            runs.push({ id: n.id, ...cur, end: stepStart() });
            open.set(n.id, null);
          }
          if (k && !(open.get(n.id) ?? null)) open.set(n.id, { kind: k, start: stepStart() });
        }
        const now = new Set(w.sim.projectiles.map((p) => p.id));
        for (const id of live) if (!now.has(id)) gone.set(id, stepStart());
        live.clear();
        for (const id of now) live.add(id);
      });
      const dt = 1 / 60;
      const releases: Release[] = [
        ...w.events('swipe', (p) => w.ninjas.some((n) => n.id === p.ownerId)).map((e) => ({ id: e.p.ownerId as number, t: e.time, kind: 'slash' as const })),
        ...w.events('throw', (p) => w.ninjas.some((n) => n.id === p.ownerId)).map((e) => ({ id: e.p.ownerId as number, t: e.time, kind: 'throw' as const, projectileId: e.p.projectileId as number })),
      ];
      const hits: PlayerHit[] = w.events('hit', (p) => p.targetId === w.player.id && w.ninjas.some((n) => n.id === p.attackerId)).map((e) => ({ attackerId: e.p.attackerId as number, t: e.time, kind: e.p.kind as string }));
      expect(fairnessViolations(runs, releases, hits, gone, dt)).toEqual([]);
      expect(new Set(releases.map((r) => r.id)).size).toBeGreaterThanOrEqual(2);
      expect(hits.length).toBeGreaterThan(0);
      const slashes = w.events('swipe', (p) => w.ninjas.some((n) => n.id === p.ownerId));
      for (let i = 1; i < slashes.length; i++)
        if (slashes[i].p.ownerId !== slashes[i - 1].p.ownerId) expect(slashes[i].time - slashes[i - 1].time).toBeGreaterThanOrEqual(TACTICS.slashSpacing - 1e-6);
    });
  }
  it('negative control: a duplicate release 0.1 s after the first with no new tell is rejected', () => {
    const dt = 1 / 60;
    const runs: TellRun[] = [{ id: 1, kind: 'slash', start: 1, end: 1 + NINJA.slashTelegraph }];
    const ok: Release[] = [{ id: 1, kind: 'slash', t: 1 + NINJA.slashTelegraph }];
    expect(fairnessViolations(runs, ok, [], new Map(), dt)).toEqual([]);
    const dup: Release[] = [...ok, { id: 1, kind: 'slash', t: 1 + NINJA.slashTelegraph + 0.1 }];
    expect(fairnessViolations(runs, dup, [], new Map(), dt).length).toBe(1);
    // a hit outside the paired strike interval, and a shuriken hit with no vanished projectile, are rejected too
    expect(fairnessViolations(runs, ok, [{ attackerId: 1, t: 1 + NINJA.slashTelegraph + 0.5, kind: 'enemySlash' }], new Map(), dt).length).toBe(1);
    expect(fairnessViolations([], [], [{ attackerId: 1, t: 2, kind: 'enemyShuriken' }], new Map(), dt).length).toBe(1);
  });
});

describe('EXPOSURE — ringers wait outside the player’s reach, angularly separated', () => {
  it('ring radius ≥ COMBAT.softRange + body + margin; every ringer slot is that far out and ≥ ringMinSepDeg from every other member', () => {
    expect(ringRadius()).toBeGreaterThanOrEqual(playerReach() + TACTICS.exposureMargin - 1e-9);
    const w = setup(squadOf(6), at(0, 0, 0), flatLevel());
    alertAll(w);
    const sq = squadFor(w.sim.physics, 10);
    let frames = 0;
    w.run(6, emptyInput(), () => {
      w.player.health.invuln = 5;
      const c = sq.center;
      if (!c || sq.ringers.size === 0) return;
      frames++;
      const slots = [...sq.ringers].map((id) => sq.slots.get(id)).filter((s) => !!s);
      for (const s of slots) expect(distXZ(s!, c)).toBeGreaterThanOrEqual(ringRadius() - 1e-6);
      const inner = slots.filter((s) => distXZ(s!, c) < ringRadius() + 0.5);
      const b = inner.map((s) => yawOf({ x: s!.x - c.x, y: 0, z: s!.z - c.z }));
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) expect(angle(b[i], b[j])).toBeGreaterThanOrEqual((TACTICS.ringMinSepDeg * PI) / 180 - 1e-6);
    });
    expect(frames).toBeGreaterThan(60);
  });
});

describe('PINCER — the second melee attacker strikes from the opposite side, on the player’s commitment', () => {
  it('every wind-up of the non-lead attacker starts ≥ pincerMinDeg away from the lead (around the player)', () => {
    const checkedBySize = new Map<number, number>();
    // several formations (4- and 6-squads, radius 3…5 m): token rotation timing differs, so non-lead wind-ups occur
    for (const [size, r] of [[4, 3], [4, 3.5], [4, 4], [4, 4.5], [4, 5], [6, 3.5], [6, 4.5]] as const) {
    const w = setup(squadOf(size, r), at(0, 0, 0), flatLevel());
    alertAll(w);
    const sq = squadFor(w.sim.physics, 10);
    const prev = new Map<number, string>();
    w.run(15, emptyInput(), () => {
      w.player.health.invuln = 5;
      for (const n of w.ninjas) {
        const a = n.debug().action;
        if (a === 'windup' && prev.get(n.id) !== 'windup') {
          const lead = sq.leadAttacker();
          if (lead && lead.id !== n.id && sq.melee.has(n.id)) {
            const p = w.player.pos;
            const sep = angle(yawOf({ x: n.pos.x - p.x, y: 0, z: n.pos.z - p.z }), yawOf({ x: lead.pos.x - p.x, y: 0, z: lead.pos.z - p.z }));
            expect(sep).toBeGreaterThanOrEqual((TACTICS.pincerMinDeg * PI) / 180 - 0.05);
            checkedBySize.set(size, (checkedBySize.get(size) ?? 0) + 1);
          }
        }
        prev.set(n.id, a);
      }
    });
    }
    // qualifying non-lead wind-ups happen in both squad sizes
    expect(checkedBySize.get(4) ?? 0).toBeGreaterThanOrEqual(1);
    expect(checkedBySize.get(6) ?? 0).toBeGreaterThanOrEqual(1);
  });
  it('a placed pincer attacker that sees the player swing starts its telegraph at once (real player)', () => {
    // lead in front (+z), pincer behind (−z); the player swings at the lead
    const w = setupReal([spawn(960, at(0, 0, 2.2), PI, { groupId: 10 }), spawn(961, at(0, 0, -2.6), 0, { groupId: 10 })], at(0, 0, 0));
    alertAll(w);
    const pincer = w.ninjas[1];
    for (let i = 0; i < 120 && !(pincer.debug().role === 'melee' && squadFor(w.sim.physics, 10).leadAttacker()?.id === 960 && pincer.debug().seen); i++) w.step();
    w.run(0.1);
    const swing = w.sim.time;
    w.step(scriptedInput([], ['attack'], [], 0));
    let started = -1;
    w.run(0.6, emptyInput(), () => {
      if (started < 0 && pincer.debug().action === 'windup') started = w.sim.time;
    });
    expect(started).toBeGreaterThan(0);
    // at once — delayed at most by the fairness spacing to the lead attacker's slash
    expect(started - swing).toBeLessThanOrEqual(TACTICS.slashSpacing + 2 / 60);
  });
});

describe('BACK-STEP — a combo target hops out of swipes 2 and 3', () => {
  const sword = (w: W, n: ReturnType<typeof setup>['ninjas'][number], heavy = false) =>
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'swipe', damage: 1, knockback: 3, heavy }));
  it('a light sword hit → 0.3 s hop back ≈ 3 m (anim dodge, no telegraph), at most once per backstepCooldown; heavy still staggers', () => {
    TACTICS.committed = false; // the hit may land inside a committed wind-up (depth.test.ts covers that rule)
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    alertAll(w);
    w.run(0.6);
    const n = w.ninjas[0];
    const z0 = n.pos.z;
    sword(w, n);
    expect(n.debug().action).toBe('backstep');
    w.step();
    expect(n.view().anim).toBe('dodge');
    expect(n.view().telegraph).toBeUndefined();
    w.run(TACTICS.backstepTime + 0.02);
    expect(n.pos.z - z0).toBeGreaterThan(TACTICS.backstepDistIsolated * 0.8); // isolated: the short hop
    // a second light hit within the cooldown: no back-step (a normal flinch or the immunity)
    sword(w, n);
    expect(n.debug().action).not.toBe('backstep');
    // heavy during a back-step: stagger
    const b = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    alertAll(b);
    b.run(0.6);
    sword(b, b.ninjas[0]);
    b.run(0.1);
    sword(b, b.ninjas[0], true);
    expect(b.ninjas[0].debug().action).toBe('stagger');
  });
  it('a wind-up kept by the flinch immunity continues (no back-step); a shuriken never triggers it', () => {
    const w = setup([spawn(900, at(0, 0, 1.8), PI)], at(0, 0, 0), flatLevel());
    alertAll(w);
    const n = w.ninjas[0];
    deliverHit(w.ctx(), n, makeHit(w.player, n, { kind: 'shuriken', damage: 1, knockback: 0 }));
    expect(n.debug().action).toBe('hurt');
    for (let i = 0; i < 120 && n.debug().action !== 'windup'; i++) w.step();
    expect(n.debug().action).toBe('windup');
    expect(n.debug().flinchImmunity).toBeGreaterThan(0);
    sword(w, n);
    expect(n.debug().action).toBe('windup');
  });
});

describe('TURTLING — throw cooldowns run twice as fast against a player who stays put and deals no damage', () => {
  it('Squad.turtling: after turtleTime in a turtleRadius circle without damage (observed throughout); damage or a move resets it', () => {
    const sq = new Squad(1);
    for (let t = 0; t <= 2.9; t += 0.1) sq.trackPlayer(at(t < 2 ? 0 : 1, 0, 0), t);
    expect(sq.turtling(2.9)).toBe(false);
    for (let t = 3.0; t <= 3.15; t += 0.05) sq.trackPlayer(at(1, 0, 1), t);
    expect(sq.turtling(3.15)).toBe(true);
    sq.noteHurt(3.2);
    expect(sq.turtling(3.3)).toBe(false);
    sq.trackPlayer(at(5, 0, 0), 3.4);
    expect(sq.turtling(7)).toBe(false);
  });
  it('throw cooldowns run twice as fast while the squad sees the player turtling', () => {
    const decay = (turtle: boolean) => {
      TACTICS.turtle = turtle;
      const w = setup([spawn(900, at(0, 0, 12), PI)], at(-50, 0, -50), flatLevel());
      w.sim.player = null; // nothing else to do: only the cooldown changes
      w.run(0.05);
      const n = w.ninjas[0];
      const sq = squadFor(w.sim.physics, 1);
      for (let t = 0; t <= w.sim.time + 1e-9; t += 0.05) sq.trackPlayer(at(0, 0, 0), t - 3.5);
      n['throwCooldown'] = 2;
      for (let k = 0; k < 30; k++) {
        sq.trackPlayer(at(0, 0, 0), w.sim.time);
        sq['anchorSince'] = w.sim.time - 4;
        w.step();
      }
      return 2 - (n['throwCooldown'] as number);
    };
    const off = decay(false);
    const on = decay(true);
    expect(off).toBeCloseTo(0.5, 2);
    expect(on).toBeCloseTo(1.0, 2);
  });
});
