// HEAVY v2 fix pass 4 — an ESCORT meeting her fire on its way (the reviewer: its escort fixtures never activated the
// detour). Measured: an escort NEVER reaches the detour — its own band planner re-plans on the first step the fire veto
// refuses (fireBlocked), so it is never held 0.6 s by the veto; it holds at the fire's edge. These fixtures pin what it
// does: 0 ticks in fire, and no move takes it out of its band further (with or without a token, one patch or a line).
import { describe, expect, it } from 'vitest';
import { at, flatLevel, setup, spawn } from './testkit';
import { bodyBox } from '../../core/physics';
import { fireField } from '../shared/fire';
import { squadFor } from '../enemies';
import { HEAVY } from '../shared/tuning';
import { NO_HIT } from '../shared/damage';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
/** A stand-in engaged boss of group 1 (the reviewer's construction): it holds a melee token, so the escort has none. */
function boss(id: number, pos: Any): Any {
  return {
    id, kind: 'shogun', faction: 'enemy', groupId: 1, pos, vel: at(0, 0, 0), yaw: 0,
    alive: () => true, bounds: () => bodyBox({ pos: pos as never, radius: 0.45, height: 2 }), update: () => {}, receiveHit: () => NO_HIT,
    hp: () => 100, maxHp: () => 100, notice: () => {},
    view: () => ({ id, kind: 'shogun', pos, yaw: 0, anim: 'idle' }),
    bossInfo: () => ({ name: 'stand-in', fortId: 1, engaged: true, phase: 1, boss: 'dragonEmpress' }),
  };
}
function run(patches: { x: number; z: number; r: number }[], start: { x: number; z: number }, token = false) {
  const w = setup([spawn(301, at(start.x, 0, start.z), Math.PI)], at(0, 0, 0), flatLevel());
  const b = boss(900, at(-9, 0, 12));
  w.sim.add(b as never);
  w.run(0.05);
  const h = w.heavies[0] as unknown as Any;
  h.notice(w.ctx(), w.player.pos, 'group');
  const sq = squadFor(w.sim.physics, 1);
  sq.join(b as never);
  sq.requestMelee(b.id);
  if (!token) sq.requestMelee(9999); // (the second token taken too: the escort has none and holds its band)
  const ff = fireField(w.sim.physics);
  for (const p of patches) ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(p.x, 0, p.z), radius: p.r, duration: 60, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
  const E = HEAVY.escort;
  let detour = 0;
  let burned = 0;
  let worse = 0;
  let escorting = 0;
  let prev = Math.hypot(h.pos.x, h.pos.z);
  for (let i = 0; i < 900; i++) {
    w.step();
    ff.update(w.ctx());
    if (h.escortBoss) escorting++;
    const d = Math.hypot(h.pos.x, h.pos.z);
    if (h.detourPatch) {
      detour++;
      // a detour step never leaves the band further: inside it stays inside (± 0.05), outside it never moves farther out
      const inBand = (q: number) => q >= E.holdMin - 0.05 && q <= E.holdMax + 0.05;
      if (inBand(prev) ? !inBand(d) : (prev > E.holdMax ? d > prev + 1e-6 : d < prev - 1e-6)) worse++;
    }
    if (ff.burns(w.ctx(), h.pos, 'player')) burned++;
    prev = d;
  }
  return { detour, burned, worse, escorting, end: { x: h.pos.x, z: h.pos.z }, dist: Math.hypot(h.pos.x, h.pos.z), peakFromPost: 0 };
}

describe('HEAVY v2: the detour on an escort\'s band edge', () => {
  it('WITHOUT a token: her fire on its way in to the band — its band planner never routes through fire, so it waits at the edge (the detour never takes it out of the band; 0 ticks in fire)', () => {
    for (const patches of [[{ x: 0, z: 7.3, r: 0.9 }], [-4, -2.4, -0.8, 0.8, 2.4, 4].map((x) => ({ x, z: 7.3, r: 0.9 }))]) {
      const r = run(patches, { x: 0, z: 9 });
      console.log(`[escort detour] no token, ${patches.length} patch(es): ${JSON.stringify(r)}`);
      expect(r.escorting).toBeGreaterThan(0);
      expect(r.burned).toBe(0);
      expect(r.worse).toBe(0);
    }
  });
  it('WITH a token (its ordinary approach): her patch between it and the player — 0 ticks in fire (its escort planner re-plans on the first refused step, so it holds at the edge rather than detouring)', () => {
    const r = run([{ x: 0, z: 4.2, r: 0.9 }], { x: 0, z: 9 }, true);
    console.log(`[escort detour] token: ${JSON.stringify(r)}`);
    expect(r.escorting).toBeGreaterThan(0);
    expect(r.burned).toBe(0);
  });
  it('WITH a token, her LINE of fire across its way: it flips or waits — 0 ticks in fire', () => {
    const line = [-4, -2.4, -0.8, 0.8, 2.4, 4].map((x) => ({ x, z: 4.2, r: 0.9 }));
    const r = run(line, { x: 0, z: 9 }, true);
    console.log(`[escort detour] token, a line of fire: ${JSON.stringify(r)}`);
    expect(r.escorting).toBeGreaterThan(0);
    expect(r.burned).toBe(0);
  });
});

