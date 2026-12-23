import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { Pollen, Snow } from './snow';
import { windAt, windBeforeLanding } from './wind';

const DT = 1 / 60, turned = (a: number, b: number) => { const d = b - a; return Math.atan2(Math.sin(d), Math.cos(d)); };
describe('one wind that wanders (the user: "oscillate back and forth feels unnatural, the wind direction should just wander")', () => {
  it('the same time gives the same wind, whatever was asked before; before the game starts it stands at its first moment', () => {
    const a = windAt(700.25), b = windAt(3.5); windAt(5000); expect(windAt(700.25)).toEqual(a); expect(windAt(3.5)).toEqual(b); expect(windAt(-4)).toEqual(windAt(0)); expect(windAt(0).driftX).toBe(0);
  });
  it('over an hour it turns slowly, never jumps, and is always a breeze, never a storm', () => {
    let was = windAt(0); for (let t = DT; t < 3600; t += DT) { const w = windAt(t); expect(Math.abs(turned(Math.atan2(was.x, was.z), Math.atan2(w.x, w.z))) / DT).toBeLessThan(0.035); expect(Math.hypot(w.x - was.x, w.z - was.z) / DT).toBeLessThan(0.5); if (w.speed < 0.2 || w.speed > 1.5) throw new Error(`${w.speed} m/s at ${t}`); was = w; }
  });
  it('it comes from many sides over half an hour, and no stretch of ten minutes repeats', () => {
    const h = Array.from({ length: 360 }, (_, i) => { const w = windAt(i * 10); return Math.atan2(w.x, w.z); }); expect(new Set(h.slice(0, 180).map(a => Math.floor((a + Math.PI) / (Math.PI / 4)))).size).toBeGreaterThanOrEqual(4);
    for (let lag = 6; lag <= 300; lag++) { let far = 0; for (let i = 0; i < 60; i++) far = Math.max(far, Math.abs(turned(h[i], h[i + lag]))); expect(far, `after ${lag * 10} s`).toBeGreaterThan(0.3); }
  });
  it('drift is the wind added up: it moves at the wind’s own speed at every moment, also after an hour', () => {
    for (const from of [0, 900, 3600]) for (let t = from; t < from + 60; t += DT) { const a = windAt(t), b = windAt(t + DT); expect(Math.hypot((b.driftX - a.driftX) / DT - (a.x + b.x) / 2, (b.driftZ - a.driftZ) / DT - (a.z + b.z) / 2)).toBeLessThan(0.03); }
  });
  it('a thing with a fixed landing spot comes down exactly there, riding the wind, without a jump on the way', () => {
    const land = 612.4, at = (t: number) => { const b = windBeforeLanding(t, new Float32Array(30)), s = land - t, k = Math.min(13, Math.floor(s)), u = s - k; return [b[2 * k] * (1 - u) + b[2 * k + 2] * u, b[2 * k + 1] * (1 - u) + b[2 * k + 3] * u]; };
    let was = at(land - 13); for (let t = land - 13 + DT; t < land; t += DT) { const p = at(t); expect(Math.hypot(p[0] - was[0], p[1] - was[1]) / DT).toBeLessThan(1.8); was = p; } expect(Math.hypot(...at(land) as [number, number])).toBe(0);
  });
  it('snow and pollen are carried by it: the field drifts no faster than the wind, fifteen minutes in as in the first', () => {
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(); for (const f of [new Snow(scene), new Pollen(scene)]) { const u = (f as unknown as { uniforms: { drift: { value: T.Vector2 } } }).uniforms.drift.value;
      for (const from of [5, 900]) { f.update(1, from, cam); let x = u.x, z = u.y; for (let t = from + DT; t < from + 40; t += DT) { f.update(1, t, cam); expect(Math.hypot(u.x - x, u.y - z) / DT).toBeLessThan(1.5); x = u.x; z = u.y; } } f.dispose(); }
  });
  it('nothing in their shader swings sideways', () => {
    const f = new Snow(new T.Scene()), v = ((f as unknown as { mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial> }).mesh.material.vertexShader); expect(v).not.toMatch(/p\.(x|z|xz)\s*\+=[^;]*(sin|cos)\(/); f.dispose();
  });
});
