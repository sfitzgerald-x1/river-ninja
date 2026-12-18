// Validation for the ascent: the shared level rules (validateLevel, with the arena variants) plus what the run's
// arenas, posts and paths promise — each arena's clear fight floor, drop perches and kick pairs, the Bandit King's
// charge lanes, the Empress's water refuge, no dead-end corners in the Ronin's graveyard, level posts for the heavies,
// archers' watch points in range and in sight, a hidden spawn, budgets. `ascentSealProblems` (tests) floods the walkable
// ground with the arena gates closed: nothing beyond an arena is reachable but through it.
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { box3, boxContainsXZ, boxesOverlap, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { validateLevel, type ValidateOptions } from '../validate';
import { ARENAS, classOfSpawn, type ArenaInfo } from './arenas';
import { buildAscent, GROVES } from './build';
import { ASCENT, stop } from './layout';
import { inCorridor } from './relief';
import { Columns, KICK, reachFlood } from './containment';
import { lineProblems } from './lines';

/** Archer lookouts (src/mechanics/shared/tuning.ts ARCHER.maxRange; ≤ 8 points by ruling); chest = 0.6 × body height. */
export const WATCH = { maxRange: 30, maxPoints: 8, chest: 1.02 } as const;
/** Level budgets for the ascent. */
export const ASCENT_BUDGET = { solids: 2500, decorMin: 3000 } as const;
/** Every arena's floor rules: the clear radius (ArenaInfo), perches 2.5–8 m up, kick pairs where the boss needs them. */
export const KICK_REQUIRED = new Set(['A1', 'A2', 'A4']);

const arenas = (): ArenaInfo[] => {
  if (!ARENAS.length) buildAscent(1);
  return ARENAS;
};

/** Solids standing on the floor between `lo` and `hi` above it, under an x/z rect. */
const solidsIn = (phys: PhysicsWorld, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): Solid[] => phys.querySolids(box3(x0, y0, z0, x1, y1, z1));

function arenaProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const A of arenas()) {
    const f = level.forts.find((ff) => ff.id === A.fortId);
    if (!f) {
      out.push(`arena ${A.stop}: no fort ${A.fortId}`);
      continue;
    }
    const c = f.courtyard;
    const y = A.floorY;
    const at = `arena ${A.stop} (${f.name})`;
    // --- the largest clear circle on the floor (1 m grid of centres; nothing body-high within the radius, inside the floor)
    const blockers = solidsIn(phys, c.min.x, c.min.z, c.max.x, c.max.z, y + 0.1, y + 1.9);
    let best = 0;
    for (let x = c.min.x; x <= c.max.x; x += 1)
      for (let z = c.min.z; z <= c.max.z; z += 1) {
        let r = Math.min(x - c.min.x, c.max.x - x, z - c.min.z, c.max.z - z);
        for (const s of blockers) r = Math.min(r, Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(s.box.min.z - z, 0, z - s.box.max.z)));
        best = Math.max(best, r);
      }
    if (best < A.clearRadius) out.push(`${at}: the largest clear circle is ${best.toFixed(1)} m (needs ${A.clearRadius})`);
    // --- standable surfaces in the arena (a body fits on top: headroom 1.7 m over its centre)
    const B = f.bounds;
    const standable = (s: Solid) => {
      const cx = (s.box.min.x + s.box.max.x) / 2;
      const cz = (s.box.min.z + s.box.max.z) / 2;
      return Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) >= 0.6 && phys.isFree(box3(cx - 0.2, s.box.max.y + 0.02, cz - 0.2, cx + 0.2, s.box.max.y + 1.7, cz + 0.2));
    };
    const tops = solidsIn(phys, B.min.x, B.min.z, B.max.x, B.max.z, y + 0.6, y + 7.5).filter((s) => s.box.max.y > y + 0.6 + 1e-6 && s.box.max.y < y + 7.5 && standable(s));
    // ≥ 1 raised platform: top 2.6–4.5 m over the floor, ≥ 2 × 2 m
    // (a roofed hall: its beams up to 5 m under the ceiling)
    const platforms = tops.filter((s) => s.box.max.y - y >= 2.6 - 1e-6 && s.box.max.y - y <= (A.roofed ? 5 : 4.5) + 1e-6 && s.box.max.x - s.box.min.x >= 2 - 1e-6 && s.box.max.z - s.box.min.z >= 2 - 1e-6);
    if (platforms.length < 1) out.push(`${at}: no raised platform (top 2.6–${A.roofed ? 5 : 4.5} m, ≥ 2 × 2 m)`);
    // no player-only perch: every standable top more than 2.6 m over the floor is ≥ 2 × 2 m with 3 m of headroom (the boss fits)
    for (const s of tops)
      if (s.box.max.y - y > 2.6 + 1e-6) {
        const cx = (s.box.min.x + s.box.max.x) / 2;
        const cz = (s.box.min.z + s.box.max.z) / 2;
        const fits = s.box.max.x - s.box.min.x >= 2 - 1e-6 && s.box.max.z - s.box.min.z >= 2 - 1e-6 && phys.isFree(box3(cx - 0.85, s.box.max.y + 0.02, cz - 0.85, cx + 0.85, s.box.max.y + 3, cz + 0.85));
        if (!fits) out.push(`${at}: solid ${s.id} (${s.tag}) is a player-only perch ${(s.box.max.y - y).toFixed(1)} m up (needs ≥ 2 × 2 m and 3 m of headroom, or no standable top)`);
      }
    // containment: the perimeter stands ≥ 8 m over the floor (a cap above it); nothing standable > 0.6 m within 12 m of it
    if (!A.roofed) {
      for (const r of A.perimeter) {
        const cx = (r.x0 + r.x1) / 2;
        const cz = (r.z0 + r.z1) / 2;
        const col = phys.querySolids(box3(cx - 0.05, y, cz - 0.05, cx + 0.05, y + 30, cz + 0.05));
        const topHere = Math.max(...col.map((s) => s.box.max.y), -Infinity);
        if (topHere < y + 8 - 1e-6) out.push(`${at}: the perimeter at (${cx.toFixed(1)}, ${cz.toFixed(1)}) stands ${(topHere - y).toFixed(1)} m over the floor (≥ 8)`);
        // a wall carries its inward-pitched cap (ridge ≥ 0.8 m over the 8 m line); a building's own roof stands in for it
        else if (!col.some((s) => s.tag === 'crimson-pavilion') && !col.some((s) => s.tag === 'wall-cap' && s.box.max.y >= y + 8.8 - 1e-6)) out.push(`${at}: the perimeter at (${cx.toFixed(1)}, ${cz.toFixed(1)}) has no wall-cap to 8.8 m`);
      }
      const rd = (s: Solid) => Math.min(...A.perimeter.map((r) => Math.hypot(Math.max(r.x0 - s.box.max.x, 0, s.box.min.x - r.x1), Math.max(r.z0 - s.box.max.z, 0, s.box.min.z - r.z1))));
      for (const s of tops) if (rd(s) < 12 - 1e-6) out.push(`${at}: solid ${s.id} (${s.tag}) stands ${(s.box.max.y - y).toFixed(1)} m over the floor ${rd(s).toFixed(1)} m from the containment line (> 0.6 m only ≥ 12 m away)`);
      const trees = phys.querySolids(box3(B.min.x - 12, y - 2, B.min.z - 12, B.max.x + 12, y + 30, B.max.z + 12)).filter((s) => s.climbable);
      for (const s of trees) if (rd(s) < 12 - 1e-6 && boxContainsXZ(B, (s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)) out.push(`${at}: climbable solid ${s.id} (${s.tag}) ${rd(s).toFixed(1)} m from the containment line (≥ 12)`);
    }
    // the entrance door (Fort.gate): ≥ 3 m wide, ≥ 3.2 m high, capped above to the wall's top
    const g = f.gate;
    if (!g) out.push(`${at}: no entrance door (Fort.gate)`);
    else {
      if (Math.max(g.max.x - g.min.x, g.max.z - g.min.z) < 3 - 1e-6 || g.max.y - g.min.y < 3.2 - 1e-6) out.push(`${at}: the entrance door is ${Math.max(g.max.x - g.min.x, g.max.z - g.min.z).toFixed(1)} × ${(g.max.y - g.min.y).toFixed(1)} m (≥ 3 × 3.2)`);
      const gx = (g.min.x + g.max.x) / 2;
      const gz = (g.min.z + g.max.z) / 2;
      if (!A.roofed && !phys.querySolids(box3(gx - 0.05, g.max.y + 0.01, gz - 0.05, gx + 0.05, g.max.y + 0.02, gz + 0.05)).some((s) => s.box.max.y >= y + 8 - 1e-6)) out.push(`${at}: the entrance door is not capped to the wall's top`);
    }
    // the way on: sealed (Fort.seal: the exit door + the stair-foot seal) and a shrine bell spot (arenas 1–3)
    if (A.exit) {
      if (!f.seal || f.seal.length < 2) out.push(`${at}: Fort.seal has ${f.seal?.length ?? 0} box(es) (the exit door + the way-on seal)`);
      const sh = f.shrine;
      if (!sh) out.push(`${at}: no shrine bell spot (Fort.shrine)`);
      else {
        const near = phys.querySolids(box3(sh.x - 3, y + 0.1, sh.z - 3, sh.x + 3, y + 1.9, sh.z + 3)).filter((s) => Math.hypot(Math.max(s.box.min.x - sh.x, 0, sh.x - s.box.max.x), Math.max(s.box.min.z - sh.z, 0, sh.z - s.box.max.z)) < 3);
        if (near.length) out.push(`${at}: the shrine bell is within 3 m of solid ${near[0].id} (${near[0].tag})`);
        if (Math.abs(phys.groundHeight(sh.x, sh.z, y + 1).y - y) > 0.2) out.push(`${at}: the shrine bell is not on the arena floor`);
        if (phys.waterAt(sh.x, sh.z)) out.push(`${at}: the shrine bell stands in water`);
        if (!boxContainsXZ(c, sh.x, sh.z)) out.push(`${at}: the shrine bell is off the fight floor`);
        const centre = { x: (c.min.x + c.max.x) / 2, y: y + 1.5, z: (c.min.z + c.max.z) / 2 };
        if (!phys.lineOfSight(centre, { x: sh.x, y: y + 1.5, z: sh.z })) out.push(`${at}: the shrine bell cannot be seen from the arena's centre`);
      }
    }
    // --- kick pairs: two facing plain faces 2.5–4 m apart, each ≥ 1.2 m wide and ≥ 4 m tall, ≥ 4.5 m from the perimeter
    let pairs = 0;
    for (const k of A.kickPairs) {
      const L = k.lane;
      const cx = (L.x0 + L.x1) / 2;
      const cz = (L.z0 + L.z1) / 2;
      const yy = y + 2;
      const half = (k.axis === 'z' ? L.x1 - L.x0 : L.z1 - L.z0) / 2 + 0.6;
      const d = k.axis === 'z' ? { x: 1, z: 0 } : { x: 0, z: 1 };
      const a = phys.raycast({ x: cx, y: yy, z: cz }, { x: cx - d.x * half, y: yy, z: cz - d.z * half });
      const b = phys.raycast({ x: cx, y: yy, z: cz }, { x: cx + d.x * half, y: yy, z: cz + d.z * half });
      const why = (() => {
        if (!a?.solid || !b?.solid) return 'a side has no face';
        const w = Math.hypot(b.point.x - a.point.x, b.point.z - a.point.z);
        if (w < 2.5 - 1e-6 || w > 4 + 1e-6) return `faces ${w.toFixed(2)} m apart (2.5–4)`;
        for (const s of [a.solid, b.solid]) {
          if (s.climbable) return `solid ${s.id} is climbable (kick faces are plain)`;
          const wide = k.axis === 'z' ? s.box.max.z - s.box.min.z : s.box.max.x - s.box.min.x;
          if (wide < 1.2 - 1e-6) return `solid ${s.id}'s face is ${wide.toFixed(2)} m wide (≥ 1.2)`;
          if (s.box.max.y - y < 4 - 1e-6) return `solid ${s.id} is ${(s.box.max.y - y).toFixed(2)} m tall (≥ 4)`;
          if (!A.roofed) {
            const d = Math.min(...A.perimeter.map((r) => Math.hypot(Math.max(r.x0 - s.box.max.x, 0, s.box.min.x - r.x1), Math.max(r.z0 - s.box.max.z, 0, s.box.min.z - r.z1))));
            if (d < 4.5 - 1e-6) return `solid ${s.id} is ${d.toFixed(1)} m from the containment line (a kick alley against it; ≥ 4.5)`;
          }
        }
        return null;
      })();
      if (why) out.push(`${at}: kick pair at (${cx.toFixed(1)}, ${cz.toFixed(1)}): ${why}`);
      else pairs++;
    }
    if (KICK_REQUIRED.has(A.stop) && pairs < 1) out.push(`${at}: no kick pair (needs ≥ 1)`);
    // --- the Bandit King's charge lanes: ≥ 16 m long, 2.4 m wide, clear, ending in a solid ≥ 2 m tall
    for (const [i, l] of A.chargeLanes.entries()) {
      const R = l.rect;
      const len = l.axis === 'x' ? R.x1 - R.x0 : R.z1 - R.z0;
      const wide = l.axis === 'x' ? R.z1 - R.z0 : R.x1 - R.x0;
      const hit = solidsIn(phys, R.x0, R.z0, R.x1, R.z1, y + 0.3, y + 2.2);
      const ex = l.axis === 'x' ? (l.end > 0 ? R.x1 : R.x0) : (R.x0 + R.x1) / 2;
      const ez = l.axis === 'z' ? (l.end > 0 ? R.z1 : R.z0) : (R.z0 + R.z1) / 2;
      const wall = solidsIn(phys, ex - 0.8, ez - 0.8, ex + 0.8, ez + 0.8, y + 0.5, y + 2).filter((s) => s.box.max.y >= y + 2);
      if (len < 16 || wide < 2.4) out.push(`${at}: charge lane ${i} is ${len.toFixed(1)} × ${wide.toFixed(1)} m (≥ 16 × 2.4)`);
      if (hit.length) out.push(`${at}: charge lane ${i} is blocked by solid ${hit[0].id} (${hit[0].tag})`);
      if (!wall.length) out.push(`${at}: charge lane ${i} does not end in a wall`);
    }
    if (A.boss === 'banditKing' && A.chargeLanes.length < 2) out.push(`${at}: needs ≥ 2 charge lanes`);
    // --- the Empress's refuge: a still, ankle-deep channel ≥ 3 m wide across her floor (fire does not burn on water)
    if (A.boss === 'dragonEmpress') {
      const ok = level.rivers.some(
        (r) =>
          r.flow === 0 &&
          r.points.every((p) => boxContainsXZ(c, p.x, p.y)) &&
          Math.min(...r.widths) >= 3 &&
          r.points.every((p, i) => {
            const depth = r.surfaceY[i] - phys.terrain.height(p.x, p.y);
            return depth > 0.05 && depth <= 0.5;
          }),
      );
      if (!ok) out.push(`${at}: no still, ankle-deep water channel ≥ 3 m wide on the floor (her fire's refuge)`);
    }
    // --- the Ronin's graveyard: no dead-end corner — no standable cell whose open ways (8 directions, 4 m) all lie within one 90° sector
    if (A.boss === 'hollowRonin') {
      let dead = 0;
      let first = '';
      for (let x = c.min.x + 0.5; x <= c.max.x - 0.5; x += 1)
        for (let z = c.min.z + 0.5; z <= c.max.z - 0.5; z += 1) {
          if (!phys.isFree(box3(x - 0.35, y + 0.4, z - 0.35, x + 0.35, y + 1.7, z + 0.35))) continue;
          const dirs: number[] = [];
          for (let k = 0; k < 8; k++) {
            const ax = Math.sin((k * Math.PI) / 4);
            const az = Math.cos((k * Math.PI) / 4);
            const tx = x + ax * 4;
            const tz = z + az * 4;
            if (!boxContainsXZ(c, tx, tz) && !f.entrances.some((e) => boxContainsXZ(e, tx, tz))) continue;
            if (!phys.raycast({ x, y: y + 1, z }, { x: tx, y: y + 1, z: tz })) dirs.push(k);
          }
          // a dead end: the open ways all lie within one 90° sector (a pocket you can only back out of)
          const pocket = dirs.length === 0 || (dirs.length === 1) || (dirs.length === 2 && ((dirs[1] - dirs[0]) % 8 === 1 || (dirs[0] - dirs[1] + 8) % 8 === 1));
          if (pocket) {
            dead++;
            first ||= `(${x.toFixed(1)}, ${z.toFixed(1)})`;
          }
        }
      if (dead) out.push(`${at}: ${dead} dead-end cell(s), first at ${first}`);
    }
  }
  return out;
}

