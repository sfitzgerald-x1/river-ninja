// Resume points (Checkpoint.shrine) and the resume pose. Owned by the captain. Pure (physics in, poses out).
// Rules (Mechanics Lead):
//   - REACHED: a living, grounded player within SHRINE_RADIUS m (horizontal) of a `shrine: true` checkpoint, less than
//     SHRINE_DY m above or below it and with at least one clear lane of sight to it (`shrineInReach` looks along
//     several, so something slim between them mostly leaves one; that no shrine can be taken from the far side of a barrier
//     is the level check's job, shrineBarriers.ts);
//     or with his feet inside one of its `activateZones` (no line needed); outside any boss fight. Each shrine is reached
//     once; the most recent one is the resume point.
//   - A death (after the death beat) or a page reload resumes at the last shrine reached — its pos, facing its `yaw` or
//     toward the next main-path point — or at the run's spawn when none was reached.
//   - The pose is validated like a hazard return (shared RETURN_POSE); a failed stored pose falls back to the shrine's own
//     position (searched around, then as authored: the player's respawn snaps it to the ground).
import type { Checkpoint, GameEvents, Level, ProjectileLike, SimContext, Solid, ZoneKind } from '../core/contract';
import { MAX_WALK_SLOPE_DEG } from '../core/contract';
import { isCuttable } from '../mechanics/combat/shuriken';
import type { PlayerActor } from '../mechanics/shared/player';
import type { Box3, Vec3 } from '../core/math';
import { yawOf } from '../core/math';
import { onCap } from '../mechanics/shared/kinematics';
import { RETURN_POSE } from '../mechanics/shared/tuning';

export const SHRINE_RADIUS = 4;
/** By distance, a shrine counts only from less than this far (m) above or below it. */
export const SHRINE_DY = 2;
/** The reach's sight lines run at these heights (m) over his feet and over the shrine's pos: his chest, his head. */
export const SHRINE_CHEST = 1.1;
export const SHRINE_HEAD = 1.6;
/** … each straight at the shrine, or along a lane this far (m) to a side: a trunk between them never hides it. */
const SHRINE_LANES = [0, 0.5, -0.5, 1, -1] as const;
/** Ground he can walk: its steepest grade. A lane may rise over a crest of it, never over a cliff. */
const WALK_GRADE = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** A stored resume pose more than this far (m, horizontal) from its shrine's current position is stale and ignored. */
export const STORED_POSE_DRIFT = 6;

/** The physics a pose check needs (PhysicsWorld satisfies it). */
export interface PoseProbe {
  readonly level: Pick<Level, 'bounds'>;
  readonly terrain: { normal(x: number, z: number): Vec3 };
  groundHeight(x: number, z: number, fromY?: number): { y: number; solid: Solid | null };
  isFree(b: Box3): boolean;
  inZone(b: Box3, kind: ZoneKind): boolean;
  waterAt(x: number, z: number): { surfaceY: number } | null;
  moveAndCollide(body: { pos: Vec3; vel: Vec3; radius: number; height: number }, dt: number, opts?: { wasGrounded?: boolean; stepHeight?: number; snapDown?: number }): unknown;
}

export interface ResumePoint {
  pos: Vec3;
  yaw: number;
  /** The shrine or exit (Checkpoint.id), or null for the run's spawn. */
  shrineId: number | null;
  name?: string;
}

export const shrinesOf = (level: Pick<Level, 'checkpoints'>): Checkpoint[] => level.checkpoints.filter((c) => c.shrine);
/** Every resume point in the level's route order: the shrines, and the mini-bosses' exits (Checkpoint.bossExit). */
export const resumePointsOf = (level: Pick<Level, 'checkpoints'>): Checkpoint[] => level.checkpoints.filter((c) => c.shrine || c.bossExit !== undefined);

