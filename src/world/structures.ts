// Small parametric structures: houses with roofs, low walls, crates, axis-aligned bridges, cliff bands, wall-jump shafts.
import { box3 } from '../core/math';
import type { LevelBuilder } from './builder';
import { rectXZ, type RectXZ } from './terrain';

/** A side of an axis-aligned structure: the +X, −X, +Z or −Z face. (North = +Z; with +Y up, +X is WEST.) */
export type Side = '+x' | '-x' | '+z' | '-z';

export interface HouseOpts {
  cx: number;
  cz: number;
  w: number; // x size
  d: number; // z size
  /** Floor height (the flattened pad). Default: highest terrain under the footprint. */
  floorY?: number;
  wallH?: number;
  roofT?: number;
  overhang?: number;
  /** A deeper roof overhang on one side with a 'shadow' zone under it. */
  veranda?: Side;
  /**
   * A covered breezeway: the roof slab runs on over the gap on this side up to `to` (a neighbour's wall line, x or z),
   * with a 'shadow' zone under it — a level walk across to a taller neighbour whose eave is a ledge grab above.
   */
  breezeway?: { side: Side; to: number };
  /** Sides whose roof edge is flush with the wall (no overhang): a clean edge a climber can grab from below. */
  flush?: Side[];
  group?: number;
}

/** Plaster house body ('house') with a roof slab ('roof') on top. Returns the roof top height. */
export function house(b: LevelBuilder, o: HouseOpts): number {
  const wallH = o.wallH ?? 3;
  const roofT = o.roofT ?? 0.5;
  const oh = o.overhang ?? 0.6;
  const rect = rectXZ(o.cx - o.w / 2, o.cz - o.d / 2, o.cx + o.w / 2, o.cz + o.d / 2);
  const floor = o.floorY ?? b.terrainRange(rect).max;
  const top = floor + wallH;
  b.grounded(rect, top, 'plaster', { tag: 'house', climbable: false, group: o.group });
  const v = 1.8;
  const ex: Record<Side, number> = { '+z': oh, '-z': oh, '+x': oh, '-x': oh };
  if (o.veranda) ex[o.veranda] = v;
  for (const s of o.flush ?? []) ex[s] = 0;
  if (o.breezeway) {
    const s = o.breezeway.side;
    ex[s] = s === '+z' ? o.breezeway.to - rect.z1 : s === '-z' ? rect.z0 - o.breezeway.to : s === '+x' ? o.breezeway.to - rect.x1 : rect.x0 - o.breezeway.to;
  }
  b.solid(box3(rect.x0 - ex['-x'], top, rect.z0 - ex['-z'], rect.x1 + ex['+x'], top + roofT, rect.z1 + ex['+z']), 'roof', { tag: 'roof', group: o.group });
  if (o.veranda) {
    const s = o.veranda;
    const zr =
      s === '+z' ? rectXZ(rect.x0, rect.z1, rect.x1, rect.z1 + v) : s === '-z' ? rectXZ(rect.x0, rect.z0 - v, rect.x1, rect.z0) : s === '+x' ? rectXZ(rect.x1, rect.z0, rect.x1 + v, rect.z1) : rectXZ(rect.x0 - v, rect.z0, rect.x0, rect.z1);
    b.zone('shadow', box3(zr.x0, floor - 0.3, zr.z0, zr.x1, top, zr.z1), 'veranda');
  }
  if (o.breezeway) {
    const s = o.breezeway.side;
    const t = o.breezeway.to;
    const zr = s === '+z' ? rectXZ(rect.x0, rect.z1, rect.x1, t) : s === '-z' ? rectXZ(rect.x0, t, rect.x1, rect.z0) : s === '+x' ? rectXZ(rect.x1, rect.z0, t, rect.z1) : rectXZ(t, rect.z0, rect.x0, rect.z1);
    b.zone('shadow', box3(zr.x0, floor - 0.3, zr.z0, zr.x1, top, zr.z1), 'breezeway');
  }
  return top + roofT;
}

/** A low stone wall to vault (≤ 1.25 m above the ground). */
export function lowWall(b: LevelBuilder, rect: RectXZ, height = 1, group?: number): void {
  const { max } = b.terrainRange(rect);
  b.grounded(rect, max + height, 'stone', { tag: 'wall', group });
}

/** A wooden crate standing on the ground (or on `onY`). */
export function crate(b: LevelBuilder, cx: number, cz: number, size = 1.2, onY?: number): number {
  const rect = rectXZ(cx - size / 2, cz - size / 2, cx + size / 2, cz + size / 2);
  const base = onY ?? b.terrainRange(rect).max;
  if (onY === undefined) b.grounded(rect, base + size, 'wood', { tag: 'crate', climbable: true });
  else b.solid(box3(rect.x0, base, rect.z0, rect.x1, base + size, rect.z1), 'wood', { tag: 'crate', climbable: true });
  return base + size;
}

export interface BridgeOpts {
  /** Deck runs along this axis. */
  axis: 'x' | 'z';
  from: number;
  to: number;
  /** Centre on the other axis. */
  at: number;
  width?: number;
  /** Deck top height. */
  deckY: number;
  pillarEvery?: number;
  group?: number;
}

/** Wooden bridge: deck ('bridge'), two rails ('beam') and pillars ('pillar') down to the bed. */
export function bridge(b: LevelBuilder, o: BridgeOpts): void {
  const w = o.width ?? 3;
  const a0 = Math.min(o.from, o.to);
  const a1 = Math.max(o.from, o.to);
  const deckT = 0.4;
  const rect = (lo: number, hi: number, c0: number, c1: number) => (o.axis === 'x' ? rectXZ(lo, c0, hi, c1) : rectXZ(c0, lo, c1, hi));
  const d = rect(a0, a1, o.at - w / 2, o.at + w / 2);
  b.solid(box3(d.x0, o.deckY - deckT, d.z0, d.x1, o.deckY, d.z1), 'wood', { tag: 'bridge', group: o.group });
  for (const side of [-1, 1]) {
    const c0 = side < 0 ? o.at - w / 2 : o.at + w / 2 - 0.15;
    const r = rect(a0 + 1.5, a1 - 1.5, c0, c0 + 0.15);
    b.solid(box3(r.x0, o.deckY, r.z0, r.x1, o.deckY + 1, r.z1), 'wood', { tag: 'beam', group: o.group });
  }
  const every = o.pillarEvery ?? 5;
  const n = Math.max(1, Math.floor((a1 - a0) / every));
  for (let i = 1; i < n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    for (const side of [-1, 1]) {
      const c = o.at + side * (w / 2 - 0.4);
      const p = rect(a - 0.3, a + 0.3, c - 0.3, c + 0.3);
      if (b.terrainRange(p).max < o.deckY - deckT - 0.2) b.grounded(p, o.deckY - deckT, 'wood', { tag: 'pillar', group: o.group, shape: 'cylinder' });
    }
  }
}
