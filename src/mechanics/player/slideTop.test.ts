// SLIDE-TOP (the Mechanics Lead's ruling for the Shogun's forecourt and the pagoda): a solid flagged `slideTop` — a wall top, pier, screen or dome a body may not stand on. Its TOP sheds any body like a trunk's (never a
// floor, a support, a return pose or a placement), it is never grabbed, mantled, climbed, vaulted or wall-run, and it
// stops a body like a wall (no stem deflection: that stays a trunk's). It is a FLAG, independent of the tag a renderer draws by;
// the motor and `kinematics.isUnstandableTop` read it, so every enemy class sheds off it too.
// Fixtures: plain boxes on flat ground, with the real Player (both kits) and the real enemy factories.
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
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
import { buildJourney } from '../../world/ascent/journey';
import { LOCAL } from './motor';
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
  // ('bandit open', 2026-12-23, his owner's word: since #586 a bandit who can't get back to his post stops circling after 8 s without headway
  //  (`BANDIT_AI.homeStall`) and stands; the first 490 steps are unchanged. Before: ef271d78)
  const MAIN: Record<string, string> = { 'blade boxed': '42eff7ce', 'archer boxed': '42eff7ce', 'bandit boxed': 'a0df8ee0', 'blade open': '10598d83', 'archer open': '10598d83', 'bandit open': '5bd7596b' };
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

