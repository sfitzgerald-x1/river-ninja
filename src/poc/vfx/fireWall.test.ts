import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type GroundSampler } from '../../core/contract';
import { box3 } from '../../core/math';
import { court } from '../../mechanics/empress/testkit';
import { InkVfx } from '../../render/vfx/index';

// Both sides at once (Sol on the fire, #2): a real fight with her, her real line, the real effects. A wall shuts during its warning; her
// mechanics clip the line again as it lights, and the drawing must burn on that same piece and nowhere else.
afterEach(() => vi.unstubAllGlobals());
const WALL = { from: 0.85, to: 1.25 };
function fight(shut: boolean) {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: -1 } }), { sim } = w, vfx = new InkVfx(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 4, -12); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true); vfx.attach(sim.events, () => sim.time); vfx.init(new T.Scene(), camera); vfx.setLevel(w.level); vfx.setPhysics(sim.physics);
  vfx.setGroundSampler(((x: number, z: number, y = 0) => ({ y: sim.physics.groundHeight(x, z, y + 1).y, normal: { x: 0, y: 1, z: 0 } })) as unknown as GroundSampler);
  const { mesh } = (vfx as unknown as { lowFire: { mesh: T.Mesh<T.InstancedBufferGeometry> } }).lowFire, right = new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  /** Every flame drawn on this frame, as far as the shader may draw it to either side (m, along X). */
  const flames = () => { const g = mesh.geometry, foot = g.getAttribute('aFoot'), shape = g.getAttribute('aShape'), room = g.getAttribute('aRoom'); return Array.from({ length: mesh.visible ? g.instanceCount : 0 }, (_, i) => { const at = (e: number, k: number) => foot.getX(i) + right.x * Math.min(room.getY(i), Math.max(-room.getX(i), shape.getZ(i) * k + e * 0.85 * shape.getX(i))), all = [-1, 1].flatMap(e => [0, 0.5, 1].map(k => at(e, k))); return { lo: Math.min(...all), hi: Math.max(...all) }; }); };
  const step = () => { w.step(); vfx.update(FIXED_DT, [w.player.view()], sim.time, []); };
  w.empress.force = 'line'; w.step(); w.engage();
  for (let i = 0; i < 900 && !w.events('groundTell', p => p.kind === 'fireLine').length; i++) step();
  const told = w.events('groundTell', p => p.kind === 'fireLine')[0].p as unknown as { a: { x: number }; b: { x: number } };
  if (shut) { Object.assign(w.player.pos, { x: 1.75, y: 0, z: -1 }); sim.physics.setDynamicSolids([{ id: 9701, box: box3(WALL.from, 0, -3, WALL.to, 6, 1), material: 'stone' }]); }
  const lit: { lo: number; hi: number }[][] = []; for (let i = 0; i < 120; i++) { step(); if (w.events('groundTellLit').length && lit.length < 12) lit.push(flames()); }
  return { w, told, lit };
}

describe('her line and a wall that shuts while it warns', () => {
  it('without the wall it burns on both sides of that place, from the frame it lights', () => {
    const { told, lit } = fight(false); expect(Math.max(told.a.x, told.b.x)).toBeGreaterThan(3); expect(lit.length).toBe(12); expect(lit[0].length).toBeGreaterThan(100);
    expect(lit[0].some(f => f.lo > WALL.to + 0.5)).toBe(true); expect(lit[0].some(f => f.hi < WALL.from - 0.5)).toBe(true);
  });
  it('with it, every flame lies on the piece that burns, whole: none behind the wall, none reaching into it, on any frame', () => {
    const { w, told, lit } = fight(true); expect(Math.max(told.a.x, told.b.x)).toBeGreaterThan(3); // (it was announced to beyond the wall)
    const said = w.events('groundTellLit')[0].p as unknown as { a: { x: number }; b: { x: number } }; expect(Math.max(said.a.x, said.b.x)).toBeLessThan(WALL.from);
    expect(lit.length).toBe(12); lit.forEach((all, i) => { expect(all.length, `frame ${i}`).toBeGreaterThan(20); for (const f of all) expect(f.hi, `frame ${i}`).toBeLessThanOrEqual(WALL.from + 0.02); });
    expect(w.events('hit', p => p.targetId === w.player.id && p.kind === 'enemyFire')).toHaveLength(0); // (and the fire does not hurt him there)
  });
});