describe('HEAVY v2 fix pass 5: every switch of mode clears the detour; an escort never detours (explicit guard)', () => {
  function makeBoss(): Any {
    const pos = at(-9, 0, 12);
    let engaged = true;
    return { ...boss(900, pos), bossInfo: () => ({ name: 'stand-in', fortId: 1, engaged, phase: 1, boss: 'dragonEmpress' }), setEngaged: (v: boolean) => (engaged = v) };
  }
  it('disengaged at 3 s he detours as an ordinary heavy; re-engaged mid-detour the detour is gone ON THAT STEP (no hold, no side), and over the next 300 ticks no escort tick carries a detour and none is in fire', () => {
    const w = setup([spawn(301, at(0, 0, 9), Math.PI)], at(0, 0, 0), flatLevel());
    const b = makeBoss();
    w.sim.add(b as never);
    w.run(0.05);
    const h = w.heavies[0] as unknown as Any;
    h.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 1);
    sq.join(b as never);
    sq.requestMelee(900);
    sq.requestMelee(9999);
    const ff = fireField(w.sim.physics);
    for (const x of [-4, -2.4, -0.8, 0.8, 2.4, 4]) ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(x, 0, 7.3), radius: 0.9, duration: 60, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
    let reengagedAt = -1;
    let stale = 0;
    let burned = 0;
    for (let i = 0; i < 900 && reengagedAt < 0; i++) {
      if (i === 180) {
        b.setEngaged(false);
        w.sim.events.emit('bossDisengaged', { enemyId: 900, fortId: 1 } as never);
      }
      if (i > 180 && h.detourPatch) {
        b.setEngaged(true);
        h.notice(w.ctx(), w.player.pos, 'group');
        w.sim.events.emit('bossEngaged', { enemyId: 900, fortId: 1 } as never);
        reengagedAt = i;
      }
      w.step();
      ff.update(w.ctx());
      if (ff.burns(w.ctx(), h.pos, 'player')) burned++;
    }
    expect(reengagedAt).toBeGreaterThan(0);
    // on that step: an escort again, and nothing of the detour left
    expect(!!h.escortBoss).toBe(true);
    expect(h.detourPatch).toBeNull();
    expect(h.heldAt).toBeNull();
    expect(h.detourSide).toBe(0);
    for (let i = 0; i < 300; i++) {
      w.step();
      ff.update(w.ctx());
      if (h.detourPatch && h.escortBoss) stale++;
      if (ff.burns(w.ctx(), h.pos, 'player')) burned++;
    }
    console.log(`[escort detour] re-engaged at tick ${reengagedAt}: escort ticks with a detour after it ${stale}, ticks in fire ${burned}`);
    expect(stale).toBe(0);
    expect(burned).toBe(0);
  });
});

describe('HEAVY v2 fix pass 5: the detour is keyed to ITS patch (the fire field\'s id)', () => {
  it('a larger patch lit over the smaller one he is going round: he goes round the larger one\'s edge, 0 ticks in fire, home', () => {
    const w = setup([spawn(301, at(0, 0, 0), 0)], at(55, 0, -55), flatLevel());
    w.step();
    const h = w.heavies[0] as unknown as Any;
    Object.assign(h.pos, at(0, 0.001, 7));
    const ff = fireField(w.sim.physics);
    ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(0, 0, 3.6), radius: 0.9, duration: 30, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
    let second = false;
    let burned = 0;
    let home = -1;
    let rLarger = 0;
    for (let i = 1; i <= 900 && home < 0; i++) {
      if (!second && h.detourPatch && Math.hypot(h.vel.x, h.vel.z) > 0.5) {
        // a LARGER patch overlapping the first, lit ahead of him on his way round it (not on him): centred 1.2 m from the
        // first's centre along his travel, radius 1.25 (it covers most of the first and the edge ahead of him)
        const v = Math.hypot(h.vel.x, h.vel.z);
        const c = { x: 0 + (h.vel.x / v) * 1.2, z: 3.6 + (h.vel.z / v) * 1.2 };
        expect(Math.hypot(h.pos.x - c.x, h.pos.z - c.z)).toBeGreaterThan(1.25); // (not lit on him)
        ff.ignite(w.ctx(), { ownerId: 999, faction: 'enemy', pos: at(c.x, 0, c.z), radius: 1.25, duration: 30, hitKind: 'enemyFire', tick: { damage: 1, interval: 1 } } as never);
        second = true;
      }
      w.step();
      ff.update(w.ctx());
      if (second && h.detourPatch) rLarger = Math.max(rLarger, h.detourPatch.r);
      if (ff.burns(w.ctx(), h.pos, 'player')) burned++;
      if (Math.hypot(h.pos.x, h.pos.z) < 0.6) home = i / 60;
    }
    console.log(`[heavy v2] larger patch lit mid-detour: lit ${second}, went round radius ${rLarger}, ticks in fire ${burned}, home at ${home.toFixed(2)} s`);
    expect(second).toBe(true);
    expect(burned).toBe(0);
    expect(rLarger).toBeCloseTo(1.25, 6);
    expect(home).toBeGreaterThan(0);
  });
});