/** What stands today for the resume point `id` of an earlier map: itself while the level has it, else where
 *  `Level.retiredShrines` sends it, through a chain too: null = the run's start, because the table says so; undefined = nobody
 *  knows (no entry, or a circle). */
export function retiredTo(level: Pick<Level, 'checkpoints' | 'retiredShrines'>, id: number): number | null | undefined {
  const points = resumePointsOf(level);
  const table = level.retiredShrines ?? [];
  for (let n = 0; n <= table.length; n++) {
    if (points.some((c) => c.id === id)) return id;
    const to = table.find((r) => r.id === id)?.to;
    if (to === undefined || to === null) return to;
    id = to;
  }
  return undefined;
}

/** The points a saved run has reached, as they count today: its own, and what stands for a retired one (neither heals again). */
export const reachedToday = (level: Pick<Level, 'checkpoints' | 'retiredShrines'>, reached: readonly number[]): number[] =>
  [...new Set(reached.flatMap((id) => { const to = retiredTo(level, id); return typeof to === 'number' ? [id, to] : [id]; }))];

/** May a run with these bosses beaten resume here? An exit is earned only by its own boss's fall, however he came to it. */
export const earned = (c: Checkpoint, beaten: readonly { fortId: number }[]): boolean => c.bossExit === undefined || beaten.some((b) => b.fortId === c.bossExit);

/** What the choice of a resume point needs to know of today's level. */
export interface RouteFacts {
  /** Can a player be put down at this resume point (a safe standing place at it or beside it)? */
  standable(id: number): boolean;
  /** Is it beyond the arena of a boss that is not in `beaten`? */
  pastBoss(id: number, beaten: readonly { fortId: number }[]): boolean;
}
/** The real ones. Ask them while the level still has the run's own spawn. */
export const routeFacts = (level: Pick<Level, 'checkpoints' | 'paths' | 'spawns' | 'forts'>, ph: PoseProbe): RouteFacts => {
  const at = (id: number): Vec3 => resumePoint(level, id, { pos: level.spawns.player, yaw: 0 }).pos;
  return { standable: (id) => searchReturnPose(ph, at(id)) !== null, pastBoss: (id, beaten) => pastUnbeatenBoss(level, at(id), beaten) };
};

/**
 * Where a saved run resumes on today's level: THE ONE CHOICE, for every load, and nothing after it decides anew (null = the run's
 * start). His last point, or what the table puts in its place; where that is unknown, unearned, unsafe to stand at or past a
 * living boss, the latest of the points he reached that is none of these. Then, if the exit of a boss who fell before exits
 * existed (earned, but not among the reached) lies beyond it and has no such fault either, that one. Where the table says the
 * start, it is the start. Asked again of its own result (after `carryOver`) it gives the same.
 */
export function resumeAt(
  level: Pick<Level, 'checkpoints' | 'retiredShrines'>,
  save: { readonly shrine: number | null; readonly shrines: readonly number[]; readonly beaten: readonly { fortId: number }[] },
  route: RouteFacts,
): number | null {
  const points = resumePointsOf(level);
  const good = (id: number | null | undefined): id is number =>
    typeof id === 'number' && points.some((c) => c.id === id && earned(c, save.beaten)) && route.standable(id) && !route.pastBoss(id, save.beaten);
  let at: number | null = null;
  if (save.shrine !== null) {
    const own = retiredTo(level, save.shrine);
    if (own === null) return null;
    at = good(own) ? own : ([...save.shrines].reverse().map((id) => retiredTo(level, id)).find(good) ?? null);
    // (A RETIRED POINT THAT LEADS BACK to an ordinary one: who has beaten a boss beyond it does not walk that way a second time. The first exit he has earned past it,
    //  though he has reached it already: he had come back to the old point from there. Sol, on the Fort shrine and the sakura maze)
    if (at !== null && at === own && own !== save.shrine) {
      const i = points.findIndex((c) => c.id === own);
      if (points[i].bossExit === undefined) at = points.find((c, k) => k > i && c.bossExit !== undefined && save.shrines.includes(c.id) && good(c.id))?.id ?? at;
    }
  }
  const from = points.findIndex((c) => c.id === at);
  return points.filter((c, i) => i > from && c.bossExit !== undefined && !save.shrines.includes(c.id) && good(c.id)).pop()?.id ?? at;
}

