import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, GroundSampler } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { InkVfx } from './index';

afterEach(() => vi.unstubAllGlobals());
interface Fleck { pos: T.Vector3; vel: T.Vector3; age: number; life: number; glow: boolean; color: T.Color }
/** The real InkVfx and a charger at (2, 0, 4) facing +Z, on a floor at y 0; his two tips where the characters would publish them. */
function rig(king = false) {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 3, -6); camera.lookAt(2, 1, 4); camera.updateMatrixWorld(true); vfx.attach(bus); vfx.init(scene, camera); vfx.setGroundSampler((() => ({ y: 0, normal: v3(0, 1, 0) })) as unknown as GroundSampler);
  const left = new T.Vector3(1.2, 0.03, 4.6), right = new T.Vector3(2.8, 0.03, 4.6), tips = new Map([[7, { left, right, time: 0 }]]); scene.userData.cleaverTips = tips;
  const him = { id: 7, kind: king ? 'shogun' : 'ninja', ...(king ? { boss: 'banditKing' } : { ninjaClass: 'berserker' }), pos: v3(2, 0, 4), vel: v3(), yaw: 0, height: king ? 2.6 : 2, hp: 9, maxHp: 9 } as unknown as CharacterView;
  let t = 1; const sparks = () => (vfx as unknown as { flecks: Fleck[] }).flecks.filter(f => f.glow && f.life > f.age), flash = () => (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(s => s.life && s.type === 'flash').length;
  const frame = (o: Partial<CharacterView>, dt = 1 / 60) => { t += dt; vfx.update(dt, [{ ...him, ...o } as CharacterView], t); };
  const wind = (p: number, dt?: number) => frame({ anim: 'windup', animProgress: p, telegraph: 'rush' } as Partial<CharacterView>, dt), run = () => frame({ anim: 'rush', animProgress: 0 } as Partial<CharacterView>);
  const dirt = () => (vfx as unknown as { flecks: Fleck[] }).flecks.filter(f => !f.glow && f.life > f.age), snow = () => { (vfx as unknown as { level: unknown }).level = { backdrop: { snow: { line: -10, full: -5 } } }; };
  return { vfx, dirt, snow, scene, left, right, tips, sparks, flash, frame, wind, run };
}
/** One wind-up of 0.65 s at `fps`; how many sparks it threw in all, by the largest slot count seen per frame. */
const thrown = (r: ReturnType<typeof rig>, fps: number, from = 0, to = 1) => { let n = 0; const seen = new Set<Fleck>(), n0 = Math.round(0.65 * fps); for (let i = 0; i <= n0; i++) { const p = i / n0; if (p < from || p > to) continue; r.wind(p, 1 / fps); for (const f of r.sparks()) if (f.age <= 1 / fps + 1e-6 && !seen.has(f)) n++; } return n; };

