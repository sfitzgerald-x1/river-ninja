// AUTO TARGET (user: "can we make your attacks auto lock on the closest enemy? I find it hard to hit people after dodging
// because my view is the wrong direction, I want attacking to feel fluid"). With no lock (Q), a sword attack goes at the
// CLOSEST enemy the blow and its step can reach — beside him, behind him, off the screen. Nobody there: the attack goes
// where the camera looks, as before. This file only CHOOSES; PlayerCombat turns him and steps.
import { MAX_WALK_SLOPE_DEG, type Actor, type InputState, type SimContext } from '../../core/contract';
import { norm3, type Box3, type Vec3 } from '../../core/math';
import { isPlayerActor } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { COMBAT } from '../shared/tuning';
import { hiddenButAlive, untargetableNow } from './lockOn';

export const AUTO = {
  /** false: the pick as it was, inside the camera's cone only (for comparing, and for the benches). */
  on: true,
  /** MEASUREMENT TRIAL (?lookfirst=…, `applyLookFirstParam`): true — a reachable enemy within `lookAngle` (rad) of the
   *  camera's yaw beats a closer one outside it. false: the pick as it is on main. */
  lookFirst: false,
  lookAngle: COMBAT.lookFirstAngle,
  /** Two within this much of each other (m) are equally close: the one nearer to his stick, else to his look, wins. */
  tie: 0.6,
  /** Feet at most this far above or below his (m)… */
  height: 1.6,
  /** …or this far, for the running combo's target and for one he can simply walk to, if the blow really reaches him (`level`). */
  heightNear: 2.0,
  /** Feet at most this far (m) from the ground under the body's centre: it stands on it (on a slope a body rests a little above). */
  stand: 0.4,
  /** The blow's full reach less this (m): it lands, it does not graze. */
  margin: 0.15,
  /** The step's way, probed every `probe` m: ground more than `hole` m under the line between the two is a gap (for the
   *  fallback picks only if he cannot walk through it either: a hollow is not a gap). */
  probe: 0.4,
  hole: 1.0,
  /** In the range above `height` nothing solid may stand between them: his body's way there is probed every `way` m. */
  way: 0.15,
  /** A lurking phantom this near has been found (PHANTOM_AI.ambushFound): he may be struck. */
  found: 2,
};

/** The trial's switch from the page's query: `?lookfirst=1` (on, the tuned angle), `=15` / `=20` (on, that many degrees,
 *  up to 90); absent, `0`, `off` or anything else: off. */
export function applyLookFirstParam(raw: string | null): void {
  const n = raw ? Number(raw) : NaN;
  const plain = raw === '1' || raw === 'true' || raw === 'on';
  const degrees = !plain && n > 0 && n <= 90; // (NaN fails both)
  AUTO.lookFirst = plain || degrees;
  AUTO.lookAngle = degrees ? (n * Math.PI) / 180 : COMBAT.lookFirstAngle;
}

/** What a pick must know of an attack. */
export interface Blow {
  /** From his centre to the body it cuts (m). */
  readonly radius: number;
  /** The blade's band: his chest height ± this (m). */
  readonly halfHeight: number;
  /** The step toward the target: at most this long (m)… */
  readonly lunge: number;
  /** …and none at all when no more than this is missing to strike distance (COMBAT.stepSkipGap; 0: it always steps). */
  readonly skip: number;
  /** A step that does not go at the target but this way (unit), always `lunge` m long: the wide arc's sidestep. */
  readonly along?: Vec3;
}

/** Still lying in wait and not found: an attack that turned to him would give him away. */
export function lurking(a: Actor, dist: number): boolean {
  const e = a as { ambushPhase?: () => string; ambush?: unknown; awareness?: () => string };
  if (e.ambushPhase) return e.ambushPhase() === 'hidden';
  return !!e.ambush && e.awareness?.() === 'unaware' && dist > AUTO.found;
}

