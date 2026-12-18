// Heavy v1 review (reviewer 941c2d9d on 6052706): one regression per finding. B1 the lunge leaves no velocity behind,
// B2 every attack (the shove too) through the squad, B3 no lunge into a gap, S1 bodies after a roll through the lunge,
// S3 the blade swept every lunge step, S4 the cleave can be sidestepped, S5 the shove queue expires, S7 the drop-attack
// response; S8 natural-selection positives, standing-hit controls, contiguous windows, the commit cue per frame.
import { describe, expect, it } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { passesThroughBodies } from '../shared/separation';
import { HEAVY, MOVE } from '../shared/tuning';
import { aimed } from './bots';
import { HEAVY_AI, type HeavyActor } from './heavy';
import { alertOn, at, flatLevel, gateLevel, setup, setupReal, solid, spawn, type World } from './testkit';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const heavyHits = (w: World, h: HeavyActor) => w.events('hit', (p) => p.attackerId === h.id && p.targetId === w.player.id);
const hitHeavy = (w: World, h: HeavyActor, spec: { kind: 'swipe' | 'spin' | 'drop' | 'shuriken'; damage: number; poise: number; heavy?: boolean }) =>
  deliverHit(w.ctx(), h, makeHit(w.player, h, { kind: spec.kind, damage: spec.damage, poiseDamage: spec.poise, heavy: spec.heavy ?? false, knockback: 3 }));
function longestRun(ks: number[]): number {
  const set = new Set(ks);
  let best = 0;
  for (const k of ks) {
    if (set.has(k - 1)) continue;
    let n = 0;
    while (set.has(k + n)) n++;
    best = Math.max(best, n);
  }
  return best;
}

