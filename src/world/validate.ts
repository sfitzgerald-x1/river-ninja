// validateLevel: human-readable problems with a Level; [] = valid. Rules: docs/mechanics/plan.md §6 + the world brief.
import type { Fort, Level, River, Solid } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import { box3, boxContainsXZ, boxesOverlap } from '../core/math';
import { bodyBox, PhysicsWorld } from '../core/physics';
import { ARCHER_WATCH, BAMBOO, BODY, DECOR_ROCK_MAX_H, DECOR_SIZE, ENVELOPE, FEET_LIFT, GROUNDED_TAGS, MIN_SINK, MIN_SOLID_GAP, TREE, TREE_KINDS, treeHeight, trunkClimbable, trunkHalfWidth, trunkRise } from './metrics';
import { GUARDED_VINES, groveOf, GROVES, buildRiverValley, ROOF_ROWS, VALLEY_NAME, HOOK_SOLIDS, isThicketGrove, polyDist, valleySites } from './riverValley';
import { segRectDist, SITE_HEIGHT_TOLERANCE, siteAt, siteDistance, siteTouching, type LandformHook } from './sites';
import { roofProblems, type RoofRow } from './roofs';
import { CLOSE_QUARTERS, SAKURA, type CloseQuarters } from './criticalPath';
import { footprintGrade, terrainRangeExact } from './terrain';
import { DEEP_MIN, RiverIndex, WADE_MAX } from './water';

