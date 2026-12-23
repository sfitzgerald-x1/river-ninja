// validateLevel: human-readable problems with a Level; [] = valid. Rules: docs/mechanics/plan.md §6 + the world brief.
import { pursuitAuthoringErrors } from '../mechanics/phantom/phantom';
import { growthProblems } from './growthRules';
import { roninPostProblems } from '../mechanics/wanderer/placement';
import type { Fort, Level, River, Solid } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import { box3, boxContainsXZ, boxesOverlap } from '../core/math';
import { bodyBox, PhysicsWorld } from '../core/physics';
import { BAMBOO, BODY, DECOR_ROCK_MAX_H, DECOR_SIZE, ENVELOPE, FEET_LIFT, greatTrunk, stumpTrunk, RETURN_POSE_MIRROR, GROUNDED_TAGS, MIN_SINK, MIN_SOLID_GAP, TREE, TREE_KINDS, treeHeight, trunkClimbable, trunkHalfWidth, trunkRise } from './metrics';
import { bambooGroves, buildRiverValley, MAIN_ROUTE, ROOF_ROWS, routeLine, VALLEY_NAME, HOOK_SOLIDS, isThicketGrove, polyDist, valleySites } from './riverValley';
import { SITE_HEIGHT_TOLERANCE, siteAt, siteDistance, siteTouching, type LandformHook } from './sites';
import { roofProblems, type RoofRow } from './roofs';
import { densestWindow, GROVE_DATA } from './forest';
import { footprintGrade, terrainRangeExact } from './terrain';
import { DEEP_MIN, RiverIndex, WADE_MAX } from './water';
import { capExitProblems, drawnProblems, slideTopProblems } from './slideTop';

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
  /** Smallest squad (default 3; a level of boss guards and archer pairs may allow 2). */
  squadMin?: number;
  /** Smallest courtyard side (default 30 m: a shogun fort; the ascent's arenas are checked by their own rules). */
  minCourtyard?: number;
  /** Require a fort's courtyard to be walled all round (default true; the ascent's arenas are sealed by the relief). */
  enclosure?: boolean;
  /** Check the valley forts' gate rules (one ground opening, plugged exactly; default true). The ascent's arenas have an entry and an exit. */
  gateRules?: boolean;
  /** Tree trunks: 'valley' (default: sized and climbable by the valley's rules) or 'plain' (the ascent's: `plainTrunk`, never climbable). */
  trunks?: 'valley' | 'plain';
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

/** Two records of a kind with one number. A barred gate's is what a saved run knows it by, and of two with the same one only the last would count.
 *  A rule of its own: the finished journey, where the gates stand, never goes through the whole of `validateLevel`; its test asks this one. */
