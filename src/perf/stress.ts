// Synthetic foliage load for the benchmark, ahead of the real dense-foliage pass reaching the ascent: undergrowth on a
// 2 m grid within `reach` m of the route, tapered like the terrain coder's pass (two items per cell within `near` m of the
// path, one further out), bamboo canes in noise-chosen thickets (≥ 1.8 m apart), nothing on the path itself, in water,
// on steep slopes, inside forts or on solids. Decor only (no colliders): it loads the RENDERER (instancing, culling,
// shadow casters, cane bending), not physics or AI. Pure apart from the PhysicsWorld it samples.
import type { Decor, Level } from '../core/contract';
import { Rng } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import type { RailPoint } from './route';

export interface StressOptions {
  /** multiplies the per-cell item count (the FOLIAGE.density knob) */
  density?: number;
  near?: number;
  reach?: number;
  /** open lane each side of the route centre line (m) */
  lane?: number;
  /** fraction of cells beyond the lane that are bamboo thicket */
  bamboo?: number;
  seed?: number;
}

/** Distance from (x, z) to the polyline. */
function lineDist(pts: readonly RailPoint[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d < best) best = d;
  }
  return best;
}

/** Smooth-ish value noise in 0..1 (thicket patches ~20 m across). */
function patch(x: number, z: number, seed: number): number {
  const s = Math.sin(x * 0.11 + seed) * Math.cos(z * 0.13 - seed * 0.7) + Math.sin((x + z) * 0.05 + seed * 1.3) * 0.6;
  return (s / 1.6 + 1) / 2;
}

export function stressFoliage(level: Level, physics: PhysicsWorld, route: readonly RailPoint[], o: StressOptions = {}): { added: number; byKind: Record<string, number> } {
  const density = o.density ?? 1;
  const near = o.near ?? 12;
  const reach = o.reach ?? 30;
  const lane = o.lane ?? 3;
  const bambooFrac = o.bamboo ?? 0.3;
  const rng = new Rng(o.seed ?? 7);
  const cs = 2;
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const p of route) {
    x0 = Math.min(x0, p.x - reach);
    z0 = Math.min(z0, p.z - reach);
    x1 = Math.max(x1, p.x + reach);
    z1 = Math.max(z1, p.z + reach);
  }
  const forts = level.forts.map((f) => f.courtyard);
  const canes: { x: number; z: number }[] = [];
  const caneHash = new Map<number, number[]>();
  const hk = (x: number, z: number) => Math.floor(x / 2) * 100000 + Math.floor(z / 2);
  const byKind: Record<string, number> = {};
  let id = level.decor.reduce((m, d) => Math.max(m, d.id), 0) + 1;
  const add = (kind: Decor['kind'], x: number, z: number, y: number, tag?: string) => {
    level.decor.push({ id: id++, kind, pos: { x, y, z }, yaw: rng.range(0, Math.PI * 2), scale: rng.range(0.85, 1.25), seed: rng.int(0, 1e6), ...(tag ? { tag } : {}) });
    const k = kind + (tag ? `:${tag}` : '');
    byKind[k] = (byKind[k] ?? 0) + 1;
  };
  const before = level.decor.length;
  for (let z = z0; z < z1; z += cs)
    for (let x = x0; x < x1; x += cs) {
      const cx = x + cs / 2;
      const cz = z + cs / 2;
      const d = lineDist(route, cx, cz);
      if (d > reach || d < lane) continue;
      if (forts.some((b) => cx >= b.min.x - 2 && cx <= b.max.x + 2 && cz >= b.min.z - 2 && cz <= b.max.z + 2)) continue;
      if (physics.waterAt(cx, cz)) continue;
      const tH = physics.terrainHeight(cx, cz);
      const g = physics.groundHeight(cx, cz, tH + 0.5);
      if (g.solid) continue;
      const n = physics.terrain.normal(cx, cz);
      if (n.y < Math.cos((42 * Math.PI) / 180)) continue;
      if (d > lane + 2 && n.y > Math.cos((25 * Math.PI) / 180) && patch(cx, cz, o.seed ?? 7) > 1 - bambooFrac) {
        const px = cx + rng.range(-0.1, 0.1);
        const pz = cz + rng.range(-0.1, 0.1);
        let ok = true;
        for (let dx = -1; dx <= 1 && ok; dx++)
          for (let dz = -1; dz <= 1 && ok; dz++)
            for (const i of caneHash.get(hk(px + dx * 2, pz + dz * 2)) ?? []) if (Math.hypot(canes[i].x - px, canes[i].z - pz) < 1.8) ok = false;
        if (ok) {
          caneHash.set(hk(px, pz), [...(caneHash.get(hk(px, pz)) ?? []), canes.length]);
          canes.push({ x: px, z: pz });
          add('bamboo', px, pz, physics.terrainHeight(px, pz), 'cane');
          continue;
        }
      }
      const want = Math.max(1, Math.round((d <= near ? 2 : 1) * density));
      const tags = ['grass', 'fern', 'shrub'];
      for (let k = 0; k < want; k++) {
        const tag = tags[rng.int(0, 2)];
        const px = cx + (k === 0 ? -0.5 : 0.5) + rng.range(-0.3, 0.3);
        const pz = cz + rng.range(-0.6, 0.6);
        add('grass', px, pz, physics.terrainHeight(px, pz), tag === 'grass' ? undefined : tag);
      }
    }
  return { added: level.decor.length - before, byKind };
}