const MAX_GRID = 4096;
/** Surface gradient (m/m) above which the deep-water check also runs on a 0.125 m grid. */
const FINE_GRADIENT = 0.2;
const fmt = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)})`;
const sizeOk = (b: Box3) => b.max.x > b.min.x && b.max.y > b.min.y && b.max.z > b.min.z && [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].every(Number.isFinite);
const insideBox = (outer: Box3, inner: Box3, eps = 1e-3) =>
  inner.min.x >= outer.min.x - eps &&
  inner.min.y >= outer.min.y - eps &&
  inner.min.z >= outer.min.z - eps &&
  inner.max.x <= outer.max.x + eps &&
  inner.max.y <= outer.max.y + eps &&
  inner.max.z <= outer.max.z + eps;

export interface ValidateOptions {
  /** Skip the solid-gap check (large hand-made test levels). */
  skipGaps?: boolean;
  /** Declared roof chains to check (default: the valley's `ROOF_ROWS` for the valley level, none otherwise). */
  roofRows?: readonly RoofRow[];
  /**
   * Run the body-scale water check (tests, POC): standing bodies on a 1 m grid over every river and a 0.125 m grid where
   * the surface is steep. Off by default so a game-start validation stays fast.
   */
  fine?: boolean;
  /**
   * Where deep water (≥ 1.5 m over the feet) must be a 'deepWater' hazard. Elsewhere deep water is plain swimmable
   * water. Default: nowhere (only the shallow-water safety rule applies).
   */
  hazardStretch?: (x: number, z: number) => boolean;
}

type WaterAt = (x: number, z: number) => { surfaceY: number } | null;
/** physics.waterAt through a spatial river index (same nearest-segment rule as core riverSample). */
function indexedWater(level: Level, phys: PhysicsWorld): WaterAt {
  const idx = level.rivers.map((r) => new RiverIndex(r));
  return (x, z) => {
    for (const i of idx) {
      const s = i.sample(x, z);
      if (s && s.dist <= s.halfWidth && s.surfaceY - phys.terrain.height(x, z) > 0) return { surfaceY: s.surfaceY };
    }
    return null;
  };
}

export function validateLevel(level: Level, opts: ValidateOptions = {}): string[] {
  const out: string[] = [];
  const t = level.terrain;

  // ------------------------------------------------------------------ terrain
  if (!t || t.cols < 2 || t.rows < 2) return ['terrain: needs at least 2 × 2 vertices'];
  if (t.cols > MAX_GRID || t.rows > MAX_GRID) out.push(`terrain: ${t.cols} × ${t.rows} exceeds the ${MAX_GRID} × ${MAX_GRID} budget`);
  if (t.heights.length !== t.cols * t.rows) return [...out, `terrain: heights.length ${t.heights.length} != cols × rows ${t.cols * t.rows}`];
  if (!(t.cellSize > 0)) return [...out, `terrain: cellSize ${t.cellSize} must be > 0`];
  if (t.heights.some((h) => !Number.isFinite(h))) return [...out, 'terrain: non-finite height'];
  if (t.paint && t.paint.length !== t.heights.length) out.push(`terrain: paint.length ${t.paint.length} != heights.length ${t.heights.length}`);
  const tMaxX = t.originX + (t.cols - 1) * t.cellSize;
  const tMaxZ = t.originZ + (t.rows - 1) * t.cellSize;
  const B = level.bounds;
  if (!sizeOk(B)) return [...out, 'bounds: empty or non-finite'];
  if (B.min.x < t.originX || B.min.z < t.originZ || B.max.x > tMaxX || B.max.z > tMaxZ) out.push(`bounds: x ${B.min.x}…${B.max.x}, z ${B.min.z}…${B.max.z} must lie inside the terrain x ${t.originX}…${tMaxX}, z ${t.originZ}…${tMaxZ}`);
  let tMin = Infinity;
  for (const h of t.heights) tMin = Math.min(tMin, h);

  // ------------------------------------------------------------------ ids
  const uniq = (kind: string, ids: number[]) => {
    const seen = new Set<number>();
    for (const id of ids) {
      if (seen.has(id)) out.push(`${kind}: duplicate id ${id}`);
      seen.add(id);
    }
  };
  uniq('solid', level.solids.map((s) => s.id));
  uniq('zone', level.zones.map((z) => z.id));
  uniq('decor', level.decor.map((d) => d.id));
  uniq('enemy spawn', level.spawns.enemies.map((e) => e.id));
  uniq('fort', level.forts.map((f) => f.id));
  uniq('checkpoint', level.checkpoints.map((c) => c.id));

  // ------------------------------------------------------------------ boxes
  for (const s of level.solids) if (!sizeOk(s.box)) out.push(`solid ${s.id}: empty or non-finite box`);
  for (const z of level.zones) if (!sizeOk(z.box)) out.push(`zone ${z.id} (${z.kind}): empty or non-finite box`);
  for (const s of level.solids)
    if (s.box.max.x < B.min.x || s.box.min.x > B.max.x || s.box.max.z < B.min.z || s.box.min.z > B.max.z) out.push(`solid ${s.id}: lies outside level.bounds`);

  // killVolume below everything, spanning the bounds
  const kills = level.zones.filter((z) => z.kind === 'killVolume');
  if (!kills.length) out.push('zones: no killVolume below the level');
  else if (!kills.some((k) => k.box.min.x <= B.min.x && k.box.max.x >= B.max.x && k.box.min.z <= B.min.z && k.box.max.z >= B.max.z && k.box.max.y < tMin))
    out.push(`zones: no killVolume spans the bounds below the lowest terrain (${tMin.toFixed(2)})`);

  if (out.some((s) => s.startsWith('solid') && s.includes('empty'))) return out;
  const phys = new PhysicsWorld({ ...level, solids: level.solids.slice() });
  const water = indexedWater(level, phys);
  const hf = phys.terrain;

  // ------------------------------------------------------------------ solids: grounding + wedge gaps
  for (const s of level.solids) {
    const b = s.box;
    // crates standing on the terrain (not stacked) are load-bearing too
    const standingCrate = s.tag === 'crate' && b.min.y <= Math.max(hf.height(b.min.x, b.min.z), hf.height(b.max.x, b.max.z), hf.height(b.min.x, b.max.z), hf.height(b.max.x, b.min.z)) + 0.05;
    if (!s.tag || (!GROUNDED_TAGS.has(s.tag) && !standingCrate)) continue;
    const minT = terrainRangeExact(hf, t, { x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z }).min;
    if (b.min.y > minT - MIN_SINK + 0.02) out.push(`solid ${s.id} (${s.tag}): bottom ${b.min.y.toFixed(2)} must be sunk ≥ ${MIN_SINK} m below the terrain under it (lowest ${minT.toFixed(2)})`);
  }
  if (!opts.skipGaps) out.push(...gapProblems(level.solids, phys));
  out.push(...treeProblems(level, phys));
  out.push(...roofProblems(level, phys, undefined, opts.roofRows ?? (level.name === VALLEY_NAME ? ROOF_ROWS : [])));
  out.push(...thicketProblems(level, phys));
  out.push(...rockDecorProblems(level, phys));
  out.push(...grovePathProblems(level));
  out.push(...watchProblems(level, phys));
  if (level.name === VALLEY_NAME) out.push(...closeQuartersProblems(level, phys, CLOSE_QUARTERS));
  // natural climbing only on forts: a fort's climbable faces are its rough stone walls and vine strips — no plaster,
  // wood, ladders or lattices
  const fortIds = new Set(level.forts.map((f) => f.id));
  for (const s of level.solids)
    if (s.climbable && s.group !== undefined && fortIds.has(s.group) && !(s.material === 'stone' || s.material === 'rock' || s.material === 'vine'))
      out.push(`solid ${s.id} (${s.tag}, ${s.material}): a fort's climbable faces are stone or vine (no man-made climb path)`);
  for (const s of level.solids) if (s.material === 'vine' && (!s.climbable || s.tag !== 'vine')) out.push(`solid ${s.id}: vine strips are climbable with tag 'vine'`);
  out.push(...vineProblems(level, phys));

  // ------------------------------------------------------------------ actors on the ground
  const rivers = level.rivers.filter((r) => r.points.length >= 2 && r.widths.length === r.points.length && r.surfaceY.length === r.points.length).map((r) => new RiverIndex(r));
  const surfaceAt = (x: number, z: number): number | null => {
    let s: number | null = null;
    for (const ri of rivers) {
      const v = ri.surfaceAt(x, z);
      if (v !== null && (s === null || v > s)) s = v;
    }
    return s;
  };
  /** A body standing at p: on the ground under its centre (± 0.05 m), with clearance, out of deep water and hazards. */
  const onGround = (what: string, p: Vec3, radius: number, clearance: number) => {
    if (!Number.isFinite(p.x + p.y + p.z)) return out.push(`${what}: non-finite position`);
    if (!boxContainsXZ(B, p.x, p.z) || p.y < B.min.y || p.y > B.max.y) return out.push(`${what} ${fmt(p)}: outside level.bounds`);
    const g = phys.groundHeight(p.x, p.z, p.y + 0.05).y;
    const terrain = hf.height(p.x, p.z);
    if (p.y < terrain - 0.01) out.push(`${what} ${fmt(p)}: below the terrain (${terrain.toFixed(2)})`);
    else if (Math.abs(p.y - (g + FEET_LIFT)) > 0.05) out.push(`${what} ${fmt(p)}: not resting on the ground under its centre (ground ${g.toFixed(2)}, feet must be ground + ${FEET_LIFT} ± 0.05)`);
    const body = box3(p.x - radius, p.y, p.z - radius, p.x + radius, p.y + clearance, p.z + radius);
    if (!phys.isFree(body)) {
      const hit = phys.querySolids(body);
      out.push(`${what} ${fmt(p)}: no ${clearance} m clearance — ${hit.length ? `overlaps solid ${hit[0].id}${hit[0].tag ? ` (${hit[0].tag})` : ''}` : 'the terrain under its footprint is higher than its feet'}`);
    }
    const surface = surfaceAt(p.x, p.z);
    if (surface !== null && surface - p.y > WADE_MAX) out.push(`${what} ${fmt(p)}: stands in ${(surface - p.y).toFixed(2)} m of water (max ${WADE_MAX})`);
    if (level.zones.some((z) => (z.kind === 'deepWater' || z.kind === 'killVolume') && boxesOverlap(z.box, body))) out.push(`${what} ${fmt(p)}: inside a hazard zone`);
    return 0;
  };
  onGround('player start', level.spawns.player, BODY.player.radius, ENVELOPE.standClearance);
  for (const c of level.checkpoints) onGround(`checkpoint ${c.id}`, c.pos, BODY.player.radius, ENVELOPE.standClearance);

  // ------------------------------------------------------------------ enemies, squads, patrols
  const groups = new Map<number, number>();
  for (const e of level.spawns.enemies) {
    if (!Number.isInteger(e.id) || e.id < 2 || e.id > 9999) out.push(`enemy ${e.id}: id must be an integer in 2…9999 (1 is the player)`);
    const size = e.kind === 'shogun' ? BODY.shogun : BODY.ninja;
    const clear = Math.max(size.height, ENVELOPE.standClearance);
    onGround(`${e.kind} ${e.id}`, e.pos, size.radius, clear);
    if (e.kind === 'ninja') groups.set(e.groupId, (groups.get(e.groupId) ?? 0) + 1);
    if (e.patrol) {
      if (e.patrol.length < 2) out.push(`${e.kind} ${e.id}: patrol needs ≥ 2 points`);
      e.patrol.forEach((p, i) => onGround(`${e.kind} ${e.id} patrol[${i}]`, p, size.radius, clear));
      const pts = e.patrol.length > 2 ? [...e.patrol, e.patrol[0]] : e.patrol;
      for (let i = 0; i < pts.length - 1; i++) {
        const why = patrolSegmentProblem(phys, water, pts[i], pts[i + 1], size.radius, size.height);
        if (why) out.push(`${e.kind} ${e.id}: patrol leg ${i} ${fmt(pts[i])} → ${fmt(pts[i + 1])} ${why}`);
      }
    }
  }
  for (const [g, n] of groups) if (n < 3 || n > 5) out.push(`ninja group ${g}: ${n} ninjas (squads are 3–5)`);

  // ------------------------------------------------------------------ forts
  for (const e of level.spawns.enemies) {
    if (e.kind !== 'shogun') continue;
    const f = level.forts.find((ff) => ff.id === e.fortId);
    if (e.fortId === undefined) out.push(`shogun ${e.id}: has no fortId`);
    else if (!f) out.push(`shogun ${e.id}: fortId ${e.fortId} names no fort`);
    else if (f.bossSpawnId !== e.id) out.push(`shogun ${e.id}: fort ${f.id} names boss ${f.bossSpawnId}, not this shogun`);
  }
  for (const f of level.forts) {
    const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId);
    if (!boss) out.push(`fort ${f.id}: bossSpawnId ${f.bossSpawnId} names no enemy spawn`);
    else if (boss.kind !== 'shogun' || boss.fortId !== f.id) out.push(`fort ${f.id}: boss ${boss.id} must be a shogun with fortId ${f.id}`);
    const c = f.courtyard;
    if (!insideBox(f.bounds, c)) out.push(`fort ${f.id}: courtyard must lie inside its bounds`);
    if (c.max.x - c.min.x < 30 || c.max.z - c.min.z < 30) out.push(`fort ${f.id}: courtyard ${(c.max.x - c.min.x).toFixed(1)} × ${(c.max.z - c.min.z).toFixed(1)} m is smaller than 30 × 30`);
    let lo = Infinity;
    let hi = -Infinity;
    for (let x = c.min.x; x <= c.max.x + 1e-6; x += 2)
      for (let z = c.min.z; z <= c.max.z + 1e-6; z += 2) {
        const h = hf.height(x, z);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    if (hi - lo > 0.6) out.push(`fort ${f.id}: courtyard is not flat (terrain ${lo.toFixed(2)}…${hi.toFixed(2)}, allowed ± 0.3)`);
    const floorY = hf.height((c.min.x + c.max.x) / 2, (c.min.z + c.max.z) / 2);
    if (
      !level.zones.some(
        (z) => z.kind === 'fortInterior' && z.box.min.x <= c.min.x + 0.01 && z.box.max.x >= c.max.x - 0.01 && z.box.min.z <= c.min.z + 0.01 && z.box.max.z >= c.max.z - 0.01 && z.box.min.y <= floorY + 0.1 && z.box.max.y >= floorY + 3,
      )
    )
      out.push(`fort ${f.id}: courtyard (floor ${floorY.toFixed(2)}) is not covered in 3D by a fortInterior zone (x/z over the courtyard, floor … floor + 3 m)`);
    out.push(...enclosureProblems(f, floorY, phys));
    // a SHEER fort (dressed-stone walls that cannot be climbed): its only climbable faces are its declared vine strands
    // (and at most one 'ruin-wall' section) — no other wall, tower or piece of it may be scaled
    const mine = level.solids.filter((sd) => sd.group === f.id);
    if (mine.some((sd) => sd.tag === 'fort-wall' && !sd.climbable)) {
      for (const sd of mine) if (sd.climbable && sd.material !== 'vine' && sd.tag !== 'ruin-wall') out.push(`fort ${f.id}: solid ${sd.id} (${sd.tag}) is climbable on a sheer fort — only its declared vines (and ≤ 1 'ruin-wall') climb`);
      if (mine.filter((sd) => sd.tag === 'ruin-wall').length > 1) out.push(`fort ${f.id}: more than one 'ruin-wall' section`);
    }
    if (boss && !(boxContainsXZ(c, boss.pos.x, boss.pos.z) && boss.pos.y >= c.min.y && boss.pos.y <= c.max.y)) out.push(`fort ${f.id}: shogun ${boss.id} stands outside the courtyard`);
    if (!f.entrances.length) out.push(`fort ${f.id}: no entrances`);
    out.push(...gateProblems(f, floorY, phys, level));
    f.entrances.forEach((e, i) => {
      if (!sizeOk(e)) return out.push(`fort ${f.id}: entrance ${i} is empty`);
      const hit = phys.querySolids(e);
      if (hit.length) out.push(`fort ${f.id}: entrance ${i} is blocked by solid ${hit[0].id}${hit[0].tag ? ` (${hit[0].tag})` : ''}`);
      return 0;
    });
  }

  // ------------------------------------------------------------------ rivers
  level.rivers.forEach((r, ri) => {
    if (r.points.length < 2) return out.push(`river ${ri}: needs ≥ 2 points`);
    if (r.widths.length !== r.points.length || r.surfaceY.length !== r.points.length) return out.push(`river ${ri}: points / widths / surfaceY lengths differ (${r.points.length}/${r.widths.length}/${r.surfaceY.length})`);
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2));
      for (let k = 0; k <= n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n;
        const z = a.y + ((b.y - a.y) * k) / n;
        if (!boxContainsXZ(B, x, z)) continue;
        const s = r.surfaceY[i] + ((r.surfaceY[i + 1] - r.surfaceY[i]) * k) / n;
        if (hf.height(x, z) >= s) {
          out.push(`river ${ri}: terrain ${hf.height(x, z).toFixed(2)} at (${x.toFixed(1)}, ${z.toFixed(1)}) is not below the surface ${s.toFixed(2)}`);
          k = n;
          i = r.points.length;
        }
      }
    }
    if (opts.fine) out.push(...waterHazardProblems(ri, r, level, phys, B, opts.hazardStretch ?? (() => false)));
    return 0;
  });

  // ------------------------------------------------------------------ decor rests on the ground
  for (const d of level.decor) {
    if (!boxContainsXZ(B, d.pos.x, d.pos.z)) {
      out.push(`decor ${d.id} (${d.kind}): outside level.bounds`);
      continue;
    }
    if (!(d.scale > 0)) out.push(`decor ${d.id} (${d.kind}): scale must be > 0`);
    if (d.kind === 'boat') {
      const sY = surfaceAt(d.pos.x, d.pos.z);
      if (sY === null || Math.abs(d.pos.y - sY) > 0.3) out.push(`decor ${d.id} (boat) ${fmt(d.pos)}: must float on a river (surface ${sY === null ? 'none' : sY.toFixed(2)})`);
      continue;
    }
    if (d.kind === 'mist') continue;
    const terrain = hf.height(d.pos.x, d.pos.z);
    const g = phys.groundHeight(d.pos.x, d.pos.z, d.pos.y + 0.05).y;
    if (d.pos.y < terrain - 0.6 || d.pos.y > g + 0.1) out.push(`decor ${d.id} (${d.kind}) ${fmt(d.pos)}: not on the ground (terrain ${terrain.toFixed(2)}, ground ${g.toFixed(2)})`);
  }
  return out;
}

