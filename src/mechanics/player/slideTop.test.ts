// SLIDE-TOP (the Mechanics Lead's ruling for the Shogun's forecourt and the pagoda): a solid flagged `slideTop` — a wall top, pier, screen or dome a body may not stand on. Its TOP sheds any body like a trunk's (never a
// floor, a support, a return pose or a placement), it is never grabbed, mantled, climbed, vaulted or wall-run, and it
// stops a body like a wall (no stem deflection: that stays a trunk's). It is a FLAG, independent of the tag a renderer draws by;
// the motor and `kinematics.isUnstandableTop` read it, so every enemy class sheds off it too.
// Fixtures: plain boxes on flat ground, with the real Player (both kits) and the real enemy factories.
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { createArcher } from '../archer';
import { createBandit, createBanditKing } from '../bandit';
import { createShogunMaster } from '../boss/master';
import { createDragonEmpress } from '../empress';
import { createHollowRonin } from '../ronin';
import { createCombatKit } from '../combat/kit';
import { createNinja } from '../enemies';
import { createHeavy } from '../heavy';
import { createPhantom } from '../phantom';
import { standable } from '../phantom/appear';
import { isUnstandableTop, placeOnGround } from '../shared/kinematics';
import { RETURN_POSE } from '../shared/tuning';
import { phaseKit } from './jumpkit';
import { flatLevel } from './kickkit';
import { terrainFromFn } from '../../core/terrain';
import { rig, type Rig } from './testkit';

type Piece = { name: string; box: ReturnType<typeof box3> };
const PIECES: Piece[] = [
  { name: 'a 3 m × 0.6 m wall (12 m long)', box: box3(-6, 0, -0.3, 6, 3, 0.3) },
  { name: 'a 6 m pier, 1.2 × 1.5 m', box: box3(-0.6, 0, -0.75, 0.6, 6, 0.75) },
  { name: 'a 2.4 m × 0.4 m screen (3 m long)', box: box3(-1.5, 0, -0.2, 1.5, 2.4, 0.2) },
  { name: 'a 1.8 m dome-sized box', box: box3(-0.9, 0, -0.9, 0.9, 1.8, 0.9) },
];
const solid = (p: Piece, flagged = false): Solid => ({ id: 7101, box: p.box, material: 'stone', ...(flagged ? { slideTop: true } : {}) }) as Solid;
/** Feet on the piece's top (inside its footprint, at its height). */
const onTop = (p: Piece, x: number, y: number, z: number) => x > p.box.min.x - 0.05 && x < p.box.max.x + 0.05 && z > p.box.min.z - 0.05 && z < p.box.max.z + 0.05 && y >= p.box.max.y - 0.15;

/** One approach at the piece's −z face, square on: sprint from `run` m out, Space `jumpAt` m from the face, then (by style) a
 *  double jump at `dj` ticks, a kick off the face on contact, an air dash, Phase steps, and a jump on any grab. Returns how
 *  many ticks he stood on its top (grounded there) and the longest run of ticks perched on it (on its top, grounded or not). */
function approach(p: Piece, tagged: boolean, full: boolean, style: 'jump' | 'double' | 'kick' | 'runup' | 'runupdj' | 'phase', jit: number): { stood: number; perched: number } {
  const long = style === 'runup' || style === 'runupdj' || style === 'phase';
  const face = p.box.min.z, run = long ? 12 : 8;
  const jumpAt = long ? 2 + (jit % 5) * 0.5 : 1.0 + (jit % 5) * 0.25;
  const x0 = (jit % 3 - 1) * 0.2, r: Rig = rig({ x: x0, y: 0, z: face - run }, { yaw: 0, combat: full ? phaseKit() : undefined, level: flatLevel([solid(p, tagged)]) });
  const dj = 10 + (jit % 4) * 5;
  let jt = -1, kicked = false, stood = 0, perched = 0, run0 = 0;
  for (let k = 0; k < 300; k++) {
    const pr: Action[] = [];
    if (jt < 0 && r.p.body.grounded && face - r.p.pos.z <= jumpAt) { jt = k; pr.push('jump'); }
    if (jt >= 0 && style !== 'jump' && style !== 'runup' && k === jt + dj) pr.push('jump');
    const wall = r.p.body.mode === 'wallSlide' || r.p.body.mode === 'wallRun';
    if (style === 'kick' && jt >= 0 && !kicked && (wall || (r.p.pos.z > face - 0.45 && !r.p.body.grounded))) { pr.push('jump'); kicked = true; }
    if ((style === 'runupdj' || style === 'phase') && jt >= 0 && k === jt + dj + 8) pr.push('dodge');
    if (style === 'phase' && jt >= 0 && (k === jt + dj + 4 || k === jt + dj + 24)) pr.push('ability3' as Action);
    if (r.p.body.mode === 'ledgeHang') pr.push('jump');
    r.step({ yaw: 0, down: ['forward', 'sprint', ...(pr.includes('jump') || (!r.p.body.grounded && r.p.vel.y > 0) ? ['jump'] as Action[] : [])], pressed: pr });
    const on = onTop(p, r.p.pos.x, r.p.pos.y, r.p.pos.z);
    if (on && r.p.body.grounded) stood++;
    run0 = on ? run0 + 1 : 0; perched = Math.max(perched, run0);
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
  }
  return { stood, perched };
}
const STYLES = ['jump', 'double', 'kick', 'runup', 'runupdj'] as const;

