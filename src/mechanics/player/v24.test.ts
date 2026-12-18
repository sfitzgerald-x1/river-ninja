// AN OVERHANG EDGE IS A LEDGE (lead ruling after 9625b54): eaves, lips and wall-walk parapets are grabbed on their
// OUTER edge — from the air, a run up, a wall run / cling or a climb beneath them — then the normal mantle onto the top.
import { describe, expect, it } from 'vitest';
import type { Action, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
/** The enemies fixture's house: a 3.6 m wall (face at z −3) under a roof slab 3.6–4.1 m overhanging `eave` m. */
const house = (eave = 0.6): Solid[] => [P(8001, -4, 0, -3, 4, 3.6, 3), P(8002, -4 - eave, 3.6, -3 - eave, 4 + eave, 4.1, 3 + eave, { material: 'roof' as Solid['material'], tag: 'roof' })];
type Gait = 'walk' | 'run' | 'sprint';
/** Run in from 9 m at `yaw`, jump when the body's front is `dist` m from the wall face, keep holding the stick; Space when hanging. */
function approach(solids: Solid[], gait: Gait, angDeg: number, dist: number, roofY = 4.1, faceZ = -3) {
  const yaw = (angDeg * Math.PI) / 180;
  const f = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const jz = faceZ - dist - 0.35;
  const run = gait === 'walk' ? 3 : 9;
  const r = rig({ x: -f.x * run, y: 0, z: jz - f.z * run }, { yaw, level: flatLevel(solids) });
  let jumped = -1;
  let hung = false;
  let spaceOnHang = false;
  const modes: string[] = [];
  for (let i = 0; i < 900; i++) {
    const base: Action[] = gait === 'sprint' ? ['forward', 'sprint'] : gait === 'run' ? ['forward'] : [];
    const press = (jumped < 0 && r.p.motor.grounded && r.p.pos.z >= jz) || (r.p.motor.mode === 'ledgeHang' && r.p.motor.modeTime > 0.2 && !spaceOnHang);
    if (press && jumped >= 0) spaceOnHang = true;
    if (press && jumped < 0) jumped = i;
    const down: Action[] = [...base, ...(press || (jumped >= 0 && i - jumped < 30) ? (['jump'] as Action[]) : [])];
    r.step({ down, pressed: press ? ['jump'] : [], yaw, ...(gait === 'walk' ? { move: { x: 0, y: 0.4 } } : {}) });
    if (modes.at(-1) !== r.p.motor.mode) modes.push(r.p.motor.mode);
    if (r.p.motor.mode === 'ledgeHang') hung = true;
    if (r.p.motor.grounded && r.p.pos.y > roofY - 0.05) return { roof: true, hung, r, modes };
    if (jumped >= 0 && i - jumped > 240) break;
  }
  return { roof: false, hung, r, modes };
}
const underEave = (r: Rig, eave: number) => r.p.pos.z > -3 - eave - 0.35 + 0.05 && r.p.pos.z < -3 && Math.abs(r.p.pos.x) < 4 + eave;

describe('eaves: an overhang edge is a ledge', () => {
  it('the enemies fixture\u2019s house (0.6 m eave, top 4.1 m): walk / run / sprint × head-on / 30° × 0.5–2 m out → hang, then standing on the roof; nothing ever ends stuck under the eave', () => {
    const table: string[] = [];
    for (const gait of ['walk', 'run', 'sprint'] as Gait[])
      for (const ang of [0, 30]) {
        const cells: string[] = [];
        for (const dist of [0.5, 1, 1.5, 2]) {
          const o = approach(house(), gait, ang, dist);
          cells.push(`${dist} m ${o.roof ? 'roof' : 'no'}`);
          // run / sprint always make it; a walking jump makes it from ≤ 1.5 m (from 2 m it lands short, in the open)
          const expectRoof = gait !== 'walk' || dist <= 1.5;
          if (expectRoof) {
            expect(o.roof, `${gait} ${ang}° ${dist} m: ${o.modes.join('>')}`).toBe(true);
            expect(o.hung, `${gait} ${ang}° ${dist} m hung first`).toBe(true);
          } else if (!o.roof) {
            expect(o.r.p.motor.grounded, `${gait} ${ang}° ${dist} m`).toBe(true);
            expect(underEave(o.r, 0.6), `${gait} ${ang}° ${dist} m stuck under the eave`).toBe(false);
          }
        }
        table.push(`${gait} ${ang}°: ${cells.join(' · ')}`);
      }
    console.info(`house eave table:\n  ${table.join('\n  ')}`);
  });
  it('a 1.0 m eave: a running jump from 1 m out hangs on the edge and stands on the roof', () => {
    for (const gait of ['run', 'sprint'] as Gait[]) expect(approach(house(1.0), gait, 0, 1).roof, gait).toBe(true);
  });
  it('a 1.4 m eave: NOT grabbed from against the wall (the edge is 1.05 m behind the centre) — only from further out', () => {
    const r = rig({ x: 0, y: 0, z: -3.36 }, { yaw: 0, level: flatLevel(house(1.4)) });
    r.run(5, {});
    r.step({ down: ['jump'], pressed: ['jump'] });
    for (let i = 0; i < 90; i++) {
      r.step({ down: ['jump', 'forward'] });
      expect(r.p.motor.mode, `tick ${i}`).not.toBe('ledgeHang');
      expect(r.p.motor.mode, `tick ${i}`).not.toBe('mantle');
    }
    const outs = [1.5, 2, 2.5, 3, 3.5].map((dd) => [dd, approach(house(1.4), 'run', 0, dd).roof || approach(house(1.4), 'sprint', 0, dd).roof] as const);
    console.info(`1.4 m eave, running jump from: ${outs.map(([dd, ok]) => `${dd} m ${ok ? 'roof' : 'no'}`).join(' · ')}`);
    expect(outs.some(([, ok]) => ok)).toBe(true);
  });
  it('a ceiling slab with no edge in reach: jumping under it never grabs', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(8101, -10, 3.6, -10, 10, 4.1, 10)]) });
    for (let i = 0; i < 6; i++) {
      r.step({ down: ['jump', 'forward'], pressed: ['jump'] });
      for (let k = 0; k < 50; k++) {
        r.step({ down: ['jump', 'forward'] });
        expect(r.p.motor.mode).not.toBe('ledgeHang');
      }
    }
  });
  it('a climb up a vined face under a wall-walk with a 0.5 m lip: the climb transfers to the lip and mounts the top', () => {
    const solids = [P(8201, -4, 0, 0, 4, 7.6, 3, { climbable: true, material: 'stone' as Solid['material'] }), P(8202, -4, 7.6, -0.5, 4, 8, 3, { material: 'stone' as Solid['material'] })];
    const r = rig({ x: 0, y: 0, z: -2.5 }, { yaw: 0, level: flatLevel(solids) });
    let jumped = false;
    let climbed = false;
    for (let i = 0; i < 600; i++) {
      const press = !jumped && r.p.pos.z > -1.6;
      if (press) jumped = true;
      r.step({ down: ['forward', ...(press ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [], move: { x: 0, y: 1 } });
      if (r.p.motor.mode === 'climb') climbed = true;
      if (r.p.motor.grounded && r.p.pos.y > 7.9) break;
    }
    expect(climbed).toBe(true);
    expect(r.p.motor.grounded).toBe(true);
    expect(r.p.pos.y).toBeCloseTo(8.01, 1);
  });
  it('a kick alley under roof eaves: the kicks still work, and the roof is reached by grabbing an eave', () => {
    // 3 m alley of 5 m walls, each under a roof slab 5–5.4 m overhanging 0.5 m into the alley
    const solids = [P(8301, -4, 0, -10, -1.5, 5, 60), P(8302, 1.5, 0, -10, 4, 5, 60), P(8303, -4, 5, -10, -1, 5.4, 60, { material: 'roof' as Solid['material'] }), P(8304, 1, 5, -10, 4, 5.4, 60, { material: 'roof' as Solid['material'] })];
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel(solids) });
    let kicks = 0;
    let roof = false;
    for (let i = 0; i < 500 && !roof; i++) {
      const m = r.p.motor;
      const on = m.mode === 'wallRun' || m.mode === 'wallSlide';
      const press = i === 2 || (on && m.modeTime > 0.04) || (m.mode === 'ledgeHang' && m.modeTime > 0.2);
      const k0 = r.p.body.kickCount;
      r.step({ move: { x: 0.6, y: 0.5 }, down: press ? ['jump', 'forward', 'sprint'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [] });
      if (r.p.body.kickCount > k0) kicks++;
      roof = r.p.motor.grounded && r.p.pos.y > 5.35;
    }
    expect(kicks).toBeGreaterThan(0);
    expect(roof).toBe(true);
  });
  it('the budget still applies: the eave of a 9 m eaved wall is never grabbed from the ground (jump, run up, double jump, dash)', () => {
    const solids = [P(8401, -25, -1, 20, 25, 8.5, 23), P(8402, -25, 8.5, 19.4, 25, 9, 23)];
    for (const jumpAt of [40, 50, 58, 64])
      for (const dj of [-1, 12, 20, 30]) {
        const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel(solids) });
        for (let i = 0; i < 260; i++) {
          const pressed: Action[] = i === jumpAt || (dj > 0 && i === jumpAt + dj) ? ['jump'] : [];
          if (dj > 0 && i === jumpAt + dj + 8) pressed.push('dodge');
          r.step({ down: ['forward', 'sprint', ...(i >= jumpAt && i < jumpAt + 60 ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])], pressed, yaw: 0 });
          expect(r.p.motor.grounded && r.p.pos.y > 8.9, `jump ${jumpAt} dj ${dj}`).toBe(false);
          expect(r.p.motor.mode === 'ledgeHang' && r.p.pos.y > 6.5, `jump ${jumpAt} dj ${dj}: hung on the 9 m eave`).toBe(false);
        }
      }
  });
});