/** What was seen of an enemy last, and from where: true only for that instant, that world and those two points. */
interface Look { time: number; physics: SimContext['physics'] | null; fx: number; fy: number; fz: number; tx: number; ty: number; tz: number; seen: boolean } // prettier-ignore
/** One entry per enemy, overwritten in place, gone with him: it cannot grow. */
const looks = new WeakMap<Actor, Look>();
/** Is his chest in sight from `from`? Asked again in the same step (several picks and cues ask), the answer is remembered. */
export function sees(ctx: SimContext, from: Vec3, a: Actor, to: Vec3 = chestOf(a)): boolean {
  let m = looks.get(a);
  if (m && m.time === ctx.time && m.physics === ctx.physics && m.fx === from.x && m.fy === from.y && m.fz === from.z && m.tx === to.x && m.ty === to.y && m.tz === to.z) return m.seen;
  const seen = ctx.physics.lineOfSight(from, to);
  if (!m) looks.set(a, (m = { time: 0, physics: null, fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0, seen: false }));
  m.time = ctx.time;
  m.physics = ctx.physics;
  m.fx = from.x;
  m.fy = from.y;
  m.fz = from.z;
  m.tx = to.x;
  m.ty = to.y;
  m.tz = to.z;
  m.seen = seen;
  return seen;
}

const wrap = (r: number) => Math.atan2(Math.sin(r), Math.cos(r));
export const offYaw = (from: Vec3, to: Vec3, yaw: number) => Math.abs(wrap(Math.atan2(to.x - from.x, to.z - from.z) - yaw));
const flatDist = (p: Actor, q: Actor) => Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z);
const halfWidth = (a: Actor) => {
  const b = a.bounds();
  return (b.max.x - b.min.x) / 2;
};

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

const WALK_GRADE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** (reused by every ground query here: nothing is allocated) */
const GROUND: { y: number; solid: ReturnType<SimContext['physics']['groundHeight']>['solid'] } = { y: 0, solid: null };

/** He stands on the ground: not in the air (nor in the first steps of a jump: the blade would rise with him), not swimming. */
const onGround = (ctx: SimContext, self: Actor) => (!isPlayerActor(self) || self.motor.grounded) && self.pos.y - ctx.physics.groundHeight(self.pos.x, self.pos.z, self.pos.y + 0.5, GROUND).y <= AUTO.stand;

/** Follows the ground from under him along the unit (fx, fz) for `dist` m and returns its height there. `walk`: NaN as soon
 *  as it changes, up or down, by more than the steepest walkable slope explains (a pit, a ledge, the side of a block). */
function follow(ctx: SimContext, self: Actor, fx: number, fz: number, dist: number, walk: boolean): number {
  let g = ctx.physics.groundHeight(self.pos.x, self.pos.z, self.pos.y + 0.5, GROUND).y;
  for (let at = 0; at < dist - 1e-6; ) {
    const d = Math.min(dist, at + AUTO.probe);
    const h = ctx.physics.groundHeight(self.pos.x + fx * d, self.pos.z + fz * d, g + 0.5, GROUND).y;
    if (walk && !(Math.abs(h - g) <= WALK_GRADE * (d - at) + 1e-6)) return NaN;
    g = h;
    at = d;
  }
  return g;
}

/** Where his feet rest after `step` m along (fx, fz): on the highest ground under the centre and the four corners, as the
 *  motor stands (on a slope that is above the ground under the centre: the difference decides what the blade reaches). */
function feetAfter(ctx: SimContext, self: Actor, selfR: number, fx: number, fz: number, step: number): number {
  const g = follow(ctx, self, fx, fz, step, false), x = self.pos.x + fx * step, z = self.pos.z + fz * step, r = selfR * 0.9;
  let top = g;
  for (let k = 0; k < 4; k++) top = Math.max(top, ctx.physics.groundHeight(x + (k & 1 ? r : -r), z + (k & 2 ? r : -r), g + 0.5, GROUND).y);
  return top + 0.001; // (the skin physics keeps under a resting body)
}

