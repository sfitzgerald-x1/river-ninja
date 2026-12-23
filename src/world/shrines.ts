// RESUME SHRINES (the mechanics lead, 18:15 / 18:30 / 18:43): `Checkpoint.shrine` points where a death or a reload resumes
// the run (the game marks one reached within 4 m). Placed on the level's main walked line, checked by `shrineProblems`:
//  - each pose is a standing return pose (validateLevel checks every checkpoint against the motor's RETURN_POSE);
//  - ≥ 15 m in plan OUTSIDE every fort's box (the game re-spawns an unbeaten boss's group on resume);
//  - ≥ 3 m from WATER (the water records' own geometry: the distance from each record's centreline segments less its half
//    width — exact, not point samples) and from EVERY ZONE of every kind (its box, in plan and height);
//  - EXACTLY ONE on each intended APPROACH (a named stretch of the main line's arc), in order, never two within 40 m of
//    road; a PENDING approach may hold none, and exempts nothing else; between a shrine and the next no hard line other
//    than the seal of the arena it precedes (and a pending arena's own seal past its approach);
//  - no PLAIN checkpoint within 8 m of a shrine (a plain checkpoint heals within 3 m: the shrine would heal through it);
//  - within 4 m of the main line, facing the way on;
//  - QUIET: no enemy within its own detection reach of the pose (its unaware vision range + 4 m; a seated bandit's
//    vision × 0.6) and none with a line of sight to the pose (eye → chest) within 30 m; an AMBUSHER is blind and
//    passive until its trigger springs, so instead the pose keeps ≥ trigger radius + 4 m from its trigger point.
// Each shrine has a marker beside the road: decor 'stoneLantern' tagged 'resume-shrine' standing on the ground.
// src/world never imports mechanics: the vision ranges are mirrored from src/mechanics/shared/tuning.ts and bandit.ts.
import type { Checkpoint, EnemySpawn, Fort, Level } from '../core/contract';
import { box3, boxesOverlap, type Box3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { FEET_LIFT } from './metrics';

/** A dormant boss's sight (MIRRORED from the boss modules — the world never imports mechanics): range (m, eye to the
 *  body's centre), half-angle of his view cone (°), eye height over his feet. Only bosses whose fort carries a shrine
 *  with activation zones need one. */
export const DORMANT_SIGHT: Record<string, { range: number; halfAngleDeg: number; eye: number }> = {
  banditKing: { range: 22, halfAngleDeg: 70, eye: 2.4 }, // (src/mechanics/bandit/king.ts KING_AI.dormantRange / dormantHalfAngleDeg / eyeHeight)
};
/** How far before the boss's engage ground a walker must already be in the zone (m, plan). */
export const ACTIVATION_MARGIN = 4;

/** The ground (0.5 m cells outside the fort's box) the dormant boss of the fort holding `c` sees: a body's centre (feet +
 *  0.9) within his range, in his view cone, one of its sight points (feet + 0.3 / 0.9 / 1.5 / 1.75) in line of sight. */
export function bossSeenGround(level: Level, phys: PhysicsWorld, c: Checkpoint): { x: number; z: number }[] {
  const f = level.forts.find((q) => c.pos.x >= q.bounds.min.x && c.pos.x <= q.bounds.max.x && c.pos.z >= q.bounds.min.z && c.pos.z <= q.bounds.max.z);
  const boss = f && level.spawns.enemies.find((e) => e.id === f.bossSpawnId);
  const V = boss?.boss ? DORMANT_SIGHT[boss.boss] : undefined;
  if (!f || !boss || !V) return [];
  const eye = { x: boss.pos.x, y: boss.pos.y + V.eye, z: boss.pos.z };
  const out: { x: number; z: number }[] = [];
  const cos = Math.cos((V.halfAngleDeg * Math.PI) / 180);
  for (let x = Math.floor(boss.pos.x - V.range); x <= boss.pos.x + V.range; x += 0.5)
    for (let z = Math.floor(boss.pos.z - V.range); z <= boss.pos.z + V.range; z += 0.5) {
      if (x >= f.bounds.min.x && x <= f.bounds.max.x && z >= f.bounds.min.z && z <= f.bounds.max.z) continue;
      const dx = x - boss.pos.x, dz = z - boss.pos.z;
      const flat = Math.hypot(dx, dz);
      if (flat > 0.3 && (dx * Math.sin(boss.yaw) + dz * Math.cos(boss.yaw)) / flat < cos) continue;
      const gy = phys.groundHeight(x, z, eye.y + 30).y;
      if (Math.hypot(dx, gy + 0.9 - eye.y, dz) > V.range) continue;
      if (!phys.isFree(box3(x - 0.3, gy + 0.3, z - 0.3, x + 0.3, gy + 1.6, z + 0.3))) continue;
      if ([0.3, 0.9, 1.5, 1.75].some((h) => phys.lineOfSight(eye, { x, y: gy + h, z }))) out.push({ x, z });
    }
  return out;
}
/** The activation zones' sight rule (see `bossSeenGround`): the walkable cells outside the fort's box within
 *  ACTIVATION_MARGIN of the seen ground near a zone (within 12 m of it) that the zone does not hold. */
export function activationSightProblems(level: Level, phys: PhysicsWorld, c: Checkpoint): string[] {
  if (!c.activateZones?.length) return [];
  const seen = bossSeenGround(level, phys, c);
  if (!seen.length) return [];
  const f = level.forts.find((q) => c.pos.x >= q.bounds.min.x && c.pos.x <= q.bounds.max.x && c.pos.z >= q.bounds.min.z && c.pos.z <= q.bounds.max.z)!;
  const out: string[] = [];
  const near = (z: Box3, x: number, zz: number, d: number) => Math.hypot(Math.max(z.min.x - x, 0, x - z.max.x), Math.max(z.min.z - zz, 0, zz - z.max.z)) <= d;
  for (const [k, z] of c.activateZones.entries()) {
    const mine = seen.filter((q) => near(z, q.x, q.z, 12));
    if (!mine.length) continue;
    let miss = 0;
    let worst: { x: number; z: number } | null = null;
    const done = new Set<string>();
    for (const q of mine)
      for (let dx = -ACTIVATION_MARGIN; dx <= ACTIVATION_MARGIN; dx += 0.5)
        for (let dz = -ACTIVATION_MARGIN; dz <= ACTIVATION_MARGIN; dz += 0.5) {
          if (Math.hypot(dx, dz) > ACTIVATION_MARGIN) continue;
          const x = q.x + dx, zz = q.z + dz;
          const key = `${x},${zz}`;
          if (done.has(key)) continue;
          done.add(key);
          if (x >= f.bounds.min.x && x <= f.bounds.max.x && zz >= f.bounds.min.z && zz <= f.bounds.max.z) continue;
          if (near(z, x, zz, 0)) continue;
          const gy = phys.groundHeight(x, zz, 80).y;
          if (!phys.isFree(box3(x - 0.3, gy + 0.3, zz - 0.3, x + 0.3, gy + 1.6, zz + 0.3))) continue;
          miss++;
          worst ??= { x, z: zz };
        }
    if (miss) out.push(`activation zone ${k}: ${miss} walkable cells within ${ACTIVATION_MARGIN} m of the ground the dormant boss sees lie outside it (e.g. (${worst!.x}, ${worst!.z})) — a walker is seen before it arms`);
  }
  return out;
}

export const SHRINE = { fortClear: 15, waterClear: 3, zoneClear: 3, pathMax: 4, sight: 30, reachPlus: 4, ambushPlus: 4, eye: 1.55, chest: 1.2, markerTag: 'resume-shrine' } as const;
/** Unaware vision range (m) by class (mirrored: NINJA 16, HEAVY 14, BANDIT 18, ARCHER = NINJA's; a seated bandit × 0.6). */
export const VISION = { ninja: 16, heavy: 14, bandit: 18, archer: 16, phantom: 16, seatedMul: 0.6, boss: 18 } as const;
/** How far a quiet place keeps from an archer's post: her ALERT vision + 5 m (ARCHER.visionRangeAlert 44, mirrored from src/mechanics/shared/tuning.ts;
 *  held equal by ascent/teachingHeavy.test.ts). `short`: the archers of a fort with `shortBows` keep the old bow, 30 m, and the old alert vision, 34 m. */
export const ARCHER_CLEAR = { bow: 44 + 5, short: 34 + 5 } as const;
/** The posts of an enemy's own fort (`EnemySpawn.fortId`) with `Fort.shortBows`: the King's, until it gets its 40 m with screens of its own (the mechanics
 *  lead, 23 December). The field comes off in that change, and this follows it. */
export const archerClear = (level: Level, e: EnemySpawn): number =>
  e.fortId !== undefined && (level.forts.find((f) => f.id === e.fortId) as (Fort & { shortBows?: boolean }) | undefined)?.shortBows ? ARCHER_CLEAR.short : ARCHER_CLEAR.bow;
/** An open fort's shrine: ≥ 2 m outside its courtyard; no archer within `archerClear` of it sees it. */
export const OPEN_FORT_SHRINE = { courtClear: 2 } as const;

export interface ChainPt {
  x: number;
  y: number;
  z: number;
  s: number;
}
/** The main walked line with its arc length (consecutive duplicate points dropped). */
export function chainOf(points: { x: number; y: number; z: number }[]): ChainPt[] {
  const out: ChainPt[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.hypot(p.x - last.x, p.z - last.z) < 1e-6) continue;
    out.push({ x: p.x, y: p.y, z: p.z, s: last ? last.s + Math.hypot(p.x - last.x, p.z - last.z) : 0 });
  }
  return out;
}
/** The point `s` m along the chain and the facing there (yaw 0 = +Z). */
export function chainAt(ch: ChainPt[], s: number): { x: number; z: number; yaw: number } {
  s = Math.max(0, Math.min(ch[ch.length - 1].s, s));
  let k = ch.findIndex((p) => p.s >= s);
  if (k <= 0) k = 1;
  const a = ch[k - 1];
  const b = ch[k];
  const t = (s - a.s) / Math.max(1e-6, b.s - a.s);
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
}
/** Arc length of the chain point nearest (x, z), and its plan distance. */
export function chainArc(ch: ChainPt[], x: number, z: number): { s: number; d: number } {
  let best = { s: 0, d: Infinity };
  for (let i = 1; i < ch.length; i++) {
    const a = ch[i - 1];
    const b = ch[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2));
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d < best.d) best = { s: a.s + Math.sqrt(L2) * t, d };
  }
  return best;
}
/** The first arc length (0.5 m steps) at which the chain enters `box` in plan, or null. */
export function entryArc(ch: ChainPt[], box: Box3): number | null {
  for (let s = 0; s <= ch[ch.length - 1].s; s += 0.5) {
    const p = chainAt(ch, s);
    if (p.x >= box.min.x && p.x <= box.max.x && p.z >= box.min.z && p.z <= box.max.z) return s;
  }
  return null;
}
const planD = (b: Box3, x: number, z: number) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));

