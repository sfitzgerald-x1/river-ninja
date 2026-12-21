// THE HUNT (the hunters' forest; the user 2026-12-21: "Build it as drawn"): ground where dispersed hidden white assassins
// hunt the player BY EAR. One controller per Hunt; its members are the ambush-marked phantom spawns naming its id.
//
// This file holds the hunt's pure rules — its tuning, its ground (the bounds polygon, the on-trail grid), the player's
// pace and the notice radius — and the contract's types as a LOCAL COPY until the captain's core PR lands them
// (`Level.hunts`, `SpawnPoint.ambush.hunt`, `GameEvents.hunt`, `CharacterView.shadow`; the Mechanics Lead's accepted
// text, with the boss coder's seven corrections). Read through `huntsOf` / `huntOfSpawn` so the switch to the contract's
// own fields is one edit here.
import type { Actor, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { stealthOf } from '../shared/perception';
import { MOVE } from '../shared/tuning';

/** (contract, local copy) A hunt's ground and its marks. */
export interface Hunt {
  id: number;
  /** The hunt's ground: a closed XZ polygon (≥ 3 points, either winding). */
  bounds: { x: number; z: number }[];
  /** `LevelPath.id`s of its trails. */
  trails: string[];
  /** Half-width of "on a trail", metres. Absent = 2.5. */
  trailHalf?: number;
  /** Trail clearings (junctions, dead ends): inside one he is on a trail. */
  clearings?: { pos: Vec3; radius: number }[];
  /** Lit rests the hunt does not enter. */
  glades?: { pos: Vec3; radius: number }[];
}

/** The hunt's tuning (the Lead's numbers; the contract states only the rules). */
export const HUNT = {
  /** NOTICE BY EAR (m from the hunter's post, in plan), by the player's pace, on a trail / off the trails. Sneaking is
   *  heard only from the hunter's FRONT half (its facing ± 90°); standing still is not heard. */
  notice: {
    trail: { walk: 9, run: 11, sprint: 14 },
    off: { walk: 12, run: 14, sprint: 16 },
    sneak: 3,
    frontHalfDeg: 90,
  },
  /** speeds (m/s) below which he counts as standing still, and the pace bands' upper edges (the player's own speeds) */
  standBelow: 0.5,
  walkUpTo: MOVE.walkSpeed + 0.25,
  runUpTo: MOVE.runSpeed + 0.25,
  trailHalf: 2.5,
  /** THE CALL: the nearest sleeping hunter within this of him (m), preferring one within ± callAheadDeg of his heading */
  callRadius: 30,
  callAheadDeg: 60,
  /** at most this many STRIKERS at once */
  strikers: 3,
  /** SHADOWS: paced this far from him (m); at most drawnShadows drawn, the rest wait hidden at their posts, awake */
  shadowBand: [10, 16] as const,
  drawnShadows: 4,
  /** THE END: his bounds' centre outside the hunt's bounds this long (s) */
  endOutside: 1,
  /** the on-trail grid's cell (m) */
  cell: 1,
} as const;

/** The hunts of a level (the contract's `Level.hunts`; read through a cast until it lands). */
export function huntsOf(level: Level): readonly Hunt[] {
  return ((level as { hunts?: Hunt[] }).hunts ?? []) as readonly Hunt[];
}
/** The hunt id an ambush spawn names (the contract's `ambush.hunt`), or null. */
export function huntOfSpawn(ambush: unknown): number | null {
  const h = (ambush as { hunt?: unknown } | null | undefined)?.hunt;
  return typeof h === 'number' ? h : null;
}

/** Is (x, z) inside the closed polygon `poly` (either winding; on an edge counts as inside)? Even-odd rule. */
export function insidePolygon(poly: readonly { x: number; z: number }[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    // on the edge a–b?
    const ex = b.x - a.x, ez = b.z - a.z;
    const len2 = ex * ex + ez * ez;
    if (len2 > 0) {
      const t = ((x - a.x) * ex + (z - a.z) * ez) / len2;
      if (t >= 0 && t <= 1) {
        const px = a.x + t * ex - x, pz = a.z + t * ez - z;
        if (px * px + pz * pz < 1e-12) return true;
      }
    }
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Distance in plan from (x, z) to the segment a–b. */
function segDist(x: number, z: number, a: Vec3, b: Vec3): number {
  const ex = b.x - a.x, ez = b.z - a.z;
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / len2)) : 0;
  return Math.hypot(a.x + t * ex - x, a.z + t * ez - z);
}

/**
 * "ON A TRAIL": within `trailHalf` of a named path's line, or inside a clearing. Precomputed once per hunt as a 1 m
 * grid over the bounds' box (a cell's CENTRE decides it), so the per-step test is one lookup.
 */
export class TrailGrid {
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly bits: Uint8Array;
  constructor(level: Level, hunt: Hunt, cell: number = HUNT.cell) {
    const xs = hunt.bounds.map((p) => p.x), zs = hunt.bounds.map((p) => p.z);
    this.x0 = Math.floor(Math.min(...xs));
    this.z0 = Math.floor(Math.min(...zs));
    this.nx = Math.ceil(Math.max(...xs) - this.x0) + 1;
    this.nz = Math.ceil(Math.max(...zs) - this.z0) + 1;
    this.cell = cell;
    this.bits = new Uint8Array(this.nx * this.nz);
    const half = hunt.trailHalf ?? HUNT.trailHalf;
    const paths = (level.paths ?? []).filter((p) => hunt.trails.includes(p.id));
    const clear = hunt.clearings ?? [];
    for (let i = 0; i < this.nx; i++)
      for (let j = 0; j < this.nz; j++) {
        const x = this.x0 + (i + 0.5) * cell, z = this.z0 + (j + 0.5) * cell;
        let on = clear.some((c) => Math.hypot(x - c.pos.x, z - c.pos.z) <= c.radius);
        for (const p of paths) {
          if (on) break;
          for (let k = 1; k < p.points.length && !on; k++) on = segDist(x, z, p.points[k - 1], p.points[k]) <= half;
        }
        this.bits[i * this.nz + j] = on ? 1 : 0;
      }
  }
  private readonly cell: number;
  /** Is (x, z) on a trail? Outside the grid: off the trails. */
  on(x: number, z: number): boolean {
    const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return false;
    return this.bits[i * this.nz + j] === 1;
  }
}

export type Pace = 'still' | 'sneak' | 'walk' | 'run' | 'sprint';
/** His pace from his horizontal speed and whether he sneaks (the player's own bands: walk ≤ walkSpeed, run ≤ runSpeed). */
export function paceOf(speed: number, sneaking: boolean): Pace {
  if (speed < HUNT.standBelow) return 'still';
  if (sneaking) return 'sneak';
  if (speed <= HUNT.walkUpTo) return 'walk';
  if (speed <= HUNT.runUpTo) return 'run';
  return 'sprint';
}
/** A player's pace now (velocity in plan; the stealth profile's `sneaking`). */
export function paceOfPlayer(p: Actor): Pace {
  return paceOf(Math.hypot(p.vel.x, p.vel.z), !!stealthOf(p).sneaking);
}

/**
 * NOTICE BY EAR: does a sleeping hunter at `post` facing `yaw` hear him at `at` moving at `pace`? By pace and by
 * on / off a trail (any direction, no cone, no line); sneaking only within `sneak` and only from its front half;
 * standing still never.
 */
export function hears(post: Vec3, yaw: number, at: Vec3, pace: Pace, onTrail: boolean): boolean {
  if (pace === 'still') return false;
  const dx = at.x - post.x, dz = at.z - post.z;
  const d = Math.hypot(dx, dz);
  if (pace === 'sneak') {
    if (d > HUNT.notice.sneak) return false;
    if (d < 1e-6) return true;
    // the front half: the angle between its facing (yaw 0 faces +Z) and the bearing to him ≤ 90°
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    return (dx * fx + dz * fz) / d >= Math.cos((HUNT.notice.frontHalfDeg * Math.PI) / 180) - 1e-9;
  }
  const r = (onTrail ? HUNT.notice.trail : HUNT.notice.off)[pace];
  return d <= r;
}
