// Every rice paddy's water, dyke edge, stealth grass rows, and planted rice stay clear of every path's full drawn width
// plus 0.5 m of verge on seeds 1 to 3, while keeping stealth rows, water depth, and hiding cover intact.
import { describe, expect, it } from 'vitest';
import type { Level, River, Zone } from '../../core/contract';
type LevelPath = NonNullable<Level['paths']>[number];
import { PhysicsWorld, riverSample } from '../../core/physics';
import { paddies, plantRice } from '../../render/world/paddies';
import { buildJourney } from '../ascent/journey';
import { journeyOf } from '../relief';
import { ascentJourneyDraft } from '../relief.draft';

const VERGE = 0.5;
const EPS = 1e-6;

function segDist(ax: number, az: number, bx: number, bz: number, x: number, z: number): number {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
  return Math.hypot(x - (ax + t * dx), z - (az + t * dz));
}

function pathDist(path: LevelPath, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < path.points.length - 1; i++) {
    const a = path.points[i], b = path.points[i + 1];
    best = Math.min(best, segDist(a.x, a.z, b.x, b.z, x, z));
  }
  return best;
}

function rectDist(r: { x0: number; z0: number; x1: number; z1: number }, x: number, z: number): number {
  return Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
}

function checkPaddiesOffPaths(level: Level, rects: readonly { x0: number; z0: number; x1: number; z1: number }[]): string[] {
  const plots: River[] = [...paddies(level)];
  const zones: Zone[] = level.zones.filter((z) => z.kind === 'grass' && z.tag === 'paddy');
  const { stamps } = plantRice(level);
  const bad: string[] = [];

  for (const path of level.paths ?? []) {
    const half = path.width / 2;
    let minWater = Infinity, waterAt = '';
    let minEdge = Infinity, edgeAt = '';
    let minZone = Infinity, zoneAt = '';
    let minRice = Infinity, riceAt = '';

    for (let i = 0; i < path.points.length - 1; i++) {
      const a = path.points[i], b = path.points[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps, px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t;
        for (const r of plots) {
          const hit = riverSample(r, px, pz);
          if (!hit) continue;
          const gap = hit.dist - hit.halfWidth - half;
          if (gap < minWater) { minWater = gap; waterAt = `(${px.toFixed(1)}, ${pz.toFixed(1)})`; }
        }
        for (const rect of rects) {
          const gap = rectDist(rect, px, pz) - half;
          if (gap < minEdge) { minEdge = gap; edgeAt = `(${px.toFixed(1)}, ${pz.toFixed(1)})`; }
        }
        for (const z of zones) {
          const gap = rectDist({ x0: z.box.min.x, z0: z.box.min.z, x1: z.box.max.x, z1: z.box.max.z }, px, pz) - half;
          if (gap < minZone) { minZone = gap; zoneAt = `(${px.toFixed(1)}, ${pz.toFixed(1)})`; }
        }
      }
    }
    for (const m of stamps) {
      const rx = m.elements[12], rz = m.elements[14];
      const gap = pathDist(path, rx, rz) - half;
      if (gap < minRice) { minRice = gap; riceAt = `(${rx.toFixed(1)}, ${rz.toFixed(1)})`; }
    }
    if (minWater < VERGE - EPS) bad.push(`${path.id}: water gap ${minWater.toFixed(2)} m at ${waterAt}`);
    if (minEdge < VERGE - EPS) bad.push(`${path.id}: dyke edge gap ${minEdge.toFixed(2)} m at ${edgeAt}`);
    if (minZone < VERGE - EPS) bad.push(`${path.id}: grass zone gap ${minZone.toFixed(2)} m at ${zoneAt}`);
    if (minRice < VERGE - EPS) bad.push(`${path.id}: rice plant gap ${minRice.toFixed(2)} m at ${riceAt}`);
  }
  return bad;
}

describe('rice paddies stay clear of every path (seeds 1 to 3)', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: every paddy water, dyke edge, grass zone and rice stalk clears every path by >= ${VERGE} m; stealth rows and water depth stay intact`, () => {
      const L = buildJourney(seed);
      const plots = [...paddies(L)];
      const zones = L.zones.filter((z) => z.kind === 'grass' && z.tag === 'paddy');
      expect(plots.length).toBe(3);
      expect(zones.length).toBe(28); // 10 + 10 + 8 stealth rows

      // Surviving paddy rects (matching the 3 plots that remain after townRoad takes terrace 4)
      const JF = journeyOf(ascentJourneyDraft())!;
      const rects = JF.paddies.filter((p) => p.rect.x0 >= -16).map((p) => p.rect);

      expect(checkPaddiesOffPaths(L, rects)).toEqual([]);

      // Control: the old un-trimmed z0 = 90 corner on terrace 3 fails loudly on town-road
      if (seed === 1) {
        const oldRects = rects.map((r) => (r.x0 === -16 && r.x1 === -8 ? { ...r, z0: 90 } : r));
        const caught = checkPaddiesOffPaths(L, oldRects);
        expect(caught.some((m) => m.includes('town-road') && m.includes('dyke edge'))).toBe(true);
      }

      // Stealth hiding & water depth remain intact on all 3 terraces
      const ph = new PhysicsWorld(L);
      for (const p of JF.paddies.filter((q) => q.rect.x0 >= -16)) {
        const cx = (p.rect.x0 + p.rect.x1) / 2, cz = (p.rect.z0 + p.rect.z1) / 2;
        const w = ph.waterAt(cx, cz);
        expect(w?.surfaceY, `paddy (${cx}, ${cz})`).toBeCloseTo(p.surfaceY, 2);
        expect(w!.depth, `paddy depth (${cx}, ${cz})`).toBeGreaterThanOrEqual(0.1);
        expect(w!.depth, `paddy depth (${cx}, ${cz})`).toBeLessThanOrEqual(0.2);
        const rows = zones.filter((z) => z.box.min.x >= p.rect.x0 && z.box.max.x <= p.rect.x1);
        expect(rows.length).toBeGreaterThanOrEqual(8);
      }
    }, 120_000);
  }
});
