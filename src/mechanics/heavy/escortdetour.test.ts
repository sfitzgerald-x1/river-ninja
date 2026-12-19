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