/** (reused by every body probe) */
const BODY: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
/** Nothing solid stands on his way of `dist` m along the unit (fx, fz): the ground under the centre and the four corners stays
 *  the piece he stands on (the terrain, or that one solid) and his body passes above it. Kerbs and stairs count as solid. */
function open(ctx: SimContext, self: Actor, selfR: number, fx: number, fz: number, dist: number): boolean {
  const r = selfR * 0.9, b = self.bounds(), tall = b.max.y - b.min.y;
  const floor = ctx.physics.groundHeight(self.pos.x, self.pos.z, self.pos.y + 0.5, GROUND).solid;
  let g = GROUND.y;
  for (let at = 0; ; at = Math.min(dist, at + AUTO.way)) {
    const x = self.pos.x + fx * at, z = self.pos.z + fz * at;
    let top = -Infinity, mid = g;
    for (let k = 0; k < 5; k++) {
      const h = ctx.physics.groundHeight(k === 4 ? x : x + (k & 1 ? r : -r), k === 4 ? z : z + (k & 2 ? r : -r), g + 0.5, GROUND);
      if (h.solid !== floor) return false;
      top = Math.max(top, h.y);
      if (k === 4) mid = h.y;
    }
    g = mid;
    BODY.min.x = x - selfR;
    BODY.min.y = top + 0.02;
    BODY.min.z = z - selfR;
    BODY.max.x = x + selfR;
    BODY.max.y = top + tall;
    BODY.max.z = z + selfR;
    if (!ctx.physics.isFree(BODY)) return false;
    if (at >= dist - 1e-6) return true;
  }
}

/**
 * The height rule. Within AUTO.height: yes. Up to AUTO.heightNear: only the running combo's target (`keep`), or one who
 * stands where he can walk to — and only if the blow REALLY reaches him at the end of its step, by the measures of the hit
 * test (playerCombat wedgeOf / thrustLine): the body within the blade's radius, and inside its band round his chest there —
 * and if nothing solid stands between them that could stop the step (`open`, asked last; a planted attack needs no way).
 */
function level(ctx: SimContext, self: Actor, from: Vec3, selfR: number, a: Actor, flat: number, gap: number, blow: Blow, keep: Actor | null): boolean {
  if (Math.abs(a.pos.y - self.pos.y) <= AUTO.height) return true;
  const fx = flat < 1e-6 ? 0 : (a.pos.x - self.pos.x) / flat, fz = flat < 1e-6 ? 0 : (a.pos.z - self.pos.z) / flat;
  const stands = onGround(ctx, self);
  // (NaN — no walkable way — fails the comparison)
  if (a !== keep && !(stands && Math.abs(a.pos.y - follow(ctx, self, fx, fz, flat, true)) <= AUTO.stand)) return false;
  let left = gap, feet = self.pos.y, sx = fx, sz = fz, steps = 0; // (in the air: from where he is now, no step)
  if (stands && blow.along) {
    const s = blow.along;
    left = Math.hypot(a.pos.x - self.pos.x - s.x * blow.lunge, a.pos.z - self.pos.z - s.z * blow.lunge) - halfWidth(a);
    sx = s.x;
    sz = s.z;
    steps = blow.lunge;
  } else if (stands) {
    const need = Math.max(0, gap - selfR - COMBAT.strikeDistance), step = Math.min(blow.lunge, need);
    left = gap - step;
    // (an attack this close plants instead of stepping: on a slope he then stays as high as he is)
    if (step > 0 && need > blow.skip + 1e-6) steps = step;
  }
  if (steps > 0) feet = feetAfter(ctx, self, selfR, sx, sz, steps);
  if (left > blow.radius - AUTO.margin + 1e-9) return false;
  const b = a.bounds(), chest = feet + from.y - self.pos.y;
  if (!(b.max.y >= chest - blow.halfHeight && b.min.y <= chest + blow.halfHeight)) return false;
  // (the whole way to his body; the wide arc's sidestep goes elsewhere: that step, and the line to him from its end is the sight line's)
  return steps <= 0 || open(ctx, self, selfR, sx, sz, blow.along ? steps : Math.max(steps, gap - selfR));
}

