import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import type { CharacterView, EnemySpawn, Fort, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3, type Box3 } from '../../core/math';
import { InkVfx } from './index';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { WARD_FALL, Wards, fortWards, wardPanels, wardSheet } from './ward';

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

  it('joins butt corners at both ends without overlapping straight runs or bridging openings', () => {
    const boxes = [box(-4, 0, 0, 0, 6, 0.6), box(0, 0, 0, 0.6, 6, 5),
      box(-4, 0, 4.4, 0, 6, 5), box(-8, 0, 0, -4, 6, 0.6)];
    const wards = new Wards(new T.Scene());
    wards.setLevel([fort(3, 30, boxes)], enemies);
    const g = wards.ward(3)!.mesh.geometry, p = g.getAttribute('position');
    const vertex = (i: number) => new T.Vector3().fromBufferAttribute(p, i);
    // Two triangles per box. Both floor and crown share the exact same corner, including reversed ends.
    expect(g.index!.count).toBe(6 * boxes.length);
    for (const [i, j] of [[1, 4], [2, 7], [5, 9], [6, 10], [0, 13], [3, 14]]) {
      expect(vertex(i)).toEqual(vertex(j));
    }
    expect(vertex(1).x).toBeCloseTo(0.3);
    expect(vertex(1).z).toBeCloseTo(0.3);
    const gap = box(0.1, 0, 0, 0.7, 6, 5), above = box(0, 6, 0, 0.6, 9, 5);
    expect(wardSheet(boxes[0], [gap, above])).toEqual(wardSheet(boxes[0]));
  });

  it('HEAD 2: draws the Ronin’s ring as its five continuous sheets, its seven wall caps inside them, with closed corners', () => {
    // The ring slabs (centre lines x 29.8 / 62.2, z 488.8 / 521.6; the east one up to 70) and the seven fight-time caps
    // over the low court walls' tops 0.3 m inside it (World Art's preflight of the world coder's HEAD 2 follow-up).
    const F = 49, ring = [
      box(29.6, F, 488.6, 30.0, 66, 521.8), box(62.0, F, 488.6, 62.4, 70, 521.8),
      box(29.6, F, 488.6, 37, 66, 489.0), box(45, F, 488.6, 62.4, 66, 489.0), box(29.6, F, 521.4, 62.4, 66, 521.8)];
    const caps = [
      box(30.1, 55, 489.0, 37, 66, 489.2), box(45, 55, 489.0, 54, 66, 489.2), box(56.5, 54.2, 489.0, 61.9, 70, 489.2),
      box(30.0, 55, 489.1, 30.2, 66, 500), box(30.0, 54.4, 503, 30.2, 66, 507),
      box(61.8, 55, 489.1, 62.0, 70, 498), box(61.8, 55, 501, 62.0, 70, 508)];
    const panels = wardPanels([...ring, ...caps]);
    // Only the ring's own lines: no veil of a cap's own, none inset.
    for (const p of panels) {
      const onX = (v: number) => Math.abs(p.a.x - v) < 1e-6 && Math.abs(p.b.x - v) < 1e-6;
      const onZ = (v: number) => Math.abs(p.a.z - v) < 1e-6 && Math.abs(p.b.z - v) < 1e-6;
      expect(onX(29.8) || onX(62.2) || onZ(488.8) || onZ(521.6)).toBe(true);
    }
    // Each ring slab is one continuous run (its panels tile it end to end); the south-east one steps up to the 70 cap.
    const run = (line: (p: (typeof panels)[number]) => boolean) => panels.filter(line);
    const south = run(p => Math.abs(p.a.z - 488.8) < 1e-6 && Math.abs(p.b.z - 488.8) < 1e-6 && p.a.x > 40);
    expect(south.map(p => [Math.min(p.a.x, p.b.x), Math.max(p.a.x, p.b.x), p.y1])).toEqual([[45, 56.5, 66], [56.5, 61.9, 70], [61.9, 62.2, 66]]);
    expect(panels.length).toBe(7); // five runs, one split twice by the taller cap
    // The corners close: each ring corner is a vertex of both runs that meet there, floor and crown alike.
    const ends = panels.flatMap(p => [p.a, p.b]);
    for (const [x, z] of [[29.8, 488.8], [62.2, 488.8], [29.8, 521.6], [62.2, 521.6]]) {
      expect(ends.filter(e => Math.abs(e.x - x) < 1e-6 && Math.abs(e.z - z) < 1e-6).length).toBe(2);
    }
    // The side runs reach the corner (488.80), not the caps' line (489.10).
    for (const x of [29.8, 62.2]) {
      const side = run(p => Math.abs(p.a.x - x) < 1e-6 && Math.abs(p.b.x - x) < 1e-6);
      expect(Math.min(...side.flatMap(p => [p.a.z, p.b.z]))).toBeCloseTo(488.8, 6);
      expect(Math.max(...side.flatMap(p => [p.a.z, p.b.z]))).toBeCloseTo(521.6, 6);
    }
    // aU runs on unbroken across the split stretches of one run (one tongue pattern along the whole sheet).
    for (let i = 0; i + 1 < south.length; i++) expect(south[i + 1].u).toBeCloseTo(south[i].u + (south[i].b.x - south[i].a.x), 6);
    // And the mesh is those panels: two triangles each.
    const wards = new Wards(new T.Scene());
    wards.setLevel([fort(3, 30, [...ring, ...caps])], enemies);
    expect(wards.ward(3)!.mesh.geometry.index!.count).toBe(6 * 7);
  });

  it('HEAD 2, the real boxes (journey, seed 1): five sheets on the ring, closed corners, the 70 cap as a step', () => {
    const fort3 = buildJourney(1).forts.find(f => f.id === 3)!;
    const panels = wardPanels(fortWards(fort3));
    const line = (p: (typeof panels)[number]) =>
      p.a.x === p.b.x ? `x ${p.a.x.toFixed(2)}` : `z ${p.a.z.toFixed(2)}`;
    // On the ring's lines only (none at a cap's own line), from the floor.
    for (const p of panels) {
      expect(['x 29.80', 'x 62.20', 'z 488.80', 'z 521.60']).toContain(line(p));
      expect(p.y0).toBe(49);
    }
    const ends = panels.flatMap(p => [p.a, p.b]);
    for (const [x, z] of [[29.8, 488.8], [62.2, 488.8], [29.8, 521.6], [62.2, 521.6]]) {
      expect(ends.some(e => Math.abs(e.x - x) < 1e-6 && Math.abs(e.z - z) < 1e-6), `corner ${x}, ${z}`).toBe(true);
    }
    for (const x of [29.8, 62.2]) {
      const side = panels.filter(p => line(p) === `x ${x.toFixed(2)}`);
      expect(Math.min(...side.flatMap(p => [p.a.z, p.b.z]))).toBeCloseTo(488.8, 6);
    }
    const tall = panels.filter(p => p.y1 === 70 && line(p) === 'z 488.80');
    expect(tall.map(p => [Math.min(p.a.x, p.b.x), Math.max(p.a.x, p.b.x)])).toEqual([[56.5, 62.2]]);
  }, 60_000);

  it('leaves every ward on the real builds as it was: one sheet per box, nothing taken for a cap', () => {
    for (const level of [buildAscent(1), buildJourney(1)]) {
      for (const f of level.forts) {
        if (f.id === 3 && level.forts.length && fortWards(f).length > 5) continue; // HEAD 2's capped Ronin: above
        const boxes = fortWards(f);
        if (!boxes.length) continue;
        const panels = wardPanels(boxes);
        expect(panels.length, `fort ${f.id}`).toBe(boxes.length);
        panels.forEach((p, i) => {
          const s = wardSheet(boxes[i], boxes);
          expect({ a: p.a, b: p.b, y0: p.y0, y1: p.y1 }).toEqual({ a: s.a, b: s.b, y0: s.y0, y1: s.y1 });
        });
      }
    }
  }, 60_000);

  it('keeps each active ward focused on its own spawn regardless of roster order or other living bosses', () => {
    const wards = new Wards(new T.Scene());
    wards.setLevel(forts, enemies);
    wards.gate(2, true, undefined, undefined, 0);
    wards.gate(3, true, undefined, undefined, 0);
    const fire = wards.ward(2)!.mesh.material.uniforms, veil = wards.ward(3)!.mesh.material.uniforms;
    const a = { id: 20, hp: 1, pos: v3(2, 1, 6) }, b = { id: 30, hp: 1, pos: v3(50, 0, 7) };
    for (const views of [[a, b], [b, a]]) {
      wards.update(1, null, views);
      expect(fire.uFocus.value[1].toArray()).toEqual([2, 2.2, 6]);
      expect(veil.uFocus.value[1].toArray()).toEqual([50, 1.2, 7]);
    }
    wards.update(2, null, [{ ...a, hp: 0 }, b]);
    expect(fire.uFocusOn.value[1]).toBe(0);
    expect(veil.uFocusOn.value[1]).toBe(1);
    wards.update(3, null, [a]);
    expect(veil.uFocusOn.value[1]).toBe(0);
  });

  it('releases at the exact interrupted height, even between frames, for both styles', () => {
    const wards = new Wards(new T.Scene());
    wards.setLevel(forts, enemies);
    for (const w of wards.wards) {
      wards.gate(w.fortId, false, 0.9, undefined, 0);
      wards.update(0.1, null, null);
      wards.gate(w.fortId, false, undefined, undefined, 0.2);
      wards.update(0.2, null, null);
      const u = w.mesh.material.uniforms;
      expect(u.uRise.value).toBeCloseTo(1 - (1 - 0.2 / 0.9) ** 3, 6);
      expect(u.uFall.value).toBe(0);
      wards.update(0.2 + WARD_FALL / 2, null, null);
      expect(u.uRise.value).toBeCloseTo(0.529492, 5);
      expect(u.uFall.value).toBeCloseTo(0.5);
    }
  });

  it('honors short and instantaneous swings and treats a closed gate as solid immediately', () => {
    const wards = new Wards(new T.Scene());
    wards.setLevel(forts, enemies);
    const u = wards.ward(2)!.mesh.material.uniforms;
    wards.gate(2, false, 0.1, undefined, 0);
    wards.update(0.05, null, null);
    expect(u.uRise.value).toBeCloseTo(0.875);
    wards.update(0.1, null, null);
    expect(u.uRise.value).toBe(1);
    wards.gate(2, false, 0.9, undefined, 1);
    wards.gate(2, true, undefined, undefined, 1.1);
    wards.update(1.1, null, null);
    expect(u.uRise.value).toBe(1);
    wards.gate(2, false, 0, undefined, 2);
    wards.update(2, null, null);
    expect(u.uRise.value).toBe(1);
  });

  it('rises over the swing, holds while shut, and is released (collapsing) when the gate opens again', () => {
    const scene = new T.Scene(), wards = new Wards(scene);
    wards.setLevel(forts, enemies);
    const w = wards.ward(2)!, u = w.mesh.material.uniforms;
    wards.gate(2, false, 0.8, undefined, 1);
    wards.update(1.2, v3(0, 0, 0), [{ id: 20, hp: 1, pos: v3(0, 0, 5) }]);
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
    for (let i = 0; i < 20; i++) wards.update(i * 0.1, v3(i, 0, 0), [{ id: 20, hp: 1, pos: v3(0, 0, i) }]);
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
    const roster = enemies.slice(0, 2).map(e => ({
      id: e.id, kind: 'shogun', boss: e.boss, anim: 'idle', hp: 5, pos: v3(e.id, 0, 0), vel: v3(0, 0, 0),
    } as CharacterView));
    vfx.update(1 / 60, roster, 1.3);
    expect(mesh().visible).toBe(true);
    expect(vfx.wards!.ward(2)!.mesh.material.uniforms.uFocus.value[1].x).toBe(20);
    expect(scene.getObjectByName('ward-veil-3')!.visible).toBe(false);
    bus.emit('runEnd', { won: false } as never);
    vfx.update(1 / 60, [], 1.4);
    expect(mesh().visible).toBe(false);
  });
});