/** Walkable straight line between two patrol points (1 m samples). */
function patrolSegmentProblem(phys: PhysicsWorld, water: WaterAt, a: Vec3, b: Vec3, radius: number, height: number): string | null {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
  let prev = a.y - FEET_LIFT;
  for (let k = 1; k <= n; k++) {
    const x = a.x + ((b.x - a.x) * k) / n;
    const z = a.z + ((b.z - a.z) * k) / n;
    const g = phys.groundHeight(x, z, prev + ENVELOPE.autoStep + 0.01);
    if (g.y - prev > ENVELOPE.autoStep + 0.01) return `climbs ${(g.y - prev).toFixed(2)} m at (${x.toFixed(1)}, ${z.toFixed(1)})`;
    if (prev - g.y > 1) return `drops ${(prev - g.y).toFixed(2)} m at (${x.toFixed(1)}, ${z.toFixed(1)})`;
    if (!g.solid) {
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const gr = footprintGrade(phys.terrain, x, z, (b.x - a.x) / len, (b.z - a.z) / len, radius);
      if (gr > ENVELOPE.walkSlopeDeg) return `crosses a ${gr.toFixed(0)}° grade at (${x.toFixed(1)}, ${z.toFixed(1)}) (walk ≤ ${ENVELOPE.walkSlopeDeg}°)`;
    }
    const hit = phys.querySolids(box3(x - radius, g.y + ENVELOPE.autoStep, z - radius, x + radius, g.y + height, z + radius));
    if (hit.length) return `is blocked by solid ${hit[0].id}${hit[0].tag ? ` (${hit[0].tag})` : ''} at (${x.toFixed(1)}, ${z.toFixed(1)})`;
    const w = water(x, z);
    if (w && w.surfaceY - g.y > WADE_MAX) return `wades ${(w.surfaceY - g.y).toFixed(2)} m deep water at (${x.toFixed(1)}, ${z.toFixed(1)})`;
    prev = g.y;
  }
  return null;
}

/** Pairs of solids leaving an empty gap 0 < gap < MIN_SOLID_GAP a body could wedge into. */
function gapProblems(solids: Solid[], phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const G = MIN_SOLID_GAP;
  for (const a of solids) {
    const near = phys.querySolids(box3(a.box.min.x - G, a.box.min.y - G, a.box.min.z - G, a.box.max.x + G, a.box.max.y + G, a.box.max.z + G));
    for (const b of near) {
      if (b.id <= a.id) continue;
      // the canes of one bamboo clump stand closer than a body: the clump is one obstacle (nothing to wedge into)
      if (a.material === 'bamboo' && b.material === 'bamboo' && a.group !== undefined && a.group === b.group) continue;
      const gap = boxGap(a.box, b.box);
      if (!gap) continue;
      // something else fills the gap (e.g. a deck between rails and pillars)?
      if (phys.querySolids(gap.region).some((s) => s !== a && s !== b)) continue;
      // the gap is buried in the terrain?
      const r = gap.region;
      if (r.max.y <= Math.min(phys.terrain.height(r.min.x, r.min.z), phys.terrain.height(r.max.x, r.max.z))) continue;
      out.push(`solids ${a.id}${a.tag ? ` (${a.tag})` : ''} and ${b.id}${b.tag ? ` (${b.tag})` : ''}: ${gap.size.toFixed(2)} m ${gap.axis} gap (bodies wedge in gaps < ${G} m)`);
    }
  }
  return out;
}

function boxGap(a: Box3, b: Box3): { axis: 'x' | 'y' | 'z'; size: number; region: Box3 } | null {
  const ov = (k: 'x' | 'y' | 'z') => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]);
  const sep = (k: 'x' | 'y' | 'z') => Math.max(a.min[k], b.min[k]) - Math.min(a.max[k], b.max[k]);
  for (const k of ['x', 'y', 'z'] as const) {
    const others = (['x', 'y', 'z'] as const).filter((o) => o !== k);
    if (others.some((o) => ov(o) <= 0.05)) continue;
    const g = sep(k);
    if (g > 1e-3 && g < MIN_SOLID_GAP) {
      const region = box3(0, 0, 0, 0, 0, 0);
      for (const o of ['x', 'y', 'z'] as const) {
        if (o === k) {
          region.min[o] = Math.min(a.max[o], b.max[o]);
          region.max[o] = Math.max(a.min[o], b.min[o]);
        } else {
          region.min[o] = Math.max(a.min[o], b.min[o]);
          region.max[o] = Math.min(a.max[o], b.max[o]);
        }
      }
      return { axis: k, size: g, region };
    }
  }
  return null;
}


/** Walls around the courtyard: just outside each courtyard edge, at 1 m and 3 m above the floor, there must be a climbable
 *  solid at least 3.5 m tall, or a declared entrance (gate opening). */
function enclosureProblems(f: Fort, floorY: number, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const c = f.courtyard;
  const o = 0.4;
  const sides: [string, (t: number) => [number, number], number][] = [
    ['-z', (t) => [c.min.x + t, c.min.z - o], c.max.x - c.min.x],
    ['+z', (t) => [c.min.x + t, c.max.z + o], c.max.x - c.min.x],
    ['-x', (t) => [c.min.x - o, c.min.z + t], c.max.z - c.min.z],
    ['+x', (t) => [c.max.x + o, c.min.z + t], c.max.z - c.min.z],
  ];
  for (const [name, at, len] of sides) {
    for (let t = 0; t <= len + 1e-6; t += 0.5) {
      const [x, z] = at(t);
      let open: string | null = null;
      for (const dy of [1, 3]) {
        const p = { x, y: floorY + dy, z };
        if (f.entrances.some((e) => p.x >= e.min.x && p.x <= e.max.x && p.y >= e.min.y && p.y <= e.max.y && p.z >= e.min.z && p.z <= e.max.z)) continue;
        const wall = phys.querySolids(box3(x - 0.01, p.y - 0.01, z - 0.01, x + 0.01, p.y + 0.01, z + 0.01)).find((s) => s.box.max.y >= floorY + 3.5);
        if (!wall) open = 'open';
        if (open) break;
      }
      if (open) {
        out.push(`fort ${f.id}: enclosure broken on the ${name} side at (${x.toFixed(1)}, ${z.toFixed(1)}): ${open === 'open' ? 'no wall and no declared entrance' : open}`);
        break;
      }
    }
  }
  return out;
}

