// Validation for the ascent: the shared level rules (validateLevel, with the arena variants) plus what the run's
// arenas, posts and paths promise — each arena's clear fight floor, drop perches and kick pairs, the Bandit King's
// charge lanes, the Empress's water refuge, no dead-end corners in the Ronin's graveyard, level posts for the heavies,
// archers' watch points in range and in sight, a hidden spawn, budgets. `ascentSealProblems` (tests) floods the walkable
// ground with the arena gates closed: nothing beyond an arena is reachable but through it.
import type { EnemySpawn, Fort, Level, Solid } from '../../core/contract';
import { MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { box3, boxContainsXZ, boxesOverlap, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { validateLevel, type ValidateOptions } from '../validate';
import { arenasOf, classOfSpawn, FORT_BENCH, FORT_COVER, FORT_OPENINGS, FORT_ROUTES, KING_HENCHMEN_START, KING_REACH, OPEN_FORTS, type ArenaInfo, type FortWithLeaves } from './arenas';
import { ascentShrineApproaches, GROVES, RELIEF_OF, wetRock } from './build';
import { ASCENT, legAt, LEGS, PATH_BASE, PATH_FIXED, SPAWN_GATE, stop, type AscentLayout } from './layout';

/** THE LAYOUT BEING VALIDATED (step S): set by `validateAscent` for one call (synchronous, never nested). */
let VL: AscentLayout = ASCENT;
import { inCorridor } from './relief';
import { legBudgetProblems, reliefFeatures, sheerFaces } from '../relief';
import { AIR_REACH_PHASE_MAX, LINE_TOP_MARGIN, lipContain } from '../airReach';
import { AIR_REACH_MAX, beyondSeal, CLOSURE_OPTS, probesAtSeal, edgeSlack, pathChain, reachClosure, type Closure, type CNode } from './closure';
import { arenaStartOf, chainOf, quietStartProblem, shrineProblems } from '../shrines';
import { lineProblems } from './lines';
import { curtainProblems, validateWater, waterRunProblems, withFalls } from '../water';
import { validateRocks } from '../landforms';
import { gateJointProblems, shapeProblems } from '../gateJoints';

/** Archer lookouts (src/mechanics/shared/tuning.ts ARCHER.maxRange; ≤ 8 points by ruling); chest = 0.6 × body height. */
export const WATCH = { maxRange: 30, maxPoints: 8, chest: 1.02 } as const;
/** Level budgets for the ascent. */
export const ASCENT_BUDGET = { solids: 2500, decorMin: 3000 } as const;
/** Every arena's floor rules: the clear radius (ArenaInfo), perches 2.5–8 m up, kick pairs where the boss needs them. */
/** (A1, the King's ruined fort, keeps his BENCH kick gap — 3.5 m blocks 3 m apart — pinned by `fortProblems`' fixture table.) */
export const KICK_REQUIRED = new Set(['A2', 'A4']);

/** The arenas of THIS level (carried on it by the builder). */
const arenas = (level: Level): ArenaInfo[] => arenasOf(level);

/** Solids standing on the floor between `lo` and `hi` above it, under an x/z rect. */
const solidsIn = (phys: PhysicsWorld, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): Solid[] => phys.querySolids(box3(x0, y0, z0, x1, y1, z1));

/**
 * THE KING'S RUINED FORT (the open fort; the lead's fort brief, item g): (1) every bench fixture of his fight stands at
 * its footprint and height (± 2 cm); (2) each way in — the gatehouse's passage, the north breach — is ≥ 4 m wide where a
 * walking body passes (rubble steps ≤ 0.45 m walk; a body 1.9 m tall); (3) each archer post's own way up steps by ≤ 2.1 m
 * per jump-up (≤ 0.45 per walk), a climb leg has a climbable face, and it ends standing on the post; (4) of the court's
 * 1 m grid at chest height, ≤ 10 % is seen by all three posts and ≤ 15 % by none.
 */
export function fortProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  // every archer inside a fort's box that is not in its boss's group carries that fort's id (it obeys the boss's hold)
  for (const f of level.forts) {
    const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId);
    for (const e of level.spawns.enemies)
      if (classOfSpawn(e) === 'archer' && e.groupId !== boss?.groupId && e.pos.x >= f.bounds.min.x && e.pos.x <= f.bounds.max.x && e.pos.z >= f.bounds.min.z && e.pos.z <= f.bounds.max.z && e.fortId !== f.id)
        out.push(`archer ${e.id} inside fort ${f.id}'s box: fortId ${e.fortId ?? 'unset'} (${f.id}: its boss's hold)`);
  }
  for (const A of arenas(level).filter((a) => a.open)) {
    const f = level.forts.find((q) => q.id === A.fortId);
    if (!f) continue;
    const y = A.floorY;
    const at = `fort ${f.id} (${f.name})`;
    // (1) the bench fixtures
    for (const b of FORT_BENCH) {
      const hit = level.solids.some((s) => Math.abs(s.box.min.x - b.x0) < 0.02 && Math.abs(s.box.max.x - b.x1) < 0.02 && Math.abs(s.box.min.z - b.z0) < 0.02 && Math.abs(s.box.max.z - b.z1) < 0.02 && Math.abs(s.box.max.y - (y + b.h)) < 0.02);
      if (!hit) out.push(`${at}: the bench's ${b.what} (x ${b.x0}…${b.x1}, z ${b.z0}…${b.z1}, ${b.h} m) is not where his fight was tuned`);
    }
    // (1b) his courtyard reaches every stockade face of his floor (within 0.05 m): his charge ends IN the wall it is meant
    // to hit — the stun — not short of it in a plain recovery (the bandit coder's bench: ±14 against the fixture's ±14.4)
    {
      const c = f.courtyard;
      for (const s of level.solids.filter((q) => q.tag === 'palisade')) {
        const b = s.box;
        const faces: [string, number, number][] = [];
        if (b.max.x <= c.min.x + 0.05 && b.max.x >= c.min.x - 1.5 && b.max.z > c.min.z && b.min.z < c.max.z) faces.push(['west', b.max.x, c.min.x]);
        if (b.min.x >= c.max.x - 0.05 && b.min.x <= c.max.x + 1.5 && b.max.z > c.min.z && b.min.z < c.max.z) faces.push(['east', b.min.x, c.max.x]);
        if (b.max.z <= c.min.z + 0.05 && b.max.z >= c.min.z - 1.5 && b.max.x > c.min.x && b.min.x < c.max.x) faces.push(['south', b.max.z, c.min.z]);
        if (b.min.z >= c.max.z - 0.05 && b.min.z <= c.max.z + 1.5 && b.max.x > c.min.x && b.min.x < c.max.x) faces.push(['north', b.min.z, c.max.z]);
        for (const [side, face, edge] of faces) if (Math.abs(face - edge) > 0.05) out.push(`${at}: the courtyard's ${side} edge stops ${Math.abs(face - edge).toFixed(2)} m short of stockade ${s.id}'s face (≤ 0.05: his charge must reach the wall)`);
      }
    }
    // (1c) his starting henchmen: his tuned number (KING_HENCHMEN_START)
    {
      const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId);
      const hench = level.spawns.enemies.filter((e) => e.id !== boss?.id && e.groupId === boss?.groupId);
      if (hench.length !== KING_HENCHMEN_START) out.push(`${at}: ${hench.length} starting henchmen (his fight is tuned on ${KING_HENCHMEN_START})`);
    }
    // (2) the ways in: the widest run of lanes a body walks through
    for (const o of FORT_OPENINGS) {
      const across = o.axis === 'x' ? [o.z0, o.z1] : [o.x0, o.x1];
      const along = o.axis === 'x' ? [o.x0 - 1, o.x1 + 1] : [o.z0 - 1, o.z1 + 1];
      let run = 0;
      let best = 0;
      for (let c = across[0] + 0.125; c < across[1]; c += 0.25) {
        let walk = true;
        let prev = NaN;
        for (let t = along[0]; t <= along[1] + 1e-9 && walk; t += 0.5) {
          const [x, z] = o.axis === 'x' ? [t, c] : [c, t];
          const g = phys.groundHeight(x, z, y + 3).y;
          if (!Number.isNaN(prev) && Math.abs(g - prev) > 0.45 + 1e-6) walk = false;
          if (!phys.isFree(box3(x - 0.05, g + 0.46, z - 0.05, x + 0.05, g + 1.9, z + 0.05))) walk = false;
          prev = g;
        }
        run = walk ? run + 0.25 : 0;
        best = Math.max(best, run);
      }
      if (best < 4 - 1e-6) out.push(`${at}: ${o.name} is ${best.toFixed(2)} m wide where a body walks through (≥ 4)`);
    }
    // (3) the posts' ways up
    for (const R of FORT_ROUTES) {
      let prev = phys.groundHeight(R.legs[0][0], R.legs[0][1], y + 1).y;
      for (const [k, [x, z, move]] of R.legs.entries()) {
        if (k === 0) continue;
        const g = phys.groundHeight(x, z, y + R.post.top + 2).y;
        const rise = g - prev;
        if (move === 'walk' && rise > 0.45 + 1e-6) out.push(`${at}: ${R.name}, leg ${k} rises ${rise.toFixed(2)} m on foot (≤ 0.45)`);
        if (move === 'jumpUp' && rise > 2.1 + 1e-6) out.push(`${at}: ${R.name}, leg ${k} rises ${rise.toFixed(2)} m in one jump (≤ 2.1)`);
        if (move === 'climb') {
          const [px, pz] = R.legs[k - 1];
          const near = level.solids.some((s) => s.climbable && Math.max(s.box.min.x - Math.max(x, px), Math.min(x, px) - s.box.max.x, s.box.min.z - Math.max(z, pz), Math.min(z, pz) - s.box.max.z) < 1 && s.box.max.y >= g - 0.5);
          if (!near) out.push(`${at}: ${R.name}, leg ${k} climbs with no climbable face to its top`);
        }
        prev = g;
      }
      const end = R.legs[R.legs.length - 1];
      if (Math.hypot(end[0] - R.post.x, end[1] - R.post.z) > 0.5 || Math.abs(phys.groundHeight(end[0], end[1], y + R.post.top + 2).y - (y + R.post.top)) > 0.1) out.push(`${at}: ${R.name} does not end standing on its post`);
    }
    // (5) the King never reaches a post or a wall-walk: the flat tops his footprint fits (≥ 1.6 m square), linked where
    // one rises ≤ 3.5 m over another within his leap (12 m, box to box), flooded from the court floor
    {
      const K = KING_REACH;
      // (a top counts where a free 1.6 m square fits on it: a wall-walk beside its parapet is 1.4 m — he never lands there)
      // (across adjoining solids: a square overlapping this top, flat at its height under its corners and centre — a
      // landing beside a walk is one surface — with nothing over it)
      // the 1.6 m squares he fits on at a top's height (their min corners), 0.4 m apart
      const squaresOf = (s: Solid): { x: number; z: number }[] => {
        const top = s.box.max.y;
        const out: { x: number; z: number }[] = [];
        for (let x = s.box.min.x - K.foot + 0.2; x <= s.box.max.x - 0.2 + 1e-6; x += 0.4)
          for (let z = s.box.min.z - K.foot + 0.2; z <= s.box.max.z - 0.2 + 1e-6; z += 0.4) {
            if (!phys.isFree(box3(x + 0.01, top + 0.05, z + 0.01, x + K.foot - 0.01, top + 2.5, z + K.foot - 0.01))) continue;
            const pts = [[0.05, 0.05], [K.foot - 0.05, 0.05], [0.05, K.foot - 0.05], [K.foot - 0.05, K.foot - 0.05], [K.foot / 2, K.foot / 2]];
            if (pts.every(([u, v]) => Math.abs(phys.groundHeight(x + u, z + v, top + 0.3).y - top) < 0.05)) out.push({ x, z });
          }
        return out;
      };
      const SQ = new Map<number, Box3[]>();
      const fits = (s: Solid) => {
        const sq = squaresOf(s).map((p) => box3(p.x, s.box.max.y, p.z, p.x + K.foot, s.box.max.y, p.z + K.foot));
        SQ.set(s.id, sq);
        return sq.length > 0;
      };
      const tops = level.solids.filter((s) => s.box.max.y > y + 0.3 && s.box.max.x - s.box.min.x >= K.foot - 1e-6 && s.box.max.z - s.box.min.z >= K.foot - 1e-6 && s.box.max.x > f.bounds.min.x - 12 && s.box.min.x < f.bounds.max.x + 12 && s.box.max.z > f.bounds.min.z - 12 && s.box.min.z < f.bounds.max.z + 12 && fits(s));
      const gap = (a: Box3, b: Box3) => Math.hypot(Math.max(a.min.x - b.max.x, 0, b.min.x - a.max.x), Math.max(a.min.z - b.max.z, 0, b.min.z - a.max.z));
      // (a leap needs a clear arc: from 1.2 m over the launch top's point nearest the landing to 1.2 m over the landing's
      // point nearest the launch, and over the higher of the two tops + 1.2 m — never through a wall)
      const clearArc = (a: Box3, t: Box3) => {
        const cl = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
        const ac = { x: (a.min.x + a.max.x) / 2, z: (a.min.z + a.max.z) / 2 };
        const tp = { x: cl(ac.x, t.min.x + 0.3, t.max.x - 0.3), z: cl(ac.z, t.min.z + 0.3, t.max.z - 0.3) };
        const ap = { x: cl(tp.x, a.min.x + 0.3, a.max.x - 0.3), z: cl(tp.z, a.min.z + 0.3, a.max.z - 0.3) };
        const hy = Math.max(a.max.y, t.max.y) + 1.2;
        return phys.lineOfSight({ x: ap.x, y: a.max.y + 1.2, z: ap.z }, { x: ap.x, y: hy, z: ap.z }) && phys.lineOfSight({ x: ap.x, y: hy, z: ap.z }, { x: tp.x, y: hy, z: tp.z }) && phys.lineOfSight({ x: tp.x, y: hy, z: tp.z }, { x: tp.x, y: t.max.y + 1.2, z: tp.z });
      };
      const reached = new Map<number, number | null>(); // top id → the top it came from (null: the floor)
      const q: Solid[] = [];
      const floor = box3(f.courtyard.min.x, y - 0.1, f.courtyard.min.z, f.courtyard.max.x, y, f.courtyard.max.z);
      for (const s of tops) if (s.box.max.y - y <= K.rise + 1e-6 && SQ.get(s.id)!.some((v) => gap(v, f.courtyard) <= K.leap && clearArc(floor, v))) (reached.set(s.id, null), q.push(s));
      while (q.length) {
        const a = q.shift()!;
        for (const s of tops)
          if (!reached.has(s.id) && s.box.max.y - a.box.max.y <= K.rise + 1e-6 && SQ.get(a.id)!.some((u) => SQ.get(s.id)!.some((v) => gap(u, v) <= K.leap && clearArc(u, v)))) (reached.set(s.id, a.id), q.push(s));
      }
      // (the posts by their stands — whether or not their archers spawn: FORT_POST_ARCHERS)
      const archerTops = new Set(FORT_ROUTES.map((R) => phys.groundHeight(R.post.x, R.post.z, y + R.post.top + 0.3).solid?.id).filter((v): v is number => v !== undefined));
      for (const s of tops)
        if (reached.has(s.id) && (archerTops.has(s.id) || (s.tag === 'fort-wall' && s.box.max.y - y >= 6 - 1e-6))) {
          const chain: string[] = [];
          for (let k: number | null | undefined = s.id; k !== null && k !== undefined; k = reached.get(k)) { const t = level.solids.find((q) => q.id === k)!; chain.push(`${k} (${t.tag}, ${(t.box.max.y - y).toFixed(1)} m)`); }
          out.push(`${at}: the King reaches ${archerTops.has(s.id) ? 'an archer post' : 'a wall-walk'} (solid ${s.id}, ${s.tag}) by leaps of ≤ ${K.rise} m: floor → ${chain.reverse().join(' → ')}`);
        }
    }
    // (4) the court's sight lines from the posts (an archer standing on each: the posts are judged whether or not their
    // archers spawn — FORT_POST_ARCHERS — and the archers, if any, are three, one on each post)
    const archers = level.spawns.enemies.filter((e) => classOfSpawn(e) === 'archer' && e.pos.x >= f.bounds.min.x && e.pos.x <= f.bounds.max.x && e.pos.z >= f.bounds.min.z && e.pos.z <= f.bounds.max.z);
    const stands = FORT_ROUTES.map((R) => R.post).filter((p, i, all) => all.findIndex((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.5) === i);
    if (archers.length !== 0 && (archers.length !== stands.length || !stands.every((p) => archers.some((e) => Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 0.5)))) out.push(`${at}: ${archers.length} archers inside — none, or one on each of the ${stands.length} posts`);
    const posts = stands.map((p) => ({ pos: { x: p.x, y: y + p.top, z: p.z } }));
    if (posts.length !== 3) out.push(`${at}: ${posts.length} archer posts (3)`);
    else {
      const c = f.courtyard;
      const n = [0, 0, 0, 0];
      let total = 0;
      for (let x = c.min.x + 0.5; x <= c.max.x - 0.5; x += 1)
        for (let z = c.min.z + 0.5; z <= c.max.z - 0.5; z += 1) {
          if (!phys.isFree(box3(x - 0.05, y + 0.3, z - 0.05, x + 0.05, y + 1.3, z + 0.05))) continue;
          total++;
          n[posts.filter((e) => phys.lineOfSight({ x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z }, { x, y: y + 1.2, z })).length]++;
        }
      const pct = (k: number) => (100 * k) / Math.max(1, total);
      if (pct(n[3]) > FORT_COVER.allMax + 1e-9) out.push(`${at}: ${pct(n[3]).toFixed(1)} % of the court is seen by all three posts (≤ ${FORT_COVER.allMax})`);
      if (pct(n[0]) > FORT_COVER.noneMax + 1e-9) out.push(`${at}: ${pct(n[0]).toFixed(1)} % of the court is seen by no post (≤ ${FORT_COVER.noneMax})`);
      // the hide rule (the lead's form a): from every point, a spot within 6 m hidden from at least two of the posts
      const grid: { x: number; z: number; seen: number }[] = [];
      for (let x = c.min.x + 0.5; x <= c.max.x - 0.5; x += 1)
        for (let z = c.min.z + 0.5; z <= c.max.z - 0.5; z += 1)
          if (phys.isFree(box3(x - 0.05, y + 0.3, z - 0.05, x + 0.05, y + 1.3, z + 0.05))) grid.push({ x, z, seen: posts.filter((e) => phys.lineOfSight({ x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z }, { x, y: y + 1.2, z })).length });
      const bad = grid.filter((q) => !grid.some((r) => r.seen <= 1 && Math.hypot(r.x - q.x, r.z - q.z) <= 6)).length;
      if (pct(bad) > FORT_COVER.hideMax + 1e-9) out.push(`${at}: ${pct(bad).toFixed(1)} % of the court has no spot within 6 m hidden from two posts (≤ ${FORT_COVER.hideMax})`);
    }
  }
  return out;
}

