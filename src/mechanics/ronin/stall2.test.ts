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

// STALL 2, part 2 (the journey row's kiter seed 13): an ENGAGED player he has not seen for RONIN_AI.unseenReturn — he
// no longer walks straight at him into whatever stands between them; he walks back to his spawn (the clear circle's
// centre) and holds facing where he last saw him; a blocked walk slides along the face to its nearer end.
import { RONIN as RONIN_T } from '../shared/tuning';
import { RONIN_AI } from './ronin';
import { setup } from './testkit';

const sturdy = (w: { player: unknown }) => {
  const ph = (w.player as { health: { hp: number; max: number } }).health;
  ph.max = ph.hp = 999;
};
const attacking = (s: string) => s === 'stepVanish' || s === 'stepTell' || s === 'dashWindup' || s === 'dash';
const POST = at(0, 0, 2);

describe('STALL 2: an engaged player unseen for 2 s — he walks home and holds, then fights the moment he sees him', () => {
  it('THE POCKET (seed 13): behind a 2 m beam with a wall 1 m behind him, the player 8 m off unseen — he leaves the strip and strikes', () => {
    const lvl: Level = graveyard();
    lvl.solids.push(solid(box3(-2, 0, 8, 2, 2.0, 8.8), 'stone', 'torii-beam'));
    lvl.solids.push(solid(box3(-6, 0, 9.85, 6, 3, 10.5), 'stone', 'wall'));
    const w = setup(roninSpawns(0, POST), at(0.6, 0, 0.5), lvl, 0); // (straight south of him: the beam hides every sight point)
    sturdy(w);
    w.run(0.05);
    engage(w);
    Object.assign(w.ronin.pos, { x: 0.6, y: 0, z: 9.35 });
    let left = false;
    let struck = -1;
    let maxLeash = 0;
    for (let i = 0; i < Math.round(12 / DT) && struck < 0; i++) {
      w.step();
      if (w.ronin.pos.z < 8 || Math.abs(w.ronin.pos.x) > 2) left = true; // (out of the beam's shadow: past an end or south of it)
      maxLeash = Math.max(maxLeash, distXZ(w.ronin.pos, POST));
      if (attacking(w.ronin.debug().state)) struck = w.sim.time;
    }
    expect((w.ronin as unknown as { seen: boolean }).seen || struck > 0).toBe(true);
    expect(struck).toBeGreaterThan(0);
    expect(left).toBe(true); // (he slid out of the pocket to the beam's nearer end, regained sight, then struck)
    expect(maxLeash).toBeLessThanOrEqual(RONIN_T.leash);
  });
  it('A HIDER behind a rock 8 m away: he goes to his spawn and holds (no strike); the player steps out → a strike within 3 s', () => {
    const lvl: Level = graveyard();
    lvl.solids.push(solid(box3(-1.5, 0, -6.2, 1.5, 2.4, -5.4), 'stone', 'ronin-rock'));
    const w = setup(roninSpawns(0, POST), at(0, 0, -7.5), lvl, 0);
    sturdy(w);
    w.run(0.05);
    engage(w);
    Object.assign(w.ronin.pos, { x: 4, y: 0, z: 6 });
    let struck = false;
    for (let i = 0; i < Math.round(8 / DT); i++) {
      w.step();
      if (attacking(w.ronin.debug().state)) struck = true;
    }
    expect(struck).toBe(false);
    expect(distXZ(w.ronin.pos, POST)).toBeLessThan(0.8);
    expect(w.ronin.debug().state).toBe('idle');
    Object.assign(w.player.pos, { x: -4, y: 0, z: -4 }); // (steps out from behind the rock)
    let at3 = -1;
    const t0 = w.sim.time;
    for (let i = 0; i < Math.round(3 / DT) && at3 < 0; i++) {
      w.step();
      if (attacking(w.ronin.debug().state)) at3 = w.sim.time - t0;
    }
    expect(at3).toBeGreaterThanOrEqual(0);
  });
  it('a PHASED player is NOT found by it: lost, he holds the centre and never sees him (seen stays false)', () => {
    const w = setup(roninSpawns(0, POST), at(0, 0, -7.5), graveyard(), 0);
    sturdy(w);
    w.run(0.05);
    engage(w);
    (w.player as unknown as { stealth(): unknown }).stealth = () => ({ sneaking: false, hidden: false, noiseRadius: 0, phased: true });
    let seen = false;
    for (let i = 0; i < Math.round(6 / DT); i++) {
      w.step();
      if ((w.ronin as unknown as { seen: boolean }).seen) seen = true;
    }
    expect(w.ronin.debug().lostPlayer).toBe(true);
    expect(seen).toBe(false);
  });
  it('the rule is movement only and waits RONIN_AI.unseenReturn (2 s) of not seeing him', () => {
    expect(RONIN_AI.unseenReturn).toBe(2);
  });
});

