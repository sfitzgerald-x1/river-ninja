import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import type { EnemySpawn, Fort, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3, type Box3 } from '../../core/math';
import { InkVfx } from './index';
import { WARD_FALL, Wards, fortWards, wardSheet } from './ward';

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box3 => ({ min: v3(x0, y0, z0), max: v3(x1, y1, z1) });
/** Four perimeter boxes round a courtyard, like the arena wards. */
const ring = (x0: number, z0: number, x1: number, z1: number, y0: number, h: number): Box3[] => [
  box(x0, y0, z0 - 0.3, x1, y0 + h, z0 + 0.3), box(x0, y0, z1 - 0.3, x1, y0 + h, z1 + 0.3),
  box(x0 - 0.3, y0, z0, x0 + 0.3, y0 + h, z1), box(x1 - 0.3, y0, z0, x1 + 0.3, y0 + h, z1),
];
const fort = (id: number, bossSpawnId: number, wards?: Box3[]): Fort => ({
  id, bounds: box(-40, 0, -40, 40, 20, 40), courtyard: box(-10, 0, -10, 10, 8, 10), entrances: [], bossSpawnId,
  ...(wards ? { wards } : {}),
} as unknown as Fort);
const spawn = (id: number, boss: EnemySpawn['boss']): EnemySpawn => ({ id, kind: 'shogun', boss, pos: v3(0, 0, 0), groupId: id } as unknown as EnemySpawn);

const forts = [
  fort(2, 20, ring(-10, -10, 10, 10, 0, 10)), // the Empress: fire
  fort(3, 30, ring(40, -10, 60, 10, 0, 12)), // the Ronin: ink veil
  fort(4, 40, ring(80, -10, 100, 10, 0, 12)), // the Shogun: no ward
  fort(5, 20), // an Empress fort without ward boxes
];
const enemies = [spawn(20, 'dragonEmpress'), spawn(30, 'hollowRonin'), spawn(40, 'shogun')];