/** A court's DEAD ENDS: every standable 1 m cell whose open ways (8 directions, 4 m, inside the court or into an entrance) all lie
 *  within one 90° sector — a pocket you can only back out of — and how many cells were tested. */
export function deadEndCells(f: Fort, y: number, phys: PhysicsWorld): { cells: { x: number; z: number }[]; tested: number } {
  const c = f.courtyard;
  const cells: { x: number; z: number }[] = [];
  let tested = 0;
  for (let x = c.min.x + 0.5; x <= c.max.x - 0.5; x += 1)
    for (let z = c.min.z + 0.5; z <= c.max.z - 0.5; z += 1) {
      if (!phys.isFree(box3(x - 0.35, y + 0.4, z - 0.35, x + 0.35, y + 1.7, z + 0.35))) continue;
      tested++;
      const dirs: number[] = [];
      for (let k = 0; k < 8; k++) {
        const tx = x + Math.sin((k * Math.PI) / 4) * 4;
        const tz = z + Math.cos((k * Math.PI) / 4) * 4;
        if (!boxContainsXZ(c, tx, tz) && !f.entrances.some((e) => boxContainsXZ(e, tx, tz))) continue;
        if (!phys.raycast({ x, y: y + 1, z }, { x: tx, y: y + 1, z: tz })) dirs.push(k);
      }
      if (dirs.length <= 1 || (dirs.length === 2 && ((dirs[1] - dirs[0]) % 8 === 1 || (dirs[0] - dirs[1] + 8) % 8 === 1))) cells.push({ x, z });
    }
  return { cells, tested };
}

export function arenaProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const A of arenas(level)) {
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
    // (centres on a 0.25 m WORLD lattice: a 1 m grid stepped from the box's corner measured a different floor whenever the
    // box moved — 6.6 m on the fort's ±14.4 court whose true largest clear circle is 7.1 m)
    let best = 0;
    const q = 0.25;
    for (let x = Math.ceil(c.min.x / q) * q; x <= c.max.x + 1e-9; x += q)
      for (let z = Math.ceil(c.min.z / q) * q; z <= c.max.z + 1e-9; z += q) {
        let r = Math.min(x - c.min.x, c.max.x - x, z - c.min.z, c.max.z - z);
        for (const s of blockers) r = Math.min(r, Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(s.box.min.z - z, 0, z - s.box.max.z)));
        best = Math.max(best, r);
      }
    // THE RECORD STANDS IN ITS OWN FORT (Sol on #481: A4's stayed 100 m south of his hall): its entry at the fort's gate, its lanes,
    // walls and exit inside the fort's box — a check aimed by a record that left its fort measures empty ground
    {
      const B = f.bounds;
      const inFort = (r: { x0: number; z0: number; x1: number; z1: number }) => r.x0 >= B.min.x - 1 && r.x1 <= B.max.x + 1 && r.z0 >= B.min.z - 1 && r.z1 <= B.max.z + 1;
      const pt = ([x, z]: [number, number]) => ({ x0: x, z0: z, x1: x, z1: z });
      const [ex, ez] = A.entry;
      if (f.gate && !(ex >= f.gate.min.x - 1 && ex <= f.gate.max.x + 1 && ez >= f.gate.min.z - 1 && ez <= f.gate.max.z + 1)) out.push(`${at}: its record's entry (${ex}, ${ez}) is not at its gate (z ${f.gate.min.z}…${f.gate.max.z})`);
      const named: [string, { x0: number; z0: number; x1: number; z1: number }][] = [['entry', pt(A.entry)], ...A.kickPairs.map((k, i): [string, typeof k.lane] => [`kick lane ${i}`, k.lane]), ...A.chargeLanes.map((l, i): [string, typeof l.rect] => [`charge lane ${i}`, l.rect]), ...A.perimeter.map((r, i): [string, typeof r] => [`perimeter wall ${i}`, r])];
      for (const [what, r] of named) if (!inFort(r)) out.push(`${at}: its record's ${what} (x ${r.x0}…${r.x1}, z ${r.z0}…${r.z1}) lies outside its fort (z ${B.min.z}…${B.max.z})`);
      const g = phys.groundHeight((c.min.x + c.max.x) / 2, (c.min.z + c.max.z) / 2, y + 0.5).y;
      if (Math.abs(g - y) > 0.5) out.push(`${at}: no floor at y ${y} under its court's centre (the ground reads ${g.toFixed(2)})`);
      for (const id of A.decks) if (!level.solids.some((s) => s.id === id)) out.push(`${at}: deck ${id} is not in the level`);
    }
    if (best < A.clearRadius) out.push(`${at}: the largest clear circle is ${best.toFixed(1)} m (needs ${A.clearRadius})`);
    // --- decks: ≥ 1 raised boss-usable deck (top 2.6–4.5 m, ≥ 2 × 2 m, 3 m headroom; the hall's beams to 5 m), none
    // within 18 m of the HARD line (the way-on seal)
    const sealBox = f.seal?.[f.seal.length - 1];
    const decks = A.decks.map((id) => level.solids.find((s) => s.id === id)).filter((s): s is Solid => !!s);
    const bossDeck = (s: Solid) => {
      const cx = (s.box.min.x + s.box.max.x) / 2;
      const cz = (s.box.min.z + s.box.max.z) / 2;
      return s.box.max.x - s.box.min.x >= 2 - 1e-6 && s.box.max.z - s.box.min.z >= 2 - 1e-6 && phys.isFree(box3(cx - 0.85, s.box.max.y + 0.02, cz - 0.85, cx + 0.85, s.box.max.y + 3, cz + 0.85));
    };
    const hi = A.roofed ? 5 : 4.5;
    if (!A.roofed && !decks.some((s) => s.box.max.y - y >= 2.6 - 1e-6 && s.box.max.y - y <= hi + 1e-6 && bossDeck(s))) out.push(`${at}: no raised deck (top 2.6–${hi} m, ≥ 2 × 2 m, 3 m headroom)`);
    for (const s of decks) {
      if (s.box.max.y - y > hi + 1e-6) out.push(`${at}: deck ${s.id} stands ${(s.box.max.y - y).toFixed(1)} m (≤ ${hi})`);
      if (!bossDeck(s)) out.push(`${at}: deck ${s.id} (${s.tag}) is not boss-usable (≥ 2 × 2 m, 3 m headroom)`);
      if (sealBox) {
        const d = Math.hypot(Math.max(sealBox.min.x - s.box.max.x, 0, s.box.min.x - sealBox.max.x), Math.max(sealBox.min.z - s.box.max.z, 0, s.box.min.z - sealBox.max.z));
        if (d < 18 - 1e-6) out.push(`${at}: deck ${s.id} stands ${d.toFixed(1)} m from the hard line (the way-on seal; ≥ 18)`);
      }
    }
    // --- the soft perimeter: ≤ 4 m tall
    for (const r of A.perimeter) {
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      const met = phys.querySolids(box3(cx - 0.05, y - 5, cz - 0.05, cx + 0.05, y + 40, cz + 0.05));
      // (nothing met is not "0 m tall": the wall the record names is not there, and the row would pass on empty air)
      if (!met.length) out.push(`${at}: no wall stands on the perimeter at (${cx.toFixed(1)}, ${cz.toFixed(1)})`);
      const top = Math.max(...met.map((s) => s.box.max.y), y);
      if (top - y > 4 + 1e-6) out.push(`${at}: the perimeter at (${cx.toFixed(1)}, ${cz.toFixed(1)}) stands ${(top - y).toFixed(1)} m (a soft line ≤ 4 m)`);
    }
    // --- the entrance door (Fort.gate): ≥ 3 m wide, 3.2–4 m tall
    const g = f.gate;
    if (!g) { if (!A.open) out.push(`${at}: no entrance door (Fort.gate)`); } // (the open fort: no gate, by the user's ruling)
    else if (Math.max(g.max.x - g.min.x, g.max.z - g.min.z) < 3 - 1e-6 || g.max.y - g.min.y < 3.2 - 1e-6 || (!A.roofed && g.max.y - g.min.y > 4 + 1e-6))
      out.push(`${at}: the entrance door is ${Math.max(g.max.x - g.min.x, g.max.z - g.min.z).toFixed(1)} × ${(g.max.y - g.min.y).toFixed(1)} m (≥ 3 wide, 3.2–4 tall)`);
    // --- the way on: sealed (Fort.seal: the stair-foot seal) and a shrine bell spot (arenas 1–3)
    if (A.exit) {
      if (!f.seal?.length) out.push(`${at}: no Fort.seal (the way-on seal)`);
      const sh = f.shrine;
      if (!sh) out.push(`${at}: no shrine bell spot (Fort.shrine)`);
      else {
        const near = phys.querySolids(box3(sh.x - 3, y + 0.1, sh.z - 3, sh.x + 3, y + 1.9, sh.z + 3)).filter((s) => Math.hypot(Math.max(s.box.min.x - sh.x, 0, sh.x - s.box.max.x), Math.max(s.box.min.z - sh.z, 0, sh.z - s.box.max.z)) < 3);
        if (near.length) out.push(`${at}: the shrine bell is within 3 m of solid ${near[0].id} (${near[0].tag})`);
        if (Math.abs(phys.groundHeight(sh.x, sh.z, y + 1).y - y) > 0.2) out.push(`${at}: the shrine bell is not on the arena floor`);
        if (phys.waterAt(sh.x, sh.z)) out.push(`${at}: the shrine bell stands in water`);
        if (!boxContainsXZ(c, sh.x, sh.z)) out.push(`${at}: the shrine bell is off the fight floor`);
        const cx = (c.min.x + c.max.x) / 2, cz = (c.min.z + c.max.z) / 2;
        const centre = { x: cx, y: phys.groundHeight(cx, cz, y + 12).y + 1.5, z: cz }; // (on whatever stands at the centre: a deck)
        if (!phys.lineOfSight(centre, { x: sh.x, y: y + 1.5, z: sh.z })) out.push(`${at}: the shrine bell cannot be seen from the arena's centre`);
      }
    }
    // --- the boss and his squad (the modules key on these): A1 the Bandit King + bandits; A2 the Dragon Empress + two
    // heavies IN HER group; A3 the Hollow Ronin + three phantoms in his group; A4 the Shogun
    {
      const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId);
      const want: Record<string, { cls: string; n: number } | null> = { banditKing: { cls: 'bandit', n: 1 }, dragonEmpress: { cls: 'heavy', n: 2 }, hollowRonin: { cls: 'phantom', n: 3 }, shogun: null };
      if (!boss) out.push(`${at}: no boss spawn ${f.bossSpawnId}`);
      else {
        if (boss.boss !== A.boss) out.push(`${at}: the boss spawn is ${boss.boss ?? 'unset'} (needs ${A.boss})`);
        const w = want[A.boss];
        if (w) {
          const pool = level.spawns.enemies.filter((e) => e.groupId === boss.groupId && e.id !== boss.id);
          const n = pool.filter((e) => classOfSpawn(e) === w.cls).length;
          const wrong = pool.filter((e) => classOfSpawn(e) !== w.cls);
          if (n < w.n) out.push(`${at}: ${n} ${w.cls}(s) in the boss's group ${boss.groupId} (needs ${w.n})`);
          if (wrong.length) out.push(`${at}: the boss's group holds ${wrong.map((e) => `${e.id} (${classOfSpawn(e)})`).join(', ')} (only ${w.cls}s)`);
        }
      }
    }
    // --- kick pairs: two facing plain faces 2.5–4 m apart, each ≥ 1.2 m wide, 4–4.5 m tall (deck blocks; the hall's pillars)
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
        const met = [a, b].filter((h) => h?.solid).length;
        if (!a?.solid || !b?.solid) return `a side has no face (${met} of its 2 rays meet a solid)`;
        const w = Math.hypot(b.point.x - a.point.x, b.point.z - a.point.z);
        if (w < 2.5 - 1e-6 || w > 4 + 1e-6) return `faces ${w.toFixed(2)} m apart (2.5–4)`;
        for (const s of [a.solid, b.solid]) {
          if (s.climbable) return `solid ${s.id} is climbable (kick faces are plain)`;
          const wide = k.axis === 'z' ? s.box.max.z - s.box.min.z : s.box.max.x - s.box.min.x;
          if (wide < 1.2 - 1e-6) return `solid ${s.id}'s face is ${wide.toFixed(2)} m wide (≥ 1.2)`;
          if (s.box.max.y - y < 4 - 1e-6) return `solid ${s.id} is ${(s.box.max.y - y).toFixed(2)} m tall (≥ 4)`;
          // outside the roofed hall a kick pair's blocks are decks: 4–4.5 m tall, their tops boss-usable
          if (!A.roofed && s.box.max.y - y > 4.5 + 1e-6) return `solid ${s.id} is ${(s.box.max.y - y).toFixed(2)} m tall (a deck block ≤ 4.5)`;
          if (!A.roofed && !A.decks.includes(s.id)) return `solid ${s.id} is not one of the arena's decks (a kick pair is the gap between two decks)`;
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
    // --- the Empress's court is DRY (the user: "theres a water region in the fire empresses temple, which doesnt make a lot
    // of sense, we should remove that"): no water record reaches into her fort's box, and no walkable water on her floor
    if (A.boss === 'dragonEmpress') {
      const f = (level.forts ?? []).find((q) => q.id === A.fortId);
      const B = f ? f.bounds : c;
      const wet = level.rivers.filter((r) => r.points.some((p) => boxContainsXZ(B, p.x, p.y)));
      if (wet.length) out.push(`${at}: ${wet.length} water record(s) inside her court (it is dry)`);
      let pools = 0;
      for (let x = c.min.x + 0.5; x < c.max.x; x += 1) for (let z = c.min.z + 0.5; z < c.max.z; z += 1) if (phys.waterAt(x, z)) pools++;
      if (pools) out.push(`${at}: water on ${pools} cells of her floor (it is dry)`);
    }
    // --- the Ronin's graveyard: no dead-end corner — no standable cell whose open ways (8 directions, 4 m) all lie within one 90° sector
    if (A.boss === 'hollowRonin') {
      const { cells, tested } = deadEndCells(f, y, phys);
      if (cells.length) out.push(`${at}: ${cells.length} dead-end cell(s), first at (${cells[0].x.toFixed(1)}, ${cells[0].z.toFixed(1)})`);
      if (!tested) out.push(`${at}: the dead-end check found no cell to test`);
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

/** The declared building sites (builder group ids): every built structure belongs to one of them. */
export const STRUCTURE_SITES: Record<number, string> = {
  1320: 'the river crossings of the bamboo road (the plank bridge, the stepping stones, the ford)',
  101: "the Bandit King's toll camp",
  102: "the Dragon Empress's lantern court",
  103: "the Hollow Ronin's sunken shrine (ruins)",
  104: "the Shogun's hilltop temple",
  1100: 'the path stairs and torii',
  1101: 'the shrine alley',
  1103: 'the avenue watch platform',
  1104: "the temple gate archer's platform",
  1300: 'the spawn gate',
  1310: 'the sakura camp',
  2001: 'the pond bridge',
  2002: 'the pond bridge',
  2003: 'the pond crossing',
};
/** Ruins may end in free (broken) wall ends. */
const RUIN_SITES = new Set([103]);
const STRUCTURE_TAGS = new Set(['wall', 'wall-post', 'house', 'woodshed', 'shed-roof', 'roof', 'fence', 'palisade', 'deck', 'platform', 'crate', 'plinth', 'temple-wall', 'shrine-wall', 'crimson-pavilion', 'temple-hall', 'gatepost', 'gate-door', 'gatehouse', 'gatehouse-roof', 'beam', 'pillar', 'temple-pillar', 'temple-beam', 'bridge', 'door', 'seal']);
const WALL_TAGS = new Set(['wall', 'palisade', 'temple-wall', 'shrine-wall', 'fence']);

/**
 * NO INCOMPLETE OR STRAY STRUCTURES (cut 1A, the user: "Houses/walls should only exist if they are complete"):
 *  - every structure solid (walls, houses, roofs, fences, palisades, decks, crates, plinths, pillars, beams, bridges,
 *    gates — by tag or by material plaster / roof) belongs to a DECLARED SITE (its builder group), or lies inside a
 *    fort's bounds;
 *  - a house / shed has a roof covering its footprint;
 *  - a wall run is terminated at both ends (against another solid or rising ground), except at a declared ruin.
 */
export function structureProblems(level: Level, phys: PhysicsWorld): { problems: string[]; siteless: number } {
  const out: string[] = [];
  const inFort = (sd: Solid) => (level.forts ?? []).some((f) => sd.box.min.x >= f.bounds.min.x - 0.5 && sd.box.max.x <= f.bounds.max.x + 0.5 && sd.box.min.z >= f.bounds.min.z - 0.5 && sd.box.max.z <= f.bounds.max.z + 0.5);
  const isStructure = (sd: Solid) => STRUCTURE_TAGS.has(sd.tag ?? '') || sd.material === 'plaster' || sd.material === 'roof';
  let siteless = 0;
  for (const sd of level.solids) {
    if (!isStructure(sd)) continue;
    if ((sd.group !== undefined && STRUCTURE_SITES[sd.group]) || inFort(sd)) continue;
    siteless++;
    if (out.length < 8) out.push(`structure solid ${sd.id} (${sd.tag ?? sd.material}) at (${((sd.box.min.x + sd.box.max.x) / 2).toFixed(1)}, ${((sd.box.min.z + sd.box.max.z) / 2).toFixed(1)}): belongs to no declared site`);
  }
  for (const sd of level.solids) {
    if (sd.tag !== 'house' && sd.tag !== 'woodshed') continue;
    const roof = level.solids.some((r) => r.material === 'roof' && r.box.min.y >= sd.box.max.y - 0.6 && r.box.min.x <= sd.box.min.x + 0.05 && r.box.max.x >= sd.box.max.x - 0.05 && r.box.min.z <= sd.box.min.z + 0.05 && r.box.max.z >= sd.box.max.z - 0.05);
    if (!roof) out.push(`house ${sd.id}: no roof over its footprint`);
  }
  const ends: string[] = [];
  for (const sd of level.solids) {
    if (!WALL_TAGS.has(sd.tag ?? '') || (sd.group !== undefined && RUIN_SITES.has(sd.group))) continue;
    const b = sd.box;
    const alongX = b.max.x - b.min.x >= b.max.z - b.min.z;
    const y = (b.min.y + b.max.y) / 2;
    const probes = alongX
      ? [{ x: b.min.x - 0.3, z: (b.min.z + b.max.z) / 2 }, { x: b.max.x + 0.3, z: (b.min.z + b.max.z) / 2 }]
      : [{ x: (b.min.x + b.max.x) / 2, z: b.min.z - 0.3 }, { x: (b.min.x + b.max.x) / 2, z: b.max.z + 0.3 }];
    const inner = alongX
      ? [{ x: b.min.x + 0.2, z: (b.min.z + b.max.z) / 2 }, { x: b.max.x - 0.2, z: (b.min.z + b.max.z) / 2 }]
      : [{ x: (b.min.x + b.max.x) / 2, z: b.min.z + 0.2 }, { x: (b.min.x + b.max.x) / 2, z: b.max.z - 0.2 }];
    for (const [i, q] of probes.entries()) {
      const covers = (o: Solid, p: { x: number; z: number }) => o.id !== sd.id && p.x >= o.box.min.x - 0.05 && p.x <= o.box.max.x + 0.05 && p.z >= o.box.min.z - 0.05 && p.z <= o.box.max.z + 0.05 && o.box.max.y >= y && o.box.min.y <= y;
      // terminated: by another solid beyond the end, by rising ground, or by an end post standing over the end
      const solid = level.solids.some((o) => covers(o, q) || (o.tag === 'wall-post' && covers(o, inner[i])));
      if (!solid && phys.terrainHeight(q.x, q.z) < y) ends.push(`wall ${sd.id} (${sd.tag}) at (${((b.min.x + b.max.x) / 2).toFixed(1)}, ${((b.min.z + b.max.z) / 2).toFixed(1)}): a free end at (${q.x.toFixed(1)}, ${q.z.toFixed(1)})`);
    }
  }
  out.push(...ends.slice(0, 10));
  if (ends.length > 10) out.push(`… ${ends.length - 10} more free wall ends`);
  return { problems: out, siteless };
}

/** The solids that are walkable floors of their site (decor and sitters may rest on them): seat logs, decks, bridges,
 *  lantern plinths, stair treads. Tree trunks, boughs, rocks and crates are not. */
export const FLOOR_TAGS = new Set(['seat', 'platform', 'bridge', 'plinth', 'deck', 'temple-step', 'gatehouse-roof']);
/** True when a declared floor's top lies within `tol` of y under (x, z) (and nothing else is the support). */
function onDeclaredFloor(level: Level, x: number, z: number, y: number, tol: number): boolean {
  return level.solids.some((sd) => FLOOR_TAGS.has(sd.tag ?? '') && x >= sd.box.min.x - 0.05 && x <= sd.box.max.x + 0.05 && z >= sd.box.min.z - 0.05 && z <= sd.box.max.z + 0.05 && Math.abs(sd.box.max.y - y) <= tol);
}
/** Kinds of decor that REST on something (never hang or float): fires, lanterns, tents, route banners and chalk. */
const RESTING = (d: { kind: string; tag?: string }) => (d.kind === 'campfire' && d.tag !== 'brazier') /* a brazier is a bowl on its own legs */ || d.kind === 'lantern' || d.kind === 'stoneLantern' || (d.kind === 'routeMarker' && d.tag !== 'flags') || (d.kind === 'house' && d.tag === 'bandit-tent');

/** Resting decor sits on the terrain or on a declared floor of its site (|y − support| ≤ 0.1 m) — never on a tree's
 *  trunk or bough, a rock, a crate, or anything else above the ground. */
export function restingProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const d of level.decor) {
    if (!RESTING(d)) continue;
    const t = phys.terrainHeight(d.pos.x, d.pos.z);
    const onGround = Math.abs(d.pos.y - t) <= 0.1;
    if (onGround || onDeclaredFloor(level, d.pos.x, d.pos.z, d.pos.y, 0.1)) continue;
    const under = level.solids.find((sd) => d.pos.x >= sd.box.min.x - 0.05 && d.pos.x <= sd.box.max.x + 0.05 && d.pos.z >= sd.box.min.z - 0.05 && d.pos.z <= sd.box.max.z + 0.05 && Math.abs(sd.box.max.y - d.pos.y) <= 0.1);
    if (out.length < 8) out.push(`decor ${d.id} (${d.kind}${d.tag ? ` ${d.tag}` : ''}) at (${d.pos.x.toFixed(1)}, ${d.pos.y.toFixed(2)}, ${d.pos.z.toFixed(1)}): ${under ? `rests on solid ${under.id} (${under.tag ?? under.material}) — not a floor` : `floats ${(d.pos.y - t).toFixed(2)} m over the terrain`}`);
  }
  return out;
}