/** Plan distance (m) from (x, z) to the nearest water: each water record's ribbon — the distance from its centreline
 *  segments less the half width there (≤ 0 inside the water). Exact for the records' geometry. */
export function waterDistance(level: Level, x: number, z: number): number {
  let best = Infinity;
  for (const r of level.rivers)
    for (let k = 0; k + 1 < r.points.length; k++) {
      const a = r.points[k];
      const b = r.points[k + 1];
      const dx = b.x - a.x;
      const dz = b.y - a.y;
      const L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.y) * dz) / L2));
      const d = Math.hypot(a.x + dx * t - x, a.y + dz * t - z) - (r.widths[k] + (r.widths[k + 1] - r.widths[k]) * t) / 2;
      if (d < best) best = d;
    }
  return best;
}
/** The distance (m) from a standing body at (x, y, z) to a zone's box (0 when they overlap). */
export function zoneDistance(b: Box3, x: number, y: number, z: number): number {
  const gx = Math.max(b.min.x - (x + 0.35), 0, x - 0.35 - b.max.x);
  const gy = Math.max(b.min.y - (y + 1.8), 0, y - b.max.y);
  const gz = Math.max(b.min.z - (z + 0.35), 0, z - 0.35 - b.max.z);
  return Math.hypot(gx, gy, gz);
}

