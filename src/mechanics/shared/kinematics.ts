// Discrete jump kinematics matching the mechanics integration convention (tuning.ts MOVE):
// semi-implicit Euler at FIXED_DT — vel.y changes by gravity·dt first, then the body moves by vel·dt. +Y is UP.
// Owned by the mechanics lead.
import type { Solid, Zone } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { MOVE } from './tuning';

/** Downward acceleration (m/s², positive number) for a body with vertical velocity `vy` (positive = rising). */
export function gravityFor(vy: number, jumpHeld: boolean): number {
  if (vy < 0) return MOVE.gravity * MOVE.fallGravityMul;
  return MOVE.gravity * (jumpHeld && Math.abs(vy) < MOVE.apexBand ? MOVE.apexGravityMul : 1);
}

/** One gravity step: returns the new vy (clamped to terminal velocity). Apply BEFORE moving by vy·dt. */
export function applyGravity(vy: number, dt: number, jumpHeld = false, scale = 1): number {
  return Math.max(-MOVE.maxFallSpeed, vy - gravityFor(vy, jumpHeld) * scale * dt);
}

/** Apex height (m) and air time back to launch height for a jump launched at `speed` m/s. */
export function jumpArc(speed: number, jumpHeld = true, dt = FIXED_DT): { apex: number; airTime: number } {
  let vy = speed;
  let y = 0;
  let apex = 0;
  let t = 0;
  for (let i = 0; i < 600; i++) {
    vy = applyGravity(vy, dt, jumpHeld);
    y += vy * dt;
    t += dt;
    if (y > apex) apex = y;
    if (y <= 0) break;
  }
  return { apex, airTime: t };
}

/**
 * SPAWN SAFETY: lift a feet position onto the walkable surface when it sits at or slightly inside it.
 * A body that starts below the terrain can fall through the world, and level data often says y = 0 on gently rolling
 * ground. Every actor calls this once on its first update, after respawns and after any teleport: if the highest
 * surface under the footprint (terrain at the centre and the four corners at `radius`, or a box top within `reach` m
 * above the feet) is above the feet, the feet move onto it (+1 cm). Feet in the air are left alone.
 * Mutates and returns `pos`.
 */
/** A slideTop cap (`Solid.slideTop`, contract #470) — read structurally so this merges before and after the field. */
const isCap = (s: { tag?: string; slideTop?: boolean } | null | undefined): boolean => s?.slideTop === true;

// ---------------------------------------------------------------- THE shared "on a cap" predicate (#470 round 6)
/** What `onCap` needs from physics (PhysicsWorld satisfies it; so does the game's PoseProbe at runtime). */
export interface CapProbe {
  moveAndCollide(body: { pos: Vec3; vel: Vec3; radius: number; height: number }, dt: number, opts?: { wasGrounded?: boolean; stepHeight?: number; snapDown?: number }): unknown;
}
/** m the probe drops the footprint from `feet` + MOVE.stepHeight: it starts a step above the feet (so a cap the feet
 *  are level with or a little below is still landed on, never started inside) and drops through the step height + the
 *  snap distance + a margin below them. */
export const CAP_PROBE_DROP = 1.2;
const CAP_BODY = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, radius: 0, height: 0 };
type CapSolid = { box: { min: Vec3; max: Vec3 }; slideTop?: boolean; tag?: string };
/** The flagged solids of one physics world: the static ones (cached per `level.solids` array and length: `addSolid`
 *  pushes, so a new static piece rebuilds it) and the dynamic ones (gate leaves, seals, wards, lifting bars: cached per
 *  `dynamicVersion()`, which every `setDynamicSolids` bumps). The dynamic BOXES are read live on every call, but a flagged
 *  piece that moves in place (a lift, a lowering drawbridge) is followed on the same step only once
 *  `setDynamicSolids` has been called again (the same array will do): until then physics answers a body at rest from memory.
 *  One removed from the dynamic list drops out on the next version.
 *  The STATIC pieces (trunks, roofs, rails, copings) are filed once in squares: a level
 *  has hundreds, and every footing check used to ask every one of them. A filed piece can no longer be moved (`holdStill`).
 *  The rebuild key is the same for all static lists: one static solid swapped in place for another, the array and its
 *  length unchanged, is not seen.
 *  - `caps`: the static pieces that cannot be filed (see `filePiece`), walked on every call, their boxes read live;
 *  - `pieces`: the filed ones, all of them; `squares`: the same by square. */
interface CapCache { solids: readonly CapSolid[]; n: number; caps: CapSolid[]; pieces: CapSolid[]; squares: Map<number, CapSolid[]>; dynVer: number; dyn: CapSolid[] }
/** m: the squares, and how far past its own box a piece is filed (any footprint up to CAP_REACH finds it). WHY THE ANSWER
 *  IS THE WHOLE LIST'S: a box that a footprint of half-width m ≤ CAP_REACH touches has the footprint's centre within m of
 *  it on each axis, so it is filed in the square that centre is in; and `capNear` asks only whether ANY box is near, so
 *  neither the order nor meeting a piece twice (or one from a far square with the same key) matters. */
