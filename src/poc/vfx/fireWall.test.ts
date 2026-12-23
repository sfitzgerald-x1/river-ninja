import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type GroundSampler, type Solid } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import { EMPRESS } from '../../mechanics/shared/tuning';
import { court } from '../../mechanics/empress/testkit';
import { at, masterSpawn, setup, templeHall } from '../../mechanics/boss/master/testkit';
import { Fire, SORCERER } from '../../mechanics/sorcerer/spells';
import { arena, spawn } from '../../mechanics/sorcerer/testkit';
import { FireTell } from '../../render/vfx/fireTell';
import { InkVfx } from '../../render/vfx/index';
import type { Batch } from '../../render/vfx/ink';
import type { LowFire } from '../../render/vfx/lowFire';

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
// fireTell.ts). One wall just over that height, one just under it, one to the ceiling.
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
  it('0.55 m high it spares him while he stands, but not in a jump (courts.test.ts): so it burns behind it; to the ceiling it shelters, and nothing burns there', () => {
    const low = past(0.55); expect(low.hits).toBe(0); expect(low.behind).toBeGreaterThan(3); const high = past(8); expect(high.all).toBeGreaterThan(60); expect(high.hits).toBe(0); expect(high.behind).toBe(0);
  });
  it('0.45 m high it does not: he is hit, and it burns where he stands', () => { const v = past(0.45); expect(v.hits).toBe(1); expect(v.behind).toBeGreaterThan(3); });
});

// Her ring and cover that shuts while it warns (Sol on 39656012): a panel a hand wide on one of the ring's 96 directions, the player beside its
// shadow; then a broad wall with him behind it. Where she can hit him it must burn, all round him.
describe('her real ring, and cover that shuts while it warns', () => {
  const closes = (half: number, post = 2.6, behind = 0) => {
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
    const solids = []; for (let q = -half; q <= half + 1e-9; q += 0.08) { const m = at(k * turn, post), x = m.x - q * Math.sin(k * turn), z = m.z + q * Math.cos(k * turn); solids.push({ id: 9800 + solids.length, box: box3(x - 0.04, e.a.y, z - 0.04, x + 0.04, e.a.y + 4, z + 0.04), material: 'stone' as const }); }
    // (and a broad wall `behind` him)
    if (behind) for (let q = -3; q <= 3; q += 0.2) { const m = at(k * turn, behind), x = m.x - q * Math.sin(k * turn), z = m.z + q * Math.cos(k * turn); solids.push({ id: 9800 + solids.length, box: box3(x - 0.1, e.a.y, z - 0.1, x + 0.1, e.a.y + 4, z + 0.1), material: 'stone' as const }); }
    sim.physics.setDynamicSolids(solids); // (5 m out: further off, by the edge of the bench court, she calls the cast off)
    const him = at((k + (half ? 0 : 0.45)) * turn, 5), beside: number[] = [];
    for (let i = 0; i < 90; i++) {
      Object.assign(w.player.pos, him); Object.assign(w.player.vel, { x: 0, y: 0, z: 0 }); step(); if (!w.events('groundTellLit').length || beside.length >= 30) continue; // (half a second: she closes over him in it)
      const foot = mesh.geometry.getAttribute('aFoot'); let c = 0; for (let q = 0; q < (mesh.visible ? mesh.geometry.instanceCount : 0); q++) { const dx = foot.getX(q) - e.a.x, dz = foot.getZ(q) - e.a.z, off = Math.atan2(Math.sin(Math.atan2(dz, dx) - k * turn), Math.cos(Math.atan2(dz, dx) - k * turn)); if (Math.hypot(dx, dz) > 4 && Math.abs(off) < 0.9 * turn) c++; } beside.push(c);
    }
    return { beside, hits: w.events('hit', p => p.targetId === w.player.id && p.kind === 'enemyFire').length };
  };
  it('a panel 8 cm wide hides no fire: he is hit in clear sight beside it, and it burns there', () => { const v = closes(0); expect(v.hits).toBeGreaterThan(0); expect(Math.max(...v.beside)).toBeGreaterThan(2); });
  it('Sol on 47dadb39: a post 8 cm wide at 3.4 m, he at 5 m, a broad wall behind him at 6.25 m: he is hit, and it burns beside him', () => { const v = closes(0, 3.4, 6.25); expect(v.hits).toBeGreaterThan(0); expect(Math.max(...v.beside)).toBeGreaterThan(2); });
  it('a broad wall does: he is not hit, and nothing burns round him', () => { const v = closes(1.2); expect(v.beside).toHaveLength(30); expect(v.hits).toBe(0); expect(Math.max(...v.beside)).toBe(0); });
});