describe('a charger’s steel says that he comes, nothing on the ground does', () => {
  it('the berserker’s tips spark from the moment they touch the ground, however early in his wind-up, and not before', () => {
    const r = rig(); r.left.y = r.right.y = 0.6; for (let i = 0; i < 4; i++) r.wind(i * 0.025); expect(r.sparks()).toHaveLength(0); expect(r.dirt()).toHaveLength(0);
    r.left.y = r.right.y = 0.03; for (let i = 0; i < 3; i++) r.wind(0.1 + i * 0.025); expect(r.sparks().length).toBeGreaterThan(0); // (0.1 s in, within three frames)
  });
  it('uses the surface under each blade across a bare threshold above the snow line', () => {
    const r = rig(); r.snow();
    const snowy = vi.fn((x: number, _y: number, _z: number) => x > 2);
    r.vfx.setWeatherCover([], snowy);
    r.wind(0.5, 0.05);
    expect(snowy).toHaveBeenCalledWith(r.left.x, 0, r.left.z);
    expect(snowy).toHaveBeenCalledWith(r.right.x, 0, r.right.z);
    const dirt = r.dirt();
    expect(dirt.some(f => f.pos.x < 2)).toBe(true);
    expect(dirt.some(f => f.pos.x > 2)).toBe(true);
    for (const f of dirt) expect(f.color.getHexString() === '6d5133').toBe(f.pos.x < 2);
  });
  it('they spark until three quarters of it, thrown behind him', () => {
    const r = rig(); for (let i = 0; i < 12; i++) r.wind(0.3 + i * 0.03);
    const f = r.sparks(); expect(f.length).toBeGreaterThan(12); const z = f.reduce((a, s) => a + s.vel.z, 0) / f.length; expect(z).toBeLessThan(-0.8);
    expect(f.some(s => s.pos.x < 2)).toBe(true); expect(f.some(s => s.pos.x > 2)).toBe(true); for (let i = 0; i < 60; i++) r.wind(0.8); expect(r.sparks()).toHaveLength(0);
  });
  it('it also kicks up a little earth behind him, or snow, that is gone half a second later; a tip in the air digs nothing', () => {
    for (const deep of [false, true]) { const r = rig(); if (deep) r.snow(); r.right.y = 0.5; for (let i = 0; i < 20; i++) r.wind(0.26 + i * 0.024); const d = r.dirt(); expect(d.length).toBeGreaterThan(3); expect(d.length).toBeLessThan(40);
      expect(d.every(f => f.pos.x < 2)).toBe(true); expect(d.reduce((a, f) => a + f.vel.z, 0) / d.length).toBeLessThan(-0.8); expect(d.every(f => f.color.getHexString() === '6d5133')).toBe(!deep); for (let i = 0; i < 30; i++) r.wind(0.8); expect(r.dirt()).toHaveLength(0); }
  });
  it('the flash is drawn even when one slow frame carries the whole clash', () => { const r = rig(); r.wind(0.9); r.frame({ anim: 'rush', animProgress: 0 } as Partial<CharacterView>, 0.12); expect(r.flash()).toBe(1); r.run(); r.run(); r.run(); r.run(); r.run(); expect(r.flash()).toBe(0); });
  it('a tip in the air does not spark', () => { const r = rig(); r.left.y = 0.5; for (let i = 0; i < 20; i++) r.wind(0.26 + i * 0.024); expect(r.sparks().length).toBeGreaterThan(5); expect(r.sparks().every(s => s.pos.x > 2)).toBe(true); });
  it('as many at 30 frames a second as at 144', () => { const a = thrown(rig(), 30), b = thrown(rig(), 144); expect(a).toBeGreaterThan(20); expect(Math.abs(a - b)).toBeLessThan(0.2 * b); });
  for (const king of [false, true]) it(`${king ? 'the Bandit King' : 'the berserker'}: one burst and a flash where the blades meet, on the first step of the run, once`, () => {
    const r = rig(king); r.left.set(1.95, 1.4, 5); r.right.set(2.05, 1.4, 5); for (let i = 0; i < 6; i++) r.wind(0.9 + i * 0.015); expect(r.sparks()).toHaveLength(0); expect(r.flash()).toBe(0);
    r.run(); expect(r.flash()).toBe(1); const n = r.sparks().length; expect(n).toBe(king ? 52 : 38); for (const s of r.sparks()) expect(s.pos.distanceTo(new T.Vector3(2, 1.4, 5))).toBeLessThan(0.5);
    for (let i = 0; i < 5; i++) r.run(); expect(r.sparks().length).toBeLessThanOrEqual(n); expect(r.flash()).toBe(0);
  });
  it('the King drags nothing: no spark before his clash', () => { const r = rig(true); for (let i = 0; i <= 40; i++) r.wind(i / 40); expect(r.sparks()).toHaveLength(0); });
  it('a wind-up broken off does not clash; nor does one first seen already running, one without his blades, or a dead one', () => {
    let r = rig(); r.wind(0.9); r.frame({ anim: 'hurt' } as Partial<CharacterView>); r.run(); expect(r.sparks()).toHaveLength(0);
    r = rig(); r.run(); expect(r.sparks()).toHaveLength(0); r = rig(); r.tips.clear(); r.wind(0.5); r.wind(0.9); r.run(); expect(r.sparks()).toHaveLength(0);
    r = rig(); r.wind(0.9); r.frame({ anim: 'rush', hp: 0 } as Partial<CharacterView>); expect(r.sparks()).toHaveLength(0);
  });
});
