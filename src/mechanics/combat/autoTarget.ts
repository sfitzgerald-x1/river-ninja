// AUTO TARGET (user: "can we make your attacks auto lock on the closest enemy? I find it hard to hit people after dodging
// because my view is the wrong direction, I want attacking to feel fluid"). With no lock (Q), a sword attack goes at the
// CLOSEST enemy the blow and its step can reach — beside him, behind him, off the screen. Nobody there: the attack goes
// where the camera looks, as before. This file only CHOOSES; PlayerCombat turns him and steps.
import type { Actor, InputState, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { chestOf } from '../shared/targeting';
import { COMBAT } from '../shared/tuning';
import { ActorFilter, untargetableNow } from './lockOn';

export const AUTO = {
  /** false: the pick as it was, inside the camera's cone only (for comparing, and for the benches). */
  on: true,
  /** Two within this much of each other (m) are equally close: the one nearer to his stick, else to his look, wins. */
  tie: 0.6,
  /** Feet at most this far above or below his (m). */
  height: 1.6,
  /** The blow's full reach less this (m): it lands, it does not graze. */
  margin: 0.15,
  /** The step's way, probed every `probe` m: ground more than `hole` m under the line between the two is a gap. */
  probe: 0.4,
  hole: 1.0,
  /** A lurking phantom this near has been found (PHANTOM_AI.ambushFound): he may be struck. */
  found: 2,
};

/** Still lying in wait and not found: an attack that turned to him would give him away. */
export function lurking(a: Actor, dist: number): boolean {
  const e = a as { ambushPhase?: () => string; ambush?: unknown; awareness?: () => string };
  if (e.ambushPhase) return e.ambushPhase() === 'hidden';
  return !!e.ambush && e.awareness?.() === 'unaware' && dist > AUTO.found;
}
/** Everyone an unlocked attack may choose (the camera-cone pick too). */
export class OpenTargets {
  private self: Actor | null = null;
  private readonly filter = new ActorFilter((a) => !untargetableNow(a) && !(this.self && lurking(a, Math.hypot(a.pos.x - this.self.pos.x, a.pos.z - this.self.pos.z))));
  of(ctx: SimContext, self: Actor): SimContext {
    this.self = self;
    return this.filter.of(ctx);
  }
}

const wrap = (r: number) => Math.atan2(Math.sin(r), Math.cos(r));
export const offYaw = (from: Vec3, to: Vec3, yaw: number) => Math.abs(wrap(Math.atan2(to.x - from.x, to.z - from.z) - yaw));

/** The step toward him (`step` m along the line) has ground under it all the way. */
function footing(ctx: SimContext, self: Actor, a: Actor, flat: number, step: number): boolean {
  if (step <= 0) return true;
  const fx = (a.pos.x - self.pos.x) / flat, fz = (a.pos.z - self.pos.z) / flat, rise = (a.pos.y - self.pos.y) / flat;
  for (let d = Math.min(AUTO.probe, step); ; d = Math.min(step, d + AUTO.probe)) {
    const line = self.pos.y + rise * d;
    const g = ctx.physics.groundHeight(self.pos.x + fx * d, self.pos.z + fz * d, Math.max(line, self.pos.y) + 0.5).y;
    if (!(line - g <= AUTO.hole)) return false;
    if (d >= step - 1e-6) return true;
  }
}

/**
 * The closest living enemy that a blow of `blade` m (from his centre to the body it cuts) can hit after a step of at most
 * `lunge` m: on his level, in sight (no wall, no shut gate between), with ground under the step. `keep` — the target of
 * the running combo — is kept while it qualifies.
 */
export function pickAutoTarget(ctx: SimContext, self: Actor, blade: number, lunge: number, prefYaw: number, keep: Actor | null): Actor | null {
  if (!AUTO.on) return null;
  const from = chestOf(self);
  const sb = self.bounds(), selfR = (sb.max.x - sb.min.x) / 2;
  let near: { a: Actor; gap: number }[] | null = null; // (no allocation while nobody is near)
  for (const a of ctx.actors) {
    if (a === self || a.faction === self.faction || !a.alive() || Math.abs(a.pos.y - self.pos.y) > AUTO.height) continue;
    const dx = a.pos.x - self.pos.x, dz = a.pos.z - self.pos.z;
    if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
    const flat = Math.hypot(dx, dz), b = a.bounds(), r = (b.max.x - b.min.x) / 2, gap = flat - r;
    if (gap > blade + lunge - AUTO.margin + 1e-9 || untargetableNow(a) || lurking(a, flat)) continue;
    (near ??= []).push({ a, gap });
  }
  if (!near) return null;
  near.sort((p, q) => p.gap - q.gap || p.a.id - q.a.id);
  const ok = (n: { a: Actor; gap: number }) => {
    if (!ctx.physics.lineOfSight(from, chestOf(n.a))) return false;
    const flat = Math.hypot(n.a.pos.x - self.pos.x, n.a.pos.z - self.pos.z);
    return flat < 1e-6 || footing(ctx, self, n.a, flat, Math.min(lunge, Math.max(0, n.gap - selfR - COMBAT.strikeDistance)));
  };
  const held = keep && near.find((n) => n.a === keep);
  if (held && ok(held)) return held.a;
  let best: Actor | null = null, bestOff = Infinity, first = Infinity;
  for (const n of near) {
    if (n.gap > first + AUTO.tie) break;
    if (!ok(n)) continue;
    if (first === Infinity) first = n.gap;
    const off = offYaw(self.pos, n.a.pos, prefYaw);
    if (off < bestOff - 1e-9) {
      bestOff = off;
      best = n.a;
    }
  }
  return best;
}

/** Is the point inside the picture? (the view's own field when the input carries it) */
export function inPicture(i: InputState, p: Vec3): boolean {
  const v = i as InputState & { fovY?: number; aspect?: number };
  const f = i.aimDir, d = { x: p.x - i.cameraPos.x, y: p.y - i.cameraPos.y, z: p.z - i.cameraPos.z };
  const depth = d.x * f.x + d.y * f.y + d.z * f.z;
  if (depth <= 0.05) return false;
  const h = Math.hypot(f.x, f.z) || 1e-6, rx = -f.z / h, rz = f.x / h; // (a horizontal right-hand axis; its sign does not matter here)
  const x = Math.abs(d.x * rx + d.z * rz);
  const ux = -f.y * rz, uy = f.x * rz - f.z * rx, uz = f.y * rx; // up = ± right × forward
  const y = Math.abs(d.x * ux + d.y * uy + d.z * uz);
  const t = Math.tan((v.fovY && v.fovY > 0 ? v.fovY : Math.PI / 3) / 2);
  return x <= depth * t * (v.aspect && v.aspect > 0 ? v.aspect : 16 / 9) && y <= depth * t;
}
