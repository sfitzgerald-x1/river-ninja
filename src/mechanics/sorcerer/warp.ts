// SHARED WARP (the user: both the sorcerer and the Sorceress warp after the first hit from shuriken or sword; 2 blows in their 1.9 s opening).
// Used by both SorcererActor and SorceressActor so their vanish, arrival, placement and timing stay one rule.
import type { SimContext } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Rng, Vec3 } from '../../core/math';
import { distXZ, forwardFromYaw } from '../../core/math';
import { bodyBox } from '../../core/physics';
import type { Ground } from './flight';
import { CLOSE, wholeOnScreen } from './spells';

/** Shared warp constants (the Mechanics Lead's unified rules). */
export const WARP = {
  far: 7, // m target distance from where they stood
  near: 4, // m least distance from where they stood
  most: 10, // m farthest distance from where they stood
  gone: 0.35, // s total vanish + appear (0.175 s each); invulnerable throughout
  fromPlayer: 4, // m least distance from the player on arrival
  afterCharge: 0.5, // s at least after the FIRST arrival in a charge before it releases
  afterChargeLater: 0.25, // s at least after any LATER arrival in the same charge (prevents 0.3 s throw spam stalling)
  openingBlows: 2 as number, // blows that land in the 1.9 s opening before warping
} as const;

export interface WarpState {
  t: number;
  from: Vec3;
  to: Vec3;
  appeared: boolean;
  hider: boolean;
}

export interface WarpSpotOpts {
  /** Current caster position */
  pos: Vec3;
  /** Player position */
  player: Vec3;
  /** Hover height above floor */
  height: number;
  /** Valid ground checker */
  ground: Ground;
  /** Floor height at (x, z) */
  floor: (ctx: SimContext, x: number, z: number) => number;
  /** Clear line of sight from hover spot (x, z) to player */
  sees: (ctx: SimContext, x: number, z: number, P: Vec3) => boolean;
  /** Optional extra ground-edge check (e.g. Sorceress 1.5 m inside duel ground) */
  inside?: (x: number, z: number) => boolean;
  /** Random tie-breaker */
  rng: Rng;
  /** True when warping to find a hiding player (centers search on player, 8–12 m) */
  hider?: boolean;
  /** Minimum distance from the player on arrival (defaults to WARP.fromPlayer = 4; 9 m when away from Berserk). */
  minFromPlayer?: number;
}

const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

/** Pick a valid landing spot: 4–10 m from where they stood (about 7 m), in the player's picture, clear line to him, >= 4 m from him,
 *  sideways from his line rather than straight back, on valid dry ground, never inside a solid wall. */
export function pickWarpSpot(ctx: SimContext, o: WarpSpotOpts): Vec3 | null {
  const hides = o.hider === true;
  const P = o.player;
  const about = hides ? P : o.pos;
  const minP = o.minFromPlayer ?? WARP.fromPlayer;
  const radii = hides ? [10, 9, 11, CLOSE.keepMin + 0.1, CLOSE.keepMax - 0.1, 7, 6, 5] : minP > WARP.fromPlayer ? [WARP.most, WARP.most - 1, WARP.far + 1, WARP.far, WARP.far - 1, WARP.near] : [WARP.far, WARP.far - 1, WARP.far + 1, WARP.far - 2, WARP.far + 2, WARP.near, WARP.most];
  const rx = o.pos.x - P.x;
  const rz = o.pos.z - P.z;
  const rl = Math.hypot(rx, rz) || 1;
  const ux = rx / rl;
  const uz = rz / rl;
  let best: Vec3 | null = null;
  let least = Infinity;
  let farthest: Vec3 | null = null;
  let farthestD = -1;
  for (const r of radii) {
    for (let i = 0; i < 24; i++) {
      const f = forwardFromYaw((i * Math.PI) / 12);
      const x = about.x + f.x * r;
      const z = about.z + f.z * r;
      if (o.ground.at(ctx, x, z) === null) continue;
      if (o.inside && !o.inside(x, z)) continue;
      if ((ctx.physics.waterAt(x, z)?.depth ?? 0) > 0.05) continue;
      if (!o.sees(ctx, x, z, P)) continue;
      const to = { x, y: o.floor(ctx, x, z) + o.height, z };
      if (ctx.physics.querySolids(bodyBox({ pos: to, radius: R, height: H })).length > 0) continue;
      const whole = wholeOnScreen(ctx, to);
      if (!whole && !hides) continue;
      const d = distXZ(to, P);
      if (d >= WARP.fromPlayer && d > farthestD) { farthestD = d; farthest = to; }
      if (d < minP) continue;
      const radial = hides ? 0 : Math.abs(f.x * ux + f.z * uz) * 3;
      const c = (whole ? 0 : 100) + radial + (hides ? Math.abs(r - 10) : Math.abs(r - WARP.far)) + Math.max(0, CLOSE.keepMin - d, d - CLOSE.keepMax) * 2 + o.rng.next() * 0.5;
      if (c >= least) continue;
      least = c;
      best = to;
    }
  }
  return best ?? (minP > WARP.fromPlayer ? farthest : null);
}

export function beginWarp(ctx: SimContext, actorId: number, from: Vec3, to: Vec3, hider = false): WarpState {
  ctx.events.emit('teleport', { actorId, phase: 'vanish', from: { ...from }, to: { ...to }, duration: WARP.gone / 2 });
  return { t: 0, from: { ...from }, to: { ...to }, appeared: false, hider };
}

/** Advance a warp by `ctx.dt`. Calls `onAppear(to)` at the midpoint and emits `teleport` (`phase: 'appear'`). Returns true when finished. */
export function stepWarp(ctx: SimContext, actorId: number, s: WarpState, onAppear: (to: Vec3) => void): boolean {
  s.t += ctx.dt;
  if (!s.appeared && s.t >= WARP.gone / 2 - 1e-9) {
    s.appeared = true;
    onAppear(s.to);
    ctx.events.emit('teleport', { actorId, phase: 'appear', from: { ...s.from }, to: { ...s.to }, duration: WARP.gone / 2 });
  }
  return s.t >= WARP.gone - 1e-9;
}

export function cancelWarp(ctx: SimContext, actorId: number, pos: Vec3, reason: string): void {
  ctx.events.emit('teleportCancelled', { actorId, pos: { ...pos }, reason });
}

export function warpPresence(s: WarpState): number {
  return Math.abs(1 - (2 * Math.min(s.t, WARP.gone)) / WARP.gone);
}