// The sorcerer's ring asks for cover once, as it is announced, and never again: a wall that shuts while it warns shelters nobody, he is hit behind it.
// So it must burn there (Sol on 39656012). His real spell (`Fire`) and the real effects; the same ring under the Empress's name, whose damage does ask
// again, is clipped at that wall: it is the owner alone that decides.
describe('the sorcerer\'s real ring, and a wall that shuts while it warns', () => {
  const closes = (boss?: 'dragonEmpress') => {
    const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
    vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    const w = arena([spawn(7, { x: 0, y: 0, z: 30 })], { x: 1.8, y: 0, z: 0 }), { sim } = w, vfx = new InkVfx(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400), fire = new Fire(7);
    camera.position.set(0, 5, -10); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true); vfx.attach(sim.events, () => sim.time); vfx.init(new T.Scene(), camera); vfx.setLevel(w.level); vfx.setPhysics(sim.physics); vfx.setGroundSampler((() => ({ y: 0, normal: { x: 0, y: 1, z: 0 } })) as unknown as GroundSampler);
    const { mesh } = (vfx as unknown as { lowFire: { mesh: T.Mesh<T.InstancedBufferGeometry> } }).lowFire, step = () => { Object.assign(w.player.pos, { x: 1.8, y: 0, z: 0 }); Object.assign(w.player.vel, { x: 0, y: 0, z: 0 }); w.step(); fire.update(w.ctx()); vfx.update(FIXED_DT, [w.player.view(), { ...w.sorcerers[0].view(), ...(boss ? { boss } : {}) }], sim.time, []); };
    for (let i = 0; i < 30; i++) step(); fire.warnRing(w.ctx(), { x: 0, y: 0, z: 0 }, 0.6); for (let i = 0; i < 18; i++) step();
    sim.physics.setDynamicSolids([{ id: 9950, box: box3(0.7, 0, -4, 0.9, 4, 4), material: 'stone' }]); for (let i = 0; i < 18; i++) step(); const before = w.events('hit', p => p.targetId === w.player.id).length; fire.light(w.ctx());
    const beside: number[] = [], hitAt: number[] = []; for (let i = 0; i < Math.round(SORCERER.ring.closeTime / FIXED_DT) - 1; i++) {
      step(); if (w.events('hit', p => p.targetId === w.player.id && p.kind === 'enemyFire').length > hitAt.length) hitAt.push(i);
      const foot = mesh.geometry.getAttribute('aFoot'); let c = 0; for (let q = 0; q < (mesh.visible ? mesh.geometry.instanceCount : 0); q++) if (foot.getX(q) > 0.9 && Math.hypot(foot.getX(q) - 1.8, foot.getZ(q)) < 0.5) c++; beside.push(c);
    }
    return { before, hitAt, beside };
  };
  it('he is hit behind it, and it burns beside him on that very step; under the Empress\'s name the drawing stops at the wall', () => {
    const v = closes(); expect(v.before).toBe(0); expect(v.hitAt).toHaveLength(1); expect(v.beside[v.hitAt[0]]).toBeGreaterThan(2);
    expect(Math.max(...closes('dragonEmpress').beside)).toBe(0);
  });
});