/** Facing on resume: the shrine's `yaw`, else toward the next point of the main path (Level.paths `main`), else the
 *  level's spawn yaw. */
export function resumeYaw(level: Pick<Level, 'paths' | 'spawns'>, cp: Pick<Checkpoint, 'pos' | 'yaw'>): number {
  if (cp.yaw !== undefined && Number.isFinite(cp.yaw)) return cp.yaw;
  let best: { pts: Vec3[]; i: number; d: number } | null = null;
  for (const p of level.paths ?? []) {
    if (!p.main) continue;
    p.points.forEach((q, i) => {
      const d = Math.hypot(q.x - cp.pos.x, q.z - cp.pos.z);
      if (!best || d < best.d) best = { pts: p.points, i, d };
    });
  }
  if (best) {
    const { pts, i } = best as { pts: Vec3[]; i: number };
    // the next point at least 1 m away along the path; at the path's end, keep its last direction
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[j].x - cp.pos.x;
      const dz = pts[j].z - cp.pos.z;
      if (Math.hypot(dx, dz) > 1) return yawOf({ x: dx, y: 0, z: dz });
    }
    if (i > 0) return yawOf({ x: pts[i].x - pts[i - 1].x, y: 0, z: pts[i].z - pts[i - 1].z });
  }
  return level.spawns.playerYaw;
}

/** Where a resume puts the player: the resume point `shrineId` (when this level has it) or the run's spawn. */
export function resumePoint(level: Pick<Level, 'checkpoints' | 'paths' | 'spawns'>, shrineId: number | null, runSpawn: { pos: Vec3; yaw: number }): ResumePoint {
  const cp = shrineId === null ? undefined : resumePointsOf(level).find((c) => c.id === shrineId);
  if (!cp) return { pos: { ...runSpawn.pos }, yaw: runSpawn.yaw, shrineId: null };
  return { pos: { ...cp.pos }, yaw: resumeYaw(level, cp), shrineId: cp.id, ...(cp.name ? { name: cp.name } : {}) };
}

const R = RETURN_POSE;

/**
 * The settled, validated standing pose at (x, z) near height `p.y` (the motor's return-pose rules, RETURN_POSE): on the
 * ground under the centre, supported at the centre and four footprint corners, free, inside the bounds, dry, clear of
 * kill volumes / deep water by the hazard margin, above the kill cutoff, and still after one idle physics step. Null when
 * it fails.
 */