/** A heavy's post: level ground (± 0.4 m) and nothing body-high within 4 m. */
function heavyProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const e of level.spawns.enemies) {
    if (classOfSpawn(e) !== 'heavy') continue;
    let lo = Infinity;
    let hi = -Infinity;
    for (let a = 0; a < 16; a++)
      for (const r of [1, 2, 3, 4]) {
        const x = e.pos.x + Math.sin((a * Math.PI) / 8) * r;
        const z = e.pos.z + Math.cos((a * Math.PI) / 8) * r;
        const h = phys.groundHeight(x, z, e.pos.y + 0.5).y;
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    if (hi - lo > 0.4 + 1e-6) out.push(`heavy ${e.id}: ground within 4 m varies ${(hi - lo).toFixed(2)} m (≤ 0.4)`);
    const near = phys.querySolids(box3(e.pos.x - 4, e.pos.y + 0.45, e.pos.z - 4, e.pos.x + 4, e.pos.y + 2.05, e.pos.z + 4)).filter((s) => Math.hypot(Math.max(s.box.min.x - e.pos.x, 0, e.pos.x - s.box.max.x), Math.max(s.box.min.z - e.pos.z, 0, e.pos.z - s.box.max.z)) < 4);
    if (near.length) out.push(`heavy ${e.id}: solid ${near[0].id} (${near[0].tag}) within 4 m of its post`);
  }
  return out;
}