/**
 * Deep-water hazards vs depth, tested with real bodies: a 0.7 × 0.7 × 1.7 m body standing on the riverbed (1 m grid over
 * the channel) must touch no 'deepWater' zone where its feet are < 0.8 m under the surface, and must touch one where
 * they are ≥ 1.5 m under it.
 */
function waterHazardProblems(ri: number, r: River, level: Level, phys: PhysicsWorld, B: Box3, hazard: (x: number, z: number) => boolean): string[] {
  const out: string[] = [];
  const idx = new RiverIndex(r);
  const deep = level.zones.filter((z) => z.kind === 'deepWater');
  const hw = Math.max(...r.widths) / 2;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const p of r.points) {
    x0 = Math.min(x0, p.x - hw);
    x1 = Math.max(x1, p.x + hw);
    z0 = Math.min(z0, p.y - hw);
    z1 = Math.max(z1, p.y + hw);
  }
  x0 = Math.max(x0, B.min.x + 1);
  x1 = Math.min(x1, B.max.x - 1);
  z0 = Math.max(z0, B.min.z + 1);
  z1 = Math.min(z1, B.max.z - 1);
  const rad = BODY.player.radius;
  let shallowBad = 0;
  let deepBad = 0;
  // bucket the hazard boxes on a 4 m grid (a body only meets boxes in its own bucket)
  const G = 4;
  const buckets = new Map<number, { id: number; box: Box3 }[]>();
  const key = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);
  for (const d of deep)
    for (let cx = Math.floor((d.box.min.x - rad) / G); cx <= Math.floor((d.box.max.x + rad) / G); cx++)
      for (let cz = Math.floor((d.box.min.z - rad) / G); cz <= Math.floor((d.box.max.z + rad) / G); cz++) {
        const k = key(cx, cz);
        let a = buckets.get(k);
        if (!a) buckets.set(k, (a = []));
        a.push(d);
      }
  const probe = (x: number, z: number) => {
    const s = idx.sample(x, z);
    if (!s || s.dist > s.halfWidth) return;
    const res = bodyInWater(phys, buckets.get(key(Math.floor(x / G), Math.floor(z / G))) ?? [], x, z, s.surfaceY, rad);
    if (!res) return;
    if (res.depth < WADE_MAX && res.zone && shallowBad++ < 3) out.push(`river ${ri}: a body wading ${res.depth.toFixed(2)} m deep at (${x}, ${z}) touches deepWater zone ${res.zone}`);
    if (res.depth >= DEEP_MIN && !res.zone && hazard(x, z) && deepBad++ < 3) out.push(`river ${ri}: a body standing ${res.depth.toFixed(2)} m deep at (${x}, ${z}) touches no deepWater zone`);
  };
  // coarse pass: 1 m grid over the whole channel
  for (let z = Math.ceil(z0); z <= z1; z += 1) for (let x = Math.ceil(x0); x <= x1; x += 1) probe(x, z);
  // fine pass: 0.125 m grid where the surface changes fast (falls and their feet), ± one segment
  const steep = new Set<number>();
  for (let i = 0; i < r.points.length - 1; i++) {
    const len = Math.hypot(r.points[i + 1].x - r.points[i].x, r.points[i + 1].y - r.points[i].y) || 1;
    if (Math.abs(r.surfaceY[i + 1] - r.surfaceY[i]) / len > FINE_GRADIENT) for (const j of [i - 1, i, i + 1]) if (j >= 0 && j < r.points.length - 1) steep.add(j);
  }
  for (const i of steep) {
    const a = r.points[i];
    const b = r.points[i + 1];
    const m = Math.max(r.widths[i], r.widths[i + 1]) / 2 + 1;
    const fx0 = Math.max(Math.min(a.x, b.x) - m, B.min.x + 1);
    const fx1 = Math.min(Math.max(a.x, b.x) + m, B.max.x - 1);
    const fz0 = Math.max(Math.min(a.y, b.y) - m, B.min.z + 1);
    const fz1 = Math.min(Math.max(a.y, b.y) + m, B.max.z - 1);
    for (let z = Math.ceil(fz0 * 8) / 8; z <= fz1; z += 0.125) for (let x = Math.ceil(fx0 * 8) / 8; x <= fx1; x += 0.125) probe(x, z);
  }
  return out;
}

/** A standing body at x/z on the bed: its depth under `surfaceY` and the deepWater zone it touches (null if none); null when it cannot stand there. */
export function bodyInWater(phys: PhysicsWorld, deep: { id: number; box: Box3 }[], x: number, z: number, surfaceY: number, radius = BODY.player.radius): { depth: number; zone: number | null } | null {
  const r = radius * 0.9;
  let feet = -Infinity;
  for (const [dx, dz] of [
    [0, 0],
    [-r, -r],
    [r, -r],
    [-r, r],
    [r, r],
  ])
    feet = Math.max(feet, phys.terrain.height(x + dx, z + dz));
  if (phys.terrain.slopeDeg(x, z) > 50) return null; // nobody stands on the face of a waterfall
  const body = bodyBox({ pos: { x, y: feet, z }, radius, height: BODY.player.height });
  if (phys.querySolids(body).length) return null; // a rock / pillar / bridge occupies the spot
  const zone = deep.find((d) => boxesOverlap(d.box, body));
  return { depth: surfaceY - feet, zone: zone ? zone.id : null };
}

/**
 * Fort.gate (the door the gate controller closes while the shogun fights): an axis-aligned box that plugs a ground-level
 * opening in the wall exactly — at least 0.5 m thick, from the threshold up to the lintel, overlapping no static solid
 * by more than 0.02 m, no gap over 0.05 m to the wall on either side, clear of the courtyard and the shogun's post.
 */