/** Does the segment a → b pass through the box's x/z footprint (sampled every 0.25 m)? */
function segHits(a: { x: number; z: number }, b: { x: number; z: number }, z: Box3): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
  for (let i = 0; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n, zz = a.z + ((b.z - a.z) * i) / n;
    if (x >= z.min.x && x <= z.max.x && zz >= z.min.z && zz <= z.max.z) return true;
  }
  return false;
}

/** An enemy's detection reach (m): its unaware vision + 4 (seated bandits × 0.6); 0 for an ambusher (see below). */
export function detectionReach(e: EnemySpawn): number {
  const cls = (e as { class?: string }).class ?? (e.kind === 'shogun' ? 'boss' : 'ninja');
  const v = (VISION as Record<string, number>)[cls] ?? VISION.ninja;
  return v * (e.rest === 'sit' ? VISION.seatedMul : 1) + SHRINE.reachPlus;
}

/** ONE NAMED EXCEPTION to a resume shrine's quiet rule: the post archers of the fort it precedes are ignored — for the
 *  FORT SHRINE only (the lead's ruling on the user's resume bug: its stand at the toll bridge's near end is in sight of
 *  the gatehouse stub's post, 20–25 m across the river, and no stand near the bridgehead escapes it). Not a general rule:
 *  an archer CAN draw before its boss engages (archer.ts); here it was measured — 0 arrows at the bridgehead and both
 *  entries before the King engages, and the reviewer's 25 s idle probe at the stand. Any other shrine: every archer counts. */
/** NAMED MARKER SPOTS (tried first by `findShrineAt`): the Fort shrine stands on the toll road where it bends west toward the
 *  King's fort, and its first default spot (+1.6 m east) put its stone lantern inside the road's worn 3.6 m (0.9 m off the
 *  line) — the user: "move this lantern more to the side of the path". Its spot: the bend's OUTER (north-east) side,
 *  ≈ 1.25 m beyond the worn edge (3.05 m off the line on both layouts), ≥ 0.7 m clear of the edge rocks on seeds 1–3, 2.9 m
 *  from the shrine; the paving and its edge rocks unchanged. */
export const SHRINE_MARKER_AT: Readonly<Record<string, { x: number; z: number }>> = { 'Fort shrine': { x: 36.9, z: -142.8 } };
export const SHRINE_POST_ARCHER_EXEMPT: Readonly<Record<string, number>> = { 'Fort shrine': 1 };

/** Why a shrine at (x, y, z) breaks the rules (null: it does not). `y` = the feet. `name`: the shrine's (for its named
 *  exception, SHRINE_POST_ARCHER_EXEMPT). */
