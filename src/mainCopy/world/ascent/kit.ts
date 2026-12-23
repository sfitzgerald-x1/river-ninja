// The ascent's building kit (World Art's vocabulary, docs/art/ascent-kit.md): stone stairs tread by tread, torii and
// the temple gate with their post colliders, palisade sections, crate stacks, timber platforms, walls, pillars,
// graves. Every piece is a recognisable thing with the collision of what is drawn.
import type { Solid, SolidMaterial } from '../../core/contract';
import { box3 } from '../../core/math';
import type { LevelBuilder, SolidOpts } from '../builder';
import { rectXZ, type RectXZ } from '../terrain';
import type { AscentPath } from './layout';

/** Stone stairs: one tread per ≤ 0.18 m of rise. */
export const STEP_RISE = 0.18;
/** A stair leg is any leg of a stairs path steeper than this (rise / run); flatter legs are ramps. */
export const STAIR_MIN_GRADE = Math.tan((5 * Math.PI) / 180);
/** Torii at scale 1 (World Art): post centres ± 2.09 m across, posts Ø 0.46 m, 4.76 m tall. */
export const TORII = { postX: 2.09, postD: 0.46, postH: 4.76 } as const;
/** The temple gate (decor pagoda tag 'temple-gate') at scale 1: four posts at x ± 3.45, z ± 1, Ø 0.85 m, 4.9 m tall. */
export const TEMPLE_GATE = { postX: 3.45, postZ: 1, postD: 0.85, postH: 4.9 } as const;

/**
 * The treads of a stairs path: on every leg steeper than STAIR_MIN_GRADE (axis-aligned by the layout's rule), one
 * 'temple-step' stone box per tread across the path's width, from below the terrain to the tread's top. The first
 * tread starts `rise` above the leg's foot, the last ends level with its head. Returns the tread count.
 */
export function stairs(b: LevelBuilder, p: AscentPath, group?: number): number {
  if (!p.stairs) return 0;
  let n = 0;
  for (let k = 1; k < p.points.length; k++) {
    const [ax, ay, az] = p.points[k - 1];
    const [bx, by, bz] = p.points[k];
    const len = Math.hypot(bx - ax, bz - az);
    const rise = by - ay;
    if (Math.abs(rise) / len <= STAIR_MIN_GRADE) continue;
    if (ax !== bx && az !== bz) throw new Error(`stairs ${p.id} leg ${k}: not axis-aligned`);
    const steps = Math.ceil(Math.abs(rise) / STEP_RISE);
    // stone stairs run 1 m wider than the walked band each side (the torii posts stand on them)
    const hw = p.width / 2 + 1;
    for (let i = 0; i < steps; i++) {
      // the tread spans the run where the ramp is between its own top and the one below (up the path's direction)
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const top = rise > 0 ? ay + rise * t1 : ay + rise * t0;
      const x0 = ax + (bx - ax) * t0;
      const x1 = ax + (bx - ax) * t1;
      const z0 = az + (bz - az) * t0;
      const z1 = az + (bz - az) * t1;
      const r = ax === bx ? rectXZ(ax - hw, z0, ax + hw, z1) : rectXZ(x0, az - hw, x1, az + hw);
      b.grounded(r, Math.round(top * 1000) / 1000, 'stone', { tag: 'temple-step', group });
      n++;
    }
  }
  return n;
}

/** Scale for a torii over a path `width` m wide (posts outside the walked band with 0.4 m to spare). */
export const toriiScale = (width: number): number => Math.max(1, Math.round(((width / 2 + 0.6 + TORII.postD / 2) / TORII.postX) * 100) / 100);

/** Every torii placed so far (x, z) — path torii keep clear of the arenas' own. Reset per build. */
export const TORII_PLACED: [number, number][] = [];

/** The sunken shrine's torii posts' collider height over the ground (m) where they are COLUMNS AT THE BASE (nothing to stand
 *  on: on the journey their 7.8 m tops were the launch from the approach onto the rim block and the gatehouse — the lead's
 *  ruling, the drawn torii unchanged). `RONIN_COLUMNS.on` is set per build: the journey's layout only (today's posts stand). */
export const RONIN_POST_H = 0.4;
export const RONIN_COLUMNS = { on: false };

/** A torii over the path at (x, z) facing along `yaw`: the decor plus its two round post colliders ('torii-post'). */
export function torii(b: LevelBuilder, x: number, z: number, yaw: number, scale: number, tag?: string): Solid[] {
  TORII_PLACED.push([x, z]);
  b.decorAt('torii', x, z, { yaw, scale, tag });
  const out: Solid[] = [];
  const cx = Math.cos(yaw);
  const cz = -Math.sin(yaw);
  for (const s of [-1, 1]) {
    const px = x + cx * s * TORII.postX * scale;
    const pz = z + cz * s * TORII.postX * scale;
    const r = (TORII.postD * scale) / 2;
    const rect = rectXZ(px - r, pz - r, px + r, pz + r);
    // the spectral torii of the sunken shrine has blue posts ('ronin-post'); on the journey their colliders are base columns
    const h = tag === 'ronin' && RONIN_COLUMNS.on ? RONIN_POST_H : TORII.postH * scale;
    out.push(b.grounded(rect, b.terrainRange(rect).max + h, 'wood', { tag: tag === 'ronin' ? 'ronin-post' : 'torii-post', shape: 'cylinder' }));
  }
  return out;
}