const CAP_CELL = 4, CAP_REACH = 2, CAP_ROW = 65536;
/** The most squares one piece is filed in, and the furthest square's number (at huge ones i++ no longer counts up). */
const CAP_MAX_SQUARES = 4096, CAP_MAX_INDEX = 1e6;
const NO_CAPS: readonly CapSolid[] = [];
/** Files `s` in every square it can be asked from. False, and nothing filed, for a piece that covers too many squares or
 *  whose x/z are too far out or not finite: known before a square is walked, so no box can hang it. */
function filePiece(squares: Map<number, CapSolid[]>, s: CapSolid): boolean {
  const g = CAP_REACH + 0.1, b = s.box; // (0.1: rounding at a square's edge)
  const i0 = Math.floor((b.min.x - g) / CAP_CELL), i1 = Math.floor((b.max.x + g) / CAP_CELL);
  const j0 = Math.floor((b.min.z - g) / CAP_CELL), j1 = Math.floor((b.max.z + g) / CAP_CELL);
  // (written so that NaN fails it too)
  if (!(Math.abs(i0) <= CAP_MAX_INDEX && Math.abs(i1) <= CAP_MAX_INDEX && Math.abs(j0) <= CAP_MAX_INDEX && Math.abs(j1) <= CAP_MAX_INDEX)) return false;
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > CAP_MAX_SQUARES) return false;
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const k = i + j * CAP_ROW, at = squares.get(k);
      if (at) at.push(s);
      else squares.set(k, [s]);
    }
  return true;
}
/** A piece that is filed stays where it is, in the game too: whoever moves one afterwards gets an error on the spot, not a check that
 *  looks for it where it stood. One that moves belongs in the dynamic solids. (Frozen whole: a new `box` would move it as well.) */
function holdStill(s: CapSolid): void {
  Object.freeze(s.box.min);
  Object.freeze(s.box.max);
  Object.freeze(s.box);
  Object.freeze(s);
}
/** The filed pieces that can be under a footprint of half-width `m` at (x, z); all of them for a wider or a non-finite one. */
function piecesNear(c: CapCache, x: number, z: number, m: number): readonly CapSolid[] {
  if (c.pieces.length === 0) return NO_CAPS;
  if (!(m <= CAP_REACH) || !Number.isFinite(x) || !Number.isFinite(z)) return c.pieces;
  return c.squares.get(Math.floor(x / CAP_CELL) + Math.floor(z / CAP_CELL) * CAP_ROW) ?? NO_CAPS;
}
const CAP_CACHE = new WeakMap<object, CapCache>();
/** Counts the physics probes `onCapAt` runs (the broad phase's tests read it; incrementing a number allocates nothing). */
export const CAP_PROBES = { n: 0 };
/** The flagged solids behind `ph`, or null when `ph` cannot list its solids (then every call probes). */
function capsOf(ph: CapProbe): CapCache | null {
  const w = ph as { level?: { solids?: readonly CapSolid[] }; dynamicSolids?: () => readonly CapSolid[]; dynamicVersion?: () => number };
  const solids = w.level?.solids;
  if (!solids) return null;
  let c = CAP_CACHE.get(ph);
  if (!c || c.solids !== solids || c.n !== solids.length) {
    const caps: CapSolid[] = [], pieces: CapSolid[] = [], squares = new Map<number, CapSolid[]>();
    for (const s of solids) {
      if (s.slideTop !== true) continue;
      if (!filePiece(squares, s)) caps.push(s);
      else {
        pieces.push(s);
        holdStill(s);
      }
    }
    CAP_CACHE.set(ph, (c = { solids, n: solids.length, caps, pieces, squares, dynVer: -1, dyn: [] }));
  }
  const ver = w.dynamicVersion ? w.dynamicVersion() : 0;
  if (c.dynVer !== ver) {
    c.dynVer = ver;
    c.dyn = [];
    if (w.dynamicSolids) for (const s of w.dynamicSolids()) if (s.slideTop === true) c.dyn.push(s);
  }
  return c;
}
/** Does the world behind `ph` hold any flagged solid at all (or can it not say)? */
function levelHasCaps(ph: CapProbe): boolean {
  const c = capsOf(ph);
  return !c || c.caps.length > 0 || c.pieces.length > 0 || c.dyn.length > 0;
}
/** Broad phase: does a flagged box in `list` overlap the footprint's square (grown by 2 cm) in XZ with its top within the
 *  probe's vertical reach (from the probe body's top down to the bottom of its drop)? No allocation. */
