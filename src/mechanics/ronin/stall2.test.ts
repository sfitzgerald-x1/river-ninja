// STALL 2 (the journey row's decent seed 26): in his second half a climber on a 2.4 m 'ronin-rock' must be answered —
// the portal SEARCH skips rock tops (a marked cut never opens there), so "reachable" means a strike he can start, and the
// rising cut from below the rock is found. Before: reachable() found the rock-top portal, planPortal refused it, and he
// stood idle 3.18 m from the player forever.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { at, engage, graveyard, roninSpawns, setupReal, solid } from './testkit';

const DT = FIXED_DT;
/** The traced scene: a 0.6 m plinth, a 1.4 m-wide 2.4 m rock on it; the player on the rock top, the Ronin on the plinth
 *  3.18 m away; phase 3 (marked strings); no phantoms. */
function scene(tag = 'ronin-rock', phase: 1 | 3 = 3) {
  const lvl: Level = graveyard();
  lvl.solids.push(solid(box3(-4, 0, -4, 4, 0.6, 4), 'stone', 'plinth'));
  lvl.solids.push(solid(box3(-0.7, 0, -0.7, 0.7, 2.4, 0.7), 'stone', tag));
  const w = setupReal(roninSpawns(0, at(0.1, 0.6, -2.5), 0), at(0.6, 2.4, 0.6), lvl, Math.PI); // (the player at the rock top's corner, as traced)
  w.run(0.05);
  engage(w);
  if (phase > 1) w.ronin.debugSetPhase(w.ctx(), phase);
  const marks: { a: { x: number; y: number; z: number } }[] = [];
  w.sim.events.on('groundTell', (e) => {
    const m = e as unknown as { kind: string; a: { x: number; y: number; z: number }; ownerId: number };
    if (m.kind === 'cutWedge' && m.ownerId === w.ronin.id) marks.push({ a: { ...m.a } });
  });
  const cuts: { x: number; y: number; z: number }[] = [];
  w.sim.events.on('swipe', (e) => {
    if (e.ownerId === w.ronin.id) cuts.push({ ...w.ronin.pos });
  });
  return { w, r: w.ronin, marks, cuts };
}
const onRockTop = (q: { x: number; y: number; z: number }) => Math.abs(q.x) <= 0.75 && Math.abs(q.z) <= 0.75 && q.y > 2.0;

describe('STALL 2: a climber on a rock in his second half is answered (the rising cut from below)', () => {
  it('the traced scene: he STARTS a strike within 3 s; every cut lands from its mark; no mark opens on the rock top', () => {
    const { w, r, marks, cuts } = scene();
    expect(w.player.pos.y).toBeGreaterThan(2.3); // (the player stands on the rock top)
    let started = -1;
    for (let i = 0; i < Math.round(3 / DT) && started < 0; i++) {
      w.step();
      const s = r.debug().state;
      if (s !== 'idle') started = w.sim.time;
    }
    expect(started).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < Math.round(4 / DT); i++) w.step();
    expect(marks.length).toBeGreaterThan(0);
    for (const m of marks) expect(onRockTop(m.a)).toBe(false);
    for (const c of cuts) expect(Math.min(...marks.map((m) => distXZ(m.a, c)))).toBeLessThan(0.05);
  });
  it('his first half is unchanged: an unmarked cut may still open on the rock top (the search vetoes rock tops only when marked)', () => {
    const { w, r } = scene('ronin-rock', 1);
    const rr = r as unknown as { findPortal: (c: unknown, t: unknown, h: boolean) => { y: number } | null };
    const q = rr.findPortal(w.ctx(), w.player.pos, false);
    expect(q).not.toBeNull();
    expect(q!.y).toBeGreaterThan(2.0); // (the rock top is still a first-half portal)
  });
  it('the same scene with the top NOT a rock: nothing changes (the veto reads the tag only)', () => {
    const { w, r } = scene('test');
    const rr = r as unknown as { findPortal: (c: unknown, t: unknown, h: boolean) => { y: number } | null };
    const q = rr.findPortal(w.ctx(), w.player.pos, false);
    expect(q).not.toBeNull();
    expect(q!.y).toBeGreaterThan(2.0);
  });
});