export function shrineSpotProblem(level: Level, phys: PhysicsWorld, ch: ChainPt[], x: number, y: number, z: number, ignoreZone: (z: Level['zones'][number]) => boolean = () => false, openForts: readonly number[] = [], name?: string): string | null {
  // INSIDE AN OPEN FORT (A1, the King's ruined fort — the lead's ruling ii: its shrine stands inside the gate, in a
  // quiet corner): its box and the main-line distance do not apply; instead the stand is ≥ 2 m outside the courtyard
  // the boss engages in, and NO archer within its alert vision + 5 m has a line of sight to it (a post never sees it)
  const host = level.forts.find((f) => openForts.includes(f.id) && planD(f.bounds, x, z) <= 0);
  if (host) {
    const c = host.courtyard;
    const out = Math.max(c.min.x - x, x - c.max.x, c.min.z - z, z - c.max.z);
    if (out < OPEN_FORT_SHRINE.courtClear) return `${out.toFixed(1)} m outside fort ${host.id}'s courtyard (≥ ${OPEN_FORT_SHRINE.courtClear}: the boss engages there)`;
    for (const e of level.spawns.enemies) {
      if ((e as { class?: string }).class !== 'archer') continue;
      const d = Math.hypot(e.pos.x - x, e.pos.z - z), clear = archerClear(level, e);
      if (d < clear && phys.lineOfSight({ x: e.pos.x, y: e.pos.y + SHRINE.eye, z: e.pos.z }, { x, y: y + SHRINE.chest, z })) return `archer ${e.id} sees it from ${d.toFixed(1)} m (its post: none within ${clear})`;
    }
  }
  for (const f of level.forts) {
    if (f === host) continue;
    const d = planD(f.bounds, x, z);
    if (d < SHRINE.fortClear) return `${d.toFixed(1)} m from fort ${f.id}'s box (≥ ${SHRINE.fortClear})`;
  }
  const wd = waterDistance(level, x, z);
  if (wd < SHRINE.waterClear) return `${Math.max(0, wd).toFixed(2)} m from water (≥ ${SHRINE.waterClear})`;
  const r = SHRINE.zoneClear;
  const near = box3(x - 0.35 - r, y - r, z - 0.35 - r, x + 0.35 + r, y + 1.8 + r, z + 0.35 + r);
  for (const zn of level.zones) {
    if (ignoreZone(zn) || !boxesOverlap(zn.box, near)) continue; // (a cheap reject first; the rule is the true distance)
    const d = zoneDistance(zn.box, x, y, z);
    if (d < r) return `${d.toFixed(2)} m from a ${zn.kind} zone (${zn.id}${zn.tag ? ` '${zn.tag}'` : ''}) (≥ ${r})`;
  }
  const c = chainArc(ch, x, z);
  if (!host && c.d > SHRINE.pathMax) return `${c.d.toFixed(1)} m off the main line (≤ ${SHRINE.pathMax})`;
  return enemyReachProblem(level, phys, x, y, z, true, undefined, name !== undefined ? SHRINE_POST_ARCHER_EXEMPT[name] : undefined);
}

/**
 * THE QUIET RULE shared by resume shrines and debug starts: no enemy (at its spawn or any patrol point) within its
 * detection reach of the pose, and no ambush trigger within its radius + 4 m; with `sight`, also no enemy with a line of
 * sight (eye → chest) within 30 m. (Bosses are exempt: a boss engages by its arena, not by detection — `kind: 'shogun'`.)
 */
export function enemyReachProblem(level: Level, phys: PhysicsWorld | null, x: number, y: number, z: number, sight: boolean, exemptGroup?: number, exemptArchersOfFort?: number): string | null {
  const chest = { x, y: y + SHRINE.chest, z };
  for (const e of level.spawns.enemies) {
    if (e.kind === 'shogun' || e.groupId === exemptGroup) continue;
    // (the named exception: the Fort shrine ignores fort 1's post archers — SHRINE_POST_ARCHER_EXEMPT)
    if (exemptArchersOfFort !== undefined && (e as { class?: string }).class === 'archer' && e.fortId === exemptArchersOfFort) continue;
    if (e.ambush) {
      const d = Math.hypot(e.ambush.at.x - x, e.ambush.at.z - z);
      if (d < e.ambush.radius + SHRINE.ambushPlus) return `${d.toFixed(1)} m from ambusher ${e.id}'s trigger (≥ ${e.ambush.radius + SHRINE.ambushPlus})`;
      continue;
    }
    for (const p of [e.pos, ...(e.patrol ?? [])]) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < detectionReach(e)) return `enemy ${e.id} ${d.toFixed(1)} m away (within its detection reach ${detectionReach(e).toFixed(1)})`;
      if (sight && phys && d < SHRINE.sight && phys.lineOfSight({ x: p.x, y: p.y + SHRINE.eye, z: p.z }, chest)) return `enemy ${e.id} sees it from ${d.toFixed(1)} m`;
    }
  }
  return null;
}

/** An enemy's unaware vision range (m) — seated bandits × 0.6 (no margin: the debug starts' rule). */
export function visionOf(e: EnemySpawn): number {
  const cls = (e as { class?: string }).class ?? (e.kind === 'shogun' ? 'boss' : 'ninja');
  return ((VISION as Record<string, number>)[cls] ?? VISION.ninja) * (e.rest === 'sit' ? VISION.seatedMul : 1);
}
/** Debug starts: an ARENA ENTRY's own fight (its fort, the groups spawned inside its bounds). */
export interface ArenaStart { fortId: number; courtyard: Box3; exempt: Set<number> }
/**
 * THE DEBUG START RULE (the lead's ruling): a TRAVEL start is quiet when no enemy (spawn or patrol point) is within its
 * vision range WITH a line of sight (eye → the start's chest), and no ambush trigger is within its radius + 4 m. An ARENA
 * ENTRY exempts its own fight's groups; any other enemy must not be within 6 m, nor within its vision with a line of
 * sight (a start may begin a fight, not one already lost); and the boss is dormant there (the pose is outside the
 * courtyard he engages in). Bosses never count (they engage by their arena).
 */