function capNear(list: readonly CapSolid[], x: number, z: number, m: number, lo: number, hi: number): boolean {
  for (let i = 0; i < list.length; i++) {
    const b = list[i].box;
    if (x + m < b.min.x || x - m > b.max.x || z + m < b.min.z || z - m > b.max.z) continue;
    if (b.max.y < lo || b.max.y > hi) continue;
    return true;
  }
  return false;
}
/**
 * THE "this footprint pose is on a cap" predicate (#470; the Mechanics Lead's ruling): core's own DOWNWARD physics probe —
 * a body of this footprint dropped from a step above `feet` (a real downward velocity, CAP_PROBE_DROP in one step, no
 * step-up, no snap) — reports `capStop`: a slideTop cap is the highest thing under ANY part of the full footprint, from a
 * step above the feet to the snap distance below them.
 * Never sample points, never a zero-velocity idle step. FAST PATH, no physics and no allocation: false when the world has
 * no flagged solid, or none whose box overlaps the footprint's square (radius + 2 cm) in XZ with its top inside the
 * probe's vertical reach. Every site that decides "an actor may be placed / may arrive / is supported here" calls it.
 */
export function onCap(ph: CapProbe, feet: Vec3, radius: number, height: number): boolean {
  return onCapAt(ph, feet.x, feet.y, feet.z, radius, height);
}
/** `onCap` with the feet as numbers (a call site builds no object: nothing is allocated unless a cap is near). */
export function onCapAt(ph: CapProbe, x: number, y: number, z: number, radius: number, height: number): boolean {
  const start = y + MOVE.stepHeight + 0.01;
  const bodyH = Math.max(0.5, height - MOVE.stepHeight - 0.01); // (its head where the standing body's is)
  const c = capsOf(ph);
  if (c) {
    if (c.caps.length === 0 && c.pieces.length === 0 && c.dyn.length === 0) return false;
    const m = radius + 0.02;
    const lo = start - CAP_PROBE_DROP - 0.02;
    const hi = start + bodyH;
    if (!capNear(piecesNear(c, x, z, m), x, z, m, lo, hi) && !capNear(c.caps, x, z, m, lo, hi) && !capNear(c.dyn, x, z, m, lo, hi)) return false;
  }
  CAP_PROBES.n++;
  const b = CAP_BODY;
  b.pos.x = x;
  b.pos.y = start;
  b.pos.z = z;
  b.vel.x = 0;
  b.vel.z = 0;
  b.vel.y = -CAP_PROBE_DROP / FIXED_DT;
  b.radius = radius;
  b.height = bodyH;
  const r = ph.moveAndCollide(b, FIXED_DT, { wasGrounded: false, stepHeight: 0, snapDown: 0 }) as { capStop?: unknown } | undefined;
  return !!r?.capStop;
}

/**
 * GATE B — ARRIVE (#470 round 7): call on the step a body's position is SET, or a scripted move COMPLETES, without
 * `moveAndCollide` deciding its footing (a leap, vault, hop, climb top, mantle, blink, appear, landing, reset, return).
 * True = the pose is on a slideTop cap: the caller must NOT ground the body, emit `land`, take an "arrived" transition or
 * deliver an attack keyed on the landing; it leaves the body airborne, so the next physics step reports `capStop` and the
 * shared exit takes it (the player's shed; an enemy's `offTrunkTop` with its home). False at once (no physics, no
 * allocation) when no flagged box is near.
 */
export function arriveOnCap(ph: CapProbe, x: number, y: number, z: number, radius: number, height: number): boolean {
  return onCapAt(ph, x, y, z, radius, height);
}
/**
 * GATE C — SUPPORT (#470 round 7): every "is it supported / may it rest here" predicate answers false over a cap through
 * this. Same probe and fast path as `onCapAt`.
 */
export function supportOnCap(ph: CapProbe, x: number, y: number, z: number, radius: number, height: number): boolean {
  return onCapAt(ph, x, y, z, radius, height);
}
/** Is `s` a slideTop cap (the flag, read structurally)? For the few sites that take a SOLID as support by its identity
 *  (a centre `groundHeight` box) rather than by a footprint probe. */
export function isSlideTop(s: object | null | undefined): boolean {
  return (s as { slideTop?: boolean } | null | undefined)?.slideTop === true;
}
/** The nearest pose off any cap on rings 0.5–3 m round `pos` (at the ground there, within `reach` of its height), or null.
 *  Used by every relocation (placeOnGround, Motor.reset). */
export function nearestOffCap(physics: PhysicsWorld, pos: Vec3, radius: number, height: number, reach = 1.5): Vec3 | null {
  for (let r = 0.5; r <= 3 + 1e-9; r += 0.5) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const qx = pos.x + Math.cos(a) * r, qz = pos.z + Math.sin(a) * r;
      if (capAtSettle(physics, qx, pos.y, qz, radius, reach, height)) continue;
      const g = physics.groundHeight(qx, qz, pos.y + reach);
      if (!Number.isFinite(g.y)) continue;
      return { x: qx, y: g.y, z: qz };
    }
  }
  return null;
}