/** (Superseded in validateAscent by the terrain coder's `validateWater`; kept for its tests.) The river never folds: every flowing reach descends (never rising downstream) at ≤ 10° per segment, and every
 *  height change between consecutive reaches is exactly one `Fall` (lip at the upper reach's end, foot at the lower's
 *  start). */
export function riverProblems(level: Level): string[] {
  const out: string[] = [];
  const reaches = level.rivers.filter((r) => r.flow > 0);
  const falls = ((level as Level & { falls?: { lip: { x: number; y: number; z: number }; foot: { x: number; y: number; z: number } }[] }).falls ?? []);
  for (const [ri, r] of reaches.entries())
    for (let k = 1; k < r.points.length; k++) {
      const run = Math.hypot(r.points[k].x - r.points[k - 1].x, r.points[k].y - r.points[k - 1].y);
      const dy = r.surfaceY[k] - r.surfaceY[k - 1];
      const deg = (Math.atan2(Math.abs(dy), run) * 180) / Math.PI;
      if (dy > 1e-6 || deg > 10 + 1e-6) out.push(`river reach ${ri} segment ${k} at (${r.points[k].x.toFixed(1)}, ${r.points[k].y.toFixed(1)}): ${dy > 0 ? 'rises downstream' : `drops at ${deg.toFixed(1)}°`} (≤ 10°, a fall is its own record)`);
    }
  for (let i = 1; i < reaches.length; i++) {
    const a = reaches[i - 1];
    const b = reaches[i];
    const ya = a.surfaceY[a.surfaceY.length - 1];
    const yb = b.surfaceY[0];
    const pa = a.points[a.points.length - 1];
    const pb = b.points[0];
    if (Math.abs(ya - yb) < 0.05) continue;
    const n = falls.filter((f) => Math.hypot(f.lip.x - pa.x, f.lip.z - pa.y) < 8 && Math.hypot(f.foot.x - pb.x, f.foot.z - pb.y) < 8).length;
    if (n !== 1) out.push(`river: reaches ${i - 1} → ${i} change height ${(ya - yb).toFixed(1)} m at (${pa.x.toFixed(1)}, ${pa.y.toFixed(1)}) with ${n} falls (exactly one)`);
  }
  return out;
}

/** The paths rounded and meandered: every walked path but the stairs (axis-aligned treads), the shrine alley and the
 *  slot ravine (straight between their walls), the pond's hops and — until the next cut — the thousand gates. */
export const ROUNDED_PATHS = ['grove', 'toll-road', 'A1-floor', 'A1-court', 'A2-floor', 'A3-floor', 'temple-gate', 'A4-floor'];
/** ROUNDED, MEANDERING PATHS: at every interior point the heading changes ≤ 15° and the turn radius is ≥ 8 m on roads
 *  (≥ 3.6 m wide) / 5 m on narrower paths; points ≤ 2 m apart on curves (≤ 6 m on straights); and the path actually
 *  meanders about its control spline (lateral deviation: standard deviation ≥ 0.25 m, maximum ≤ 1.6 m). */
export function pathShapeProblems(paths = ASCENT.paths.filter((p) => ROUNDED_PATHS.includes(p.id)), base = PATH_BASE, fixed = PATH_FIXED): string[] {
  const out: string[] = [];
  for (const p of paths) {
    const P = p.points;
    const minR = p.width >= 3.6 ? 8 : 5;
    for (let k = 1; k < P.length; k++) {
      const seg = Math.hypot(P[k][0] - P[k - 1][0], P[k][2] - P[k - 1][2]);
      if (k + 1 < P.length) {
        const h1 = Math.atan2(P[k][0] - P[k - 1][0], P[k][2] - P[k - 1][2]);
        const h2 = Math.atan2(P[k + 1][0] - P[k][0], P[k + 1][2] - P[k][2]);
        let d = Math.abs(h2 - h1);
        if (d > Math.PI) d = 2 * Math.PI - d;
        const seg2 = Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][2] - P[k][2]);
        const R = d < 1e-9 ? Infinity : (seg + seg2) / 2 / d;
        if ((d * 180) / Math.PI > 15 + 1e-6 || R < minR - 1e-6) out.push(`path '${p.id}' at (${P[k][0]}, ${P[k][2]}): turns ${((d * 180) / Math.PI).toFixed(1)}° (radius ${R.toFixed(1)} m; ≤ 15°, ≥ ${minR} m)`);
        if (d > (1 * Math.PI) / 180 && seg > 2.05) out.push(`path '${p.id}' at (${P[k][0]}, ${P[k][2]}): ${seg.toFixed(1)} m between points on a curve (≤ 2)`);
      }
      if (seg > 6.05) out.push(`path '${p.id}' at (${P[k][0]}, ${P[k][2]}): ${seg.toFixed(1)} m between points (≤ 6)`);
    }
    const b = base[p.id];
    if (b && b.length >= 2) {
      // lateral deviation from the base spline, measured away from the fixed features (± 6 m fade)
      const arc: number[] = [0];
      for (let k = 1; k < b.length; k++) arc.push(arc[k - 1] + Math.hypot(b[k][0] - b[k - 1][0], b[k][2] - b[k - 1][2]));
      const held = (sArc: number) => (fixed[p.id] ?? []).some(([a, c]) => sArc > a - 6 && sArc < c + 6);
      const dev: number[] = [];
      let maxAll = 0;
      for (const [x, , z] of P) {
        let best = Infinity;
        let bs = 0;
        for (let k = 1; k < b.length; k++) {
          const dx = b[k][0] - b[k - 1][0];
          const dz = b[k][2] - b[k - 1][2];
          const t = Math.max(0, Math.min(1, ((x - b[k - 1][0]) * dx + (z - b[k - 1][2]) * dz) / (dx * dx + dz * dz || 1)));
          const d = Math.hypot(b[k - 1][0] + dx * t - x, b[k - 1][2] + dz * t - z);
          if (d < best) (best = d), (bs = arc[k - 1] + t * (arc[k] - arc[k - 1]));
        }
        maxAll = Math.max(maxAll, best);
        if (!held(bs)) dev.push(best);
      }
      const free = dev.length > 0; // (a path held over its whole length — an arena floor among its tuned fixtures — has nothing to wander)
      if (dev.length === 0) dev.push(0);
      const mean = dev.reduce((a, v) => a + v, 0) / dev.length;
      const sd = Math.sqrt(dev.reduce((a, v) => a + (v - mean) ** 2, 0) / dev.length + mean * mean);
      const max = maxAll;
      if (free && sd < 0.25) out.push(`path '${p.id}': wanders ${sd.toFixed(2)} m (rms) from its spline — it should meander (≥ 0.25)`);
      if (max > 1.6) out.push(`path '${p.id}': wanders up to ${max.toFixed(2)} m from its spline (≤ 1.6)`);
    }
  }
  return out.slice(0, 12);
}

/** DEBUG STARTS: a section beyond a sealed arena skips that arena's boss — `skip` ≥ the bosses behind it (its leg's
 *  index); and the beats are all there (spawn, ambushes, crossings, glade, reveal, every arena entry, every later leg's
 *  start, every line's start, every cache). */
export function sectionProblems(level: Level): string[] {
  const out: string[] = [];
  const secs = level.sections ?? [];
  for (const sc of secs) {
    const leg = legAt(sc.pos.x, sc.pos.z);
    const need = leg ? LEGS.indexOf(leg) : 0;
    if ((sc.skip ?? 0) < need) out.push(`section '${sc.id}' at (${sc.pos.x.toFixed(1)}, ${sc.pos.z.toFixed(1)}): on ${leg!.id}, behind ${need} sealed arena(s), but skip ${sc.skip ?? 0}`);
  }
  const ids = new Set(secs.map((q) => q.id));
  const want = ['spawn', 'bridge', 'stones', 'ford', 'glade', 'reveal', 'A1-entry', 'A2-entry', 'A3-entry', 'A4-entry', 'leg-2', 'leg-3', 'leg-4', ...(level.routes ?? []).map((r) => `line-${r.id}`), ...(level.pickups ?? []).map((p) => `cache-${p.id}`)];
  for (const groupId of new Set(level.spawns.enemies.filter((e) => (e as { ambush?: unknown }).ambush).map((e) => e.groupId))) want.push(`ambush-${groupId}`);
  for (const id of want) if (!ids.has(id)) out.push(`section '${id}': missing (a debug start for every beat)`);
  return out;
}

/** THE CARVED VALLEY (the terrain coder's rule): no face steeper than 70° and taller than 4 m outside its declared
 *  features (the falls, the slot ravine, the river's gorge at the gate, the temple rock). */
export function reliefShapeProblems(level: Level): string[] {
  const info = RELIEF_OF.get(level);
  if (!info) return [];
  // (the whole map, the terrain's declared features exempt; faces within 4 m of the level's bounds are outside the
  // playable world)
  const B = level.bounds;
  const faces = sheerFaces(level, reliefFeatures(info).inFeature).filter((f) => f.x > B.min.x + 4 && f.x < B.max.x - 4 && f.z > B.min.z + 4 && f.z < B.max.z - 4);
  return faces.slice(0, 6).map((f) => `relief: a sheer face ${f.h.toFixed(1)} m tall at (${f.x.toFixed(1)}, ${f.z.toFixed(1)}) outside the declared cliffs (> 70°, > 4 m)`).concat(faces.length > 6 ? [`relief: … ${faces.length - 6} more sheer faces`] : []);
}

/** NO ROAD UNDER WATER: every `Level.paths` point stands on ground (or a deck / stone) at least 0.1 m over any river
 *  surface there — except inside a declared ford (the paved crossing's ± 4 m) and still shallow water (A2's channel). */
/**
 * WATER NEVER HURTS THE PLAYER (the user's standing rule): a 'deepWater' zone is a BOUNDARY only. (a) None within 3 m (plan)
 * of a path point, a crossing (deck, stone, ford paving), an arena's courtyard, a checkpoint or a river's mouth (where a
 * river meets the pond); (b) each is tagged 'boundary:fall' (inside its fall's lip–foot footprint + 1 m) or
 * 'boundary:edge' (beyond the playable edge: behind the spawn gate, or outside the level's walkable bounds); (c) each has a
 * standable return pose on the playable side within 12 m; (d) no kill volume overlaps a water surface or a deep-water zone.
 */
export function waterZoneProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const deep = level.zones.filter((z) => z.kind === 'deepWater');
  const planD = (b: Box3, x: number, z: number) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));
  const pts: { x: number; z: number; what: string }[] = [];
  for (const p of level.paths ?? []) for (const q of p.points) pts.push({ x: q.x, z: q.z, what: `path '${p.id}'` });
  for (const s of level.solids) if (s.tag === 'bridge' || s.tag === 'stepping-stone' || s.tag === 'ford-paving') pts.push({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2, what: `crossing ${s.tag} ${s.id}` });
  for (const c of level.checkpoints) pts.push({ x: c.pos.x, z: c.pos.z, what: `checkpoint ${c.id}` });
  const P = VL.pond;
  for (const r of level.rivers) {
    // a river's mouth: its end point nearest the pond's shore, when it lies within 2 m of the shore
    for (const e of [r.points[0], r.points[r.points.length - 1]]) {
      const k = Math.hypot((e.x - P.centre[0]) / P.rx, (e.y - P.centre[1]) / P.rz);
      if (Math.abs(k - 1) * Math.min(P.rx, P.rz) < 2) pts.push({ x: e.x, z: e.y, what: 'a river mouth' });
    }
  }
  const falls = withFalls(level).falls ?? [];
  const S = VL.stops.find((st) => st.kind === 'spawn');
  for (const z of deep) {
    const at = `deepWater zone ${z.id} '${z.tag ?? ''}'`;
    // (a)
    const near = pts.find((p) => planD(z.box, p.x, p.z) < 3);
    if (near) out.push(`${at}: within 3 m of ${near.what} at (${near.x.toFixed(1)}, ${near.z.toFixed(1)}) — water never hurts: no zone where the player walks or swims`);
    for (const f of level.forts) if (planD(z.box, Math.max(f.courtyard.min.x, Math.min((z.box.min.x + z.box.max.x) / 2, f.courtyard.max.x)), Math.max(f.courtyard.min.z, Math.min((z.box.min.z + z.box.max.z) / 2, f.courtyard.max.z))) < 3) out.push(`${at}: within 3 m of arena ${f.id}'s courtyard`);
    // (b)
    const tag = z.tag ?? '';
    if (tag === 'boundary:fall') {
      const inFall = falls.some((f) => {
        const x0 = Math.min(f.lip.x, f.foot.x) - f.halfWidth - 1, x1 = Math.max(f.lip.x, f.foot.x) + f.halfWidth + 1;
        const z0 = Math.min(f.lip.z, f.foot.z) - f.halfWidth - 1, z1 = Math.max(f.lip.z, f.foot.z) + f.halfWidth + 1;
        return z.box.min.x >= x0 && z.box.max.x <= x1 && z.box.min.z >= z0 && z.box.max.z <= z1;
      });
      if (!inFall) out.push(`${at}: a 'boundary:fall' zone outside every fall's lip–foot footprint + 1 m`);
    } else if (tag === 'boundary:edge') {
      const behindGate = z.box.max.z <= -433 + 0.5 && S;
      if (!behindGate) out.push(`${at}: a 'boundary:edge' zone that is not beyond the playable edge (behind the spawn gate)`);
    } else out.push(`${at}: not a boundary ('boundary:fall' or 'boundary:edge') — water never hurts the player`);
    // (c) a standable return pose on the playable side within 12 m
    let ok = false;
    const cx = (z.box.min.x + z.box.max.x) / 2;
    const cz = (z.box.min.z + z.box.max.z) / 2;
    for (let r = 1; r <= 12 && !ok; r += 1)
      for (let a = 0; a < 16 && !ok; a++) {
        const x = Math.max(z.box.min.x, Math.min(cx, z.box.max.x)) + Math.sin((a * Math.PI) / 8) * (planD(z.box, cx, cz) + r + Math.max(z.box.max.x - z.box.min.x, z.box.max.z - z.box.min.z) / 2);
        const zz = cz + Math.cos((a * Math.PI) / 8) * (r + Math.max(z.box.max.x - z.box.min.x, z.box.max.z - z.box.min.z) / 2);
        if (planD(z.box, x, zz) > 12 || (tag === 'boundary:edge' && zz < -433)) continue;
        const g = phys.groundHeight(x, zz, 200).y;
        if (phys.terrain.slopeDeg(x, zz) > MAX_WALK_SLOPE_DEG || phys.waterAt(x, zz) || deep.some((d) => planD(d.box, x, zz) === 0)) continue;
        if (phys.isFree(box3(x - 0.3, g + 0.4, zz - 0.3, x + 0.3, g + 1.9, zz + 0.3))) ok = true;
      }
    if (!ok) out.push(`${at}: no standable return pose on the playable side within 12 m`);
  }
  // (d)
  for (const k of level.zones.filter((z) => z.kind === 'killVolume')) {
    if (deep.some((d) => boxesOverlap(d.box, k.box))) out.push(`kill volume ${k.id} '${k.tag ?? ''}' overlaps a deep-water zone`);
    let wet = false;
    for (let x = k.box.min.x; x <= k.box.max.x && !wet; x += 2)
      for (let z = k.box.min.z; z <= k.box.max.z && !wet; z += 2) {
        const w = phys.waterAt(x, z);
        if (w && w.surfaceY >= k.box.min.y && w.surfaceY <= k.box.max.y) wet = true;
      }
    if (wet) out.push(`kill volume ${k.id} '${k.tag ?? ''}' holds a water surface (a lethal drop is a dry gorge or the kill plane)`);
  }
  return out;
}