export function quietStartProblem(level: Level, phys: PhysicsWorld, x: number, y: number, z: number, arena?: ArenaStart): string | null {
  if (arena && x >= arena.courtyard.min.x && x <= arena.courtyard.max.x && z >= arena.courtyard.min.z && z <= arena.courtyard.max.z) return `inside fort ${arena.fortId}'s courtyard (the boss would engage at once)`;
  const chest = { x, y: y + SHRINE.chest, z };
  for (const e of level.spawns.enemies) {
    if (e.kind === 'shogun' || arena?.exempt.has(e.groupId)) continue;
    if (e.ambush) {
      const d = Math.hypot(e.ambush.at.x - x, e.ambush.at.z - z);
      if (d < e.ambush.radius + SHRINE.ambushPlus) return `${d.toFixed(1)} m from ambusher ${e.id}'s trigger (≥ ${e.ambush.radius + SHRINE.ambushPlus})`;
      continue;
    }
    for (const p of [e.pos, ...(e.patrol ?? [])]) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (arena && d < 6) return `enemy ${e.id} ${d.toFixed(1)} m away (≥ 6)`;
      if (d < visionOf(e) && phys.lineOfSight({ x: p.x, y: p.y + SHRINE.eye, z: p.z }, chest)) return `enemy ${e.id} sees it from ${d.toFixed(1)} m (vision ${visionOf(e).toFixed(1)})`;
    }
  }
  return null;
}
/** The arena-entry context of fort `i` (its courtyard; the groups of every enemy spawned inside its bounds). */
export function arenaStartOf(level: Level, i: number): ArenaStart | undefined {
  const f = level.forts[i];
  if (!f) return undefined;
  const inB = (p: { x: number; z: number }) => p.x >= f.bounds.min.x && p.x <= f.bounds.max.x && p.z >= f.bounds.min.z && p.z <= f.bounds.max.z;
  return { fortId: f.id, courtyard: f.courtyard, exempt: new Set(level.spawns.enemies.filter((e) => inB(e.pos)).map((e) => e.groupId)) };
}

/** Stealth zones a shrine's clearing may cut back (the bamboo and tall grass line the roads); hazard and fort zones never. */
export const CARVABLE = (z: Level['zones'][number]) => z.kind === 'thicket' || z.kind === 'grass';
/** A shrine's CLEARING: the square SHRINE.zoneClear m round its standing body. Every carvable zone is cut back out of it
 *  (the remaining pieces kept where they are ≥ 1 m wide and still hold one cane per 16 m² in them or within 2 m — the
 *  thicket support rule), and the bamboo canes standing in it go. Returns the zones cut. */
export function carveClearing(level: Level, x: number, z: number): number {
  const r = SHRINE.zoneClear + 0.35 + 0.05;
  const cl = { x0: x - r, x1: x + r, z0: z - r, z1: z + r };
  const inCl = (px: number, pz: number) => px > cl.x0 && px < cl.x1 && pz > cl.z0 && pz < cl.z1;
  level.decor = level.decor.filter((d) => !(d.kind === 'bamboo' && inCl(d.pos.x, d.pos.z)));
  const canes = level.decor.filter((d) => d.kind === 'bamboo');
  let cut = 0;
  let nextId = Math.max(0, ...level.zones.map((q) => q.id)) + 1;
  const out: Level['zones'] = [];
  for (const zn of level.zones) {
    const b = zn.box;
    if (!CARVABLE(zn) || b.max.x <= cl.x0 || b.min.x >= cl.x1 || b.max.z <= cl.z0 || b.min.z >= cl.z1) {
      out.push(zn);
      continue;
    }
    cut++;
    // the box minus the clearing: up to four pieces (west, east strips full depth; north, south between them)
    const pieces = [
      [b.min.x, b.min.z, Math.min(b.max.x, cl.x0), b.max.z],
      [Math.max(b.min.x, cl.x1), b.min.z, b.max.x, b.max.z],
      [Math.max(b.min.x, cl.x0), b.min.z, Math.min(b.max.x, cl.x1), Math.min(b.max.z, cl.z0)],
      [Math.max(b.min.x, cl.x0), Math.max(b.min.z, cl.z1), Math.min(b.max.x, cl.x1), b.max.z],
    ];
    let first = true;
    for (const [x0, z0, x1, z1] of pieces) {
      if (x1 - x0 < 1 || z1 - z0 < 1) continue;
      if (zn.kind === 'thicket') {
        const n = canes.filter((c) => c.pos.x >= x0 - 2 && c.pos.x <= x1 + 2 && c.pos.z >= z0 - 2 && c.pos.z <= z1 + 2).length;
        if (n < 1 || n * 16 < (x1 - x0) * (z1 - z0)) continue;
      }
      out.push({ ...zn, id: first ? zn.id : nextId++, box: box3(x0, b.min.y, z0, x1, b.max.y, z1) });
      first = false;
    }
  }
  level.zones = out;
  return cut;
}