export function placeOnGround(physics: PhysicsWorld, pos: Vec3, radius = 0.9, reach = 1.5): Vec3 {
  // (#470: never placed on a slideTop cap — the full-footprint predicate at the ground it would settle on, not the centre
  //  sample: the nearest point on rings 0.5–3 m round it that is not on one. An unflagged level skips all of this.)
  if (levelHasCaps(physics) && capAtSettle(physics, pos.x, pos.y, pos.z, radius, reach, 1.7)) {
    const q = nearestOffCap(physics, pos, radius, 1.7, reach);
    if (q) {
      pos.x = q.x;
      pos.z = q.z;
    }
  }
  let top = physics.groundHeight(pos.x, pos.z, pos.y + reach).y;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) top = Math.max(top, physics.terrainHeight(pos.x + sx * radius, pos.z + sz * radius));
  if (top > pos.y - 0.01) pos.y = top + 0.01;
  return pos;
}
/** placeOnGround's cap test at (x, z): the centre's top is a cap, or the full footprint at the ground it would settle on is. */
function capAtSettle(physics: PhysicsWorld, x: number, y: number, z: number, radius: number, reach: number, height: number): boolean {
  const g = physics.groundHeight(x, z, y + reach);
  if (isCap(g.solid)) return true;
  let top = g.y;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) top = Math.max(top, physics.terrainHeight(x + sx * radius, z + sz * radius));
  return onCapAt(physics, x, top, z, radius, height);
}

/** m/s with which a body slides off an UN-STANDABLE top (a tree trunk, a boss ward): the player motor's treeTopShove. */
export const UNSTANDABLE_SHOVE = 3;
/** m: the deepest drop an exit off an un-standable top may take unless the class says otherwise (the ninja steering's). */
export const UNSTANDABLE_EXIT_MAX_DROP = 6;
/** m: river water deeper than this below an exit counts as water for a class that avoids it. */
export const UNSTANDABLE_EXIT_WATER_DEPTH = 1;

/** Solids whose TOP is never a standing place for any body: tree trunks ('trunk'), boss wards ('ward') and any solid
 *  flagged `slideTop` (the Mechanics Lead's ruling: a pagoda's eave, a thin wall's or screen's top, a pier, a dome). */
export function isUnstandableTop(s: { tag?: string; slideTop?: boolean } | null | undefined): boolean {
  return s?.tag === 'trunk' || s?.tag === 'ward' || s?.slideTop === true;
}

/** How a class leaves an un-standable top. */
export interface TopExitOptions {
  /** m: the deepest drop the class may take (default UNSTANDABLE_EXIT_MAX_DROP). */
  maxDrop?: number;
  /** Whether deep water (a 'deepWater' zone, or river water deeper than UNSTANDABLE_EXIT_WATER_DEPTH) is a hazard for it
   *  (default true). A 'killVolume' always is. */
  avoidWater?: boolean;
  /** Facing (yaw 0 = +Z): the first bearing tried by a body that is neither moving nor off the solid's axis (default 0). */
  yaw?: number;
  /** EXIT COMMITMENT (optional, caller-held; the player's motor has the same): a chosen exit bearing is KEPT for
   *  UNSTANDABLE_EXIT_COMMIT s while its swept path (from where the body now is) stays clear and safe, and re-chosen at
   *  once when it stops being so. With a memo a new choice also tries the top's four axis bearings and prefers a bearing
   *  that is still clear and safe UNSTANDABLE_EXIT_MARGIN beyond the exit (one that will stay so as the body advances).
   *  The helper reads and writes it; it needs the context's `time`. Absent (or no `time`): exactly as before. Start it as
   *  `{ yaw: 0, until: -Infinity }`, one per body. */
  memo?: TopExitMemo;
  /** Ground it may not step onto from where it is (Steering.closed: the edge of a heart battle's ground): a way off across it, up to where
   *  the body is clear of the top, counts as walled.
   *  Else such a body was shoved over the edge and put back by it on every step, and stayed up there. Where it has refused a way, `home`
   *  holds on EVERY top nobody may stand on, not only on a flagged one: walls on the other sides must not keep him up there either. Absent, or as long as it
   *  refuses nothing: exactly as before. */
  shut?: (from: Vec3, x: number, z: number) => boolean;
  /** HOME (#470: "if every exit is blocked, use the actor's validated safe-return pose"): the class's validated standing
   *  place (its spawn / post). When no exit off the top has been collision-free and hazard-free for UNSTANDABLE_HOME_AFTER s
   *  the body is put there ONCE (through placeOnGround: never on a cap, never inside a solid; rings round it when it does
   *  not validate), its velocity zeroed, and the call returns true. Absent: exactly as before. */
  home?: Vec3;
}

/** s with every exit off an un-standable top blocked before the body goes home (TopExitOptions.home): the player's own. */
export const UNSTANDABLE_HOME_AFTER = 0.25;
/** Per body, keyed by its HOME object (each class passes the same persistent home every step: a pos object may be
 *  replaced while it moves): seconds blocked, when last seen on a top, and whether this episode already went home. */