export function validReturnPose(ph: PoseProbe, p: Vec3): Vec3 | null {
  const centre = ph.groundHeight(p.x, p.z, p.y + 1.5);
  if (!Number.isFinite(centre.y)) return null;
  const f = R.footprint * R.radius;
  const from = centre.y + R.maxLift + 0.05;
  const samples = [[0, 0], [f, f], [-f, f], [f, -f], [-f, -f]].map(([dx, dz]) => ph.groundHeight(p.x + dx, p.z + dz, from));
  if (samples.some((s) => s.solid?.slideTop)) return null; // a slideTop cap is never footing (#470)
  let top = -Infinity;
  for (const s of samples) top = Math.max(top, s.y);
  if (!Number.isFinite(top) || top - centre.y > R.maxLift + 1e-6) return null; // straddles a wall / step
  const onSolid = samples[0].solid !== null;
  if (onSolid && Math.abs(samples[0].y - top) > R.solidCentreTol) return null;
  const reach = onSolid ? R.supportReach : R.terrainSampleDrop;
  for (const s of samples) if (top - s.y > reach + 1e-6) return null; // an edge under the feet
  if (!onSolid && ph.terrain.normal(p.x, p.z).y < R.terrainNormalY - 1e-6) return null; // too steep
  const feet = { x: p.x, y: top + 0.001, z: p.z };
  const B = ph.level.bounds;
  const box: Box3 = { min: { x: feet.x - R.radius, y: feet.y, z: feet.z - R.radius }, max: { x: feet.x + R.radius, y: feet.y + R.height, z: feet.z + R.radius } };
  if (box.min.x < B.min.x || box.max.x > B.max.x || box.min.z < B.min.z || box.max.z > B.max.z || box.max.y > B.max.y) return null;
  if (!(feet.y > B.min.y + R.killCutoffAbove)) return null;
  if (!ph.isFree({ min: { ...box.min, y: box.min.y + 0.01 }, max: box.max })) return null;
  const haz: Box3 = {
    min: { x: box.min.x - R.hazardMarginXZ, y: box.min.y - R.hazardMarginY, z: box.min.z - R.hazardMarginXZ },
    max: { x: box.max.x + R.hazardMarginXZ, y: box.max.y, z: box.max.z + R.hazardMarginXZ },
  };
  if (ph.inZone(haz, 'killVolume') || ph.inZone(haz, 'deepWater')) return null;
  const w = ph.waterAt(feet.x, feet.z);
  if (w && feet.y <= w.surfaceY + R.dryAbove) return null;
  // settles: one idle physics step leaves it where it is
  const body = { pos: { ...feet }, vel: { x: 0, y: 0, z: 0 }, radius: R.radius, height: R.height };
  // (#470: a slideTop cap anywhere under the full footprint — the shared downward probe, never sample points)
  if (onCap(ph, feet, R.radius, R.height)) return null;
  ph.moveAndCollide(body, 1 / 60, { wasGrounded: true, stepHeight: R.maxLift, snapDown: 0.3 });
  if (Math.abs(body.pos.y - feet.y) > R.settleTolY + 0.002 || Math.hypot(body.pos.x - feet.x, body.pos.z - feet.z) > R.settleTolXZ + 1e-4) return null;
  return feet;
}

/** First valid pose at `c` or on rings around it (0.5 m steps out to `radius`). */
export function searchReturnPose(ph: PoseProbe, c: Vec3, radius = 3): Vec3 | null {
  const at = validReturnPose(ph, c);
  if (at) return at;
  for (let r = 0.5; r <= radius + 1e-9; r += 0.5) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const hit = validReturnPose(ph, { x: c.x + Math.cos(a) * r, y: c.y, z: c.z + Math.sin(a) * r });
      if (hit) return hit;
    }
  }
  return null;
}

/** Is `pos` beyond the arena of a boss who is not in `beaten`? The valley runs north (+z), arena after arena, and each arena
 *  closes it from side to side, so beyond = north of its courtyard. (Not by the main path: a level does not list its paths in
 *  walking order.) */
export function pastUnbeatenBoss(level: Pick<Level, 'forts'>, pos: Vec3, beaten: readonly { fortId: number }[]): boolean {
  return level.forts.some((f) => pos.z > f.courtyard.max.z && !beaten.some((b) => b.fortId === f.id));
}

/** The shrine before `shrineId` in the level's route order (its authored position), or null. */
export function previousShrinePos(level: Pick<Level, 'checkpoints'>, shrineId: number | null): Vec3 | null {
  if (shrineId === null) return null;
  const list = resumePointsOf(level);
  const i = list.findIndex((c) => c.id === shrineId);
  return i > 0 ? { ...list[i - 1].pos } : null;
}

/**
 * The pose a resume uses, every candidate through `validReturnPose` (#470: never an unvalidated pose): the stored pose
 * if it still validates, else the resume point's own position (validated, or searched around), else the previous
 * shrine's (searched around), else the level's player spawn (searched around). If nothing at all validates, the level's
 * player spawn AS AUTHORED: the level validator guarantees it is a valid standing pose, never on a slideTop cap.
 * `source` says which.
 */