/** The cheap rules: not too far above or below, there to be struck, not lying in wait — and not vanished: at least half
 *  visible, by the lock's own rule (it asks his view(), so it comes last). A visible one without a body stays fair. */
const fair = (ctx: SimContext, self: Actor, a: Actor, flat: number) => Math.abs(a.pos.y - self.pos.y) <= AUTO.heightNear && !untargetableNow(a) && !lurking(a, flat) && !hiddenButAlive(ctx, a);
/** …and those that do: on his level, in sight, with ground under the step the attack takes toward him (`gap`: to his body).
 *  `fallback`: a way he can walk is ground too, however deep the hollow. */
function clear(ctx: SimContext, self: Actor, from: Vec3, selfR: number, a: Actor, flat: number, gap: number, blow: Blow, keep: Actor | null, fallback: boolean): boolean {
  if (!level(ctx, self, from, selfR, a, flat, gap, blow, keep) || !sees(ctx, from, a)) return false;
  if (flat < 1e-6) return true;
  const step = Math.min(blow.lunge, Math.max(0, gap - selfR - COMBAT.strikeDistance));
  if (footing(ctx, self, a, flat, step)) return true;
  return fallback && onGround(ctx, self) && !Number.isNaN(follow(ctx, self, (a.pos.x - self.pos.x) / flat, (a.pos.z - self.pos.z) / flat, step, true));
}
/** May an unlocked attack turn to him at all? The rules of pickAutoTarget, for every other pick — but a hollow he can walk
 *  through is no gap for them. `keep`: the target of the running combo. */
export function mayTurnTo(ctx: SimContext, self: Actor, a: Actor, blow: Blow, keep: Actor | null): boolean {
  const flat = flatDist(self, a);
  return fair(ctx, self, a, flat) && clear(ctx, self, chestOf(self), halfWidth(self), a, flat, flat - halfWidth(a), blow, keep, true);
}

/**
 * The closest living enemy that `blow` can hit after its step: on his level (`level`), in sight (no wall, no shut gate
 * between), with ground under the step. `keep` — the target of the running combo — is kept while it qualifies. Height,
 * sight and footing are asked only of those who could still win. AUTO.lookFirst (trial): after `keep`, one near the middle
 * of the look (`lookYaw`: the camera, whatever the stick in `prefYaw` does) wins over a closer one, by the same rules.
 */