const HOME_STATE = new WeakMap<Vec3, { blocked: number; seen: number; returned: boolean }>();

/** A body's committed exit off an un-standable top (TopExitOptions.memo): its bearing and the context time it is kept until. */
export interface TopExitMemo {
  yaw: number;
  until: number;
}
/** s a chosen exit bearing is kept while it stays clear and safe (TopExitOptions.memo). */
export const UNSTANDABLE_EXIT_COMMIT = 0.25;
/** m beyond the exit a committed bearing must also be clear and safe when it is chosen (TopExitOptions.memo). */
export const UNSTANDABLE_EXIT_MARGIN = 0.5;

// scratch (the probes run only on a top; nothing is allocated per call)
const EXIT_BOX: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
const EXIT_ZONES: Zone[] = [];
const EXIT_GROUND = { y: 0, solid: null as Solid | null };
/** What the last probes found: `shut`, a way was refused for `TopExitOptions.shut`; `clear`, m along the last one to where the body is off the top.
 *  One object for the module: offTrunkTop resets it before its first probe, and nothing may read it outside that same call, nor after anything
 *  that could run another actor's (the Lead, d5cb6196). */
const EXIT_WAY = { shut: false, clear: Infinity };
/** Badness of an exit: 0 clear and safe; larger is worse; hazards are worst of all. */
const EXIT_SAFE = 0;
const EXIT_ON_UNSTANDABLE = 5; // lands on another trunk / ward top (it will slide off that one too)
const EXIT_TOO_DEEP = 10; // + the drop: deeper than the class may take
const EXIT_WALLED = 500; // a wall within the body's width: no way off this way
const EXIT_TOO_LONG = 600; // keeps the footprint over a long top (> 4 m) for > 6 m: worse than leaving sooner or walled, better than a hazard (a class that calls offTrunkTop without `home` is not sent anywhere from a long top)
const EXIT_WATER = 1000; // into deep water (a class that avoids it)
const EXIT_KILL = 2000; // into a kill volume

/** Tops whose longest horizontal span is at most this (m) keep the exact full-span sweep (trunks, wards, the den's great maple). */
const EXIT_LONG_TOP_SPAN = 4;
/** On a longer top, a bearing that keeps the body's footprint over the top for more than this (m) is not swept. */
const EXIT_LONG_TOP_MAX_EXIT = 6;

/** Distance (m) along unit `(dx, dz)` from `(px, pz)` until the body's footprint `[x - R, x + R] × [z - R, z + R]`
 *  is completely clear of `top` (matching `overTop` in `exitBadness`). Returns 0 if already clear. */
function topClearDist(top: Box3, px: number, pz: number, R: number, dx: number, dz: number): number {
  const minX = top.min.x - R, maxX = top.max.x + R;
  const minZ = top.min.z - R, maxZ = top.max.z + R;
  if (px <= minX || px >= maxX || pz <= minZ || pz >= maxZ) return 0;
  const tx = dx > 1e-9 ? (maxX - px) / dx : dx < -1e-9 ? (minX - px) / dx : Infinity;
  const tz = dz > 1e-9 ? (maxZ - pz) / dz : dz < -1e-9 ? (minZ - pz) / dz : Infinity;
  return Math.min(tx, tz);
}

/** m between the samples of an exit's sweep. Each sample's hazard column is the box swept by the body's FULL footprint
 *  from the previous sample to this one, so a diagonal move leaves no notch between two axis-aligned samples. */
const EXIT_SWEEP_STEP = 0.1;

/** A hazard in the column EXIT_BOX (x, z set by the caller) from `yMin` up to `headY`: EXIT_KILL in a kill volume,
 *  EXIT_WATER in deep water (a zone, or — when `riverFloor` is given — a river at (cx, cz) deeper than the limit whose
 *  surface is above that floor) for a class that avoids it, else EXIT_SAFE. */
function exitHazardIn(phys: PhysicsWorld, cx: number, cz: number, yMin: number, headY: number, avoidWater: boolean, riverFloor: number | null): number {
  EXIT_BOX.min.y = yMin;
  EXIT_BOX.max.y = headY;
  let water = false;
  for (const zn of phys.zonesAt(EXIT_BOX, undefined, EXIT_ZONES)) {
    if (zn.kind === 'killVolume') return EXIT_KILL;
    if (zn.kind === 'deepWater') water = true;
  }
  if (avoidWater) {
    if (water) return EXIT_WATER;
    if (riverFloor !== null) {
      const w = phys.waterAt(cx, cz);
      if (w && w.depth > UNSTANDABLE_EXIT_WATER_DEPTH && w.surfaceY > riverFloor) return EXIT_WATER;
    }
  }
  return EXIT_SAFE;
}