describe('STALL 2 review: the slide never pins him; a player inside his ring never resets him', () => {
  // the reviewer's staged pockets: a 2 m beam, a wall behind at `rear`; with a notch, a tangent target whose line is clear
  // for a POINT but not for his body (a corner post by the beam's east end, a close block on the west)
  for (const rear of [9.85, 10.05, 10.25, 10.5, 11]) {
    const notch = rear !== 9.85;
    it(`a pocket (wall at z ${rear}${notch ? ', body-blocked notch' : ''}): out of the beam's shadow within 8 s, never still in a slide > 0.5 s, inside his leash`, () => {
      const lvl: Level = graveyard();
      lvl.solids.push(solid(box3(-2, 0, 8, 2, 2, 8.8), 'stone', 'beam'), solid(box3(-6, 0, rear, 6, 3, rear + 0.7), 'stone', 'wall'));
      if (notch) lvl.solids.push(solid(box3(1.56, 0, 8.8, 1.98, 3, 9.16), 'stone', 'tangent-corner'), solid(box3(-6, 0, 8.75, -0.19, 3, 9.65), 'stone', 'close-left'));
      const w = setup(roninSpawns(0, POST), at(0.6, 0, 0.5), lvl, 0);
      sturdy(w);
      w.run(0.05);
      engage(w);
      Object.assign(w.ronin.pos, { x: 0.6, y: 0, z: 9.35 });
      const ri = w.ronin as unknown as { homeSlide: unknown; vel: { x: number; z: number } };
      let out = -1;
      let stillSliding = 0;
      let worst = 0;
      let maxLeash = 0;
      for (let i = 0; i < Math.round(8 / DT) && out < 0; i++) {
        w.step();
        const r = w.ronin;
        if (r.pos.z < 8 || Math.abs(r.pos.x) > 2.45) out = w.sim.time;
        stillSliding = ri.homeSlide && Math.hypot(ri.vel.x, ri.vel.z) < 0.1 ? stillSliding + DT : 0;
        worst = Math.max(worst, stillSliding);
        maxLeash = Math.max(maxLeash, distXZ(r.pos, POST));
      }
      expect(out).toBeGreaterThan(0);
      expect(worst).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(maxLeash).toBeLessThanOrEqual(RONIN_T.leash);
    });
  }
  it('a player UNREACHABLE and unseen INSIDE his ring (a high blind perch behind a wall): no reset, no heal, over 21 s', () => {
    const lvl: Level = graveyard();
    lvl.solids.push(solid(box3(-0.53, 0, -8.53, 0.53, 8, -7.47), 'stone', 'high-perch'), solid(box3(-5, 0, -6, 5, 11, -5.6), 'stone', 'blind-wall'));
    const w = setup(roninSpawns(0, POST), at(0, 8, -8), lvl, 0);
    sturdy(w);
    w.run(0.05);
    engage(w);
    const rh = (w.ronin as unknown as { health: { hp: number } }).health;
    rh.hp = 206.67;
    let unreach = false;
    for (let i = 0; i < Math.round(21 / DT); i++) {
      w.step();
      if (w.ronin.debug().unreachable) unreach = true;
    }
    expect(unreach).toBe(true); // (the perch is really out of his reach: the old reset would have fired)
    expect(w.events('bossDisengaged')).toHaveLength(0);
    expect(w.ronin.hp()).toBeCloseTo(206.67, 2);
  });
  it('a player OUTSIDE his ring who is unreachable still resets him as before (the leash rule is unchanged)', () => {
    const lvl: Level = graveyard();
    lvl.solids.push(solid(box3(-0.53, 0, -8.53, 0.53, 8, -7.47), 'stone', 'high-perch'));
    const w = setup(roninSpawns(0, POST), at(0, 8, -8), lvl, 0);
    sturdy(w);
    w.run(0.05);
    engage(w);
    (w.ronin as unknown as { inRing: (p: unknown) => boolean }).inRing = () => false; // (staged: the perch beyond his ring)
    for (let i = 0; i < Math.round(21 / DT) && w.events('bossDisengaged').length === 0; i++) w.step();
    expect(w.events('bossDisengaged').length).toBeGreaterThan(0);
  });
});