function gateProblems(f: Fort, floorY: number, phys: PhysicsWorld, level: Level): string[] {
  const out: string[] = [];
  const ground = f.entrances.filter((e) => e.min.y <= floorY + 0.3 && e.max.y >= floorY + 2);
  if (!f.gate) return ground.length ? [`fort ${f.id}: has a ground-level gate opening but no Fort.gate box`] : [];
  const g = f.gate;
  if (!sizeOk(g)) return [`fort ${f.id}: gate box is empty`];
  // single-door contract: the gate is the only ground-level way in
  if (ground.length > 1) out.push(`fort ${f.id}: ${ground.length} ground-level openings — only one (the gate) is allowed`);
  const match = ground.find((e) => boxesOverlap(e, g));
  if (!match) out.push(`fort ${f.id}: the gate box sits in no declared ground-level opening`);
  else {
    // the door's six faces are the opening's: threshold, lintel, both jambs, both wall faces (depth)
    const T = 0.05;
    const along: 'x' | 'z' = match.max.x - match.min.x >= match.max.z - match.min.z ? 'x' : 'z';
    const across: 'x' | 'z' = along === 'x' ? 'z' : 'x';
    const face = (what: string, a: number, b: number) => {
      if (Math.abs(a - b) > T) out.push(`fort ${f.id}: gate ${what} at ${a.toFixed(2)}, the opening's is at ${b.toFixed(2)}`);
    };
    face('threshold', g.min.y, match.min.y);
    face('lintel', g.max.y, match.max.y);
    face(`jamb (min ${along})`, g.min[along], match.min[along]);
    face(`jamb (max ${along})`, g.max[along], match.max[along]);
    face(`inner/outer face (min ${across})`, g.min[across], match.min[across]);
    face(`inner/outer face (max ${across})`, g.max[across], match.max[across]);
  }
  const sx = g.max.x - g.min.x;
  const sz = g.max.z - g.min.z;
  if (Math.min(sx, sz) < 0.5) out.push(`fort ${f.id}: gate is ${Math.min(sx, sz).toFixed(2)} m thick (≥ 0.5)`);
  if (g.min.y > floorY + 0.05) out.push(`fort ${f.id}: gate starts ${(g.min.y - floorY).toFixed(2)} m above the threshold`);
  for (const s of phys.querySolids(g)) {
    const ov = Math.min(...(['x', 'y', 'z'] as const).map((k) => Math.min(s.box.max[k], g.max[k]) - Math.max(s.box.min[k], g.min[k])));
    if (ov > 0.02) out.push(`fort ${f.id}: gate overlaps solid ${s.id}${s.tag ? ` (${s.tag})` : ''} by ${ov.toFixed(2)} m`);
  }
  // sealed: just outside each side of the door (across the opening) and just above it there is wall / lintel
  const alongX = sx >= sz;
  const midY = (g.min.y + g.max.y) / 2;
  const probes = alongX
    ? [
        { x: g.min.x - 0.05, y: midY, z: (g.min.z + g.max.z) / 2 },
        { x: g.max.x + 0.05, y: midY, z: (g.min.z + g.max.z) / 2 },
      ]
    : [
        { x: (g.min.x + g.max.x) / 2, y: midY, z: g.min.z - 0.05 },
        { x: (g.min.x + g.max.x) / 2, y: midY, z: g.max.z + 0.05 },
      ];
  probes.push({ x: (g.min.x + g.max.x) / 2, y: g.max.y + 0.05, z: (g.min.z + g.max.z) / 2 });
  for (const p of probes)
    if (!phys.querySolids(box3(p.x - 0.005, p.y - 0.005, p.z - 0.005, p.x + 0.005, p.y + 0.005, p.z + 0.005)).length)
      out.push(`fort ${f.id}: gap next to the gate at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
  if (boxesOverlap(g, f.courtyard)) out.push(`fort ${f.id}: gate box intrudes into the courtyard`);
  const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId);
  if (boss && boxesOverlap(g, bodyBox({ pos: boss.pos, radius: BODY.shogun.radius, height: BODY.shogun.height }))) out.push(`fort ${f.id}: gate box overlaps the shogun's post`);
  return out;
}

/**
 * Trees: collision = the visible trunk. Every pine / blossom / bamboo decor at least TREE.saplingH tall has exactly one
 * 'trunk' solid centred on it (≤ 1 cm) with the half-width of metrics.ts `trunkHalfWidth`; every 'trunk' solid belongs
 * to exactly one tree; trunks keep TREE.minGap from every other solid and TREE.laneClear from patrol legs, spawns,
 * checkpoints and the player start. (Grounding is the GROUNDED_TAGS rule; the main-route clearance is checkMainRoute.)
 */
function treeProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const trunks = level.solids.filter((s) => s.tag === 'trunk');
  const cell = new Map<string, Solid[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  const cx = (s: Solid) => (s.box.min.x + s.box.max.x) / 2;
  const cz = (s: Solid) => (s.box.min.z + s.box.max.z) / 2;
  for (const s of trunks) cell.set(key(cx(s), cz(s)), [...(cell.get(key(cx(s), cz(s))) ?? []), s]);
  const owners = new Map<number, number>();
  let bad = 0;
  const report = (m: string) => {
    if (bad++ < 12) out.push(m);
  };
  for (const d of level.decor) {
    if (!TREE_KINDS.has(d.kind)) continue;
    const scale = d.scale ?? 1;
    if (treeHeight(d.kind, scale) < TREE.saplingH) continue;
    const near: Solid[] = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const s of cell.get(`${Math.floor(d.pos.x / 4) + i},${Math.floor(d.pos.z / 4) + j}`) ?? []) if (Math.hypot(cx(s) - d.pos.x, cz(s) - d.pos.z) <= 0.01) near.push(s);
    if (near.length !== 1) {
      report(`tree decor ${d.id} (${d.kind}) at (${d.pos.x.toFixed(2)}, ${d.pos.z.toFixed(2)}): ${near.length} trunk solids centred on it (needs exactly 1)`);
      continue;
    }
    const s = near[0];
    owners.set(s.id, (owners.get(s.id) ?? 0) + 1);
    // the big sakura (criticalPath SAKURA): a thick trunk to its fork, whatever its scale
    const sak = d.tag === 'sakura';
    const hw = sak ? SAKURA.half : trunkHalfWidth(d.kind, scale);
    if (Math.abs((s.box.max.x - s.box.min.x) / 2 - hw) > 0.002 || Math.abs((s.box.max.z - s.box.min.z) / 2 - hw) > 0.002)
      report(`trunk ${s.id}: half-width ${((s.box.max.x - s.box.min.x) / 2).toFixed(3)} m, tree decor ${d.id} needs ${hw.toFixed(3)}`);
    if (s.shape !== 'cylinder') report(`trunk ${s.id}: a tree trunk is round (shape 'cylinder')`);
    const material = d.kind === 'bamboo' ? 'bamboo' : 'wood';
    if (s.material !== material) report(`trunk ${s.id}: material ${s.material}, a ${d.kind} trunk is ${material}`);
    if (!!s.climbable !== (sak || trunkClimbable(d.kind, scale))) report(`trunk ${s.id}: climbable ${!!s.climbable}, a ${treeHeight(d.kind, scale).toFixed(2)} m ${d.kind} must be ${trunkClimbable(d.kind, scale)}`);
    const rise = sak ? SAKURA.fork : trunkRise(d.kind, scale);
    const top = phys.terrain.height(d.pos.x, d.pos.z) + rise;
    if (Math.abs(s.box.max.y - top) > 0.002) report(`trunk ${s.id}: top ${s.box.max.y.toFixed(3)}, needs terrain + ${rise.toFixed(3)} = ${top.toFixed(3)}`);
  }
  for (const s of trunks) if ((owners.get(s.id) ?? 0) !== 1) report(`trunk ${s.id} at (${cx(s).toFixed(2)}, ${cz(s).toFixed(2)}): belongs to ${owners.get(s.id) ?? 0} tree decor (needs exactly 1; a fallen trunk is tagged 'log')`);
  // clearance: other solids, lanes, spawns, checkpoints
  const lanes: { what: string; line: [number, number][] }[] = [];
  const pt = (x: number, z: number): [number, number][] => [
    [x, z],
    [x + 1e-3, z],
  ];
  for (const e of level.spawns.enemies) {
    lanes.push({ what: `enemy ${e.id}`, line: pt(e.pos.x, e.pos.z) });
    if (e.patrol && e.patrol.length > 1) lanes.push({ what: `patrol of ${e.id}`, line: [...e.patrol, e.patrol[0]].map((p) => [p.x, p.z] as [number, number]) });
  }
  for (const c of level.checkpoints) lanes.push({ what: `checkpoint ${c.id}`, line: pt(c.pos.x, c.pos.z) });
  lanes.push({ what: 'the player start', line: pt(level.spawns.player.x, level.spawns.player.z) });
  // lane bounding boxes (grown by the clearance + the widest trunk) so each trunk only measures the lanes near it
  const reach = TREE.laneClear + 0.8;
  const laneBox = lanes.map((l) => ({
    x0: Math.min(...l.line.map((p) => p[0])) - reach,
    x1: Math.max(...l.line.map((p) => p[0])) + reach,
    z0: Math.min(...l.line.map((p) => p[1])) - reach,
    z1: Math.max(...l.line.map((p) => p[1])) + reach,
  }));
  const g = TREE.minGap;
  const cane = (o: Solid) => o.tag === 'trunk' && o.material === 'bamboo';
  const clumps = new Map<number, Solid[]>();
  for (const s of trunks) if (cane(s) && s.group !== undefined) clumps.set(s.group, [...(clumps.get(s.group) ?? []), s]);
  for (const [grp, cs] of clumps) {
    if (cs.length > 3) report(`bamboo clump ${grp}: ${cs.length} canes (1–3)`);
    for (let i = 0; i < cs.length; i++)
      for (let j = i + 1; j < cs.length; j++) if (Math.hypot(cx(cs[i]) - cx(cs[j]), cz(cs[i]) - cz(cs[j])) > 0.6) report(`bamboo clump ${grp}: canes ${cs[i].id} and ${cs[j].id} more than 0.6 m apart (a clump is tight)`);
  }
  for (const s of trunks) {
    const b = s.box;
    // canes of one clump stand together; canes of two clumps keep BAMBOO.clumpGap clear; everything else TREE.minGap
    // (a tree's own branch — tag 'branch' — grows out of it)
    const others = phys.querySolids(box3(b.min.x - g + 1e-3, b.min.y, b.min.z - g + 1e-3, b.max.x + g - 1e-3, b.max.y + g, b.max.z + g - 1e-3)).filter((o) => o.id !== s.id && o.tag !== 'branch' && !(cane(s) && cane(o) && s.group !== undefined && o.group === s.group));
    for (const o of others) {
      if (cane(s) && cane(o)) {
        const d = Math.hypot(cx(s) - cx(o), cz(s) - cz(o)) - (b.max.x - b.min.x) / 2 - (o.box.max.x - o.box.min.x) / 2;
        if (d < BAMBOO.clumpGap - 1e-3) report(`bamboo canes ${s.id} and ${o.id} of two clumps: ${d.toFixed(2)} m apart (needs ≥ ${BAMBOO.clumpGap})`);
        continue;
      }
      report(`trunk ${s.id}: within ${g} m of solid ${o.id}${o.tag ? ` (${o.tag})` : ''}`);
      break;
    }
    const hw = (b.max.x - b.min.x) / 2;
    const x = cx(s);
    const z = cz(s);
    for (let li = 0; li < lanes.length; li++) {
      const lb = laneBox[li];
      if (x < lb.x0 || x > lb.x1 || z < lb.z0 || z > lb.z1) continue;
      const l = lanes[li];
      if (polyDist(l.line, x, z) - hw < TREE.laneClear) {
        report(`trunk ${s.id}: within ${TREE.laneClear} m of ${l.what}`);
        break;
      }
    }
  }
  if (bad > 12) out.push(`… ${bad - 12} more tree problems`);
  return out;
}