function exitBadness(phys: PhysicsWorld, top: Box3, body: { pos: Vec3; radius: number; height: number }, dx: number, dz: number, maxDrop: number, avoidWater: boolean, shut: TopExitOptions['shut'], extra = 0): number {
  // Tops ≤ EXIT_LONG_TOP_SPAN (4 m: every trunk, ward, and the den's great maple) keep the exact full-span sweep by
  // construction. Longer tops (wall copings, garden edges) sweep only to where the footprint clears `top` along (dx, dz)
  // plus 0.1 + extra, and skip bearings that would keep the body over the top for more than EXIT_LONG_TOP_MAX_EXIT (6 m).
  const span = Math.max(top.max.x - top.min.x, top.max.z - top.min.z);
  let reach: number;
  if (span <= EXIT_LONG_TOP_SPAN) {
    reach = span + body.radius + 0.1 + extra;
  } else {
    const clear = topClearDist(top, body.pos.x, body.pos.z, body.radius, dx, dz);
    if (clear > EXIT_LONG_TOP_MAX_EXIT) {
      EXIT_WAY.clear = Infinity;
      return EXIT_TOO_LONG;
    }
    reach = clear + 0.1 + extra;
  }
  const ex = body.pos.x + dx * reach;
  const ez = body.pos.z + dz * reach;
  const r = body.radius * 0.96;
  const R = body.radius;
  const head = body.pos.y + body.height;
  // THE WHOLE WAY, from the pose it is in to the exit point, in samples EXIT_SWEEP_STEP apart (reviews: a 0.12 m hazard
  // strip before the end point was crossed; then a small zone beside the start pose was grazed diagonally BEFORE the
  // first of three coarse samples). At each sample, in order — so that what comes first on the way decides:
  //  - CLEAR (not at the start pose): the body fits there, standing on whatever walkable ground is there (a slope
  //    rising up to 45° from the top — an uphill path — is walkable; a wall or a steeper rise is not);
  //  - SAFE: no kill volume and (for a class that avoids it) no deep water in the column its FULL footprint sweeps
  //    from the previous sample to this one (at the start pose: the footprint itself). While the footprint still
  //    overlaps the top it has not started to fall: the column is from the top upward, and a zone under the trunk
  //    itself is not on the way; once clear of the top, from 0.5 m under the ground up, never reaching back under it.
  const n = Math.max(3, Math.ceil(reach / EXIT_SWEEP_STEP));
  let px = body.pos.x;
  let pz = body.pos.z;
  EXIT_WAY.clear = Infinity;
  let off = false; // clear of the top on an earlier sample: he comes down there, an edge farther on is not on his way (Sol on bf08b5d8)
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = body.pos.x + (ex - body.pos.x) * t;
    const z = body.pos.z + (ez - body.pos.z) * t;
    const gy = phys.groundHeight(x, z, body.pos.y + MOVE.stepHeight, EXIT_GROUND).y;
    if (i > 0) {
      if (gy > body.pos.y + MOVE.stepHeight + t * reach) return EXIT_WALLED;
      if (!off && shut?.(body.pos, x, z)) {
        EXIT_WAY.shut = true;
        return EXIT_WALLED;
      }
      const y0 = Math.max(body.pos.y, gy) + MOVE.stepHeight; // (it steps up whatever is lower than that)
      EXIT_BOX.min.x = x - r;
      EXIT_BOX.min.y = y0;
      EXIT_BOX.min.z = z - r;
      EXIT_BOX.max.x = x + r;
      EXIT_BOX.max.y = y0 + body.height - 0.04;
      EXIT_BOX.max.z = z + r;
      if (!phys.isFree(EXIT_BOX)) return EXIT_WALLED;
    }
    EXIT_BOX.min.x = Math.min(px, x) - R;
    EXIT_BOX.max.x = Math.max(px, x) + R;
    EXIT_BOX.min.z = Math.min(pz, z) - R;
    EXIT_BOX.max.z = Math.max(pz, z) + R;
    const overTop = x + R > top.min.x && x - R < top.max.x && z + R > top.min.z && z - R < top.max.z;
    if (!overTop) {
      if (!off) EXIT_WAY.clear = t * reach;
      off = true;
      // clear of the top on at least one side: the swept column must not reach back under that solid
      if (x - R >= top.max.x) EXIT_BOX.min.x = Math.max(EXIT_BOX.min.x, top.max.x);
      else if (x + R <= top.min.x) EXIT_BOX.max.x = Math.min(EXIT_BOX.max.x, top.min.x);
      if (z - R >= top.max.z) EXIT_BOX.min.z = Math.max(EXIT_BOX.min.z, top.max.z);
      else if (z + R <= top.min.z) EXIT_BOX.max.z = Math.min(EXIT_BOX.max.z, top.min.z);
    }
    const floor = Math.min(gy, body.pos.y);
    const hz = exitHazardIn(phys, x, z, overTop ? body.pos.y - 0.05 : floor - 0.5, head, avoidWater, overTop ? null : floor);
    if (hz !== EXIT_SAFE) return hz;
    px = x;
    pz = z;
  }
  // SAFE FOOTING below the exit point (its hazards were the sweep's last sample)
  const g = phys.groundHeight(ex, ez, body.pos.y, EXIT_GROUND);
  const drop = body.pos.y - g.y;
  if (drop > maxDrop) return EXIT_TOO_DEEP + drop;
  if (isUnstandableTop(g.solid)) return EXIT_ON_UNSTANDABLE;
  return EXIT_SAFE;
}