describe('NO GLIDE ALONG A TOP: whatever he presses, a slideTop he touches lets him go', () => {
  // (World Construction's find: 3 cm of him over the edge, his own way ALONG the top passed for a way off: 54 m in 7 s)
  /** Counts the steps in which a top held him up (each asks `topExit` once), also one he is off again within. */
  const watch = (r: Rig): { n: number } => {
    const b = r.p.body as unknown as { topExit(t: Solid): { x: number; z: number } }, was = b.topExit.bind(b), c = { n: 0 };
    b.topExit = (t) => { c.n++; return was(t); };
    return c;
  };
  /** What a stretch held up may carry him along: 2 m and the step or two in which he turns off at a sprint; in an air dash the
   *  dash's own 3.2 m after the metre a top may carry him. */
  const most = (act: string): number => (act === 'dodge' ? 4.4 : 2.5);
  /** … and last: 0.6 s. (Only from the middle third of a top 2.4 to 3 m wide the way to its edge alone takes longer: a row of its own.) */
  const LONGEST = 0.6;
  const wideMiddle = (w: number, z0: number): boolean => w >= 2.4 && Math.abs(z0) <= w / 6;
  /** He is dropped at `z0` on a cap 60 m long along x (`w` wide, `h` high), and `after` ticks after his first touch jumps or
   *  dashes along it (`dir` ±1), forward and sprint held from then on. Per unbroken stretch held up by the cap: s and m along. */
  const glide = (w: number, h: number, z0: number, act: 'jump' | 'dodge' | 'run', after: number, dir: number, extra: Solid[] = [], kind: Partial<Solid> = { slideTop: true }) => {
    const cap = { id: 7201, box: box3(-30, 0, -w / 2, 30, h, w / 2), material: 'stone', ...kind } as Solid;
    const r = rig({ x: -20 * dir, y: h + 1.2, z: z0 }, { yaw: (dir * Math.PI) / 2, settle: 0, level: flatLevel([cap, ...extra]) });
    const c = watch(r);
    let touch = -1, run = 0, from = 0, held = 0, along = 0, blocked = 0;
    for (let k = 0; k < 480; k++) {
      const on = touch >= 0 && k > touch + after, now = touch >= 0 && k === touch + after + 1;
      r.step(on ? { yaw: (dir * Math.PI) / 2, down: ['forward', 'sprint', ...(act === 'jump' && k < touch + 40 ? ['jump' as const] : [])], pressed: now && act !== 'run' ? [act] : [] } : { yaw: (dir * Math.PI) / 2 });
      blocked = Math.max(blocked, blockedFor(r));
      const p = r.p.pos, up = c.n > 0;
      c.n = 0;
      expect(r.p.body.grounded && p.y > h - 0.1).toBe(false);
      if (up && run === 0) from = p.x;
      run = up ? run + 1 : 0;
      if (up && touch < 0) touch = k;
      if (up) { held = Math.max(held, run * FIXED_DT); along = Math.max(along, Math.abs(p.x - from)); }
      if (r.p.body.grounded) break;
    }
    return { touch, held, along, open: blocked < 0.25 && r.p.unstuckReturns === 0 };
  };
  for (const h of [8, 3]) it(`caps 0.1 to 3 m wide, ${h} m high: touched, then jumped, dashed or run along either way: held for 0.6 s and 2.5 m at most, 4.4 m with the dash, never put back`, () => {
    let n = 0;
    const seen: Record<string, [number, number]> = {}, bad: string[] = [];
    for (const w of [0.1, 0.3, 0.6, 1.5, 3]) for (const z0 of [0, 0.2, w / 2, w / 2 + 0.3, w / 2 + 0.33, -w / 2 - 0.32].filter((q) => !wideMiddle(w, q))) for (const act of ['jump', 'dodge', 'run'] as const) for (const after of [0, 1, 2, 4, 8]) for (const dir of [1, -1]) {
      const g = glide(w, h, z0, act, after, dir);
      expect(g.touch).toBeGreaterThanOrEqual(0);
      n++;
      const q = (seen[`${w} m ${act}`] ??= [0, 0]);
      q[0] = Math.max(q[0], g.held);
      q[1] = Math.max(q[1], g.along);
      if (g.held > LONGEST || g.along > most(act) || !g.open) bad.push(`${w} m wide, from z ${z0.toFixed(2)}, ${act} after ${after} ticks, ${dir > 0 ? '+x' : '-x'}: ${g.held.toFixed(2)} s, ${g.along.toFixed(2)} m${g.open ? '' : ', no way off'}`);
    }
    console.log(`GLIDE ${h} m high, ${n} tries, longest held and farthest along: ${Object.entries(seen).map(([k, v]) => `${k} ${v[0].toFixed(2)} s ${v[1].toFixed(2)} m`).join(', ')}`);
    expect(bad).toEqual([]);
  }, 300_000);
  // THE MECHANICS LEAD (2026-12-23): from the middle third of a top 2.4 to 3 m wide, landed on at rest, he may take 0.7 s, for the 1.5 m to its
  // edge; every other case keeps 0.6 s. What the limit protects stays exact: nothing is given back, and he gets no higher.
  /** Lifts him to `to` in steps under 3 m, at rest: his trail stays as it is (a return needs ground he walked). */
  const lift = (r: Rig, to: { x: number; y: number; z: number }): void => {
    const p = r.p.pos, put = (y: number, x: number, z: number): void => { Object.assign(p, { x, y, z }); Object.assign(r.p.body.vel, { x: 0, y: 0, z: 0 }); };
    while (p.y < to.y - 2.5) { put(p.y + 2.5, p.x, p.z); r.step({}); }
    put(to.y, p.x, p.z);
    while (Math.abs(p.z - to.z) > 2.5) { put(to.y, p.x, p.z + 2.5 * Math.sign(to.z - p.z)); r.step({}); }
    put(to.y, to.x, to.z);
    expect(r.p.unstuckReturns).toBe(0);
  };
  /** Seconds the clock for "no way off this top" has run (0.25 s: his safe return). */
  const blockedFor = (r: Rig): number => (r.p.body as unknown as { slideTopBlocked: number }).slideTopBlocked;
  /** He WALKS up to a cap 60 m long and `w` wide (his trail: a return needs ground he stood on), is lifted over it in steps under 3 m, which
   *  leave the trail as it is, and dropped at rest at `z0`, his double jump and dash spent; no key. */
  const rest = (w: number, z0: number, h = 3): { touch: number; held: number; rise: number; given: string[]; back: number; low: boolean } => {
    const cap = { id: 7201, box: box3(-30, 0, -w / 2, 30, h, w / 2), material: 'stone', slideTop: true } as Solid;
    const r = rig({ x: 5, y: 0, z: w / 2 + 7 }, { yaw: Math.PI, level: flatLevel([cap]) }), c = watch(r);
    for (let k = 0; k < 600 && r.p.pos.z > w / 2 + 1; k++) r.step({ yaw: Math.PI, down: ['forward'] });
    for (let k = 0; k < 30; k++) r.step({});
    expect(r.p.body.grounded && r.p.pos.y < 0.1).toBe(true);
    lift(r, { x: r.p.pos.x, y: h + 1.2, z: z0 });
    const f = r.p.body as unknown as { airJumpAvailable: boolean; airDashAvailable: boolean; coyoteLeft(): number };
    f.airJumpAvailable = false;
    f.airDashAvailable = false;
    const given = new Set<string>();
    let touch = -1, last = -1, y0 = 0, rise = 0;
    for (let k = 0; k < 240 && !r.p.unstuckReturns; k++) {
      c.n = 0;
      r.step({});
      if (r.p.unstuckReturns) break;
      if (c.n) { if (touch < 0) { touch = k; y0 = r.p.pos.y; } last = k; }
      if (touch < 0) continue;
      if (r.p.pos.y < h - 1) break; // (off it, past its edge)
      rise = Math.max(rise, r.p.pos.y - y0);
      if (f.airJumpAvailable) given.add('double jump');
      if (f.airDashAvailable) given.add('dash');
      if (r.p.body.grounded || f.coyoteLeft() > 0) given.add('ground');
    }
    return { touch, held: (last - touch + 1) * FIXED_DT, rise, given: [...given], back: r.p.unstuckReturns, low: r.p.pos.y < h - 1 };
  };
  it('from the middle of a top 2.4 to 3 m wide, landed on at rest: off it in 0.7 s, nothing given back, no higher', () => {
    const bad: string[] = [];
    let slowest = 0;
    for (const w of [2.4, 2.7, 3]) for (const z0 of [0, w / 12, w / 6, -w / 12, -w / 6]) {
      for (const h of [3, 8]) {
        const q = rest(w, z0, h);
        slowest = Math.max(slowest, q.held);
        if (q.touch < 0 || !q.low || q.back || q.held > 0.7 || q.rise > 0.05 || q.given.length) bad.push(`${w} m wide, ${h} m high, z ${z0.toFixed(2)}: ${JSON.stringify(q)}`);
      }
      for (const act of ['jump', 'dodge', 'run'] as const) for (const after of [0, 2, 8]) for (const dir of [1, -1]) {
        const g = glide(w, 8, z0, act, after, dir);
        if (g.touch < 0 || g.held > 0.7 || g.along > most(act) || !g.open) bad.push(`${w} m, z ${z0.toFixed(2)}, ${act} after ${after}: ${g.held.toFixed(2)} s, ${g.along.toFixed(2)} m`);
      }
    }
    console.log(`GLIDE wide middle: off after ${slowest.toFixed(2)} s at most`);
    expect(bad).toEqual([]);
  }, 120_000);
  it('eaves 15 m wide (the palace court): off them or put back in 1.0 s, nothing given back, no higher', () => {
    const bad: string[] = [];
    let slowest = 0, back = 0, n = 0;
    for (const z0 of [0, 1.5, -1.5, 3, 4.5, 5.5, 6.2, 6.8, 7.3, -7.3]) {
      const q = rest(15, z0);
      n++;
      back += q.back ? 1 : 0;
      slowest = Math.max(slowest, q.held);
      if (q.touch < 0 || !(q.low || q.back) || q.held > 1 || q.rise > 0.05 || q.given.length) bad.push(`z ${z0}: ${JSON.stringify(q)}`);
    }
    console.log(`GLIDE eaves 15 m wide: ${n} drops, ${back} put back, held ${slowest.toFixed(2)} s at most`);
    expect(bad).toEqual([]);
  }, 60_000);
  it("nor along a boss ward's top", () => {
    let held = 0, along = 0;
    for (const w of [0.3, 0.6, 1]) for (const z0 of [0, w / 2, w / 2 + 0.3, w / 2 + 0.33, -w / 2 - 0.32]) for (const act of ['jump', 'dodge', 'run'] as const) for (const after of [0, 2, 8]) for (const dir of [1, -1]) {
      const g = glide(w, 8, z0, act, after, dir, [], { tag: 'ward' });
      expect(g.touch).toBeGreaterThanOrEqual(0);
      expect(g.open).toBe(true);
      held = Math.max(held, g.held);
      if (act !== 'dodge') along = Math.max(along, g.along);
      expect(g.along).toBeLessThanOrEqual(most(act));
    }
    console.log(`GLIDE ward: held at most ${held.toFixed(2)} s, ${along.toFixed(2)} m along but for the dash`);
    expect(held).toBeLessThanOrEqual(0.6);
  }, 120_000);
  it('A CAP IS NOT A ROAD: from his first touch, with double jump and dash unspent, only what those two carry him', () => {
    // a 3 m cap 120 m long, arriving at a sprint along it: jump and dash in either order at any of these ticks, steering
    // along it or a little inward / outward; m along from the first touch to the last one
    const cap = { id: 7203, box: box3(-40, 0, -1.5, 80, 8, 1.5), material: 'stone', slideTop: true } as Solid;
    let far = 0, at = '', n = 0;
    for (const z0 of [0, 1.2, 1.8]) for (const jump of [1, 5, 15, 30]) for (const dash of [2, 10, 25, 45, 60]) for (const turn of [-12, -4, 0, 4, 12]) {
      const r = rig({ x: -30, y: 8.8, z: z0 }, { yaw: Math.PI / 2, settle: 0, level: flatLevel([cap]) });
      (r.p.body.vel as { x: number }).x = 12.5;
      const c = watch(r);
      let touch = -1, x0 = 0, last = 0;
      for (let k = 0; k < 600; k++) {
        const a = touch < 0 ? -1 : k - touch;
        r.step({ yaw: Math.PI / 2 + (turn * Math.PI) / 180, down: ['forward', 'sprint', ...(a >= jump && a < jump + 40 ? ['jump' as const] : [])], pressed: a === jump ? ['jump'] : a === dash ? ['dodge'] : [] });
        const p = r.p.pos;
        if (c.n > 0) {
          c.n = 0;
          if (touch < 0) [touch, x0] = [k, p.x];
          last = p.x - x0;
        }
        if (r.p.body.grounded) break;
      }
      if (touch < 0) continue; // (steered past it before he came down)
      n++;
      if (last > far) { far = last; at = `from z ${z0}, jump at ${jump}, dash at ${dash}, ${turn} deg off`; }
    }
    console.log(`TRAVEL ${n} tries: at most ${far.toFixed(1)} m along from the first touch to the last (${at})`);
    expect(n).toBeGreaterThan(200);
    expect(far).toBeLessThan(12);
  }, 300_000);
  /** At a sprint along +x (12.5 m/s) from `x0`, `edge` m of his body on the cap's edge at z `side`, forward and sprint held, `turn` degrees off
   *  (+: inward). Per unbroken stretch held up: s, m along; and the slowest he goes along +x while he is held or just off (3 steps). */
  const rush = (solids: Solid[], x0: number, y: number, z0: number, turn = 0, ground?: (z: number) => number, walked = false, then?: (r: Rig) => void) => {
    const r = rig(walked ? { x: x0, y: 0, z: -10 } : { x: x0, y: y + 0.4, z: z0 }, { yaw: walked ? 0 : Math.PI / 2, settle: walked ? 30 : 0, level: (l) => { flatLevel(solids)(l); if (ground) l.terrain = terrainFromFn(-60, -60, 0.25, 481, 481, (_x, z) => ground(z)); } });
    if (walked) { for (let k = 0; k < 600 && r.p.pos.z < -5; k++) r.step({ yaw: 0, down: ['forward'] }); lift(r, { x: r.p.pos.x, y: y + 0.4, z: z0 }); }
    then?.(r);
    Object.assign(r.p.body.vel, { x: 12.5, y: -1, z: 0 });
    const c = watch(r);
    let touch = -1, run = 0, from = 0, held = 0, along = 0, slow = Infinity, off = 0, blocked = 0;
    for (let k = 0; k < 420; k++) {
      r.step({ yaw: Math.PI / 2 + (turn * Math.PI) / 180, down: ['forward', 'sprint'] });
      const q = r.p.pos, up = c.n > 0;
      c.n = 0;
      blocked = Math.max(blocked, blockedFor(r));
      if (r.p.unstuckReturns) return { touch, held, along, slow, back: true, open: false, y: r.p.pos.y, z: r.p.pos.z };
      if (up && run === 0) from = q.x;
      run = up ? run + 1 : 0;
      off = up ? 0 : off + 1;
      if (up && touch < 0) touch = k;
      if (touch >= 0 && off <= 3) slow = Math.min(slow, r.p.body.vel.x);
      if (up) { held = Math.max(held, run * FIXED_DT); along = Math.max(along, Math.abs(q.x - from)); }
      if (r.p.body.grounded || q.x > 60) break;
    }
    return { touch, held, along, slow, back: false, open: blocked < 0.25, y: r.p.pos.y, z: r.p.pos.z };
  };
  const strip = (x0: number, x1: number, h: number, z0: number, z1: number, id = 7210, more: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, 0, z0, x1, h, z1), material: 'stone', slideTop: true, ...more }) as Solid;

  it('anywhere along a long top, before its middle and past it, straight or steering a little: 2.5 m at most (the readers: 14 to 20 m past the middle)', () => {
    let n = 0, far = 0, held = 0;
    const bad: string[] = [];
    for (const w of [0.3, 0.8, 1.5, 3]) for (const x0 of [-20, -8, 2, 10, 16, 22, 26]) for (const edge of [0.005, 0.01, 0.02, 0.035, 0.05, 0.08]) for (const turn of [0, 0.1, 0.3, 1, 3, 8, -0.3, -1]) {
      const g = rush([strip(-30, 30, 8, -w / 2, w / 2)], x0, 8, -w / 2 - 0.35 + edge, -turn);
      if (g.touch < 0) continue;
      n++;
      far = Math.max(far, g.along);
      held = Math.max(held, g.held);
      if (g.along > 2.5 || !g.open) bad.push(`${w} m wide, from x ${x0}, ${edge * 100} cm on the edge, ${turn} degrees inward: ${g.along.toFixed(1)} m${g.open ? '' : ', no way off'}`);
    }
    console.log(`GLIDE past the middle: ${n} tries, at most ${far.toFixed(2)} m and ${held.toFixed(2)} s`);
    expect(n).toBeGreaterThan(500);
    expect(bad).toEqual([]);
  }, 300_000);

  // (from 3 cm on he is off within the first metre: main's own way off, before the middle of a long top backwards at 3 m/s, and only printed)
  it('by one or two centimetres on the edge at a sprint: off it sideways, still going forward, never thrown back', () => {
    const back: string[] = [];
    for (const w of [0.3, 1.5]) for (const x0 of [-20, 0, 16]) for (const edge of [0.01, 0.02, 0.03, 0.035, 0.05]) {
      const g = rush([strip(-30, 30, 8, -w / 2, w / 2)], x0, 8, -w / 2 - 0.35 + edge);
      if (edge > 0.025) { back.push(`${w} m wide from x ${x0}, ${(edge * 100).toFixed(1)} cm: ${g.slow.toFixed(1)}`); continue; }
      expect(g.touch).toBeGreaterThanOrEqual(0);
      expect(g.open).toBe(true);
      expect(g.slow, `${w} m wide from x ${x0}, ${edge * 100} cm on it: slowest along his way`).toBeGreaterThan(6);
    }
    console.log(`GLIDE first metre, slowest along his way (m/s): ${back.join('; ')}`);
  });

  // (no room for him over the edge beside him: his way stays what it was, and his safe return takes him after 0.25 s; from a ward it is refused
  //  where the ground he walked lies beyond it, and he goes on to its end, as ever: the game has no such ward, see the row on their width)
  for (const [kind, k] of [['slide-off', {}], ['ward', { slideTop: undefined, tag: 'ward' }], ['trunk', { slideTop: undefined, tag: 'trunk' }]] as [string, Partial<Solid>][])
    it(`a gap beside a ${kind} top, too narrow for him, a wall 0.68 m off or a second top 0.66 m off: ${kind === 'ward' ? 'never put back across the ward' : 'his safe return takes him'}`, () => {
      const bad: string[] = [];
      for (const w0 of [-3.2, -0.75]) for (const [name, other] of [['wall', { id: 7211, box: box3(-30, 0, 1.43, 30, 14, 3), material: 'stone' } as Solid], ['second top', strip(-30, 30, 8, 1.41, 5.4, 7212, k)]] as [string, Solid][])
        for (const x0 of [-20, 5]) {
          const g = rush([strip(-30, 30, 8, w0, 0.75, 7210, k), other], x0, 8, 0.75 + (name === 'wall' ? 0.328 : 0.33), 0, undefined, true);
          if (g.touch < 0 || g.back !== (kind !== 'ward') || (g.back && (g.along > 4 || g.held > 0.6))) bad.push(`${name} from x ${x0}, ${(0.75 - w0).toFixed(2)} m wide: ${JSON.stringify(g)}`);
        }
      expect(bad).toEqual([]);
    });

  it("a ward's top with both sides blocked, his walked ground beyond it: his safe return is refused there (never through a ward), and he creeps along it and comes off over its end (the game has no such spot: the next row)", () => {
    const k = { slideTop: undefined, tag: 'ward' };
    const g = rush([strip(-30, 30, 8, -0.75, 0.75, 7210, k), strip(-30, 30, 8, 1.41, 5.4, 7212, k), strip(-30, 30, 8, -5.4, -1.41, 7216, k)], 24, 8, 1.08, 0, undefined, true);
    console.log(`GLIDE both sides blocked: held ${g.held.toFixed(2)} s, ${g.along.toFixed(2)} m along, ${g.back ? 'put back' : 'off by himself'}, at y ${g.y.toFixed(2)}`);
    expect(g.touch).toBeGreaterThanOrEqual(0);
    expect(g.back).toBe(false);
    expect(g.y).toBeLessThan(7);
  });

  it('every shedding top his safe return may not cross (a ward, a wall touching a gate or ward) is 2 m wide at most; where both its sides are blocked (at the ends of some wards) he still comes off it or is put back within 1 s, whatever he holds', () => {
    const wide: string[] = [], shut: string[] = [], held: string[] = [];
    let tries = 0, longestHeld = 0, back = 0;
    let n = 0, widest = 0, spots = 0;
    for (const seed of [1, 2, 3]) {
      const L = buildJourney(seed), thin = (b: Box3): number => Math.min(b.max.x - b.min.x, b.max.z - b.min.z);
      const wards = [...L.solids.filter((q) => q.tag === 'ward').map((q) => q.box), ...L.forts.flatMap((f) => f.wards ?? [])];
      const bars = [...wards, ...L.solids.filter((q) => q.tag === 'gate').map((q) => q.box), ...L.forts.flatMap((f) => (f.gate ? [f.gate] : []))];
      const near = (u: Box3, c: Box3): boolean => (['x', 'y', 'z'] as const).every((k) => u.min[k] <= c.max[k] + (k === 'y' ? 0 : 0.1) && u.max[k] >= c.min[k] - (k === 'y' ? 0 : 0.1));
      const beside = L.solids.filter((q) => (q as { slideTop?: boolean }).slideTop && bars.some((c) => near(q.box, c))).map((q) => q.box);
      const real = rig({ ...L.spawns.player }, { settle: 0, level: (l) => { Object.assign(l, structuredClone(L), { spawns: { ...L.spawns, enemies: [] } }); } }), c = watch(real), ph = new PhysicsWorld(real.sim.level);
      const doors = (L.forts.flatMap((f) => [...(f.wards ?? []).map((box) => ({ box, tag: 'ward' })), ...(f.gate ? [{ box: f.gate, tag: 'gate' }] : [])]).map((o, i) => ({ id: 960000 + i, material: 'stone', ...o }) as Solid));
      ph.setDynamicSolids(doors);
      const body = (x: number, y: number, z: number): Box3 => box3(x - 0.35, y, z - 0.35, x + 0.35, y + 1.7, z + 0.35);
      const sheds = (q: Solid): boolean => q.tag === 'ward' || (q as { slideTop?: boolean }).slideTop === true;
      for (const b of [...wards, ...beside]) {
        const a = b.max.x - b.min.x < b.max.z - b.min.z ? 'x' : 'z', l = a === 'x' ? 'z' : 'x', y = b.max.y + 0.01;
        for (let t = b.min[l] + 0.1; t < b.max[l]; t += 0.5) {
          const at = (v: number): [number, number, number] => (a === 'x' ? [v, y, t] : [t, y, v]);
          // (can he be on it here at all, over its middle or hanging over either edge?)
          if (![(b.min[a] + b.max[a]) / 2, b.min[a] - 0.3, b.max[a] + 0.3].some((v) => ph.isFree(body(...at(v))))) continue;
          spots++;
          const open = [b.min[a] - 0.37, b.max[a] + 0.37].some((v) => ph.isFree(body(...at(v))) && !ph.querySolids(box3(at(v)[0] - 0.355, y - 0.3, at(v)[2] - 0.355, at(v)[0] + 0.355, y + 0.04, at(v)[2] + 0.355)).some((q) => sheds(q) && q.box.max.y <= y + 0.05));
          if (open) continue;
          shut.push(`seed ${seed}: (${at((b.min[a] + b.max[a]) / 2).map((v) => v.toFixed(1)).join(', ')})`);
          // the real player there, every barrier shut, no ground he walked (the worst for his return): no key, or forward and sprint in 16 directions
          if (seed === 1) for (const v of [(b.min[a] + b.max[a]) / 2, b.min[a] - 0.3, b.max[a] + 0.3]) for (let k = -1; k < 16; k++) {
            const [x, , z] = at(v);
            if (!ph.isFree(body(x, y + 0.3, z))) continue;
            real.p.respawn({ x, y: y + 0.3, z }, real.sim.context(emptyInput(), FIXED_DT));
            real.sim.physics.setDynamicSolids(doors);
            const was = real.p.unstuckReturns;
            let run = 0, most = 0;
            for (let i = 0; i < 180 && real.p.unstuckReturns === was && !real.p.body.grounded && real.p.pos.y > b.max.y - 1.5; i++) {
              c.n = 0;
              real.step(k < 0 ? {} : { yaw: (k * Math.PI) / 8, down: ['forward', 'sprint'] });
              run = c.n ? run + 1 : 0;
              most = Math.max(most, run);
            }
            tries++;
            back += real.p.unstuckReturns - was;
            longestHeld = Math.max(longestHeld, most * FIXED_DT);
            if (most * FIXED_DT > 1) held.push(`(${x.toFixed(2)}, ${b.max.y.toFixed(2)}, ${z.toFixed(2)}), ${k < 0 ? 'no key' : `toward ${((k * 180) / 8).toFixed(0)} deg`}: held ${(most * FIXED_DT).toFixed(2)} s, ends at (${real.p.pos.x.toFixed(2)}, ${real.p.pos.y.toFixed(2)}, ${real.p.pos.z.toFixed(2)})`);
          }
        }
        n++;
        widest = Math.max(widest, thin(b));
        if (thin(b) > 2) wide.push(`seed ${seed}: x ${b.min.x.toFixed(1)}..${b.max.x.toFixed(1)}, y ${b.min.y.toFixed(1)}..${b.max.y.toFixed(1)}, z ${b.min.z.toFixed(1)}..${b.max.z.toFixed(1)}`);
      }
    }
    console.log(`GLIDE tops his return may not cross, seeds 1 to 3: ${n}, the widest ${widest.toFixed(2)} m, ${spots} spots he can be at, ${shut.length} with both sides blocked${shut.length ? `: ${shut.slice(0, 8).join(' | ')}` : ''}; there ${tries} tries, held ${longestHeld.toFixed(2)} s at most, ${back} put back${wide.length ? `; over 2 m: ${wide.join(' | ')}` : ''}`);
    expect(n).toBeGreaterThan(10);
    expect(wide).toEqual([]);
    expect(tries).toBeGreaterThan(20);
    expect(held).toEqual([]);
  }, 60_000);

  // THE MECHANICS LEAD (2026-12-23), for trunks and wards being put back too: never out of a sealed court, and the first metre as ever
  it("in a sealed boss's court, a trunk's top with no way off, his walked ground outside it: he never ends up outside the court", () => {
    const k = { slideTop: undefined, tag: 'trunk' }, court = box3(-50, -5, -4, 50, 40, 50);
    for (const x0 of [-20, 5]) {
      const g = rush([strip(-30, 30, 8, -3.2, 0.75, 7210, k), { id: 7211, box: box3(-30, 0, 1.43, 30, 14, 3), material: 'stone' } as Solid], x0, 8, 1.078, 0, undefined, true, (r) => {
        (r.sim.level as { forts: unknown[] }).forts = [{ id: 1, name: 'a court', bounds: court, courtyard: court, wards: [], seal: [] }];
        r.sim.physics.setDynamicSolids([{ id: 9100, box: box3(44, 0, 44, 46, 4, 46), material: 'stone', tag: 'ward', group: 1 } as Solid]);
      });
      expect(g.z, `from x ${x0}`).toBeGreaterThan(-4);
    }
  });

  /** A deck he sprints off along +z, then what is given; with the rule or without it (main's way off alone). Steps until he is 0.5 m under `low`, or 900. */
  const off = (on: boolean, solids: Solid[], x: number, low: number): { x: number; steps: number; asked: number; back: number } => {
    const rule = LOCAL as { topExitPromise: number }, was = rule.topExitPromise;
    rule.topExitPromise = on ? was : Infinity;
    try {
      const r = rig({ x, y: 8.102, z: -10 }, { yaw: 0, settle: 4, level: flatLevel(solids) }), p = r.p as unknown as { unstuckPose(c: unknown): unknown }, ask = p.unstuckPose.bind(p);
      let asked = 0, k = 0;
      p.unstuckPose = (c) => { asked++; return ask(c); };
      for (; k < 900 && r.p.pos.y > low - 0.5 && !r.p.unstuckReturns; k++) r.step({ yaw: 0, down: ['forward', 'sprint'] });
      return { x: r.p.pos.x, steps: k, asked, back: r.p.unstuckReturns };
    } finally { rule.topExitPromise = was; }
  };
  it('along a shut gate or ward beside the top and lower than it: never over it where he would not have gone without the rule (Sol: 335 of 648)', () => {
    let n = 0, over = 0, back = 0;
    const bad: string[] = [];
    for (const tag of ['gate', 'ward']) for (const g0 of [0.36, 0.39, 0.45, 0.55]) for (const thick of [0.13, 0.3]) for (const less of [0.1, 0.18, 0.35, 0.8, 2]) for (const x of [0.322, 0.332, 0.342]) {
      const mid = g0 + thick / 2, lay = [{ id: 1, box: box3(-1.5, 0, 0, 0, 8, 40), material: 'stone', slideTop: true }, { id: 2, box: box3(g0, 0, -2, g0 + thick, 8 - less, 39), material: 'wood', slideTop: true, tag }, { id: 3, box: box3(-2.6, 0, -17, Math.min(g0 - 0.005, 0.385), 8.1, 0), material: 'stone' }] as Solid[];
      const a = off(true, lay, x, 8 - less), b = off(false, lay, x, 8 - less);
      n++;
      back += a.back;
      if (b.x > mid) over++;
      if (a.x > mid && !(b.x > mid)) bad.push(`${tag} from x ${g0}, ${thick} m thick, ${less} m lower, he at ${x}: ends at x ${a.x.toFixed(3)}, without the rule ${b.x.toFixed(3)}`);
    }
    console.log(`GLIDE beside a shut gate: ${n} runs, ${back} put back, ${bad.length} over it only with the rule, ${over} without the rule${bad.length ? `: ${bad.slice(0, 6).join(' | ')}` : ''}`);
    expect(bad).toEqual([]);
  }, 120_000);
  it('on a ward 0.4 m wide between two taller walls: off it no later than without the rule, or put back, and a refused return asked again only after 2 s (Sol)', () => {
    const bad: string[] = [], seen: string[] = [];
    for (const gap of [0.66, 0.68, 0.695, 0.699, 0.705]) for (const x of [0, 0.25, 0.45, 0.52]) {
      const wall = (id: number, x0: number, x1: number): Solid => ({ id, box: box3(x0, 0, -17, x1, 14, 60), material: 'stone' }) as Solid;
      const lay = [{ id: 1, box: box3(-0.2, 0, 0, 0.2, 8, 25), material: 'stone', tag: 'ward' } as Solid, wall(2, 0.2 + gap, 2), wall(3, -2, -0.2 - gap), { id: 4, box: box3(-0.2 - gap, 0, -17, 0.2 + gap, 8.1, 0), material: 'stone' } as Solid];
      const a = off(true, lay, x, 8), b = off(false, lay, x, 8);
      seen.push(`${gap}/${x}: ${a.back ? 'back ' : ''}${(a.steps * FIXED_DT).toFixed(1)} s, ${a.asked} asked, without ${(b.steps * FIXED_DT).toFixed(1)} s`);
      if ((!a.back && a.steps > b.steps + 30) || a.asked > 2 + a.steps / 120) bad.push(seen[seen.length - 1]);
    }
    console.log(`GLIDE between two walls: ${seen.join(' | ')}`);
    expect(bad).toEqual([]);
  }, 120_000);

  it('within the first metre a trunk or ward top is what it always was: step for step the same as with the rule switched off', () => {
    const rule = LOCAL as { topExitPromise: number }, was = rule.topExitPromise, all: string[] = [];
    /** His places from the drop until a metre from the first touch, or off it. */
    const run = (tag: string, w: number, z0: number, vx: number, act: '' | 'jump' | 'dodge', off: number): string => {
      const r = rig({ x: -8, y: 8.6, z: z0 }, { yaw: Math.PI / 2, settle: 0, level: flatLevel([strip(-10, 30, 8, -w / 2, w / 2, 7210, { slideTop: undefined, tag })]) }), c = watch(r), out: string[] = [];
      Object.assign(r.p.body.vel, { x: vx, y: -1, z: 0 });
      let from: { x: number; z: number } | null = null, since = 0;
      for (let i = 0; i < 90; i++) {
        c.n = 0;
        r.step({ yaw: Math.PI / 2 + off, down: vx ? ['forward', 'sprint'] : [], pressed: act && from && ++since === 3 ? [act] : [] });
        if (c.n && !from) from = { x: r.p.pos.x, z: r.p.pos.z };
        if (from && Math.hypot(r.p.pos.x - from.x, r.p.pos.z - from.z) >= 0.75) break; // (a sprint's step is 0.21 m: the last one inside the metre)
        out.push(`${r.p.pos.x.toFixed(6)},${r.p.pos.y.toFixed(6)},${r.p.pos.z.toFixed(6)}`);
      }
      expect(from, `${tag} ${w} from ${z0}: touched`).not.toBeNull();
      return out.join(' ');
    };
    try {
      for (const tag of ['trunk', 'ward']) for (const w of [0.3, 0.8, 1.5]) for (const z0 of [0, w / 2, w / 2 + 0.3, w / 2 + 0.34]) for (const vx of [0, 8, 12.5]) for (const act of ['', 'jump', 'dodge'] as const) for (const off of [0, 0.3]) {
        rule.topExitPromise = was;
        const a = run(tag, w, z0, vx, act, off);
        rule.topExitPromise = Infinity;
        expect(run(tag, w, z0, vx, act, off), `${tag}, ${w} m wide, from z ${z0.toFixed(2)}, ${vx} m/s, ${act || 'no move'}`).toBe(a);
        all.push(a);
      }
    } finally { rule.topExitPromise = was; }
    let h = 2166136261;
    for (const ch of all.join('|')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    console.log(`GLIDE first metre on trunks and wards: ${all.length} drops, track ${h.toString(16)}`);
  }, 60_000);

  it('over a seam between two level tops, one or two centimetres on them, at a sprint: he goes on forward there too', () => {
    const bad: string[] = [];
    let n = 0;
    for (const w of [0.3, 1.5]) for (const edge of [0.01, 0.02]) for (let x0 = 7.6; x0 < 10; x0 += 0.03) {
      const g = rush([strip(-30, 10, 8, -w / 2, w / 2), strip(10, 50, 8, -w / 2, w / 2, 7217)], x0, 8, -w / 2 - 0.35 + edge);
      if (g.touch < 0) continue;
      n++;
      if (g.slow < 6 || g.along > 2.5 || !g.open) bad.push(`${w} m wide, ${edge * 100} cm on it, from x ${x0.toFixed(2)}: slowest ${g.slow.toFixed(1)} m/s, ${g.along.toFixed(2)} m along`);
    }
    console.log(`GLIDE seam: ${n} crossings, ${bad.length} stopped`);
    expect(n).toBeGreaterThan(200);
    expect(bad).toEqual([]);
  }, 60_000);

  it("a boss ward's top at a sprint, alone and with a wall 0.75 m beside it: 2.5 m at most", () => {
    for (const wall of [false, true]) for (const x0 of [-20, 2, 16]) for (const on of [0.01, 0.02, 0.2]) {
      const g = rush([strip(-30, 30, 8, -0.2, 0.2, 7213, { slideTop: undefined, tag: 'ward' }), ...(wall ? [{ id: 7214, box: box3(-30, 0, 0.95, 30, 14, 2), material: 'stone' } as Solid] : [])], x0, 8, 0.2 + 0.35 - on);
      expect(g.touch).toBeGreaterThanOrEqual(0);
      expect(g.along, `${wall ? 'wall beside, ' : ''}from x ${x0}, ${on * 100} cm on it`).toBeLessThanOrEqual(2.5);
      expect(g.held).toBeLessThanOrEqual(0.6);
      expect(g.open).toBe(true);
    }
  });

  it('an L of two tops, and a low top along a slope too steep to stand on: 2.6 m along at most', () => {
    const L = [strip(-30, 10, 8, -0.4, 0.4), strip(9.2, 10, 8, 0.4, 30, 7215)];
    for (const x0 of [-20, 0, 6]) for (const z0 of [-0.74, 0.74, 0]) {
      const g = rush(L, x0, 8, z0);
      if (g.touch < 0) continue;
      expect(g.along, `L from x ${x0}, z ${z0}`).toBeLessThanOrEqual(2.6);
      expect(g.open, `L from x ${x0}, z ${z0}`).toBe(true);
    }
    // (the ground falls away beside the top at 60 degrees, from 0.3 m under its edge: he slides on it with a foot over the top)
    for (const x0 of [-20, 5]) for (const on of [0.01, 0.1]) {
      const g = rush([strip(-30, 30, 8, -0.4, 0.4)], x0, 8, 0.75 - on, 0, (z) => 7.7 - 1.73 * Math.max(0, z - 0.4));
      expect(g.touch, 'over the slope').toBeGreaterThanOrEqual(0);
      expect(g.along, `over a slope from x ${x0}, ${on * 100} cm on it`).toBeLessThanOrEqual(2.6);
      expect(g.open, `over a slope from x ${x0}`).toBe(true);
    }
  });

  it('a roof 9 m deep of strips stepping down 0.35 m each toward its eave, a wall at its back: off from every spot, strip by strip, never sent back', () => {
    const roof = [0, 1, 2, 3, 4, 5].map((k) => ({ id: 7220 + k, box: box3(-12, 0, k * 1.5, 12, 8 - 0.35 * k, (k + 1) * 1.5), material: 'stone', slideTop: true }) as Solid);
    const back = { id: 7230, box: box3(-12, 0, -1, 12, 14, 0), material: 'stone' } as Solid, bad: string[] = [];
    let slowest = 0;
    for (let z0 = 0.4; z0 < 9; z0 += 0.29) for (const vx of [0, 9]) {
      const r = rig({ x: -4, y: 8.5 - 0.35 * Math.floor(z0 / 1.5), z: z0 }, { yaw: Math.PI / 2, settle: 0, level: flatLevel([...roof, back]) });
      Object.assign(r.p.body.vel, { x: vx, y: 0, z: 0 });
      let k = 0, jump = 0, was = { ...r.p.pos };
      for (; k < 420 && !r.p.body.grounded; k++) {
        r.step({});
        jump = Math.max(jump, Math.hypot(r.p.pos.x - was.x, r.p.pos.z - was.z));
        was = { ...r.p.pos };
      }
      slowest = Math.max(slowest, k);
      if (r.p.unstuckReturns || jump > 1 || k >= 150 || r.p.pos.y > 0.2) bad.push(`from z ${z0.toFixed(2)}, ${vx} m/s along it: ${r.p.unstuckReturns} returns, after ${k} steps at y ${r.p.pos.y.toFixed(2)}`);
    }
    console.log(`GLIDE stepped roof: off after ${(slowest * FIXED_DT).toFixed(2)} s at most`);
    expect(bad).toEqual([]);
  }, 60_000);

  it('nor with a wall 0.75 m beside the top: he drops into the gap', () => {
    const wall = { id: 7202, box: box3(-30, 0, 0.75 + 0.75, 30, 12, 2.5), material: 'stone' } as Solid;
    for (const act of ['jump', 'dodge', 'run'] as const) for (const z0 of [0.75, 1.05, 1.08]) for (const dir of [1, -1]) {
      const g = glide(1.5, 8, z0, act, 2, dir, [wall]);
      expect(g.touch).toBeGreaterThanOrEqual(0);
      expect(g.open, `${act} from ${z0}`).toBe(true);
      expect(g.held, `${act} from ${z0}`).toBeLessThanOrEqual(0.6);
      expect(g.along, `${act} from ${z0}`).toBeLessThanOrEqual(most(act));
    }
  }, 120_000);
});