/** Archer lookouts: ≤ 8 points, each within reach (3D, from the chest) and in clear sight. */
function watchProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const e of level.spawns.enemies) {
    if (!e.watch) continue;
    if (e.watch.length > WATCH.maxPoints) out.push(`enemy ${e.id}: ${e.watch.length} watch points (≤ ${WATCH.maxPoints})`);
    const chest = { x: e.pos.x, y: e.pos.y + WATCH.chest, z: e.pos.z };
    for (const w of e.watch) {
      const d = Math.hypot(w.x - chest.x, w.y - chest.y, w.z - chest.z);
      if (d > WATCH.maxRange) out.push(`enemy ${e.id}: watch point (${w.x}, ${w.y}, ${w.z}) is ${d.toFixed(1)} m away (≤ ${WATCH.maxRange})`);
      else if (!phys.lineOfSight(chest, w)) out.push(`enemy ${e.id}: no clear line to its watch point (${w.x}, ${w.y}, ${w.z})`);
    }
    if (classOfSpawn(e) === 'archer' && !e.watch.length) out.push(`archer ${e.id}: watches nothing`);
    // a posted archer never leaves its post surface: it is level (± 0.1 m) over a 2 × 1.5 m area round the post
    if (classOfSpawn(e) === 'archer') {
      const y0 = phys.groundHeight(e.pos.x, e.pos.z, e.pos.y + 0.3).y;
      const flat = (hx: number, hz: number) => {
        for (let dx = -hx; dx <= hx + 1e-9; dx += 0.25)
          for (let dz = -hz; dz <= hz + 1e-9; dz += 0.25) if (Math.abs(phys.groundHeight(e.pos.x + dx, e.pos.z + dz, y0 + 0.3).y - y0) > 0.1) return false;
        return true;
      };
      if (!flat(1, 0.75) && !flat(0.75, 1)) out.push(`archer ${e.id}: its post is not a level 2 × 1.5 m surface (± 0.1 m)`);
    }
  }
  for (const e of level.spawns.enemies) if (classOfSpawn(e) === 'archer' && !e.watch) out.push(`archer ${e.id}: no watch points (each guarded route has its own archer)`);
  return out;
}

