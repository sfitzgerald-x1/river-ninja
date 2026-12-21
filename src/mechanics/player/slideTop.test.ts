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
import { createBandit } from '../bandit';
import { createCombatKit } from '../combat/kit';
import { createNinja } from '../enemies';
import { createHeavy } from '../heavy';
import { createPhantom } from '../phantom';
import { standable } from '../phantom/appear';
import { isUnstandableTop } from '../shared/kinematics';
import { RETURN_POSE } from '../shared/tuning';
import { phaseKit } from './jumpkit';
import { flatLevel } from './kickkit';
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
});