/** The feet on a level stand at (x, z): the highest ground under the footprint, its centre within 0.04 of it. */
function stand(phys: PhysicsWorld, x: number, z: number): number | null {
  const top0 = phys.terrainHeight(x, z) + 6;
  const g = Math.max(...[[0, 0], [-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]].map(([dx, dz]) => phys.groundHeight(x + dx, z + dz, top0).y));
  if (g - phys.groundHeight(x, z, top0).y > 0.04) return null;
  return g;
}

/**
 * Place a resume shrine on the main line: the first arc length in `order` (metres along the chain) whose spot stands
 * level and breaks no rule. Returns the checkpoint (not yet added) and its marker's spot, or a reason.
 */
export function findShrine(level: Level, phys: PhysicsWorld, ch: ChainPt[], name: string, order: number[]): { cp: Omit<Checkpoint, 'id'>; marker: { x: number; y: number; z: number; yaw: number }; s: number } | { why: string } {
  const whys = new Map<string, number>();
  const note = (w: string) => whys.set(w, (whys.get(w) ?? 0) + 1);
  for (const s of order) {
    if (s < 0 || s > ch[ch.length - 1].s) continue;
    const p = chainAt(ch, s);
    const g = stand(phys, p.x, p.z);
    if (g === null) {
      note('not a level stand');
      continue;
    }
    const bad = shrineSpotProblem(level, phys, ch, p.x, g + FEET_LIFT, p.z, CARVABLE, [], name);
    if (bad) {
      note(bad.replace(/[0-9.]+ m (from|away)/, '… m $1').replace(/from [0-9.]+ m/, 'from … m'));
      continue;
    }
    // the marker: a stone lantern beside the road (≈ 2.6 m off the line), on the ground, on the side with free footing
    let marker: { x: number; y: number; z: number; yaw: number } | null = null;
    // (2.6 m off the line on either side first; then nearer or farther — a narrow island's edge)
    for (const [side, off] of [[1, 2.6], [-1, 2.6], [1, 2], [-1, 2], [1, 1.6], [-1, 1.6], [1, 3.2], [-1, 3.2]]) {
      const mx = p.x + Math.cos(p.yaw) * off * side;
      const mz = p.z - Math.sin(p.yaw) * off * side;
      const my = phys.terrainHeight(mx, mz);
      if (phys.waterAt(mx, mz) || Math.abs(my - g) > 1 || !phys.isFree(box3(mx - 0.4, my + 0.05, mz - 0.4, mx + 0.4, my + 2.2, mz + 0.4))) continue;
      marker = { x: mx, y: my, z: mz, yaw: p.yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2) };
      break;
    }
    if (!marker) {
      note('no free ground beside the road for its marker');
      continue;
    }
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    return { cp: { shrine: true, name, yaw: r3(p.yaw), pos: { x: r3(p.x), y: r3(g + FEET_LIFT), z: r3(p.z) } }, marker, s };
  }
  return { why: `${name} (arc ${order[0]?.toFixed(0)}…): ${[...whys].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w, n]) => `${w} ×${n}`).join('; ') || 'no candidate'}` };
}

/** A shrine at one of `spots` (an open fort's designated quiet corners), in order: the first that keeps every rule
 *  (`openForts` applied), its marker beside it on free ground, facing the way on at its arc. */
export function findShrineAt(level: Level, phys: PhysicsWorld, ch: ChainPt[], name: string, spots: readonly { x: number; z: number }[], openForts: readonly number[]): { cp: Omit<Checkpoint, 'id'>; marker: { x: number; y: number; z: number; yaw: number }; s: number } | { why: string } {
  const whys: string[] = [];
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  for (const q of spots) {
    const g = stand(phys, q.x, q.z);
    if (g === null) { whys.push(`(${q.x}, ${q.z}): not a level stand`); continue; }
    const bad = shrineSpotProblem(level, phys, ch, q.x, g + FEET_LIFT, q.z, CARVABLE, openForts, name);
    if (bad) { whys.push(`(${q.x}, ${q.z}): ${bad}`); continue; }
    const s = chainArc(ch, q.x, q.z).s;
    const yaw = chainAt(ch, s + 1).yaw;
    let marker: { x: number; y: number; z: number; yaw: number } | null = null;
    // (a NAMED marker spot first, where one is given — the user: the Fort shrine's lantern stood in the toll road's bend)
    const named = SHRINE_MARKER_AT[name];
    for (const [dx, dz] of [...(named ? [[named.x - q.x, named.z - q.z]] : []), [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6], [2.4, 0], [-2.4, 0]]) {
      const mx = q.x + dx, mz = q.z + dz, my = phys.terrainHeight(mx, mz);
      if (phys.waterAt(mx, mz) || Math.abs(my - g) > 1 || !phys.isFree(box3(mx - 0.4, my + 0.05, mz - 0.4, mx + 0.4, my + 2.2, mz + 0.4))) continue;
      marker = { x: mx, y: my, z: mz, yaw };
      break;
    }
    if (!marker) { whys.push(`(${q.x}, ${q.z}): no free ground beside it for its marker`); continue; }
    return { cp: { shrine: true, name, yaw: r3(yaw), pos: { x: r3(q.x), y: r3(g + FEET_LIFT), z: r3(q.z) } }, marker, s };
  }
  return { why: `${name}: ${whys.join('; ') || 'no spot'}` };
}