// So that nobody has to find the next case by hand (the captain): posts and walls at random round her ring, shut while it warns, he anywhere. By
// the rule of her own damage (empress.ts: his distance from the ring's middle line, the published reach, a sight line at chest height), wherever and
// whenever he is hit, it must burn within half a metre of him, on that very step.
describe('her ring among posts and walls at random', () => {
  for (const seed of [587, 3]) it(`wherever he is hit, flames burn within half a metre of him on that step (series ${seed})`, () => { // (3: a slit 12 cm wide)
    const { sim } = court({ heavies: false }), physics = sim.physics, rand = new Rng(seed), R = EMPRESS.ring.outer, HURT = EMPRESS.ring.thickness / 2 + 0.3, camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400); camera.position.set(0, 6, -14); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
    const clearTo = (a: Vec3, b: Vec3) => physics.raycast(a, b)?.t ?? 1, ground = () => ({ y: 0, normal: { x: 0, y: 1, z: 0 } }), paper = { add: () => 0, addClipped: () => 0 } as unknown as Batch; let hits = 0, cases = 0, worst = 0, near = 0; const bad: string[] = [];
    for (let n = 0; n < 600; n++) {
      const solids: Solid[] = [], put = (x: number, z: number, w: number, d: number) => { if (Math.hypot(Math.max(0, Math.abs(x) - w / 2), Math.max(0, Math.abs(z) - d / 2)) > 0.6) solids.push({ id: 9900 + solids.length, box: box3(x - w / 2, 0, z - d / 2, x + w / 2, 4, z + d / 2), material: 'stone' as const }); };
      const posts = rand.int(0, 5), long = rand.int(posts ? 0 : 1, 3); for (let i = 0; i < posts; i++) { const a = rand.range(0, 6.283), r = rand.range(0.8, 7), w = rand.range(0.06, 0.5); put(r * Math.cos(a), r * Math.sin(a), w, w); }
      for (let i = 0; i < long; i++) { const a = rand.range(0, 6.283), r = rand.range(1.2, 7), l = rand.range(0.8, 6), t = rand.range(0.1, 0.5), x = r * Math.cos(a), z = r * Math.sin(a), slit = rand.next() < 0.3 ? rand.range(0.08, 0.6) : 0, along = rand.next() < 0.5; for (const s of slit ? [-1, 1] : [0]) { const q = s * (l + slit) / (s ? 4 : 1) + (s ? s * slit / 4 : 0), w = s ? l / 2 : l; if (along) put(x + q, z, w, t); else put(x, z + q, t, w); } }
      physics.setDynamicSolids([]); const tell = new FireTell(), reach = Array.from({ length: 96 }, () => R), flames: { x: number; z: number }[] = []; tell.low = { add: (x: number, _y: number, z: number) => { flames.push({ x, z }); } } as unknown as LowFire;
      tell.start({ ownerId: 7, kind: 'fireRing', a: { x: 0, y: 0, z: 0 }, radius: R, halfWidth: HURT, reach, duration: 0.7 + EMPRESS.ring.closeTime, dangerStart: 0.7, hurtHeight: 0.6, startTime: 0, litEvent: true, tellId: 1 } as never, ground as never, false, undefined, clearTo as never); tell.draw(0.6, 0.1, camera, paper); physics.setDynamicSolids(solids); tell.lit(0.7, undefined, undefined, true);
      const men = Array.from({ length: 12 }, () => { const a = rand.range(0, 6.283), d = rand.range(0.4, R - 0.1); return { x: d * Math.cos(a), z: d * Math.sin(a), d, hit: false }; }).filter(m => !solids.some(o => m.x > o.box.min.x - 0.05 && m.x < o.box.max.x + 0.05 && m.z > o.box.min.z - 0.05 && m.z < o.box.max.z + 0.05)); cases += men.length;
      for (let i = 1; i < EMPRESS.ring.closeTime * 60; i++) {
        const r = R * (1 - i / 60 / EMPRESS.ring.closeTime), due = men.filter(m => !m.hit && Math.abs(m.d - r) <= HURT && r <= R && physics.lineOfSight({ x: 0, y: 1, z: 0 }, { x: m.x, y: 1, z: m.z })); flames.length = 0; tell.draw(0.7 + i / 60, FIXED_DT, camera, paper);
        for (const m of due) { m.hit = true; hits++; const d = Math.min(99, ...flames.map(f => Math.hypot(f.x - m.x, f.z - m.z))); worst = Math.max(worst, d); if (d <= 0.5) near++; else bad.push(`#${n} at ${m.d.toFixed(2)} m, ring ${r.toFixed(2)}: nearest ${d.toFixed(2)}`); }
      }
    }
    console.log(`her ring at random: 600 arrangements, ${cases} men, ${hits} hit, ${near} with flames within 0.5 m, the farthest ${worst.toFixed(2)} m`); expect(hits).toBeGreaterThan(1500); expect(bad.slice(0, 8), `${bad.length} of ${hits}`).toEqual([]);
  }, 120_000);
});