describe('boss wards', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('builds a fire ward for the Empress and an ink veil for the Ronin, none elsewhere, all hidden outside a fight', () => {
    const scene = new T.Scene(), wards = new Wards(scene);
    wards.setLevel(forts, enemies);
    expect(wards.wards.map(w => [w.fortId, w.style])).toEqual([[2, 'fire'], [3, 'veil']]);
    expect(wards.wards.every(w => !w.mesh.visible)).toBe(true);
    wards.update(1, v3(0, 0, 0), null);
    expect(wards.wards.every(w => !w.mesh.visible)).toBe(true);
  });

  it('draws every ward sheet inside its box, from its foot to its top', () => {
    const scene = new T.Scene(), wards = new Wards(scene);
    wards.setLevel(forts, enemies);
    for (const w of wards.wards) {
      const boxes = fortWards(forts.find(f => f.id === w.fortId)!);
      const p = w.mesh.geometry.getAttribute('position');
      expect(p.count).toBe(4 * boxes.length);
      for (let i = 0; i < p.count; i++) {
        const b = boxes[Math.floor(i / 4)];
        expect(p.getX(i)).toBeGreaterThanOrEqual(b.min.x - 1e-6); expect(p.getX(i)).toBeLessThanOrEqual(b.max.x + 1e-6);
        expect(p.getZ(i)).toBeGreaterThanOrEqual(b.min.z - 1e-6); expect(p.getZ(i)).toBeLessThanOrEqual(b.max.z + 1e-6);
        expect([b.min.y, b.max.y]).toContain(p.getY(i));
      }
    }
    const s = wardSheet(box(0, 1, 0, 0.6, 9, 14));
    expect(s.length).toBeCloseTo(14); expect(s.a.x).toBeCloseTo(0.3); expect(s.y1).toBe(9);
  });

  it('rises over the swing, holds while shut, and is released (collapsing) when the gate opens again', () => {
    const scene = new T.Scene(), wards = new Wards(scene);
    wards.setLevel(forts, enemies);
    const w = wards.ward(2)!, u = w.mesh.material.uniforms;
    wards.gate(2, false, 0.8, undefined, 1);
    wards.update(1.2, v3(0, 0, 0), v3(0, 0, 5));
    expect(w.mesh.visible).toBe(true);
    const early = u.uRise.value as number;
    expect(early).toBeGreaterThan(0); expect(early).toBeLessThan(1);
    wards.update(1.5, null, null);
    expect(u.uRise.value).toBeGreaterThan(early);
    wards.gate(2, true, undefined, undefined, 1.8);
    wards.update(1.8, null, null);
    expect(u.uRise.value).toBeCloseTo(1); expect(u.uFall.value).toBe(0);
    wards.update(30, null, null);
    expect(w.mesh.visible).toBe(true); expect(u.uRise.value).toBe(1);
    // A way-onward seal opening is not the arena gate.
    wards.gate(2, false, undefined, true, 31);
    wards.update(31.1, null, null);
    expect(u.uFall.value).toBe(0);
    // Boss defeated / disengage / death: released, gone within WARD_FALL.
    wards.gate(2, false, undefined, undefined, 40);
    wards.update(40 + WARD_FALL * 0.4, null, null);
    expect(w.mesh.visible).toBe(true);
    expect(u.uFall.value).toBeGreaterThan(0.3); expect(u.uFall.value).toBeLessThan(0.5);
    wards.update(40 + WARD_FALL + 0.01, null, null);
    expect(w.mesh.visible).toBe(false); expect(w.state).toBe('idle');
    // The other ward never moved.
    expect(wards.ward(3)!.mesh.visible).toBe(false);
  });

  it('a swing that is blocked and opens again releases the ward; engaging again raises it again', () => {
    const scene = new T.Scene(), wards = new Wards(scene);
    wards.setLevel(forts, enemies);
    const w = wards.ward(3)!;
    wards.gate(3, false, 0.9, undefined, 0);
    wards.update(0.5, null, null);
    wards.gate(3, false, undefined, undefined, 0.9);
    wards.update(0.9 + WARD_FALL + 0.01, null, null);
    expect(w.mesh.visible).toBe(false);
    wards.gate(3, false, 0.9, undefined, 5);
    wards.update(5.1, null, null);
    expect(w.mesh.visible).toBe(true);
  });

  it('keeps its uniforms and focus points in place frame to frame (no per-frame allocation)', () => {
    const scene = new T.Scene(), wards = new Wards(scene);
    wards.setLevel(forts, enemies);
    const w = wards.ward(2)!, u = w.mesh.material.uniforms, focus = u.uFocus.value, a = focus[0];
    wards.gate(2, false, 0.8, undefined, 0);
    for (let i = 0; i < 20; i++) wards.update(i * 0.1, v3(i, 0, 0), v3(0, 0, i));
    expect(u.uFocus.value).toBe(focus); expect(focus[0]).toBe(a);
    expect(focus[0].x).toBe(19); expect(focus[1].z).toBe(19);
  });

  it('InkVfx raises the ward from the gate event and drops it with the run', () => {
    const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) }, {
      get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
    }) as unknown as CanvasRenderingContext2D;
    vi.stubGlobal('Path2D', class {});
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera();
    vfx.setLevel({ backdrop: 'valley', forts, spawns: { player: v3(0, 0, 0), playerYaw: 0, enemies } } as never);
    vfx.init(scene, camera); vfx.attach(bus);
    const mesh = () => scene.getObjectByName('ward-fire-2') as T.Mesh;
    expect(mesh()).toBeTruthy();
    vfx.update(1 / 60, [], 1);
    expect(mesh().visible).toBe(false);
    bus.emit('gate', { fortId: 2, closed: false, closeIn: 0.8 });
    vfx.update(1 / 60, [], 1.3);
    expect(mesh().visible).toBe(true);
    expect(scene.getObjectByName('ward-veil-3')!.visible).toBe(false);
    bus.emit('runEnd', { won: false } as never);
    vfx.update(1 / 60, [], 1.4);
    expect(mesh().visible).toBe(false);
  });
});
