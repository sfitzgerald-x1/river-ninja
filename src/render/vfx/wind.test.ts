import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import boot from '../../game/main.ts?raw';
import { Pollen, Snow } from './snow';
import { windAt, windBeforeLanding, WindDrift, windStartsAt } from './wind';

const DT = 1 / 60, turned = (a: number, b: number) => { const d = b - a; return Math.atan2(Math.sin(d), Math.cos(d)); };
describe('one wind that wanders (the user: "oscillate back and forth feels unnatural, the wind direction should just wander")', () => {
  it('the same time gives the same wind, whatever was asked before; before the game starts it stands at its first moment', () => {
const air = (t: number) => { const { x, z, speed, gust } = windAt(t); return { x, z, speed, gust }; }, a = air(700.25), b = air(3.5); air(5000); expect(air(700.25)).toEqual(a); expect(air(3.5)).toEqual(b); expect(air(-4)).toEqual(air(0));
  });
  it('over an hour it turns slowly, never jumps, and is always a breeze, never a storm', () => {
    let was = windAt(0); for (let t = DT; t < 3600; t += DT) { const w = windAt(t); expect(Math.abs(turned(Math.atan2(was.x, was.z), Math.atan2(w.x, w.z))) / DT).toBeLessThan(0.035); expect(Math.hypot(w.x - was.x, w.z - was.z) / DT).toBeLessThan(0.5); if (w.speed < 0.2 || w.speed > 1.5) throw new Error(`${w.speed} m/s at ${t}`); was = w; }
  });
  it('it comes from many sides over half an hour, and no stretch of ten minutes repeats', () => {
    const h = Array.from({ length: 360 }, (_, i) => { const w = windAt(i * 10); return Math.atan2(w.x, w.z); }); expect(new Set(h.slice(0, 180).map(a => Math.floor((a + Math.PI) / (Math.PI / 4)))).size).toBeGreaterThanOrEqual(4);
    for (let lag = 6; lag <= 300; lag++) { let far = 0; for (let i = 0; i < 60; i++) far = Math.max(far, Math.abs(turned(h[i], h[i + lag]))); expect(far, `after ${lag * 10} s`).toBeGreaterThan(0.3); }
  });
  it('drift is the wind added up: it moves at the wind’s own speed at every moment, also after an hour', () => {
    for (const from of [0, 900, 3600]) { const d = new WindDrift(); d.to(from); for (let t = from; t < from + 60; t += DT) { const x = d.x, z = d.z, a = windAt(t), b = windAt(t + DT); d.to(t + DT); expect(Math.hypot((d.x - x) / DT - (a.x + b.x) / 2, (d.z - z) / DT - (a.z + b.z) / 2)).toBeLessThan(0.03); } }
  });
  it('a thing with a fixed landing spot comes down exactly there, riding the wind, without a jump on the way', () => {
    const land = 612.4, at = (t: number) => { const b = windBeforeLanding(t, new Float32Array(30)), s = land - t, k = Math.min(13, Math.floor(s)), u = s - k; return [b[2 * k] * (1 - u) + b[2 * k + 2] * u, b[2 * k + 1] * (1 - u) + b[2 * k + 3] * u]; };
    let was = at(land - 13); for (let t = land - 13 + DT; t < land; t += DT) { const p = at(t); expect(Math.hypot(p[0] - was[0], p[1] - was[1]) / DT).toBeLessThan(1.8); was = p; } expect(Math.hypot(...at(land) as [number, number])).toBe(0);
  });
  it('sets the saved wind before the world can draw, never at the end of the boot veil', () => {
    const init = boot.indexOf('world.init(');
    expect(init).toBeGreaterThan(0);
    expect(boot.slice(0, init)).toMatch(/windStartsAt\(saved\??\.time/);
    expect(boot.slice(init)).not.toContain('windStartsAt(');
  });
  it('resumes at the last drawn position, not the end of the leaf forecast, even for short saves', () => {
    try {
      for (const saved of [12.75, 900.25]) {
        windStartsAt(0);
        const d = new WindDrift(); d.to(0); d.to(4); const was = [d.x, d.z];
        windBeforeLanding(4, new Float32Array(48));
        windStartsAt(saved);
        d.to(0); expect([d.x, d.z]).toEqual(was);
        const b = windAt(0); d.to(DT);
        expect((d.x - was[0]) / DT).toBeCloseTo(b.x, 2);
        expect((d.z - was[1]) / DT).toBeCloseTo(b.z, 2);
      }
    } finally { windStartsAt(0); }
  });
  it('skips unseen time from the last frame even if the 60 second forecast covers the gap', () => {
    const d = new WindDrift(); d.to(2); d.to(5.25); const was = [d.x, d.z];
    windBeforeLanding(5.25, new Float32Array(122));
    d.to(50.5); expect([d.x, d.z]).toEqual(was);
  });
  it('rejects out-of-range saved and frame times before integrating whole seconds', () => {
    // Fail fast on the old code: at 1e20 a whole-second counter can never advance.
    const floor = Math.floor;
    const guard = vi.spyOn(Math, 'floor').mockImplementation(n => {
      if (n > Number.MAX_SAFE_INTEGER) throw new Error('unbounded clock reached the integrator');
      return floor(n);
    });
    try {
      const a=windAt(0);
      for (const invalid of [1e20, Infinity, NaN]) {
        windStartsAt(invalid);
        expect(windAt(0).x).toBe(a.x);
        expect(windAt(invalid).z).toBe(a.z);
        expect(windBeforeLanding(invalid, new Float32Array(48)).every(Number.isFinite)).toBe(true);
        const d = new WindDrift(); d.to(1); d.to(invalid); d.to(2); expect(Number.isFinite(d.x + d.z)).toBe(true);
      }
    } finally { guard.mockRestore(); windStartsAt(0); }
  });
  it('a run taken up again after a reload blows on from where it was, its drift without a jump', () => {
    const was = windAt(903.5), want = [was.x, was.z, was.gust], d = new WindDrift(); d.to(903.5); windStartsAt(900);
    try { const a = windAt(3.5); expect([a.x, a.z, a.gust]).toEqual(want); d.to(3.5); const x = d.x, z = d.z; d.to(3.5 + DT); expect(Math.hypot(d.x - x, d.z - z) / DT).toBeLessThan(1.5); } finally { windStartsAt(0); }
  });
  it('a long time that nobody watched is skipped, not caught up in one frame, and it drifts on at once from there', () => {
    const d = new WindDrift(); for (let t = 0; t < 5; t += DT) d.to(t); const at = [d.x, d.z]; d.to(40000); expect([d.x, d.z]).toEqual(at);
    d.to(40000 + DT); const c = windAt(40000 + DT); expect(Math.hypot((d.x - at[0]) / DT - c.x, (d.z - at[1]) / DT - c.z)).toBeLessThan(0.05);
  });
  it('snow and pollen are carried by it: the field drifts no faster than the wind, fifteen minutes in as in the first', () => {
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(); for (const f of [new Snow(scene), new Pollen(scene)]) { const u = (f as unknown as { uniforms: { drift: { value: T.Vector2 } } }).uniforms.drift.value;
      for (const from of [5, 900]) { f.update(1, from, cam); let x = u.x, z = u.y; for (let t = from + DT; t < from + 40; t += DT) { f.update(1, t, cam); expect(Math.hypot(u.x - x, u.y - z) / DT).toBeLessThan(1.5); x = u.x; z = u.y; } } f.dispose(); }
  });
  // Sol on 9a359379: every reader moved one shared anchor. The power card's portrait asks for the wind on a clock of its own.
  const field = () => { const f = new Snow(new T.Scene()), cam = new T.PerspectiveCamera(), at = (f as unknown as { uniforms: { drift: { value: T.Vector2 } } }).uniforms.drift.value; return { f, to: (t: number) => { f.update(1, t, cam); return [at.x, at.y]; } }; };
  it('an older time in between leaves the snow, at the same second, where it was: 50, 51, 49.99, 51', () => {
    const { f, to } = field(); to(50); const was = to(51); to(49.99); const now = to(51); expect(now[0]).toBeCloseTo(was[0], 9); expect(now[1]).toBeCloseTo(was[1], 9); f.dispose();
  });
  it('a portrait beside the world, on its own clock, leaves the world’s snow and leaves the same, frame by frame', () => {
    const run = (card: boolean) => {
      const a = field(), b = field(), leaves = new Float32Array(48), all: number[][] = [];
      for (let i = 0; i < 180; i++) { const t = 700 + i * DT, own = 2.5 + i * 0.021; if (card) { windAt(own); b.to(own); windBeforeLanding(own, new Float32Array(48)); } const s = a.to(t); if (card) windAt(own + 0.01); all.push([...s, ...windBeforeLanding(t, leaves)]); }
      a.f.dispose(); b.f.dispose(); return all.map(r => r.map((n, k) => (k < 2 ? n - all[0][k] : n)));
    };
    const alone = run(false), beside = run(true); expect(Math.hypot(alone[179][0], alone[179][1])).toBeGreaterThan(0.5); expect(beside).toEqual(alone);
  });
  it('nothing in their shader swings sideways', () => {
    const f = new Snow(new T.Scene()), v = ((f as unknown as { mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial> }).mesh.material.vertexShader); expect(v).not.toMatch(/p\.(x|z|xz)\s*\+=[^;]*(sin|cos)\(/); f.dispose();
  });
});