export function resolveResumePose(
  ph: PoseProbe,
  point: ResumePoint,
  stored: Vec3 | null | undefined,
  spawn: Vec3,
  previous?: Vec3 | null,
): { pos: Vec3; source: 'stored' | 'point' | 'previous' | 'spawn' | 'spawnAuthored' } {
  // A stored pose belongs to its shrine. One farther than STORED_POSE_DRIFT (horizontal) from the shrine's current
  // position is stale (the shrine has moved since it was saved), so the shrine's own position wins.
  if (stored && Math.hypot(stored.x - point.pos.x, stored.z - point.pos.z) <= STORED_POSE_DRIFT) {
    const s = validReturnPose(ph, stored);
    if (s) return { pos: s, source: 'stored' };
  }
  const p = searchReturnPose(ph, point.pos);
  if (p) return { pos: p, source: 'point' };
  const prev = previous ? searchReturnPose(ph, previous) : null;
  if (prev) return { pos: prev, source: 'previous' };
  const sp = searchReturnPose(ph, spawn);
  if (sp) return { pos: sp, source: 'spawn' };
  return { pos: { ...spawn }, source: 'spawnAuthored' };
}

/** What the reach check reads of the player. */
export interface ReachProbe {
  pos: Vec3;
  alive: boolean;
  grounded: boolean;
}

/** The feet inside any of the boxes (inclusive). */
function inAnyZone(p: Vec3, zones: readonly Box3[] | undefined): boolean {
  if (!zones) return false;
  for (const b of zones) {
    if (p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z) return true;
  }
  return false;
}

/** The sight the reach rule needs (PhysicsWorld satisfies it; its dynamic solids are the shut gates). */
export interface SightProbe {
  lineOfSight(a: Vec3, b: Vec3): boolean;
  terrainHeight(x: number, z: number): number;
}

/**
 * One lane from the feet `p` to the shrine `s`, `up` m over both and `side` m to a side: a step sideways, along, and back.
 * EVERY piece must be clear, the sideways steps too, so a lane never starts or ends on the other side of a wall he leans
 * on: whatever wholly parts the two blocks every lane. Where only the ground is in the way, the lane rises with it, as he
 * would walk it (no steeper than he can walk).
 */
function laneClear(sight: SightProbe, p: Vec3, s: Vec3, side: number, up: number): boolean {
  const dx = s.x - p.x, dz = s.z - p.z, d = Math.hypot(dx, dz);
  const nx = d > 1e-6 ? -dz / d : 1, nz = d > 1e-6 ? dx / d : 0;
  const n = Math.max(1, Math.ceil(d / 0.25));
  /** the lane's point k of n, on its straight line or raised with the ground */
  const at = (k: number, raise: boolean) => {
    const f = k / n, x = p.x + dx * f + nx * side, z = p.z + dz * f + nz * side, y = p.y + (s.y - p.y) * f + up;
    const ground = raise ? sight.terrainHeight(x, z) : -Infinity;
    return { x, y: Math.max(y, ground + up), z, ground, raised: ground + up > y };
  };
  const from = { x: p.x, y: p.y + up, z: p.z }, to = { x: s.x, y: s.y + up, z: s.z };
  /** the lane's own ends are reached from him and from the shrine */
  const joined = (a: Vec3, b: Vec3) => (a.x === from.x && a.y === from.y && a.z === from.z || sight.lineOfSight(from, a)) && (b.x === to.x && b.y === to.y && b.z === to.z || sight.lineOfSight(b, to));
  const a0 = at(0, false), b0 = at(n, false);
  if (sight.lineOfSight(a0, b0)) return joined(a0, b0);
  const first = at(0, true);
  let q = first, rises = first.raised;
  for (let k = 1; k <= n; k++) {
    const r = at(k, true);
    if ((q.raised || r.raised) && Math.abs(r.ground - q.ground) > (WALK_GRADE * d) / n + 1e-6) return false; // a cliff
    if (!sight.lineOfSight(q, r)) return false;
    rises ||= r.raised;
    q = r;
  }
  return rises && joined(first, q);
}