/** No enemy sees the spawn: farther than 30 m, or no clear line from its eye to the player's chest. */
function spawnProblems(level: Level, phys: PhysicsWorld): string[] {
  const p = level.spawns.player;
  const chest = { x: p.x, y: p.y + 1.2, z: p.z };
  return level.spawns.enemies
    .filter((e: EnemySpawn) => {
      const eye = { x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z };
      return Math.hypot(eye.x - chest.x, eye.y - chest.y, eye.z - chest.z) <= 30 && phys.lineOfSight(eye, chest);
    })
    .map((e) => `enemy ${e.id}: sees the spawn`);
}

/**
 * The way-on seal of each arena (Fort.seal's last box: where the exit path climbs out of the arena's shelf) holds the
 * containment line: it is ≥ 8 m tall; within 12 m of it on the arena side nothing standable stands more than 0.6 m
 * over its floor (no lip, crate, rock or perch to start a climb from) and nothing climbable stands at all.
 */
export function sealProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const f of level.forts) {
    const sb = f.seal?.[f.seal.length - 1];
    if (!sb || (f.seal?.length ?? 0) < 2) continue;
    const at = `fort ${f.id} seal`;
    const floor = sb.min.y;
    if (sb.max.y - floor < 8 - 1e-6) out.push(`${at}: ${(sb.max.y - floor).toFixed(1)} m tall (≥ 8)`);
    const sc = { x: (sb.min.x + sb.max.x) / 2, z: (sb.min.z + sb.max.z) / 2 };
    const ac = { x: (f.courtyard.min.x + f.courtyard.max.x) / 2, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 };
    const dSeal = Math.hypot(sc.x - ac.x, sc.z - ac.z);
    const arenaSide = (s: Solid) => Math.hypot((s.box.min.x + s.box.max.x) / 2 - ac.x, (s.box.min.z + s.box.max.z) / 2 - ac.z) < dSeal;
    const dist = (s: Solid) => Math.hypot(Math.max(sb.min.x - s.box.max.x, 0, s.box.min.x - sb.max.x), Math.max(sb.min.z - s.box.max.z, 0, s.box.min.z - sb.max.z));
    for (const s of phys.querySolids(box3(sb.min.x - 12, floor - 5, sb.min.z - 12, sb.max.x + 12, floor + 30, sb.max.z + 12))) {
      if (dist(s) >= 12 || !arenaSide(s)) continue;
      // the arena's own containment line (perimeter, caps, lintels, the pavilion: ≥ 8 m over its floor) is out of reach
      const arenaFloor = arenas().find((a) => a.fortId === f.id)?.floorY ?? floor;
      if (!s.climbable && s.box.max.y >= arenaFloor + 8 - 1e-6) continue;
      if (s.climbable) out.push(`${at}: climbable solid ${s.id} (${s.tag}) ${dist(s).toFixed(1)} m from it on the arena side (none within 12 m)`);
      else if (s.box.max.y > floor + 0.6 + 1e-6 && s.box.max.y < sb.max.y && Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) >= 0.6) {
        const cx = (s.box.min.x + s.box.max.x) / 2;
        const cz = (s.box.min.z + s.box.max.z) / 2;
        if (phys.isFree(box3(cx - 0.2, s.box.max.y + 0.02, cz - 0.2, cx + 0.2, s.box.max.y + 1.7, cz + 0.2)))
          out.push(`${at}: solid ${s.id} (${s.tag}) is standable ${(s.box.max.y - floor).toFixed(1)} m over its floor ${dist(s).toFixed(1)} m from it on the arena side (the seal must stand 8 m over anything standable within 12 m)`);
      }
    }
  }
  return out;
}