/** The ordinary search's i-th candidate bearing (of n: 9 when moving and off-axis, else 8). */
function exitCandidate(i: number, n: number, base: number, ox: number, oz: number): number {
  if (i === 0) return base;
  if (n === 9 && i === 1) return Math.atan2(ox, oz);
  const k = i - (n === 9 ? 1 : 0); // 1..7
  const step = Math.ceil(k / 2) * (Math.PI / 4);
  return base + (k % 2 === 1 ? step : -step);
}

/**
 * UN-STANDABLE TOPS (user: "trees are scenery you collide with at the base"; the boss wards likewise): call ONCE right
 * after your own `moveAndCollide`, before you read `result.grounded`. If the step resolved onto the top of a solid tagged
 * 'trunk' or 'ward', the body is NOT grounded there (`result.grounded = false`, `result.groundSolid = null`) and slides off
 * at UNSTANDABLE_SHOVE by an EXIT that is clear (no wall within its width) with safe footing below (no kill volume, no
 * deep water if `avoidWater`, no drop beyond `maxDrop`), trying in order: the way it is moving (above 0.5 m/s), outward
 * from the solid's axis, then the nearest of eight bearings round those. If none is clear and safe it takes the least bad
 * (a drop too deep before a wall, a wall before water, water before a kill volume) — and, since it is called every step,
 * re-probes on the next one: it never rests there. On the common path (not on such a top) it returns false at once,
 * allocation-free. Returns true when it acted. A class that does not call it behaves exactly as before.
 */