/**
 * Bamboo (BAMBOO) and thickets — hiding comes from the zones, not from collision density:
 *  - every 'thicket' zone is a local, ground-following patch: ≥ 3 m tall, its top ≤ zoneMaxAboveGround over the lowest
 *    ground under it, ≥ one cane per zoneArea m²; it keeps 1 m off patrol legs, 1.5 m off the main route (valley), off
 *    water and off every other structure;
 *  - every thicket grove (`isThicketGrove`) has ≥ zoneCover of its canes inside zones, and a body-wide corridor
 *    (BAMBOO.pathWidth) runs through it end to end along x AND along z;
 *  - canes keep off the structural pads of the valley (forts, village, bridges, shafts, gorge, checkpoints);
 *  - no 'grass' zone sits mostly inside a thicket (the thicket replaces it).
 */
function thicketProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const zones = level.zones.filter((z) => z.kind === 'thicket');
  const canes = level.solids.filter((s) => s.tag === 'trunk' && s.material === 'bamboo').map((s) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2, r: (s.box.max.x - s.box.min.x) / 2, grove: groveOf(s.group) }));
  const area = (x0: number, z0: number, x1: number, z1: number) => Math.max(0, x1 - x0) * Math.max(0, z1 - z0);
  const legs = level.spawns.enemies.filter((e) => e.patrol && e.patrol.length > 1).map((e) => ({ id: e.id, line: [...e.patrol!, e.patrol![0]].map((p) => [p.x, p.z] as [number, number]) }));
  const valley = level.name === VALLEY_NAME;
  /** Distance from a polyline to a rectangle (0 when they touch), exact per segment. */
  /** Exact distance from a polyline to a rectangle (0 when they touch). */
  const rectDist = (line: [number, number][], x0: number, z0: number, x1: number, z1: number) => {
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) best = Math.min(best, segRectDist(line[i][0], line[i][1], line[i + 1][0], line[i + 1][1], { x0, z0, x1, z1 }));
    return best;
  };
  for (const z of zones) {
    const b = z.box;
    const a = area(b.min.x, b.min.z, b.max.x, b.max.z);
    // cane-supported: one cane per zoneArea m² in the patch or within 2 m of it (a path cell between clumps counts)
    const n = canes.filter((c) => c.x >= b.min.x - 2 && c.x <= b.max.x + 2 && c.z >= b.min.z - 2 && c.z <= b.max.z + 2).length;
    if (n < 1 || n * BAMBOO.zoneArea < a) out.push(`thicket ${z.id}: ${n} bamboo canes in or round ${a.toFixed(0)} m² (needs one per ${BAMBOO.zoneArea} m²)`);
    if (b.max.y - b.min.y < 3) out.push(`thicket ${z.id}: only ${(b.max.y - b.min.y).toFixed(1)} m tall`);
    const g = terrainRangeExact(phys.terrain, level.terrain, { x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z });
    if (b.max.y - g.min > BAMBOO.zoneMaxAboveGround + 0.31) out.push(`thicket ${z.id}: top ${(b.max.y - g.min).toFixed(1)} m above the lowest ground under it (≤ ${BAMBOO.zoneMaxAboveGround}: patches follow the ground)`);
    for (const l of legs) if (rectDist(l.line, b.min.x, b.min.z, b.max.x, b.max.z) < 1 - 1e-6) out.push(`thicket ${z.id}: within 1 m of the patrol of ${l.id}`);
    const hit = phys.querySolids(box3(b.min.x, -1e5, b.min.z, b.max.x, 1e5, b.max.z)).find((s) => !(s.tag === 'trunk' && s.material === 'bamboo'));
    if (hit) out.push(`thicket ${z.id}: over solid ${hit.id}${hit.tag ? ` (${hit.tag})` : ''} (thickets are bamboo only)`);
    const w = phys.waterAt((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2);
    if (w && w.surfaceY > g.min) out.push(`thicket ${z.id}: over water`);
    for (const gz of level.zones)
      if (gz.kind === 'grass') {
        const o = area(Math.max(gz.box.min.x, b.min.x), Math.max(gz.box.min.z, b.min.z), Math.min(gz.box.max.x, b.max.x), Math.min(gz.box.max.z, b.max.z));
        if (o > 0.5 * area(gz.box.min.x, gz.box.min.z, gz.box.max.x, gz.box.max.z)) out.push(`grass zone ${gz.id} lies inside thicket ${z.id} (the thicket replaces it)`);
      }
  }
  const inZone = (x: number, z: number) => zones.some((zz) => x >= zz.box.min.x && x <= zz.box.max.x && z >= zz.box.min.z && z <= zz.box.max.z);
  // per AUTHORED grove (the canes' clump groups — riverValley groveOf), never a re-clustering of the decor
  const byGrove = new Map<number, typeof canes>();
  for (const c of canes) byGrove.set(c.grove, [...(byGrove.get(c.grove) ?? []), c]);
  for (const [gi, mine] of byGrove) {
    const g = { x0: Math.min(...mine.map((c) => c.x)), z0: Math.min(...mine.map((c) => c.z)), x1: Math.max(...mine.map((c) => c.x)), z1: Math.max(...mine.map((c) => c.z)), n: mine.length };
    if (!isThicketGrove(g)) continue;
    const at = `bamboo grove ${gi} at (${((g.x0 + g.x1) / 2).toFixed(0)}, ${((g.z0 + g.z1) / 2).toFixed(0)}), ${(g.x1 - g.x0).toFixed(1)} × ${(g.z1 - g.z0).toFixed(1)} m`;
    const covered = mine.filter((c) => inZone(c.x, c.z)).length;
    if (covered < BAMBOO.zoneCover * mine.length) out.push(`${at}: thicket zones cover ${covered} of its ${mine.length} canes (needs ≥ ${BAMBOO.zoneCover * 100} %)`);
    const through = groveCorridors(mine, { x0: g.x0, z0: g.z0, x1: g.x1, z1: g.z1 });
    for (const axis of ['x', 'z'] as const) if (!through[axis]) out.push(`${at}: no ${BAMBOO.pathWidth} m corridor through it along ${axis}`);
  }
  if (valley) {
    // structural pads only (the clearings' pads are square round a round clearing; the bench and terraces are terrain)
    const pads = valleySites().filter((st) => st.kind === 'pad' && !['bench', 'terraces', 'spawn clearing', 'sakura camp', 'start'].includes(st.name));
    let n = 0;
    for (const c of canes) {
      const st = pads.find((p) => siteDistance(p, c.x, c.z) <= c.r);
      if (st && n++ < 6) out.push(`bamboo cane at (${c.x.toFixed(2)}, ${c.z.toFixed(2)}) on the '${st.name}' pad`);
    }
  }
  return out;
}

/**
 * Is there a BAMBOO.pathWidth corridor through a grove's canes along x, and along z? Flood fill on a 0.25 m grid over
 * the cells INSIDE the grove (within `within`, ≥ 2 canes within 4 m) whose centre is ≥ pathWidth / 2 + r from every cane, from the first
 * 15 % of the grove's extent along the axis to the last 15 %.
 */