/** A river record's surface, width, plan distance and flow direction at the point of its centreline nearest (x, z). */
function riverNearest(r: Level['rivers'][number], x: number, z: number): { d: number; half: number; y: number; dx: number; dz: number } {
  let best = { d: Infinity, half: 0, y: 0, dx: 0, dz: 1 };
  for (let k = 0; k + 1 < r.points.length; k++) {
    const a = r.points[k];
    const b = r.points[k + 1];
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.y) * dz) / L2));
    const d = Math.hypot(a.x + dx * t - x, a.y + dz * t - z);
    if (d < best.d) best = { d, half: (r.widths[k] + (r.widths[k + 1] - r.widths[k]) * t) / 2, y: r.surfaceY[k] + (r.surfaceY[k + 1] - r.surfaceY[k]) * t, dx: dx / Math.sqrt(L2), dz: dz / Math.sqrt(L2) };
  }
  return best;
}

/**
 * BOUNDARY WATER IS TWO-SIDED (the lead, 18:51, from the water-run review: a run tests the standing body, not the water
 * column, so a SUBMERGED deep-water zone is run straight over). Every deep-water zone that exists is a boundary, and it
 * must STOP a runner: over its whole footprint its box reaches from the bed to ≥ 0.5 m ABOVE the water's surface, and
 * across the flow it spans the water bank to bank (walking out from every wet point of it, perpendicular to the local
 * flow, every wet point up to the bank lies inside it — no runnable strip beside it). (The zone's tag, place and return
 * pose: waterZoneProblems; playable water carries no zone at all: waterZoneProblems (a)–(b).)
 */
export function boundaryZoneProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const inPlan = (b: Box3, x: number, z: number) => x >= b.min.x - 1e-6 && x <= b.max.x + 1e-6 && z >= b.min.z - 1e-6 && z <= b.max.z + 1e-6;
  for (const z of level.zones.filter((q) => q.kind === 'deepWater')) {
    const at = `deepWater zone ${z.id} '${z.tag ?? ''}'`;
    let low: string | null = null;
    let bed: string | null = null;
    let strip: string | null = null;
    for (let x = z.box.min.x; x <= z.box.max.x + 1e-6; x += 0.5)
      for (let zz = z.box.min.z; zz <= z.box.max.z + 1e-6; zz += 0.5) {
        const w = phys.waterAt(x, zz);
        if (!w) continue;
        if (!low && z.box.max.y < w.surfaceY + 0.5) low = `top ${z.box.max.y.toFixed(2)} at (${x.toFixed(1)}, ${zz.toFixed(1)}) against the surface ${w.surfaceY.toFixed(2)}`;
        if (!bed && z.box.min.y > phys.terrain.height(x, zz) + 0.05) bed = `(${x.toFixed(1)}, ${zz.toFixed(1)})`;
        if (!strip) {
          const r = riverNearest(w.river, x, zz);
          for (const sg of [1, -1])
            for (let k = 0.5; k <= 20 && !strip; k += 0.5) {
              const px = x + -r.dz * sg * k;
              const pz = zz + r.dx * sg * k;
              if (!phys.waterAt(px, pz)) break;
              if (!inPlan(z.box, px, pz)) strip = `(${px.toFixed(1)}, ${pz.toFixed(1)})`;
            }
        }
      }
    if (low) out.push(`${at}: a submerged boundary (${low}): a runner crosses over it — the zone must reach ≥ 0.5 m above the surface`);
    if (bed) out.push(`${at}: does not reach the bed at ${bed}`);
    if (strip) out.push(`${at}: runnable water beside it at ${strip} — a boundary spans the water bank to bank`);
  }
  return out;
}

/**
 * WATER A RUNNER MEETS (the terrain coder's `waterRunProblems`, water.ts, on the assembled level): no kerb outside a
 * declared fall, no ambiguous bank, no solid standing up out of runnable water or within 1 m of it — except a BRIDGE's
 * own pieces (every solid of a group with a 'bridge' deck: decks, rails, piers), the crossings by design, as the rule
 * already exempts stepping stones. Its BARS (a shelf just under the surface) are the relief's bed: ratcheted in
 * src/poc/world/water.test.ts, not here.
 */
/** A river reaches the pond AT its shore: no point of any other water record lies inside the pond's outline by more than
 *  0.5 m (the user's seam: the last reach drawn as a sheet across the pond). */
export function pondMouthProblems(level: Level): string[] {
  const P = VL.pond;
  const inside = (x: number, z: number) => (1 - Math.hypot((x - P.centre[0]) / P.rx, (z - P.centre[1]) / P.rz)) * Math.min(P.rx, P.rz);
  const out: string[] = [];
  level.rivers.forEach((r, i) => {
    if (r.points.every((q) => inside(q.x, q.y) > -1)) return; // (the pond's own record)
    for (const q of r.points) if (inside(q.x, q.y) > 0.5) out.push(`river ${i}: its point (${q.x.toFixed(1)}, ${q.y.toFixed(1)}) lies ${inside(q.x, q.y).toFixed(1)} m inside the pond's outline (a reach ends at the shore)`);
  });
  return out;
}

/** No loose rock in or within 1 m of runnable water, and no staircase of rocks beside a fall (`wetRock`, the build's own
 *  predicate: the reviewer found seven the water-run rule let through). */
export function wetRockProblems(level: Level, phys: PhysicsWorld): string[] {
  return level.solids.filter((s) => wetRock(level, phys, s)).map((s) => `rock ${s.id} at (${((s.box.min.x + s.box.max.x) / 2).toFixed(1)}, ${((s.box.min.z + s.box.max.z) / 2).toFixed(1)}), top ${s.box.max.y.toFixed(2)}: stands up out of runnable water (or within 1 m of it)`);
}

/** NOTHING THROUGH A FALL'S CURTAIN (World Art's frame of the pond's out-fall: two cones through the sheet's foot): no
 *  terrain vertex or solid stands > 0.1 m over the plunge pool inside any fall's curtain footprint (the terrain coder's
 *  `curtainProblems`, the pond included in `level.rivers`), and every curtain lands in water at its foot. */
export function curtainThrough(level: Level, phys: PhysicsWorld): string[] {
  const c = curtainProblems(level, withFalls(level).falls ?? [], (x, z) => phys.waterAt(x, z));
  return [...c.through, ...c.hanging];
}

export function ascentWaterRunProblems(level: Level, phys: PhysicsWorld): string[] {
  const bridgeGroups = new Set(level.solids.filter((s) => s.tag === 'bridge' && s.group !== undefined).map((s) => s.group));
  // DESIGNED pieces at the water, exempt like the stepping stones: every bridge's pieces; the spawn gate's water arch
  // (its posts and grate: the map edge the river leaves by); arena fixtures inside a fort's box (a tuned fight); a stair's foot tread at the shore it rises from (a bank step)
  const stairEnds = (level.paths ?? []).filter((q) => q.surface === 'stairs').flatMap((q) => [q.points[0], q.points[q.points.length - 1]]);
  const designed = (s: Level['solids'][number]) => {
    if (s.group !== undefined && bridgeGroups.has(s.group)) return true;
    const cx = (s.box.min.x + s.box.max.x) / 2;
    const cz = (s.box.min.z + s.box.max.z) / 2;
    if ((s.tag === 'gatepost' || s.tag === 'grate') && cz <= SPAWN_GATE.z1 + 1 && cz >= SPAWN_GATE.z0 - 1) return true;
    if (level.forts.some((f) => cx >= f.bounds.min.x && cx <= f.bounds.max.x && cz >= f.bounds.min.z && cz <= f.bounds.max.z)) return true;
    return s.tag === 'temple-step' && stairEnds.some((q) => Math.hypot(q.x - cx, q.z - cz) < 1.5);
  };
  const solids = level.solids.filter((s) => !designed(s));
  return waterRunProblems({ ...level, solids }, (x, z) => phys.waterAt(x, z), (x, z) => phys.terrain.height(x, z), withFalls(level).falls ?? []).filter((m) => !/bar\(s\)/.test(m));
}

/** A bridge deck: the union of one group's contiguous 'bridge' solids, with its span axis and both ends. */
export interface BridgeDeck { group: number | undefined; box: Box3; axis: 'x' | 'z'; ids: number[] }
export function bridgeDecks(level: Level): BridgeDeck[] {
  const out: BridgeDeck[] = [];
  const pieces = level.solids.filter((s) => s.tag === 'bridge');
  const used = new Set<number>();
  for (const s of pieces) {
    if (used.has(s.id)) continue;
    used.add(s.id);
    let box = s.box;
    const ids = [s.id];
    // gather the same group's pieces that touch the deck so far (an arched bridge is a run of short pieces)
    for (let grew = true; grew; ) {
      grew = false;
      for (const q of pieces) {
        if (used.has(q.id) || q.group !== s.group) continue;
        const touch = q.box.min.x <= box.max.x + 0.01 && q.box.max.x >= box.min.x - 0.01 && q.box.min.z <= box.max.z + 0.01 && q.box.max.z >= box.min.z - 0.01;
        if (!touch) continue;
        used.add(q.id);
        ids.push(q.id);
        box = box3(Math.min(box.min.x, q.box.min.x), Math.min(box.min.y, q.box.min.y), Math.min(box.min.z, q.box.min.z), Math.max(box.max.x, q.box.max.x), Math.max(box.max.y, q.box.max.y), Math.max(box.max.z, q.box.max.z));
        grew = true;
      }
    }
    out.push({ group: s.group, box, axis: box.max.x - box.min.x >= box.max.z - box.min.z ? 'x' : 'z', ids });
  }
  return out;
}

/** One end of a bridge deck, measured: the dry bearing from the end inward (to the first water under any point across
 *  the deck), whether water lies under the end itself, the deck top there and the bank just beyond. */
export interface DeckEnd { at: number; bearing: number; topY: number; bankY: number; bankDry: boolean; bankSlope: number }
export function deckEnds(level: Level, phys: PhysicsWorld, d: BridgeDeck): DeckEnd[] {
  const bx = d.box;
  const lo = d.axis === 'x' ? bx.min.x : bx.min.z;
  const hi = d.axis === 'x' ? bx.max.x : bx.max.z;
  const c0 = d.axis === 'x' ? bx.min.z : bx.min.x;
  const c1 = d.axis === 'x' ? bx.max.z : bx.max.x;
  const at = (a: number, c: number) => (d.axis === 'x' ? { x: a, z: c } : { x: c, z: a });
  const pieces = level.solids.filter((s) => d.ids.includes(s.id));
  const topAt = (a: number) => Math.max(...pieces.filter((s) => (d.axis === 'x' ? s.box.min.x - 1e-3 <= a && a <= s.box.max.x + 1e-3 : s.box.min.z - 1e-3 <= a && a <= s.box.max.z + 1e-3)).map((s) => s.box.max.y), -Infinity);
  const out: DeckEnd[] = [];
  for (const [end, dir] of [[lo, 1], [hi, -1]] as const) {
    let bearing = hi - lo;
    for (let k = 0; k * 0.05 <= hi - lo; k++) {
      const a = end + dir * k * 0.05;
      let wet = false;
      for (let j = 0; j <= 6 && !wet; j++) {
        const p = at(a, c0 + 0.05 + ((c1 - c0 - 0.1) * j) / 6);
        if (phys.waterAt(p.x, p.z)) wet = true;
      }
      if (wet) {
        bearing = k * 0.05;
        break;
      }
    }
    const topY = topAt(end + dir * 0.05);
    const off = at(end - dir * 0.3, (c0 + c1) / 2);
    const bankY = phys.groundHeight(off.x, off.z, topY + 0.5).y;
    out.push({ at: end, bearing, topY, bankY, bankDry: !phys.waterAt(off.x, off.z), bankSlope: phys.terrain.slopeDeg(off.x, off.z) });
  }
  return out;
}

/** The user's bug ("the very first bridge over the river doesnt fully cross the river"): EVERY BRIDGE DECK SPANS THE
 *  WHOLE WATER — at each end ≥ 0.75 m of bearing on dry bank plus 0.5 m clear of the water (the drawn river is the
 *  physics water: the renderer's ribbon has the river's own widths at its surface, hidden wherever the ground stands
 *  above it), and just beyond the end dry, standable ground within a step (0.34 m) of the deck's top. */
export const DECK_BEARING = 0.75;
export const DECK_CLEAR = 0.5;
export function bridgeProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const d of bridgeDecks(level)) {
    const name = `bridge deck ${d.ids[0]} (group ${d.group}, ${d.axis === 'x' ? 'x' : 'z'} ${(d.axis === 'x' ? d.box.min.x : d.box.min.z).toFixed(1)}…${(d.axis === 'x' ? d.box.max.x : d.box.max.z).toFixed(1)})`;
    for (const e of deckEnds(level, phys, d)) {
      if (e.bearing < DECK_BEARING + DECK_CLEAR - 1e-6) out.push(`${name}: its end at ${e.at.toFixed(2)} has ${e.bearing.toFixed(2)} m of dry deck before the water (needs ${DECK_BEARING} m of bearing + ${DECK_CLEAR} m clear)`);
      if (!e.bankDry || e.bankSlope > MAX_WALK_SLOPE_DEG || Math.abs(e.topY - e.bankY) > 0.34 + 1e-6) out.push(`${name}: beyond its end at ${e.at.toFixed(2)} the bank is ${e.bankDry ? '' : 'in water, '}${e.bankSlope.toFixed(0)}°, ${(e.topY - e.bankY).toFixed(2)} m under the deck (dry, walkable, within 0.34 m)`);
    }
  }
  return out;
}

/** The walk crossings: each stepping-stone crossing's first and last stone is no harder to reach from dry ground than
 *  its own middle (the gap to dry ground ≤ its largest gap between stones, ≤ 2 m) and within a step (0.34 m) of the bank;
 *  the ford's paving meets dry ground within 0.3 m of each end. */
export function crossingProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const groups = new Map<number, Solid[]>();
  for (const s of level.solids) if (s.tag === 'stepping-stone') groups.set(s.group ?? -1, [...(groups.get(s.group ?? -1) ?? []), s]);
  for (const [g, st] of groups) {
    const cs = st.map((s) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2, r: (s.box.max.x - s.box.min.x) / 2, top: s.box.max.y }));
    const ax = Math.max(...cs.map((c) => c.x)) - Math.min(...cs.map((c) => c.x)) >= Math.max(...cs.map((c) => c.z)) - Math.min(...cs.map((c) => c.z)) ? 'x' : 'z';
    cs.sort((a, b) => (ax === 'x' ? a.x - b.x : a.z - b.z));
    let inner = 0;
    for (let i = 1; i < cs.length; i++) inner = Math.max(inner, Math.hypot(cs[i].x - cs[i - 1].x, cs[i].z - cs[i - 1].z) - cs[i].r - cs[i - 1].r);
    for (const [c, dir, which] of [[cs[0], -1, 'first'], [cs[cs.length - 1], 1, 'last']] as const) {
      let d = 0;
      for (; d <= 4 && phys.waterAt(ax === 'x' ? c.x + dir * (c.r + d) : c.x, ax === 'x' ? c.z : c.z + dir * (c.r + d)); d += 0.05);
      const p = ax === 'x' ? { x: c.x + dir * (c.r + d + 0.2), z: c.z } : { x: c.x, z: c.z + dir * (c.r + d + 0.2) };
      const step = phys.groundHeight(p.x, p.z, c.top + 0.5).y - c.top;
      if (d > Math.min(2, Math.max(inner, 0.6)) + 1e-6 || step > 0.34 + 1e-6) out.push(`stepping stones (group ${g}): the ${which} stone at (${c.x.toFixed(1)}, ${c.z.toFixed(1)}) is ${d > 4 ? '> 4' : d.toFixed(2)} m from dry ground (≤ ${Math.min(2, Math.max(inner, 0.6)).toFixed(2)}) with a ${step.toFixed(2)} m step up (≤ 0.34)`);
    }
  }
  for (const f of level.solids.filter((s) => s.tag === 'ford-paving')) {
    const cx = (f.box.min.x + f.box.max.x) / 2;
    const alongX = f.box.max.x - f.box.min.x > f.box.max.z - f.box.min.z;
    for (const [e, dir] of alongX ? ([[f.box.min.x, -1], [f.box.max.x, 1]] as const) : ([[f.box.min.z, -1], [f.box.max.z, 1]] as const)) {
      let d = 0;
      for (; d <= 6 && phys.waterAt(alongX ? e + dir * d : cx, alongX ? (f.box.min.z + f.box.max.z) / 2 : e + dir * d); d += 0.1);
      if (d > 0.3 + 1e-6) out.push(`the ford's paving ${f.id}: its end at ${e.toFixed(2)} stops ${d > 6 ? '> 6' : d.toFixed(1)} m short of dry ground (≤ 0.3)`);
    }
  }
  return out;
}

