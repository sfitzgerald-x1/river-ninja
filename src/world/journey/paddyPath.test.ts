// Every rice paddy's water, dyke edge, stealth grass rows, and planted rice stay clear of every path's full drawn width:
// >= 1.5 m of green verge along `town-road` and >= 0.5 m along every other path, on seeds 1 to 3, with all three paddy
// terraces kept at their full original shape (z 90..116, 30 stealth rows, 0.15 m water depth) and nothing standing in the bent road.
import { describe, expect, it } from 'vitest';
import type { Level, River, Zone } from '../../core/contract';
import { PhysicsWorld, riverSample } from '../../core/physics';
import { paddies, plantRice } from '../../render/world/paddies';
import { buildJourney } from '../ascent/journey';
import { journeyOf } from '../relief';
import { ascentJourneyDraft } from '../relief.draft';
import { TOWN_ROAD_ID } from './summerRoad';

type LevelPath = NonNullable<Level['paths']>[number];

const TOWN_VERGE = 1.5;
const OTHER_VERGE = 0.5;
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
    const verge = path.id === TOWN_ROAD_ID ? TOWN_VERGE : OTHER_VERGE;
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
    if (minWater < verge - EPS) bad.push(`${path.id}: water gap ${minWater.toFixed(2)} m at ${waterAt} (< ${verge} m)`);
    if (minEdge < verge - EPS) bad.push(`${path.id}: dyke edge gap ${minEdge.toFixed(2)} m at ${edgeAt} (< ${verge} m)`);
    if (minZone < verge - EPS) bad.push(`${path.id}: grass zone gap ${minZone.toFixed(2)} m at ${zoneAt} (< ${verge} m)`);
    if (minRice < verge - EPS) bad.push(`${path.id}: rice plant gap ${minRice.toFixed(2)} m at ${riceAt} (< ${verge} m)`);
  }
  return bad;
}

describe('rice paddies stay clear of every path (seeds 1 to 3)', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: town-road clears every paddy by >= ${TOWN_VERGE} m (other paths >= ${OTHER_VERGE} m); full paddy shape, stealth rows, water depth and road clearance stay intact`, () => {
      const L = buildJourney(seed);
      const plots = [...paddies(L)];
      const zones = L.zones.filter((z) => z.kind === 'grass' && z.tag === 'paddy');
      expect(plots.length).toBe(3);
      expect(zones.length).toBe(30); // all three terraces back at full z 90..116 (10 + 10 + 10 rows)

      const JF = journeyOf(ascentJourneyDraft())!;
      const rects = JF.paddies.filter((p) => p.rect.x0 >= -16).map((p) => p.rect);
      expect(checkPaddiesOffPaths(L, rects)).toEqual([]);

      // Control: the old town-road corner (-16.6, 91.2) -> (-13.1, 89.2) fails loudly
      if (seed === 1) {
        const road = L.paths!.find((p) => p.id === TOWN_ROAD_ID)!;
        const oldRoad: LevelPath = {
          ...road,
          points: [{ x: -17.9, y: 21.1, z: 92.7 }, { x: -16.6, y: 21.8, z: 91.2 }, { x: -14.9, y: 22.1, z: 90.1 }, { x: -13.1, y: 22.1, z: 89.2 }],
        };
        const caught = checkPaddiesOffPaths({ ...L, paths: [oldRoad] }, rects);
        expect(caught.some((m) => m.includes('town-road') && m.includes('water gap'))).toBe(true);
        expect(caught.some((m) => m.includes('town-road') && m.includes('dyke edge'))).toBe(true);
      }

      // Nothing solid stands inside the bent section of town-road (full width 3.6 m, ground-level solids only)
      const road = L.paths!.find((p) => p.id === TOWN_ROAD_ID)!;
      const half = road.width / 2;
      const bendSolids = L.solids.filter((s) => s.box.max.x >= -26 && s.box.min.x <= 18 && s.box.max.z >= 83 && s.box.min.z <= 106 && s.box.min.y < 26);
      const blocked: string[] = [];
      for (const s of bendSolids) {
        const sr = { x0: s.box.min.x, z0: s.box.min.z, x1: s.box.max.x, z1: s.box.max.z };
        const minClear = s.tag === 'town-wall' ? 0.25 : 0;
        for (const p of road.points) {
          if (p.x < sr.x0 - 5 || p.x > sr.x1 + 5 || p.z < sr.z0 - 5 || p.z > sr.z1 + 5) continue;
          const d = rectDist(sr, p.x, p.z) - half;
          if (d < minClear - EPS) blocked.push(`solid #${s.id} ${s.tag} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}): gap ${d.toFixed(2)} m`);
        }
      }
      expect(blocked).toEqual([]);

      // Stealth hiding & water depth remain intact on all 3 terraces
      const ph = new PhysicsWorld(L);
      for (const p of JF.paddies.filter((q) => q.rect.x0 >= -16)) {
        const cx = (p.rect.x0 + p.rect.x1) / 2, cz = (p.rect.z0 + p.rect.z1) / 2;
        const w = ph.waterAt(cx, cz);
        expect(w?.surfaceY, `paddy (${cx}, ${cz})`).toBeCloseTo(p.surfaceY, 2);
        expect(w!.depth, `paddy depth (${cx}, ${cz})`).toBeGreaterThanOrEqual(0.1);
        expect(w!.depth, `paddy depth (${cx}, ${cz})`).toBeLessThanOrEqual(0.2);
        const rows = zones.filter((z) => z.box.min.x >= p.rect.x0 && z.box.max.x <= p.rect.x1);
        expect(rows.length).toBe(10);
      }
    }, 120_000);
  }
});
