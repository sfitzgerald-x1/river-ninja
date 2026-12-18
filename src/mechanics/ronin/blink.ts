// BLINK: the validity rules and searches behind a boss's teleports (the Hollow Ronin's evades and step-strikes, the
// Shogun's shadow step). A body may appear at a point only if it stands there (support under the centre, a walkable
// slope), fits (no solid, no living body), is safe (no hazard, deep water, kill volume or enemy-burning fire), is inside
// its arena and on its side of a closed gate. Shared by src/mechanics/ronin and src/mechanics/boss/master.
import type { Actor, Fort, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { distXZ, forwardFromYaw } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { hazardAt } from '../enemies';
import { playerView } from '../phantom/appear';
import { fireField } from '../shared/fire';
import { inPlayerView } from '../shared/perception';

const WALK_NORMAL_Y = Math.cos((50 * Math.PI) / 180);

/** What a blink search needs to know about the body that blinks. */
export interface Blinker {
  readonly self: Actor;
  readonly pos: Vec3;
  readonly yaw: number;
  readonly radius: number;
  readonly height: number;
  /** Chest height above the feet (lines of sight are drawn chest to chest). */
  readonly chest: number;
  inArena(p: Vec3): boolean;
  /** Is `p` on the same side of a CLOSED gate as the body is now (always true with no closed gate)? */
  sameSide(p: Vec3): boolean;
}

/**
 * Which side of a fort's gate plane `p` is on (true = the courtyard side), or null when the gate is open / absent. The
 * gate's thin dimension gives the plane; the courtyard centre gives "inside".
 */
export function gateSideOf(fort: Fort | null, gateClosed: boolean, p: Vec3): boolean | null {
  if (!fort || !gateClosed || !fort.gate) return null;
  const g = fort.gate;
  const c = fort.courtyard;
  const axis: 'x' | 'z' = g.max.z - g.min.z < g.max.x - g.min.x ? 'z' : 'x';
  const mid = (g.min[axis] + g.max[axis]) / 2;
  const inner = (c.min[axis] + c.max[axis]) / 2;
  return (p[axis] - mid) * (inner - mid) >= 0;
}

export function groundAt(ctx: SimContext, x: number, z: number, fromY: number): Vec3 | null {
  const g = ctx.physics.groundHeight(x, z, fromY);
  return Number.isFinite(g.y) ? { x, y: g.y + 0.001, z } : null;
}

/** Can `b` stand at `p` (feet)? `ignore`: a body that may overlap (the target of a portal is checked separately). */
export function blinkSpotOk(ctx: SimContext, b: Blinker, p: Vec3, ignore?: Actor): boolean {
  const R = b.radius;
  const lb = ctx.level.bounds;
  if (p.x - R < lb.min.x || p.x + R > lb.max.x || p.z - R < lb.min.z || p.z + R > lb.max.z) return false;
  if (!b.inArena(p)) return false;
  const g = ctx.physics.groundHeight(p.x, p.z, p.y + 0.2);
  if (!Number.isFinite(g.y) || p.y - g.y > 0.15 || p.y < g.y - 0.05) return false;
  for (const [sx, sz] of [
    [-R, -R],
    [R, -R],
    [-R, R],
    [R, R],
  ]) {
    if (Math.abs(ctx.physics.groundHeight(p.x + sx, p.z + sz, p.y + 0.2).y - g.y) > 0.3) return false;
  }
  if (!g.solid && ctx.physics.terrain.normal(p.x, p.z).y < WALK_NORMAL_Y) return false;
  const box = bodyBox({ pos: { x: p.x, y: p.y + 0.03, z: p.z }, radius: R, height: b.height - 0.05 });
  if (!ctx.physics.isFree(box)) return false;
  if (hazardAt(ctx.physics, p) || ctx.physics.inZone(box, 'killVolume') || ctx.physics.inZone(box, 'deepWater')) return false;
  if (fireField(ctx.physics).burns(ctx, p, 'enemy')) return false;
  if (!b.sameSide(p)) return false;
  for (const a of ctx.actors) {
    if (a === b.self || a === ignore || !a.alive()) continue;
    const ab = a.bounds();
    if (ab.max.y <= p.y || ab.min.y >= p.y + b.height) continue;
    if (distXZ(a.pos, p) < R + (ab.max.x - ab.min.x) / 2 + 0.15) return false;
  }
  return true;
}

/**
 * An evade point: `radii` × 16 bearings starting AWAY from `from` and alternating sides; the first valid one wins
 * (deterministic). Never through a wall (a clear line at waist height from where it stands); out of `avoid` (a burst)
 * when given. Every candidate is pushed to `out` (debug) when given.
 */
export function findEvadePoint(ctx: SimContext, b: Blinker, from: Vec3, radii: readonly number[], avoid?: { at: Vec3; radius: number }, out?: { pos: Vec3; ok: boolean }[]): Vec3 | null {
  let ax = b.pos.x - from.x;
  let az = b.pos.z - from.z;
  if (Math.hypot(ax, az) < 1e-3) {
    const f = forwardFromYaw(b.yaw + Math.PI);
    ax = f.x;
    az = f.z;
  }
  const base = Math.atan2(ax, az);
  for (let i = 0; i < 16; i++) {
    const a = base + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 8;
    for (const r of radii) {
      const g = groundAt(ctx, b.pos.x + Math.sin(a) * r, b.pos.z + Math.cos(a) * r, b.pos.y + 3);
      if (!g) continue;
      const ok =
        blinkSpotOk(ctx, b, g) &&
        (!avoid || distXZ(g, avoid.at) >= avoid.radius + b.radius + 0.3) &&
        ctx.physics.lineOfSight({ x: b.pos.x, y: b.pos.y + 1.0, z: b.pos.z }, { x: g.x, y: g.y + 1.0, z: g.z });
      out?.push({ pos: g, ok });
      if (ok) return g;
    }
  }
  return null;
}

export interface PortalPass {
  radii: readonly number[];
  /** Lowest / highest allowed (portal feet − target feet). */
  below: number;
  above: number;
}
export interface PortalSearch {
  /** Distances from the target (the cut must reach). */
  radii: readonly number[];
  /** Explicit passes (radii + height band each), tried in order; when given, `bands` is ignored. */
  passes?: readonly PortalPass[];
  /** Points already taken (feint portals) and the spacing to keep from them. */
  exclude?: Vec3[];
  spacing?: number;
  /** Height bands tried in order, as the lowest allowed (portal feet − target feet): e.g. [-1, -2.6] = the target's level
   *  first, then below a perched target (a rising cut). */
  bands: readonly number[];
}
export interface PortalRejects {
  ground: number;
  spot: number;
  line: number;
}

/**
 * A portal around `target`: radii × 16 bearings starting straight behind the player's view; out of the camera's view
 * first (`preferHidden`), else the first valid in view. Valid spot + a clear line chest to chest.
 */
export function findPortal(ctx: SimContext, b: Blinker, target: Vec3, preferHidden: boolean, s: PortalSearch, rejects?: PortalRejects): Vec3 | null {
  const passes: readonly PortalPass[] = s.passes ?? s.bands.map((below) => ({ radii: s.radii, below, above: 1.0 }));
  for (const pass of passes) {
    const hit = findPortalBand(ctx, b, target, preferHidden, s, pass, rejects);
    if (hit) return hit;
  }
  return null;
}

/** Every valid portal point of one pass (for a feint's comparable triple): position, bearing from the target, distance. */
export function portalCandidates(ctx: SimContext, b: Blinker, target: Vec3, pass: PortalPass, minGap: number): { pos: Vec3; angle: number; dist: number }[] {
  const out: { pos: Vec3; angle: number; dist: number }[] = [];
  const p = ctx.player;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    for (const r of pass.radii) {
      const g = groundAt(ctx, target.x + Math.sin(a) * r, target.z + Math.cos(a) * r, target.y + 1.5);
      if (!g || g.y - target.y > pass.above || g.y - target.y < pass.below) continue;
      if (p && distXZ(g, p.pos) < minGap) continue;
      if (!blinkSpotOk(ctx, b, g, p ?? undefined)) continue;
      if (!ctx.physics.lineOfSight({ x: g.x, y: g.y + b.chest, z: g.z }, { x: target.x, y: target.y + b.chest, z: target.z })) continue;
      out.push({ pos: g, angle: a, dist: r });
    }
  }
  return out;
}

