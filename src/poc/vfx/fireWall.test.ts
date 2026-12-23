import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type GroundSampler } from '../../core/contract';
import { box3 } from '../../core/math';
import { court } from '../../mechanics/empress/testkit';
import { at, masterSpawn, setup, templeHall } from '../../mechanics/boss/master/testkit';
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

// His line and low cover: his damage looks past it 0.5 m over the floor (`lightLine` in master.ts), and so must the drawing (LOW_COVER in
// fireTell.ts). One wall just over that height, one just under it: if either side ever changes its height alone, one of these two fails.
describe('the Shogun\'s real line past low cover, the player right behind it', () => {
  const past = (height: number) => {
    const ctx2d = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
    vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx2d }) });
    const w = setup(at(1.4, 0, 1), masterSpawn(at(0, 0, 6)), templeHall()), { sim } = w, vfx = new InkVfx(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400); w.run(0.05);
    let clock = sim.time; camera.position.set(0, 6, -14); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true); vfx.attach(sim.events, () => clock); vfx.init(new T.Scene(), camera); vfx.setLevel(templeHall()); vfx.setPhysics(sim.physics);
    vfx.setGroundSampler(((x: number, z: number, y = 0) => ({ y: sim.physics.groundHeight(x, z, y + 0.1).y, normal: { x: 0, y: 1, z: 0 } })) as unknown as GroundSampler);
    sim.physics.setDynamicSolids([{ id: 9702, box: box3(0.7, 0, -1, 0.95, height, 3), material: 'stone' }]);
    const m = w.master as unknown as { yaw: number; castLine: unknown; startLine(c: unknown): void; lightLine(c: unknown, l: unknown): void }, views = () => [w.player.view(), w.master.view()]; m.yaw = Math.PI; Object.assign(w.player.pos, { x: 1.4, y: 0, z: 1 });
    vfx.update(FIXED_DT, views(), clock, []); m.startLine(w.ctx()); for (let i = 0; i < 30; i++) vfx.update(FIXED_DT, views(), clock += FIXED_DT, []);
    m.lightLine(w.ctx(), m.castLine); vfx.update(FIXED_DT, views(), clock, []);
    const { mesh } = (vfx as unknown as { lowFire: { mesh: T.Mesh<T.InstancedBufferGeometry> } }).lowFire, foot = mesh.geometry.getAttribute('aFoot'), all = Array.from({ length: mesh.visible ? mesh.geometry.instanceCount : 0 }, (_, i) => ({ x: foot.getX(i), z: foot.getZ(i) }));
    return { all: all.length, behind: all.filter(f => f.x > 0.95 && f.z > -0.6 && f.z < 2.6).length, hits: w.events('hit', q => q.targetId === w.player.id && q.kind === 'enemyFire').length };
  };
  it('0.55 m high it shelters: no hit, and no flame behind it', () => { const v = past(0.55); expect(v.all).toBeGreaterThan(60); expect(v.hits).toBe(0); expect(v.behind).toBe(0); });
  it('0.45 m high it does not: he is hit, and it burns where he stands', () => { const v = past(0.45); expect(v.hits).toBe(1); expect(v.behind).toBeGreaterThan(3); });
});

// Her ring and cover that shuts while it warns (Sol on 39656012): a panel a hand wide on one of the ring's 96 directions, the player beside its
// shadow; then a broad wall with him behind it. Where she can hit him it must burn, all round him.
describe('her real ring, and cover that shuts while it warns', () => {
  const closes = (half: number) => {
    const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
    vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: -1 } }), { sim } = w, vfx = new InkVfx(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
    camera.position.set(0, 6, -16); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true); vfx.attach(sim.events, () => sim.time); vfx.init(new T.Scene(), camera); vfx.setLevel(w.level); vfx.setPhysics(sim.physics);
    vfx.setGroundSampler(((x: number, z: number, y = 0) => ({ y: sim.physics.groundHeight(x, z, y + 1).y, normal: { x: 0, y: 1, z: 0 } })) as unknown as GroundSampler);
    const { mesh } = (vfx as unknown as { lowFire: { mesh: T.Mesh<T.InstancedBufferGeometry> } }).lowFire, step = () => { w.step(); vfx.update(FIXED_DT, [w.player.view(), w.empress.view()], sim.time, []); };
    w.empress.force = 'ring'; w.step(); w.engage(); for (let i = 0; i < 1500 && !w.events('groundTell', p => p.kind === 'fireRing').length; i++) step();
    const e = w.events('groundTell', p => p.kind === 'fireRing')[0].p as unknown as { a: { x: number; y: number; z: number }; radius: number; reach: number[] }, n = e.reach.length, turn = Math.PI * 2 / n;
    const k = e.reach.findIndex((_, i) => [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].every(d => e.reach[(i + d + n) % n] >= e.radius - 1e-6)), at = (a: number, d: number) => ({ x: e.a.x + d * Math.cos(a), y: e.a.y, z: e.a.z + d * Math.sin(a) }); expect(k, 'a clear direction').toBeGreaterThanOrEqual(0);
    // (little posts side by side, square to the direction)
    const solids = []; for (let q = -half; q <= half + 1e-9; q += 0.08) { const m = at(k * turn, 2.6), x = m.x - q * Math.sin(k * turn), z = m.z + q * Math.cos(k * turn); solids.push({ id: 9800 + solids.length, box: box3(x - 0.04, e.a.y, z - 0.04, x + 0.04, e.a.y + 4, z + 0.04), material: 'stone' as const }); }
    sim.physics.setDynamicSolids(solids); // (5 m out: further off, by the edge of the bench court, she calls the cast off)
    const him = at((k + (half ? 0 : 0.45)) * turn, 5), beside: number[] = [];
    for (let i = 0; i < 90; i++) {
      Object.assign(w.player.pos, him); Object.assign(w.player.vel, { x: 0, y: 0, z: 0 }); step(); if (!w.events('groundTellLit').length || beside.length >= 30) continue; // (half a second: she closes over him in it)
      const foot = mesh.geometry.getAttribute('aFoot'); let c = 0; for (let q = 0; q < (mesh.visible ? mesh.geometry.instanceCount : 0); q++) { const dx = foot.getX(q) - e.a.x, dz = foot.getZ(q) - e.a.z, off = Math.atan2(Math.sin(Math.atan2(dz, dx) - k * turn), Math.cos(Math.atan2(dz, dx) - k * turn)); if (Math.hypot(dx, dz) > 4 && Math.abs(off) < 0.9 * turn) c++; } beside.push(c);
    }
    return { beside, hits: w.events('hit', p => p.targetId === w.player.id && p.kind === 'enemyFire').length };
  };
  it('a panel 8 cm wide hides no fire: he is hit in clear sight beside it, and it burns there', () => { const v = closes(0); expect(v.hits).toBeGreaterThan(0); expect(Math.max(...v.beside)).toBeGreaterThan(2); });
  it('a broad wall does: he is not hit, and nothing burns round him', () => { const v = closes(1.2); expect(v.beside).toHaveLength(30); expect(v.hits).toBe(0); expect(Math.max(...v.beside)).toBe(0); });
});