/** The temple gate (sanmon): decor pagoda tagged 'temple-gate' and its four round posts ('temple-gate-post'). */
export function templeGate(b: LevelBuilder, x: number, z: number, yaw: number, scale = 1): void {
  b.decorAt('pagoda', x, z, { yaw, scale, tag: 'temple-gate' });
  const cx = Math.cos(yaw);
  const cz = -Math.sin(yaw);
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  for (const s of [-1, 1])
    for (const f of [-1, 1]) {
      const px = x + (cx * s * TEMPLE_GATE.postX + fx * f * TEMPLE_GATE.postZ) * scale;
      const pz = z + (cz * s * TEMPLE_GATE.postX + fz * f * TEMPLE_GATE.postZ) * scale;
      const r = (TEMPLE_GATE.postD * scale) / 2;
      const rect = rectXZ(px - r, pz - r, px + r, pz + r);
      b.grounded(rect, b.terrainRange(rect).max + TEMPLE_GATE.postH * scale, 'wood', { tag: 'temple-gate-post', shape: 'cylinder' });
    }
}

/** A straight run of palisade (cut logs, 0.5 m thick) from a to b along one axis, in sections ≤ 6 m. */
export function palisade(b: LevelBuilder, x0: number, z0: number, x1: number, z1: number, height: number, group?: number): void {
  const alongX = z0 === z1;
  const lo = alongX ? Math.min(x0, x1) : Math.min(z0, z1);
  const hi = alongX ? Math.max(x0, x1) : Math.max(z0, z1);
  const n = Math.max(1, Math.ceil((hi - lo) / 6));
  for (let i = 0; i < n; i++) {
    const a = lo + ((hi - lo) * i) / n;
    const c = lo + ((hi - lo) * (i + 1)) / n;
    const r = alongX ? rectXZ(a, z0 - 0.25, c, z0 + 0.25) : rectXZ(x0 - 0.25, a, x0 + 0.25, c);
    b.grounded(r, b.terrainRange(r).max + height, 'wood', { tag: 'palisade', group });
  }
}

/** A stack of crates as one standing mass (tag 'crate'). */
export function crateStack(b: LevelBuilder, r: RectXZ, height: number, group?: number): Solid {
  return b.grounded(r, b.terrainRange(r).max + height, 'wood', { tag: 'crate', group });
}

/** A timber watch platform: four round posts and a deck (tag 'platform') `deck` m above the ground. */
export function platform(b: LevelBuilder, cx: number, cz: number, half: number, deck: number, group?: number, fixedTop?: number): Solid {
  const r = rectXZ(cx - half, cz - half, cx + half, cz + half);
  const top = fixedTop ?? b.terrainRange(r).max + deck; // (`fixedTop`: a deck pinned to a stated height)
  for (const [px, pz] of [
    [r.x0 + 0.25, r.z0 + 0.25],
    [r.x1 - 0.25, r.z0 + 0.25],
    [r.x0 + 0.25, r.z1 - 0.25],
    [r.x1 - 0.25, r.z1 - 0.25],
  ])
    b.grounded(rectXZ(px - 0.2, pz - 0.2, px + 0.2, pz + 0.2), top - 0.3, 'wood', { tag: 'pillar', shape: 'cylinder', group });
  return b.solid(box3(r.x0, top - 0.3, r.z0, r.x1, top, r.z1), 'wood', { tag: 'platform', group });
}

/** A wall standing on the ground to `height` above the highest ground under it. */
export function wall(b: LevelBuilder, r: RectXZ, height: number, material: SolidMaterial, opts: SolidOpts): Solid {
  return b.grounded(r, b.terrainRange(r).max + height, material, opts);
}

/** A square pillar (`half` m half-width) `height` m tall. */
export function pillar(b: LevelBuilder, cx: number, cz: number, half: number, height: number, material: SolidMaterial, opts: SolidOpts): Solid {
  const r = rectXZ(cx - half, cz - half, cx + half, cz + half);
  return b.grounded(r, b.terrainRange(r).max + height, material, opts);
}

/** A grave stele (0.8 wide × 1.5 tall × 0.58 deep), its face to ±z (`alongX`) or ±x. */
export function grave(b: LevelBuilder, cx: number, cz: number, alongX: boolean, group?: number): Solid {
  const r = alongX ? rectXZ(cx - 0.4, cz - 0.29, cx + 0.4, cz + 0.29) : rectXZ(cx - 0.29, cz - 0.4, cx + 0.29, cz + 0.4);
  return b.grounded(r, b.terrainRange(r).max + 1.5, 'stone', { tag: 'grave', group });
}
