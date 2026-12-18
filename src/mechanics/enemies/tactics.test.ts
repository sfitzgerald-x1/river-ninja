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

describe('fairness', () => {
  for (const size of [4, 6]) {
    it(`${size}-squad: every hit on the player follows a telegraph of its real duration (CharacterView.telegraph); slashes of different ninjas never land within ${TACTICS.slashSpacing} s`, () => {
      const w = setup(squadOf(size), at(0, 0, 0), flatLevel());
      alertAll(w);
      const tel = new Map<number, { t: number; k: string | undefined }[]>();
      w.run(20, emptyInput(), () => {
        w.player.health.invuln = 0;
        if (!w.player.alive()) return;
        for (const n of w.ninjas) {
          const arr = tel.get(n.id) ?? [];
          arr.push({ t: w.sim.time, k: n.view().telegraph });
          tel.set(n.id, arr);
        }
      });
      const hits = w.events('hit', (p) => p.targetId === w.player.id && w.ninjas.some((n) => n.id === p.attackerId));
      expect(hits.length).toBeGreaterThan(0);
      for (const h of hits) {
        const kind = h.p.kind === 'enemySlash' ? 'slash' : 'throw';
        const need = Math.round((kind === 'slash' ? NINJA.slashTelegraph : NINJA.throwTelegraph) * 60) - 1;
        const frames = (tel.get(h.p.attackerId as number) ?? []).filter((f) => f.t <= h.time + 1e-9 && f.t >= h.time - 3);
        let run = 0;
        let best = 0;
        for (const f of frames) {
          run = f.k === kind ? run + 1 : 0;
          best = Math.max(best, run);
        }
        expect(best, `hit at ${h.time.toFixed(2)} by ${h.p.attackerId}`).toBeGreaterThanOrEqual(need);
      }
      const slashes = w.events('swipe', (p) => w.ninjas.some((n) => n.id === p.ownerId));
      for (let i = 1; i < slashes.length; i++)
        if (slashes[i].p.ownerId !== slashes[i - 1].p.ownerId) expect(slashes[i].time - slashes[i - 1].time).toBeGreaterThanOrEqual(TACTICS.slashSpacing - 1e-6);
    });
  }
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
    const w = setup(squadOf(4), at(0, 0, 0), flatLevel());
    alertAll(w);
    const sq = squadFor(w.sim.physics, 10);
    const prev = new Map<number, string>();
    let checked = 0;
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
            checked++;
          }
        }
        prev.set(n.id, a);
      }
    });
    expect(checked).toBeGreaterThanOrEqual(1);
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
    expect(n.pos.z - z0).toBeGreaterThan(TACTICS.backstepDist * 0.8);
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
  it('Squad.turtling: after turtleTime in a turtleRadius circle without damage; damage or a move resets it', () => {
    const sq = new Squad(1);
    sq.trackPlayer(at(0, 0, 0), 0);
    sq.trackPlayer(at(1, 0, 0), 2);
    expect(sq.turtling(2.9)).toBe(false);
    sq.trackPlayer(at(1, 0, 1), 3.1);
    expect(sq.turtling(3.1)).toBe(true);
    sq.noteHurt(3.2);
    expect(sq.turtling(4)).toBe(false);
    sq.trackPlayer(at(5, 0, 0), 7);
    expect(sq.turtling(7)).toBe(false);
  });
  it('a standing player draws more throws with TACTICS.turtle on', () => {
    const throws = (on: boolean) => {
      TACTICS.turtle = on;
      const w = setup([spawn(900, at(0, 0, 12), PI)], at(0, 5, 0), flatLevel([solid(box3(-1, 0, -1, 1, 5, 1))]));
      alertAll(w);
      w.run(20, emptyInput(), () => (w.player.health.invuln = 5));
      return w.events('throw', (p) => p.ownerId === 900).length;
    };
    const off = throws(false);
    const on = throws(true);
    expect(on).toBeGreaterThan(off);
  });
});
