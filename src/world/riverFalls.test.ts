// The valley's river split at its falls (World Art draws falls from Level.falls; no surface interpolates down a face).
import { describe, expect, it } from 'vitest';
import type { Level, River } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { buildRiverValley } from './riverValley';
import { splitAtFalls } from './riverFalls';
import { riverFallProblems, validateLevel } from './validate';

describe('the river split at its falls', () => {
  const level = buildRiverValley(1);

  it('the valley: reaches ≤ 10°, one Fall per step (the gorge falls: 22.4 m), no water on the face', () => {
    const flowing = level.rivers.filter((r) => r.flow > 0);
    console.log(`valley water: ${flowing.length} reaches; falls ${JSON.stringify((level.falls ?? []).map((f) => ({ lip: [f.lip.x, f.lip.y, f.lip.z], foot: [f.foot.x, f.foot.y, f.foot.z], drop: f.drop, halfWidth: f.halfWidth })))}`);
    expect(level.falls?.length).toBe(1);
    expect(level.falls![0].drop).toBeCloseTo(22.4, 1);
    expect(riverFallProblems(level)).toEqual([]);
    // the face carries no water surface: between the lip and the foot no point is in water above the foot's pool
    const ph = new PhysicsWorld(level);
    const f = level.falls![0];
    for (let t = 0.1; t <= 0.9; t += 0.1) {
      const x = f.lip.x + (f.foot.x - f.lip.x) * t;
      const z = f.lip.z + (f.foot.z - f.lip.z) * t;
      const w = ph.waterAt(x, z);
      expect(!w || w.surfaceY <= f.foot.y + 0.5, `water at (${x.toFixed(1)}, ${z.toFixed(1)}) surface ${w?.surfaceY.toFixed(2)}`).toBe(true);
    }
    expect(validateLevel(level)).toEqual([]);
  });

  it('mutations: an interpolated fall (the reaches joined back into one record) and a missing Fall are reported', () => {
    const joined = (l: Level): River => {
      const rs = l.rivers.filter((r) => r.flow > 0);
      return { points: rs.flatMap((r) => r.points), widths: rs.flatMap((r) => r.widths), surfaceY: rs.flatMap((r) => r.surfaceY), flow: rs[0].flow };
    };
    const a = structuredClone(level);
    a.rivers = [joined(a), ...a.rivers.filter((r) => !(r.flow > 0))];
    expect(riverFallProblems(a).some((p) => /drops at \d+(\.\d)?° \(≤ 10°/.test(p))).toBe(true);
    const b = structuredClone(level);
    b.falls = [];
    expect(riverFallProblems(b).some((p) => /with 0 matching falls/.test(p))).toBe(true);
  });

  it('courses join by continuity, not by order: two independent rivers interleaved in level.rivers raise no false step; a fall joining nothing is reported', () => {
    const c = structuredClone(level);
    const flowing = c.rivers.filter((r) => r.flow > 0);
    // an independent side stream far to the east, split by its own 3 m fall, interleaved between the main river's reaches
    const pts = (z0: number, z1: number) => [z0, (z0 + z1) / 2, z1].map((z) => ({ x: -120, y: z }));
    const up: River = { points: pts(-40, -20), widths: [3, 3, 3], surfaceY: [12, 11.8, 11.6], flow: 0.5 };
    const down: River = { points: pts(-16, 4), widths: [3, 3, 3], surfaceY: [8.6, 8.4, 8.2], flow: 0.5 };
    c.rivers = [up, flowing[0], down, ...flowing.slice(1), ...c.rivers.filter((r) => !(r.flow > 0))];
    c.falls = [...(c.falls ?? []), { lip: { x: -120, y: 11.6, z: -20 }, foot: { x: -120, y: 8.6, z: -16 }, dir: { x: 0, z: 1 }, halfWidth: 1.5, drop: 3 }];
    expect(riverFallProblems(c)).toEqual([]);
    // the side stream's fall removed: its step (not the main river's) is reported
    const d = structuredClone(c);
    d.falls = d.falls!.slice(0, -1);
    const p = riverFallProblems(d);
    expect(p.length).toBe(1);
    expect(p[0]).toMatch(/step 3\.0 m at \(-120\.0, -20\.0\) with 0 matching falls/);
    // a stray fall
    const e = structuredClone(c);
    e.falls!.push({ lip: { x: 200, y: 5, z: 0 }, foot: { x: 200, y: 2, z: 4 }, dir: { x: 0, z: 1 }, halfWidth: 1, drop: 3 });
    expect(riverFallProblems(e).join('\n')).toMatch(/the fall at \(200\.0, 0\.0\) joins no two reaches/);
  });

  it('splitAtFalls: a gentle river stays one record; a 6 m step over 2 m becomes two reaches and one fall with trimmed caps', () => {
    const pts = [0, 10, 20, 22, 32, 42].map((z) => ({ x: 0, y: z }));
    const r: River = { points: pts, widths: pts.map(() => 6), surfaceY: [10, 9.8, 9.6, 3.6, 3.4, 3.2], flow: 1 };
    const s = splitAtFalls(r, 10);
    expect(s.reaches.length).toBe(2);
    expect(s.falls.length).toBe(1);
    expect(s.falls[0].drop).toBeCloseTo(6, 3);
    // the upper reach ends its half width before the lip; the lower starts at the foot
    const up = s.reaches[0];
    const lo = s.reaches[1];
    expect(up.points[up.points.length - 1].y).toBeCloseTo(17, 3);
    expect(lo.points[0].y).toBeCloseTo(22, 3);
    expect(splitAtFalls({ ...r, surfaceY: [10, 9.8, 9.6, 9.5, 9.3, 9.1] }, 10).reaches.length).toBe(1);
  });
});
