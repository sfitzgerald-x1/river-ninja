import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, GroundSampler } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { InkVfx } from './index';
import { LANE_LIT, LANE_WARN } from './rushLane';

afterEach(() => vi.unstubAllGlobals());
type Land = (x: number, z: number) => number;
/** The real InkVfx over `land`; every stamp of the lane batch as its own parallelogram, with its colour. */
function rig(land: Land = () => 0) {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 3, -6); camera.lookAt(0, 0, 6); camera.updateMatrixWorld(true);
  vfx.attach(bus); vfx.init(scene, camera); vfx.setGroundSampler(((x: number, z: number) => ({ y: land(x, z), normal: v3(0, 1, 0) })) as unknown as GroundSampler);
  const mesh = () => scene.getObjectByName('Ink cut marks') as T.InstancedMesh, m = new T.Matrix4(), c = new T.Color();
  const stamps = () => Array.from({ length: mesh().count }, (_, i) => { mesh().getMatrixAt(i, m); mesh().getColorAt(i, c); return { e: [...m.elements], color: c.getHex() }; });
  const is = (want: T.Color) => { mesh().setColorAt(0, want); mesh().getColorAt(0, c); return c.getHex(); };
  let t = 0;
  const frame = (views: CharacterView[] = [], steps = 1) => { t += steps / 60; vfx.update(steps / 60, views, t); return stamps(); };
  return { bus, vfx, frame, count: () => mesh().count, now: () => t, is };
}
const lane = (o: Partial<GameEvents['groundTell']> = {}) => ({ ownerId: 7, kind: 'rushLane', a: v3(1, 0, 2), b: v3(7, 0, 10), halfWidth: 1.2, duration: 0.65, dangerStart: 0.25, startTime: 0, tellId: 3, litEvent: true, ...o }) as GameEvents['groundTell'];
const L = 10, U = { x: 0.6, z: 0.8 };
/** A world point in the lane's own frame: along it, and across it. */
const local = (x: number, z: number) => ({ u: (x - 1) * U.x + (z - 2) * U.z, v: (x - 1) * U.z - (z - 2) * U.x });
type S = ReturnType<ReturnType<typeof rig>['frame']>[number];
const at = (s: S, a: number, b: number) => ({ x: s.e[12] + s.e[0] * a + s.e[4] * b, y: s.e[13] + s.e[1] * a + s.e[5] * b, z: s.e[14] + s.e[2] * a + s.e[6] * b });