describe('B1 — no velocity survives the thrust', () => {
  for (const scale of [1, 0.5, 0.35]) {
    it(`unobstructed whiff at dt × ${scale}: exactly ${HEAVY.thrust.lunge} m of travel, then still through the whole recovery`, () => {
      const dt = DT * scale;
      const w = setupReal([spawn(301, at(0, 0, 5), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const h = w.heavies[0];
      expect(h.debugStartAttack('thrust', w.ctx())).toBe(true);
      const from = { ...h.pos };
      let n = 0;
      // the player sprints sideways out of the lane from 0.35 s after the tell (a whiff)
      while (h.debug().action !== 'recover' && n < 2000) {
        w.step(n * dt > 0.35 ? scriptedInput(['left', 'sprint'], [], [], 0) : emptyInput(), dt);
        n++;
      }
      expect(heavyHits(w, h)).toHaveLength(0);
      const atRecover = { ...h.pos };
      expect(distXZ(from, atRecover)).toBeCloseTo(HEAVY.thrust.lunge, 2);
      while (h.debug().action === 'recover' && n < 4000) {
        w.step(emptyInput(), dt);
        n++;
      }
      expect(distXZ(atRecover, h.pos)).toBeLessThan(0.02);
      const atEnd = { ...h.pos };
      w.run(1);
      expect(distXZ(atEnd, h.pos)).toBeLessThanOrEqual(HEAVY.walkSpeed * 1.15 + 0.05); // afterwards: walking pace at most, no coasting
    });
  }

  it('a lethal hit mid-thrust: the corpse stops; a poise break mid-thrust: the stagger stands still', () => {
    for (const lethal of [true, false]) {
      const w = setup([spawn(301, at(0, 0, 6), Math.PI)], at(4, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const h = w.heavies[0];
      h.debugStartAttack('thrust', w.ctx());
      Object.assign(w.player.pos, { x: 0, y: 0, z: 0 });
      while (h.debug().lunged < 1.5) w.step();
      hitHeavy(w, h, lethal ? { kind: 'spin', damage: 9999, poise: 0, heavy: true } : { kind: 'spin', damage: 1, poise: HEAVY.poise, heavy: true });
      const at0 = { ...h.pos };
      w.run(0.5);
      expect(distXZ(at0, h.pos), lethal ? 'corpse' : 'stagger').toBeLessThan(0.05);
      expect(Math.hypot(h.vel.x, h.vel.z)).toBeLessThan(0.01);
    }
  });
});

describe('B2 — every attack (the shove too) through the squad: active frames spaced, ≤ 2 wind-ups at once', () => {
  for (const third of [false, true]) {
    it(`real player mashing (every 7th frame) at heavies 301 / 302 at (∓0.6, 0, 3.8)${third ? ' + 303 at (1.8, 0, 6.2)' : ''}`, () => {
      const spawns = [spawn(301, at(-0.6, 0, 3.8), Math.PI), spawn(302, at(0.6, 0, 3.8), Math.PI)];
      if (third) spawns.push(spawn(303, at(1.8, 0, 6.2), Math.PI));
      const w = setupReal(spawns, at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      for (const h of w.heavies) alertOn(w, h as never);
      const actives: { id: number; t: number }[] = [];
      const prev = new Map<number, string>();
      let worstWindups = 0;
      let n = 0;
      w.run(20, () => {
        n++;
        const t = w.heavies.filter((h) => h.alive()).sort((a, b) => distXZ(a.pos, w.player.pos) - distXZ(b.pos, w.player.pos))[0];
        if (!t) return emptyInput();
        return n % 7 === 0 ? aimed(w.player, t, [], ['attack']) : aimed(w.player, t, []);
      }, () => {
        let wind = 0;
        for (const h of w.heavies) {
          const a = h.debug().action;
          if (a === 'windup') wind++;
          if (a === 'active' && prev.get(h.id) !== 'active') actives.push({ id: h.id, t: w.sim.time });
          prev.set(h.id, a);
        }
        worstWindups = Math.max(worstWindups, wind);
      });
      const shoves = w.events('enemyTelegraph', (p) => p.kind === 'slash').length;
      expect(shoves).toBeGreaterThan(0); // the fixture really exercises shoves
      expect(actives.length).toBeGreaterThan(3);
      const bad: string[] = [];
      for (let i = 0; i < actives.length; i++)
        for (let j = i + 1; j < actives.length; j++)
          if (actives[i].id !== actives[j].id && Math.abs(actives[i].t - actives[j].t) < 0.25 - 1e-6) bad.push(`${actives[i].id}@${actives[i].t.toFixed(3)} ${actives[j].id}@${actives[j].t.toFixed(3)}`);
      expect(bad).toEqual([]);
      expect(worstWindups).toBeLessThanOrEqual(2);
    });
  }
});

describe('B3 — the lunge never drops into a gap', () => {
  const run = (solids: ReturnType<typeof solid>[]) => {
    const w = setup([spawn(301, at(0, 5.001, 5), Math.PI)], at(0, 5.02, 0), flatLevel(solids), 0);
    w.run(0.05);
    const h = w.heavies[0];
    h.debugStartAttack('thrust', w.ctx());
    let minY = Infinity;
    w.run(2.5, undefined, () => (minY = Math.min(minY, h.pos.y)));
    return { w, h, minY };
  };
  it('split platforms (z 2…7 and −4…0.45, both 5 m high): it stops at the edge, never falls', () => {
    const r = run([solid(box3(-3, 0, 2, 3, 5, 7)), solid(box3(-3, 0, -4, 3, 5, 0.45))]);
    expect(r.minY).toBeGreaterThan(4.9);
    expect(r.h.pos.z).toBeGreaterThanOrEqual(2 - 0.05);
  });
  it('control: a solid bridge → it lunges up to the player', () => {
    const r = run([solid(box3(-3, 0, -4, 3, 5, 7))]);
    expect(r.minY).toBeGreaterThan(4.9);
    expect(r.h.pos.z).toBeLessThan(1.2);
    expect(heavyHits(r.w, r.h).length).toBe(1);
  });
  it(`control: a lower platform within a step (${MOVE.stepHeight} m) → it lunges down onto it; a deeper one → it stops`, () => {
    const low = run([solid(box3(-3, 0, 2, 3, 5, 7)), solid(box3(-3, 0, -4, 3, 5 - MOVE.stepHeight + 0.1, 2))]);
    expect(low.h.pos.z).toBeLessThan(1.2);
    const deep = run([solid(box3(-3, 0, 2, 3, 5, 7)), solid(box3(-3, 0, -4, 3, 3.5, 2))]);
    expect(deep.minY).toBeGreaterThan(4.9);
  });
  it('the thrust is not chosen when only a gap leads to the player (selection uses the lunge predicate)', () => {
    // a 4 m gap: no supported path brings the blade to him
    const w = setup([spawn(301, at(0, 5.001, 8), Math.PI)], at(0, 5.02, 1.5), flatLevel([solid(box3(-3, 0, 6, 3, 5, 10)), solid(box3(-3, 0, -2, 3, 5, 2))]), 0);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    w.run(6);
    expect(w.events('enemyTelegraph', (p) => p.kind === 'thrust')).toHaveLength(0);
    expect(w.heavies[0].pos.y).toBeGreaterThan(4.9);
  });
});

describe('S1 — a roll ending inside an active lunge: bodies resolve, never a hit in i-frames', () => {
  it('real player rolls toward the lunging heavy; after its i-frames the overlap clears within 4 frames', () => {
    let worstOverlapFrames = 0;
    for (let k = 0; k < 10; k++) {
      const w = setupReal([spawn(301, at(0, 0, 4.5), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const h = w.heavies[0];
      h.debugStartAttack('thrust', w.ctx());
      const press = steps(HEAVY.thrust.telegraph) - k;
      let i = 0;
      let overlapRun = 0;
      w.run(HEAVY.thrust.telegraph + 1.5, () => (i++ === press ? scriptedInput(['forward'], ['dodge']) : undefined), () => {
        const pb = w.player.bounds();
        const overlap = distXZ(w.player.pos, h.pos) < HEAVY.radius + (pb.max.x - pb.min.x) / 2 - 0.05;
        if (overlap && !passesThroughBodies(w.player)) overlapRun++;
        else overlapRun = 0;
        worstOverlapFrames = Math.max(worstOverlapFrames, overlapRun);
      });
      // a hit, if any, was not taken inside i-frames (the kit applies none then)
      for (const e of w.events('playerDamaged')) expect(e.p.amount).toBeGreaterThan(0);
    }
    expect(worstOverlapFrames).toBeLessThanOrEqual(4);
  });
});

describe('S3 — the blade is swept every lunge step (the last one too)', () => {
  for (const d of [HEAVY.thrust.minRange, HEAVY.thrust.maxRange]) {
    it(`a stationary aligned player at ${d} m is hit`, () => {
      const w = setup([spawn(301, at(0, 0, d), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const h = w.heavies[0];
      h.debugStartAttack('thrust', w.ctx());
      w.run(HEAVY.thrust.telegraph + HEAVY.thrust.active + 0.3);
      expect(heavyHits(w, h)).toHaveLength(1);
    });
  }
  it('a player behind the first opposing solid in the lane is not hit', () => {
    const w = setup([spawn(301, at(0, 0, 6), Math.PI)], at(0, 0, 0), flatLevel([solid(box3(-3, 0, 2.2, 3, 3, 2.6))]), 0);
    w.run(0.05);
    const h = w.heavies[0];
    h.debugStartAttack('thrust', w.ctx());
    w.run(HEAVY.thrust.telegraph + HEAVY.thrust.active + 0.3);
    expect(heavyHits(w, h)).toHaveLength(0);
    expect(h.pos.z).toBeGreaterThan(2.6 + HEAVY.radius - 0.05);
  });
});

describe('S4 — the cleave can be sidestepped (it tracks at HEAVY.cleaveTurnRate during its wind-up)', () => {
  for (const d of [2.2, 3]) {
    it(`real motor at ${d} m: strafing from 15 frames after the tell → not hit; standing still → hit`, () => {
      const go = (move: boolean) => {
        const w = setupReal([spawn(301, at(0, 0, d), Math.PI)], at(0, 0, 0), flatLevel(), 0);
        w.run(0.05);
        const h = w.heavies[0];
        h.debugStartAttack('cleave', w.ctx());
        let i = 0;
        w.run(HEAVY.cleave.telegraph + HEAVY.cleave.active + 0.3, () => (move && i++ >= 15 ? scriptedInput(['right'], [], [], 0) : emptyInput()));
        return heavyHits(w, h).length;
      };
      expect(go(true)).toBe(0);
      expect(go(false)).toBe(1);
    });
  }
});

describe('S5 — the shove queue expires', () => {
  it(`a shove earned ${HEAVY.spamWindow} s ago no longer opens the next encounter; one earned during a committed strike fires from its recovery`, () => {
    const w = setup([spawn(301, at(0, 0, 4.5), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const h = w.heavies[0];
    h.debugStartAttack('cleave', w.ctx());
    // three light hits during the committed wind-up queue a shove; it fires from the recovery once in range
    for (let k = 0; k < HEAVY.spamHits; k++) hitHeavy(w, h, { kind: 'swipe', damage: 1, poise: 8 });
    expect(h.debug().shoveQueued).toBe(true);
    w.run(HEAVY.cleave.telegraph + HEAVY.cleave.active + 0.05);
    expect(h.debug().shoveQueued).toBe(true); // held through the strike
    // expiry: a fresh heavy, the player out of shove range
    const w2 = setup([spawn(301, at(0, 0, 9), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w2.run(0.05);
    const h2 = w2.heavies[0];
    for (let k = 0; k < HEAVY.spamHits; k++) hitHeavy(w2, h2, { kind: 'swipe', damage: 1, poise: 1 });
    expect(h2.debug().shoveQueued).toBe(true);
    w2.run(HEAVY.spamWindow + 0.1, () => scriptedInput(['back']));
    expect(h2.debug().shoveQueued).toBe(false);
  });
  it('the spam predicate: light swipes and a drop shockwave count; spins, direct drops and shuriken do not', () => {
    const w = setup([spawn(301, at(0, 0, 9), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const h = w.heavies[0];
    hitHeavy(w, h, { kind: 'spin', damage: 1, poise: 5 });
    hitHeavy(w, h, { kind: 'drop', damage: 1, poise: 5, heavy: true });
    hitHeavy(w, h, { kind: 'shuriken', damage: 1, poise: 1 });
    expect(h.debug().spam).toBe(0);
    hitHeavy(w, h, { kind: 'swipe', damage: 1, poise: 1 });
    hitHeavy(w, h, { kind: 'drop', damage: 1, poise: 1 });
    expect(h.debug().spam).toBe(2);
  });
});

describe('S7 — the drop-attack response (hand-emitted dropStart)', () => {
  const emitDrop = (w: World, to: { x: number; y: number; z: number }, radius = 2.2) =>
    w.sim.events.emit('dropStart', { ownerId: w.player.id, from: { x: to.x, y: to.y + 6, z: to.z }, to: { ...to }, duration: 0.35, radius });
  it('an uncommitted heavy inside the landing ring steps out of it at walk speed; one outside it does nothing', () => {
    const w = setup([spawn(301, at(0, 0, 10), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const h = w.heavies[0];
    alertOn(w, h as never);
    w.run(0.5); // past its alert flourish, still walking in (beyond every attack band)
    const ring = { x: h.pos.x + 0.5, y: 0, z: h.pos.z };
    emitDrop(w, ring);
    w.step();
    expect(h.debug().evading).toBe(true);
    const d0 = distXZ(h.pos, ring);
    w.run(0.6);
    expect(distXZ(h.pos, ring)).toBeGreaterThan(d0 + 0.8);
    expect(w.events('enemyTelegraph')).toHaveLength(0);
    const w2 = setup([spawn(301, at(0, 0, 6), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w2.run(0.05);
    alertOn(w2, w2.heavies[0] as never);
    w2.run(0.5);
    emitDrop(w2, { x: 5, y: 0, z: 6 });
    w2.step();
    expect(w2.heavies[0].debug().evading).toBe(false);
  });
  it('a heavy committed to a strike takes it (no evasion); a merely airborne player triggers nothing', () => {
    const w = setup([spawn(301, at(0, 0, 2.2), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    const h = w.heavies[0];
    h.debugStartAttack('sweep', w.ctx());
    emitDrop(w, { ...h.pos });
    w.step();
    expect(h.debug().evading).toBe(false);
    expect(h.debug().action).toBe('windup');
    const w2 = setup([spawn(301, at(0, 0, 6), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w2.run(0.05);
    alertOn(w2, w2.heavies[0] as never);
    let evaded = false;
    w2.run(1, (t) => (t < 0.1 ? scriptedInput(['jump'], ['jump']) : emptyInput()), () => (evaded ||= w2.heavies[0].debug().evading));
    expect(evaded).toBe(false);
  });
  it('H-S1: an unaware heavy, or one that cannot see the dive\'s origin, does not react; ten dives 0.7 s apart do not stop it attacking', () => {
    // unaware, behind a 4 m wall
    const w = setup([spawn(301, at(0, 0, 6), 0)], at(0, 0, 0), flatLevel([solid(box3(-4, 0, 3, 4, 4, 3.5))]), 0);
    w.run(0.05);
    const h = w.heavies[0];
    emitDrop(w, { x: h.pos.x + 0.3, y: 0, z: h.pos.z });
    w.step();
    expect(h.debug().evading).toBe(false);
    // alert but the origin hidden (a roof over it) and the player not seen
    const w2 = setup([spawn(301, at(0, 0, 6), 0)], at(0, 0, -8), flatLevel([solid(box3(-3, 2.6, 3, 3, 3, 9))]), 0);
    w2.run(0.05);
    const h2 = w2.heavies[0];
    alertOn(w2, h2 as never);
    w2.run(0.5);
    w2.sim.events.emit('dropStart', { ownerId: w2.player.id, from: { x: h2.pos.x, y: 8, z: h2.pos.z }, to: { ...h2.pos }, duration: 0.35, radius: 2.2 });
    w2.step();
    expect(h2.debug().evading).toBe(false);
    // ten visible warnings 0.7 s apart on an alerted heavy in front of a standing player: it still attacks
    const w3 = setup([spawn(301, at(0, 0, 2.4), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w3.run(0.05);
    const h3 = w3.heavies[0];
    alertOn(w3, h3 as never);
    let evasions = 0;
    let was = false;
    w3.run(6.7, (t) => {
      if (Math.abs(t / 0.7 - Math.round(t / 0.7)) < DT / 1.4 / 0.7 && t > 0.1) w3.sim.events.emit('dropStart', { ownerId: w3.player.id, from: { x: h3.pos.x, y: 6, z: h3.pos.z + 0.01 * t }, to: { ...h3.pos }, duration: 0.35, radius: 2.2 });
      return emptyInput();
    }, () => {
      const e = h3.debug().evading;
      if (e && !was) evasions++;
      was = e;
    });
    expect(w3.events('enemyTelegraph', (p) => p.enemyId === h3.id).length).toBeGreaterThan(0);
    expect(evasions).toBeLessThanOrEqual(4);
  });

  it('H-S2: no thrust is announced up a rise it cannot mount (0.5 / 1.1 m); a step it can (0.3 m) is fine', () => {
    const go = (rise: number) => {
      const w = setup([spawn(301, at(0, 0, 5), Math.PI)], at(0, rise + 0.02, 0), flatLevel([solid(box3(-4, 0, -4, 4, rise, 2))]), 0);
      w.run(0.05);
      alertOn(w, w.heavies[0] as never);
      w.run(2.5);
      return w.events('enemyTelegraph', (p) => p.kind === 'thrust').length;
    };
    expect(go(1.1)).toBe(0);
    expect(go(0.5)).toBe(0);
    expect(go(0.3)).toBeGreaterThan(0);
  });

  it(`a player on a perch above it: it keeps max(3 m, DROP.aimRadius + 0.5) = ${HEAVY_AI.plungeClear} m away`, () => {
    const w = setup([spawn(301, at(0, 0, 3), Math.PI)], at(0, 3.02, 0), flatLevel([solid(box3(-1.5, 0, -1.5, 1.5, 3, 1.5), 'wood', 'roof')]), 0);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    w.run(5);
    expect(distXZ(w.heavies[0].pos, w.player.pos)).toBeGreaterThanOrEqual(HEAVY_AI.plungeClear - 0.3);
  });
});

describe('S8 — natural selection (no debugStartAttack), standing controls, contiguous windows, the commit cue', () => {
  const firstTele = (d: number, deg = 0) => {
    const a = (deg * Math.PI) / 180;
    const w = setup([spawn(301, at(Math.sin(a) * d, 0, Math.cos(a) * d), Math.PI + a)], at(0, 0, 0), flatLevel(), 0);
    w.run(0.05);
    alertOn(w, w.heavies[0] as never);
    w.run(3);
    return { w, kinds: w.events('enemyTelegraph').map((e) => e.p.kind as string) };
  };
  it('close in front (2.2 m): a cleave or a sweep, and a standing player is hit', () => {
    const r = firstTele(2.2);
    expect(['slam', 'sweep']).toContain(r.kinds[0]);
    expect(r.w.events('hit', (p) => p.targetId === r.w.player.id && (p.damage as number) > 0).length).toBeGreaterThan(0);
  });
  it('in the thrust band (5 m, on its line): a thrust, and a standing player is hit', () => {
    const r = firstTele(5);
    expect(r.kinds[0]).toBe('thrust');
    expect(r.w.events('hit', (p) => p.targetId === r.w.player.id && (p.damage as number) > 0).length).toBeGreaterThan(0);
  });
  it('out of every band (9 m): it walks in first, then strikes (no instant attack)', () => {
    const r = firstTele(9);
    const t0 = r.w.events('awareness', (p) => p.level === 'alert')[0].time;
    const t1 = r.w.events('enemyTelegraph')[0]?.time ?? Infinity;
    expect(t1 - t0).toBeGreaterThan(0.5);
    expect(t1).toBeLessThan(Infinity);
  });

  for (const id of ['sweep', 'thrust', 'cleave'] as const) {
    it(`${id}: the roll window is CONTIGUOUS (≥ 10 frames) and standing still is hit`, () => {
      const ok: number[] = [];
      for (let k = 0; k <= 30; k++) {
        const w = setupReal([spawn(301, at(0, 0, id === 'thrust' ? 5 : 2.2), Math.PI)], at(0, 0, 0), flatLevel(), 0);
        w.run(0.05);
        const h = w.heavies[0];
        h.debugStartAttack(id, w.ctx());
        const def = HEAVY[id];
        const press = steps(def.telegraph) - k;
        let i = 0;
        w.run(def.telegraph + 0.6, () => (i++ === press ? scriptedInput([id === 'sweep' ? 'forward' : 'right'], ['dodge']) : undefined));
        if (w.events('playerDamaged', (p) => (p.amount as number) > 0).length === 0) ok.push(k);
      }
      expect(longestRun(ok)).toBeGreaterThanOrEqual(10);
      const c = setupReal([spawn(301, at(0, 0, id === 'thrust' ? 5 : 2.2), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      c.run(0.05);
      c.heavies[0].debugStartAttack(id, c.ctx());
      c.run(HEAVY[id].telegraph + 0.6);
      expect(c.events('playerDamaged', (p) => (p.amount as number) > 0).length).toBe(1);
    });
  }

  it('the commit cue: telegraphCommitted is true on every wind-up frame of all four attacks and false otherwise', () => {
    for (const id of ['cleave', 'sweep', 'thrust', 'shove'] as const) {
      const w = setup([spawn(301, at(0, 0, id === 'thrust' ? 5 : 2.2), Math.PI)], at(0, 0, 0), flatLevel(), 0);
      w.run(0.05);
      const h = w.heavies[0];
      h.debugStartAttack(id, w.ctx());
      const bad: string[] = [];
      w.run(3, undefined, () => {
        const v = h.view() as { telegraphCommitted?: boolean; anim: string };
        if ((v.telegraphCommitted === true) !== (h.debug().action === 'windup')) bad.push(`${id} ${h.debug().action} ${v.telegraphCommitted}`);
      });
      expect([...new Set(bad)]).toEqual([]);
    }
  });

  it('the gate: real strikes from both heavies and from the blades, active frames ≥ 0.25 s apart', () => {
    const w = setup([spawn(301, at(-2, 0.4, 7.5), Math.PI), spawn(302, at(2, 0.4, 7.5), Math.PI), spawn(401, at(-4, 0, 3), Math.PI, 'blade'), spawn(402, at(4, 0, 3), Math.PI, 'blade')], at(0, 0, -2), gateLevel(), 0);
    w.run(0.05);
    for (const e of w.enemies) alertOn(w, e as never);
    const actives: { id: number; t: number }[] = [];
    const prev = new Map<number, string>();
    w.run(30, undefined, () => {
      for (const h of w.heavies) {
        const a = h.debug().action;
        if (a === 'active' && prev.get(h.id) !== 'active' && h.debug().attack !== 'shove') actives.push({ id: h.id, t: w.sim.time });
        prev.set(h.id, a);
      }
    });
    for (const e of w.events('swipe', (p) => (p.ownerId as number) >= 400)) actives.push({ id: e.p.ownerId as number, t: e.time });
    const owners = new Set(actives.map((a) => a.id));
    expect(owners.has(301) && owners.has(302)).toBe(true);
    expect([...owners].some((o) => o >= 400)).toBe(true);
    actives.sort((a, b) => a.t - b.t);
    for (let i = 1; i < actives.length; i++) if (actives[i].id !== actives[i - 1].id) expect(actives[i].t - actives[i - 1].t).toBeGreaterThanOrEqual(0.25 - 1e-6);
  });
});

void ({} as Action);
void ({} as InputState);