export function pathWaterProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const ford = level.solids.filter((s) => s.tag === 'ford-paving');
  const inFord = (x: number, z: number) => ford.some((s) => x > s.box.min.x - 4 && x < s.box.max.x + 4 && z > s.box.min.z - 4 && z < s.box.max.z + 4);
  for (const p of level.paths ?? [])
    for (const q of p.points) {
      const w = phys.waterAt(q.x, q.z);
      // (flowing water only)
      if (!w || !(w.river.flow > 0) || inFord(q.x, q.z)) continue;
      const g = phys.groundHeight(q.x, q.z, q.y + 1).y;
      if (g < w.surfaceY + 0.1 && out.length < 8) out.push(`path '${p.id}' at (${q.x.toFixed(1)}, ${q.z.toFixed(1)}): ground ${g.toFixed(2)} under the river's surface ${w.surfaceY.toFixed(2)} (+ 0.1; only a declared ford is wet)`);
    }
  return out;
}

/** THE SEASONS BY LEG: every tree decor (and its trunk) is one its leg allows; tree trunks are plain cylinders — never
 *  climbable — reaching above 2.2 m (no step to stand on). */
export function legProblems(level: Level): { problems: string[]; table: Record<string, Record<string, number>> } {
  const out: string[] = [];
  const table: Record<string, Record<string, number>> = {};
  const TREES = new Set(['pine', 'maple', 'blossom', 'bamboo']);
  let bad = 0;
  // (the slope forest is planted by the terrain coder's leg rule — the legs end at each boss arena's north edge — so it
  // is checked by that rule)
  const legEnds = VL.stops.filter((q) => q.boss && q.pad).map((q) => q.pad!.z1).sort((p, q) => p - q);
  const legByZ = (z: number) => LEGS[Math.min(LEGS.length - 1, legEnds.filter((e) => z > e).length)];
  for (const d of level.decor) {
    if (!TREES.has(d.kind)) continue;
    const leg = d.tag?.startsWith('slope') ? legByZ(d.pos.z) : legAt(d.pos.x, d.pos.z);
    if (!leg) continue;
    const key = `${d.kind}${d.tag ? `/${d.tag}` : ''}`;
    (table[leg.id] ??= {})[key] = (table[leg.id][key] ?? 0) + 1;
    // (the slide band's slope forest, tag 'slope…', is the terrain coder's: its kind must still be the leg's)
    const slope = d.tag?.startsWith('slope');
    // (a slope tree within 1.5 m of a leg's end may be either leg's: the planter jitters its point after choosing)
    const okSlope = slope && [-1.5, 0, 1.5].some((dz) => legByZ(d.pos.z + dz).trees.some((t) => t.kind === d.kind));
    if (!okSlope && !leg.trees.some((t) => t.kind === d.kind && (slope || (t.tag ?? undefined) === (d.tag ?? undefined))) && bad++ < 8) out.push(`${leg.id} (${leg.season}): a ${key} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) — this leg allows ${leg.trees.map((t) => t.kind + (t.tag ? `/${t.tag}` : '')).join(', ')}`);
  }
  if (bad > 8) out.push(`… ${bad - 8} more trees out of season`);
  for (const sd of level.solids) {
    if (sd.tag !== 'trunk') continue;
    if (sd.climbable) out.push(`tree trunk ${sd.id} at (${((sd.box.min.x + sd.box.max.x) / 2).toFixed(1)}, ${((sd.box.min.z + sd.box.max.z) / 2).toFixed(1)}): climbable (trees are for looks)`);
  }
  return { problems: out.slice(0, 16), table };
}

/** A campfire stands on the terrain (± 0.1 m), never on a solid (a branch, a deck) — and never under ≤ 2 m of one. */
export function campfireProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const d of level.decor) {
    if (d.kind !== 'campfire' || d.tag === 'brazier') continue;
    const t = phys.terrainHeight(d.pos.x, d.pos.z);
    if (Math.abs(d.pos.y - t) > 0.1) out.push(`campfire ${d.id} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}): y ${d.pos.y.toFixed(2)} is not on the terrain (${t.toFixed(2)})`);
    const over = level.solids.find((sd) => d.pos.x > sd.box.min.x - 0.3 && d.pos.x < sd.box.max.x + 0.3 && d.pos.z > sd.box.min.z - 0.3 && d.pos.z < sd.box.max.z + 0.3 && sd.box.max.y > t - 0.05 && sd.box.min.y < t + 2);
    if (over) out.push(`campfire ${d.id}: solid ${over.id} (${over.tag ?? over.material}) on or just above it`);
  }
  return out;
}

/** No ground cover on a path: grass, reeds, bamboo, trees and loose rocks (not the path-edge stones) keep their centres
 *  outside every main path's width. */
export function pathCoverProblems(level: Level): string[] {
  const kinds = new Set(['grass', 'reeds', 'bamboo', 'rock', 'pine', 'blossom', 'maple']);
  const out: string[] = [];
  const paths = (level.paths ?? []).filter((p) => p.main);
  for (const d of level.decor) {
    if (!kinds.has(d.kind) || d.tag === 'path-edge' || d.tag === 'great-tree') continue;
    for (const p of paths) {
      let best = Infinity;
      for (let k = 1; k < p.points.length; k++) {
        const a = p.points[k - 1];
        const b = p.points[k];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((d.pos.x - a.x) * dx + (d.pos.z - a.z) * dz) / L2));
        best = Math.min(best, Math.hypot(a.x + dx * t - d.pos.x, a.z + dz * t - d.pos.z));
      }
      if (best < p.width / 2) {
        if (out.length < 8) out.push(`decor ${d.id} (${d.kind}) at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}): on the path '${p.id}' (${best.toFixed(2)} m from its centre line)`);
        break;
      }
    }
  }
  return out;
}

/** No enemy sees the spawn: it sees the player's chest when it is within 30 m, the line from its eye is clear and the
 *  spawn lies inside its forward view (± 60° of its facing; anything within 8 m counts as seen whatever the facing) —
 *  the grove's first scout stands in the opening frame with his back to the player. */
function spawnProblems(level: Level, phys: PhysicsWorld): string[] {
  const p = level.spawns.player;
  const chest = { x: p.x, y: p.y + 1.2, z: p.z };
  const out = level.spawns.enemies
    .filter((e: EnemySpawn) => {
      const eye = { x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z };
      const d = Math.hypot(eye.x - chest.x, eye.y - chest.y, eye.z - chest.z);
      if (d > 30 || !phys.lineOfSight(eye, chest)) return false;
      if (d <= 8) return true;
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(chest.x - eye.x, chest.z - eye.z) - e.yaw), Math.cos(Math.atan2(chest.x - eye.x, chest.z - eye.z) - e.yaw)));
      return off <= Math.PI / 3;
    })
    .map((e) => `enemy ${e.id}: sees the spawn`);
  // ground posts (everyone but archers and bosses; sitters always) stand on the terrain or on a DECLARED floor of their
  // site (a seat log, a deck, a bridge…): within 0.12 m of it
  for (const e of level.spawns.enemies) {
    if (e.kind === 'shogun' || (classOfSpawn(e) === 'archer' && e.rest !== 'sit')) continue;
    const t = phys.terrain.height(e.pos.x, e.pos.z);
    if (onDeclaredFloor(level, e.pos.x, e.pos.z, e.pos.y, 0.12)) continue;
    if (e.pos.y - t > 0.12 + 1e-6) out.push(`enemy ${e.id}${e.rest === 'sit' ? ' (sitting)' : ''}: stands ${(e.pos.y - t).toFixed(2)} m over the terrain at (${e.pos.x.toFixed(1)}, ${e.pos.z.toFixed(1)}) — a ground post is on the ground`);
  }
  // fire never on water
  for (const d of level.decor) if (d.kind === 'campfire' && d.tag !== 'brazier' && phys.waterAt(d.pos.x, d.pos.z)) out.push(`decor ${d.id} (campfire) at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}): a fire on water`);
  // no hazard zone on or within 3 m of the main path
  const hz = level.zones.filter((z) => z.kind === 'deepWater' || z.kind === 'killVolume');
  for (const path of VL.paths)
    for (let k = 1; k < path.points.length; k++) {
      const [ax, ay, az] = path.points[k - 1];
      const [bx, by, bz] = path.points[k];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let i = 0; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n;
        const z = az + ((bz - az) * i) / n;
        const y = ay + ((by - ay) * i) / n;
        const z0 = hz.find((h) => h.box.max.y > y - 6 && h.box.min.y < y + 3 && Math.hypot(Math.max(h.box.min.x - x, 0, x - h.box.max.x), Math.max(h.box.min.z - z, 0, z - h.box.max.z)) < 3 + path.width / 2);
        if (z0) {
          out.push(`path ${path.id}: a ${z0.kind} zone ${z0.id} within 3 m at (${x.toFixed(1)}, ${z.toFixed(1)})`);
          i = n + 1;
          k = path.points.length;
        }
      }
    }
  return out;
}

/**
 * THE REACH CLOSURE per open arena (closure.ts; plan §11.2a): from the arena's floor and its approach, every surface the
 * motor can stand on, relaying. (1) With the seals closed — the entrance closed and open — nothing on the way on past
 * the seal (the HARD line) is reached. (2) Every reached top on the pad is cover (≤ 0.6 m), a deck (≤ 4.5 m) or a soft
 * perimeter wall top (≤ 4 m); within 18 m of the pad nothing reached stands > 4.5 m over the floor. Returns the problems
 * and a row per arena: the highest reached top on the pad (m over the floor) and the hard line's margin (the seal's top
 * over the highest surface reached within 18 m of it).
 */
/** The tightest top of a hard line's solids over a surface reached on the arena's side (cut 1A-2b). */
export interface LineMargin { solid: string; top: number; surface: string; rise: number; dist: number; /** T.y − (S.y + lipReach(d) + LINE_TOP_MARGIN): > 0 holds */ slack: number; from: { x: number; y: number; z: number }; box: Box3 }
/** The tightest air edge onto the far side of a hard line: slack across and in rise (m; both ≤ 0 = a crossing). */
export interface LineSlack { h: number; rise: number; from: string; to: string; a: { x: number; y: number; z: number }; b: { x: number; y: number; z: number }; onto: 'solid' | 'terrain' }
export function ascentClosure(level: Level): { problems: string[]; table: { arena: string; highestOnPad: number; hardMargin: number; reached: number; line: LineMargin | null; slack: LineSlack | null }[] } {
  const problems: string[] = [];
  const table: { arena: string; highestOnPad: number; hardMargin: number; reached: number; line: LineMargin | null; slack: LineSlack | null }[] = [];
  for (const A of arenas(level)) {
    const f = level.forts.find((ff) => ff.id === A.fortId);
    if (!f || A.roofed || !f.seal?.length) continue;
    const seal = f.seal[f.seal.length - 1];
    const at = `arena ${A.stop}`;
    const pad = A.pad ?? stop(A.stop, VL).pad!;
    const probes = beyondSeal(seal, level);
    if (!probesAtSeal(seal, probes)) problems.push(`${at}: the probes past its seal do not start at it (${probes.length} probes): the hard line is not tested`);
    const xs = [pad.x0, pad.x1, seal.min.x, seal.max.x, ...probes.map((p) => p.x)];
    const zs = [pad.z0, pad.z1, seal.min.z, seal.max.z, ...probes.map((p) => p.z)];
    const dom = { x0: Math.min(...xs) - 22, z0: Math.min(...zs) - 22, x1: Math.max(...xs) + 22, z1: Math.max(...zs) + 22 };
    const c = f.courtyard;
    const starts = [
      { x: (c.min.x + c.max.x) / 2 + 3, z: (c.min.z + c.max.z) / 2 + 3, y: A.floorY },
      { x: A.entry[0], z: A.entry[1], y: A.floorY },
    ];
    let lastClosure: Closure | null = null;
    for (const open of [false, true]) {
      const cl = reachClosure(level, dom, starts, [...(open || !f.gate ? [] : [f.gate]), ...f.seal]);
      lastClosure = cl;
      for (const p of probes) {
        const hit = cl.reachedIn({ x0: p.x - 1.5, z0: p.z - 1.5, x1: p.x + 1.5, z1: p.z + 1.5 }).find((n) => n.y >= p.y - 2);
        if (hit) {
          problems.push(`${at}: the reach closure crosses the HARD line (entrance ${open ? 'open' : 'closed'}): the way on at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) is reached via ${cl.chain(cl.nodes.indexOf(hit)).join(' → ')}`);
          break;
        }
      }
    }
    const cl = lastClosure!;
    const y = A.floorY;
    const near = { x0: pad.x0 - 18, z0: pad.z0 - 18, x1: pad.x1 + 18, z1: pad.z1 + 18 };
    const onPad = (n: CNode) => n.x >= pad.x0 && n.x <= pad.x1 && n.z >= pad.z0 && n.z <= pad.z1;
    const onPerim = (s: Solid) => A.perimeter.some((r) => Math.abs(s.box.min.x - r.x0) < 0.07 && Math.abs(s.box.max.x - r.x1) < 0.07 && Math.abs(s.box.min.z - r.z0) < 0.07 && Math.abs(s.box.max.z - r.z1) < 0.07); // (± POST_PROUD: a wall stops 6 cm short under its end post at an entrance)
    // a perimeter wall's end post (flush with the wall, inside its footprint) is part of that wall
    const isPerim = (s: Solid) => onPerim(s) || (s.tag === 'wall-post' && A.perimeter.some((r) => s.box.min.x >= r.x0 - 0.1 && s.box.max.x <= r.x1 + 0.1 && s.box.min.z >= r.z0 - 0.1 && s.box.max.z <= r.z1 + 0.1));
    let highestOnPad = 0;
    const flagged = new Set<number>();
    for (const n of cl.reachedIn(near)) {
      if (!n.solid) continue;
      const h = n.y - y;
      if (A.open) { if (onPad(n)) highestOnPad = Math.max(highestOnPad, h); continue; } // the open fort: its perches are ruled (fortProblems), the HARD line is proven above
      if (onPad(n)) {
        highestOnPad = Math.max(highestOnPad, h);
        const ok = h <= 0.6 + 1e-6 || (A.decks.includes(n.solid.id) && h <= 4.5 + 1e-6) || (isPerim(n.solid) && h <= 4 + 1e-6) || (n.solid.tag === 'door' && h <= 4 + 1e-6);
        if (!ok && !flagged.has(n.solid.id)) {
          flagged.add(n.solid.id);
          problems.push(`${at}: solid ${n.solid.id} (${n.solid.tag}) — a reachable top ${h.toFixed(1)} m over the floor on the pad (cover ≤ 0.6, a deck ≤ 4.5, a perimeter wall ≤ 4)`);
        }
      } else if (h > 4.5 + 1e-6 && !flagged.has(n.solid.id)) {
        flagged.add(n.solid.id);
        problems.push(`${at}: solid ${n.solid.id} (${n.solid.tag}) — a reachable top ${h.toFixed(1)} m over the floor within 18 m of the pad (≤ 4.5, or out of reach)`);
      }
    }
    // nothing climbable within 18 m of the hard line (the seal), and no solid of mine standable > 0.6 m over the seal's
    // floor on the lower side within 18 m (the arena's side of the seal)
    {
      const sx = (seal.min.x + seal.max.x) / 2;
      const sz = (seal.min.z + seal.max.z) / 2;
      const ac = { x: (c.min.x + c.max.x) / 2, z: (c.min.z + c.max.z) / 2 };
      const dSeal = Math.hypot(sx - ac.x, sz - ac.z);
      for (const sd of level.solids) {
        const d = Math.hypot(Math.max(seal.min.x - sd.box.max.x, 0, sd.box.min.x - seal.max.x), Math.max(seal.min.z - sd.box.max.z, 0, sd.box.min.z - seal.max.z));
        if (d >= 18) continue;
        if (sd.climbable) problems.push(`${at}: climbable solid ${sd.id} (${sd.tag}) ${d.toFixed(1)} m from the hard line (none within 18 m)`);
        const lower = Math.hypot((sd.box.min.x + sd.box.max.x) / 2 - ac.x, (sd.box.min.z + sd.box.max.z) / 2 - ac.z) < dSeal;
        const w = Math.min(sd.box.max.x - sd.box.min.x, sd.box.max.z - sd.box.min.z);
        // (a top the closure reaches: an unreachable roof — the pavilion's, ruling P — is no launch)
        const reachedTop = cl.nodes.some((n, i) => cl.reached[i] && n.solid?.id === sd.id);
        if (lower && reachedTop && w >= 0.12 && sd.box.max.y > seal.min.y + 0.6 + 1e-6 && sd.box.max.y < seal.max.y && sd.tag !== 'temple-step' && (A.decks.includes(sd.id) || sd.group === 100 + A.fortId))
          problems.push(`${at}: solid ${sd.id} (${sd.tag}) stands ${(sd.box.max.y - seal.min.y).toFixed(1)} m ${d.toFixed(1)} m from the hard line (nothing > 0.6 m within 18 m)`);
      }
    }
    // THE LINE'S SOLIDS (cut 1A-2b, the measured final form): every solid top T on the hard line — the gate's lintel and
    // posts, the door leaves, a cut wall beside it — is either no landing (no body fits on it: the leaves under their
    // lintel) or stands higher than every surface S the closure reaches on the arena's side by the motor's measured lip
    // reach at that distance (S to T's face) + LINE_TOP_MARGIN: T.y > S.y + lipReach(d) + 0.8.
    const lineR = (cl.phaseZ < Infinity && pad.z1 > cl.phaseZ ? AIR_REACH_PHASE_MAX : AIR_REACH_MAX) + 2;
    const onLine = (bx: Box3) => Math.max(seal.min.x - bx.max.x, 0, bx.min.x - seal.max.x) <= 1 + 1e-6 && Math.max(seal.min.z - bx.max.z, 0, bx.min.z - seal.max.z) <= 1 + 1e-6 && bx.max.y > seal.min.y + 1;
    const landings = new Map<number, CNode[]>();
    cl.nodes.forEach((n, i) => {
      if (n.solid && !cl.cap[i] && n.solid.tag !== 'temple-step' && onLine(n.solid.box)) landings.set(n.solid.id, [...(landings.get(n.solid.id) ?? []), n]);
    });
    let tight: LineMargin | null = null;
    for (const [, tops] of landings) {
      const L = tops[0].solid!;
      for (const i of cl.near((L.box.min.x + L.box.max.x) / 2, (L.box.min.z + L.box.max.z) / 2, lineR + Math.hypot(L.box.max.x - L.box.min.x, L.box.max.z - L.box.min.z) / 2)) {
        if (!cl.reached[i]) continue;
        const S = cl.nodes[i];
        if (S.solid && S.solid.id === L.id) continue;
        const d = Math.hypot(Math.max(L.box.min.x - S.x, 0, S.x - L.box.max.x), Math.max(L.box.min.z - S.z, 0, S.z - L.box.max.z));
        // (ruling (a): the shared lip, with Phase past his bell, by the launch's height over the line's foot — the seal's floor —
        // or the fixture where larger)
        const need = lipContain(d, S.z > cl.phaseZ, S.y - seal.min.y) + LINE_TOP_MARGIN;
        if (!Number.isFinite(need)) continue;
        const slackV = L.box.max.y - (S.y + need);
        if (!tight || slackV < tight.slack) tight = { solid: `${L.tag ?? 'solid'} ${L.id}`, top: L.box.max.y, surface: `(${S.x.toFixed(1)}, ${S.y.toFixed(1)}, ${S.z.toFixed(1)}) ${S.solid ? `${S.solid.tag} ${S.solid.id}` : 'ground'}`, rise: L.box.max.y - S.y, dist: d, slack: slackV, from: { x: S.x, y: S.y, z: S.z }, box: L.box };
      }
    }
    if (tight && tight.slack <= 0) problems.push(`${at}: the hard line's ${tight.solid} (top ${tight.top.toFixed(2)}) stands ${tight.rise.toFixed(2)} m over ${tight.surface}, ${tight.dist.toFixed(1)} m away — within the motor's lip reach + ${LINE_TOP_MARGIN} m (slack ${tight.slack.toFixed(2)} m)`);
    // the direct form: the tightest air edge from a reached surface onto the far side (the way on and the ground a walk
    // reaches from it) whose arc clears every obstacle, as horizontal and rise slack (m; a crossing needs both ≤ 0)
    let slack: LineSlack | null = null;
    const far = cl.walkFrom(probes).filter((i) => !cl.reached[i]);
    for (const ti of far) {
      const T = cl.nodes[ti];
      for (const si of cl.near(T.x, T.z, lineR)) {
        if (!cl.reached[si]) continue;
        const e = edgeSlack(cl, si, ti);
        const m = Math.max(e.h, e.rise);
        if (slack && m >= Math.max(slack.h, slack.rise)) continue;
        // (only arcs the closure would fly: a jump through the gate is no edge)
        if (!cl.arcClear(si, ti)) continue;
        {
          const S = cl.nodes[si];
          slack = { h: e.h, rise: e.rise, from: `(${S.x.toFixed(1)}, ${S.y.toFixed(1)}, ${S.z.toFixed(1)})${S.solid ? ` ${S.solid.tag}` : ''}`, to: `(${T.x.toFixed(1)}, ${T.y.toFixed(1)}, ${T.z.toFixed(1)})${T.solid ? ` ${T.solid.tag}` : ''}`, a: { x: S.x, y: S.y, z: S.z }, b: { x: T.x, y: T.y, z: T.z }, onto: T.solid ? 'solid' : 'terrain' };
        }
      }
    }
    if (slack && slack.h <= 0 && slack.rise <= 0) problems.push(`${at}: the far side is within the motor's air reach: ${slack.from} → ${slack.to} (slack ${slack.h.toFixed(2)} m across, ${slack.rise.toFixed(2)} m of rise)`);
    table.push({ arena: A.stop, highestOnPad, hardMargin: tight ? tight.slack : Infinity, reached: cl.reached.reduce((a, v) => a + v, 0), line: tight, slack });
  }
  return { problems, table };
}