describe('SLIDE-TOP: a top no body stands on', () => {
  it('the shared test reads the flag; trunk and ward stay by their tags; the tag list is untouched', () => {
    expect([...RETURN_POSE.unstandableTags]).toEqual(['trunk', 'ward']);
    for (const tag of ['trunk', 'ward']) expect(isUnstandableTop({ tag })).toBe(true);
    expect(isUnstandableTop({ slideTop: true })).toBe(true);
    expect(isUnstandableTop({ tag: 'pagoda', slideTop: true })).toBe(true); // (independent of the tag a renderer draws by)
    expect(isUnstandableTop({ tag: 'wall' })).toBe(false);
    expect(isUnstandableTop({ slideTop: false })).toBe(false);
    expect(isUnstandableTop({})).toBe(false);
  });
  it('THE CONTROL: the same 6 m pier unflagged IS topped by the sprint run-up (the combat coder\'s 18 / 20), so the tries below can reach a top', () => {
    let n = 0; for (let j = 0; j < 20; j++) if (approach(PIECES[1], false, false, 'runup', j).stood > 0) n++;
    expect(n).toBeGreaterThanOrEqual(5);
  }, 120_000);
  for (const p of PIECES) {
    it(`${p.name}, flagged: 0 of 20 stand on its top by a jump, a double jump, a wall-kick, a sprint run-up (and Phase), with both kits; never perched on it`, () => {
      for (const full of [false, true]) for (const style of [...STYLES, ...(full ? ['phase' as const] : [])]) {
        let stood = 0, perched = 0;
        for (let j = 0; j < 20; j++) { const a = approach(p, true, full, style, j); if (a.stood > 0) stood++; perched = Math.max(perched, a.perched); }
        expect(stood, `${full ? 'Phase kit' : 'base kit'} ${style}`).toBe(0);
        expect(perched, `${full ? 'Phase kit' : 'base kit'} ${style}: longest perch (ticks)`).toBeLessThan(30);
      }
    }, 300_000);
    it(`${p.name}, flagged: dropped onto its top he is shed to a side and stands on the floor within 1 s, never inside a solid`, () => {
      const b = p.box; const top = b.max.y;
      for (const [fx, fz] of [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5], [0.5, 0.2], [0.5, 0.8]] as [number, number][]) {
        const x = b.min.x + (b.max.x - b.min.x) * fx, z = b.min.z + (b.max.z - b.min.z) * fz;
        const r = rig({ x, y: top + 0.3, z }, { yaw: 0, level: flatLevel([solid(p, true)]) }); let landed = -1;
        for (let k = 0; k < 90 && landed < 0; k++) { r.step({}); expect(r.sim.physics.isFree(r.p.bounds())).toBe(true); if (r.p.body.grounded && r.p.pos.y < 0.05) landed = k; }
        expect(landed, `from (${fx}, ${fz}) of the top`).toBeGreaterThanOrEqual(0);
        expect(landed * FIXED_DT + 0.3 / 10, `from (${fx}, ${fz}): seconds to the floor`).toBeLessThanOrEqual(Math.sqrt((2 * top) / 9.81) + 1.0);
        expect(onTop(p, r.p.pos.x, r.p.pos.y, r.p.pos.z)).toBe(false);
      }
    }, 120_000);
  }
  it('it stops him like a wall: a sprint into the 6 m pier is no stem deflection (he is stopped at its face, not slid round it)', () => {
    const p = PIECES[1];
    const r = rig({ x: 0, y: 0, z: p.box.min.z - 6 }, { yaw: 0, level: flatLevel([solid(p, true)]) });
    for (let k = 0; k < 120; k++) r.step({ yaw: 0, down: ['forward', 'sprint'] });
    expect(r.p.pos.z).toBeLessThan(p.box.min.z); // still in front of it
    expect(Math.abs(r.p.pos.x)).toBeLessThan(0.2); // not deflected round it
  });
  const CLASSES: [string, 'blade' | 'bandit' | 'heavy' | 'phantom', typeof createNinja][] = [['blade', 'blade', createNinja], ['bandit', 'bandit', createBandit], ['heavy', 'heavy', createHeavy], ['phantom', 'phantom', createPhantom]];
  for (const [name, cls, make] of CLASSES) {
    // (a PLACED phantom on the 6 m pier is held at its edge, feet at the top's height — exactly as on a trunk-tagged 6 m pier
    //  today: the phantom's own movement, reported to its owner; its ARRIVAL never picks such a top, the row below)
    it(`an enemy (${name}) placed on a flagged top is never left standing there: off it and on the floor within 2 s`, () => {
      for (const p of name === 'phantom' ? [PIECES[0], PIECES[3]] : [PIECES[0], PIECES[1], PIECES[3]]) {
        const r = rig({ x: 30, y: 0, z: 30 }, { level: flatLevel([solid(p, true)]) });
        const kit = createCombatKit(); const spawn: EnemySpawn = { id: 50, kind: 'ninja', class: cls, pos: { x: 0, y: p.box.max.y, z: 0 }, yaw: 0, groupId: 9 } as EnemySpawn;
        const e = make(spawn, r.sim.level, { shuriken: kit.shuriken } as never); r.sim.add(e);
        let off = -1; for (let k = 0; k < 120 && off < 0; k++) { r.sim.step(emptyInput(), FIXED_DT); if (!onTop(p, e.pos.x, e.pos.y, e.pos.z) && e.pos.y < 0.1) off = k; }
        expect(off, `${name} on ${p.name}`).toBeGreaterThanOrEqual(0);
      }
    }, 60_000);
  }
  it('a phantom\'s arrival never picks a flagged top (appear\'s `standable` refuses it as floor)', () => {
    for (const p of PIECES) { const r = rig({ x: 30, y: 0, z: 30 }, { level: flatLevel([solid(p, true)]) }); expect(standable(r.sim.context(emptyInput(), FIXED_DT), { x: 0, y: p.box.max.y, z: 0 }), p.name).toBe('floor'); }
  });

  // ---------------------------------------------------------------- contract #470: the three gaps
  /** A level on this terrain with these solids (bounds deep enough for a 30 m pit). */
  const pitLevel = (solids: Solid[], h: (x: number, z: number) => number) => (l: Parameters<ReturnType<typeof flatLevel>>[0]): void => {
    flatLevel(solids)(l);
    l.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, h);
    l.bounds = { min: { x: -60, y: -80, z: -60 }, max: { x: 60, y: 60, z: 60 } };
  };
  const PIER = (y0 = 0): Solid => ({ id: 7101, box: box3(-0.6, y0, -0.75, 0.6, 3, 0.75), material: 'stone', slideTop: true }) as Solid;
  // (#470 round 7: a RESPAWN onto a cap is relocated off it (gate B, capArrive › Sol's (1)); to put him ON a cap these rows
  //  TELEPORT him there — airborne, his double jump and air dash spent — the way a body arrives on one in play)
  const putOn = (r: Rig, x: number, y: number, z: number, yaw = 0) => {
    const m = r.p.body as unknown as { pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number }; yaw: number; grounded: boolean; airJumpAvailable: boolean; airDashAvailable: boolean; setMode(mode: string): void };
    Object.assign(m.pos, { x, y, z });
    Object.assign(m.vel, { x: 0, y: 0, z: 0 });
    m.yaw = yaw;
    m.grounded = false;
    m.airJumpAvailable = false;
    m.airDashAvailable = false;
    m.setMode('air');
  };
  it('(1) NOT FOOTING: asked from above, a cap is no footing (not the floor beneath it); asked from below, the floor under an eave is', () => {
    const eave = { id: 7102, box: box3(-3, 2.2, -3, 3, 2.6, 3), material: 'wood', slideTop: true } as Solid;
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flatLevel([eave]) });
    const m = r.p.body;
    expect(m.placedSafe({ x: 0, y: 2.6, z: 0 }, r.sim.physics)).toBeNull(); // (from above: no footing — never the floor 2.6 m down)
    const under = m.placedSafe({ x: 0, y: 0, z: 0 }, r.sim.physics);
    expect(under).not.toBeNull();
    expect(Math.abs(under!.y)).toBeLessThan(0.05); // (from below: the floor under the eave)
    r.run(60);
    expect(m.grounded).toBe(true); // he stands under it
    expect(Math.abs(r.p.pos.y)).toBeLessThan(0.05);
  });
  it('(1) NOT FOOTING: put onto a cap he is not grounded there, no jumps are restored from it, and he is shed', () => {
    const r = rig({ x: 8, y: 0, z: 8 }, { level: flatLevel([PIER()]) });
    putOn(r, 0, 3, 0);
    const m = r.p.body;
    expect(m.airJumpAvailable).toBe(false);
    expect(m.airDashAvailable).toBe(false);
    let onCap = 0;
    for (let k = 0; k < 90; k++) { r.step({}); if (m.grounded && r.p.pos.y > 2.9) onCap++; }
    expect(onCap).toBe(0);
    expect(r.p.pos.y).toBeLessThan(0.05);
    expect(m.grounded).toBe(true);
  });
  it('(1) NOT FOOTING: touching a cap on the way down never gives back the double jump or the air dash', () => {
    const r = rig({ x: 8, y: 0, z: 8 }, { level: flatLevel([PIER()]) });
    putOn(r, 0.1, 6, 0.05);
    const m = r.p.body;
    m.airJumpAvailable = false; m.airDashAvailable = false; // (both spent)
    let touched = false;
    for (let k = 0; k < 120 && !m.grounded; k++) {
      r.step({});
      if (r.p.pos.y < 3.1 && Math.abs(r.p.pos.x) < 0.95 && Math.abs(r.p.pos.z) < 1.1) touched = true;
      if (!m.grounded) { expect(m.airJumpAvailable).toBe(false); expect(m.airDashAvailable).toBe(false); }
    }
    expect(touched).toBe(true);
    expect(r.p.pos.y).toBeLessThan(0.05); // (and on the real floor they come back)
    expect(m.airJumpAvailable).toBe(true);
  });
  it('(2) THE EXIT ORDER: footing on one side only — he leaves by that side, even facing the other', () => {
    const r = rig({ x: 8, y: 0, z: 8 }, { level: pitLevel([PIER(-30)], (x) => (x < 0.5 ? -30 : 0)) });
    for (const [x, z] of [[0, 0], [-0.2, 0.3], [0.2, -0.3]]) {
      putOn(r, x, 3, z, -Math.PI / 2); // (facing −x: the pit)
      let k = 0;
      for (; k < 120 && !(r.p.body.grounded && r.p.pos.y < 0.05); k++) r.step({});
      expect(r.p.pos.y, `from (${x}, ${z})`).toBeGreaterThan(-0.05);
      expect(r.p.pos.x, `from (${x}, ${z})`).toBeGreaterThan(0.6);
      expect(k * FIXED_DT, `from (${x}, ${z}): s to the floor`).toBeLessThan(1.5);
    }
  });
  it('(2) THE EXIT ORDER: over a drop on every side — he is shed and falls (never perched, never held)', () => {
    const r = rig({ x: 8, y: 0, z: 8 }, { level: pitLevel([PIER(-30)], () => -30) });
    r.p.body.reset({ x: 8, y: -30, z: 8 }, r.sim.physics, 0, true);
    putOn(r, 0, 3, 0);
    let off = -1;
    for (let k = 0; k < 180; k++) { r.step({}); if (off < 0 && r.p.pos.y < 2) off = k; }
    expect(off).toBeGreaterThanOrEqual(0);
    expect(off * FIXED_DT).toBeLessThan(0.5);
    expect(r.p.pos.y).toBeLessThan(-20);
  });
  it('(2) THE EXIT ORDER: boxed in by taller walls on all four sides — his validated safe return, an unstuck return (no pip lost)', () => {
    const walls: Solid[] = [
      { id: 7111, box: box3(-1.4, 0, -1.55, 1.4, 6, -0.95), material: 'stone' } as Solid,
      { id: 7112, box: box3(-1.4, 0, 0.95, 1.4, 6, 1.55), material: 'stone' } as Solid,
      { id: 7113, box: box3(-1.4, 0, -0.95, -0.8, 6, 0.95), material: 'stone' } as Solid,
      { id: 7114, box: box3(0.8, 0, -0.95, 1.4, 6, 0.95), material: 'stone' } as Solid,
    ];
    const r = rig({ x: 8, y: 0, z: 8 }, { level: flatLevel([PIER(), ...walls]) });
    r.run(30);
    const hp = r.p.health.hp, before = r.p.unstuckReturns;
    putOn(r, 0, 3, 0);
    let k = 0;
    for (; k < 120 && r.p.unstuckReturns === before; k++) r.step({});
    expect(r.p.unstuckReturns).toBe(before + 1);
    expect(k * FIXED_DT).toBeLessThan(0.6); // (0.25 s blocked, then the return)
    expect(r.p.health.hp).toBe(hp);
    expect(Math.hypot(r.p.pos.x, r.p.pos.z)).toBeGreaterThan(1.5); // (out of the box, on the floor)
    r.run(30);
    expect(r.p.body.grounded).toBe(true);
    expect(r.p.pos.y).toBeLessThan(0.05);
    expect(r.events('playerReturned').some((e) => (e as { reason: string }).reason === 'unstuck')).toBe(true);
  });
  it('THE OUTER WALL: a 3 m curtain in two level strips and a tower 3.5 m wide on it: off from every spot, the seam and the joins included, by a way off (never sent back)', () => {
    const TOPY = 20, strip = (id: number, x0: number, z0: number, x1: number, z1: number): Solid => ({ id, box: box3(x0, -30, z0, x1, TOPY, z1), material: 'stone', slideTop: true }) as Solid;
    const r = rig({ x: 40, y: 0, z: 40 }, { level: pitLevel([strip(7131, -20, 0, 20, 1.5), strip(7132, -20, 1.5, 20, 3), strip(7133, -1.75, -2.5, 1.75, 0)], (_x, z) => (z > 30 ? 0 : -30)) });
    r.run(20);
    const before = r.p.unstuckReturns;
    let n = 0, worst = 0, at = '', far = 0, wide = 0;
    const spots: [number, number][] = [[0, 1.5], [10, 1.5], [10, 1.4], [10, 1.6], [-19.9, 1.5], [19.9, 1.5]];
    for (let x = -3; x <= 0; x += 0.25) for (let z = -2.4; z <= 2.95; z += 0.25) if (z > 0 || x > -1.75) spots.push([x, z]);
    for (const [x, z] of spots) for (const v of [0, 12.5]) {
      putOn(r, x, TOPY, z, v ? Math.PI / 2 : 0); // (still; or arriving at a sprint along the wall)
      (r.p.body.vel as { x: number }).x = v;
      let k = 0, L = 0;
      for (; k < 120 && r.p.pos.y > TOPY - 0.1; k++) { L = Math.max(L, (r.p.body as unknown as { topExitL: number }).topExitL); r.step({ yaw: Math.PI / 2, down: v ? ['forward', 'sprint'] : [] }); expect(r.p.body.grounded && r.p.pos.y > TOPY - 0.5, `(${x}, ${z}) at ${v} m/s, tick ${k}`).toBe(false); }
      n++;
      if (k > worst) { worst = k; at = `(${x}, ${z}) at ${v} m/s`; }
      far = Math.max(far, L);
      if (L > 2) wide++;
      expect(r.p.unstuckReturns, `(${x}, ${z}) at ${v} m/s: slid off, not sent back`).toBe(before);
      expect(k * FIXED_DT, `(${x}, ${z}) at ${v} m/s: s on the top`).toBeLessThan(1.1);
    }
    console.log(`WALL ${n} drops: longest on the top ${(worst * FIXED_DT).toFixed(2)} s from ${at}; farthest way off chosen ${far.toFixed(2)} m; ${wide} drops needed one past 2 m`);
  }, 120_000);
  it('A FAR WAY OFF is never worse than being sent back: footing before a fall, never a kill volume, never the void', () => {
    const TOPY = 20, slab = { id: 7135, box: box3(-2.5, -90, -2.5, 2.5, TOPY, 2.5), material: 'stone', slideTop: true } as Solid;
    const seen = { footing: 0, back: 0 };
    // (5 m across: footing 2 m down to the east, a kill volume everywhere else; and with the void there instead)
    for (const kill of [true, false]) for (let q = 0; q < 16; q++) {
      const r = rig({ x: 40, y: 18, z: 0 }, { level: (l) => {
        pitLevel([slab], (x) => (x > 2.5 ? 18 : kill ? -30 : -79))(l);
        if (kill) l.zones = [{ id: 1, kind: 'killVolume', box: box3(-60, -31, -60, 2.4, 10, 60) } as never];
      } });
      r.run(20);
      const before = r.p.unstuckReturns, hp = r.p.health.hp;
      putOn(r, 0, TOPY, 0, (q * Math.PI) / 8);
      let worst = 99;
      for (let k = 0; k < 240; k++) {
        r.step({ yaw: (q * Math.PI) / 8 });
        worst = Math.min(worst, r.p.pos.y);
        expect(r.sim.physics.inZone(r.p.body.bounds(), 'killVolume'), `facing ${q}, tick ${k}`).toBe(false);
      }
      expect(worst, `facing ${q}: never past the footing`).toBeGreaterThan(17.5);
      expect(r.p.health.hp).toBe(hp);
      expect(r.p.body.grounded).toBe(true);
      if (r.p.unstuckReturns > before) seen.back++;
      else seen.footing++;
    }
    console.log(`FAR ${seen.footing} ended on the footing, ${seen.back} sent back, none in the volume or the void`);
    expect(seen.footing).toBeGreaterThan(0);
    expect(seen.back).toBeGreaterThan(0);
  });
  it('A FAR WAY OFF is no place to stay: whatever he presses he is off it, or sent back, within 2 s; never grounded, no air move given back', () => {
    const TOPY = 20, strip = (id: number, x0: number, z0: number, x1: number, z1: number): Solid => ({ id, box: box3(x0, -30, z0, x1, TOPY, z1), material: 'stone', slideTop: true }) as Solid;
    const r = rig({ x: 40, y: 0, z: 40 }, { level: pitLevel([strip(7131, -20, 0, 20, 1.5), strip(7132, -20, 1.5, 20, 3), strip(7133, -1.75, -2.5, 1.75, 0)], (_x, z) => (z > 30 ? 0 : -30)) });
    r.run(20);
    const m = r.p.body as unknown as { topExitL: number; slideTopFar: boolean; airJumpAvailable: boolean; airDashAvailable: boolean };
    const go = (x: number, z: number, v: number, q: number | null) => {
      putOn(r, x, TOPY, z, q === null ? (v ? Math.PI / 2 : 0) : (q * Math.PI) / 4);
      (r.p.body.vel as { x: number }).x = v;
      const back = r.p.unstuckReturns;
      let k = 0, far = false;
      for (; k < 240 && r.p.pos.y > TOPY - 0.1 && r.p.unstuckReturns === back; k++) {
        if (q === null) r.step({ yaw: Math.PI / 2, down: v ? ['forward', 'sprint'] : [] });
        else r.step({ yaw: (q * Math.PI) / 4, down: ['forward', 'sprint', ...(k % 7 < 3 ? ['jump'] as Action[] : [])], pressed: [...(k % 7 === 0 ? ['jump'] as Action[] : []), ...(k % 11 === 5 ? ['dodge'] as Action[] : [])] });
        far ||= m.slideTopFar;
        if (r.p.pos.y > TOPY - 0.1 && r.p.unstuckReturns === back) {
          expect(r.p.body.grounded, `(${x}, ${z}) toward ${q}, tick ${k}: grounded`).toBe(false);
          expect(m.airJumpAvailable || m.airDashAvailable, `(${x}, ${z}) toward ${q}, tick ${k}: an air move back`).toBe(false);
        }
      }
      return { k, far, sent: r.p.unstuckReturns > back };
    };
    const spots: [number, number, number][] = [];
    for (let x = -3; x <= 0; x += 0.25) for (let z = -2.4; z <= 2.95; z += 0.25) if (z > 0 || x > -1.75) for (const v of [0, 12.5]) if (go(x, z, v, null).far) spots.push([x, z, v]);
    expect(spots.length, 'spots that need a way off past 2 m').toBeGreaterThan(10);
    let worst = 0, sent = 0, n = 0;
    for (const [x, z, v] of spots) for (let q = 0; q < 8; q++) {
      const o = go(x, z, v, q);
      n++;
      worst = Math.max(worst, o.k);
      if (o.sent) sent++;
      expect(o.k * FIXED_DT, `(${x}, ${z}) at ${v} m/s, stick toward ${q}`).toBeLessThanOrEqual(2 + 2 * FIXED_DT);
    }
    console.log(`HELD ${spots.length} spots x 8 directions, jump and dodge pressed throughout: ${n} tries, longest on the top ${(worst * FIXED_DT).toFixed(2)} s, ${sent} sent back`);
  }, 120_000);
  it('… and a slideTop with no way off within 3 m still sends him back to safe ground (an authoring mistake stays one)', () => {
    const r = rig({ x: 40, y: 0, z: 40 }, { level: pitLevel([{ id: 7134, box: box3(-6, -30, -6, 6, 20, 6), material: 'stone', slideTop: true } as Solid], (_x, z) => (z > 30 ? 0 : -30)) });
    r.run(20);
    const before = r.p.unstuckReturns;
    putOn(r, 0, 20, 0);
    for (let k = 0; k < 60 && r.p.unstuckReturns === before; k++) r.step({});
    expect(r.p.unstuckReturns).toBe(before + 1);
  });
  it('(3) COLLISION ONLY: a flagged face — climbable or not, 6 m wide — is never climbed, grabbed, mantled, run, clung to or slid down', () => {
    const ATT = new Set(['wallRun', 'wallSlide', 'ledgeHang', 'mantle', 'climb']);
    for (const climbable of [false, true]) {
      const face = { id: 7120, box: box3(-3, 0, -0.3, 3, 4, 0.3), material: 'stone', slideTop: true, ...(climbable ? { climbable: true } : {}) } as Solid;
      const p: Piece = { name: 'face', box: face.box };
      for (const full of [false, true]) for (const style of [...STYLES, ...(full ? ['phase' as const] : [])]) for (let j = 0; j < 20; j++) {
        const modes = new Set<string>();
        const r: Rig = rig({ x: (j % 3 - 1) * 0.2, y: 0, z: -8 }, { yaw: 0, combat: full ? phaseKit() : undefined, level: flatLevel([face]) });
        let jt = -1;
        for (let k = 0; k < 200; k++) {
          const pr: Action[] = [];
          if (jt < 0 && r.p.body.grounded && -0.3 - r.p.pos.z <= 1 + (j % 5) * 0.5) { jt = k; pr.push('jump'); }
          if (jt >= 0 && style !== 'jump' && style !== 'runup' && k === jt + 10 + (j % 4) * 5) pr.push('jump');
          r.step({ yaw: 0, down: ['forward', 'sprint', ...(!r.p.body.grounded && r.p.vel.y > 0 ? ['jump'] as Action[] : [])], pressed: pr });
          modes.add(r.p.body.mode);
        }
        expect([...modes].filter((m) => ATT.has(m)), `${climbable ? 'climbable' : 'plain'} ${full ? 'Phase' : 'base'} ${style} #${j}`).toEqual([]);
        void p;
      }
    }
  }, 300_000);

  it('(1) NOT FOOTING in the motor\'s own state: dropped from 1 m onto a cap, he is never grounded on any step while over its top', () => {
    for (const p of [PIECES[1], PIECES[3]]) {
      const r = rig({ x: 8, y: 0, z: 8 }, { level: flatLevel([solid(p, true)]) });
      putOn(r, 0.05, p.box.max.y + 1, 0.05);
      let overTop = 0;
      for (let k = 0; k < 120; k++) {
        r.step({});
        if (onTop(p, r.p.pos.x, r.p.pos.y, r.p.pos.z)) { overTop++; expect(r.p.body.grounded, `${p.name} tick ${k}`).toBe(false); }
      }
      expect(overTop).toBeGreaterThan(0); // (he did come down on it)
      expect(r.p.body.grounded).toBe(true);
      expect(r.p.pos.y).toBeLessThan(0.05);
    }
  });
  it('(1) NOT FOOTING for a placement: placeOnGround never puts a body on a cap (the nearest point round it that is not one)', () => {
    const r = rig({ x: 8, y: 0, z: 8 }, { level: flatLevel([solid(PIECES[1], true)]) });
    const pos = placeOnGround(r.sim.physics, { x: 0, y: 6, z: 0 }, 0.35);
    expect(onTop(PIECES[1], pos.x, pos.y, pos.z)).toBe(false);
    expect((r.sim.physics.groundHeight(pos.x, pos.z, pos.y + 0.5).solid as { slideTop?: boolean } | null)?.slideTop ?? false).toBe(false);
  });

  // ---------------------------------------------------------------- #470 round 4: the reviewer's repros
  const CAP7 = (): Solid => ({ id: 7201, box: box3(-0.7, 0, -0.7, 0.7, 3, 0.7), material: 'stone', slideTop: true }) as Solid;
  const BOX4 = (): Solid[] => [
    { id: 7211, box: box3(-1.55, 0, -1.55, 1.55, 6, -0.95), material: 'stone' } as Solid,
    { id: 7212, box: box3(-1.55, 0, 0.95, 1.55, 6, 1.55), material: 'stone' } as Solid,
    { id: 7213, box: box3(-1.55, 0, -0.95, -0.95, 6, 0.95), material: 'stone' } as Solid,
    { id: 7214, box: box3(0.95, 0, -0.95, 1.55, 6, 0.95), material: 'stone' } as Solid,
  ];
  const ENEMIES: [string, 'blade' | 'archer' | 'bandit' | 'heavy' | 'phantom', typeof createNinja][] = [
    ['archer', 'archer', createArcher], ['blade', 'blade', createNinja], ['bandit', 'bandit', createBandit], ['heavy', 'heavy', createHeavy], ['phantom', 'phantom', createPhantom],
  ];
  for (const [name, cls, make] of ENEMIES) for (const boxed of [true, false]) {
    it(`the reviewer's ${boxed ? 'BOXED-IN' : 'open'} cap: a${name === 'archer' ? 'n' : ''} ${name} dropped from (0, 4, 0) onto a flagged 3 m cap${boxed ? ' walled 6 m on all four sides goes home ONCE: on valid ground within 1 s, never inside a wall' : ' is shed to the floor with no return (the control)'}`, () => {
      const r = rig({ x: 30, y: 0, z: 30 }, { level: flatLevel([CAP7(), ...(boxed ? BOX4() : [])]) });
      const kit = createCombatKit();
      const e = make({ id: 50, kind: 'ninja', class: cls, pos: { x: 0, y: 4, z: 0 }, yaw: 0, groupId: 9 } as EnemySpawn, r.sim.level, { shuriken: kit.shuriken } as never);
      r.sim.add(e);
      e.pos.x = 0; e.pos.y = 4; e.pos.z = 0;
      let jumps = 0, landed = -1, px = e.pos.x, pz = e.pos.z, insideWall = 0;
      for (let k = 0; k < 600; k++) {
        r.sim.step(emptyInput(), FIXED_DT);
        if (Math.hypot(e.pos.x - px, e.pos.z - pz) > 1) jumps++;
        px = e.pos.x; pz = e.pos.z;
        const bb = box3(e.pos.x - 0.3, e.pos.y + 0.05, e.pos.z - 0.3, e.pos.x + 0.3, e.pos.y + 1.6, e.pos.z + 0.3);
        if (!r.sim.physics.isFree(bb)) insideWall++;
        if (landed < 0 && e.pos.y < 0.1 && !(Math.abs(e.pos.x) < 0.7 && Math.abs(e.pos.z) < 0.7)) landed = k;
      }
      expect(landed, `${name}: ends on the floor`).toBeGreaterThanOrEqual(0);
      expect(landed * FIXED_DT, `${name}: within ${boxed ? 1 : 1.5} s`).toBeLessThanOrEqual(boxed ? 1 : 1.5); // (open: the fall to the cap and off it)
      expect(jumps, `${name}: returns home`).toBe(boxed ? 1 : 0);
      expect(insideWall, `${name}: never inside a solid`).toBe(0);
      expect(e.pos.y).toBeLessThan(0.1);
      if (boxed) expect(Math.abs(e.pos.x) > 1.55 || Math.abs(e.pos.z) > 1.55).toBe(true);
    }, 60_000);
  }
  it("the reviewer's off-centre cap under a placement: Motor.reset at (0, 0.05, 0) over a flagged chip between the support samples is NOT grounded there, and he is shed", () => {
    const chip = { id: 7301, box: box3(0.11, 0, 0.06, 0.27, 0.0495, 0.22), material: 'stone', slideTop: true } as Solid;
    const r = rig({ x: 8, y: 0, z: 8 }, { level: flatLevel([chip]) });
    r.p.body.reset({ x: 0, y: 0.05, z: 0 }, r.sim.physics, 0);
    // (#470 round 7: reset RELOCATES off the chip — never left grounded at the requested pose)
    const left = Math.hypot(r.p.body.pos.x, r.p.body.pos.z) < 1e-6;
    expect(left && r.p.body.grounded).toBe(false);
    const q = r.p.body.placedSafe({ x: 0, y: 0.05, z: 0 }, r.sim.physics); // (refused, or moved to valid ground off the chip)
    expect(q === null || Math.hypot(q.x, q.z) > 0.2).toBe(true);
    r.run(60);
    expect(r.p.body.grounded).toBe(true);
    const c = r.sim.physics.moveAndCollide({ pos: { ...r.p.pos }, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 }, FIXED_DT, { wasGrounded: true, stepHeight: 0.4, snapDown: 0.3 }) as { capStop?: unknown };
    expect(c.capStop ?? null).toBeNull(); // (he ends where the full footprint is off the chip)
  });

  // ---------------------------------------------------------------- #470 round 5: home only on a FLAGGED cap
  /** Drop an actor from (0, 4, 0) onto a 3 m top (flagged, or tagged) boxed by 6 m walls; 600 ticks. */
  const dropBoxed = (make: typeof createNinja, spawn: Partial<EnemySpawn>, topExtra: Partial<Solid>, boxed = true) => {
    const r = rig({ x: 30, y: 0, z: 30 }, { level: flatLevel([{ ...CAP7(), slideTop: undefined, ...topExtra } as Solid, ...(boxed ? BOX4() : [])]) });
    const kit = createCombatKit();
    const e = make({ id: 50, kind: 'ninja', pos: { x: 0, y: 4, z: 0 }, yaw: 0, groupId: 9, ...spawn } as EnemySpawn, r.sim.level, { shuriken: kit.shuriken } as never);
    r.sim.add(e);
    e.pos.x = 0; e.pos.y = 4; e.pos.z = 0;
    let jumps = 0, px = 0, pz = 0, landed = -1, minY = Infinity;
    const trace: number[] = [];
    for (let k = 0; k < 600; k++) {
      r.sim.step(emptyInput(), FIXED_DT);
      if (Math.hypot(e.pos.x - px, e.pos.z - pz) > 1) jumps++;
      px = e.pos.x; pz = e.pos.z;
      if (k > 60) minY = Math.min(minY, e.pos.y);
      if (landed < 0 && e.pos.y < 0.1) landed = k;
      trace.push(e.pos.x, e.pos.y, e.pos.z);
    }
    return { jumps, landed, minY, end: { ...e.pos }, trace };
  };
  const TAGGED: [string, Partial<EnemySpawn>, typeof createNinja][] = [['blade', { class: 'blade' }, createNinja], ['archer', { class: 'archer' }, createArcher], ['bandit', { class: 'bandit' }, createBandit]];
  /** 600 ticks with the actor PLACED on a 3 m top (y 3.001) tagged `tag`, boxed or open: a hash of its position and x
   *  velocity every tick (FNV-1a over the values × 1e6) and the largest single-tick move. */
  const tagTrace = (make: typeof createNinja, spawn: Partial<EnemySpawn>, tag: string, boxed: boolean) => {
    const r = rig({ x: 30, y: 0, z: 30 }, { level: flatLevel([{ id: 7201, box: box3(-0.7, 0, -0.7, 0.7, 3, 0.7), material: 'stone', tag } as Solid, ...(boxed ? BOX4() : [])]) });
    const kit = createCombatKit();
    const e = make({ id: 50, kind: 'ninja', pos: { x: 0, y: 4, z: 0 }, yaw: 0, groupId: 9, ...spawn } as EnemySpawn, r.sim.level, { shuriken: kit.shuriken } as never);
    r.sim.add(e); e.pos.x = 0; e.pos.y = 3.001; e.pos.z = 0;
    let h = 2166136261, px = 0, pz = 0, maxStep = 0;
    for (let k = 0; k < 600; k++) {
      r.sim.step(emptyInput(), FIXED_DT);
      for (const v of [e.pos.x, e.pos.y, e.pos.z, (e as unknown as { vel?: { x: number } }).vel?.x ?? 0]) { h ^= Math.round(v * 1e6); h = Math.imul(h, 16777619) >>> 0; }
      maxStep = Math.max(maxStep, Math.hypot(e.pos.x - px, e.pos.z - pz)); px = e.pos.x; pz = e.pos.z;
    }
    return { hash: h.toString(16), maxStep };
  };
  // main 02b1f6aa's traces of these very runs (measured: identical for 'trunk' and 'ward'; #470 round 4's head differed boxed)
  const MAIN: Record<string, string> = { 'blade boxed': '42eff7ce', 'archer boxed': '42eff7ce', 'bandit boxed': 'a0df8ee0', 'blade open': '10598d83', 'archer open': '10598d83', 'bandit open': 'ef271d78' };
  for (const tag of ['trunk', 'ward'] as const) for (const [name, spawn, make] of TAGGED) for (const boxed of [true, false]) {
    it(`unflagged: a${name === 'archer' ? 'n' : ''} ${name} placed on a '${tag}' top, ${boxed ? 'boxed in by taller walls' : 'open'}: step for step main's trace (never sent home)`, () => {
      const o = tagTrace(make, spawn, tag, boxed);
      expect(o.hash).toBe(MAIN[`${name} ${boxed ? 'boxed' : 'open'}`]);
      expect(o.maxStep).toBeLessThan(0.3); // (no return: nothing moves it in one step)
    }, 60_000);
  }
  const BOSSES: [string, Partial<EnemySpawn>, typeof createNinja][] = [
    ['the master', { kind: 'shogun', boss: 'shogun' }, createShogunMaster],
    ['the Empress', { kind: 'shogun', boss: 'dragonEmpress' }, createDragonEmpress],
    ['the Ronin', { kind: 'shogun', boss: 'hollowRonin' }, createHollowRonin],
    ['the King', { kind: 'shogun', boss: 'banditKing' }, createBanditKing],
  ];
  for (const [name, spawn, make] of BOSSES) {
    it(`${name}, boxed in on a FLAGGED cap, goes home exactly once and ends on the floor`, () => {
      const o = dropBoxed(make, spawn, { slideTop: true } as Partial<Solid>);
      expect(o.jumps).toBe(1);
      expect(o.landed).toBeGreaterThanOrEqual(0);
      expect(o.end.y).toBeLessThan(0.1);
    }, 60_000);
  }
});