/** Candidate arc lengths (0.25 m apart): the preferred window [a, b] from its middle outward, then the fallback [c, a) backward. */
export function shrineOrder(a: number, b: number, c: number): number[] {
  const out: number[] = [];
  const mid = (a + b) / 2;
  for (let k = 0; k <= (b - a) / 0.5 + 1; k++) for (const sg of k ? [-1, 1] : [1]) {
    const s = mid + sg * k * 0.25;
    if (s >= a && s <= b) out.push(s);
  }
  for (let s = a - 0.25; s >= c; s -= 0.25) out.push(s); // (0.25 m: a narrow stand — the pond island's — is not stepped over)
  return out;
}

/** An intended APPROACH: the shrine named `name` stands on the main line's arc in [s0, s1]; `fort` = the arena it
 *  precedes (none for a mid-leg shrine). */
export interface ShrineApproach {
  name: string;
  s0: number;
  s1: number;
  fort?: number;
}
export const SHRINE_GAP = 40; // m of road between any two shrines
export const PLAIN_CLEAR = 8; // m: no plain checkpoint this near a shrine

/** The rules over the level's shrines (the poses' return-pose rule is validateLevel's). `ch` = the main walked line;
 *  `approaches` in route order; `pendingForts`: arenas whose approach shrine is not placed yet — that approach may be
 *  empty, and that arena's own seal may lie between the shrines either side of it; nothing else is exempt. */
