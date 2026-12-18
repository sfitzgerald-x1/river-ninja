// RESUME SHRINES (the mechanics lead, 18:15 / 18:30 / 18:43): `Checkpoint.shrine` points where a death or a reload resumes
// the run (the game marks one reached within 4 m). Placed on the level's main walked line, checked by `shrineProblems`:
//  - each pose is a standing return pose (validateLevel checks every checkpoint against the motor's RETURN_POSE);
//  - ≥ 15 m in plan OUTSIDE every fort's box (the game re-spawns an unbeaten boss's group on resume);
//  - ≥ 3 m from water and from every hazard / fort-interior zone, and inside no zone at all;
//  - within 4 m of the main line, in route order, facing the way on; between a shrine and the next no hard line other
//    than the seal of the arena it precedes;
//  - QUIET: no enemy within its own detection reach of the pose (its unaware vision range + 4 m; a seated bandit's
//    vision × 0.6) and none with a line of sight to the pose (eye → chest) within 30 m; an AMBUSHER is blind and
//    passive until its trigger springs, so instead the pose keeps ≥ trigger radius + 4 m from its trigger point.
// Each shrine has a marker beside the road: decor 'stoneLantern' tagged 'resume-shrine' standing on the ground.
// src/world never imports mechanics: the vision ranges are mirrored from src/mechanics/shared/tuning.ts and bandit.ts.
import type { Checkpoint, EnemySpawn, Level } from '../core/contract';
import { box3, boxesOverlap, type Box3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { FEET_LIFT } from './metrics';

export const SHRINE = { fortClear: 15, waterClear: 3, zoneClear: 3, pathMax: 4, sight: 30, reachPlus: 4, ambushPlus: 4, eye: 1.55, chest: 1.2, markerTag: 'resume-shrine' } as const;
/** Unaware vision range (m) by class (mirrored: NINJA 16, HEAVY 14, BANDIT 18, ARCHER = NINJA's; a seated bandit × 0.6). */
export const VISION = { ninja: 16, heavy: 14, bandit: 18, archer: 16, phantom: 16, seatedMul: 0.6, boss: 18 } as const;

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

/** An enemy's detection reach (m): its unaware vision + 4 (seated bandits × 0.6); 0 for an ambusher (see below). */
export function detectionReach(e: EnemySpawn): number {
  const cls = (e as { class?: string }).class ?? (e.kind === 'shogun' ? 'boss' : 'ninja');
  const v = (VISION as Record<string, number>)[cls] ?? VISION.ninja;
  return v * (e.rest === 'sit' ? VISION.seatedMul : 1) + SHRINE.reachPlus;
}

/** Why a shrine at (x, y, z) breaks the rules (null: it does not). `y` = the feet. */
export function shrineSpotProblem(level: Level, phys: PhysicsWorld, ch: ChainPt[], x: number, y: number, z: number): string | null {
  for (const f of level.forts) {
    const d = planD(f.bounds, x, z);
    if (d < SHRINE.fortClear) return `${d.toFixed(1)} m from fort ${f.id}'s box (≥ ${SHRINE.fortClear})`;
  }
  for (let r = 0; r <= SHRINE.waterClear; r += 1)
    for (let a = 0; a < (r ? 12 : 1); a++) {
      const w = phys.waterAt(x + Math.sin((a * Math.PI) / 6) * r, z + Math.cos((a * Math.PI) / 6) * r);
      if (w) return `water within ${r} m`;
    }
  const body = box3(x - 0.35, y, z - 0.35, x + 0.35, y + 1.8, z + 0.35);
  for (const zn of level.zones) {
    if (boxesOverlap(zn.box, body)) return `inside a ${zn.kind} zone (${zn.id})`;
    // (3 m in 3D: the whole-map kill plane far below is no neighbour)
    const near = box3(x - SHRINE.zoneClear, y - SHRINE.zoneClear, z - SHRINE.zoneClear, x + SHRINE.zoneClear, y + 1.8 + SHRINE.zoneClear, z + SHRINE.zoneClear);
    if ((zn.kind === 'deepWater' || zn.kind === 'killVolume' || zn.kind === 'fortInterior') && boxesOverlap(zn.box, near)) return `within ${SHRINE.zoneClear} m of a ${zn.kind} zone (${zn.id} '${zn.tag ?? ''}')`;
  }
  const c = chainArc(ch, x, z);
  if (c.d > SHRINE.pathMax) return `${c.d.toFixed(1)} m off the main line (≤ ${SHRINE.pathMax})`;
  const chest = { x, y: y + SHRINE.chest, z };
  for (const e of level.spawns.enemies) {
    if (e.ambush) {
      const d = Math.hypot(e.ambush.at.x - x, e.ambush.at.z - z);
      if (d < e.ambush.radius + SHRINE.ambushPlus) return `${d.toFixed(1)} m from ambusher ${e.id}'s trigger (≥ ${e.ambush.radius + SHRINE.ambushPlus})`;
      continue;
    }
    for (const p of [e.pos, ...(e.patrol ?? [])]) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < detectionReach(e)) return `enemy ${e.id} ${d.toFixed(1)} m away (within its detection reach ${detectionReach(e).toFixed(1)})`;
      if (d < SHRINE.sight && phys.lineOfSight({ x: p.x, y: p.y + SHRINE.eye, z: p.z }, chest)) return `enemy ${e.id} sees it from ${d.toFixed(1)} m`;
    }
  }
  return null;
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
    const bad = shrineSpotProblem(level, phys, ch, p.x, g + FEET_LIFT, p.z);
    if (bad) {
      note(bad.replace(/[0-9.]+ m (from|away)/, '… m $1').replace(/from [0-9.]+ m/, 'from … m'));
      continue;
    }
    // the marker: a stone lantern beside the road (≈ 2.6 m off the line), on the ground, on the side with free footing
    let marker: { x: number; y: number; z: number; yaw: number } | null = null;
    for (const side of [1, -1]) {
      const mx = p.x + Math.cos(p.yaw) * 2.6 * side;
      const mz = p.z - Math.sin(p.yaw) * 2.6 * side;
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

/** Candidate arc lengths: the preferred window [a, b] from its middle outward, then the fallback [c, a) backward. */
export function shrineOrder(a: number, b: number, c: number): number[] {
  const out: number[] = [];
  const mid = (a + b) / 2;
  for (let k = 0; k <= (b - a) / 0.5 + 1; k++) for (const sg of k ? [-1, 1] : [1]) {
    const s = mid + sg * k * 0.25;
    if (s >= a && s <= b) out.push(s);
  }
  for (let s = a - 0.5; s >= c; s -= 0.5) out.push(s);
  return out;
}

/** The rules over the level's shrines (the poses' return-pose rule is validateLevel's). `ch` = the main walked line;
 *  `pendingForts`: arenas whose approach shrine is not placed yet (declared, so the gap is visible in the code). */
export function shrineProblems(level: Level, phys: PhysicsWorld, ch: ChainPt[], expect?: number, pendingForts: number[] = []): string[] {
  const out: string[] = [];
  const shrines = level.checkpoints.filter((c) => c.shrine);
  if (expect !== undefined && shrines.length !== expect) out.push(`resume shrines: ${shrines.length} (expected ${expect})`);
  const arcs = shrines.map((c) => chainArc(ch, c.pos.x, c.pos.z).s);
  shrines.forEach((c, i) => {
    const at = `shrine ${c.id} '${c.name ?? ''}'`;
    if (!c.name) out.push(`${at}: no name`);
    if (c.yaw === undefined || !Number.isFinite(c.yaw)) out.push(`${at}: no facing`);
    else {
      const p = chainAt(ch, arcs[i] + 1);
      let dy = Math.abs(((c.yaw - p.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (dy > Math.PI / 3) out.push(`${at}: faces ${((dy * 180) / Math.PI).toFixed(0)}° off the way on`);
      dy = 0;
    }
    const bad = shrineSpotProblem(level, phys, ch, c.pos.x, c.pos.y, c.pos.z);
    if (bad) out.push(`${at}: ${bad}`);
    if (!level.decor.some((d) => d.kind === 'stoneLantern' && d.tag === SHRINE.markerTag && Math.hypot(d.pos.x - c.pos.x, d.pos.z - c.pos.z) < 4)) out.push(`${at}: no marker ('stoneLantern' '${SHRINE.markerTag}') within 4 m`);
    if (i > 0 && !(arcs[i] > arcs[i - 1])) out.push(`${at}: out of route order (arc ${arcs[i].toFixed(1)} ≤ the previous shrine's ${arcs[i - 1].toFixed(1)})`);
  });
  // no hard line between consecutive shrines other than the seal of the arena the earlier one precedes
  const sealArc = level.forts.flatMap((f) => (f.seal ?? []).map((b) => ({ fort: f.id, s: chainArc(ch, (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2).s })));
  const entries = level.forts.map((f) => ({ fort: f.id, s: entryArc(ch, f.bounds) })).filter((e): e is { fort: number; s: number } => e.s !== null).sort((a, b) => a.s - b.s);
  for (let i = 0; i < shrines.length; i++) {
    const s0 = arcs[i];
    const s1 = i + 1 < shrines.length ? arcs[i + 1] : Infinity;
    const next = entries.find((e) => e.s > s0);
    const crossed = new Set(sealArc.filter((q) => q.s > s0 && q.s < s1).map((q) => q.fort));
    for (const f of crossed) if (f !== next?.fort && !pendingForts.includes(f)) out.push(`shrine ${shrines[i].id} '${shrines[i].name ?? ''}': fort ${f}'s hard line lies between it and the next shrine (only the arena it precedes, fort ${next?.fort ?? 'none'}, may)`);
  }
  return out;
}

/** Place the shrines `plan` on the level (checkpoints with `shrine: true` + their stone-lantern markers), in order;
 *  returns why any could not be placed. */
export function addShrines(level: Level, phys: PhysicsWorld, ch: ChainPt[], plan: { name: string; order: number[] }[]): string[] {
  const misses: string[] = [];
  let id = Math.max(0, ...level.checkpoints.map((c) => c.id)) + 1;
  let did = Math.max(0, ...level.decor.map((d) => d.id)) + 1;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  for (const p of plan) {
    const r = findShrine(level, phys, ch, p.name, p.order);
    if ('why' in r) {
      misses.push(r.why);
      continue;
    }
    level.checkpoints.push({ id: id++, ...r.cp });
    level.decor.push({ id: did++, kind: 'stoneLantern', tag: SHRINE.markerTag, pos: { x: r3(r.marker.x), y: r3(r.marker.y), z: r3(r.marker.z) }, yaw: r3(r.marker.yaw), scale: 1, seed: id });
  }
  return misses;
}
