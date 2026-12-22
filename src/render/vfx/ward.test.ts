import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import type { CharacterView, EnemySpawn, Fort, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3, type Box3 } from '../../core/math';
import { InkVfx } from './index';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { WARD_FALL, Wards, footColumns, fortWards, wardPanels, wardSheet } from './ward';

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

  it('anchors the fire ward\'s foot to the visible ground (its boxes may be buried), sampled once per 4 m column', () => {
    // The Empress's ward boxes buried 3 m: their foot at y 0, the visible ground a slope from y 3 (x −10) to y 4 (x 10).
    const ground = vi.fn((x: number) => 3 + (x + 10) / 20);
    const wards = new Wards(new T.Scene());
    wards.setLevel(forts, enemies, [], ground);
    const w = wards.ward(2)!, g = w.mesh.geometry, p = g.getAttribute('position'), foot = g.getAttribute('aG');
    // A smooth slope: columns of up to 4 m (no more than 6 per 20 m side), four corners each.
    const boxes = fortWards(forts[0]);
    expect(p.count % 4).toBe(0); expect(p.count).toBeLessThanOrEqual(boxes.length * 6 * 4);
    for (let i = 0; i < p.count; i++) {
      // The visible surface's height above the sheet's foot, at that corner: the ground there minus the box's foot.
      expect(foot.getX(i)).toBeCloseTo(3 + (p.getX(i) + 10) / 20, 5);
    }
    const calls = ground.mock.calls.length;
    wards.update(1, v3(0, 0, 0), null); wards.update(2, v3(0, 0, 0), null);
    expect(ground.mock.calls.length).toBe(calls); // sampled at setup, never per frame
    // Without a sampler: one column per box, its foot at the box's.
    const plain = new Wards(new T.Scene()); plain.setLevel(forts, enemies);
    const pf = plain.ward(2)!.mesh.geometry.getAttribute('aG');
    for (let i = 0; i < pf.count; i++) expect(pf.getX(i)).toBe(0);
  });

  it('follows the visible ground through a 3.6 m terrain break and a bump: the foot never floats or sinks past 0.12 m', () => {
    // A 20 m sheet buried at y 0: the ground at 0.6 m, a cliff up to 4.2 m at 7.3 m along it, a 0.5 m bump at 14 m.
    const truth = (k: number) => { const x = 20 * k; return (x < 7.3 ? 0.6 : 4.2) + 0.5 * Math.exp(-(((x - 14) / 1.2) ** 2)); };
    const sheet = { a: { x: 0, z: 0 }, b: { x: 20, z: 0 }, y0: 0, length: 20 };
    const ground = vi.fn((x: number) => truth(x / 20));
    const cols = footColumns(sheet, 10, ground);
    const foot = (k: number) => {
      for (const [k0, g0, k1, g1] of cols) if (k >= k0 && k <= k1) return k1 > k0 ? g0 + (g1 - g0) * (k - k0) / (k1 - k0) : g0;
      return NaN;
    };
    for (let i = 0; i <= 400; i++) {
      const k = i / 400;
      if (Math.abs(20 * k - 7.3) < 0.03) continue; // the break itself, placed within 2 cm
      expect(Math.abs(foot(k) - truth(k)), `at ${(20 * k).toFixed(2)} m`).toBeLessThanOrEqual(0.12);
    }
    // Columns tile it end to end (no gap, no overlap), and stay few on the flat.
    expect(cols[0][0]).toBe(0); expect(cols[cols.length - 1][2]).toBe(1);
    for (let c = 1; c < cols.length; c++) expect(cols[c][0]).toBeCloseTo(cols[c - 1][2], 12);
    expect(cols.length).toBeLessThanOrEqual(16);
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

  /** Every point of a ward's reachable faces (sampled every 0.2 m), and whether a drawn panel lies within 3 cm of it.
   *  Reachable: a vertical face of the union of the ward boxes, turned to the court (or an end face met in a gap), not
   *  on the ward's outer edge, and not a slab's face under a cap standing in front of it (that is its wall). */
  function reachability(boxes: Box3[], solids: Box3[] = []) {
    const panels = wardPanels(boxes, solids), mid = { x: 0, z: 0 };
    for (const b of boxes) { mid.x += (b.min.x + b.max.x) / 2 / boxes.length; mid.z += (b.min.z + b.max.z) / 2 / boxes.length; }
    const lo = { x: Math.min(...boxes.map(b => b.min.x)), z: Math.min(...boxes.map(b => b.min.z)) };
    const hi = { x: Math.max(...boxes.map(b => b.max.x)), z: Math.max(...boxes.map(b => b.max.z)) };
    const inside = (x: number, y: number, z: number) => [...boxes, ...solids].some(o => x > o.min.x && x < o.max.x && z > o.min.z && z < o.max.z && y > o.min.y && y < o.max.y);
    // On the joint of two pieces that touch (the coping's two stones) a point is strictly inside neither, and still in stone: it
    // is covered if there is stone 1 mm away on BOTH sides of it. An outer edge, or a gap, is not.
    const covered = (x: number, y: number, z: number) => inside(x, y, z) || ([[1e-3, 0, 0], [0, 1e-3, 0], [0, 0, 1e-3]] as const).some(([i, j, k]) => inside(x - i, y - j, z - k) && inside(x + i, y + j, z + k));
    const near = (x: number, y: number, z: number) => panels.some(p => {
      const ax = Math.min(p.a.x, p.b.x), bx = Math.max(p.a.x, p.b.x), az = Math.min(p.a.z, p.b.z), bz = Math.max(p.a.z, p.b.z);
      const dx = Math.max(ax - x, 0, x - bx), dz = Math.max(az - z, 0, z - bz), dy = Math.max(p.y0 - y, 0, y - p.y1);
      return Math.hypot(dx, dy, dz) <= 0.03;
    });
    let reachable = 0, missed: string[] = [];
    for (const b of boxes) {
      const long = b.max.x - b.min.x >= b.max.z - b.min.z ? 'x' : 'z';
      for (const n of ['x', 'z'] as const) for (const side of [-1, 1]) {
        const t = n === 'x' ? 'z' : 'x', c = side > 0 ? b.max[n] : b.min[n];
        if (n !== long && (mid[n] - c) * side <= 0) continue;
        if ((side > 0 && c >= hi[n] - 1e-3) || (side < 0 && c <= lo[n] + 1e-3)) continue;
        for (let tt = b.min[t] + 0.1; tt < b.max[t]; tt += 0.2) for (let y = b.min.y + 0.1; y < b.max.y; y += 0.2) {
          const px = n === 'x' ? c + side * 0.02 : tt, pz = n === 'x' ? tt : c + side * 0.02;
          if (covered(px, y, pz)) continue;
          // Under a parallel cap standing in front of this face: the wall's face, not the ward's.
          const wall = n !== long && boxes.some(o => o !== b && (o.max.x - o.min.x >= o.max.z - o.min.z ? 'x' : 'z') === long
            && ((side > 0 ? o.max[n] : o.min[n]) - c) * side > 1e-3 && ((side > 0 ? o.max[n] : o.min[n]) - c) * side <= 1.001
            && o.min[t] <= tt && o.max[t] >= tt && o.min.y > y);
          if (wall) continue;
          reachable++;
          const x = n === 'x' ? c : tt, z = n === 'x' ? tt : c;
          if (!near(x, y, z)) missed.push(`${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`);
        }
      }
    }
    return { panels, reachable, missed };
  }

  it('a joint between two touching stones counts as stone; a gap between them, or their outer edge, does not', () => {
    // A ward's end face at x 0 with stone against it: two pieces over it, meeting at z 0.5, where a sample falls.
    const ward = [box(-4, 0, 0, 0, 1, 1), box(-9, 0, 0, -8, 1, 9), box(4, 0, 0, 5, 1, 9)], stone = (gap: number, top = 1) => [box(0, 0, -1, 1, top, 0.5 - gap), box(0, 0, 0.5 + gap, 1, top, 2)];
    const at = (solids: Box3[]) => reachability(ward, solids).reachable, open = at([]);
    expect(at(stone(0))).toBe(at([box(0, 0, -1, 1, 1, 2)])); expect(at(stone(0))).toBeLessThan(open); // (touching: as one stone)
    expect(at(stone(0.002))).toBeGreaterThan(at(stone(0))); expect(at(stone(0, 0.5))).toBeGreaterThan(at(stone(0))); // (4 mm apart; or only half as high)
  });

  it('HEAD 2 (World Art’s prototype boxes): every face a player inside meets carries the veil, corners closed', () => {
    const F = 49, ring = [
      box(29.6, F, 488.6, 30.0, 66, 521.8), box(62.0, F, 488.6, 62.4, 70, 521.8),
      box(29.6, F, 488.6, 37, 66, 489.0), box(45, F, 488.6, 62.4, 66, 489.0), box(29.6, F, 521.4, 62.4, 66, 521.8)];
    const caps = [
      box(30.1, 55, 489.0, 37, 66, 489.2), box(45, 55, 489.0, 54, 66, 489.2), box(56.5, 54.2, 489.0, 61.9, 70, 489.2),
      box(30.0, 55, 489.1, 30.2, 66, 500), box(30.0, 54.4, 503, 30.2, 66, 507),
      box(61.8, 55, 489.1, 62.0, 70, 498), box(61.8, 55, 501, 62.0, 70, 508)];
    const { reachable, missed } = reachability([...ring, ...caps]);
    expect(reachable).toBeGreaterThan(1000);
    expect(missed).toEqual([]);
  });

  it('HEAD 2, the real boxes (journey, seed 1): the veil stands on the walls’ inner faces from their tops, closed', () => {
    const level = buildJourney(1), boxes = fortWards(level.forts.find(f => f.id === 3)!) as Box3[];
    const solids = level.solids.map(s => s.box);
    const { panels, reachable, missed } = reachability(boxes, solids);
    // No sheet lies flat against the level's stone (the gatehouse, the walls): no z-fighting.
    for (const p of panels) {
      const n = p.a.x === p.b.x ? 'x' : 'z', t = n === 'x' ? 'z' : 'x', c = p.a[n];
      const t0 = Math.min(p.a[t], p.b[t]), t1 = Math.max(p.a[t], p.b[t]);
      const flat = solids.filter(o => (Math.abs(o.min[n] - c) < 0.002 || Math.abs(o.max[n] - c) < 0.002)
        && Math.min(o.max[t], t1) - Math.max(o.min[t], t0) > 0.01 && Math.min(o.max.y, p.y1) - Math.max(o.min.y, p.y0) > 0.01);
      expect(flat.map(o => JSON.stringify(o)), `panel ${n} ${c} ${t0}–${t1} y ${p.y0}–${p.y1}`).toEqual([]);
    }
    expect(reachable).toBeGreaterThan(1000);
    expect(missed).toEqual([]); // no reachable face is more than 3 cm from a drawn sheet
    // And no two sheets overlap in one plane (a jamb's two end faces): each stretch is drawn once.
    for (let i = 0; i < panels.length; i++) for (let j = i + 1; j < panels.length; j++) {
      const p = panels[i], q = panels[j], n = p.a.x === p.b.x ? 'x' : 'z', t = n === 'x' ? 'z' : 'x';
      if (q.a[n] !== q.b[n] || Math.abs(q.a[n] - p.a[n]) > 1e-3) continue;
      const ot = Math.min(Math.max(p.a[t], p.b[t]), Math.max(q.a[t], q.b[t])) - Math.max(Math.min(p.a[t], p.b[t]), Math.min(q.a[t], q.b[t]));
      const oy = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
      expect(ot > 0.01 && oy > 0.01, `panels ${i} and ${j} overlap`).toBe(false);
    }
    // On the face the body meets: the caps' inner faces (south z 489.6, west x 30.6, east x 61.4) from their walls' tops,
    // the north slab's inner face from the floor; nothing on the ring's outer lines.
    const on = (p: (typeof panels)[number], a: 'x' | 'z', v: number) => Math.abs(p.a[a] - v) < 1e-6 && Math.abs(p.b[a] - v) < 1e-6;
    expect(panels.some(p => on(p, 'z', 489.6) && p.y0 >= 54)).toBe(true);
    expect(panels.some(p => on(p, 'x', 30.6) && p.y0 >= 54)).toBe(true);
    expect(panels.some(p => on(p, 'x', 61.4) && p.y0 >= 54)).toBe(true);
    expect(panels.some(p => on(p, 'z', 521.4) && p.y0 === 49)).toBe(true);
    for (const p of panels) for (const [a, v] of [['x', 29.6], ['x', 62.4], ['z', 488.6], ['z', 521.8]] as const) expect(on(p, a, v)).toBe(false);
    // The inner corners close: the south caps' face meets the west and east caps' faces.
    const ends = panels.flatMap(p => [p.a, p.b]);
    for (const [x, z] of [[30.6, 489.6], [61.4, 489.6]]) expect(ends.filter(e => Math.abs(e.x - x) < 1e-6 && Math.abs(e.z - z) < 1e-6).length).toBeGreaterThanOrEqual(2);
    // The east step to 70 is kept.
    expect(panels.some(p => on(p, 'x', 61.4) && p.y1 === 70)).toBe(true);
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