/** Does the shrine count from `feet` BY DISTANCE: near enough, about level with it, and with one clear lane to it?
 *  Without `sight` (a test on bare ground) the lanes are not judged. */
export function shrineInReach(feet: Vec3, shrine: Pick<Checkpoint, 'pos'>, sight?: SightProbe): boolean {
  const s = shrine.pos;
  if ((s.x - feet.x) ** 2 + (s.z - feet.z) ** 2 > SHRINE_RADIUS * SHRINE_RADIUS || Math.abs(s.y - feet.y) >= SHRINE_DY) return false;
  return !sight || SHRINE_LANES.some((side) => laneClear(sight, feet, s, side, SHRINE_CHEST) || laneClear(sight, feet, s, side, SHRINE_HEAD));
}

/** Tracks the resume points reached: `step` returns a shrine the moment it is first reached, `fell` a mini-boss's exit. */
export class ShrineTracker {
  private readonly seen = new Set<number>();
  /** The resume point: the most recently reached one (Checkpoint.id), or null. Of several reached in ONE step, the last on the
   *  route, whatever the order of events. Settled once `step` has run. */
  last: number | null = null;
  /** The point taken in the step under way. */
  private taken: number | null = null;

  /** `shrines`: the level's resume points in route order (the exits are never reached by walking).
   *  `sight`: the game passes its physics, so a shrine never counts through a wall or a shut gate. */
  constructor(
    private readonly shrines: readonly Checkpoint[],
    private readonly sight?: SightProbe,
  ) {}

  private at(id: number | null): number {
    return this.shrines.findIndex((s) => s.id === id);
  }
  private take(id: number): void {
    this.seen.add(id);
    if (this.taken !== null && this.at(id) < this.at(this.taken)) return;
    this.last = this.taken = id;
  }

  /** A saved run: `last` as `resumeAt` chose it, kept as it is. An exit counts as reached exactly when its boss is in `beaten`,
   *  also that of one who fell before exits existed. */
  restore(last: number | null, seen: readonly number[], beaten: readonly { fortId: number }[] = []): void {
    const own = this.shrines.find((s) => s.id === last);
    for (const id of seen) if (this.shrines.every((s) => s.id !== id || earned(s, beaten))) this.seen.add(id);
    for (const s of this.shrines) if (s.bossExit !== undefined && earned(s, beaten)) this.seen.add(s.id);
    this.last = own && earned(own, beaten) ? own.id : null;
    if (this.last !== null) this.seen.add(this.last);
  }

  /** This fort's boss fell: his arena's exit is reached (null: the level has none, or it was before). Before `step`. */
  fell(fortId: number): Checkpoint | null {
    const exit = this.shrines.find((s) => s.bossExit === fortId);
    if (!exit || this.seen.has(exit.id)) return null;
    this.take(exit.id);
    return exit;
  }

  reached(): number[] {
    return [...this.seen];
  }

  /** Once per step, after every event of it: the shrine he has just reached, or null. It ends the step (`last` is settled). */
  step(p: ReachProbe, inBossFight: boolean): Checkpoint | null {
    const s = !p.alive || !p.grounded || inBossFight ? undefined
      : this.shrines.find((q) => q.shrine && !this.seen.has(q.id) && (inAnyZone(p.pos, q.activateZones) || shrineInReach(p.pos, q, this.sight)));
    if (s) this.take(s.id);
    this.taken = null;
    return s ?? null;
  }
}

/** The user: "we should make shrines heal you to full once. This way you always save at full health". Call it when a shrine is
 *  REACHED (`ShrineTracker.step` returns each one once per run; the save's `shrines` remember it), after the sim step, so a hit
 *  landing in that step is healed too. Hearts only: no refill of shurikens or abilities. Returns the pips healed (0: he was
 *  whole; the shrine is used all the same). */