function findPortalBand(ctx: SimContext, b: Blinker, target: Vec3, preferHidden: boolean, s: PortalSearch, pass: PortalPass, rejects?: PortalRejects): Vec3 | null {
  const p = ctx.player;
  const view = p ? playerView(p) : { yaw: 0 };
  let fallback: Vec3 | null = null;
  if (rejects) {
    rejects.ground = 0;
    rejects.spot = 0;
    rejects.line = 0;
  }
  for (let i = 0; i < 16; i++) {
    const a = view.yaw + Math.PI + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 8;
    for (const r of pass.radii) {
      const g = groundAt(ctx, target.x + Math.sin(a) * r, target.z + Math.cos(a) * r, target.y + 1.5);
      if (!g || g.y - target.y > pass.above || g.y - target.y < pass.below) {
        if (rejects) rejects.ground++;
        continue;
      }
      if (s.exclude?.some((q) => distXZ(q, g) < (s.spacing ?? 0))) continue;
      if (!blinkSpotOk(ctx, b, g, p ?? undefined)) {
        if (rejects) rejects.spot++;
        continue;
      }
      if (!ctx.physics.lineOfSight({ x: g.x, y: g.y + b.chest, z: g.z }, { x: target.x, y: target.y + b.chest, z: target.z })) {
        if (rejects) rejects.line++;
        continue;
      }
      const hidden = !p || !inPlayerView(ctx, p, { x: g.x, y: g.y + b.chest, z: g.z }, 60);
      if (hidden || !preferHidden) return g;
      fallback ??= g;
    }
  }
  return fallback;
}