export function groveCorridors(canes: { x: number; z: number; r: number }[], within?: { x0: number; z0: number; x1: number; z1: number }): { x: boolean; z: boolean } {
  if (!canes.length) return { x: true, z: true };
  const h = 0.25;
  const R = 4;
  const x0 = Math.min(...canes.map((c) => c.x)) - 1;
  const z0 = Math.min(...canes.map((c) => c.z)) - 1;
  const nx = Math.ceil((Math.max(...canes.map((c) => c.x)) + 1 - x0) / h) + 1;
  const nz = Math.ceil((Math.max(...canes.map((c) => c.z)) + 1 - z0) / h) + 1;
  const near = new Uint16Array(nx * nz);
  const blocked = new Uint8Array(nx * nz);
  const half = BAMBOO.pathWidth / 2;
  for (const c of canes) {
    const i0 = Math.max(0, Math.floor((c.x - R - x0) / h));
    const i1 = Math.min(nx - 1, Math.ceil((c.x + R - x0) / h));
    const j0 = Math.max(0, Math.floor((c.z - R - z0) / h));
    const j1 = Math.min(nz - 1, Math.ceil((c.z + R - z0) / h));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const dx = x0 + i * h - c.x;
        const dz = z0 + j * h - c.z;
        const d2 = dx * dx + dz * dz;
        if (d2 <= R * R) near[j * nx + i]++;
        if (d2 < (half + c.r) ** 2) blocked[j * nx + i] = 1;
      }
  }
  // only cells inside the grove's own extent count: walking round its outside is not a way THROUGH it
  if (within)
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const x = x0 + i * h;
        const z = z0 + j * h;
        if (x < within.x0 || x > within.x1 || z < within.z0 || z > within.z1) near[j * nx + i] = 0;
      }
  const open = (k: number) => near[k] >= 2 && !blocked[k];
  const flood = (axis: 'x' | 'z'): boolean => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++)
        if (near[j * nx + i] >= 2) {
          const v = axis === 'x' ? i : j;
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
    if (hi - lo < 4) return true;
    const band = 0.15 * (hi - lo);
    const seen = new Uint8Array(nx * nz);
    const q: number[] = [];
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (open(k) && (axis === 'x' ? i : j) <= lo + band) (seen[k] = 1), q.push(k);
      }
    while (q.length) {
      const k = q.pop()!;
      const i = k % nx;
      const j = (k - i) / nx;
      if ((axis === 'x' ? i : j) >= hi - band) return true;
      for (const [a, c] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const ii = i + a;
        const jj = j + c;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
        const kk = jj * nx + ii;
        if (!seen[kk] && open(kk)) (seen[kk] = 1), q.push(kk);
      }
    }
    return false;
  };
  return { x: flood('x'), z: flood('z') };
}

/** Decor rocks have no collider: at most DECOR_ROCK_MAX_H tall (DECOR_SIZE.rock.h × scale) unless a solid stands there. */
function rockDecorProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  let n = 0;
  for (const d of level.decor) {
    if (d.kind !== 'rock') continue;
    const h = DECOR_SIZE.rock.h * (d.scale ?? 1);
    if (h <= DECOR_ROCK_MAX_H + 1e-6) continue;
    if (phys.querySolids(box3(d.pos.x - 0.01, -1e5, d.pos.z - 0.01, d.pos.x + 0.01, 1e5, d.pos.z + 0.01)).length) continue;
    if (n++ < 6) out.push(`decor rock ${d.id} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}): ${h.toFixed(2)} m tall with no collider (≤ ${DECOR_ROCK_MAX_H} m)`);
  }
  if (n > 6) out.push(`… ${n - 6} more oversized decor rocks`);
  return out;
}

/**
 * The landform seam: build the valley with and without `hook` and check the hook kept to the rule — inside every site
 * (sites.ts) terrain heights moved by at most SITE_HEIGHT_TOLERANCE and the hook placed no solid.
 */
export function landformsRespectSites(seed: number, hook: LandformHook): string[] {
  const out: string[] = [];
  const a = buildRiverValley(seed);
  const b = buildRiverValley(seed, { landforms: hook });
  const sites = valleySites();
  const t = a.terrain;
  let bad = 0;
  for (let r = 0; r < t.rows; r++)
    for (let c = 0; c < t.cols; c++) {
      const i = r * t.cols + c;
      const dh = Math.abs(b.terrain.heights[i] - t.heights[i]);
      if (dh <= SITE_HEIGHT_TOLERANCE) continue;
      const x = t.originX + c * t.cellSize;
      const z = t.originZ + r * t.cellSize;
      const s = siteAt(sites, x, z);
      if (s && bad++ < 8) out.push(`landforms: terrain moved ${dh.toFixed(2)} m at (${x}, ${z}) inside site '${s.name}' (${s.kind}; ≤ ${SITE_HEIGHT_TOLERANCE})`);
    }
  if (bad > 8) out.push(`… ${bad - 8} more terrain changes inside sites`);
  const ids = new Set(HOOK_SOLIDS.get(b) ?? []);
  for (const sd of b.solids) {
    if (!ids.has(sd.id)) continue;
    const s = siteTouching(sites, sd.box);
    if (s) out.push(`landforms: solid ${sd.id}${sd.tag ? ` (${sd.tag})` : ''} placed inside site '${s.name}' (${s.kind})`);
  }
  return out;
}

/**
 * Vines are ONE FLUSH STRAND of a sheer host face (a host partitioned around them), never strips standing proud of it:
 *  - 0.3–0.5 m wide; the host face is not climbable, nor is anything on its face within 1 m either side; one per face;
 *  - thin (≤ 0.2 m) with one face against a host solid and the other face free;
 *  - flush: where the host continues past either end of the vine, its face continues in the vine's front plane
 *    (nothing a body moving along the face can catch on, no side face to attach to);
 *  - the vine's top reaches its host's top (± 0.05 m): no vine ends below a continuing wall, and none leaves a free
 *    shelf to stand on mid-wall.
 */
export function vineProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  const at = (x: number, y: number, z: number, not: number) => phys.querySolids(box3(x - 0.005, y - 0.005, z - 0.005, x + 0.005, y + 0.005, z + 0.005)).filter((o) => o.id !== not);
  for (const v of level.solids) {
    if (v.material !== 'vine') continue;
    const b = v.box;
    const dx = b.max.x - b.min.x;
    const dz = b.max.z - b.min.z;
    const thinX = dx <= dz;
    const depth = Math.min(dx, dz);
    if (depth > 0.2 + 1e-6) {
      out.push(`vine ${v.id}: ${depth.toFixed(2)} m deep — a vine is a ≤ 0.2 m column of its host's face`);
      continue;
    }
    const midA = thinX ? (b.min.z + b.max.z) / 2 : (b.min.x + b.max.x) / 2;
    const y = Math.max(b.min.y + 0.5, b.max.y - 0.5);
    // which side is the host?
    const p = (n: number, a: number, yy: number) => (thinX ? at(n, yy, a, v.id) : at(a, yy, n, v.id));
    const lo = thinX ? b.min.x : b.min.z;
    const hi = thinX ? b.max.x : b.max.z;
    const behindLo = p(lo - 0.05, midA, y).filter((o) => o.material !== 'vine');
    const behindHi = p(hi + 0.05, midA, y).filter((o) => o.material !== 'vine');
    if (behindLo.length && behindHi.length) {
      out.push(`vine ${v.id}: enclosed on both faces (no free face to climb)`);
      continue;
    }
    if (!behindLo.length && !behindHi.length) {
      out.push(`vine ${v.id}: grows on nothing (no host face behind it)`);
      continue;
    }
    const sgn = behindLo.length ? -1 : 1; // direction from the vine into its host
    const front = sgn < 0 ? hi : lo; // the free face's plane
    const back = sgn < 0 ? lo : hi;
    const host = sgn < 0 ? behindLo[0] : behindHi[0];
    // flush along: beyond each end, wherever the host continues, the face continues in the front plane
    const a0 = thinX ? b.min.z : b.min.x;
    const a1 = thinX ? b.max.z : b.max.x;
    for (const [end, dir] of [
      [a0, -1],
      [a1, 1],
    ] as const) {
      const ae = end + dir * 0.05;
      const hostOn = p(back + sgn * 0.05, ae, y).length > 0;
      const faceOn = p(front + sgn * 0.01, ae, y).length > 0;
      if (hostOn && !faceOn) out.push(`vine ${v.id}: stands proud of its host's face beyond its ${dir < 0 ? 'start' : 'end'} (a body moving along the face catches on it)`);
    }
    // ONE thin strand (0.3–0.5 m wide) on a SHEER face: no climbable solid on its face within 1 m either side, over
    // its whole height (a vine is the only way up a face meant to hinder climbing — never on or beside a climbable one)
    const width = a1 - a0;
    if (width < 0.3 - 1e-6 || width > 0.5 + 1e-6) out.push(`vine ${v.id}: ${width.toFixed(2)} m wide — a vine is one strand 0.3–0.5 m wide`);
    if (host.climbable) out.push(`vine ${v.id}: grows on a climbable face (solid ${host.id}) — vines only on sheer faces`);
    const beside = new Set<number>();
    for (const [end, dir] of [
      [a0, -1],
      [a1, 1],
    ] as const)
      for (let d = 0.05; d <= 1.0 + 1e-6; d += 0.25)
        for (let yy = b.min.y + 0.6; yy <= b.max.y - 0.05; yy += Math.max(0.5, (b.max.y - b.min.y) / 8))
          for (const o of p(front + sgn * 0.01, end + dir * d, yy)) if (o.climbable && o.material !== 'vine') beside.add(o.id);
    for (const id of beside) out.push(`vine ${v.id}: a climbable face (solid ${id}) within 1 m of the strand — the host face must be sheer beside it`);
    for (const w of level.solids) {
      if (w.id <= v.id || w.material !== 'vine') continue;
      const wb = w.box;
      const wThinX = wb.max.x - wb.min.x <= wb.max.z - wb.min.z;
      if (wThinX !== thinX) continue;
      const wFront = sgn < 0 ? (thinX ? wb.max.x : wb.max.z) : thinX ? wb.min.x : wb.min.z;
      const wMid = thinX ? (wb.min.z + wb.max.z) / 2 : (wb.min.x + wb.max.x) / 2;
      if (Math.abs(wFront - front) < 0.02 && Math.abs(wMid - midA) < 10 && Math.min(wb.max.y, b.max.y) > Math.max(wb.min.y, b.min.y))
        out.push(`vines ${v.id} and ${w.id}: two vines on one face (${Math.abs(wMid - midA).toFixed(1)} m apart) — one strand per face`);
    }
    // the top reaches the host's top
    if (host.box.max.y > b.max.y + 0.05) out.push(`vine ${v.id}: ends ${(host.box.max.y - b.max.y).toFixed(2)} m below the top of its host (solid ${host.id}) — a climb must end at the top edge`);
    else if (host.box.max.y < b.max.y - 0.05) out.push(`vine ${v.id}: rises ${(b.max.y - host.box.max.y).toFixed(2)} m above its host (solid ${host.id})`);
  }
  return out;
}