export function duplicateIds(level: Level): string[] {
  const out: string[] = [];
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
  uniq('barred gate', (level.barredGates ?? []).map((g) => g.id));
  return out;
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
  out.push(...duplicateIds(level));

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
  out.push(...treeProblems(level, phys, opts));
  out.push(...roofProblems(level, phys, undefined, opts.roofRows ?? (level.name === VALLEY_NAME ? ROOF_ROWS : [])));
  out.push(...thicketProblems(level, phys), ...bambooDensityProblems(level));
  // ground that slows (growthRules.ts): growths and dense thickets, no seam to run through, no top to jump
  out.push(...growthProblems(level));
  // the white assassins' pursuit (the boss coder's authoring rule for `ambush.pursue` / `pursuePath`, contract #406): every
  // ambush member of a pursuing group pursues, names the SAME pursuePath, and it resolves to exactly one path — else a report
  // (at run time such a group falls back to the leashed ambush)
  out.push(...pursuitAuthoringErrors(level).map((e) => `pursuit: ${e}`));
  // the ronin's posts (his coder's rule): out of clear line of every resume shrine, or 36 m from it, and inside the ground the level drew for him
  out.push(...roninPostProblems(level, phys));
  out.push(...rockDecorProblems(level, phys));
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
  const onGround = (what: string, p: Vec3, radius: number, clearance: number, returnPose = false) => {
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
    if (!returnPose) return 0;
    // A VALID RETURN POSE, by the motor's own predicates (RETURN_POSE, mirrored in metrics): the standing box inside the
    // bounds; support sampled at the centre and four corners at ± 0.9 × radius — on a solid the centre within 0.05 of
    // its top and every sample within 0.3, on terrain a normal y ≥ 0.8 and every sample within 0.5; the feet ≤ 0.4 over
    // the ground under the centre; the box inflated 0.5 m sideways and 0.1 m down touches no kill volume or deep water;
    // dry (feet > water + 0.02); feet strictly above bounds.min.y + 2. (The settle tolerance needs a physics step: the
    // POC's level-health tests cover it.)
    const R = RETURN_POSE_MIRROR;
    const f = R.footprint * R.radius;
    const from = p.y + R.maxLift + 0.05;
    const samples = [[0, 0], [f, f], [-f, f], [f, -f], [-f, -f]].map(([dx, dz]) => phys.groundHeight(p.x + dx, p.z + dz, from));
    const top = Math.max(...samples.map((q) => q.y));
    const onSolid = samples[0].solid !== null;
    const not = (why: string) => out.push(`${what} ${fmt(p)}: not a return pose — ${why}`);
    const box = box3(p.x - R.radius, p.y, p.z - R.radius, p.x + R.radius, p.y + R.height, p.z + R.radius);
    if (box.min.x < B.min.x || box.max.x > B.max.x || box.min.z < B.min.z || box.max.z > B.max.z || box.max.y > B.max.y) not('the standing box leaves the level bounds');
    if (onSolid && Math.abs(samples[0].y - top) > R.solidCentreTol) not(`on a solid, its centre is ${(top - samples[0].y).toFixed(2)} m under the support top (≤ ${R.solidCentreTol})`);
    const reach = onSolid ? R.supportReach : R.terrainSampleDrop;
    const drop = Math.max(...samples.map((q) => top - q.y));
    if (drop > reach + 1e-6) not(`a footprint sample is ${drop.toFixed(2)} m under the support top (≤ ${reach}: a step or an edge under the feet)`);
    if (!onSolid) {
      const deg = hf.slopeDeg(p.x, p.z);
      const ny = Math.cos((deg * Math.PI) / 180);
      if (ny < R.terrainNormalY - 1e-6) not(`stands on a ${deg.toFixed(0)}° slope (normal y ${ny.toFixed(2)} < ${R.terrainNormalY})`);
    }
    if (p.y - samples[0].y > R.maxLift + 1e-6) not(`the feet are ${(p.y - samples[0].y).toFixed(2)} m over the ground under the centre (≤ ${R.maxLift})`);
    const haz = box3(box.min.x - R.hazardMarginXZ, box.min.y - R.hazardMarginY, box.min.z - R.hazardMarginXZ, box.max.x + R.hazardMarginXZ, box.max.y, box.max.z + R.hazardMarginXZ);
    if (level.zones.some((z) => (z.kind === 'deepWater' || z.kind === 'killVolume') && boxesOverlap(z.box, haz))) not(`a hazard zone within ${R.hazardMarginXZ} m of the standing box`);
    const surf = surfaceAt(p.x, p.z);
    if (surf !== null && p.y <= surf + R.dryAbove) not(`not dry (water at ${surf.toFixed(2)}, feet ${p.y.toFixed(2)})`);
    if (!(p.y > B.min.y + R.killCutoffAbove)) not(`at or below the kill cutoff (bounds.min.y + ${R.killCutoffAbove})`);
    return 0;
  };
  // (e) no terrain feature smaller than a footprint: heightfield cells ≥ 0.5 m
  if (level.terrain.cellSize < 0.5) out.push(`terrain: cell size ${level.terrain.cellSize} m (≥ 0.5: no sub-footprint terrain features under a return pose)`);
  // the kill cutoff (bounds.min.y + 2) can never reach a floor: bounds.min.y lies ≥ 3 m under the lowest ground of the
  // level (every terrain cell — riverbeds and pools the player can wade included — and every solid's top)
  {
    let lowest = Infinity;
    for (const h of level.terrain.heights) lowest = Math.min(lowest, h);
    for (const sd of level.solids) lowest = Math.min(lowest, sd.box.max.y);
    if (B.min.y > lowest - RETURN_POSE_MIRROR.minBoundsBelowGround) out.push(`bounds: min.y ${B.min.y.toFixed(2)} is within ${RETURN_POSE_MIRROR.minBoundsBelowGround} m of the lowest ground (${lowest.toFixed(2)}) — the kill cutoff (bounds.min.y + 2) must lie well under every floor`);
  }
  onGround('player start', level.spawns.player, BODY.player.radius, ENVELOPE.standClearance, true);
  for (const c of level.checkpoints) onGround(`checkpoint ${c.id}`, c.pos, BODY.player.radius, ENVELOPE.standClearance, true);
  // debug starts (`Level.sections`, `?at=<id>`): standing poses like a checkpoint, unique ids, a finite yaw
  const sectionIds = new Set<string>();
  for (const sc of level.sections ?? []) {
    if (sectionIds.has(sc.id)) out.push(`section '${sc.id}': duplicate id`);
    sectionIds.add(sc.id);
    if (!Number.isFinite(sc.yaw)) out.push(`section '${sc.id}': non-finite yaw`);
    onGround(`section '${sc.id}'`, sc.pos, BODY.player.radius, ENVELOPE.standClearance, true);
  }

  // ------------------------------------------------------------------ slide-off caps (`Solid.slideTop`, #470)
  // No authored anchor stands on a flagged cap; a flagged cap is ≤ 1.5 m across or an allowlisted roof / dome piece (slideTop.ts)
  out.push(...slideTopProblems(level));
  out.push(...drawnProblems(level, (x, z) => phys.terrainHeight(x, z)));
  out.push(...capExitProblems(level, phys));

  // ------------------------------------------------------------------ slivers
  // No solid with a walkable top thinner than 0.12 m in either horizontal dimension (a sliver beside a wall can fool the
  // motor's standing test); flush vine strands are exempt. Walkable: open sky for 0.5 m over the top's centre.
  for (const s of level.solids) {
    if (s.tag === 'vine') continue;
    const w = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z);
    if (w >= 0.12 - 1e-9) continue;
    const cx = (s.box.min.x + s.box.max.x) / 2;
    const cz = (s.box.min.z + s.box.max.z) / 2;
    if (phys.isFree(box3(cx - w / 2 + 1e-3, s.box.max.y + 0.01, cz - w / 2 + 1e-3, cx + w / 2 - 1e-3, s.box.max.y + 0.5, cz + w / 2 - 1e-3)) && s.box.max.y > hf.height(cx, cz) + 0.05)
      out.push(`solid ${s.id}${s.tag ? ` (${s.tag})` : ''}: a ${w.toFixed(3)} m sliver with a walkable top (≥ 0.12 m, or no open top)`);
  }

  // ------------------------------------------------------------------ bodies vs seals and gates
  // Fort.seal boxes are solid from load (until that fort's boss falls) and Fort.gate closes on engagement: no body may
  // start inside one — the player start, every checkpoint, every enemy and boss spawn (and its patrol points), every
  // shrine bell spot. A gate overlapping an enemy of ITS OWN fort (a guard in its doorway) is allowed.
  {
    const bodies: { what: string; box: Box3; fortId?: number }[] = [];
    const add = (what: string, p: Vec3, radius: number, height: number, fortId?: number) => bodies.push({ what, box: box3(p.x - radius, p.y, p.z - radius, p.x + radius, p.y + height, p.z + radius), fortId });
    add('player start', level.spawns.player, BODY.player.radius, BODY.player.height);
    for (const c of level.checkpoints) add(`checkpoint ${c.id}`, c.pos, BODY.player.radius, BODY.player.height);
    for (const e of level.spawns.enemies) {
      const size = e.kind === 'shogun' ? BODY.shogun : BODY.ninja;
      add(`${e.kind} ${e.id}`, e.pos, size.radius, size.height, e.fortId);
      e.patrol?.forEach((q, i) => add(`${e.kind} ${e.id} patrol[${i}]`, q, size.radius, size.height, e.fortId));
    }
    for (const f of level.forts) if (f.shrine) add(`fort ${f.id} shrine bell`, f.shrine, BODY.player.radius, BODY.player.height);
    for (const f of level.forts) {
      (f.seal ?? []).forEach((sb, i) => {
        for (const bd of bodies) if (boxesOverlap(sb, bd.box)) out.push(`${bd.what}: inside fort ${f.id}'s seal ${i} (solid from load)`);
      });
      if (f.gate) for (const bd of bodies) if (boxesOverlap(f.gate, bd.box) && bd.fortId !== f.id) out.push(`${bd.what}: inside fort ${f.id}'s gate (it closes on engagement)`);
    }
  }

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
  const sqMin = opts.squadMin ?? 3;
  for (const [g, n] of groups) if (n < sqMin || n > 5) out.push(`ninja group ${g}: ${n} ninjas (squads are ${sqMin}–5)`);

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
    const cMin = opts.minCourtyard ?? 30;
    if (c.max.x - c.min.x < cMin || c.max.z - c.min.z < cMin) out.push(`fort ${f.id}: courtyard ${(c.max.x - c.min.x).toFixed(1)} × ${(c.max.z - c.min.z).toFixed(1)} m is smaller than ${cMin} × ${cMin}`);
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
    if (opts.enclosure !== false) out.push(...enclosureProblems(f, floorY, phys));
    if (boss && !(boxContainsXZ(c, boss.pos.x, boss.pos.z) && boss.pos.y >= c.min.y && boss.pos.y <= c.max.y)) out.push(`fort ${f.id}: shogun ${boss.id} stands outside the courtyard`);
    if (!f.entrances.length) out.push(`fort ${f.id}: no entrances`);
    if (opts.gateRules !== false) out.push(...gateProblems(f, floorY, phys, level));
    f.entrances.forEach((e, i) => {
      if (!sizeOk(e)) return out.push(`fort ${f.id}: entrance ${i} is empty`);
      const hit = phys.querySolids(e);
      if (hit.length) out.push(`fort ${f.id}: entrance ${i} is blocked by solid ${hit[0].id}${hit[0].tag ? ` (${hit[0].tag})` : ''}`);
      return 0;
    });
  }

  // ------------------------------------------------------------------ rivers
  out.push(...riverFallProblems(level));
  level.rivers.forEach((r, ri) => {
    if (r.points.length < 2) return out.push(`river ${ri}: needs ≥ 2 points`);
    if (r.widths.length !== r.points.length || r.surfaceY.length !== r.points.length) return out.push(`river ${ri}: points / widths / surfaceY lengths differ (${r.points.length}/${r.widths.length}/${r.surfaceY.length})`);
    // a waterfall (a near-vertical step: > 1 m of drop per m) is not checked, nor the first 2.5 m below it — the 2 m
    // terrain grid cannot hold the lip and the plunge in one cell
    const fall = (k: number) => k >= 0 && k < r.points.length - 1 && Math.abs(r.surfaceY[k] - r.surfaceY[k + 1]) > Math.hypot(r.points[k + 1].x - r.points[k].x, r.points[k + 1].y - r.points[k].y);
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2));
      for (let k = 0; k <= n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n;
        const z = a.y + ((b.y - a.y) * k) / n;
        if (!boxContainsXZ(B, x, z)) continue;
        if (fall(i) || (fall(i - 1) && Math.hypot(x - a.x, z - a.y) < 2.5) || (fall(i + 1) && Math.hypot(x - b.x, z - b.y) < 2.5)) continue;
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
    // route markers hang where the line needs them (banners on walls, flag lines over gaps): any finite height inside
    // the level's vertical bounds, no ground contact
    if ((d.kind as string) === 'routeMarker') {
      if (!Number.isFinite(d.pos.y) || d.pos.y < B.min.y || d.pos.y > B.max.y) out.push(`decor ${d.id} (routeMarker) ${fmt(d.pos)}: height outside level.bounds`);
      continue;
    }
    // a brazier's fire sits on its bronze stand, 0.885 × scale above the floor (World Art)
    if (d.kind === 'campfire' && d.tag === 'brazier') {
      const floor = phys.groundHeight(d.pos.x, d.pos.z, d.pos.y).y;
      if (Math.abs(d.pos.y - (floor + 0.885 * (d.scale ?? 1))) > 0.05) out.push(`decor ${d.id} (brazier) ${fmt(d.pos)}: must sit 0.885 × scale over the floor (${floor.toFixed(2)})`);
      continue;
    }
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
        else if (!wall.climbable) open = `solid ${wall.id} is not climbable`;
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
function treeProblems(level: Level, phys: PhysicsWorld, opts: ValidateOptions = {}): string[] {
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
  // bamboo is SOFT: drawn (decor) and hiding (thicket zones), never a solid
  for (const s of level.solids) if (s.material === 'bamboo') report(`solid ${s.id}: material bamboo — bamboo is decor only (it never blocks a body, a shot or a line of sight)`);
  // the slide band's slope forest (decor tagged 'slope…', the terrain coder's): no trunks — instead it stands only on
  // unwalkable ground (≥ 40°) and never inside a thicket zone
  const thicketZones = level.zones.filter((z) => z.kind === 'thicket');
  let slopeBad = 0;
  for (const d of level.decor) {
    if (!d.tag?.startsWith('slope')) continue;
    const deg = phys.terrain.slopeDeg(d.pos.x, d.pos.z);
    const inThicket = thicketZones.some((z) => d.pos.x >= z.box.min.x && d.pos.x <= z.box.max.x && d.pos.z >= z.box.min.z && d.pos.z <= z.box.max.z);
    if ((deg < 40 || inThicket) && slopeBad++ < 6) report(`slope decor ${d.id} (${d.kind}) at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}): ${inThicket ? 'inside a thicket zone' : `on ${deg.toFixed(0)}° ground (the slope forest stands on ≥ 40°)`}`);
  }
  for (const d of level.decor) {
    // (the undergrowth's scrub — a small autumn maple bush, tag 'shrub' — is no tree: no trunk)
    if (!TREE_KINDS.has(d.kind) || d.kind === 'bamboo' || d.tag?.startsWith('slope') || d.tag === 'shrub') continue;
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
    // a GREAT tree (decor tag 'great-tree'): its own thick trunk to its fork
    const plain = opts.trunks === 'plain' ? stumpTrunk(scale, d.seed, d.tag === 'great-tree') : null;
    const great = plain ?? (d.tag === 'great-tree' ? greatTrunk(scale) : null);
    const hw = great ? great.half : trunkHalfWidth(d.kind, scale);
    if (Math.abs((s.box.max.x - s.box.min.x) / 2 - hw) > 0.002 || Math.abs((s.box.max.z - s.box.min.z) / 2 - hw) > 0.002)
      report(`trunk ${s.id}: half-width ${((s.box.max.x - s.box.min.x) / 2).toFixed(3)} m, tree decor ${d.id} needs ${hw.toFixed(3)}`);
    if (s.shape !== 'cylinder') report(`trunk ${s.id}: a tree trunk is round (shape 'cylinder')`);
    if (s.material !== 'wood') report(`trunk ${s.id}: material ${s.material}, a ${d.kind} trunk is wood`);
    const mustClimb = plain ? false : great ? true : trunkClimbable(d.kind, scale);
    if (!!s.climbable !== mustClimb) report(`trunk ${s.id}: climbable ${!!s.climbable}, a ${treeHeight(d.kind, scale).toFixed(2)} m ${d.kind} must be ${mustClimb}`);
    const rise = great ? great.rise : trunkRise(d.kind, scale);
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
  for (const s of trunks) {
    const b = s.box;
    const others = phys.querySolids(box3(b.min.x - g + 1e-3, b.min.y, b.min.z - g + 1e-3, b.max.x + g - 1e-3, b.max.y + g, b.max.z + g - 1e-3)).filter((o) => o.id !== s.id && o.tag !== 'branch');
    for (const o of others) {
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
  const canes = level.decor.filter((d) => d.kind === 'bamboo' && !d.tag?.startsWith('slope')).map((d) => ({ x: d.pos.x, z: d.pos.z, r: trunkHalfWidth('bamboo', d.scale ?? 1) }));
  const area = (x0: number, z0: number, x1: number, z1: number) => Math.max(0, x1 - x0) * Math.max(0, z1 - z0);
  const legs = level.spawns.enemies.filter((e) => e.patrol && e.patrol.length > 1).map((e) => ({ id: e.id, line: [...e.patrol!, e.patrol![0]].map((p) => [p.x, p.z] as [number, number]) }));
  const valley = level.name === VALLEY_NAME;
  const route = valley ? routeLine(MAIN_ROUTE) : [];
  /** Distance from a polyline to a rectangle (0 when they touch), exact per segment. */
  const rectDist = (line: [number, number][], x0: number, z0: number, x1: number, z1: number) => {
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i];
      const [bx, bz] = line[i + 1];
      // quick reject: the segment's box is farther than the current best
      if (Math.max(Math.min(ax, bx) - x1, x0 - Math.max(ax, bx), Math.min(az, bz) - z1, z0 - Math.max(az, bz)) > Math.min(best, 3)) continue;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n;
        const z = az + ((bz - az) * k) / n;
        best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
      }
    }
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
    if (valley && rectDist(route, b.min.x, b.min.z, b.max.x, b.max.z) < 1.5 - 1e-6) out.push(`thicket ${z.id}: within 1.5 m of the main route`);
    const hit = phys.querySolids(box3(b.min.x, -1e5, b.min.z, b.max.x, 1e5, b.max.z))[0];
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
  // (the slide band's slope forest and the road verge's young canes are not grove canes: they hide nothing)
  for (const g of bambooGroves(level.decor.filter((d) => !d.tag?.startsWith('slope') && d.tag !== 'young' && d.tag !== 'young-cane'))) {
    if (!isThicketGrove(g)) continue;
    const at = `bamboo grove at (${((g.x0 + g.x1) / 2).toFixed(0)}, ${((g.z0 + g.z1) / 2).toFixed(0)}), ${(g.x1 - g.x0).toFixed(1)} × ${(g.z1 - g.z0).toFixed(1)} m`;
    const covered = g.canes.filter((c) => inZone(c.x, c.z)).length;
    if (covered < BAMBOO.zoneCover * g.canes.length) out.push(`${at}: thicket zones cover ${covered} of its ${g.canes.length} canes (needs ≥ ${BAMBOO.zoneCover * 100} %)`);
    const mine = canes.filter((c) => c.x >= g.x0 - 0.01 && c.x <= g.x1 + 0.01 && c.z >= g.z0 - 0.01 && c.z <= g.z1 + 0.01);
    const through = groveCorridors(mine, { x0: g.x0, z0: g.z0, x1: g.x1, z1: g.z1 });
    for (const axis of ['x', 'z'] as const) if (!through[axis]) out.push(`${at}: no ${BAMBOO.pathWidth} m corridor through it along ${axis}`);
  }
  if (valley) {
    const pads = valleySites().filter((st) => st.kind === 'pad' && st.name !== 'bench' && st.name !== 'terraces');
    let n = 0;
    for (const c of canes) {
      const st = pads.find((p) => siteDistance(p, c.x, c.z) <= c.r);
      if (st && n++ < 6) out.push(`bamboo cane at (${c.x.toFixed(2)}, ${c.z.toFixed(2)}) on the '${st.name}' pad`);
    }
  }
  return out;
}

/**
 * Bamboo density (BAMBOO; both levels) — a grove never LOOKS like a wall:
 *  - canes of different clumps (a clump = canes within clumpLink of each other) stand ≥ caneGap apart, clump centres
 *    ≥ spacing[0] apart;
 *  - clumps of 1–3 canes; ≤ maxDensity canes per m² over every window × window square at any position;
 *  - every carved footpath of a grove (the builder's GROVE_DATA) keeps a pathWidth cane-free corridor (no cane centre
 *    within pathWidth / 2 of its line);
 *  - every grove has a clearing ≥ 2 × clearingR[0] across with no cane in it.
 */
export function bambooDensityProblems(level: Level): string[] {
  const out: string[] = [];
  const canes = level.decor.filter((d) => d.kind === 'bamboo' && !d.tag?.startsWith('slope')).map((d) => ({ x: d.pos.x, z: d.pos.z, id: d.id }));
  if (!canes.length) return out;
  const B = BAMBOO;
  // clumps: single-link at clumpLink
  const parent = canes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const cellOf = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
  canes.forEach((c, i) => cellOf.set(key(c.x, c.z), [...(cellOf.get(key(c.x, c.z)) ?? []), i]));
  const near = (i: number, r: number): number[] => {
    const c = canes[i];
    const res: number[] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of cellOf.get(`${Math.floor(c.x / 2) + a},${Math.floor(c.z / 2) + b}`) ?? []) if (j !== i && Math.hypot(canes[j].x - c.x, canes[j].z - c.z) < r) res.push(j);
    return res;
  };
  for (let i = 0; i < canes.length; i++) for (const j of near(i, B.clumpLink + 1e-9)) parent[find(i)] = find(j);
  let bad = 0;
  const per = new Map<string, number>();
  /** At most four messages per rule. */
  const report = (m: string, rule: string) => {
    bad++;
    const n = per.get(rule) ?? 0;
    per.set(rule, n + 1);
    if (n < 4) out.push(m);
  };
  for (let i = 0; i < canes.length; i++)
    for (const j of near(i, B.caneGap - 1e-6)) if (j > i && find(i) !== find(j)) report(`bamboo canes ${canes[i].id} and ${canes[j].id} of two clumps: ${Math.hypot(canes[i].x - canes[j].x, canes[i].z - canes[j].z).toFixed(2)} m apart (≥ ${B.caneGap})`, 'gap');
  // clumps are 1–3 canes (canes linked within clumpLink, transitively)
  {
    const members = new Map<number, number[]>();
    canes.forEach((_, i) => members.set(find(i), [...(members.get(find(i)) ?? []), i]));
    for (const m of members.values())
      if (m.length > 3) {
        const cx = m.reduce((a, i) => a + canes[i].x, 0) / m.length;
        const cz = m.reduce((a, i) => a + canes[i].z, 0) / m.length;
        report(`bamboo clump of ${m.length} canes at (${cx.toFixed(2)}, ${cz.toFixed(2)}) (1–3 canes, linked within ${B.clumpLink} m)`, 'clump');
      }
  }
  const centres = new Map<number, { x: number; z: number; n: number }>();
  canes.forEach((c, i) => {
    const r = find(i);
    const m = centres.get(r) ?? { x: 0, z: 0, n: 0 };
    m.x += c.x;
    m.z += c.z;
    m.n++;
    centres.set(r, m);
  });
  const cs = [...centres.values()].map((m) => ({ x: m.x / m.n, z: m.z / m.n }));
  const ccell = new Map<string, number[]>();
  cs.forEach((c, i) => ccell.set(key(c.x, c.z), [...(ccell.get(key(c.x, c.z)) ?? []), i]));
  for (let i = 0; i < cs.length; i++)
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const j of ccell.get(`${Math.floor(cs[i].x / 2) + a},${Math.floor(cs[i].z / 2) + b}`) ?? [])
          if (j > i && Math.hypot(cs[j].x - cs[i].x, cs[j].z - cs[i].z) < B.spacing[0] - 1e-6) report(`bamboo clumps at (${cs[i].x.toFixed(2)}, ${cs[i].z.toFixed(2)}) and (${cs[j].x.toFixed(2)}, ${cs[j].z.toFixed(2)}): centres ${Math.hypot(cs[j].x - cs[i].x, cs[j].z - cs[i].z).toFixed(2)} m apart (≥ ${B.spacing[0]})`, 'centres');
  // density: the densest W × W square at ANY position (densestWindow: a cane on its min-x edge and one on its min-z edge)
  const W = B.window;
  const maxIn = Math.floor(B.maxDensity * W * W + 1e-9);
  const dw = densestWindow(canes, W);
  if (dw.n > maxIn) report(`bamboo: ${dw.n} canes in the ${W} × ${W} m square at (${dw.x.toFixed(3)}, ${dw.z.toFixed(3)}) (≤ ${maxIn}: ${B.maxDensity} per m²)`, 'density');
  // footpaths and clearings (the builder's grove data)
  for (const g of GROVE_DATA.get(level) ?? []) {
    const at = `grove '${g.spec.name ?? `${g.spec.cx}, ${g.spec.cz}`}'`;
    for (const [pi, path] of g.paths.entries())
      for (const c of canes) {
        if (Math.abs(c.x - g.spec.cx) > g.spec.rx + 4 || Math.abs(c.z - g.spec.cz) > g.spec.rz + 4) continue;
        const d = polyDist(path, c.x, c.z);
        if (d < B.pathWidth / 2 - 1e-6) report(`${at} path ${pi}: cane ${c.id} ${d.toFixed(2)} m from its line (a ${B.pathWidth} m cane-free corridor)`, 'path');
      }
    const open = g.clearings.filter((cl) => cl.r >= B.clearingR[0] - 1e-6 && !canes.some((c) => Math.hypot(c.x - cl.x, c.z - cl.z) < cl.r));
    if (!open.length) report(`${at}: no clearing ≥ ${2 * B.clearingR[0]} m across without canes`, 'clearing');
  }
  if (bad > out.length) out.push(`… ${bad - out.length} more bamboo density problems`);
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

/** Decor rocks have no collider: at most DECOR_ROCK_MAX_H tall (DECOR_SIZE.rock.h × scale; a path-edge stone's scale is
 *  its long DIAMETER in metres — the renderer's reading — and it is drawn as a low flat stone, ≤ PATH_EDGE_H_RATIO × its
 *  diameter tall) unless a solid stands there. */
const PATH_EDGE_H_RATIO = 0.6;
function rockDecorProblems(level: Level, phys: PhysicsWorld): string[] {
  const out: string[] = [];
  let n = 0;
  for (const d of level.decor) {
    if (d.kind !== 'rock') continue;
    const h = d.tag === 'path-edge' ? PATH_EDGE_H_RATIO * (d.scale ?? 1) : DECOR_SIZE.rock.h * (d.scale ?? 1);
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
 * THE RIVER NEVER FOLDS (a fall is its own record): every flowing reach descends — never rising downstream — at ≤ 10°
 * per segment (a steeper drop is a `Fall`, the reach split at its lip), and every height change between two reaches of
 * one course (joined by continuity, not by their order in `level.rivers`) is exactly one `Fall` whose lip / foot lie
 * within 0.5 m of the upper reach's end / the lower reach's start surface (and within their half widths + 1 m in plan).
 */
export function riverFallProblems(level: Level): string[] {
  const out: string[] = [];
  const reaches = level.rivers.filter((r) => r.flow > 0 && r.points.length >= 2 && r.surfaceY.length === r.points.length);
  const falls = level.falls ?? [];
  for (const [ri, r] of reaches.entries())
    for (let k = 1; k < r.points.length; k++) {
      const run = Math.hypot(r.points[k].x - r.points[k - 1].x, r.points[k].y - r.points[k - 1].y);
      const dy = r.surfaceY[k] - r.surfaceY[k - 1];
      const deg = (Math.atan2(Math.abs(dy), run) * 180) / Math.PI;
      if (dy > 1e-6) out.push(`river reach ${ri} segment ${k} at (${r.points[k].x.toFixed(1)}, ${r.points[k].y.toFixed(1)}): rises ${dy.toFixed(2)} m downstream`);
      else if (deg > 10 + 1e-6) out.push(`river reach ${ri} segment ${k} at (${r.points[k].x.toFixed(1)}, ${r.points[k].y.toFixed(1)}): drops at ${deg.toFixed(1)}° (≤ 10°: a steeper drop is a Fall, the reach split at its lip)`);
    }
  // COURSES: reaches join by continuity, never by their order in `level.rivers` (independent rivers may interleave). A
  // reach's end joins the next reach's start PLAINLY (within its half-width + 1 m in plan, < 0.5 m apart in height) or
  // through exactly one FALL (lip at the upper end, foot at the lower start, each within half-width + 1 m and 0.5 m).
  const end = (r: River) => ({ x: r.points[r.points.length - 1].x, z: r.points[r.points.length - 1].y, y: r.surfaceY[r.surfaceY.length - 1], hw: r.widths[r.widths.length - 1] / 2 });
  const start = (r: River) => ({ x: r.points[0].x, z: r.points[0].y, y: r.surfaceY[0], hw: r.widths[0] / 2 });
  const used = new Set<number>();
  for (const [i, ra] of reaches.entries()) {
    const ea = end(ra);
    let joined = false;
    let step: { j: number; dy: number } | null = null;
    for (const [j, rb] of reaches.entries()) {
      if (j === i) continue;
      const sb = start(rb);
      const d = Math.hypot(ea.x - sb.x, ea.z - sb.z);
      if (d <= ea.hw + 1 && Math.abs(ea.y - sb.y) < 0.5) {
        joined = true;
        continue;
      }
      const fs = falls
        .map((f, fi) => ({ f, fi }))
        .filter(({ f }) => Math.hypot(f.lip.x - ea.x, f.lip.z - ea.z) <= ea.hw + 1 && Math.abs(f.lip.y - ea.y) <= 0.5 && Math.hypot(f.foot.x - sb.x, f.foot.z - sb.z) <= sb.hw + 1 && Math.abs(f.foot.y - sb.y) <= 0.5);
      if (fs.length === 1) {
        joined = true;
        used.add(fs[0].fi);
      } else if (fs.length > 1) out.push(`river: reaches ${i} → ${j} at (${ea.x.toFixed(1)}, ${ea.z.toFixed(1)}): ${fs.length} falls join them (exactly one)`);
      else if (d <= ea.hw + 16 && ea.y - sb.y >= 0.5 && (!step || d < Math.hypot(ea.x - start(reaches[step.j]).x, ea.z - start(reaches[step.j]).z))) step = { j, dy: ea.y - sb.y };
    }
    if (!joined && step) out.push(`river: reaches ${i} → ${step.j} step ${step.dy.toFixed(1)} m at (${ea.x.toFixed(1)}, ${ea.z.toFixed(1)}) with 0 matching falls (exactly one)`);
  }
  for (const [fi, f] of falls.entries()) if (!used.has(fi)) out.push(`river: the fall at (${f.lip.x.toFixed(1)}, ${f.lip.z.toFixed(1)}) joins no two reaches (lip at an upper reach's end, foot at a lower reach's start)`);
  return out;
}