describe('rushLane: the ground a straight charge can hurt', () => {
  const slope: Land = (x, z) => 0.45 * Math.max(0, local(x, z).u - 4.1), roll: Land = (x, z) => 0.35 * Math.sin(x * 0.9) * Math.cos(z * 0.7);
  it.each([['flat', () => 0], ['a crease into a slope', slope], ['rolling ground', roll]] as [string, Land][])('%s: fills exactly the published rectangle, square ends and all, and never sinks', (_, land) => {
    for (const lit of [false, true]) {
      const { bus, frame } = rig(land); bus.emit('groundTell', lane()); if (lit) bus.emit('groundTellLit', { ownerId: 7, tellId: 3 });
      const s = frame(); expect(s.length).toBeGreaterThan(50);
      let deepest = Infinity;
      for (const q of s) for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
        const p = at(q, i / 4 - 0.5, j / 4 - 0.5), l = local(p.x, p.z);
        expect(l.u).toBeGreaterThan(-1e-3); expect(l.u).toBeLessThan(L + 1e-3); expect(Math.abs(l.v)).toBeLessThan(1.2 + 1e-3);
        deepest = Math.min(deepest, p.y - land(p.x, p.z));
      }
      expect(deepest).toBeGreaterThan(-0.002);
      // Every point of it, to within a centimetre of its edges and corners, lies under some stroke.
      for (let i = 0; i <= 60; i++) for (let j = 0; j <= 24; j++) {
        const u = 0.01 + (L - 0.02) * i / 60, v = (1.19) * (j / 12 - 1), x = 1 + U.x * u + U.z * v, z = 2 + U.z * u - U.x * v;
        const hit = s.some(q => { const dx = x - q.e[12], dz = z - q.e[14], det = q.e[0] * q.e[6] - q.e[4] * q.e[2]; return Math.abs((dx * q.e[6] - dz * q.e[4]) / det) <= 0.5 && Math.abs((q.e[0] * dz - q.e[2] * dx) / det) <= 0.5; });
        if (!hit) expect.fail(`bare at ${u.toFixed(2)} along, ${v.toFixed(2)} across`);
      }
    }
  });
  it('the same for every enemy that sends it', () => {
    const one = rig(), two = rig(); one.bus.emit('groundTell', lane()); two.bus.emit('groundTell', lane({ ownerId: 99, tellId: 1 }));
    const view = (id: number, ninjaClass: string) => ({ id, kind: 'ninja', ninjaClass, pos: v3(1, 0, 2), vel: v3(0, 0, 0), yaw: 0, anim: 'windup', height: 1.8, hp: 3, maxHp: 3 }) as unknown as CharacterView;
    expect(one.frame([view(7, 'blade')])).toEqual(two.frame([view(99, 'heavy')]));
  });
  it.each([1, 2])('at %i step(s) a frame: lit only by its event, however late; drawn through the frame of its end; then gone', steps => {
    const { bus, frame, is } = rig(), red = is(LANE_LIT), warn = is(LANE_WARN), has = (s: S[], c: number) => s.some(q => q.color === c);
    bus.emit('groundTell', lane());
    for (let i = 0; i < 40 / steps; i++) { const s = frame([], steps); expect(has(s, warn)).toBe(true); expect(has(s, red)).toBe(false); } // (0.67 s: past its schedule, held in hit-stop)
    bus.emit('groundTellLit', { ownerId: 7, tellId: 3 }); frame([], steps);
    for (let i = 0; i < 12 / steps; i++) { const s = frame([], steps); expect(has(s, warn)).toBe(false); expect(s.length).toBeGreaterThan(50); }
    expect(has(frame([], steps), red)).toBe(true);
    bus.emit('groundTellEnd', { ownerId: 7, tellId: 3 }); expect(has(frame([], steps), red)).toBe(true); expect(frame([], steps)).toHaveLength(0);
  });
  it('lit and ended in one frame: still drawn lit on it', () => {
    const { bus, frame, is } = rig(), warn = is(LANE_WARN); bus.emit('groundTell', lane()); frame();
    bus.emit('groundTellLit', { ownerId: 7, tellId: 3 }); bus.emit('groundTellEnd', { ownerId: 7, tellId: 3 });
    const s = frame([], 2); expect(s.length).toBeGreaterThan(50); expect(s.some(q => q.color === warn)).toBe(false); expect(frame()).toHaveLength(0);
  });
  it('called off: fades, never lit, even by a late light; another lane of his is untouched', () => {
    const { bus, frame, is } = rig(), red = is(LANE_LIT); bus.emit('groundTell', lane()); frame(); bus.emit('groundTellCancel', { ownerId: 7, tellId: 3 });
    bus.emit('groundTellLit', { ownerId: 7, tellId: 3 });
    for (let i = 0; i < 9; i++) expect(frame().some(q => q.color === red)).toBe(false);
    expect(frame()).toHaveLength(0);
    bus.emit('groundTell', lane({ tellId: 4, startTime: undefined })); const n = frame().length; bus.emit('groundTellCancel', { ownerId: 7, tellId: 3 }); expect(frame()).toHaveLength(n);
  });
  it('six at once, the longest a charge runs: every one whole', () => {
    const { bus, frame } = rig(); bus.emit('groundTell', lane({ b: v3(10.6, 0, 14.8) })); const one = frame().length;
    for (let i = 1; i < 6; i++) bus.emit('groundTell', lane({ ownerId: 7 + i, a: v3(1 + 9 * i, 0, 2), b: v3(10.6 + 9 * i, 0, 14.8) }));
    expect(frame()).toHaveLength(6 * one);
  });
});