export function offTrunkTop(
  result: { grounded: boolean; groundSolid: Solid | null },
  body: { pos: Vec3; vel: Vec3; radius: number; height: number },
  ctx: { physics: PhysicsWorld; time?: number },
  opts?: TopExitOptions,
): boolean {
  // (a trunk's or a ward's top arrives as ground; a slideTop cap as core's `capStop` — collision, never footing: #470)
  const cap = (result as { capStop?: Solid | null }).capStop ?? null;
  const s = result.grounded && result.groundSolid !== null && isUnstandableTop(result.groundSolid) ? result.groundSolid : cap;
  if (s === null) return false;
  const phys = ctx.physics;
  const maxDrop = opts?.maxDrop ?? UNSTANDABLE_EXIT_MAX_DROP;
  const avoidWater = opts?.avoidWater ?? true;
  const b = s.box;
  const speed = Math.hypot(body.vel.x, body.vel.z);
  const ox = body.pos.x - (b.min.x + b.max.x) / 2;
  const oz = body.pos.z - (b.min.z + b.max.z) / 2;
  const off = Math.hypot(ox, oz);
  // the bearing everything is ordered round: its motion, else outward, else its facing
  const moving = speed > 0.5;
  const base = moving ? Math.atan2(body.vel.x, body.vel.z) : off > 1e-3 ? Math.atan2(ox, oz) : (opts?.yaw ?? 0);
  let bestYaw = base;
  let best = Infinity;
  // A COMMITTED exit (opts.memo) is kept while its way from here is still clear and safe; a new committed choice is
  // the first candidate (the ordinary list, then the top's four axis bearings) still clear and safe a margin beyond the
  // exit — one that stays so as the body advances. Without either, the ordinary search below.
  const memo = opts?.memo;
  const now = ctx.time;
  EXIT_WAY.shut = false;
  let commit = false;
  if (memo && now !== undefined) {
    if (now < memo.until && exitBadness(phys, b, body, Math.sin(memo.yaw), Math.cos(memo.yaw), maxDrop, avoidWater, opts?.shut) === EXIT_SAFE) {
      bestYaw = memo.yaw;
      best = EXIT_SAFE;
    } else {
      const n = moving && off > 1e-3 ? 9 : 8;
      for (let i = 0; i < n + 4 && best > EXIT_SAFE; i++) {
        const yaw = i < n ? exitCandidate(i, n, base, ox, oz) : ((i - n) * Math.PI) / 2;
        if (exitBadness(phys, b, body, Math.sin(yaw), Math.cos(yaw), maxDrop, avoidWater, opts?.shut, UNSTANDABLE_EXIT_MARGIN) === EXIT_SAFE) {
          bestYaw = yaw;
          best = EXIT_SAFE;
          commit = true;
        }
      }
    }
  }
  // candidates: base, then outward (when moving and off-axis), then base ± 45°, ± 90°, ± 135°, 180°
  // (once the edge has refused one of them, the SHORTEST of the safe ways: else he ran along a wall 20 m long that he could step off inward)
  const tries = moving && off > 1e-3 ? 9 : 8;
  let near = best === EXIT_SAFE ? 0 : Infinity;
  for (let i = 0; i < tries && (best > EXIT_SAFE || EXIT_WAY.shut); i++) {
    let yaw: number;
    if (i === 0) yaw = base;
    else if (tries === 9 && i === 1) yaw = Math.atan2(ox, oz);
    else {
      const k = i - (tries === 9 ? 1 : 0); // 1..7
      const step = Math.ceil(k / 2) * (Math.PI / 4);
      yaw = base + (k % 2 === 1 ? step : -step);
    }
    const bad = exitBadness(phys, b, body, Math.sin(yaw), Math.cos(yaw), maxDrop, avoidWater, opts?.shut);
    if (bad < best || (bad === EXIT_SAFE && EXIT_WAY.clear < near)) {
      best = bad;
      near = EXIT_WAY.clear;
      bestYaw = yaw;
    }
  }
  if (memo && commit) {
    memo.yaw = bestYaw;
    memo.until = now! + UNSTANDABLE_EXIT_COMMIT;
  }
  // EVERY EXIT BLOCKED (#470): no candidate both collision-free and hazard-free; after UNSTANDABLE_HOME_AFTER s of it, the
  // class's home, once per episode (an episode ends when the body has been off every top for a step). ONLY on a FLAGGED
  // cap (`slideTop`), or where `shut` has refused a way in this very call: else on a trunk's or a ward's top this helper behaves exactly as before,
  // home or no home. (Not for a mere `shut`: every level with a battle, a far or a won one too, hands one in. The Lead, 9ee0602c)
  // The COUNT is kept on every such top as soon as a `shut` is handed in: a usable way off ends it, a step off every top ends the episode. But only a step on which
  // the edge refused a way (`refused`) adds to it or sends him home; one on which walls alone block him leaves it as it is (Sol on f68f36d1 and dfba454a)
  const flagged = (s as { slideTop?: boolean }).slideTop === true, refused = flagged || EXIT_WAY.shut;
  const home = flagged || opts?.shut ? opts?.home : undefined;
  if (home) {
    let st = HOME_STATE.get(home);
    const t = now ?? 0;
    if (!st || (now !== undefined && t - st.seen > 2.5 * FIXED_DT)) HOME_STATE.set(home, (st = { blocked: 0, seen: t, returned: false }));
    st.seen = t;
    if (best < EXIT_WALLED) st.blocked = 0;
    else if (refused && !st.returned) {
      st.blocked += FIXED_DT;
      if (st.blocked >= UNSTANDABLE_HOME_AFTER - 1e-9) {
        const to = placeOnGround(phys, { ...home }, body.radius);
        if (!phys.isFree(bodyBox({ pos: { x: to.x, y: to.y + 0.01, z: to.z }, radius: body.radius, height: body.height }))) {
          // (home blocked by a solid: the nearest free, cap-free ground on rings round it)
          search: for (let r = 0.5; r <= 3 + 1e-9; r += 0.5) for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            const q = placeOnGround(phys, { x: home.x + Math.cos(a) * r, y: home.y, z: home.z + Math.sin(a) * r }, body.radius);
            if (phys.isFree(bodyBox({ pos: { x: q.x, y: q.y + 0.01, z: q.z }, radius: body.radius, height: body.height }))) { to.x = q.x; to.y = q.y; to.z = q.z; break search; }
          }
        }
        body.pos.x = to.x;
        body.pos.y = to.y;
        body.pos.z = to.z;
        body.vel.x = body.vel.y = body.vel.z = 0;
        st.returned = true;
        result.grounded = false;
        result.groundSolid = null;
        return true;
      }
    }
  }
  const dx = Math.sin(bestYaw);
  const dz = Math.cos(bestYaw);
  const along = body.vel.x * dx + body.vel.z * dz;
  if (best >= EXIT_WALLED && EXIT_WAY.shut) {
    // EVERY WAY BLOCKED, and the edge is one of what blocks: he is not shoved at all. Shoved over it he looked for a way from out there, found one, and
    // the edge put him back: on every second step, so the time above never ran out (traced on Sol's case, bf08b5d8)
    body.vel.x = 0;
    body.vel.z = 0;
  } else if (moving && bestYaw === base) {
    // on along its own way: topped up to the shove (a faster body keeps its speed)
    if (along < UNSTANDABLE_SHOVE) {
      body.vel.x += dx * (UNSTANDABLE_SHOVE - along);
      body.vel.z += dz * (UNSTANDABLE_SHOVE - along);
    }
  } else {
    // off another way: the whole horizontal velocity along the exit (none left pressing into a wall)
    const v = Math.max(along, UNSTANDABLE_SHOVE);
    body.vel.x = dx * v;
    body.vel.z = dz * v;
  }
  result.grounded = false;
  result.groundSolid = null;
  return true;
}