export function shrineProblems(level: Level, phys: PhysicsWorld, ch: ChainPt[], approaches: ShrineApproach[], pendingForts: number[] = [], openForts: readonly number[] = []): string[] {
  const out: string[] = [];
  const shrines = level.checkpoints.filter((c) => c.shrine);
  const arcs = shrines.map((c) => chainArc(ch, c.pos.x, c.pos.z).s);
  const nm = (i: number) => `shrine ${shrines[i].id} '${shrines[i].name ?? ''}'`;
  // coverage: each shrine on one approach, named for it; exactly one per approach (none allowed only where pending)
  const on = shrines.map((_, i) => approaches.findIndex((a) => arcs[i] >= a.s0 - 1e-6 && arcs[i] <= a.s1 + 1e-6));
  shrines.forEach((c, i) => {
    if (on[i] < 0) out.push(`${nm(i)}: on no intended approach (arc ${arcs[i].toFixed(1)})`);
    else if (c.name !== approaches[on[i]].name) out.push(`${nm(i)}: stands on the approach of '${approaches[on[i]].name}' (arc ${approaches[on[i]].s0.toFixed(0)}…${approaches[on[i]].s1.toFixed(0)})`);
  });
  approaches.forEach((a, k) => {
    const n = on.filter((q) => q === k).length;
    const pending = a.fort !== undefined && pendingForts.includes(a.fort);
    if (n > 1) out.push(`approach '${a.name}': ${n} shrines (exactly one)`);
    if (n === 0 && !pending) out.push(`approach '${a.name}' (arc ${a.s0.toFixed(0)}…${a.s1.toFixed(0)}): no shrine`);
  });
  shrines.forEach((c, i) => {
    const at = nm(i);
    if (!c.name) out.push(`${at}: no name`);
    if (c.yaw === undefined || !Number.isFinite(c.yaw)) out.push(`${at}: no facing`);
    else {
      const p = chainAt(ch, arcs[i] + 1);
      const dy = Math.abs(((c.yaw - p.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (dy > Math.PI / 3) out.push(`${at}: faces ${((dy * 180) / Math.PI).toFixed(0)}° off the way on`);
    }
    const bad = shrineSpotProblem(level, phys, ch, c.pos.x, c.pos.y, c.pos.z, undefined, openForts, c.name);
    if (bad) out.push(`${at}: ${bad}`);
    if (!level.decor.some((d) => d.kind === 'stoneLantern' && d.tag === SHRINE.markerTag && Math.hypot(d.pos.x - c.pos.x, d.pos.z - c.pos.z) < 4)) out.push(`${at}: no marker ('stoneLantern' '${SHRINE.markerTag}') within 4 m`);
    if (i > 0 && !(arcs[i] > arcs[i - 1])) out.push(`${at}: out of route order (arc ${arcs[i].toFixed(1)} ≤ the previous shrine's ${arcs[i - 1].toFixed(1)})`);
    for (let j = 0; j < i; j++) if (Math.abs(arcs[i] - arcs[j]) < SHRINE_GAP) out.push(`${at}: ${Math.abs(arcs[i] - arcs[j]).toFixed(1)} m of road from ${nm(j)} (≥ ${SHRINE_GAP})`);
    // its ACTIVATION ZONES (Checkpoint.activateZones): each holds a point of the main line (the player walks through it),
    // stands ≥ 2 m outside every boss's courtyard (it arms the shrine BEFORE a fight can start) and holds no spawn
    // (the lead's wording: at least ONE zone holds a point of the main line; every zone stands ≥ 2 m outside every
    // courtyard, holds no spawn and passes the sight rule)
    const offLine: number[] = [];
    for (const [k, z] of (c.activateZones ?? []).entries()) {
      const inside = (x: number, zz: number) => x >= z.min.x && x <= z.max.x && zz >= z.min.z && zz <= z.max.z;
      if (!ch.some((q) => inside(q.x, q.z)) && !ch.some((q, i) => i > 0 && segHits(ch[i - 1], q, z))) offLine.push(k);
      for (const f of level.forts) {
        const g = Math.max(f.courtyard.min.x - z.max.x, z.min.x - f.courtyard.max.x, f.courtyard.min.z - z.max.z, z.min.z - f.courtyard.max.z);
        if (g < 2 - 1e-6) out.push(`${at}: activation zone ${k} is ${g.toFixed(1)} m outside fort ${f.id}'s courtyard (≥ 2: it must arm before the fight)`);
      }
      const sp = level.spawns.enemies.find((e) => inside(e.pos.x, e.pos.z) && e.pos.y >= z.min.y - 2 && e.pos.y <= z.max.y + 2);
      if (sp) out.push(`${at}: activation zone ${k} holds enemy ${sp.id}'s spawn`);
    }
    if (c.activateZones?.length && offLine.length === c.activateZones.length) out.push(`${at}: activation zone ${offLine.join(', ')} holds no point of the main line (at least one must)`);
    // … and it ARMS BEFORE THE BOSS CAN SEE HIM (the captain's Sol read of #289): every walkable cell outside the fort's
    // box within ACTIVATION_MARGIN (plan) of the ground the dormant boss sees, beside a zone, lies in that zone — so a
    // player walking in crosses ≥ 4 m of zone before he is seen
    for (const miss of activationSightProblems(level, phys, c)) out.push(`${at}: ${miss}`);
    for (const p of level.checkpoints.filter((q) => !q.shrine)) {
      const d = Math.hypot(p.pos.x - c.pos.x, p.pos.z - c.pos.z);
      if (d < PLAIN_CLEAR) out.push(`${at}: plain checkpoint ${p.id} ${d.toFixed(1)} m away (≥ ${PLAIN_CLEAR}: it would heal through the shrine)`);
    }
  });
  // hard lines between consecutive shrines (and after the last): only the arena the earlier one precedes, plus a pending
  // arena's own seal when that arena's entry lies between them
  const seals = level.forts.flatMap((f) => (f.seal ?? []).map((b) => ({ fort: f.id, s: chainArc(ch, (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2).s })));
  const entries = level.forts.map((f) => ({ fort: f.id, s: entryArc(ch, f.bounds) })).filter((e): e is { fort: number; s: number } => e.s !== null).sort((a, b) => a.s - b.s);
  for (let i = 0; i < shrines.length; i++) {
    const s0 = arcs[i];
    const s1 = i + 1 < shrines.length ? arcs[i + 1] : Infinity;
    const allowed = new Set<number>();
    const next = entries.find((e) => e.s > s0);
    if (next) allowed.add(next.fort);
    // a shrine INSIDE an open fort stands before that fort's own seal (the way on out of it)
    for (const f of level.forts) if (openForts.includes(f.id) && planD(f.bounds, shrines[i].pos.x, shrines[i].pos.z) <= 0) allowed.add(f.id);
    for (const e of entries) if (pendingForts.includes(e.fort) && e.s > s0 && e.s < s1) allowed.add(e.fort);
    for (const q of seals.filter((q) => q.s > s0 && q.s < s1))
      if (!allowed.has(q.fort)) out.push(`${nm(i)}: fort ${q.fort}'s hard line (arc ${q.s.toFixed(0)}) lies between it and the next shrine (only fort ${[...allowed].join(' / ') || 'none'}'s may)`);
  }
  return out;
}

/** Place the shrines `plan` on the level (checkpoints with `shrine: true` + their stone-lantern markers), in order;
 *  returns why any could not be placed. */
export function addShrines(level: Level, phys: PhysicsWorld, ch: ChainPt[], plan: { name: string; order: number[]; spots?: readonly { x: number; z: number }[] }[], openForts: readonly number[] = []): string[] {
  const misses: string[] = [];
  let id = Math.max(0, ...level.checkpoints.map((c) => c.id)) + 1;
  let did = Math.max(0, ...level.decor.map((d) => d.id)) + 1;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  for (const p of plan) {
    const r = p.spots ? findShrineAt(level, phys, ch, p.name, p.spots, openForts) : findShrine(level, phys, ch, p.name, p.order);
    if ('why' in r) {
      misses.push(r.why);
      continue;
    }
    carveClearing(level, r.cp.pos.x, r.cp.pos.z);
    level.checkpoints.push({ id: id++, ...r.cp });
    level.decor.push({ id: did++, kind: 'stoneLantern', tag: SHRINE.markerTag, pos: { x: r3(r.marker.x), y: r3(r.marker.y), z: r3(r.marker.z) }, yaw: r3(r.marker.yaw), scale: 1, seed: id });
  }
  return misses;
}