/** Every ascent rule (empty = valid). */
/** THE POWERS, each granted when its boss falls (the fort's id): the player holds one only once that boss's seal is open. */
export type Power = 'berserk' | 'fire' | 'phase';
export const POWER_OF_FORT: Record<number, Power> = { 1: 'berserk', 2: 'fire', 3: 'phase' };
export type OrderPoint = { x: number; y: number; z: number; on: string | null };
export interface WayPatch { n: number; x: [number, number]; z: [number, number]; y: [number, number] }
/** touching places (≤ 1 m apart in x and z, ≤ 1.5 m in height) gathered into patches, south to north */
export function wayPatches(ways: OrderPoint[]): WayPatch[] {
  const at = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x)},${Math.floor(z)}`;
  ways.forEach((w, i) => at.set(key(w.x, w.z), [...(at.get(key(w.x, w.z)) ?? []), i]));
  const seen = new Set<number>();
  const out: WayPatch[] = [];
  const r1 = (v: number) => Math.round(v * 10) / 10;
  ways.forEach((_, i) => {
    if (seen.has(i)) return;
    seen.add(i);
    const q = [i];
    for (let k = 0; k < q.length; k++) {
      const w = ways[q[k]];
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const j of at.get(key(w.x + dx, w.z + dz)) ?? []) if (!seen.has(j) && Math.abs(ways[j].y - w.y) <= 1.5) seen.add(j), q.push(j);
    }
    const p = q.map((k) => ways[k]);
    const span = (f: (w: OrderPoint) => number): [number, number] => [r1(p.reduce((m, w) => Math.min(m, f(w)), Infinity)), r1(p.reduce((m, w) => Math.max(m, f(w)), -Infinity))];
    out.push({ n: p.length, x: span((w) => w.x), z: span((w) => w.z), y: span((w) => w.y) });
  });
  return out.sort((a, b) => a.z[0] - b.z[0] || a.x[0] - b.x[0] || a.y[0] - b.y[0]);
}
/** One stage of the whole-map order check: from `from`, in the state `state` and with the powers of the bosses already beaten
 *  (`kit`), is anything past seal `past` reached? `route`: the whole way there; `crosses`: the index in it of the hop's end
 *  that first passes the seal's line (or its last hop, where it ends on the seal itself); `ways`: the reached places on
 *  the near side with a legal hop over the seal's line, read off the finished search (`Closure.hopsOver`): places reached by
 *  crossing and coming back are in it, and the order of discovery does not matter; `patches`: the same, as patches of touching
 *  places; `firsts`: a DIAGNOSTIC, not a claim: where the search's own tree first left for the far side (depends on that order). */
export interface OrderStage { from: string; past: number; /** which seals stand open and which shut */ state: string; kit: Power[]; reached: string | null; route: OrderPoint[]; crosses: number; ways: OrderPoint[]; patches: WayPatch[]; firsts: OrderPoint[]; seconds: number; surfaces: number }
/** Does his BODY, 0.70 m wide, pass straight from a to b (at most a few metres), knee to shoulder over the higher of the two? His line may lie up to half
 *  a metre to either side of theirs: the places are a metre apart, a doorway between them need not stand on their grid. */
export function bodyPasses(ph: PhysicsWorld, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): boolean {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), y = Math.max(a.y, b.y) + 0.5, R = 0.349;
  if (d < 1e-6) return true;
  const n = Math.max(2, Math.ceil(d / 0.1)), px = -dz / d, pz = dx / d;
  for (let k = 0; k <= 20; k++) {
    const o = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.05;
    let free = true;
    for (let i = 1; i < n && free; i++) {
      // (in the first and last 0.3 m he is still turning in or out)
      const t = i / n;
      if (t * d < 0.3 || (1 - t) * d < 0.3) continue;
      const x = a.x + dx * t + px * o, z = a.z + dz * t + pz * o;
      free = ph.isFree(box3(x - R, y, z - R, x + R, y + 1, z + R));
    }
    if (free) return true;
  }
  return false;
}
/** Where he comes ON FOOT from the points `from`: steps to a neighbouring place at most 0.45 m up or 1.2 m down, his body free of every solid on the way
 *  (`Closure.walkFrom` looks at the heights only, and walks through a thin wall). By index. */
export function footFrom(cl: Closure, ph: PhysicsWorld, from: readonly { x: number; y: number; z: number }[]): number[] {
  const at = new Map<string, number[]>(), key = (x: number, z: number) => `${Math.floor(x)},${Math.floor(z)}`;
  cl.nodes.forEach((n, i) => { if (cl.cap[i]) return; const k = key(n.x, n.z), l = at.get(k); if (l) l.push(i); else at.set(k, [i]); }); // (nobody walks on a slide-off top)
  const seen = new Set<number>(), q: number[] = [];
  for (const f of from) for (const i of at.get(key(f.x, f.z)) ?? []) if (Math.abs(cl.nodes[i].y - f.y) < 1.5 && !seen.has(i)) (seen.add(i), q.push(i));
  while (q.length) {
    const u = cl.nodes[q.pop()!];
    // (two metres too: in a doorway hardly wider than he is there may be no place on the grid at all)
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (const j of at.get(key(u.x + dx, u.z + dz)) ?? []) {
      const v = cl.nodes[j], dy = v.y - u.y;
      if (seen.has(j) || dy > 0.45 || dy < -1.2) continue;
      if (!bodyPasses(ph, u, v)) continue;
      seen.add(j);
      q.push(j);
    }
  }
  return [...seen];
}

const ORDER_CACHE = new WeakMap<Level, { problems: string[]; stages: OrderStage[] }>();
/**
 * THE WHOLE-MAP ORDER CHECK (containment re-review, CONTAIN 2): the reach closure over the WHOLE level, the seals
 * of the fallen bosses open and the others shut, from the spawn and from just past each seal in turn (`beyondSeal`'s points 2…11 on the path); nothing past the
 * NEXT seal may be reached. EACH STAGE HAS ITS OWN KIT (the lead): the powers of the bosses whose seals lie behind it — of
 * them only Phase changes how far he gets, so no stage up to the Ronin's seal uses the Phase rows, wherever he stands.
 * `grant`: powers added to every stage's kit (a test's: what the same level does for a player who holds them).
 * Cached per level (it takes seconds; never on the page-load path).
 */
export function ascentOrder(level: Level, grant?: Power[]): { problems: string[]; stages: OrderStage[] } {
  const hit = grant ? undefined : ORDER_CACHE.get(level);
  if (hit) return hit;
  const sealed = level.forts.filter((f) => f.seal?.length);
  const list = (from: number, to: number, what: string) => (to <= from ? '' : `seal${to - from > 1 ? 's' : ''} ${Array.from({ length: to - from }, (_, i) => from + i + 1).join(', ').replace(/, (\d+)$/, ' and $1')} ${what}`);
  // (THE LEVEL's OWN BOUNDS, not a layout's: on the journey today's box ended at z 305, 233 m short of the Ronin's seal, and the
  // stage from past the Empress's to his flooded 0 surfaces and "reached nothing")
  const B = level.bounds;
  const dom = { x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z };
  const problems: string[] = [];
  const stages: OrderStage[] = [];
  const point = (n: { x: number; y: number; z: number; solid: Solid | null }): OrderPoint => ({ x: n.x, y: Math.round(n.y * 100) / 100, z: n.z, on: n.solid ? `${n.solid.tag ?? 'solid'} ${n.solid.id}` : null });
  const say = (p: OrderPoint) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})${p.on ? ` ${p.on}` : ''}`;
  for (let k = 0; k < sealed.length; k++) {
    if (k > 0 && (globalThis as { FIRST_STAGE_ONLY?: boolean }).FIRST_STAGE_ONLY) break; // (the probe's)
    const t0 = performance.now();
    const from = k === 0 ? 'the spawn' : `past seal ${k}`;
    // THE STATE HE FINDS (the lead's rule; the arena audit's find): a fallen boss's seal is gone for good (`core/gates.ts`), so the seals
    // before this stage stand OPEN, and a way back through one and round the outside is looked for; this one and those after it are shut
    const seals = sealed.slice(k).flatMap((f) => f.seal!);
    const state = [list(0, k, 'open'), list(k, sealed.length, 'shut')].filter(Boolean).join(', ');
    const kit = [...sealed.slice(0, k).map((f) => POWER_OF_FORT[f.id]).filter((q): q is Power => !!q), ...(grant ?? [])];
    const starts = k === 0 ? [level.spawns.player] : beyondSeal(sealed[k - 1].seal![sealed[k - 1].seal!.length - 1], level).slice(2, 12);
    const was = CLOSURE_OPTS.phase, foes = CLOSURE_OPTS.enemies;
    CLOSURE_OPTS.enemies = true; // (a bounce off an enemy lifts his jump: `ENEMY_RISE`)
    CLOSURE_OPTS.phase = kit.includes('phase') ? 'always' : 'never';
    let cl: ReturnType<typeof reachClosure>;
    try {
      // (exact: what is reached must not hang on which launch along a wall was looked at first)
      cl = reachClosure(level, dom, starts.map((p) => ({ x: p.x, z: p.z, y: p.y })), seals, { exact: true });
    } finally {
      CLOSURE_OPTS.phase = was;
      CLOSURE_OPTS.enemies = foes;
    }
    const S = sealed[k].seal![sealed[k].seal!.length - 1];
    // (THE WHOLE WAY ON, to the next seal or the road's end: a way round may come back to the road far beyond the seal, and the first 40 m
    //  alone passed one that did so 46.5 m on (Sol on #527))
    const following = sealed[k + 1]?.seal;
    const past = beyondSeal(S, level, following ? following[following.length - 1] : null);
    if (!probesAtSeal(S, past)) problems.push(`the whole-map order: the probes past seal ${k + 1} do not start at it (${past.length} probes): the stage tests nothing`);
    // THE SEAL's LINE: its far face, right across the level, on the side its probes lie
    const c = { x: (S.min.x + S.max.x) / 2, z: (S.min.z + S.max.z) / 2 };
    const d = past.length ? { x: past[Math.min(3, past.length - 1)].x - c.x, z: past[Math.min(3, past.length - 1)].z - c.z } : { x: 0, z: 1 };
    const short = (n: { x: number; z: number }) => (Math.abs(d.x) > Math.abs(d.z) ? (d.x > 0 ? n.x <= S.max.x : n.x >= S.min.x) : d.z > 0 ? n.z <= S.max.z : n.z >= S.min.z);
    let reached: string | null = null;
    let route: OrderPoint[] = [];
    let crosses = -1;
    let ways: OrderPoint[] = [];
    let patches: WayPatch[] = [];
    let firsts: OrderPoint[] = [];
    // (a place beside the road counts only where he can step over to it: not one behind a wall that runs along it (Sol on #527))
    // … and off the road whatever he walks to from it, beyond the seal's line: judged after the road itself
    const shut = new PhysicsWorld({ ...level, solids: [...level.solids, ...seals.map((box, i): Solid => ({ id: 97000 + i, box, material: 'wood', tag: 'seal' }))] });
    const beyond = footFrom(cl, shut, past).filter((i) => cl.reached[i] && !short(cl.nodes[i])).map((i) => cl.nodes[i]);
    for (const [p, on] of [...past.map((q) => [q, true] as const), ...beyond.slice(0, 1).map((q) => [q, false] as const)]) {
      const n = on ? cl.reachedIn({ x0: p.x - 1.5, z0: p.z - 1.5, x1: p.x + 1.5, z1: p.z + 1.5 }).find((q) => q.y >= p.y - 2 && bodyPasses(shut, q, p)) : (p as CNode);
      if (n) {
        route = cl.route(cl.nodes.indexOf(n)).map(point);
        const over = route.findIndex((q, i) => i > 0 && !short(q) && short(route[i - 1]));
        crosses = over > 0 ? over : route.length - 1;
        const south = (a: OrderPoint, b: OrderPoint) => a.z - b.z || a.x - b.x || a.y - b.y;
        ways = cl.hopsOver(short).map((q) => point(cl.nodes[q])).sort(south);
        firsts = cl.takeOffs(short).map(point).sort(south);
        patches = wayPatches(ways);
        const hop = crosses > 0 ? `; ${over > 0 ? "it first passes the seal's line" : 'it ends on the seal itself'} at hop ${crosses}, ${say(route[crosses - 1])} → ${say(route[crosses])}` : '';
        reached = `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})${hop}; ${ways.length} reached places on its near side have a hop over that line, in ${patches.length} patch(es): ${patches.map((w) => `${w.n} at x ${w.x.join('…')}, z ${w.z.join('…')}, y ${w.y.join('…')}`).join('; ')}; the whole way, ${route.length - 1} hops: ${route.map(say).join(' → ')}`;
        break;
      }
    }
    stages.push({ from, past: k + 1, state, kit, reached, route, crosses, ways, patches, firsts, seconds: (performance.now() - t0) / 1000, surfaces: cl.reached.reduce((a, v) => a + v, 0), touchedTops: cl.nodes.filter((_, i) => cl.touched[i]).map((n) => ({ x: n.x, z: n.z, y: n.y, tag: n.solid?.tag })) } as OrderStage);
    // A STAGE THAT NEVER COMES TO ITS OWN SEAL PROVES NOTHING: some surface reached within 8 m of the seal it is held by
    if (!cl.nodes.some((n, i) => cl.reached[i] && Math.hypot(Math.max(S.min.x - n.x, 0, n.x - S.max.x), Math.max(S.min.z - n.z, 0, n.z - S.max.z)) <= 8))
      problems.push(`the whole-map order: from ${from} the reach closure never comes within 8 m of seal ${k + 1} (${stages[stages.length - 1].surfaces} surfaces reached): the stage tests nothing`);
    if (reached) problems.push(`the whole-map order: from ${from}, ${state}, with ${kit.length ? kit.join(' and ') : 'no power'}, the reach closure reaches past seal ${k + 1} at ${reached}`);
  }
  const out = { problems, stages };
  if (!grant) ORDER_CACHE.set(level, out);
  return out;
}

/** Arenas whose approach shrine is still PENDING: fort 3 (the Hollow Ronin) — no quiet stand exists between A2's exit
 *  and A3 on today's layout (the avenue watch, group 5, starts 2 m past the first spot 15 m clear of A2's box and sees
 *  down the avenue; the ravine squad, group 6, sits at the shrine stairs' foot). It comes with the leg-3 rebuild. */
export const SHRINE_PENDING_FORTS = [3];

/**
 * THE GATE LEAVES (the lead: the captain's #219 swings them): every arena gate carries two leaves; SHUT they are exactly
 * `Fort.gate` (their union spans its opening, within its thickness, and stands its height), and each leaf's SWEEP — the
 * quarter turn from shut to open, sampled every 5° and 0.3 m along the leaf over its whole height — stays on the
 * arena's side of the gate's plane and clear of every solid.
 */