/**
 * Containment with the parkour envelope (containment.ts KICK: jump 2.2, grab 3.6, plain run-up to 6.7, leaps ≤ 5 m,
 * climbable faces): from the middle of each open arena with its entrance door and its seals closed, every surface the
 * flood reaches lies inside the arena (Fort.bounds). Returns the problems and a table row per arena: the highest
 * surface reached within 12 m of the line, and the lowest top of the containment line (perimeter walls / caps).
 */
export function ascentContainment(level: Level): { problems: string[]; table: { arena: string; highest: number; lowestLine: number }[] } {
  const problems: string[] = [];
  const table: { arena: string; highest: number; lowestLine: number }[] = [];
  for (const A of arenas()) {
    const f = level.forts.find((ff) => ff.id === A.fortId);
    if (!f || A.roofed) continue;
    const B = f.bounds;
    const extra = [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])];
    const cols = new Columns(level, extra, { x0: B.min.x - 14, z0: B.min.z - 14, x1: B.max.x + 14, z1: B.max.z + 14 });
    const start = { x: (f.courtyard.min.x + f.courtyard.max.x) / 2 + 3, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 + 3, y: A.floorY };
    const reach = reachFlood(cols, start, KICK);
    const outside = reach.outside({ x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z }, 0.25);
    if (outside.length) problems.push(`arena ${A.stop}: the parkour flood leaves it (${outside.length} cells), first at (${outside[0].x.toFixed(1)}, ${outside[0].y.toFixed(1)}, ${outside[0].z.toFixed(1)})`);
    const lineTops = A.perimeter.map((r) => {
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      return Math.max(...cols.phys.querySolids(box3(cx - 0.05, A.floorY, cz - 0.05, cx + 0.05, A.floorY + 30, cz + 0.05)).map((s) => s.box.max.y), A.floorY);
    });
    // the highest surface reached within 12 m of the line (inside the arena)
    let highNear = -Infinity;
    for (const [k, ys] of reach.reached) {
      const p = cols.centre(k);
      if (!boxContainsXZ(B, p.x, p.z)) continue;
      const d = Math.min(...A.perimeter.map((r) => Math.hypot(Math.max(r.x0 - p.x, 0, p.x - r.x1), Math.max(r.z0 - p.z, 0, p.z - r.z1))));
      if (d < 12) highNear = Math.max(highNear, ...ys);
    }
    table.push({ arena: A.stop, highest: highNear - A.floorY, lowestLine: Math.min(...lineTops) - A.floorY });
  }
  return { problems, table };
}