export function healAtShrine(player: { alive(): boolean; hp(): number; maxHp(): number; heal?(pips: number): number }, bus: { emit(type: 'heal', e: GameEvents['heal']): void }): number {
  if (!player.alive()) return 0;
  const amount = player.heal?.(Math.ceil(player.maxHp() - player.hp())) ?? 0;
  if (amount > 0) bus.emit('heal', { amount, source: 'shrine' });
  return amount;
}

/** The boss-fight state the game knows: forts whose boss is engaged (bossEngaged … bossDisengaged / bossDefeated). */
export class BossFights {
  readonly engaged = new Map<number, number>(); // fortId → boss enemy id
  readonly beaten = new Set<number>();
  engage(fortId: number, enemyId: number): void {
    if (!this.beaten.has(fortId)) this.engaged.set(fortId, enemyId);
  }
  disengage(fortId: number): void {
    this.engaged.delete(fortId);
  }
  defeat(fortId: number): void {
    this.engaged.delete(fortId);
    this.beaten.add(fortId);
  }
  /** In a boss fight: a boss is engaged, or the player stands in the courtyard of a fort whose boss still lives. */
  inFight(pos: Vec3, forts: readonly { id: number; courtyard: Box3 }[], hasBoss: (fortId: number) => boolean): boolean {
    if (this.engaged.size) return true;
    for (const f of forts) {
      if (this.beaten.has(f.id) || !hasBoss(f.id)) continue;
      const c = f.courtyard;
      if (pos.x >= c.min.x && pos.x <= c.max.x && pos.z >= c.min.z && pos.z <= c.max.z && pos.y >= c.min.y - 1 && pos.y <= c.max.y + 4) return true;
    }
    return false;
  }
}

/** What a group respawn needs of an actor (an Actor satisfies it). `retire`: contract Actor.retire?: the actor leaves the sim for good —
 *  bosses release their tokens, cut their projectiles and fire, and emit `bossDisengaged` themselves. */
export interface RetiringActor<C> {
  id: number;
  faction: string;
  groupId?: number;
  alive(): boolean;
  retire?(ctx: C): void;
}

/**
 * Retire fort groups for a resume (Mechanics Lead amendment + Actor.retire): EVERY actor selected for removal (the
 * groups' spawn ids, and runtime reinforcements carrying a group id) gets `retire(ctx)` exactly once, whatever its
 * `alive()` says — a vanished phantom or Hollow Ronin is bodyless (`alive()` false) with HP left and must still unhook;
 * `retire` is idempotent and a no-op on the dead. Then `release(id)` drops each removed id's squad tokens. The game's
 * fallback `bossDisengaged` goes only to an engaged boss with NO `retire` method (or no longer in the sim): a boss with
 * `retire` disengages itself, never twice. Returns the ids to remove from the sim.
 */
export function retireGroups<C>(
  actors: readonly RetiringActor<C>[],
  spawnIds: ReadonlySet<number>,
  groupIds: ReadonlySet<number>,
  engaged: readonly { fortId: number; enemyId: number }[],
  ctx: C,
  hooks: { release(id: number): void; emitDisengage(e: { fortId: number; enemyId: number }): void },
): Set<number> {
  const gone = new Set(groupActorIds(actors, spawnIds, groupIds));
  for (const a of actors) if (gone.has(a.id)) a.retire?.(ctx);
  for (const id of gone) hooks.release(id);
  for (const e of engaged) {
    const boss = actors.find((a) => a.id === e.enemyId);
    if (!boss?.retire) hooks.emitDisengage(e);
  }
  return gone;
}

/**
 * The whole group swap of a resume, synchronously, so no sim step can run in between: retire all, remove all from
 * `host.actors`, then `spawnFresh()` the groups as at load.
 */