export function pickAutoTarget(ctx: SimContext, self: Actor, blow: Blow, prefYaw: number, keep: Actor | null, lookYaw: number = prefYaw): Actor | null {
  if (!AUTO.on) return null;
  let near: { a: Actor; flat: number; gap: number; off: number; tied: boolean; failed: boolean }[] | null = null; // (no allocation while nobody is near)
  for (const a of ctx.actors) {
    if (a === self || a.faction === self.faction || !a.alive()) continue;
    if (Math.abs(a.pos.x - self.pos.x) > 9 || Math.abs(a.pos.z - self.pos.z) > 9) continue;
    const flat = flatDist(self, a), gap = flat - halfWidth(a);
    if (gap > blow.radius + blow.lunge - AUTO.margin + 1e-9 || !fair(ctx, self, a, flat)) continue;
    (near ??= []).push({ a, flat, gap, off: 0, tied: false, failed: false });
  }
  if (!near) return null;
  near.sort((p, q) => p.gap - q.gap || p.a.id - q.a.id);
  const from = chestOf(self), selfR = halfWidth(self);
  const ok = (n: { a: Actor; flat: number; gap: number }) => clear(ctx, self, from, selfR, n.a, n.flat, n.gap, blow, keep, false);
  const held = keep && near.find((n) => n.a === keep);
  if (held && ok(held)) return held.a;
  if (AUTO.lookFirst) {
    const cone = near.filter((n) => n !== held && (n.off = offYaw(self.pos, n.a.pos, lookYaw)) <= AUTO.lookAngle + 1e-9);
    // (to a millionth of a radian: of two right behind each other the nearer wins, not the rounding of atan2)
    for (const n of cone) n.off = Math.round(n.off * 1e6);
    cone.sort((p, q) => p.off - q.off || p.gap - q.gap || p.a.id - q.a.id);
    for (const n of cone) {
      if (ok(n)) return n.a;
      n.failed = true; // (not asked again below)
    }
  }
  const i = near.findIndex((n) => n !== held && !n.failed && ok(n)); // (the held one has just failed)
  if (i < 0) return null;
  // as close as the nearest: the smallest angle wins, so ask in that order and stop at the first who passes
  const first = near[i];
  const tie = near.slice(i).filter((n) => n.gap <= first.gap + AUTO.tie);
  if (tie.length === 1) return first.a;
  for (const n of tie) n.off = offYaw(self.pos, n.a.pos, prefYaw);
  let least = Infinity;
  for (const n of [...tie].sort((p, q) => p.off - q.off)) {
    if (n.off > least + 1e-9) break; // (only one at the very same angle still counts: of those the nearer wins)
    if (n !== first && (n === held || n.failed || !ok(n))) continue;
    n.tied = true;
    least = n.off;
  }
  let best: Actor | null = null, bestOff = Infinity;
  for (const n of tie)
    if (n.tied && n.off < bestOff - 1e-9) {
      bestOff = n.off;
      best = n.a;
    }
  return best;
}

/**
 * THE OLD CONE, when nobody is in reach: the best aligned and nearest within `range` (chest to chest) and `halfAngle` of
 * `wantDir`, scored exactly as the shared pickSoftTarget — among those the attack may turn to (the rules of mayTurnTo),
 * or it would turn him to an enemy those rules have just refused. Best score first; the first who passes.
 */
export function pickConeTarget(ctx: SimContext, self: Actor, wantDir: Vec3, blow: Blow, keep: Actor | null, range: number = COMBAT.softRange, halfAngle: number = COMBAT.softHalfAngle): Actor | null {
  let near: { a: Actor; flat: number; score: number }[] | null = null; // (no allocation while nobody is near)
  let from: Vec3 | null = null, w: Vec3 | null = null;
  for (const a of ctx.actors) {
    if (a === self || a.faction === self.faction || !a.alive()) continue;
    // (rough, by the feet, with room for a chest that is not over them; the range itself is measured below)
    if (Math.abs(a.pos.x - self.pos.x) > range + 3 || Math.abs(a.pos.z - self.pos.z) > range + 3) continue;
    from ??= chestOf(self);
    w ??= norm3({ x: wantDir.x, y: 0, z: wantDir.z });
    const c = chestOf(a), dx = c.x - from.x, dz = c.z - from.z, d = Math.hypot(dx, dz);
    if (d > range + 1e-9 || Math.abs(c.y - from.y) > 2.5) continue;
    const ang = d < 1e-6 ? 0 : Math.acos(Math.max(-1, Math.min(1, (dx * w.x + dz * w.z) / d)));
    if (ang > halfAngle) continue;
    const flat = flatDist(self, a);
    if (!fair(ctx, self, a, flat)) continue;
    (near ??= []).push({ a, flat, score: ang / halfAngle + d / range });
  }
  if (!near || !from) return null;
  near.sort((p, q) => p.score - q.score); // (stable: equal scores keep the order of the actors)
  const selfR = halfWidth(self);
  for (const n of near) if (clear(ctx, self, from, selfR, n.a, n.flat, n.flat - halfWidth(n.a), blow, keep, true)) return n.a;
  return null;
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