/** Every ascent rule (empty = valid). */
export function validateAscent(level: Level, opts: ValidateOptions = {}): string[] {
  const out = validateLevel(level, { squadMin: 2, minCourtyard: 24, enclosure: false, gateRules: false, ...opts });
  const phys = new PhysicsWorld({ ...level, solids: level.solids.slice() });
  out.push(...lineProblems(level, phys), ...arenaProblems(level, phys), ...sealProblems(level, phys), ...heavyProblems(level, phys), ...watchProblems(level, phys), ...spawnProblems(level, phys), ...grovePathProblems(level));
  if (level.solids.length > ASCENT_BUDGET.solids) out.push(`budget: ${level.solids.length} solids (≤ ${ASCENT_BUDGET.solids})`);
  if (level.decor.length < ASCENT_BUDGET.decorMin) out.push(`budget: ${level.decor.length} decor (≥ ${ASCENT_BUDGET.decorMin})`);
  return out;
}

/**
 * Inside a grove its carved PATHS are concealed (a 'thicket' zone over them): sampling each path every 0.25 m inside
 * 85 % of the grove's radii, outside its clearings, the longest stretch out of every thicket zone is ≤ 2.5 m.
 */
export function grovePathProblems(level: Level): string[] {
  const out: string[] = [];
  const zones = level.zones.filter((z) => z.kind === 'thicket');
  const hidden = (x: number, z: number) => zones.some((zz) => x >= zz.box.min.x && x <= zz.box.max.x && z >= zz.box.min.z && z <= zz.box.max.z);
  for (const g of GROVES.get(level) ?? []) {
    const { cx, cz, rx, rz } = g.spec;
    for (const [pi, p] of g.paths.entries()) {
      let run = 0;
      let worst = 0;
      let at: [number, number] = [0, 0];
      for (let i = 0; i + 1 < p.length; i++) {
        const [ax, az] = p[i];
        const [bx, bz] = p[i + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
        for (let k = 0; k < n; k++) {
          const x = ax + ((bx - ax) * k) / n;
          const z = az + ((bz - az) * k) / n;
          const inside = ((x - cx) / (rx * 0.85)) ** 2 + ((z - cz) / (rz * 0.85)) ** 2 <= 1;
          // (a clearing's edge: the thicket cells are 4 m, a clearing's cell stays open)
          const open = g.clearings.some((c) => Math.hypot(x - c.x, z - c.z) <= c.r + 2.5);
          if (inside && !open && !hidden(x, z)) {
            run += Math.hypot(bx - ax, bz - az) / n;
            if (run > worst) (worst = run), (at = [x, z]);
          } else run = 0;
        }
      }
      if (worst > 2.5 + 1e-6) out.push(`grove '${g.spec.name}' path ${pi}: exposed for ${worst.toFixed(1)} m near (${at[0].toFixed(1)}, ${at[1].toFixed(1)}) outside a clearing (≤ 2.5)`);
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ sealing (tests)
/**
 * Walkable flood on a 1 m grid over the corridor (paths, pads and 12 m around): a cell is reached when a standing body
 * there touches no solid above step height and no hazard, its support (terrain or a solid top) within 0.45 m of the
 * cell it came from. Water is swum (not a hazard). Returns a reach test.
 */
export function floodWalk(level: Level, extra: Box3[], start: { x: number; z: number }): (x: number, z: number) => boolean {
  const phys = new PhysicsWorld({ ...level, solids: [...level.solids, ...extra.map((b, i) => ({ id: 90000 + i, box: b, material: 'wood' as const }))] });
  const hazards = level.zones.filter((z) => z.kind === 'deepWater' || z.kind === 'killVolume');
  const B = ASCENT.bounds;
  const W = B.x1 - B.x0 + 1;
  const key = (x: number, z: number) => (z - B.z0) * W + (x - B.x0);
  const seen = new Map<number, number>(); // key → support y
  const sx = Math.round(start.x);
  const sz = Math.round(start.z);
  const stack: [number, number, number][] = [[sx, sz, phys.groundHeight(sx, sz).y]];
  seen.set(key(sx, sz), stack[0][2]);
  const free = (x: number, z: number, y: number) => {
    const body = box3(x - 0.35, y + 0.45, z - 0.35, x + 0.35, y + 1.7, z + 0.35);
    return phys.isFree(body) && !hazards.some((h) => boxesOverlap(h.box, box3(x - 0.35, y, z - 0.35, x + 0.35, y + 1.7, z + 0.35)));
  };
  while (stack.length) {
    const [x, z, y] = stack.pop()!;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < B.x0 || nx > B.x1 || nz < B.z0 || nz > B.z1 || seen.has(key(nx, nz))) continue;
      if (!inCorridor(nx, nz, 12)) continue;
      const ny = phys.groundHeight(nx, nz, y + 0.45).y;
      if (Math.abs(ny - y) > 0.45 || ny < y - 0.45) continue;
      // the midpoint too (a 0.5 m gate or palisade between two cells)
      const my = phys.groundHeight(x + dx / 2, z + dz / 2, Math.max(y, ny) + 0.45).y;
      if (!free(nx, nz, ny) || !free(x + dx / 2, z + dz / 2, my)) continue;
      seen.set(key(nx, nz), ny);
      stack.push([nx, nz, ny]);
    }
  }
  return (x: number, z: number) => {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (seen.has(key(Math.round(x) + dx, Math.round(z) + dz))) return true;
    return false;
  };
}

/** With every arena's exit gate closed nothing beyond it is walkable from the spawn; with all open, the Shogun's hall is. */
export function ascentSealProblems(level: Level): string[] {
  const out: string[] = [];
  const next: Record<number, string> = { 1: 'stairs', 2: 'gates', 3: 'gate' };
  const nextAt = (id: string): { x: number; z: number } => {
    const s = stop(id);
    return { x: s.centre[0], z: s.centre[1] };
  };
  for (const f of level.forts) {
    if (!next[f.id] || !f.gate) continue;
    // from INSIDE this arena with its gate closed (the others open), the stop beyond it is out of reach
    const inside = { x: (f.courtyard.min.x + f.courtyard.max.x) / 2, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 };
    // the seals (Fort.seal: the exit door + the way-on seal) closed: with the entrance closed or open, the way on stays
    // out of reach on foot
    const beyond = nextAt(next[f.id]);
    for (const open of [false, true]) {
      const reach = floodWalk(level, [...(open ? [] : [f.gate]), ...(f.seal ?? [])], inside);
      if (reach(beyond.x, beyond.z)) out.push(`arena ${f.id} (${f.name}): with its seals closed and its entrance ${open ? 'open' : 'closed'} the way on (${next[f.id]}) is still reachable`);
    }
  }
  return out;
}
export { boxContainsXZ };