export function replaceGroups<C, A extends RetiringActor<C>>(
  host: { actors: A[] },
  spawnIds: ReadonlySet<number>,
  groupIds: ReadonlySet<number>,
  engaged: readonly { fortId: number; enemyId: number }[],
  ctx: C,
  hooks: { release(id: number): void; emitDisengage(e: { fortId: number; enemyId: number }): void; spawnFresh(): void },
): Set<number> {
  const gone = retireGroups(host.actors, spawnIds, groupIds, engaged, ctx, hooks);
  host.actors = host.actors.filter((a) => !gone.has(a.id));
  hooks.spawnFresh();
  return gone;
}

/** He comes back after a death: whoever is left of a BEATEN boss's group goes (retired first, then removed), exactly as a load
 *  leaves them out (`applySaveToLevel`): a death and a reload lead to the same world. Returns the ids removed. */
export function removeBeatenGroups<C, A extends RetiringActor<C>>(
  host: { actors: A[] },
  groups: readonly { fortId: number; groupId: number | null; ids: ReadonlySet<number> }[],
  beaten: ReadonlySet<number>,
  ctx: C,
  release: (id: number) => void,
): Set<number> {
  const gone = groups.filter((g) => beaten.has(g.fortId));
  if (!gone.length) return new Set();
  const spawnIds = new Set(gone.flatMap((g) => [...g.ids]));
  const groupIds = new Set(gone.flatMap((g) => (g.groupId === null ? [] : [g.groupId])));
  return replaceGroups<C, A>(host, spawnIds, groupIds, [], ctx, { release, emitDisengage: () => undefined, spawnFresh: () => undefined });
}

/** The actors a group respawn removes: the group's spawn ids, and runtime actors (ids ≥ 10000, e.g. the Bandit King's
 *  reinforcements) carrying one of the groups' groupIds. Never the player. */
export function groupActorIds(actors: readonly { id: number; faction: string; groupId?: number }[], spawnIds: ReadonlySet<number>, groupIds: ReadonlySet<number>): number[] {
  const out: number[] = [];
  for (const a of actors) {
    if (a.faction === 'player') continue;
    if (spawnIds.has(a.id) || (a.id >= 10_000 && a.groupId !== undefined && groupIds.has(a.groupId))) out.push(a.id);
  }
  return out;
}

/**
 * Put the player back at a resume pose: `respawn` (places him, emits playerRespawn with the pose, and resets every
 * hazard-return anchor — shore, last safe ground, checkpoint — to it, PlayerActor contract), then `restore` (full HP +
 * refill). Typed through PlayerActor: no private field is touched, so a rename upstream fails to compile instead of
 * silently skipping the reset. `shrine`: where water or a pit sends him if no safe ground lies near `pos` (the last shrine; without it, the
 * level's start).
 */
export function resumePlayer(p: Pick<PlayerActor, 'respawn' | 'restore'>, pos: Vec3, ctx: SimContext, shrine?: Vec3): void {
  p.respawn(pos, ctx, shrine);
  p.restore?.(ctx);
}

/**
 * A resume starts with NOTHING IN THE AIR: every projectile still in flight when the death beat ends (the player's
 * shuriken or Ink Fire bolt, an archer's arrow, an enemy's throw) is dropped, so nothing released in the previous life
 * can land, hurt or wake anything in the new one. `ProjectileLike` carries no owner, so all are dropped; enemies stand
 * down on `playerRespawn` anyway, and a retiring boss already cuts its own. Called before `resumePlayer`.
 */
export function dropInFlightProjectiles(sim: { projectiles: ProjectileLike[] }): void {
  // the combat kit and the archers' pressure registry keep references to these objects and read alive(): cut each
  // (silent: no event, no fake impact that could alert anything) so every holder sees it dead, then forget them
  for (const p of sim.projectiles) if (p.alive() && isCuttable(p)) p.cut();
  sim.projectiles.length = 0;
}