export function gateLeafProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const f of level.forts as FortWithLeaves[]) {
    if (!f.gate) continue;
    const at = `fort ${f.id}'s gate`;
    const leaves = f.gateLeaves ?? [];
    if (leaves.length !== 2) {
      out.push(`${at}: ${leaves.length} leaves (two)`);
      continue;
    }
    if (!(f.gateCloseTime! > 0)) out.push(`${at}: no closing time`);
    const g = f.gate;
    const thinX = g.max.x - g.min.x < g.max.z - g.min.z;
    const plane = thinX ? (g.min.x + g.max.x) / 2 : (g.min.z + g.max.z) / 2;
    const cc = thinX ? (f.courtyard.min.x + f.courtyard.max.x) / 2 : (f.courtyard.min.z + f.courtyard.max.z) / 2;
    const inward = Math.sign(cc - plane) || 1;
    // shut: the union of the leaves is the gate box
    const ends = leaves.flatMap((l) => [l.hinge, { x: l.hinge.x + Math.sin(l.shutYaw) * l.width, z: l.hinge.z + Math.cos(l.shutYaw) * l.width }]);
    const along = ends.map((p) => (thinX ? p.z : p.x));
    const [a0, a1] = thinX ? [g.min.z, g.max.z] : [g.min.x, g.max.x];
    if (Math.abs(Math.min(...along) - a0) > 0.05 || Math.abs(Math.max(...along) - a1) > 0.05) out.push(`${at}: the shut leaves span ${Math.min(...along).toFixed(2)}…${Math.max(...along).toFixed(2)}, the gate box ${a0.toFixed(2)}…${a1.toFixed(2)}`);
    const [t0, t1] = thinX ? [g.min.x, g.max.x] : [g.min.z, g.max.z];
    for (const p of ends) if ((thinX ? p.x : p.z) < t0 - 0.05 || (thinX ? p.x : p.z) > t1 + 0.05) out.push(`${at}: a shut leaf stands outside the gate box (${(thinX ? p.x : p.z).toFixed(2)} vs ${t0.toFixed(2)}…${t1.toFixed(2)})`);
    for (const l of leaves) if (Math.abs(l.hinge.y - g.min.y) > 0.05 || Math.abs(l.hinge.y + l.height - g.max.y) > 0.05) out.push(`${at}: a leaf stands ${l.hinge.y.toFixed(2)}…${(l.hinge.y + l.height).toFixed(2)}, the gate box ${g.min.y.toFixed(2)}…${g.max.y.toFixed(2)}`);
    // the sweep
    leaves.forEach((l, k) => {
      let d = l.openYaw - l.shutYaw;
      d = ((d + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      if (Math.abs(Math.abs(d) - Math.PI / 2) > 0.02) out.push(`${at}, leaf ${k}: swings ${((Math.abs(d) * 180) / Math.PI).toFixed(0)}° (a quarter turn)`);
      let side: string | null = null;
      let hit: string | null = null;
      for (let a = 0; a <= 1.0001; a += 1 / 18)
        for (let r = 0.3; r <= l.width + 1e-6; r += 0.3) {
          const yaw = l.shutYaw + d * a;
          const x = l.hinge.x + Math.sin(yaw) * r;
          const z = l.hinge.z + Math.cos(yaw) * r;
          if (!side && ((thinX ? x : z) - plane) * inward < -0.05) side = `(${x.toFixed(1)}, ${z.toFixed(1)})`;
          if (!hit && a > 0) {
            const box = box3(x - 0.05, l.hinge.y + 0.1, z - 0.05, x + 0.05, l.hinge.y + l.height - 0.1, z + 0.05);
            if (!phys.isFree(box)) {
              const s = phys.querySolids(box)[0];
              hit = `(${x.toFixed(1)}, ${z.toFixed(1)}) ${s ? `solid ${s.id} (${s.tag ?? s.material})` : 'the terrain'}`;
            }
          }
        }
      if (side) out.push(`${at}, leaf ${k}: its sweep leaves the arena's side at ${side}`);
      if (hit) out.push(`${at}, leaf ${k}: its sweep strikes ${hit}`);
    });
  }
  return out;
}

/** QUIET DEBUG STARTS (the demo's `?at=reveal` began in a scuffle): every `Level.sections` pose passes the debug start
 *  rule (`quietStartProblem`): travel starts — no enemy within its vision with a line of sight, no ambush trigger within
 *  r + 4; an `A<n>-entry` start exempts its own fort's groups, keeps 6 m and no other enemy's sight, outside the court. */
export function sectionQuietProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const s of level.sections ?? []) {
    const m = /^A(\d)-entry$/.exec(s.id);
    const p = quietStartProblem(level, phys, s.pos.x, s.pos.y, s.pos.z, m ? arenaStartOf(level, Number(m[1]) - 1) : undefined);
    if (p) out.push(`debug start '${s.id}': ${p}`);
  }
  return out;
}

/**
 * COPLANAR FACES (the shimmering corners on the Empress's walls): two visible BOX solids must not have same-facing faces
 * on one plane (within 1 mm) whose rectangles overlap with positive area — the renderer z-fights there. Returns each
 * pair with the site it stands in (A<n> for the fort whose bounds hold it, else 'legs'). Cylinders are skipped.
 */
export function coplanarFaces(level: Level): { a: number; b: number; axis: 'x' | 'y' | 'z'; side: 'min' | 'max'; at: number; area: number; site: string }[] {
  const out: { a: number; b: number; axis: 'x' | 'y' | 'z'; side: 'min' | 'max'; at: number; area: number; site: string }[] = [];
  const boxes = level.solids.filter((s) => (s.shape ?? 'box') === 'box');
  const ax = ['x', 'y', 'z'] as const;
  const siteOf = (s: Solid) => {
    const c = { x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 };
    const f = level.forts.find((q) => q.bounds.min.x <= c.x && c.x <= q.bounds.max.x && q.bounds.min.z <= c.z && c.z <= q.bounds.max.z);
    return f ? `A${level.forts.indexOf(f) + 1}` : 'legs';
  };
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i].box, B = boxes[j].box;
      if (A.max.x < B.min.x || B.max.x < A.min.x || A.max.y < B.min.y || B.max.y < A.min.y || A.max.z < B.min.z || B.max.z < A.min.z) continue;
      for (const k of ax) {
        const [u, v] = ax.filter((q) => q !== k);
        const ou = Math.min(A.max[u], B.max[u]) - Math.max(A.min[u], B.min[u]);
        const ov = Math.min(A.max[v], B.max[v]) - Math.max(A.min[v], B.min[v]);
        if (ou <= 1e-3 || ov <= 1e-3) continue;
        for (const side of ['min', 'max'] as const)
          if (Math.abs(A[side][k] - B[side][k]) <= 1e-3) out.push({ a: boxes[i].id, b: boxes[j].id, axis: k, side, at: A[side][k], area: ou * ov, site: siteOf(boxes[i]) });
      }
    }
  return out;
}
export function coplanarProblems(level: Level): string[] {
  return coplanarFaces(level).map((q) => `solids ${q.a} and ${q.b} (${q.site}): coplanar ${q.axis}${q.side} faces at ${q.at.toFixed(3)} overlapping ${q.area.toFixed(2)} m² (z-fight; ≥ 5 cm proud)`);
}

/** An archer's alert vision + 5 m: no archer post comes this near the keeper (`ARCHER.visionRangeAlert`, 34 m, mirrored
 *  from src/mechanics/shared/tuning.ts — src/world never imports mechanics). */
const KEEPER_ARCHER_CLEAR = 34 + 5;
/**
 * THE TEACHING HEAVY — THE TOLL-ROAD KEEPER (the user: "there should be one along the path before fighting her to
 * familiarize the player"; the lead's ruling iv): leg 1 has exactly ONE group outside every fort that is a lone heavy (no
 * boss, no other member), and he stands ON leg 1's road (≤ its half width + 0.2 m from its line); on flat ground (every
 * sample 1–8 m out within 6° of his feet), clear of solids (top > feet + 0.3) and water for 8 m; ≥ 24 m (leash 14 + 10)
 * from every other group's spawn and patrol points and from arena 1's gate, with ≥ 30 m of road between him and that
 * gate (the King's chase does not start on top of him); ≥ an archer's alert vision + 5 m from every archer post (today's
 * and the ruin plan's); VISIBLE from the road 20 m back (eye 1.55 → his chest 1.2, unobstructed) and facing it (± 45°).
 * WITH THE SAKURA MAZE (read from the level: its trail) he stands where he always did, in a yard of his own that the trail now winds through, and is the
 * first of the gate's keepers, so nobody gets round him (the lead's ruling bb27654d): up to 5 m off the trail's line, clear of solids as far as his yard
 * is open, 4.6 m, and BEFORE the other keepers on the way (a first heavy met after a berserker teaches nothing). Everything else is the same.
 */
/** With the sakura maze: each keeper's id, his place along the way (m) and how far off its line he stands, as the rule reads them (for the test's log) */
export const TEACHING_WAY = new WeakMap<Level, readonly (readonly [number, number, number])[]>();
export function teachingHeavyProblems(level: Level, phys: PhysicsWorld): string[] {
  const leg1 = LEGS[0];
  const a1 = level.forts[0];
  const inFort = (p: { x: number; z: number }) => level.forts.some((f) => p.x >= f.bounds.min.x && p.x <= f.bounds.max.x && p.z >= f.bounds.min.z && p.z <= f.bounds.max.z);
  const groups = new Map<number, EnemySpawn[]>();
  for (const e of level.spawns.enemies) groups.set(e.groupId, [...(groups.get(e.groupId) ?? []), e]);
  const onLeg1 = (e: EnemySpawn) => legAt(e.pos.x, e.pos.z) === leg1 && !inFort(e.pos);
  const lone = [...groups.values()].filter((g) => g.length === 1 && (g[0] as { class?: string }).class === 'heavy' && g[0].kind !== 'shogun' && onLeg1(g[0]));
  const heaviesOnLeg1 = [...groups.values()].filter((g) => g.some((e) => (e as { class?: string }).class === 'heavy') && g.every(onLeg1));
  if (lone.length !== 1) return [`the teaching heavy: ${lone.length} lone heavies on leg 1 before arena 1 (want exactly 1)${heaviesOnLeg1.length ? `; heavy groups there: ${heaviesOnLeg1.map((g) => `${g[0].groupId} (${g.length} members)`).join(', ')}` : ''}`];
  const h = lone[0][0];
  const out: string[] = [];
  const say = (m: string) => out.push(`the teaching heavy (enemy ${h.id}): ${m}`);
  // the road: leg 1's road paths as one chain of arc length (the floor inside the fort is not road)
  const chain: { x: number; z: number; s: number }[] = [];
  const proj = (q: { x: number; z: number }) => {
    let best = { d: Infinity, s: 0 };
    for (let k = 1; k < chain.length; k++) {
      const a = chain[k - 1], b = chain[k];
      const L = b.s - a.s || 1e-9;
      const t = Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.z - a.z) * (b.z - a.z)) / (L * L)));
      const d = Math.hypot(a.x + (b.x - a.x) * t - q.x, a.z + (b.z - a.z) * t - q.z);
      if (d < best.d) best = { d, s: a.s + L * t };
    }
    return best;
  };
  let width = 3;
  let nearW = Infinity;
  // (with the sakura maze its trail runs between the two: the old road ends at the glade and picks up at the bridge)
  for (const id of leg1.paths.filter((q) => !q.endsWith('-floor')).flatMap((q) => (q === 'grove' ? [q, 'sakura-maze'] : [q]))) {
    const P = (level.paths ?? []).find((q) => q.id === id);
    if (!P) continue;
    for (const pt of P.points) {
      const last = chain[chain.length - 1];
      if (last && Math.hypot(pt.x - last.x, pt.z - last.z) < 1e-6) continue;
      chain.push({ x: pt.x, z: pt.z, s: last ? last.s + Math.hypot(pt.x - last.x, pt.z - last.z) : 0 });
      const d = Math.hypot(pt.x - h.pos.x, pt.z - h.pos.z);
      if (d < nearW) { nearW = d; width = P.width; }
    }
  }
  const at = (s: number) => {
    for (let k = 1; k < chain.length; k++) if (chain[k].s >= s) { const t = (s - chain[k - 1].s) / (chain[k].s - chain[k - 1].s || 1); return { x: chain[k - 1].x + (chain[k].x - chain[k - 1].x) * t, z: chain[k - 1].z + (chain[k].z - chain[k - 1].z) * t }; }
    return chain[chain.length - 1];
  };
  const me = proj(h.pos), maze = (level.paths ?? []).some((q) => q.id === 'sakura-maze'), off = maze ? 5 : width / 2 + 0.2, clear = maze ? 4.6 : 8;
  if (me.d > off) say(`${me.d.toFixed(2)} m off leg 1's road (≤ ${off.toFixed(2)})`);
  if (maze) {
    const mates = (level.barredGates ?? []).filter((g) => g.keepers && (g.only ?? []).includes(h.id!)).flatMap((g) => g.only!).filter((id) => id !== h.id);
    if (!mates.length) say('no keeper of the maze\'s gate, or its only one');
    TEACHING_WAY.set(level, [[h.id!, me.s, me.d], ...mates.flatMap((id) => { const e = level.spawns.enemies.find((q) => q.id === id), q = e && proj(e.pos); return q ? [[id, q.s, q.d] as const] : []; })]);
    for (const id of mates) {
      const e = level.spawns.enemies.find((q) => q.id === id), s = e ? proj(e.pos).s : -1;
      if (s <= me.s) say(e ? `met ${(me.s - s).toFixed(0)} m of road after keeper ${id} (he comes first)` : `keeper ${id} has no post`);
    }
  }
  // flat, dry and clear for 8 m
  const y0 = phys.terrainHeight(h.pos.x, h.pos.z);
  let worst = 0, solid: number | null = null, wet = false;
  for (let r = 1; r <= 8; r += 0.5)
    for (let a = 0; a < 32; a++) {
      const x = h.pos.x + r * Math.sin((a * Math.PI) / 16), z = h.pos.z + r * Math.cos((a * Math.PI) / 16);
      worst = Math.max(worst, (Math.atan(Math.abs(phys.terrainHeight(x, z) - y0) / r) * 180) / Math.PI);
      if (phys.waterAt(x, z)) wet = true;
      const sd = level.solids.find((q) => x >= q.box.min.x && x <= q.box.max.x && z >= q.box.min.z && z <= q.box.max.z && q.box.max.y > y0 + 0.3 && q.box.min.y < y0 + 2);
      if (sd && solid === null && !maze) solid = sd.id;
    }
  // (with the maze every solid is measured, not sampled: at 4.6 m two of the 32 directions are 0.9 m apart, and a thin trunk stands between them, World Construction)
  if (maze)
    for (const q of level.solids) {
      const d = Math.hypot(Math.max(q.box.min.x - h.pos.x, 0, h.pos.x - q.box.max.x), Math.max(q.box.min.z - h.pos.z, 0, h.pos.z - q.box.max.z));
      if (d < clear && q.box.max.y > y0 + 0.3 && q.box.min.y < y0 + 2) say(`${q.tag ?? 'solid'} ${q.id} ${d.toFixed(2)} m from him (≥ ${clear})`);
    }
  if (worst > 6) say(`the ground within 8 m rises ${worst.toFixed(1)}° from his feet (≤ 6°)`);
  if (solid !== null) say(`solid ${solid} inside his 8 m circle`);
  if (wet) say('water inside his 8 m circle');
  // arena 1's gate (or, a gateless fort, its entrances): ≥ 24 m in plan and ≥ 30 m of road
  // (the OPEN fort has no gate: its way in is the gatehouse passage at the arena's entry, ± 2.5 m)
  const e1 = arenasOf(level).find((a) => a.fortId === 1)?.entry;
  const doors = a1 ? (a1.gate ? [a1.gate] : e1 ? [box3(e1[0] - 2, a1.courtyard.min.y, e1[1] - 2.5, e1[0] + 2, a1.courtyard.min.y + 4, e1[1] + 2.5)] : a1.entrances) : [];
  for (const g of doors) {
    const dg = Math.hypot(Math.max(g.min.x - h.pos.x, 0, h.pos.x - g.max.x), Math.max(g.min.z - h.pos.z, 0, h.pos.z - g.max.z));
    if (dg < 24) say(`${dg.toFixed(1)} m from arena 1's gate (≥ 24)`);
    const gs = proj({ x: (g.min.x + g.max.x) / 2, z: (g.min.z + g.max.z) / 2 });
    if (gs.d < 12 && Math.abs(gs.s - me.s) < 30) say(`${Math.abs(gs.s - me.s).toFixed(1)} m of road from arena 1's gate (≥ 30: the King's chase starts there)`);
  }
  for (const e of level.spawns.enemies) {
    if (e.groupId === h.groupId) continue;
    for (const q of [e.pos, ...(e.patrol ?? [])]) {
      const d = Math.hypot(q.x - h.pos.x, q.z - h.pos.z);
      if (d < 24) { say(`${d.toFixed(1)} m from enemy ${e.id} (group ${e.groupId}) (≥ 24)`); break; }
    }
  }
  // the archer posts: today's archers and the ruin plan's
  const posts = [...level.spawns.enemies.filter((e) => (e as { class?: string }).class === 'archer').map((e) => ({ x: e.pos.x, z: e.pos.z, n: `archer ${e.id}` }))]; // (the fort's three posts carry their archers)
  for (const q of posts) {
    const d = Math.hypot(q.x - h.pos.x, q.z - h.pos.z);
    if (d < KEEPER_ARCHER_CLEAR) say(`${d.toFixed(1)} m from ${q.n} (≥ ${KEEPER_ARCHER_CLEAR}: an archer's alert vision + 5)`);
  }
  // seen from 20 m back down the road, and facing it
  const back = me.s - 20;
  const v = back >= 0 ? at(back) : chain[0];
  if (back < 0) say(`only ${me.s.toFixed(1)} m of leg 1's road before him (≥ 20 to be seen coming)`);
  const vy = phys.terrainHeight(v.x, v.z);
  if (!phys.lineOfSight({ x: v.x, y: vy + 1.55, z: v.z }, { x: h.pos.x, y: h.pos.y + 1.2, z: h.pos.z })) say(`not visible from the road 20 m back at (${v.x.toFixed(1)}, ${v.z.toFixed(1)})`);
  const face = Math.atan2(v.x - h.pos.x, v.z - h.pos.z);
  const dyaw = Math.abs(((h.yaw - face + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  if (dyaw > Math.PI / 4) say(`faces ${((dyaw * 180) / Math.PI).toFixed(0)}° away from the road behind him (≤ 45)`);
  return out;
}

/** Solid tags the renderer draws as a BUILDING WITH A ROOF, its eave at the solid's top (src/render/world/architecture.ts
 *  `hall()`): mirrored here (src/world never imports render) and pinned equal to the renderer's mapping by a test. */
export const ROOFED_TAGS = ['temple-hall', 'shrine', 'crimson-pavilion', 'ronin-shrine'] as const;
/**
 * NO ROOF ON THE GROUND (the user: "a weird house that is just a roof on the ground"): every solid the renderer roofs has
 * its eave — the solid's top — ≥ 2.2 m above the HIGHEST ground under its footprint (so a body shows under the roof
 * everywhere), and its base on the ground (not above the lowest ground under it: no floating building). (Grounded
 * solids sink into a slope by design, so no lower bound.)
 */
export function roofProblems(level: Level): string[] {
  const out: string[] = [];
  const hf = new PhysicsWorld({ ...level, solids: [] }).terrain;
  for (const s of level.solids) {
    if (!(ROOFED_TAGS as readonly string[]).includes(s.tag ?? '')) continue;
    const b = s.box;
    const hs: number[] = [];
    for (let x = b.min.x; x <= b.max.x + 1e-6; x += Math.max(0.5, (b.max.x - b.min.x) / 8)) for (let z = b.min.z; z <= b.max.z + 1e-6; z += Math.max(0.5, (b.max.z - b.min.z) / 8)) hs.push(hf.height(x, z));
    const hi = Math.max(...hs);
    const lo = Math.min(...hs);
    if (b.max.y - hi < 2.2) out.push(`solid ${s.id} ('${s.tag}', drawn with a roof): its eave stands ${(b.max.y - hi).toFixed(2)} m over the highest ground under it (≥ 2.2 — a roof on the ground)`);
    // its base on the ground — or on the solid that carries it (a hall's roof block on its body)
    const carried = level.solids.some((o) => o.id !== s.id && Math.abs(o.box.max.y - b.min.y) <= 0.1 && o.box.min.x <= b.max.x && o.box.max.x >= b.min.x && o.box.min.z <= b.max.z && o.box.max.z >= b.min.z);
    if (b.min.y > lo + 0.1 && !carried) out.push(`solid ${s.id} ('${s.tag}'): its base floats ${(b.min.y - lo).toFixed(2)} m over the ground`);
  }
  return out;
}

/** `order: false` skips the whole-map order check (seconds per level: the mutation tests of other rules skip it; its own
 *  always-on test and the clean-validation test run it). */
export function validateAscent(level: Level, options: ValidateOptions & { order?: boolean; layout?: AscentLayout } = {}): string[] {
  const prev = VL;
  VL = options.layout ?? ASCENT;
  try {
    return validateOn(level, options);
  } finally {
    VL = prev;
  }
}
/** A RESUME SHRINE's pose must be somewhere a player can be put back safely (the lead, after the user's Fort-shrine bug:
 *  it stood in a room inside the King's fort, armed from the bridge — a death resumed him inside the arena past the
 *  river): (1) OPEN GROUND — no solid whose top stands above the feet within SHRINE_OPEN m in plan; (2) outside every
 *  fort's box and ward ring; (3) on the approach side of its activation zones: walkable from each zone WITHOUT entering
 *  any fort (the forts' boxes are walls to the walk). */
export const SHRINE_OPEN = 3;
/** Shrines allowed less open ground BY NAME: the palace's last, in his forecourt's south-west corner (its sheet's row: 1.5 m clear of
 *  every solid; 3 m would bring it nearer the five's posts). */
export const SHRINE_OPEN_BY_NAME: Readonly<Record<string, number>> = { 'Forecourt shrine': 1.5 };
/** … and AT ONE PLACE only (`at`: x, z, within 0.1 m in plan): the same shrine anywhere else keeps SHRINE_OPEN. `open` is the wall's own
 *  distance there, so up to 1 mm less still passes. */
export const SHRINE_OPEN_AT: readonly { name: string; at: readonly [number, number]; open: number; why: string }[] = [
  {
    name: 'Fort shrine',
    at: [29, -148.6],
    open: 1.5,
    why: "where the sakura maze puts it: the way crosses a strip only 4 m wide between the King's wall and the river; off it he would run past the shrine without saving (the Mechanics Lead, 18f7cc59; World Construction, 2ba1468a). Without the maze it stands at the bridge head, and there the rule stays 3 m",
  },
];
/** Activation zones whose way down is looked for to 70 m, BY SHRINE NAME AND ZONE: wall-walk W1 behind its tower door, over the palace's
 *  drill yard (its stairs down stand over 20 m from the zone). Any other zone must be walkable from within 20 m. */
export const SHRINE_ZONE_FAR: Readonly<Record<string, readonly number[]>> = { 'Sanmon shrine': [1] };
/**
 * NO VERTICAL FACE IN A STEEP BAND BESIDE A STAIR (the user's stuck spot at the pond stair's foot; the lead's rule): a
 * solid standing beside a stair's tread run — in its outer metre or up to 0.6 m outside its edge — whose face stands
 * proud (≥ 1 m) of terrain steeper than the walk limit within 0.5 m of it makes a V a sliding body lodges in. Every such
 * face is reported with where it stands. A face counts as covered only where another solid fills the band outside it IN
 * HEIGHT as well as in plan — FROM THE GROUND UP THROUGH THE WEDGE: its bottom within 0.3 m of the ground there, its top
 * at least 1 m over it. A solid sunk below the ground, or a slab hung above the wedge, covers nothing (the captain's
 * reviewer, both rounds). Exempt: solids under 1 m over the run's treads. Stairs are the tread runs (`temple-step`, ≥ 3 joined).
 */
export function stairWedgeProblems(level: Level): string[] {
  const out: string[] = [];
  const hf = new PhysicsWorld(level).terrain;
  const treads = level.solids.filter((s) => s.tag === 'temple-step');
  const used = new Set<number>();
  for (const t0 of treads) {
    if (used.has(t0.id)) continue;
    const run = [t0];
    used.add(t0.id);
    for (let grew = true; grew; ) {
      grew = false;
      for (const q of treads) if (!used.has(q.id) && run.some((r) => q.box.min.x <= r.box.max.x + 0.05 && q.box.max.x >= r.box.min.x - 0.05 && q.box.min.z <= r.box.max.z + 0.05 && q.box.max.z >= r.box.min.z - 0.05)) { run.push(q); used.add(q.id); grew = true; }
    }
    if (run.length < 3) continue;
    const R = { x0: Math.min(...run.map((q) => q.box.min.x)), x1: Math.max(...run.map((q) => q.box.max.x)), z0: Math.min(...run.map((q) => q.box.min.z)), z1: Math.max(...run.map((q) => q.box.max.z)) };
    const alongZ = R.z1 - R.z0 >= R.x1 - R.x0;
    const low = Math.min(...run.map((q) => q.box.max.y));
    for (const s of level.solids) {
      if (s.tag === 'temple-step' || s.box.max.y < low + 1) continue;
      const b = s.box;
      // beside the run: overlapping its length (± 1 m), within its outer metre or 0.6 m outside an edge
      const [a0, a1, A0, A1] = alongZ ? [b.min.z, b.max.z, R.z0, R.z1] : [b.min.x, b.max.x, R.x0, R.x1];
      const [c0, c1, E0, E1] = alongZ ? [b.min.x, b.max.x, R.x0, R.x1] : [b.min.z, b.max.z, R.z0, R.z1];
      if (a1 < A0 + 0.05 || a0 > A1 - 0.05) continue; // (overlapping the run's length: not a rock face past its ends)
      const nearLow = c1 > E0 - 0.6 && c0 < E0 + 1;
      const nearHigh = c0 < E1 + 0.6 && c1 > E1 - 1;
      if (!nearLow && !nearHigh) continue;
      // each face (the four sides): its EXPOSED part — outside it no other solid (a tread, a post, a fill) within 0.1 m —
      // at least a body wide (0.75 m); the face reaching down to the ground there; the terrain within 0.5 m outside it
      // steeper than the walk limit AND FALLING TOWARD the face (a body slides into it): the V
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
        const fx = dx < 0 ? b.min.x : dx > 0 ? b.max.x : 0, fz = dz < 0 ? b.min.z : dz > 0 ? b.max.z : 0;
        const span = dx ? [b.min.z, b.max.z] : [b.min.x, b.max.x];
        const coveredAt = (u: number) => {
          const x = dx ? fx + dx * 0.1 : u, z = dz ? fz + dz * 0.1 : u;
          const g = hf.height(x, z);
          return level.solids.some((o) => o.id !== s.id && x >= o.box.min.x && x <= o.box.max.x && z >= o.box.min.z && z <= o.box.max.z && o.box.min.y <= g + 0.3 && o.box.max.y >= g + 1);
        };
        // (just past each end of the face, outside it: covered closes the opening there too)
        let runLen = 0, best = 0, bestAt = 0, runFromCover = false, bestSlot = false, prevCovered = coveredAt(span[0] - 0.15);
        for (let u = span[0] + 0.05; u <= span[1]; u += 0.1) {
          const x = dx ? fx + dx * 0.1 : u, z = dz ? fz + dz * 0.1 : u;
          const g = hf.height(x, z);
          const covered = level.solids.some((o) => o.id !== s.id && x >= o.box.min.x && x <= o.box.max.x && z >= o.box.min.z && z <= o.box.max.z && o.box.min.y <= g + 0.3 && o.box.max.y >= g + 1);
          const grounded = b.min.y <= g + 0.5;
          const x5 = dx ? fx + dx * 0.5 : u, z5 = dz ? fz + dz * 0.5 : u, x2 = dx ? fx + dx * 0.25 : u, z2 = dz ? fz + dz * 0.25 : u;
          const steep = Math.max(hf.slopeDeg(x2, z2), hf.slopeDeg(x5, z5)) > MAX_WALK_SLOPE_DEG && hf.height(x5, z5) > hf.height(x2, z2) + 0.1 && b.max.y - g >= 1;
          if (!covered && grounded && steep) {
            if (runLen === 0) runFromCover = prevCovered;
            runLen += 0.1;
            if (runLen > best) { best = runLen; bestAt = u; bestSlot = false; }
          } else {
            // a run between two covered stretches narrower than a body is a SLOT nothing can lodge in
            if (runLen > 0 && runLen === best && runFromCover && covered && runLen < 0.7) bestSlot = true;
            runLen = 0;
          }
          prevCovered = covered;
        }
        if (runLen > 0 && runLen === best && runFromCover && coveredAt(span[1] + 0.15) && runLen < 0.7) bestSlot = true;
        if (best > 0 && !bestSlot) {
          const x = dx ? fx + dx * 0.25 : bestAt, z = dz ? fz + dz * 0.25 : bestAt;
          out.push(`${s.tag ?? 'solid'} ${s.id} at (${x.toFixed(1)}, ${z.toFixed(1)}): a vertical face in a steep band (${hf.slopeDeg(x, z).toFixed(0)}°, falling toward it, ${best.toFixed(1)} m of face exposed) beside the stair (tread run ${run[0].id}) — a body sliding there lodges`);
        }
      }
    }
  }
  return [...new Set(out.map((m) => m.replace(/ at \([^)]*\)/, '')))].map((k) => out.find((m) => m.replace(/ at \([^)]*\)/, '') === k)!);
}