/**
 * Close quarters (criticalPath CLOSE_QUARTERS): along the lane, every metre, two PLAIN faces 2.5–4 m apart (one each
 * side, non-climbable, nothing projecting into the lane), the lower side's top ≤ 6.5 m over the floor (the kick-up
 * height) and ≥ 4 m (a wall worth kicking), its top ≥ 0.8 m deep (a high line to walk); the floor clear to 1.9 m; both
 * ends open; someone stands in the lane to drop on.
 */
export function closeQuartersProblems(level: Level, phys: PhysicsWorld, list: readonly CloseQuarters[]): string[] {
  const out: string[] = [];
  for (const cq of list) {
    const L = cq.lane;
    const at = `close quarters '${cq.name}'`;
    const floor = phys.terrain.height((L.x0 + L.x1) / 2, (L.z0 + L.z1) / 2);
    const len = cq.axis === 'x' ? L.x1 - L.x0 : L.z1 - L.z0;
    let bad = 0;
    for (let t = 0.5; t <= len - 0.5 + 1e-6; t += 1) {
      const c = cq.axis === 'x' ? { x: L.x0 + t, z: (L.z0 + L.z1) / 2 } : { x: (L.x0 + L.x1) / 2, z: L.z0 + t };
      const y = floor + 2;
      const half = (cq.axis === 'x' ? L.z1 - L.z0 : L.x1 - L.x0) / 2 + 2;
      const d = cq.axis === 'x' ? { x: 0, z: 1 } : { x: 1, z: 0 };
      const hitA = phys.raycast({ x: c.x, y, z: c.z }, { x: c.x - d.x * half, y, z: c.z - d.z * half });
      const hitB = phys.raycast({ x: c.x, y, z: c.z }, { x: c.x + d.x * half, y, z: c.z + d.z * half });
      let why: string | null = null;
      if (!hitA?.solid || !hitB?.solid) why = 'a side has no wall';
      else {
        const w = Math.hypot(hitB.point.x - hitA.point.x, hitB.point.z - hitA.point.z);
        const low = hitA.solid.box.max.y <= hitB.solid.box.max.y ? hitA.solid : hitB.solid;
        const deep = cq.axis === 'x' ? low.box.max.z - low.box.min.z : low.box.max.x - low.box.min.x;
        if (w < 2.5 - 1e-6 || w > 4 + 1e-6) why = `faces ${w.toFixed(2)} m apart (2.5–4)`;
        else if (hitA.solid.climbable || hitB.solid.climbable) why = `a climbable face (solid ${(hitA.solid.climbable ? hitA : hitB).solid!.id}) — close-quarters walls are plain`;
        else if (low.box.max.y - floor > 6.5 + 1e-6 || low.box.max.y - floor < 4 - 1e-6) why = `the high line is ${(low.box.max.y - floor).toFixed(2)} m up (4–6.5)`;
        else if (deep < 0.8) why = `the high line (solid ${low.id}) is ${deep.toFixed(2)} m deep (≥ 0.8)`;
      }
      if (!why && phys.querySolids(box3(c.x - 0.35, floor + 0.1, c.z - 0.35, c.x + 0.35, floor + 1.9, c.z + 0.35)).length) why = 'the floor is blocked';
      if (why && bad++ < 3) out.push(`${at} at (${c.x.toFixed(1)}, ${c.z.toFixed(1)}): ${why}`);
    }
    // both ends open: a body passes 1 m beyond each end of the lane
    for (const e of [0, 1]) {
      const c = cq.axis === 'x' ? { x: e ? L.x1 + 1 : L.x0 - 1, z: (L.z0 + L.z1) / 2 } : { x: (L.x0 + L.x1) / 2, z: e ? L.z1 + 1 : L.z0 - 1 };
      const g = phys.terrain.height(c.x, c.z);
      if (phys.querySolids(box3(c.x - 0.35, g + 0.45, c.z - 0.35, c.x + 0.35, g + 1.9, c.z + 0.35)).length) out.push(`${at}: its ${e ? 'far' : 'near'} end is closed`);
    }
    const below = level.spawns.enemies.filter((en) => en.pos.x >= L.x0 && en.pos.x <= L.x1 && en.pos.z >= L.z0 && en.pos.z <= L.z1);
    if (!below.length) out.push(`${at}: nobody stands in it (a drop needs a target)`);
  }
  return out;
}

/**
 * Inside a grove its carved PATHS are concealed too (S3): sampling each path every 0.25 m inside the grove's ellipse
 * (85 % of its radii), outside its clearings, the longest stretch not inside a 'thicket' zone is ≤ 2.5 m. Needs the
 * grove data of a built valley (riverValley GROVES); other levels pass.
 */
export function grovePathProblems(level: Level): string[] {
  const out: string[] = [];
  const zones = level.zones.filter((z) => z.kind === 'thicket');
  const hidden = (x: number, z: number) => zones.some((zz) => x >= zz.box.min.x && x <= zz.box.max.x && z >= zz.box.min.z && z <= zz.box.max.z);
  for (const g of GROVES.get(level) ?? []) {
    const { cx, cz, rx, rz } = g.spec;
    for (const [pi, path] of g.paths.entries()) {
      let run = 0;
      let worst = 0;
      let at: [number, number] = [0, 0];
      for (let i = 0; i + 1 < path.length; i++) {
        const [ax, az] = path[i];
        const [bx, bz] = path[i + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
        for (let k = 0; k < n; k++) {
          const x = ax + ((bx - ax) * k) / n;
          const z = az + ((bz - az) * k) / n;
          const inside = ((x - cx) / (rx * 0.85)) ** 2 + ((z - cz) / (rz * 0.85)) ** 2 <= 1;
          const open = g.clearings.some((c) => c.r >= 1.5 && Math.hypot(x - c.x, z - c.z) <= c.r + 0.5);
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

/**
 * Archer lookouts (EnemySpawn.watch): ≤ ARCHER_WATCH.maxPoints points, each within maxRange (3D) of the archer's chest
 * with a clear line; in the valley every declared guarded vine is watched by its archer (a point within the watch
 * radius of the strand's foot).
 */
export function watchProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  for (const e of level.spawns.enemies) {
    if (!e.watch) continue;
    if (e.watch.length > ARCHER_WATCH.maxPoints) out.push(`enemy ${e.id}: ${e.watch.length} watch points (≤ ${ARCHER_WATCH.maxPoints})`);
    const chest = { x: e.pos.x, y: e.pos.y + ARCHER_WATCH.chest, z: e.pos.z };
    for (const w of e.watch) {
      const d = Math.hypot(w.x - chest.x, w.y - chest.y, w.z - chest.z);
      if (d > ARCHER_WATCH.maxRange) out.push(`enemy ${e.id}: watch point (${w.x.toFixed(1)}, ${w.y.toFixed(1)}, ${w.z.toFixed(1)}) ${d.toFixed(1)} m away (≤ ${ARCHER_WATCH.maxRange})`);
      else if (!phys.lineOfSight(chest, w)) out.push(`enemy ${e.id}: no clear line to its watch point (${w.x.toFixed(1)}, ${w.y.toFixed(1)}, ${w.z.toFixed(1)})`);
    }
  }
  if (level.name === VALLEY_NAME)
    for (const gv of GUARDED_VINES) {
      const a = level.spawns.enemies.find((e) => e.id === gv.archerId);
      if (!a?.watch?.some((w) => Math.hypot(w.x - gv.at.x, w.z - gv.at.z) <= ARCHER_WATCH.radius)) out.push(`guarded vine at (${gv.at.x}, ${gv.at.z}): archer ${gv.archerId} does not watch it`);
    }
  return out;
}