export function shrineResumeProblems(level: Level): string[] {
  const out: string[] = [];
  const forts = level.forts ?? [];
  const ringOf = (f: (typeof forts)[number]) => [f.bounds, ...((f as { wards?: Box3[] }).wards ?? [])];
  for (const c of level.checkpoints.filter((q) => q.shrine)) {
    const at = `shrine ${c.id} '${c.name ?? ''}' at (${c.pos.x.toFixed(1)}, ${c.pos.z.toFixed(1)})`;
    const feet = c.pos.y;
    let clear = Infinity;
    let by: Solid | null = null;
    for (const s of level.solids) {
      if (s.box.max.y <= feet + 0.3 || s.box.min.y > feet + 2.5) continue;
      const dx = Math.max(s.box.min.x - c.pos.x, 0, c.pos.x - s.box.max.x);
      const dz = Math.max(s.box.min.z - c.pos.z, 0, c.pos.z - s.box.max.z);
      const d = Math.hypot(dx, dz);
      if (d < clear) { clear = d; by = s; }
    }
    const placed = SHRINE_OPEN_AT.find((q) => q.name === c.name && Math.hypot(q.at[0] - c.pos.x, q.at[1] - c.pos.z) <= 0.1);
    const open = placed?.open ?? SHRINE_OPEN_BY_NAME[c.name ?? ''] ?? SHRINE_OPEN;
    if (clear < open - (placed ? 1e-3 : 0)) out.push(`${at}: not on open ground — solid ${by!.id} ('${by!.tag ?? ''}') ${clear.toFixed(2)} m away (≥ ${open})`);
    for (const f of forts) if (ringOf(f).some((b) => c.pos.x >= b.min.x && c.pos.x <= b.max.x && c.pos.z >= b.min.z && c.pos.z <= b.max.z)) out.push(`${at}: inside fort ${f.id}'s box or ward ring`);
    const zones = c.activateZones ?? [];
    if (!zones.length) continue;
    const xs = [c.pos.x, ...zones.flatMap((b) => [b.min.x, b.max.x])];
    const zs = [c.pos.z, ...zones.flatMap((b) => [b.min.z, b.max.z])];
    const walls = forts.map((f) => box3(f.bounds.min.x, -1e3, f.bounds.min.z, f.bounds.max.x, 1e4, f.bounds.max.z));
    const ground = (m: number) => {
      const cl = reachClosure(level, { x0: Math.min(...xs) - m, z0: Math.min(...zs) - m, x1: Math.max(...xs) + m, z1: Math.max(...zs) + m }, [], walls);
      return { cl, home: cl.near(c.pos.x, c.pos.z, 1.5) };
    };
    const near = ground(20);
    let wide: ReturnType<typeof ground> | null = null;
    for (const [k, zb] of zones.entries()) {
      const zc = { x: (zb.min.x + zb.max.x) / 2, z: (zb.min.z + zb.max.z) / 2 };
      // (the zone's WHOLE footprint, not its centre: the reviewer widened the deck zone's west edge 18.5 → 17 and armed the
      // shrine from inside the fort at (17.5, −145) with no error)
      const into = forts.find((f) => zb.min.x < f.bounds.max.x && zb.max.x > f.bounds.min.x && zb.min.z < f.bounds.max.z && zb.max.z > f.bounds.min.z);
      if (into) { out.push(`${at}: an activation zone (x ${zb.min.x}…${zb.max.x}, z ${zb.min.z}…${zb.max.z}) reaches into fort ${into.id}'s box (x ${into.bounds.min.x}…${into.bounds.max.x}, z ${into.bounds.min.z}…${into.bounds.max.z})`); continue; }
      const g = level.terrain ? zb.min.y + 1 : zb.min.y;
      const walks = ({ cl, home }: ReturnType<typeof ground>) => { const w = new Set(cl.walkFrom([{ x: zc.x, z: zc.z, y: g }])); return home.some((i) => w.has(i)); };
      if (!walks(near) && !(SHRINE_ZONE_FAR[c.name ?? '']?.includes(k) && walks((wide ??= ground(70))))) out.push(`${at}: not walkable from its activation zone at (${zc.x.toFixed(1)}, ${zc.z.toFixed(1)}) without entering a fort`);
    }
  }
  return out;
}

function validateOn(level: Level, options: ValidateOptions & { order?: boolean; layout?: AscentLayout }): string[] {
  const { order = true, layout: _layout, ...opts } = options;
  void _layout;
  // (squadMin 1: a lone scout is his own encounter — one group per encounter, so alerting him wakes no ambush)
  const out = validateLevel(level, { squadMin: 1, minCourtyard: 24, enclosure: false, gateRules: false, trunks: 'plain', ...opts });
  const phys = new PhysicsWorld({ ...level, solids: level.solids.slice() });
  // a level with forts but no arena info would silently skip every arena and closure rule
  if ((level.forts ?? []).length && !arenasOf(level).length) out.push(`level '${level.name}': ${level.forts!.length} forts but no arena info (build it with buildAscent, or keepArenas) — the arena and hard-line rules cannot run`);
  out.push(...lineProblems(level, phys, VL), ...arenaProblems(level, phys), ...ascentClosure(level).problems, ...gateJointProblems(level, phys), ...shapeProblems(level), ...(order ? ascentOrder(level).problems : []), ...heavyProblems(level, phys), ...watchProblems(level, phys), ...spawnProblems(level, phys), ...grovePathProblems(level), ...campfireProblems(level, phys), ...restingProblems(level, phys), ...validateWater(level, withFalls(level).falls ?? []), ...validateRocks(level), ...reliefShapeProblems(level), ...legProblems(level).problems, ...pathShapeProblems(), ...sectionProblems(level), ...pathWaterProblems(level, phys), ...bridgeProblems(level, phys), ...crossingProblems(level, phys), ...waterZoneProblems(level, phys), ...pathCoverProblems(level), ...structureProblems(level, phys).problems, ...boundaryZoneProblems(level, phys), ...ascentWaterRunProblems(level, phys), ...pondMouthProblems(level), ...shrineProblems(level, phys, chainOf(pathChain(VL)), ascentShrineApproaches(level), SHRINE_PENDING_FORTS, OPEN_FORTS), ...gateLeafProblems(level, phys), ...roofProblems(level), ...sectionQuietProblems(level, phys), ...coplanarProblems(level), ...teachingHeavyProblems(level, phys), ...wetRockProblems(level, phys), ...curtainThrough(level, phys), ...fortProblems(level, phys), ...legBudgetProblems(level));
  out.push(...shrineResumeProblems(level));
  out.push(...stairWedgeProblems(level));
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
    if (g.spec.road) continue; // a road grove's road is open by design (the visible way)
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
  const lb = level.bounds; // (the level's own: a layout's box may not hold it)
  const B = { x0: lb.min.x, z0: lb.min.z, x1: lb.max.x, z1: lb.max.z };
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
    const s = stop(id, VL);
    return { x: s.centre[0], z: s.centre[1] };
  };
  for (const f of level.forts) {
    if (!next[f.id] || !f.gate) continue;
    // from INSIDE this arena with its gate closed (the others open), the stop beyond it is out of reach
    const inside = { x: (f.courtyard.min.x + f.courtyard.max.x) / 2 + 3, z: (f.courtyard.min.z + f.courtyard.max.z) / 2 + 3 };
    // the seals (Fort.seal: the exit door + the way-on seal) closed: with the entrance closed or open, the way on stays
    // out of reach on foot
    // the way on: a point on the path 14 m past the seal (the next stretch)
    const sealBox = f.seal?.[f.seal.length - 1];
    const probe = sealBox ? beyondSeal(sealBox, level)[6] : null;
    const beyond = probe ? { x: probe.x, z: probe.z } : nextAt(next[f.id]);
    for (const open of [false, true]) {
      const reach = floodWalk(level, [...(open ? [] : [f.gate]), ...(f.seal ?? [])], inside);
      if (reach(beyond.x, beyond.z)) out.push(`arena ${f.id} (${f.name}): with its seals closed and its entrance ${open ? 'open' : 'closed'} the way on (${next[f.id]}) is still reachable`);
    }
    // the boss falls (bossDefeated: the seals open, the gate opens): the way on is a WALK from the arena's floor
    if (!floodWalk(level, [], inside)(beyond.x, beyond.z)) out.push(`arena ${f.id} (${f.name}): with its seals open the way on (${next[f.id]}) is not a walk`);
  }
  return out;
}
export { boxContainsXZ };
