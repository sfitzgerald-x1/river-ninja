// THE ASCENT relief (terrain coder): the base heightfield of the rising valley, built to the structures coder's layout
// table (src/world/ascent/layout.ts `ASCENT`), its water (river with falls, the mirror pond with its island), the solids
// that belong to the relief (cut walls, cascade and shore rocks), the foliage biome, and the analyses that prove it
// (pads, path grades, sight lines, the bypass flood fill, escapes). Pure data, deterministic, no Math.random.
//
// THE SHELVES. The profile stops (spawn, camp, arenas, pond, gate plaza, temple) are levels; between two consecutive
// levels whose heights differ by > 5 m the relief puts ceil(Δ / 12) SHEER BANDS (each Δ/n ≥ 7 m, packed into one 2 m
// grid cell) that run wall to wall across the valley. Each band is pinned to where the path crosses its mid height (or
// to the lower end of a close-quarters lane there: the lane becomes a cut) and to where the river crosses it (a fall).
// Only the path corridors cut through the bands: off the path the terrain between two arena shelves cannot be climbed.
import type { LegId, Level, River, Solid, TerrainData } from '../core/contract';
import { MAX_WALK_SLOPE_DEG } from '../core/contract';
import { box3, clamp, Rng, smoothstep, type Box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import type { AscentLayout, AscentPath, AscentStop, Rect } from './ascent/layout';
import { SPAWN_GATE } from './ascent/layout';
import { LevelBuilder } from './builder';
import { applyFallsHill, fallsHillRock, FALLS_HILL_ON } from './fallsHill';
import { applyRingGround, RING_GROUND_LAST, RING_GROUND_ON } from './ringGround';
import { applyEmpressDen, EMPRESS_DEN_FACES, EMPRESS_DEN_LAST, EMPRESS_DEN_ON } from './empressDen';
import { applyAutumnBank, AUTUMN_BANK_ON } from './autumnBank';
import { applyForkBank, FORK_BANK_ON } from './forkBank';
import { applyCoveRim, COVE_RIM_FACES, COVE_RIM_ON } from './coveRim';
import { type TreeKind } from './forest';
import { applySakuraBank, SAKURA_BANK_ON } from './sakuraBank';
import { applySakuraGround, SAKURA_GROUND_ON } from './sakuraGround';
import { applyCampfireGround, CAMPFIRE_GROUND_ON } from './campfireGround';
import { applyBanditMoat, BANDIT_MOAT_FACES, BANDIT_MOAT_ON } from './banditMoat';
import { applyBanditMoatWater } from './banditMoatWater';
import { applyKingRock, KING_ROCK_FACES, KING_ROCK_ON } from './kingRock';
import { applyWatchCrags, WATCH_CRAGS_FACES, WATCH_CRAGS_ON } from './watchCrags';
import { buriedShare, createLandforms, deferLateTerrain, deferRockDrop, runLateTerrain, escapeAnalysis, LANDFORM_INFO, ROCK_FACE_BURIED, loneTallRocks, roundRocks, siteField, type LandformOptions } from './landforms';
import { fbm, valueNoise } from './noise';
import type { LandformCtx, LandformHook, Site } from './sites';
import { siteTouching } from './sites';
import { rectXZ, TerrainComposer, type CarveSample } from './terrain';
import { curtainFrame, curtainTest, deepWaterBoxes, trimAtLips, RIVER_MAX_SLOPE, RiverIndex, WATER_MAX_DEPTH, withFalls, type Fall } from './water';

// ---------------------------------------------------------------------------------------------- tuning
/** A cliff band per this much height between two levels (ceil); each band ≥ MIN_BAND. */
const BAND_PER = 12;
/** Height differences up to this are ramps, not bands. */
const RAMP_MAX = 5;
/** Clear ground beside a path centre line beyond its half width (m): the path's own floor. */
/** The radius the corners of a stair cut's mouth are rounded with (and how far the seal stands into the cut). */
const FUNNEL_R = 6;
const PATH_SHOULDER = 2.2; // a cut's floor is ≥ 3 vertices wide: its middle column is standable and the footprint never rides the walls
/** Blend from a path's floor to the shelf: smooth when they nearly agree, a 30° side when the path is above (a causeway),
 *  a sheer wall when it is below (a cut). */
const PATH_BLEND = 6;
const PAD_BLEND = 6;
/** Bank height kept above the river surface along its course (where the river is not falling). */
const BANK = 1.1;
const BANK_REACH = 22;
const POND_SHORE = 0.6;
const POND_RIM = 3;

/** Open valley floor kept round every pad, path and the river (m) before the sides rise. */
const FLOOR_MARGIN = 26;
/** The journey's leg 2: the valley floor reaches this far (m) past its features (the pilot: a carved valley 35–60 m). */
const J_FLOOR_MARGIN = 8;
/** The landform pass leaves this much ground on both sides of a shelf step alone (no height change, no solid): a
 *  5.5 m tor + a double jump must not reach the top of a 7 m band. */
const SEAL_KEEP = 10;

// ---------------------------------------------------------------------------------------------- relief info
/** A step between two shelf groups: the upper rim of the lower group and the foot of the upper one (m). */
export interface Band {
  lo: number;
  hi: number;
  /** The height that splits features between the two groups. */
  at: number;
}

export interface ReliefInfo {
  layout: AscentLayout;
  /** Rock features declared AFTER the build, by a step on the finished level (the generator reads `reliefFeatures` while it shapes
   *  the ground, so a feature of its own list moves ground): the validators see them. */
  declared?: ReliefFeature[];
  /** On a STRETCHED journey (`stretch.ts`): a stretched z → the old z the record's own shapes are in (a strip's z → its cut
   *  row). The declared features are then queried in the stretched level's coordinates. */
  zOld?: (z: number) => number;
  /** Faces a post-stretch edit declares (the forest's ground: its spur, wall, ridge and tarn), in the stretched coordinates. */
  extraFeature?: (x: number, z: number) => boolean;
  /** Vertices `gradeWalk` brought down to a forest walk's grade (the far side of a line at its path's height, not its
   *  shelf's): the containment flood and the air caps count them as the far side all the same. */
  graded?: Uint8Array;
  /** Per forest walk: the metres of path that stay in the cut (within `GRADE.line1` of a containment line). */
  gradeCut?: Record<string, number>;
  bands: Band[];
  /** The levels (profile stops) south → north: z, y, id. */
  levels: { z: number; y: number; id: string }[];
  /** The shelf elevation (levels, ramps and bands, no side slopes) at x/z. */
  shelf(x: number, z: number): number;
  /** The shelf group at x/z (0 = the lowest). */
  shelfIndex(x: number, z: number): number;
  /** Distance (m) to the nearest step between shelf groups. */
  boundaryDistance(x: number, z: number): number;
  /** Valley floor edges (x) at z. */
  floorEdges(z: number): [number, number];
  /** Per vertex: distance to the nearest path's edge (centre distance − half width), on the composer grid. */
  pathD: Float32Array;
  /** Per vertex: the nearest path's height there. */
  pathY: Float32Array;
  /** Close-quarters cuts the relief carved (lane rect, axis, floor heights at its ends). */
  cuts: { name: string; lane: Rect; axis: 'x' | 'z'; y0: number; y1: number; top: number; /** cross-axis: wall from [0] to [1], lane, wall from [2] to [3] */ wall: [number, number, number, number] }[];
  /** Per vertex: distance (m) to the nearest containment line (an arena shelf's step up to the next shelf). */
  containD: Float32Array;
  /** The shelf groups of the arenas a containment line closes (all but the last arena). */
  arenaGroups: number[];
  /** The tight valley (1A), or null for a layout without one. */
  tight: TightValley | null;
  /** Where the walkable side slope ends (m beyond the floor edge) at z. */
  slopeEnd(z: number): number;
  /** Rectangles trees must leave clear (cut walls, rocks the relief places). */
  keepOut: Rect[];
  /** Leg 4's summit raised on this level (`applyTempleSummit`, after every relief pass): from then on `reliefFeatures`
   *  declares its faces for the validator — before it, no pass sees it (the solids keep main's ids). */
  summitRaised?: boolean;
  /** The valley's head (variant B) reshaped on this level (`applyValleyHead`): its edits, from then on declared. */
  /** The valley's edges over legs 1–3 (`applyValleyEdges`): its edited vertices, what it removed; its faces declared. */
  valleyEdges?: { edited: number[]; removed: { id: number; tag: string; at: [number, number, number] }[]; decor: number; structures: number[] };
  valleyHead?: { rects: Rect[]; edited: number[]; structures?: number[]; removed: { id: number; tag: string; at: [number, number, number] }[]; decorRemoved: Record<string, number> };
  /** The render-only far ground beyond the level's bounds (`Level.farTerrain`, the captain's field): `applyValleyHead`. */
  farTerrain?: TerrainData[];
  /** The forest loop's ground (`applyForestLoop`): its edited vertices, what it removed; its cut declared. */
  forestLoop?: { edited: number[]; removed: { id: number; tag: string; at: [number, number, number] }[]; decor: number; structures: number[] };
  /** The fortress's ground (`applyFortressGround`, step 1 of the Shogun's fortress, variant B r3.1): its edited vertices,
   *  what it removed; the east ward's west rock declared. */
  fortressGround?: { edited: number[]; removed: { id: number; tag: string; at: [number, number, number] }[]; decor: number; structures: number[]; openings: { id: number; tag: string; at: [number, number, number]; opening: string }[] };
  /** The water this relief made (`ascentWater`'s result): late passes cut its reaches and add falls in place. */
  water?: AscentWater;
  /** The valley behind the spawn's gate reshaped on this level (`applySpawnValley`): from then on declared. */
  spawnValley?: boolean;
  /** The ground at the Empress's back gate reshaped on this level (`applyEmpressGround`): from then on declared. */
  empressGroundCleared?: ReturnType<typeof clearEditedCells>;
  empressGround?: boolean;
  /** The tors (archer posts / perches): centre, flat top height, height above the nearest path, top width. */
  tors: { x: number; z: number; top: number; above: number; w: number; step: [number, number] }[];
  /** Opener lines' natural half (plan §11.11): a runnable face beside the path and the grab ledge it leads to. */
  openers: { group: number; name: string; path: string; face: { x0: number; z0: number; x1: number; z1: number; top: number; ground: number }; ledge: { x: number; z: number; top: number; w: number }; squad: [number, number]; aboveSquad: number }[];
  /** Rock work at the falls that close no arena. */
  fallWork: { x: number; z: number; drop: number; pieces: number; climb: boolean }[];
  grid: { originX: number; originZ: number; cellSize: number; cols: number; rows: number };
  /** Per vertex: 1 where `roughenCliffs` raised a crag or a buttress (± 1 cell): bare rock — no tree, no cane (a tree on a
   *  raised crag would be a perch the skyline cap never saw). Set by `ascentWater`. */
  cliffs?: Uint8Array;
}

const pl = (v: [number, number, number]) => ({ x: v[0], y: v[1], z: v[2] });

/** Distance from (x, z) to segment a–b and the parameter of the nearest point. */
/**
 * The air gap between two grid cells EDGE TO EDGE (the Opus reviewer: not centre to centre, which overstates a diagonal
 * gap by up to ≈ 1.4 m — the size of the 5 % margin): the centres' distance less each square cell's half-extent along
 * the line between them, cs · (|û_x| + |û_z|) / 2 apiece. Axis-aligned that is one cell; on a diagonal √2 cells.
 */
export function edgeGap(dr: number, dc: number, cs: number): number {
  const h = Math.hypot(dr, dc);
  if (h === 0) return 0;
  return Math.max(0, cs * (h - (Math.abs(dr) + Math.abs(dc)) / h));
}

function segNear(ax: number, az: number, bx: number, bz: number, x: number, z: number): { d: number; t: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
  const px = x - (ax + dx * t);
  const pz = z - (az + dz * t);
  return { d: Math.sqrt(px * px + pz * pz), t };
}

/**
 * CONTAINMENT_RIVER_PATCH — LOCAL, until the structures coder's layout v0.5 carries it (then delete): the water above a
 * fall on a containment line must stand ≥ 8.5 m over the arena shelf beside its plunge (else a chain lands in it, swims
 * up and walks out onto the next shelf). Surface heights by (x, z) of the layout's points; applied only when they match.
 */
export const CONTAINMENT_RIVER_PATCH: { x: number; z: number; y: number }[] = [
  { x: 72, z: 92, y: 34 },
  { x: 56, z: 66, y: 34 },
  { x: 52, z: 58, y: 34 },
  { x: 80, z: 165, y: 55.5 },
  { x: 76.4, z: 198.6, y: 55.7 },
];

/** The layout's river with every fall as a near-vertical step (points[at], then 1.5 m downstream at surfaceY − drop). */
// ─── JOURNEY LEGS (lead 2d5426b3, step 1) ────────────────────────────────────────────────────────────────────────
/** A journey leg's band of the map in z: leg n ends at the north edge of the n-th arena's pad (leg 1: the spawn to the
 *  Bandit King; leg 4: past the third arena to the level's north edge). */
export interface AscentLeg {
  leg: LegId;
  z0: number;
  z1: number;
}
/** How far (m) a per-leg pass reads and writes past its leg's band: every rule a pass enforces reaches ≤ 30 m. */
export const LEG_MARGIN = 32;

/** The legs of `layout`, south to north (they partition its bounds in z). */
export function ascentLegs(layout: AscentLayout): AscentLeg[] {
  const ends = layout.stops.filter((q) => q.boss && q.pad).map((q) => q.pad!.z1).sort((p, q) => p - q).slice(0, 3);
  const cuts = [layout.bounds.z0, ...ends, layout.bounds.z1];
  return cuts.slice(0, -1).map((z0, k) => ({ leg: k + 1, z0, z1: cuts[k + 1] }));
}

/** The leg a point at `z` belongs to. */
export function legOfZ(legs: readonly AscentLeg[], z: number): LegId {
  for (const L of legs) if (z <= L.z1) return L.leg;
  return legs[legs.length - 1].leg;
}

/** A leg's rectangle: the full width, its band in z grown by `margin` (clamped to the bounds). */
export function legRect(layout: AscentLayout, leg: LegId, margin = LEG_MARGIN): Rect {
  const L = ascentLegs(layout).find((q) => q.leg === leg)!;
  const B = layout.bounds;
  return { x0: B.x0, z0: Math.max(B.z0, L.z0 - margin), x1: B.x1, z1: Math.min(B.z1, L.z1 + margin) };
}

/** A leg's WRITE band: exactly the ground `legOfZ` gives the leg (its band in z, half-open at its south edge), the full
 *  width — per-leg passes write only here (set as the composer's clip) and read anything; the bands partition the map,
 *  so every vertex is written by one leg's pass. */
export function legBand(layout: AscentLayout, leg: LegId): Rect {
  const legs = ascentLegs(layout);
  const L = legs.find((q) => q.leg === leg)!;
  const B = layout.bounds;
  return { x0: -1e9, z0: L.leg === legs[0].leg ? -1e9 : L.z0 + 1e-6, x1: 1e9, z1: L.leg === legs[legs.length - 1].leg ? 1e9 : L.z1 + (B ? 0 : 0) };
}

/** A pass's seed for one leg: deterministic in (seed, leg, pass) and independent of every other leg. */
export function legSeed(seed: number, leg: LegId, pass: number): number {
  let h = (seed * 73856093) ^ (leg * 19349663) ^ (pass * 83492791);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) % 2147483647;
}

/** A leg's origin: how far north (dz) and up (dy) the leg — and so every leg after it — moves. */
export interface LegOrigin {
  dz: number;
  dy: number;
}

/**
 * THE LEG ORIGINS AS A PARAMETER OF THE RELIEF: the layout with leg n (and every leg north of it, cumulatively) moved
 * by `origins[n]` — every stop (centre, y, pad, annexes), path point, river point and surface, the pond and its island,
 * close-quarters lane, group and bell, classified by the leg it lies in on the ORIGINAL layout; the bounds grow north
 * by the total. The relief derives everything from the layout, so legs 3–4 lengthen later the same way without
 * touching leg 2. All zero (or empty): the layout unchanged (a deep copy).
 */
export function shiftLegs(layout: AscentLayout, origins: Partial<Record<LegId, LegOrigin>>): AscentLayout {
  const legs = ascentLegs(layout);
  const cum = new Map<LegId, LegOrigin>();
  let dz = 0;
  let dy = 0;
  for (const L of legs) {
    const o = origins[L.leg];
    dz += o?.dz ?? 0;
    dy += o?.dy ?? 0;
    cum.set(L.leg, { dz, dy });
  }
  const at = (z: number) => cum.get(legOfZ(legs, z))!;
  const rect = (r: Rect, o: LegOrigin): Rect => ({ x0: r.x0, z0: r.z0 + o.dz, x1: r.x1, z1: r.z1 + o.dz });
  const out: AscentLayout = structuredClone(layout);
  out.bounds = { ...layout.bounds, z1: layout.bounds.z1 + dz };
  out.stops = layout.stops.map((q) => {
    const o = at(q.pad ? (q.pad.z0 + q.pad.z1) / 2 : q.centre[1]);
    return { ...q, centre: [q.centre[0], q.centre[1] + o.dz], y: q.y + o.dy, ...(q.pad ? { pad: rect(q.pad, o) } : {}), ...(q.annex ? { annex: q.annex.map((r) => rect(r, o)) } : {}) };
  });
  out.paths = layout.paths.map((p) => ({ ...p, points: p.points.map(([x, y, z]) => {
    const o = at(z);
    return [x, y + o.dy, z + o.dz] as [number, number, number];
  }) }));
  out.river = { ...layout.river, points: layout.river.points.map(([x, y, z]) => {
    const o = at(z);
    return [x, y + o.dy, z + o.dz] as [number, number, number];
  }) };
  const po = at(layout.pond.centre[1]);
  out.pond = { ...layout.pond, centre: [layout.pond.centre[0], layout.pond.centre[1] + po.dz], surfaceY: layout.pond.surfaceY + po.dy, island: { ...layout.pond.island, centre: [layout.pond.island.centre[0], layout.pond.island.centre[1] + po.dz], topY: layout.pond.island.topY + po.dy } };
  out.closeQuarters = layout.closeQuarters.map((c) => ({ ...c, lane: rect(c.lane, at((c.lane.z0 + c.lane.z1) / 2)) }));
  out.groups = layout.groups.map((g) => ({ ...g, at: [g.at[0], g.at[1] + at(g.at[1]).dz] }));
  out.bells = layout.bells.map((bl) => ({ ...bl, at: [bl.at[0], bl.at[1] + at(bl.at[1]).dz] }));
  return out;
}

/** Stamp `leg` on everything the build emitted (decor, zones, rivers, falls, solids) by where it stands. */
export function stampLegs(level: Level, legs: readonly AscentLeg[], falls: readonly Fall[] = []): void {
  for (const d of level.decor) d.leg = legOfZ(legs, d.pos.z);
  // (a zone spanning more than one leg — the world's kill plane — belongs to none)
  for (const zn of level.zones) {
    const l0 = legOfZ(legs, zn.box.min.z);
    if (l0 === legOfZ(legs, zn.box.max.z)) zn.leg = l0;
  }
  for (const rv of level.rivers) rv.leg = legOfZ(legs, rv.points[0].y);
  for (const so of level.solids) so.leg = legOfZ(legs, (so.box.min.z + so.box.max.z) / 2);
  for (const f of falls) (f as Fall & { leg?: LegId }).leg = legOfZ(legs, f.lip.z);
}

export function layoutRiver(layout: AscentLayout): { points: { x: number; y: number; z: number }[]; fallAfter: Set<number> } {
  const src = layout.river.points.map(pl).map((p) => {
    const fix = CONTAINMENT_RIVER_PATCH.find((q) => Math.abs(q.x - p.x) < 0.05 && Math.abs(q.z - p.z) < 0.05);
    return fix && fix.y > p.y ? { ...p, y: fix.y } : p;
  });
  const falls = new Map(layout.river.falls.map((f) => [f.at, f.drop]));
  const out: { x: number; y: number; z: number }[] = [];
  const fallAfter = new Set<number>();
  src.forEach((p, i) => {
    out.push({ ...p });
    const drop = falls.get(i);
    if (drop && i + 1 < src.length && Math.hypot(src[i + 1].x - p.x, src[i + 1].z - p.z) <= 2.5) fallAfter.add(out.length - 1);
    else if (drop && i + 1 < src.length) {
      const q = src[i + 1];
      const l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      const t = Math.min(0.4, 1.5 / l);
      fallAfter.add(out.length - 1);
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y - drop, z: p.z + (q.z - p.z) * t });
    }
  });
  // never rising downstream
  for (let i = 1; i < out.length; i++) out[i].y = Math.min(out[i].y, out[i - 1].y);
  // every segment a gentle run (≤ RIVER_MAX_SLOPE − 0.5°) once the reach into a fall is cut short of its lip (by its
  // half-width + 0.3 m): a too-steep run is lowered at its upstream end (the spring: 66 → 65.4)
  const tan = Math.tan(((RIVER_MAX_SLOPE - 0.5) * Math.PI) / 180);
  const hw = layout.river.width / 2;
  for (let i = out.length - 2; i >= 0; i--) {
    if (fallAfter.has(i)) continue;
    let len = Math.hypot(out[i + 1].x - out[i].x, out[i + 1].z - out[i].z);
    if (fallAfter.has(i + 1)) len = Math.max(0.5, len - (hw + 0.3));
    out[i].y = Math.min(out[i].y, out[i + 1].y + tan * len);
  }
  return { points: out, fallAfter };
}

/** The sight lines to the hilltop the relief keeps open: eye (x, y, z) → target (x, y, z). */
export function sightTargets(layout: AscentLayout): { name: string; from: [number, number, number]; to: [number, number, number] }[] {
  const top = layout.stops.find((s) => s.kind === 'temple') ?? layout.stops[layout.stops.length - 1];
  const tp = top.pad ?? { x0: top.centre[0], z0: top.centre[1], x1: top.centre[0], z1: top.centre[1] };
  const to: [number, number, number] = [(tp.x0 + tp.x1) / 2, top.y + 8, (tp.z0 + tp.z1) / 2];
  const out: { name: string; from: [number, number, number]; to: [number, number, number] }[] = [];
  const spawn = layout.stops.find((s) => s.kind === 'spawn');
  if (spawn) {
    const a = spawn.annex?.[0] ?? spawn.pad;
    out.push({ name: 'spawn grove north edge', from: [spawn.centre[0], spawn.y + 1.7, a ? a.z1 : spawn.centre[1]], to });
  }
  const pond = layout.pond;
  out.push({ name: 'pond south shore', from: [pond.centre[0], pond.surfaceY + 1.7, pond.centre[1] - pond.rz - 2], to });
  return out;
}
function sightLines(layout: AscentLayout): [number, number, number, number][] {
  return sightTargets(layout).map((s) => [s.from[0], s.from[2], s.to[0], s.to[2]]);
}

/** The spawn stands on a RISE above the first arena's level (1A-2: an overlook over the bamboo): it is a hill of the
 *  lowest shelf (its group reaches up to it), never a level that would chain the shelves into one. Null otherwise. */
function spawnRise(layout: AscentLayout): { y: number; a1y: number } | null {
  const sp = layout.stops.find((q) => q.kind === 'spawn');
  const a1 = layout.stops.find((q) => q.boss && q.pad);
  if (!sp || !a1 || sp.y <= a1.y || sp.centre[1] >= a1.centre[1]) return null;
  return { y: sp.y, a1y: a1.y };
}

/** The river's width (m) at a course point: the valley's river south of the first arena (1A-2, 5 m), else the layout's.
 *  (No cache by the layout's identity: a layout edited in place between two builds must read its own values — Sol on #475.
 *  `hasTightValley` is `tightValley`'s own two null tests, by value: a few finds per call, no allocation.) */
export function riverWidthAt(layout: AscentLayout, z: number, x?: number): number {
  const a1 = layout.stops.find((q) => q.boss && q.pad);
  const v = hasTightValley(layout);
  const w = a1?.pad && v && z < a1.pad.z0 + 5 ? VALLEY_RIVER_W : layout.river.width;
  // (BESIDE THE GATE TOWERS — the fort's footings over the bank, FORT_BLUFF: the water's west edge held at
  // FORT_GATE_EDGE, clear of the towers' faces; the east edge where it was, the toll bridge's bearing dry)
  if (x !== undefined && layout.stops.some((q) => q.boss === 'banditKing') && z >= FORT_GATE_BANDS[0].z0 && z <= FORT_GATE_BANDS[1].z1) {
    // (the east edge held at FORT_GATE_EAST all along the gatehouse: the toll bridge's deck and bearing as before)
    let v = Math.min(w, 2 * (FORT_GATE_EAST - x));
    if (FORT_GATE_BANDS.some((g) => z >= g.z0 && z <= g.z1) && x > FORT_GATE_EDGE) v = Math.min(v, 2 * (x - FORT_GATE_EDGE));
    return Math.max(2, v);
  }
  // (leg 4's river on the journey: uneven banks — the width wanders 0.85…1.15 of its own over ≈ 25 m; the lead cd7d6861)
  if (z >= 570 && z <= 890 && layout.paths.some((p) => p.id === 'gorge-far')) return w * (0.85 + 0.3 * (valueNoise(z / 25, 3.7, 7717) * 0.5 + 0.5));
  return w;
}
/** The fort's gate towers stand to x 18: the river's west edge beside them (m), and the z band it holds over. */
const FORT_GATE_EDGE = 18.3;
const FORT_GATE_EAST = 25.5;
// (beside each gate tower — the passage between them keeps its water at the teeter bank's foot)
const FORT_GATE_BANDS = [
  { z0: -152.2, z1: -147.2 },
  { z0: -142.8, z1: -138.0 },
];
/** The valley river's width (1A-2) and its wading depth. */
export const VALLEY_RIVER_W = 5;
const VALLEY_RIVER_DEPTH = 0.55;
/** The Bandit King's wading reach beside the first arena (m). */
const WADING_DEPTH = 0.35;

/** The profile stops (levels), south → north. */
function levelsOf(layout: AscentLayout): { z: number; y: number; id: string }[] {
  const kinds = new Set(['spawn', 'camp', 'arena', 'pond', 'temple']);
  const rise = spawnRise(layout);
  return layout.stops
    .filter((s) => kinds.has(s.kind) || !!s.pad)
    .filter((s) => !(rise && s.kind === 'spawn'))
    // (a stop flagged noLevel — leg 3's ledge and terrace above A3's court — is no level of its own: it only widens the
    // shelf it stands on, so the bands and virtual levels beyond keep their heights)
    .filter((s) => !(s as { noLevel?: boolean }).noLevel)
    .map((s) => ({ z: s.pad ? (s.pad.z0 + s.pad.z1) / 2 : s.centre[1], y: s.y, id: s.id }))
    .sort((a, b) => a.z - b.z);
}

// ---------------------------------------------------------------------------------------------- the relief
/**
 * Shape the composer's heightfield into the ascent's base relief (before the landform pass and the water carve).
 * Returns what the later passes and the analyses need.
 */
export function ascentRelief(tc: TerrainComposer, layout: AscentLayout, rng: Rng): ReliefInfo {
  const seed = rng.int(1, 1 << 28);
  const levels = levelsOf(layout);
  const river = layoutRiver(layout).points;
  // every path as a polyline with heights, ordered south → north by its first point
  const paths = layout.paths.map((p) => ({ p, pts: p.points.map(pl) }));
  const pond = layout.pond;
  const inPond = (x: number, z: number, grow = 0) => ((x - pond.centre[0]) / (pond.rx + grow)) ** 2 + ((z - pond.centre[1]) / (pond.rz + grow)) ** 2 < 1;

  /** Distance (m) from the nearest path centre line. */
  const pathDist = (x: number, z: number): number => {
    let d = Infinity;
    for (const q of paths) for (let k = 0; k + 1 < q.pts.length; k++) d = Math.min(d, segNear(q.pts[k].x, q.pts[k].z, q.pts[k + 1].x, q.pts[k + 1].z, x, z).d);
    return d;
  };
  /** Height of the nearest path centre line point. */
  const pathYAt = (x: number, z: number): number => {
    let best = { d: Infinity, y: 0 };
    for (const q of paths)
      for (let k = 0; k + 1 < q.pts.length; k++) {
        const a = q.pts[k];
        const b = q.pts[k + 1];
        const s = segNear(a.x, a.z, b.x, b.z, x, z);
        if (s.d < best.d) best = { d: s.d, y: a.y + (b.y - a.y) * s.t };
      }
    return best.y;
  };
  // --- the valley floor: every feature's x extent per z, widened and smoothed
  const zs: number[] = [];
  for (let z = tc.originZ; z <= tc.maxZ + 1e-6; z += tc.cellSize) zs.push(z);
  const lo = new Float64Array(zs.length).fill(Infinity);
  const hi = new Float64Array(zs.length).fill(-Infinity);
  const zi = (z: number) => Math.round((z - tc.originZ) / tc.cellSize);
  const mark = (x0: number, x1: number, z0: number, z1: number) => {
    for (let r = Math.max(0, zi(z0)); r <= Math.min(zs.length - 1, zi(z1)); r++) {
      lo[r] = Math.min(lo[r], x0);
      hi[r] = Math.max(hi[r], x1);
    }
  };
  // THE JOURNEY'S LEG 2 (the pilot): a carved valley 35–60 m wide (≈ 90 m at the hamlet) — its features ± 8 m, not
  // the legacy ± 26 m; the hilltop sight lines (500 m off now) do not widen it
  const J = journeyOf(layout);
  const j2 = J ? journeyBand(layout) : null;
  const inJ = (z: number) => !!j2 && z > j2.z0 && z < j2.z1;
  const fm = (z: number) => (inJ(z) ? J_FLOOR_MARGIN : FLOOR_MARGIN);
  for (const s of layout.stops) {
    const p = s.pad ?? { x0: s.centre[0] - 6, z0: s.centre[1] - 6, x1: s.centre[0] + 6, z1: s.centre[1] + 6 };
    const m = fm((p.z0 + p.z1) / 2);
    mark(p.x0 - m, p.x1 + m, p.z0 - (inJ(p.z0) ? 4 : 10), p.z1 + (inJ(p.z1) ? 4 : 10));
  }
  for (const q of paths)
    for (let i = 0; i + 1 < q.pts.length; i++) {
      const a = q.pts[i];
      const b = q.pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2));
      for (let k = 0; k <= n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n;
        const z = a.z + ((b.z - a.z) * k) / n;
        mark(x - q.p.width / 2 - fm(z), x + q.p.width / 2 + fm(z), z - 2, z + 2);
      }
    }
  for (let i = 0; i + 1 < river.length; i++) {
    const a = river[i];
    const b = river[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2));
    for (let k = 0; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      const rw = riverWidthAt(layout, z, x) / 2;
      mark(x - rw - fm(z), x + rw + fm(z), z - 2, z + 2);
    }
  }
  mark(pond.centre[0] - pond.rx - 14, pond.centre[0] + pond.rx + 14, pond.centre[1] - pond.rz - 10, pond.centre[1] + pond.rz + 10);
  // the sight lines to the hilltop (from the spawn grove's north edge and from the pond) run over the valley floor
  for (const [fx, fz, tx, tz] of sightLines(layout)) {
    const n = Math.ceil(Math.hypot(tx - fx, tz - fz) / 2);
    for (let k = 0; k <= n; k++) {
      const x = fx + ((tx - fx) * k) / n;
      const z = fz + ((tz - fz) * k) / n;
      if (J && (inJ(z) || z > (j2?.z1 ?? Infinity))) continue;
      mark(x - 8, x + 8, z - 2, z + 2);
    }
  }
  // rows without features: nearest marked row
  for (let r = 0; r < zs.length; r++)
    if (!(lo[r] < Infinity)) {
      let a = r;
      let b = r;
      while (a >= 0 && !(lo[a] < Infinity)) a--;
      while (b < zs.length && !(lo[b] < Infinity)) b++;
      const j = a < 0 ? b : b >= zs.length ? a : r - a <= b - r ? a : b;
      if (j >= 0 && j < zs.length) {
        lo[r] = lo[j];
        hi[r] = hi[j];
      }
    }
  // a running max over ± 14 m, then a running mean over ± 10 m: a smooth valley, never narrower than its features
  const W = 7;
  const lo2 = lo.map((_, r) => Math.min(...Array.from({ length: 2 * W + 1 }, (_, k) => lo[clamp(r + k - W, 0, zs.length - 1)])));
  const hi2 = hi.map((_, r) => Math.max(...Array.from({ length: 2 * W + 1 }, (_, k) => hi[clamp(r + k - W, 0, zs.length - 1)])));
  const M = 5;
  const lo3 = lo2.map((_, r) => Array.from({ length: 2 * M + 1 }, (_, k) => lo2[clamp(r + k - M, 0, zs.length - 1)]).reduce((s, v) => s + v, 0) / (2 * M + 1));
  const hi3 = hi2.map((_, r) => Array.from({ length: 2 * M + 1 }, (_, k) => hi2[clamp(r + k - M, 0, zs.length - 1)]).reduce((s, v) => s + v, 0) / (2 * M + 1));
  // THE TIGHT VALLEY (1A): from the gate to the reveal the floor is the road's valley (12 → 42 m), blending into the
  // feature-wide valley over the 20 m past the reveal; behind the gate it closes (rock)
  const tv = tightValley(layout);
  if (tv)
    for (let r = 0; r < zs.length; r++) {
      const z = zs[r];
      if (z > tv.revealZ + 20) continue;
      const c = tv.cx(clamp(z, tv.gateZ, tv.revealZ));
      const w = z < tv.gateZ - 1.5 ? 0 : tv.width(clamp(z, tv.gateZ, tv.revealZ));
      // (the valley OPENS in the last 16 m before the reveal: at the bamboo's end the floor is already the open valley's —
      // the hillsides step back, and A1's margin lies on its own floor)
      const t = smoothstep(tv.revealZ - 16, tv.revealZ + 4, z);
      lo3[r] = (c - w / 2) * (1 - t) + lo3[r] * t;
      hi3[r] = (c + w / 2) * (1 - t) + hi3[r] * t;
    }
  const floorEdges = (z: number): [number, number] => {
    const f = clamp((z - tc.originZ) / tc.cellSize, 0, zs.length - 1.000001);
    const r = Math.floor(f);
    const t = f - r;
    return [lo3[r] * (1 - t) + lo3[r + 1] * t, hi3[r] * (1 - t) + hi3[r + 1] * t];
  };

  // --- SHELVES: the levels grouped by height (levels ≤ RAMP_MAX apart share a group; bigger steps get virtual levels
  // every ≤ BAND_PER m), every feature a seed of its group (pads, annexes, path pieces, river pieces, the pond); a vertex
  // belongs to the group of its nearest seed (per-group chamfer distance, wobbled away from the seeds: natural cliff
  // lines). A group spanning one level is flat at it; a group spanning a range takes its nearest seed's height (clamped,
  // smoothed). Where two groups meet the ground steps by their whole gap: the bands.
  const ys = [...new Set(levels.map((L) => L.y))].sort((p, q) => p - q);
  const all: number[] = [];
  for (let k = 0; k < ys.length; k++) {
    all.push(ys[k]);
    if (k + 1 < ys.length && ys[k + 1] - ys[k] > BAND_PER) {
      const n = Math.ceil((ys[k + 1] - ys[k]) / BAND_PER);
      for (let j = 1; j < n; j++) all.push(ys[k] + ((ys[k + 1] - ys[k]) * j) / n);
    }
  }
  const groups: { lo: number; hi: number }[] = [];
  for (const y of all) {
    const g = groups[groups.length - 1];
    if (g && y - g.hi <= RAMP_MAX) g.hi = y;
    else groups.push({ lo: y, hi: y });
  }
  {
    const rise = spawnRise(layout);
    const g0 = rise ? groups.find((g) => g.lo - 0.01 <= rise.a1y && rise.a1y <= g.hi + 0.01) : undefined;
    if (rise && g0) g0.hi = Math.max(g0.hi, rise.y);
    for (const st of layout.stops) {
      if (!(st as { noLevel?: boolean }).noLevel) continue;
      const below = groups.filter((g) => g.lo <= st.y + 1e-6).pop();
      if (below) below.hi = Math.max(below.hi, st.y);
    }
  }
  const thresholds = groups.slice(1).map((g, k) => (groups[k].hi + g.lo) / 2);
  const groupOf = (y: number) => thresholds.filter((t) => y >= t).length;
  const G = groups.length;
  const cols0 = tc.cols;
  const N = tc.heights.length;
  const cs0 = tc.cellSize;
  const vidx = (x: number, z: number) => clamp(Math.round((z - tc.originZ) / cs0), 0, tc.rows - 1) * cols0 + clamp(Math.round((x - tc.originX) / cs0), 0, cols0 - 1);
  const dist = Array.from({ length: G }, () => new Float32Array(N).fill(1e6));
  const srcY = Array.from({ length: G }, () => new Float32Array(N));
  /** CEIL grouping: the lowest group whose top is ≥ y − 0.3 (a climbing stair belongs to the shelf it climbs to). */
  const groupCeil = (y: number) => {
    for (let g = 0; g < groups.length; g++) if (groups[g].hi >= y - 0.3) return g;
    return groups.length - 1;
  };
  const seed1 = (x: number, z: number, y: number, ceil = false) => {
    const g = ceil ? groupCeil(y) : groupOf(y);
    const i = vidx(x, z);
    if (dist[g][i] > 0) {
      dist[g][i] = 0;
      srcY[g][i] = y;
    } else srcY[g][i] = Math.max(srcY[g][i], y);
  };
  const seedRect = (rc: Rect, y: number) => {
    for (let x = rc.x0; x <= rc.x1 + 1e-6; x += 1) for (let z = rc.z0; z <= rc.z1 + 1e-6; z += 1) seed1(x, z, y);
  };
  for (const s of layout.stops) {
    if (s.pad) seedRect(s.pad, s.y);
    for (const a of s.annex ?? []) seedRect(a, s.y);
  }
  for (const q of paths)
    for (let k = 0; k + 1 < q.pts.length; k++) {
      const a = q.pts[k];
      const b = q.pts[k + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
      for (let j = 0; j <= n; j++) {
        const x = a.x + ((b.x - a.x) * j) / n;
        const z = a.z + ((b.z - a.z) * j) / n;
        // paths seed with CEIL grouping: a stair climbing between two shelves belongs to the upper one, so the step line
        // falls at the stair's FOOT and the stair climbs in a cut as deep as the whole step at its mouth (a seal there
        // stands at the foot of an 8–11 m cut: nothing beside it is within a jump chain of the top)
        const y = a.y + ((b.y - a.y) * j) / n;
        if (inPond(x, z, -1)) continue;
        seed1(x, z, y, true);
        // a climbing leg above its foot shelf: its upper shelf is seeded in strips on both sides too (the cut's walls), so
        // the low shelf cannot wrap round the stair — the mouth is a clean line across the foot
        if (Math.abs(b.y - a.y) > 0.3 && groupCeil(y) > groupCeil(Math.min(a.y, b.y))) {
          const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          const nx = -(b.z - a.z) / L;
          const nz = (b.x - a.x) / L;
          const gy = groups[groupCeil(y)];
          for (const off of [q.p.width / 2 + 2.5, q.p.width / 2 + 5, q.p.width / 2 + 8])
            for (const sd of [-1, 1]) {
              const sx = x + nx * off * sd;
              const sz = z + nz * off * sd;
              if (!inPond(sx, sz, 1) && pathDist(sx, sz) > q.p.width / 2 + 1.5) seed1(sx, sz, gy.lo === gy.hi ? gy.lo : Math.max(gy.lo, y));
            }
        }
      }
    }
  for (let k = 0; k + 1 < river.length; k++) {
    const a = river[k];
    const b = river[k + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
    for (let j = 0; j <= n; j++) {
      const x = a.x + ((b.x - a.x) * j) / n;
      const z = a.z + ((b.z - a.z) * j) / n;
      if (!inPond(x, z, 2)) seed1(x, z, a.y + ((b.y - a.y) * j) / n + 0.5);
    }
  }
  const pondLevel = layout.stops.find((s) => s.kind === 'pond')?.y ?? pond.surfaceY + 1;
  // the pond and a 6 m shore ring round it (no shelf step comes nearer the water than that)
  for (let x = pond.centre[0] - pond.rx - 6; x <= pond.centre[0] + pond.rx + 6; x += 2)
    for (let z = pond.centre[1] - pond.rz - 6; z <= pond.centre[1] + pond.rz + 6; z += 2) if (inPond(x, z, 6) && pathDist(x, z) > 2.5) seed1(x, z, pondLevel);
  // close-quarters lanes off the pads become CUTS: their sides are seeded at the first level ≥ 4 m above the lane's
  // highest floor, so the band to that level runs across the lane's low end and the lane is walled by the upper shelf
  const padsAndAnnexes = layout.stops.flatMap((s) => [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])]);
  const laneOnPad = (L: Rect) => padsAndAnnexes.some((p) => L.x0 >= p.x0 - 1 && L.x1 <= p.x1 + 1 && L.z0 >= p.z0 - 1 && L.z1 <= p.z1 + 1);
  for (const cq of layout.closeQuarters) {
    const L = cq.lane;
    if (laneOnPad(L)) continue;
    if (cq.wallHeight >= 7) continue; // (a RAVINE's lanes raise their own rims after the labels: no shelf of their own)
    const top = Math.max(pathYAt(L.x0, L.z0), pathYAt(L.x1, L.z1));
    const up = groups.find((gr) => gr.lo >= top + 4);
    if (!up) continue;
    const W = 7;
    // the sides run on 18 m past the lane's high end (the stairs that climb out of it stay in the cut)
    const ext = 18;
    const hiEnd = cq.axis === 'z' ? pathYAt((L.x0 + L.x1) / 2, L.z1) >= pathYAt((L.x0 + L.x1) / 2, L.z0) : pathYAt(L.x1, (L.z0 + L.z1) / 2) >= pathYAt(L.x0, (L.z0 + L.z1) / 2);
    const a0 = (cq.axis === 'z' ? L.z0 : L.x0) - (hiEnd ? 0 : ext);
    const a1 = (cq.axis === 'z' ? L.z1 : L.x1) + (hiEnd ? ext : 0);
    const sides: Rect[] = cq.axis === 'z' ? [{ x0: L.x0 - W, z0: a0, x1: L.x0 - 1.5, z1: a1 }, { x0: L.x1 + 1.5, z0: a0, x1: L.x1 + W, z1: a1 }] : [{ x0: a0, z0: L.z0 - W, x1: a1, z1: L.z0 - 1.5 }, { x0: a0, z0: L.z1 + 1.5, x1: a1, z1: L.z1 + W }];
    for (const sd of sides) seedRect(sd, up.lo);
  }
  // chamfer (8 neighbours, two passes) per group, carrying the nearest seed's height
  const D1 = cs0;
  const D2 = cs0 * Math.SQRT2;
  for (let g = 0; g < G; g++) {
    const d = dist[g];
    const y = srcY[g];
    for (let i = 0; i < N; i++) {
      const c = i % cols0;
      let v = d[i];
      let h = y[i];
      if (c > 0 && d[i - 1] + D1 < v) (v = d[i - 1] + D1), (h = y[i - 1]);
      if (i >= cols0) {
        if (d[i - cols0] + D1 < v) (v = d[i - cols0] + D1), (h = y[i - cols0]);
        if (c > 0 && d[i - cols0 - 1] + D2 < v) (v = d[i - cols0 - 1] + D2), (h = y[i - cols0 - 1]);
        if (c < cols0 - 1 && d[i - cols0 + 1] + D2 < v) (v = d[i - cols0 + 1] + D2), (h = y[i - cols0 + 1]);
      }
      d[i] = v;
      y[i] = h;
    }
    for (let i = N - 1; i >= 0; i--) {
      const c = i % cols0;
      let v = d[i];
      let h = y[i];
      if (c < cols0 - 1 && d[i + 1] + D1 < v) (v = d[i + 1] + D1), (h = y[i + 1]);
      if (i + cols0 < N) {
        if (d[i + cols0] + D1 < v) (v = d[i + cols0] + D1), (h = y[i + cols0]);
        if (c < cols0 - 1 && d[i + cols0 + 1] + D2 < v) (v = d[i + cols0 + 1] + D2), (h = y[i + cols0 + 1]);
        if (c > 0 && d[i + cols0 - 1] + D2 < v) (v = d[i + cols0 - 1] + D2), (h = y[i + cols0 - 1]);
      }
      d[i] = v;
      y[i] = h;
    }
  }
  const label = new Int8Array(N);
  const shelfY = new Float64Array(N);
  for (let r = 0; r < tc.rows; r++)
    for (let c = 0; c < cols0; c++) {
      const i = r * cols0 + c;
      const x = tc.vx(c);
      const z = tc.vz(r);
      let best = Infinity;
      let g0 = 0;
      // the wobble (natural cliff lines) on the valley floor only: on the sides the steps run straight up the walls
      const [fxl, fxr] = floorEdges(z);
      const offSide = 1 - smoothstep(0, 12, Math.max(fxl - x, x - fxr));
      for (let g = 0; g < G; g++) {
        const dg = dist[g][i];
        if (dg >= 1e5 || dg - 4 >= best) continue;
        const v = dg + 4 * valueNoise(x / 21 + g * 7.3, z / 21, seed + 41 + g) * smoothstep(3, 12, dg) * offSide;
        if (v < best) {
          best = v;
          g0 = g;
        }
      }
      label[i] = g0;
      const gr = groups[g0];
      shelfY[i] = gr.lo === gr.hi ? gr.lo : clamp(srcY[g0][i], gr.lo, gr.hi);
    }
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('mesa', tc);
  // AN ARENA'S SHELF REACHES ONLY 4 m PAST ITS OWN FLOOR (the A2 "mesa": A2's shelf ran on north of its court and
  // annex up the whole west valley floor as a flat bare plain, the thousand gates' cut wall standing in it as a
  // free-standing block): beyond its floor in the climb's direction (north of its pads and annexes + 4 m), more than
  // 4 m from every seed of its group (its paths and pads) and 30 m from its river, an arena's shelf (above the lowest
  // arena's) gives way to the next shelf up — its escarpment then runs across the valley as one wall
  {
    const rp = layoutRiver(layout).points;
    const arenasL = layout.stops.filter((s) => s.boss && s.pad);
    for (const A of arenasL.slice(1, -1)) {
      const P = A.pad!;
      const ga = label[vidx((P.x0 + P.x1) / 2, (P.z0 + P.z1) / 2)];
      if (ga + 1 >= G) continue;
      const floorZ1 = Math.max(P.z1, ...(A.annex ?? []).map((q) => q.z1)) + 4;
      const up = groups[ga + 1];
      for (let r = 0; r < tc.rows; r++) {
        const z = tc.vz(r);
        if (z <= floorZ1) continue;
        for (let c = 0; c < cols0; c++) {
          const i = r * cols0 + c;
          if (label[i] !== ga || dist[ga][i] <= 4) continue;
          const x = tc.vx(c);
          if (rp.some((q) => Math.hypot(q.x - x, q.z - z) < 30)) continue;
          label[i] = ga + 1;
          shelfY[i] = up.lo;
        }
      }
    }
  }
  // the valley SIDES take the group of the floor edge at the same z (a step meets the wall and runs straight up it —
  // where the ribs cut every ledge; a lower group's wall must never stand beside a higher group's floor)
  for (let r = 0; r < tc.rows; r++) {
    const z = tc.vz(r);
    const [xl, xr] = floorEdges(z);
    const cl = clamp(Math.floor((xl - tc.originX) / cs0), 0, cols0 - 1);
    const cr = clamp(Math.ceil((xr - tc.originX) / cs0), 0, cols0 - 1);
    for (let c = 0; c < cl; c++) {
      label[r * cols0 + c] = label[r * cols0 + cl];
      shelfY[r * cols0 + c] = shelfY[r * cols0 + cl];
    }
    for (let c = cr + 1; c < cols0; c++) {
      label[r * cols0 + c] = label[r * cols0 + cr];
      shelfY[r * cols0 + c] = shelfY[r * cols0 + cr];
    }
  }
  const capped = new Uint8Array(N); // cells a sight line lowered: the cleanups after the caps keep them
  // slivers: a cell (not a seed) with ≤ 2 of its 8 neighbours in its own group takes their most common group (two
  // passes) — a 1–2 cell tongue of a lower shelf poking into a higher one is a slot nobody can stand in or leave
  for (let pass = 0; pass < 2; pass++) {
    const cnt = new Int32Array(G);
    for (let r = 1; r < tc.rows - 1; r++)
      for (let c = 1; c < cols0 - 1; c++) {
        const i = r * cols0 + c;
        const g0 = label[i];
        if (dist[g0][i] === 0 || capped[i]) continue;
        cnt.fill(0);
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dr || dc) cnt[label[i + dr * cols0 + dc]]++;
        if (cnt[g0] > 2) continue;
        let best = g0;
        for (let g = 0; g < G; g++) if (cnt[g] > cnt[best]) best = g;
        if (best === g0) continue;
        label[i] = best;
        const gr = groups[best];
        shelfY[i] = gr.lo === gr.hi ? gr.lo : clamp(srcY[best][i], gr.lo, gr.hi);
      }
  }
  // thin tongues (an opening): a cell stays in its group only within 4 m of a CORE cell of that group (its whole ± 4 m
  // square in the group, or a seed); thinner parts — 2–3 cell channels poking into a higher shelf, walled slots with a
  // dead end — take their most common neighbouring group
  {
    const core = new Uint8Array(N);
    for (let r = 0; r < tc.rows; r++)
      for (let c = 0; c < cols0; c++) {
        const i = r * cols0 + c;
        const g0 = label[i];
        if (dist[g0][i] === 0 || capped[i]) {
          core[i] = 1;
          continue;
        }
        let ok = true;
        for (let dr = -2; dr <= 2 && ok; dr++)
          for (let dc = -2; dc <= 2 && ok; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr >= 0 && rr < tc.rows && cc >= 0 && cc < cols0 && label[rr * cols0 + cc] !== g0) ok = false;
          }
        if (ok) core[i] = 1;
      }
    const relabel: [number, number][] = [];
    const cnt = new Int32Array(G);
    for (let r = 1; r < tc.rows - 1; r++)
      for (let c = 1; c < cols0 - 1; c++) {
        const i = r * cols0 + c;
        if (core[i]) continue;
        const g0 = label[i];
        let kept = false;
        for (let dr = -2; dr <= 2 && !kept; dr++)
          for (let dc = -2; dc <= 2 && !kept; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr >= 0 && rr < tc.rows && cc >= 0 && cc < cols0) {
              const j = rr * cols0 + cc;
              if (core[j] && label[j] === g0) kept = true;
            }
          }
        if (kept) continue;
        cnt.fill(0);
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dr || dc) cnt[label[i + dr * cols0 + dc]]++;
        let best = -1;
        for (let g = 0; g < G; g++) if (g !== g0 && (best < 0 || cnt[g] > cnt[best])) best = g;
        if (best >= 0 && cnt[best] > 0) relabel.push([i, best]);
      }
    for (const [i, gb] of relabel) {
      label[i] = gb;
      const gr = groups[gb];
      shelfY[i] = gr.lo === gr.hi ? gr.lo : clamp(srcY[gb][i], gr.lo, gr.hi);
    }
  }
  // the sight lines to the hilltop: under each line (± 10 m, off pads and paths) the shelf is capped at the highest
  // level ≥ 3 m below the line (only ever lowered: a stepped notch, never a ramp)
  const sightCaps = sightTargets(layout).map((st) => ({ st, L: Math.hypot(st.to[0] - st.from[0], st.to[2] - st.from[2]) }));
  const onPadOrPath = (x: number, z: number) =>
    padsAndAnnexes.some((p) => x >= p.x0 - 2 && x <= p.x1 + 2 && z >= p.z0 - 2 && z <= p.z1 + 2) || pathDist(x, z) < 4;
  for (const { st, L } of sightCaps) {
    const [fx, fy, fz] = st.from;
    const [tx, ty, tz] = st.to;
    // (the hilltop's own shelf — the court and its rock face — is the view's target, never notched)
    const gTop = label[vidx(tx, tz)];
    tc.forEachIn(rectXZ(Math.min(fx, tx) - 10, Math.min(fz, tz) - 10, Math.max(fx, tx) + 10, Math.max(fz, tz) + 10), (i, x, z) => {
      const sn = segNear(fx, fz, tx, tz, x, z);
      if (sn.d > 10 || sn.t * L > L - 26 || label[i] >= gTop) return;
      // the margin under the line grows from 0.5 m at the eye (it stands on that ground) to 3 m 50 m out
      const cap = fy + (ty - fy) * sn.t - Math.min(3, 0.5 + sn.t * L * 0.05);
      if (shelfY[i] <= cap || onPadOrPath(x, z)) return;
      let g2 = -1;
      for (let g = G - 1; g >= 0; g--)
        if (groups[g].lo <= cap) {
          g2 = g;
          break;
        }
      if (g2 < 0) return;
      label[i] = g2;
      capped[i] = 1;
      shelfY[i] = groups[g2].lo === groups[g2].hi ? groups[g2].lo : Math.min(cap, groups[g2].hi);
    });
  }
  // islands: a connected patch of a group holding none of that group's seeds (a pit or a mesa the wobble cut off) takes
  // its most common neighbouring group
  {
    const comp = new Int32Array(N).fill(-1);
    const stack: number[] = [];
    let nc = 0;
    for (let s0 = 0; s0 < N; s0++) {
      if (comp[s0] >= 0) continue;
      const g0 = label[s0];
      const cells: number[] = [];
      let seeded = false;
      comp[s0] = nc;
      stack.push(s0);
      const nb = new Map<number, number>();
      while (stack.length) {
        const i = stack.pop()!;
        cells.push(i);
        if (dist[g0][i] === 0 || capped[i]) seeded = true;
        const c = i % cols0;
        for (const j of [c > 0 ? i - 1 : -1, c < cols0 - 1 ? i + 1 : -1, i - cols0, i + cols0]) {
          if (j < 0 || j >= N) continue;
          if (label[j] !== g0) {
            nb.set(label[j], (nb.get(label[j]) ?? 0) + 1);
            continue;
          }
          if (comp[j] < 0) {
            comp[j] = nc;
            stack.push(j);
          }
        }
      }
      nc++;
      if (seeded || !nb.size) continue;
      let best = -1;
      let bc = -1;
      for (const [g, k] of nb) if (k > bc) (bc = k), (best = g);
      const gr = groups[best];
      for (const i of cells) {
        label[i] = best;
        shelfY[i] = gr.lo === gr.hi ? gr.lo : clamp(srcY[best][i], gr.lo, gr.hi);
      }
    }
  }
  // floor pits: a connected patch of FLOOR cells (≤ 2 m beyond the floor edge: the side ribs cut connections along the
  // valley sides) holding none of its group's seeds, whose floor neighbours are all of higher groups, is a walled pit —
  // it takes the lowest neighbouring group (raised)
  {
    const onFloor = new Uint8Array(N);
    for (let r = 0; r < tc.rows; r++) {
      const z = tc.vz(r);
      const [xl, xr] = floorEdges(z);
      for (let c = 0; c < cols0; c++) {
        const x = tc.vx(c);
        if (Math.max(xl - x, x - xr) <= 2) onFloor[r * cols0 + c] = 1;
      }
    }
    for (let pass = 0; pass < 3; pass++) {
      const comp = new Int32Array(N).fill(-1);
      let changed = false;
      let nc = 0;
      for (let s0 = 0; s0 < N; s0++) {
        if (comp[s0] >= 0 || !onFloor[s0]) continue;
        const g0 = label[s0];
        const cells: number[] = [];
        const stack = [s0];
        comp[s0] = nc;
        let seeded = false;
        let lowestNb = Infinity;
        let lowerNb = false;
        while (stack.length) {
          const i = stack.pop()!;
          cells.push(i);
          if (dist[g0][i] === 0 || capped[i]) seeded = true;
          const c = i % cols0;
          for (const j of [c > 0 ? i - 1 : -1, c < cols0 - 1 ? i + 1 : -1, i - cols0, i + cols0]) {
            if (j < 0 || j >= N || !onFloor[j]) continue;
            if (label[j] !== g0) {
              if (label[j] < g0) lowerNb = true;
              lowestNb = Math.min(lowestNb, label[j]);
              continue;
            }
            if (comp[j] < 0) {
              comp[j] = nc;
              stack.push(j);
            }
          }
        }
        nc++;
        if (seeded || lowerNb || !(lowestNb < Infinity)) continue;
        const gr = groups[lowestNb];
        for (const i of cells) {
          label[i] = lowestNb;
          shelfY[i] = gr.lo === gr.hi ? gr.lo : clamp(srcY[lowestNb][i], gr.lo, gr.hi);
        }
        changed = true;
      }
      if (!changed) break;
    }
  }
  const wallZone = new Uint8Array(N);
  // (the labels before the walls: a wall is re-imposed only where it is a cut INTO the upper shelf's mass — the ground
  // 6–8 m further out on its side is already that shelf — never where it would stand out in front of the escarpment
  // on the low shelf as a fin beside the stair; there the stair climbs on its own embanked ramp to the face, and the
  // cut — the seal at its foot — begins in the face: a gully worn into it, not a slot sawn into a block)
  const labelPre = label.slice();
  const labelAt = (x: number, z: number) => {
    const c = Math.round((x - tc.originX) / tc.cellSize);
    const r = Math.round((z - tc.originZ) / tc.cellSize);
    return c < 0 || r < 0 || c >= cols0 || r >= tc.rows ? -1 : labelPre[r * cols0 + c];
  };
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('cutwalls', tc);
  // CUT WALLS, re-imposed after every cleanup: beside each climbing leg (above its foot shelf) the band from its floor's
  // edge to 4 m beyond takes the leg's upper group (pads and annexes excepted) — a cut's wall can never erode away, and
  // nothing lies level with the cut floor beyond a seal
  for (const q of paths)
    for (let k = 0; k + 1 < q.pts.length; k++) {
      const a = q.pts[k];
      const b = q.pts[k + 1];
      if (Math.abs(b.y - a.y) <= 0.3) continue;
      const hw = q.p.width / 2;
      const lo = groupCeil(Math.min(a.y, b.y));
      const R2 = hw + PATH_SHOULDER + 4;
      tc.forEachIn(rectXZ(Math.min(a.x, b.x) - R2, Math.min(a.z, b.z) - R2, Math.max(a.x, b.x) + R2, Math.max(a.z, b.z) + R2), (i, x, z) => {
        const sn = segNear(a.x, a.z, b.x, b.z, x, z);
        const off = sn.d - hw;
        if (off <= PATH_SHOULDER || off > PATH_SHOULDER + 4 || sn.t <= 0 || sn.t >= 1) return;
        const y = a.y + (b.y - a.y) * sn.t;
        const g = groupCeil(y);
        if (g <= lo || label[i] >= g) return;
        if (padsAndAnnexes.some((p) => x >= p.x0 - 0.5 && x <= p.x1 + 0.5 && z >= p.z0 - 0.5 && z <= p.z1 + 0.5)) return;
        if (sn.d > 0.01) {
          const nx = (x - (a.x + (b.x - a.x) * sn.t)) / sn.d;
          const nz = (z - (a.z + (b.z - a.z) * sn.t)) / sn.d;
          if (labelAt(x + nx * 6, z + nz * 6) < g && labelAt(x + nx * 8, z + nz * 8) < g) return; // (a fin in front of the face)
        }
        if (pathDist(x, z) <= 1.6) return; // on another path's walking line
        wallZone[i] = 1; // (the path pass leaves it a wall: another leg's shoulder does not flatten it)
        label[i] = g;
        const gr = groups[g];
        shelfY[i] = gr.lo === gr.hi ? gr.lo : Math.max(gr.lo, Math.min(gr.hi, y));
      });
    }
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('funnel', tc);
  // THE CUT'S MOUTH IS A FUNNEL (the lead: "round the corner in plan with a ≥ 6 m radius … no peak at a cut's
  // corner"): where a climbing leg first rises out of its foot shelf (P), the upper shelf's corners either side of the
  // cut are rounded away with a quarter circle of radius FUNNEL_R tangent to the face and to the cut's wall — the
  // mouth is FUNNEL_R wider each side at the face, narrowing to the cut's own width FUNNEL_R up the path. The path's
  // own cells in that stretch join the foot shelf too, so the step crossing (and the seal at it) moves FUNNEL_R into
  // the cut, where its walls are whole. Only at the HARD LINES (an arena's exit): elsewhere a stair's mouth is carved
  // slope anyway.
  const arenaG0 = layout.stops
    .filter((s) => s.boss && s.pad)
    .slice(0, -1)
    .map((s) => label[vidx((s.pad!.x0 + s.pad!.x1) / 2, (s.pad!.z0 + s.pad!.z1) / 2)]);
  for (const q of paths) {
    let P: { x: number; z: number; dx: number; dz: number; lo: number } | null = null;
    for (let k = 0; k + 1 < q.pts.length && !P; k++) {
      const a = q.pts[k];
      const b = q.pts[k + 1];
      const lo = groupCeil(a.y);
      if (groupCeil(b.y) <= lo) continue;
      if (!arenaG0.some((ga) => lo <= ga && groupCeil(b.y) > ga)) continue;
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      if (L < 1e-6) continue;
      // (the point on the segment where the path's group first steps up)
      let u = 0;
      for (; u <= L; u += 0.25) if (groupCeil(a.y + ((b.y - a.y) * u) / L) > lo) break;
      P = { x: a.x + ((b.x - a.x) * u) / L, z: a.z + ((b.z - a.z) * u) / L, dx: (b.x - a.x) / L, dz: (b.z - a.z) / L, lo };
    }
    if (!P) continue;
    const { x: px, z: pz, dx, dz, lo } = P;
    const hw = q.p.width / 2 + PATH_SHOULDER;
    const span = hw + FUNNEL_R + 2;
    // (a side has a CORNER to round only where the face runs across in front of it: the ground 3–5 m in front of the
    // mouth, FUNNEL_R out to that side, is the foot shelf — and the mass behind is the upper shelf on the floor, not a
    // hillside or a higher terrace wrapping round the mouth)
    const [fl, fr] = floorEdges(pz);
    const cornerOn = (side: number) => {
      const ox = -dz * side * (hw + FUNNEL_R);
      const oz = dx * side * (hw + FUNNEL_R);
      const front = [3, 5].every((d) => labelAt(px + ox - dx * d, pz + oz - dz * d) <= lo);
      const bx = px + ox + dx * 3;
      const bz = pz + oz + dz * 3;
      // (and no pad or annex beside it: a terrace there is level with the funnel's floor — the A2 lesson)
      const nearPad = padsAndAnnexes.some((p) => Math.max(p.x0 - bx, 0, bx - p.x1) ** 2 + Math.max(p.z0 - bz, 0, bz - p.z1) ** 2 < (FUNNEL_R + 6) ** 2);
      return front && !nearPad && bx > fl + 2 && bx < fr - 2;
    };
    tc.forEachIn(rectXZ(px - span - FUNNEL_R, pz - span - FUNNEL_R, px + span + FUNNEL_R, pz + span + FUNNEL_R), (i, x, z) => {
      if (label[i] <= lo) return;
      // (on the valley floor only: never the hillsides beside it — the corner there is the hillside's own slope)
      // (a side whose floor edge lies within the funnel's reach + 8 m of the mouth has no corner: the hillside is its
      // wall there)
      const side = Math.sign((x - px) * -dz + (z - pz) * dx) || 1;
      if (!cornerOn(side)) return;
      const along = (x - px) * dx + (z - pz) * dz;
      if (along < -1 || along > FUNNEL_R) return;
      const lat = Math.abs((x - px) * -dz + (z - pz) * dx);
      const a1 = Math.max(0, along);
      const extra = FUNNEL_R - Math.sqrt(FUNNEL_R * FUNNEL_R - (FUNNEL_R - a1) * (FUNNEL_R - a1));
      if (lat > hw + extra) return;
      if (padsAndAnnexes.some((p) => x >= p.x0 - 0.5 && x <= p.x1 + 0.5 && z >= p.z0 - 0.5 && z <= p.z1 + 0.5)) return;
      wallZone[i] = 0;
      label[i] = lo;
      const gr = groups[lo];
      shelfY[i] = gr.lo === gr.hi ? gr.lo : clamp(shelfY[i], gr.lo, gr.hi);
    });
  }
  // smooth the ranged groups within their own label (two passes of a separable 9-tap box, same-label taps only)
  {
    const ranged = groups.map((gr) => gr.lo !== gr.hi);
    if (ranged.some(Boolean)) {
      const tmp = new Float64Array(N);
      for (let pass = 0; pass < 2; pass++) {
        for (let r = 0; r < tc.rows; r++)
          for (let c = 0; c < cols0; c++) {
            const i = r * cols0 + c;
            if (!ranged[label[i]]) {
              tmp[i] = shelfY[i];
              continue;
            }
            let sum = 0;
            let w = 0;
            for (let dc = -4; dc <= 4; dc++) {
              const cc = c + dc;
              if (cc < 0 || cc >= cols0 || label[i + dc] !== label[i]) continue;
              sum += shelfY[i + dc];
              w++;
            }
            tmp[i] = sum / w;
          }
        for (let r = 0; r < tc.rows; r++)
          for (let c = 0; c < cols0; c++) {
            const i = r * cols0 + c;
            if (!ranged[label[i]]) continue;
            let sum = 0;
            let w = 0;
            for (let dr = -4; dr <= 4; dr++) {
              const rr = r + dr;
              if (rr < 0 || rr >= tc.rows) continue;
              const j2 = i + dr * cols0;
              if (label[j2] !== label[i]) continue;
              sum += tmp[j2];
              w++;
            }
            shelfY[i] = sum / w;
          }
      }
    }
  }
  // distance (m) to the nearest boundary between groups
  const bdist = new Float32Array(N).fill(1e6);
  for (let i = 0; i < N; i++) {
    const c = i % cols0;
    for (const j of [c > 0 ? i - 1 : -1, c < cols0 - 1 ? i + 1 : -1, i - cols0, i + cols0]) if (j >= 0 && j < N && label[j] !== label[i]) bdist[i] = 0;
  }
  for (let i = 0; i < N; i++) {
    const c = i % cols0;
    let v = bdist[i];
    if (c > 0) v = Math.min(v, bdist[i - 1] + D1);
    if (i >= cols0) {
      v = Math.min(v, bdist[i - cols0] + D1);
      if (c > 0) v = Math.min(v, bdist[i - cols0 - 1] + D2);
      if (c < cols0 - 1) v = Math.min(v, bdist[i - cols0 + 1] + D2);
    }
    bdist[i] = v;
  }
  for (let i = N - 1; i >= 0; i--) {
    const c = i % cols0;
    let v = bdist[i];
    if (c < cols0 - 1) v = Math.min(v, bdist[i + 1] + D1);
    if (i + cols0 < N) {
      v = Math.min(v, bdist[i + cols0] + D1);
      if (c < cols0 - 1) v = Math.min(v, bdist[i + cols0 + 1] + D2);
      if (c > 0) v = Math.min(v, bdist[i + cols0 - 1] + D2);
    }
    bdist[i] = v;
  }
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('lines', tc);
  // CONTAINMENT LINES: the steps between each arena's shelf group (but the last arena's) and the groups above it
  const arenaGroups = layout.stops
    .filter((s) => s.boss && s.pad)
    .slice(0, -1)
    .map((s) => label[vidx((s.pad!.x0 + s.pad!.x1) / 2, (s.pad!.z0 + s.pad!.z1) / 2)]);
  const containsStep = (a: number, b: number) => arenaGroups.some((ga) => Math.min(a, b) <= ga && Math.max(a, b) > ga);
  const viewNear = viewAxisNear(layout);
  const containD = new Float32Array(N).fill(1e6);
  for (let i = 0; i < N; i++) {
    const c = i % cols0;
    for (const j of [c > 0 ? i - 1 : -1, c < cols0 - 1 ? i + 1 : -1, i - cols0, i + cols0]) if (j >= 0 && j < N && containsStep(label[i], label[j])) containD[i] = 0;
  }
  for (let i = 0; i < N; i++) {
    const c = i % cols0;
    let v = containD[i];
    if (c > 0) v = Math.min(v, containD[i - 1] + D1);
    if (i >= cols0) {
      v = Math.min(v, containD[i - cols0] + D1);
      if (c > 0) v = Math.min(v, containD[i - cols0 - 1] + D2);
      if (c < cols0 - 1) v = Math.min(v, containD[i - cols0 + 1] + D2);
    }
    containD[i] = v;
  }
  for (let i = N - 1; i >= 0; i--) {
    const c = i % cols0;
    let v = containD[i];
    if (c < cols0 - 1) v = Math.min(v, containD[i + 1] + D1);
    if (i + cols0 < N) {
      v = Math.min(v, containD[i + cols0] + D1);
      if (c < cols0 - 1) v = Math.min(v, containD[i + cols0 + 1] + D2);
      if (c > 0) v = Math.min(v, containD[i + cols0 - 1] + D2);
    }
    containD[i] = v;
  }
  const shelf = (x: number, z: number): number => shelfY[vidx(x, z)];
  const shelfIndex = (x: number, z: number): number => label[vidx(x, z)];
  const boundaryDistance = (x: number, z: number): number => bdist[vidx(x, z)];
  const bands: Band[] = thresholds.map((t, k) => ({ lo: groups[k].hi, hi: groups[k + 1].lo, at: t }));


  // --- zones (south → north): lower valley, pond shelf, upper slopes, the crown; weights blend over 30 m
  const zA = (levels.find((L) => groupOf(L.y) > 0)?.z ?? -1e9) - 20; // the first climb out of the lower valley
  const a2 = levels.find((L) => L.id === 'A2');
  const a3 = levels.find((L) => L.id === 'A3');
  const a4 = levels[levels.length - 1];
  const zB = a2 ? a2.z + 25 : 0; // above the lantern court: the upper slopes begin
  const zC = a4.z - 45; // the crown
  const zoneW = (z: number) => {
    const l = 1 - smoothstep(zA - 25, zA + 5, z);
    const t = smoothstep(zC - 15, zC + 15, z);
    const u = smoothstep(zB - 15, zB + 15, z) * (1 - t);
    const m = Math.max(0, 1 - l - u - t);
    return { l, m, u, t };
  };
  void a3;
  /** THE CARVED VALLEY SIDE (1A-2, the user: "a valley doesnt have these sheer cliffs with sharp edges"; the lead's three
   *  bands) at d m beyond the floor edge: (i) a concave TOE of talus and bank, 3.5 m of rise over 6.5 m (≤ 39°, walkable,
   *  curving out of the floor); (ii) the SLIDE BAND, 56–64° (noise; steeper than the motor's walk limit: he slides back
   *  down) for 26 m of rise (+ up to 8 m on the outside of a bend, ± 3 m of noise) — far beyond any jump chain from the
   *  toe; (iii) a ROUNDED CREST: the slope eases to level over 14 m, then the high country with a soft, noisy skyline.
   *  `bonus` adds rise (the outside of a bend). */
  const carved = (d: number, x: number, z: number, bonus = 0): number => {
    if (d <= 0) return 0;
    const T = CARVE.toeRise;
    const dT = CARVE.toeRun;
    if (d < dT) {
      // (the WEST TOE BY THE GATE stands 1.25 m lower — the review: the motor stood 13 m up it ≈ 10 m from the gate's
      // west wing, 0.4 m under the wing's top — rising to the full toe only over its last 2 m, into the slide band)
      const cut = tv && x < tv.cx(z) ? 1.25 * smoothstep(tv.gateZ + 1, tv.gateZ + 5, z) * (1 - smoothstep(tv.gateZ + 21, tv.gateZ + 25, z)) : 0;
      return (T - cut) * Math.pow(d / dT, 1.5) + cut * smoothstep(dT - 2, dT, d);
    }
    const th = (CARVE.slideDeg + CARVE.slideNoise * clamp(valueNoise(x / 23, z / 23, seed + 91), -1, 1)) * (Math.PI / 180);
    const tn = Math.tan(th);
    const R = CARVE.slideRise + bonus + 3 * clamp(valueNoise(x / 31, z / 31, seed + 93), -1, 1);
    const e = d - dT;
    const dS = R / tn;
    if (e < dS) return T + e * tn;
    const c = e - dS;
    const Lc = CARVE.crestRun;
    if (c < Lc) return T + R + tn * c - (tn / (2 * Lc)) * c * c;
    const over = c - Lc;
    return T + R + (tn * Lc) / 2 + 0.12 * over + 6 * fbm(x, z, seed + 95, 40, 3) * smoothstep(0, 12, over);
  };
  /** The valley wall e m beyond the walkable side slope's top (every leg; the lead's ruling: no sheer cliff on a valley
   *  side): the carved side's slide band (56–64°, 26 ± 3 m of rise) and its rounded crest — no toe (the side slope is
   *  the walkable part), no ledge, no face. */
  const wallUp = (e: number, x: number, z: number): number => (e <= 0 ? 0 : carved(e + CARVE.toeRun, x, z) - CARVE.toeRise);
  /** Rise bonus on the outside of the tight valley's bends (m): up to 8 m where the road turns at radius ≤ 25 m. */
  const bendBonus = (x: number, z: number): number => {
    if (!tv) return 0;
    const sd = x < tv.cx(z) ? -1 : 1;
    return 8 * clamp((-sd * tv.curve(z)) / 0.04, 0, 1);
  };
  /** The valley side at distance d (m) beyond the floor edge; `flat` (0…1) fades the walkable side slope out (near a
   *  containment line: the slope's top would be a launch point over the step) — the wall keeps its faces, lower. */
  const side = (d: number, z: number, x: number, flat = 0): number => {
    // the tight valley's walls: a cliff of VALLEY_WALL m straight from the floor's edge (then rock rising gently);
    // behind the gate everything is rock
    // the massif: a VALLEY_WALL cliff, then rock rising > 55° for 10 m to a high top (no ledge, nothing walkable in
    // reach of the floor); behind the gate the same rock
    // (its top is broken rock: ± 3 m of ridged relief, no flat to read as a plateau)
    const massif = (dd: number) => VALLEY_WALL + Math.min(1.6 * Math.max(dd, 0), 16) + 0.05 * Math.max(dd - 10, 0) + 4 * fbm(x, z, seed + 17, 14, 3) * smoothstep(10, 16, dd);
    // behind the gate: rock (the gate's declared feature: the gatehouse spans the throat, the rock closes behind it)
    // (+ 12 m: the spawn stands on a rise 10 m over the culvert's water the shelf behind the gate follows)
    if (tv && z < tv.gateZ - 1.5) return massif(d) + 12;
    if (d <= 0) return 0;
    // the tight valley's sides: carved hillsides (toe, slide band, rounded crest)
    // (toward the reveal the hillsides END: within 40 m of it their height is capped by a slope rising away from it at
    // the slide band's angle — the spur's end falls to the reveal's low band, never a face across the valley)
    // (the end's own pitch is 68°: where it meets the slide band the spur's crest still falls at > 53° — a ridge
    // between two planes is gentler than either)
    // (a SMOOTH minimum, 6 m: the spur's crest is rounded, never a knife between the two planes)
    // (and it falls only as far as the ground north of the reveal there: the open valley's floor where the bamboo ends,
    // its own side further out — no dip, no ridge where the two meet)
    if (tv && z <= tv.revealZ) {
      const zn = tv.revealZ + 2;
      const [nl, nr] = floorEdges(zn);
      const north = sideOpen(Math.max(nl - x, x - nr), zn, x, flat);
      return smin(carved(d, x, z, bendBonus(x, z)), north + Math.tan((CARVE.endDeg * Math.PI) / 180) * (tv.revealZ - z), 6);
    }
    // THE REVEAL: for VALLEY_OPEN m past the sides' end the valley opens (low ground ≤ 3 m over the floor right across);
    // the hillsides' ends round down into it as spurs at the slide band's angle (no end face)
    if (tv && z <= tv.revealZ + VALLEY_OPEN + 60) {
      // (north of the reveal the open valley's own floor and sides, as they are: the tight valley's hillsides fell to them)
      return sideOpen(d, z, x, flat);
    }
    return sideOpen(d, z, x, flat);
  };
  const sideOpen = (d: number, z: number, x: number, flat = 0): number => {
    if (d <= 0) return 0;
    const w = zoneW(z);
    const k = 1 - flat;
    const jit = 0.6 * valueNoise(x / 7, z / 7, seed + 7);
    // lower valley: rice-terrace steps (1.25 m every 6 m, walkable risers), then the rock wall
    const lower = d < 36 ? k * (1.25 * Math.floor(d / 6 + jit * 0.3) + 0.04 * d) : k * (1.25 * 6 + 1.44) + wallUp(d - 36, x, z);
    // pond shelf: low rock shores rising gently, then the wall
    const mid = d < 16 ? k * 0.36 * d : k * 5.8 + wallUp(d - 16, x, z);
    // upper valley: steep cedar slopes (≈ 37°), then a rock band
    const up = d < 18 ? k * 0.75 * d : k * 13.5 + wallUp(d - 18, x, z);
    // the crown: the hilltop FALLS AWAY round the temple in four terraces (1.2 m down every 6 m: walkable risers, a
    // terraced forecourt for the structures coder's trees and lanterns, open views — no pit), then the rock rises
    const top = d < 24 ? -k * 1.2 * Math.min(4, Math.floor(d / 6 + jit * 0.2)) : -k * 4.8 + wallUp(d - 24, x, z);
    return w.l * lower + w.m * mid + w.u * up + w.t * top;
  };
  /** Where the walkable side slope ends (m beyond the floor edge) at z: the wall's first face starts there. */
  const slopeEnd = (z: number) => {
    const w = zoneW(z);
    return w.l * 36 + w.m * 16 + w.u * 18 + w.t * 24;
  };
  const B = layout.bounds;
  const rim = (x: number, z: number) => {
    const e = Math.min(x - B.x0, B.x1 - x, z - B.z0, B.z1 - z);
    // (in the reveal's open band the edge is one sheer vertex column: a walkable crest along the edge there would join
    // the high country to the tight valley's massif)
    if (tv && z > tv.revealZ && z <= tv.revealZ + VALLEY_OPEN) return e < 1 ? 30 : 0;
    return 30 * (1 - smoothstep(0, 8, e));
  };

  // --- per vertex: the shelf + sides + noise
  const H = tc.heights;
  const cols = tc.cols;
  const offPath = new Float64Array(H.length);
  for (let r = 0; r < tc.rows; r++) {
    const z = tc.vz(r);
    const [xl, xr] = floorEdges(z);
    for (let c = 0; c < cols; c++) {
      const x = tc.vx(c);
      const d = Math.max(xl - x, x - xr);
      let h = shelfY[r * cols + c] + side(d, z, x, 1 - smoothstep(CONTAIN.reachH, CONTAIN.reachH + 10, containD[r * cols + c])) + rim(x, z);
      // relief noise: low on the floor, more on the sides
      // (no noise within 20 m of a containment line: the step's 8 m is measured from the ground beside it)
      // (no noise near the spawn's view axis either: the lane is a smooth, gentle dip, nothing undulates into the frame)
      const va = viewNear(x, z);
      h += (0.35 * fbm(x, z, seed + 11, 28, 3) + (d > 0 ? 1.4 * fbm(x, z, seed + 13, 36, 3) * smoothstep(0, 10, d) : 0)) * smoothstep(CONTAIN.reachH, 20, containD[r * cols + c]) * smoothstep(VIEW_LANE, VIEW_LANE + 10, va.d);
      offPath[r * cols + c] = h;
      H[r * cols + c] = h;
    }
  }

  // (no RIBS any more — the lead's ruling: no blades of rock. Where a shelf step runs up a valley side the step is
  // carved into the side's slope by `carveSteps` after the water; the containment margin comes from the step itself.)
  void bdist;

  // --- the river's banks: never below its surface + BANK along the course, except where it falls (a gorge there)
  const rs = river;
  tc.forEachIn(rectXZ(tc.originX, tc.originZ, tc.maxX, tc.maxZ), (i, x, z) => {
    let best = { d: Infinity, y: 0, steep: false };
    for (let k = 0; k + 1 < rs.length; k++) {
      const a = rs[k];
      const b = rs[k + 1];
      if (x < Math.min(a.x, b.x) - BANK_REACH - 8 || x > Math.max(a.x, b.x) + BANK_REACH + 8 || z < Math.min(a.z, b.z) - BANK_REACH - 8 || z > Math.max(a.z, b.z) + BANK_REACH + 8) continue;
      const s = segNear(a.x, a.z, b.x, b.z, x, z);
      if (s.d < best.d) {
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        best = { d: s.d, y: a.y + (b.y - a.y) * s.t, steep: Math.abs(a.y - b.y) / l > 0.25 };
      }
    }
    if (!(best.d < Infinity) || best.steep) return;
    if (groupOf(best.y + 0.5) !== label[i]) return; // never ramp a bank up across a shelf step
    const hw = layout.river.width / 2;
    const floor = best.y + BANK + 0.03 * Math.max(0, best.d - hw);
    const w = 1 - smoothstep(hw + 4, hw + BANK_REACH, best.d);
    if (H[i] < floor) H[i] += (floor - H[i]) * w;
  });

  // --- pads and annexes: flat at y inside, blended outside (before the paths: a stair that climbs across a pad wins)
  for (const s of layout.stops)
    for (const p of [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])]) {
      // flat inside; the blend outside only over ground of the pad's own shelf group (a higher shelf keeps its step
      // right at the pad's edge — an arena's walls stand on its edge with the step behind them)
      const gp = groupOf(s.y);
      tc.forEachIn(rectXZ(p.x0 - PAD_BLEND, p.z0 - PAD_BLEND, p.x1 + PAD_BLEND, p.z1 + PAD_BLEND), (i, x, z) => {
        const ox = x < p.x0 ? p.x0 - x : x > p.x1 ? x - p.x1 : 0;
        const oz = z < p.z0 ? p.z0 - z : z > p.z1 ? z - p.z1 : 0;
        if (ox === 0 && oz === 0) {
          H[i] = s.y;
          return;
        }
        if (label[i] !== gp) return;
        const t = Math.hypot(ox, oz) / PAD_BLEND;
        if (t >= 1) return;
        H[i] = s.y + (H[i] - s.y) * smoothstep(0, 1, t);
      });
    }

  // --- paths: their floor, and the blend to the shelf (smooth, a causeway side or a cut wall)
  const pathD = new Float32Array(H.length).fill(1e6);
  const pathY = new Float32Array(H.length);
  for (const q of paths) {
    const hwp = q.p.width / 2;
    for (let k = 0; k + 1 < q.pts.length; k++) {
      const a = q.pts[k];
      const b = q.pts[k + 1];
      const R2 = hwp + 32; // (the field reaches 32 m: tors look for spots up to 30 m off a path)
      tc.forEachIn(rectXZ(Math.min(a.x, b.x) - R2, Math.min(a.z, b.z) - R2, Math.max(a.x, b.x) + R2, Math.max(a.z, b.z) + R2), (i, x, z) => {
        const s = segNear(a.x, a.z, b.x, b.z, x, z);
        const d = s.d - hwp;
        if (d < pathD[i]) {
          pathD[i] = d;
          pathY[i] = a.y + (b.y - a.y) * s.t;
        }
      });
    }
  }
  for (let i = 0; i < H.length; i++) {
    const d = pathD[i];
    if (d > PATH_SHOULDER + 12) continue;
    const c = i % cols;
    const x = tc.vx(c);
    const z = tc.vz((i - c) / cols);
    if (inPond(x, z, -0.5)) continue; // the bridge and the stones stand in the pond: the basin is carved later
    const P = pathY[i];
    const E = H[i];
    if (wallZone[i] && d > 0.3) continue; // a climbing leg's cut wall: no other leg's shoulder flattens it
    if (d <= PATH_SHOULDER) {
      H[i] = P;
      continue;
    }
    const diff = E - P;
    if (diff < -1.5) {
      // a causeway: a 38° embankment (≤ 7 m wide, inside the path corridor) down to the shelf — a way back up onto the
      // path from the ground beside it (a sheer side would wall off wedges between the path and a band)
      const out = d - PATH_SHOULDER;
      if (out <= 7) H[i] = Math.max(E, P - out * 0.78);
      continue;
    }
    const blend = diff > 1.5 ? 0 : PATH_BLEND;
    if (blend <= 0) continue; // a cut: the shelf stands sheer beside the path
    const t = (d - PATH_SHOULDER) / blend;
    if (t >= 1) continue;
    H[i] = P + (E - P) * smoothstep(0, 1, t);
  }


  // --- pads exact again (the path blends may have touched their edges), except under a path at another height
  for (const s of layout.stops)
    for (const p of [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])])
      tc.forEachIn(rectXZ(p.x0, p.z0, p.x1, p.z1), (i) => {
        if (pathD[i] <= PATH_SHOULDER && Math.abs(pathY[i] - s.y) > 0.2) return;
        H[i] = s.y;
      });

  // --- the pond basin's shore: everything within the shore ring stands at least POND_SHORE above the surface
  tc.forEachIn(rectXZ(pond.centre[0] - pond.rx - 12, pond.centre[1] - pond.rz - 12, pond.centre[0] + pond.rx + 12, pond.centre[1] + pond.rz + 12), (i, x, z) => {
    const q = Math.hypot((x - pond.centre[0]) / pond.rx, (z - pond.centre[1]) / pond.rz);
    const edge = (q - 1) * Math.min(pond.rx, pond.rz); // ≈ m outside the water's edge
    if (edge > 10 || pathD[i] <= PATH_SHOULDER + 1 || label[i] !== groupOf(pondLevel)) return; // never across a shelf step
    const floor = pond.surfaceY + POND_SHORE + Math.max(0, edge) * 0.05;
    if (H[i] < floor) H[i] += (floor - H[i]) * (1 - smoothstep(4, 10, edge));
  });

  // --- CUTS: close-quarters lanes off the pads (the shelf beside them stands sheer: the relief seeded it higher), and
  // one FREE slot cut on open shelf ground off the path. The lane floor (and the vertex row under each wall) is lowered;
  // the walls (ascentReliefSolids) reach from the lane edge out to the next vertex row, which stays at the rim.
  const cuts: ReliefInfo['cuts'] = [];
  const ox = tc.originX;
  const oz = tc.originZ;
  const cs = tc.cellSize;
  const carveCut = (name: string, L: Rect, axis: 'x' | 'z', y0: number, y1: number, ramp: number, floorAt?: (u: number) => number) => {
    const [a0, a1] = axis === 'z' ? [L.x0, L.x1] : [L.z0, L.z1];
    const o = axis === 'z' ? ox : oz;
    const v1 = o + Math.ceil((a0 - o) / cs - 1 - 1e-9) * cs; // first vertex row below the lane
    const w1 = o + Math.floor((a1 - o) / cs + 1 + 1e-9) * cs; // first vertex row above it
    const wall: [number, number, number, number] = [v1 - cs, a0, a1, w1 + cs];
    let top = -Infinity;
    const [l0, l1] = axis === 'z' ? [L.z0, L.z1] : [L.x0, L.x1];
    const rect = axis === 'z' ? rectXZ(v1 - 0.01, l0 - ramp, w1 + 0.01, l1 + ramp) : rectXZ(l0 - ramp, v1 - 0.01, l1 + ramp, w1 + 0.01);
    tc.forEachIn(axis === 'z' ? rectXZ(v1 - cs, l0, w1 + cs, l1) : rectXZ(l0, v1 - cs, l1, w1 + cs), (i) => (top = Math.max(top, H[i])));
    tc.forEachIn(rect, (i, x, z) => {
      const u = axis === 'z' ? z : x;
      const t = clamp((u - l0) / (l1 - l0), 0, 1);
      let f = floorAt ? floorAt(clamp(u, l0, l1)) : y0 + (y1 - y0) * t;
      if (ramp > 0 && (u < l0 || u > l1)) {
        const out = u < l0 ? l0 - u : u - l1;
        f += (H[i] - f) * clamp(out / ramp, 0, 1);
      }
      H[i] = Math.min(H[i], f);
    });
    cuts.push({ name, lane: L, axis, y0, y1, top, wall });
  };
  // (a lane's RIMS: the ground beside each lane — 6 m out across it, and round its closed ends — is raised to the lane's
  // floor + its wallHeight, so a ravine is a ravine whatever the shelf it is cut into; never over another path's walking
  // line (3 m), never inside another lane)
  const lanes = layout.closeQuarters.filter((cq) => !laneOnPad(cq.lane));
  // (every path's walking line — the ravine's own approach included; inside a lane the lane is carved anyway)
  const otherPaths = layout.paths.map((q) => ({ w: q.width / 2 + 2.5, st: q.points.map(pl) }));
  const nearOther = (x: number, z: number) => otherPaths.some(({ w, st }) => st.some((q, k) => k + 1 < st.length && segNear(q.x, q.z, st[k + 1].x, st[k + 1].z, x, z).d < w));
  const inLane = (x: number, z: number, grow = 0) => lanes.some((cq) => x >= cq.lane.x0 - grow && x <= cq.lane.x1 + grow && z >= cq.lane.z0 - grow && z <= cq.lane.z1 + grow);
  for (const cq of lanes) {
    if (!(cq.wallHeight >= 7)) continue; // (the older kick screens keep their shelf's own sides)
    const L = cq.lane;
    const mx = (L.x0 + L.x1) / 2;
    const mz = (L.z0 + L.z1) / 2;
    tc.forEachIn(rectXZ(L.x0 - 6, L.z0 - 6, L.x1 + 6, L.z1 + 6), (i, x, z) => {
      if (inLane(x, z, 0.01) || nearOther(x, z)) return;
      const u = cq.axis === 'z' ? clamp(z, L.z0, L.z1) : clamp(x, L.x0, L.x1);
      const f = cq.axis === 'z' ? pathYAt(mx, u) : pathYAt(u, mz);
      const rim = f + cq.wallHeight;
      if (H[i] < rim) H[i] = rim;
    });
  }
  for (const cq of layout.closeQuarters) {
    const L = cq.lane;
    if (laneOnPad(L)) continue;
    const mx = (L.x0 + L.x1) / 2;
    const mz = (L.z0 + L.z1) / 2;
    const y0 = cq.axis === 'z' ? pathYAt(mx, L.z0) : pathYAt(L.x0, mz);
    const y1 = cq.axis === 'z' ? pathYAt(mx, L.z1) : pathYAt(L.x1, mz);
    // the lane floor follows the path's own heights (a flat stretch, then the first treads of a stair)
    carveCut(cq.name, L, cq.axis, y0, y1, 0, (u) => (cq.axis === 'z' ? pathYAt(mx, u) : pathYAt(u, mz)));
  }
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('ravine', tc);
  // THE RAVINE OPENS TO THE SKY (T-ART 1): beside a ravine's lanes (wallHeight ≥ 7), above RAVINE_SHEER m over the
  // floor — out of every reach — the sides LEAN BACK at ≈ 64° with an unstandable setback (≈ 56°) every 3 m (strata),
  // so light comes down and the rim is no ruler line; only ever lowers, never inside a lane or over another path
  const ravineLanes = lanes.filter((cq) => cq.wallHeight >= 7);
  if (ravineLanes.length) {
    const xs = ravineLanes.flatMap((cq) => [cq.lane.x0, cq.lane.x1]);
    const zs = ravineLanes.flatMap((cq) => [cq.lane.z0, cq.lane.z1]);
    tc.forEachIn(rectXZ(Math.min(...xs) - 16, Math.min(...zs) - 16, Math.max(...xs) + 16, Math.max(...zs) + 16), (i, x, z) => {
      if (inLane(x, z, 0.01) || nearOther(x, z)) return;
      let cap = Infinity;
      for (const cq of ravineLanes) {
        const L = cq.lane;
        const dOut = Math.hypot(Math.max(L.x0 - x, 0, x - L.x1), Math.max(L.z0 - z, 0, z - L.z1));
        if (dOut > 16) continue;
        const mx = (L.x0 + L.x1) / 2;
        const mz = (L.z0 + L.z1) / 2;
        const u = cq.axis === 'z' ? clamp(z, L.z0, L.z1) : clamp(x, L.x0, L.x1);
        const f = cq.axis === 'z' ? pathYAt(mx, u) : pathYAt(u, mz);
        const d = Math.max(0, dOut - 2.5);
        const band = Math.floor(d / 3);
        const inBand = d - band * 3;
        const rise = band * (2 * 2.05 + 1.5) + Math.min(inBand, 2) * 2.05 + Math.max(0, inBand - 2) * 1.5;
        cap = Math.min(cap, f + RAVINE_SHEER + rise + 0.4 * valueNoise(x / 4, z / 4, 3313));
      }
      if (H[i] > cap) H[i] = cap;
    });
  }
  // the free cut: 24 m long, 3.2 m between the walls, 5.5 m deep, 9 m ramps at both ends, on open shelf ground
  {
    const LEN = 24;
    const GAP = 3.2;
    const DEPTH = 5.5;
    const RAMP = 9.5;
    const sitesL = layoutSites(layout);
    const jKeep: Rect[] = J
      ? [
          ...J.paddies.map((q) => q.rect),
          ...[J.millBrook, J.sideStream, ...(J.brooks ?? [])].map((st) => ({ x0: Math.min(...st.points.map((q) => q[0])), z0: Math.min(...st.points.map((q) => q[2])), x1: Math.max(...st.points.map((q) => q[0])), z1: Math.max(...st.points.map((q) => q[2])) })),
          { x0: Math.min(J.gap.from[0], J.gap.to[0]) - 6, z0: Math.min(J.gap.from[1], J.gap.to[1]) - 6, x1: Math.max(J.gap.from[0], J.gap.to[0]) + 6, z1: Math.max(J.gap.from[1], J.gap.to[1]) + 6 },
        ]
      : [];
    const riverD = (x: number, z: number) => Math.min(...river.slice(0, -1).map((a, k) => segNear(a.x, a.z, river[k + 1].x, river[k + 1].z, x, z).d));
    let best: { score: number; L: Rect; axis: 'x' | 'z'; rim: number } | null = null;
    for (let r = 8; r < tc.rows - 8; r += 3)
      for (let c = 8; c < cols - 8; c += 3) {
        const i0 = r * cols + c;
        if (bdist[i0] < 12 || pathD[i0] < 8) continue;
        const pd = pathDist(tc.vx(c), tc.vz(r));
        if (pd > 50) continue;
        for (const axis of ['x', 'z'] as const) {
          const cx = tc.vx(c);
          const cz = tc.vz(r);
          const L: Rect = axis === 'z' ? { x0: cx - 0.6, z0: cz - LEN / 2, x1: cx - 0.6 + GAP, z1: cz + LEN / 2 } : { x0: cx - LEN / 2, z0: cz - 0.6, x1: cx + LEN / 2, z1: cz - 0.6 + GAP };
          // the footprint: everything the rim pad (± 7 m, ramps) and its 4 m blend touch
          const F: Rect = axis === 'z' ? { x0: L.x0 - 11, z0: L.z0 - RAMP - 4, x1: L.x1 + 11, z1: L.z1 + RAMP + 4 } : { x0: L.x0 - RAMP - 4, z0: L.z0 - 11, x1: L.x1 + RAMP + 4, z1: L.z1 + 11 };
          if (F.x0 < B.x0 + 20 || F.x1 > B.x1 - 20 || F.z0 < B.z0 + 20 || F.z1 > B.z1 - 20) continue;
          // quick reject on the corners and the middle
          if ([[F.x0, F.z0], [F.x1, F.z0], [F.x0, F.z1], [F.x1, F.z1], [cx, cz]].some(([x, z]) => {
            const [xl, xr] = floorEdges(z);
            const j = vidx(x, z);
            return x < xl - 12 || x > xr + 12 || bdist[j] < 10 || pathD[j] < 3;
          }))
            continue;
          const fb = box3(F.x0, -1e4, F.z0, F.x1, 1e4, F.z1);
          if (siteTouching(sitesL, fb)) continue;
          // (never on the journey's own features: the hamlet's paddies and brook, the side stream, the gap)
          if (jKeep.some((q) => F.x1 > q.x0 - 8 && F.x0 < q.x1 + 8 && F.z1 > q.z0 - 8 && F.z0 < q.z1 + 8)) continue;
          let ok = true;
          let lo = Infinity;
          let hi = -Infinity;
          tc.forEachIn(rectXZ(F.x0, F.z0, F.x1, F.z1), (i, x, z) => {
            if (!ok) return;
            const [xl, xr] = floorEdges(z);
            if (x < xl - 12 || x > xr + 12 || bdist[i] < 10 || pathD[i] < 3 || inPond(x, z, 8)) ok = false;
            lo = Math.min(lo, H[i]);
            hi = Math.max(hi, H[i]);
          });
          if (!ok || hi - lo > 3 || riverD(cx, cz) < layout.river.width / 2 + 8) continue;
          const score = -Math.abs(pd - 16) - (hi - lo) * 4;
          if (!best || score > best.score) best = { score, L, axis, rim: lo };
        }
      }
    if (best) {
      // flatten the rim round it first (the walls' tops and the perches are level)
      const { L, axis, rim } = best;
      const R: Rect = axis === 'z' ? { x0: L.x0 - 7, z0: L.z0 - RAMP, x1: L.x1 + 7, z1: L.z1 + RAMP } : { x0: L.x0 - RAMP, z0: L.z0 - 7, x1: L.x1 + RAMP, z1: L.z1 + 7 };
      tc.pad(rectXZ(R.x0, R.z0, R.x1, R.z1), rim, 4);
      carveCut('the free slot cut', L, axis, rim - DEPTH, rim - DEPTH, RAMP);
    }
  }

  const info: ReliefInfo = {
    layout,
    bands,
    levels,
    shelf,
    shelfIndex,
    boundaryDistance,
    floorEdges,
    pathD,
    pathY,
    cuts,
    containD,
    tight: tv,
    arenaGroups,
    slopeEnd,
    keepOut: [],
    tors: [],
    openers: [],
    fallWork: [],
    grid: { originX: tc.originX, originZ: tc.originZ, cellSize: tc.cellSize, cols: tc.cols, rows: tc.rows },
  };
  RELIEF.set(tc, info);
  switchbackBands(tc, info);
  slotGorge(tc, info);
  templeHill(tc, info);
  templeGorge(tc, info);
  gorgeRidge(tc, info);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('relief-pre-rims', tc);
  containmentRims(tc, info);
  return info;
}


/** The switchbacks' stretches (leg 3, the journey), south → north; null when the layout has none. */
export const SWITCHBACKS = { stretches: ['switchback-1', 'switchback-2', 'switchback-3'], westHairpinX: 15.5, eastHairpinX: 58.5, terraceEastX: 72, riverShelf: { y: 50.5, z0: 403, z1: 445 } } as const;

/** A stretch's (z, y) at x along its east–west segments (|dx| > |dz|), clamped at its ends. */
function stretchAt(p: AscentLayout['paths'][number], x: number): { z: number; y: number } {
  const pts = p.points.filter((_, k, a) => {
    const n = a[k + 1] ?? a[k - 1];
    return Math.abs(n[0] - a[k][0]) > Math.abs(n[2] - a[k][2]);
  });
  const ew = pts.length >= 2 ? pts : p.points;
  const xs = ew.map((q) => q[0]);
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const cx = clamp(x, lo, hi);
  for (let k = 0; k + 1 < ew.length; k++) {
    const [ax, ay, az] = ew[k];
    const [bx, by, bz] = ew[k + 1];
    if (cx >= Math.min(ax, bx) - 1e-6 && cx <= Math.max(ax, bx) + 1e-6 && Math.abs(bx - ax) > 1e-6) {
      const t = (cx - ax) / (bx - ax);
      return { z: az + (bz - az) * t, y: ay + (by - ay) * t };
    }
  }
  const e = ew[xs.indexOf(cx === lo ? lo : hi)];
  return { z: e[2], y: e[1] };
}

/**
 * LEG 3's SWITCHBACKS (the lead's approved plan, and the rule "no two stretches of the main road within 20 m unless an
 * unwalkable slope separates them"): each stretch's bench is level across the valley floor at the stretch's own height
 * at that x, and between two stretches the ground steps up by their difference — ≈ 3 m — in ONE grid cell (≥ 56°: no
 * walker; a climber's offered shortcut). The hairpins keep their ramps (west of `westHairpinX` between stretches 1 and
 * 2, east of `eastHairpinX` between 2 and 3); band 2 runs on west past the floor's edge into the side; east of
 * `terraceEastX` the river runs on its own shelf (`riverShelf`) above the lower stretches, risen to over two cells.
 * Returns the vertices set.
 */
export function switchbackBands(tc: TerrainComposer, info: ReliefInfo): number {
  const L = info.layout;
  const S = SWITCHBACKS.stretches.map((id) => L.paths.find((p) => p.id === id));
  if (S.some((p) => !p)) return 0;
  const [s1, s2, s3] = S as AscentLayout['paths'][number][];
  const H = tc.heights;
  const W = SWITCHBACKS.westHairpinX;
  const E = SWITCHBACKS.eastHairpinX;
  const XE = SWITCHBACKS.terraceEastX;
  const RS = SWITCHBACKS.riverShelf;
  const zs = [s1, s2, s3].flatMap((p) => p.points.map((q) => q[2]));
  const z0 = Math.min(...zs) - 2;
  const z1 = Math.max(...zs) + 20;
  let n = 0;
  tc.forEachIn(rectXZ(-60, z0, XE + 16, z1), (i, x, z) => {
    const a = stretchAt(s1, x);
    const b = stretchAt(s2, x);
    const c = stretchAt(s3, x);
    const zb1 = (a.z + b.z) / 2;
    const zb2 = (b.z + c.z) / 2;
    const [fxl] = info.floorEdges(z);
    let to: number | null = null;
    if (x > XE && z >= RS.z0 && z <= RS.z1) {
      // the river's shelf, risen to from the terrace beside it over two cells
      const yT = z < zb1 ? a.y : z < zb2 ? b.y : c.y;
      to = x <= XE + tc.cellSize + 1e-6 ? Math.max(H[i], (yT + RS.y) / 2) : Math.max(H[i], RS.y);
    } else if (z < a.z + 2.5 || x > XE) to = null;
    else if (z < zb1) to = x >= W ? a.y : null;
    else if (z < zb2) {
      if (x < W && z < b.z - 2.5) to = null; // the west hairpin
      else if (x > E && z > b.z - 2) to = null; // the east hairpin (it leaves the stretch's east end northward)
      else if (x < fxl - 2) to = null;
      else to = b.y;
    } else if (z <= c.z + 3) {
      if (x > E) to = null; // the east hairpin (its top too: the stretch begins at its west end)
      else if (x < fxl - 2) to = null;
      else to = c.y;
    }
    // (band 2 runs on into the valley's west side: there the ground just north of its line steps up by the band's
    // height, fading back to the side's own over 4–12 m — the side's toe is no way round the band)
    if (to === null && x < fxl - 2 && z >= zb2 && z <= zb2 + 12) {
      const d = Math.max(0, c.y - b.y) * (1 - smoothstep(4, 12, z - zb2));
      if (d > 0) to = H[i] + d;
    }
    if (to === null || Math.abs(H[i] - to) < 1e-6) return;
    H[i] = to;
    n++;
  });
  return n;
}

/**
 * LEG 3's SLOT GORGE (the lead's ruling 09:28; the movement coder's `slotReach`: a slot canyon over a long pit is
 * wall-run-only — WALL_RUN_DESIGN.required.slotGorge): two parallel faces 3.2 m apart along x = 14, the floor gone for
 * 36 m. The faces are the structures coders' box solids (the preview stands in for them); the relief gives the decks, the
 * pit, the way back and the rim. Journey coordinates.
 */
export const LEG3_SLOT = {
  x: 14,
  width: 3.2,
  deck: { y: 51, z0: 428, lip: 434 },
  /** the pit's floor: 46 (5 m under the entry deck) to `deepZ0`, then down to `deepY` by `deepZ1` and on to the far
   *  deck's face — from the 46 floor the far deck's lip (5.5 m up) is ≥ 22 m off, beyond the lip reach (3.93 m at 20–25 m,
   *  5.81 at 15); from the deep floor it is 8 m up, beyond every mantle (the lead: the pit floor must not top the far deck) */
  pit: { y: 46, z0: 434, z1: 470, deepZ0: 448, deepZ1: 454, deepY: 43.5 },
  /** the far deck (5.5 m over the deep pit's end, 8 m over its 43.5 floor) and, on its north part, the resume shrine's
   *  6 × 6 m (x 12…18, z 476…482: 26 m from A3's gate, clear of the stairs to the terrace) */
  far: { y: 51.5, lip: 470, z1: 482 },
  /** the entry face (east) runs the whole slot; the west face starts past the way back's opening */
  faces: { east: { z0: 428, z1: 471 }, west: { z0: 442, z1: 471 }, top: 63, thick: 1.2 },
  /** the way back: the pit's floor opens west into a bay, a ramp climbs south to the entry deck's side */
  bay: { x0: 4, x1: 12, z0: 436, z1: 442 },
  ramp: { x0: 4, x1: 10, zTop: 426, zFoot: 438 },
  /** THE LESSON SLOT (the journey coder's, before the gorge): a dry dip on the top switchback's north side between its
   *  two short faces (their boxes: z 430.5…431.7 and 434.9…436.1, x 21…32, tops 54.9 — 8.1 m under the rim); the
   *  floor three grid rows wide, a walk-out ramp east up to the bench; the rim's south cliff held back over it */
  lesson: { x0: 22, x1: 30, z0: 432, z1: 436, floor: 49, ramp: { x0: 30, x1: 34 }, bench: { x0: 21, x1: 35, z0: 431, z1: 437, y: 51 }, rimZ0: 438 },
  /** the rim: west of the slot, the block between the slot and the river (`y`: ≥ the entry deck + 8.2 from the low side
   *  AND ≥ the terrace + 8.2 from the bowl — its top is no one's ground, or it would be a walk from the court round
   *  A3's line), the bowl's river side (`riverY`: ≥ the court's 56.7 m fixtures + 8.2, the ward down) */
  rim: { y: 63, riverY: 65.5, spur: 8.5, spurAir: 4.5, crest: 80, west: { x0: -24, x1: 10 }, block: { x0: 18, x1: 76, z0: 433, z1: 470 }, river: { x0: 65.5, x1: 77, z0: 470, z1: 538 } },
} as const;

/** The slot gorge's BOWL (the far side of its line): the far deck, the terrace and the court — for the floods and the
 *  structures coder's closure. */
export function slotBowl(): Rect {
  const S = LEG3_SLOT;
  return { x0: S.bay.x0 + 6, z0: S.far.lip + 1.5, x1: S.rim.river.x0 - 1.5, z1: S.rim.river.z1 - 0.7 };
}

/** The slot gorge's two faces as boxes (east: the entry face, the whole slot; west: from past the way back's opening),
 *  down to the pit's deepest floor − 0.5 m, up to `faces.top`. */
export function slotFaces(): { side: 'east' | 'west'; box: Box3 }[] {
  const S = LEG3_SLOT;
  const yLo = S.pit.deepY - 0.5;
  const w = S.width / 2;
  return [
    { side: 'east', box: box3(S.x + w, yLo, S.faces.east.z0, S.x + w + S.faces.thick, S.faces.top, S.faces.east.z1) },
    { side: 'west', box: box3(S.x - w - S.faces.thick, yLo, S.faces.west.z0, S.x - w, S.faces.top, S.faces.west.z1) },
  ];
}

/** The pit's floor height at z (LEG3_SLOT's profile). */
export function slotPitFloor(z: number): number {
  const P = LEG3_SLOT.pit;
  if (z <= P.deepZ0) return P.y;
  if (z >= P.deepZ1) return P.deepY;
  return P.y + ((P.deepY - P.y) * (z - P.deepZ0)) / (P.deepZ1 - P.deepZ0);
}

/** The crown on leg 3's rims (raise only, m at full fade): the block's top, the river wall's, the spur's. */
export const CROWN = { block: 5, river: 2, spur: 6, fade: 10 } as const;

/**
 * LEG 3's SLOT GORGE (the journey; `LEG3_SLOT`): the pit between the faces (x ± 2 of the slot's line — the faces stand
 * in it, down to its floor) and its bay to the west; the way back (a ramp from the bay south up to the entry deck's
 * side); the rim at `rim.y` (≥ the entry deck + 8.2) west of the slot, on the block between the slot and the river, and
 * along the bowl's river side. Raise only for the rim, set for the pit, bay and ramp. Returns the vertices set.
 */
export function slotGorge(tc: TerrainComposer, info: ReliefInfo): number {
  if (!info.layout.paths.some((p) => p.id === 'far-deck')) return 0;
  const S = LEG3_SLOT;
  const H = tc.heights;
  let n = 0;
  const set = (i: number, v: number) => {
    if (Math.abs(H[i] - v) > 1e-6) {
      H[i] = v;
      n++;
    }
  };
  const R = S.rim;
  // THE SPUR's height per column: 8.5 m over the highest ground on either flank (within 14 m of its edges in z, ± 14 m
  // in x), never under the rim — measured before anything is set
  const C = tc.cols;
  const cs = tc.cellSize;
  const ri = (z: number) => clamp(Math.round((z - tc.originZ) / cs), 0, tc.rows - 1);
  const spurZ0 = (x: number) => (x < S.ramp.x0 - 1.9 ? S.deck.z0 - 4 : S.bay.z1 + 1.9);
  const spurZ1 = S.far.z1 + 2;
  // (two reaches: a jump-mantle tops 7.5 m within 14 m; the air kit lands ≤ 4 m higher within ≈ 28 m — the spur stands
  // 8.5 m over the first and 4.5 m over the second)
  const flankMax = (c: number, reach: number): number => {
    const x = tc.vx(c);
    let m = -Infinity;
    for (let cc = Math.max(0, c - Math.round(reach / cs)); cc <= Math.min(C - 1, c + Math.round(reach / cs)); cc++) {
      const x2 = tc.vx(cc);
      if (x2 > R.west.x1 + reach) continue;
      const z0 = spurZ0(x);
      for (let r = ri(z0 - reach); r < ri(z0); r++) m = Math.max(m, H[r * C + cc]);
      for (let r = ri(spurZ1) + 1; r <= ri(spurZ1 + reach); r++) m = Math.max(m, H[r * C + cc]);
    }
    return m;
  };
  const colMax = new Float64Array(C).fill(-Infinity);
  for (let c = 0; c < C; c++) if (tc.vx(c) <= R.west.x1) colMax[c] = Math.max(flankMax(c, 14), flankMax(c, 30) + R.spurAir - R.spur);
  tc.forEachIn(rectXZ(tc.originX, S.deck.z0 - 4, R.block.x1 + 2, R.river.z1), (i, x, z) => {
    const inSlot = Math.abs(x - S.x) <= 2.01;
    // the pit (the faces stand in it), the bay and the way back
    if (inSlot && z > S.pit.z0 + 0.01 && z < S.pit.z1 + 0.01) return set(i, slotPitFloor(z));
    if (x >= S.bay.x0 - 0.01 && x <= S.bay.x1 + 0.01 && z >= S.bay.z0 - 0.01 && z <= S.bay.z1 + 0.01) return set(i, S.pit.y);
    if (x >= S.ramp.x0 - 0.01 && x <= S.ramp.x1 + 0.01 && z >= S.ramp.zTop - 0.01 && z < S.bay.z0) {
      const t = clamp((z - S.ramp.zTop) / (S.ramp.zFoot - S.ramp.zTop), 0, 1);
      return set(i, S.deck.y + (S.pit.y - S.deck.y) * t);
    }
    // the rim (raise only)
    // (the west rim runs on up the valley's west side to the level's edge as a SPUR: the side's own ground + `spur` — no
    // walker on the side south of it (the low side) or north of it (the bowl's) reaches its top, as a line's shelf step
    // runs up the side; the rims beyond are no one's ground then)
    const westRim = x <= R.west.x1 && z >= spurZ0(x) && z <= spurZ1;
    // the lesson slot: its dip, its ramp and the bench round it (the rim's south cliff held back over it)
    const Ls = S.lesson;
    if (x >= Ls.bench.x0 && x <= Ls.bench.x1 && z >= Ls.bench.z0 && z <= Ls.bench.z1) {
      if (x >= Ls.x0 - 0.01 && x <= Ls.x1 + 0.01 && z >= Ls.z0 - 0.01 && z <= Ls.z1 + 0.01) return set(i, Ls.floor);
      if (x > Ls.ramp.x0 && x <= Ls.ramp.x1 + 0.01 && z >= Ls.z0 - 0.01 && z <= Ls.z1 + 0.01) return set(i, Ls.floor + ((Ls.bench.y - Ls.floor) * (x - Ls.ramp.x0)) / (Ls.ramp.x1 - Ls.ramp.x0));
      return set(i, Ls.bench.y);
    }
    const block = x >= R.block.x0 && x <= R.block.x1 && z >= (x >= Ls.bench.x0 && x <= Ls.bench.x1 ? Ls.rimZ0 : R.block.z0) && z <= R.block.z1;
    const river = x >= R.river.x0 && x <= R.river.x1 && z >= R.river.z0 && z <= R.river.z1;
    // (ground already crest country — over `crest` — is above the side's slide band, out of every walk: it stays)
    if (westRim) return H[i] > R.crest ? undefined : set(i, Math.max(H[i], R.y, colMax[i % C] + R.spur));
    const to = river && !block ? R.riverY : R.y;
    if ((block || river) && H[i] < to) set(i, to);
  });
  // THE CROWN (World Art's "mesa" / "one plane" frames): the rims' tops roll — raise only (their edges keep their
  // heights, every line only rises), faded in from each rim's edge over CROWN.fade m, by a low ridge noise
  const Ls2 = S.lesson;
  tc.forEachIn(rectXZ(tc.originX, S.deck.z0 - 4, R.block.x1 + 2, R.river.z1), (i, x, z) => {
    const bz0 = x >= Ls2.bench.x0 && x <= Ls2.bench.x1 ? Ls2.rimZ0 : R.block.z0;
    const block = x >= R.block.x0 && x <= R.block.x1 && z >= bz0 && z <= R.block.z1;
    const river = !block && x >= R.river.x0 && x <= R.river.x1 && z >= R.river.z0 && z <= R.river.z1;
    const westRim = x <= R.west.x1 && z >= spurZ0(x) && z <= spurZ1 && H[i] <= R.crest + CROWN.spur;
    if (!block && !river && !westRim) return;
    const inward = block
      ? Math.min(x - R.block.x0, R.block.x1 - x, z - bz0, R.block.z1 - z)
      : river
        ? Math.min(x - R.river.x0, R.river.x1 - x, z - R.river.z0, R.river.z1 - z)
        : Math.min(R.west.x1 - x, z - spurZ0(x), spurZ1 - z);
    const fade = smoothstep(1.5, CROWN.fade, inward);
    if (fade <= 0) return;
    const amp = block ? CROWN.block : river ? CROWN.river : CROWN.spur;
    const ridge = 1 - Math.abs(fbm(x, z, 3301, 22, 3)); // (a broken ridge line, 0…1)
    const roll = 0.5 + 0.5 * fbm(x + 41, z - 17, 3302, 9, 2);
    const up = amp * fade * clamp(0.6 * ridge + 0.4 * roll, 0, 1);
    if (up > 0.05) set(i, H[i] + up);
  });
  return n;
}

/**
 * Containment RIMS: every upper-side cell on a containment line (off the path floor — the seal closes that — and off
 * pads) stands ≥ CONTAIN.rule + 0.2 m above the highest reachable standable low-side cell within a chain's reach (the
 * floor and walkable side slopes; not the wall's faces and ledges); raised where it does not. Run after the relief and
 * again after the water carve (the carve makes new line cells beside a channel).
 */
/**
 * THE SPAWN FRAME'S GORGE LIP (the lead / the structures coder, from the user's opening shot): along the first leg the
 * lip of the river's gorge under the spawn rise ran ruler-straight from the frame's corner to the vanishing point, its
 * face one smooth slab. Within the declared gorge, off the road's bench + 1.5 m of verge and clear of the gate, the
 * ground only comes DOWN: (a) the lip WANDERS — it stands back 0.5–3 m from the water's edge by two noises of different
 * wavelength; (b) the face's pitch rolls 60–78° along the gorge (no single plane); (c) in three places the lip comes down
 * up to 3.5 m in a rounded dip — a view down to the water. Returns the vertices lowered.
 */
export function spawnGorgeLip(tc: TerrainComposer, info: ReliefInfo, water: readonly River[]): number {
  const f = reliefFeatures(info).list.find((q) => q.name === "the river's gorge under the spawn rise");
  const tv = info.tight;
  if (!f || !tv) return 0;
  const idx = water.map((w) => new RiverIndex(w, 12));
  const H = tc.heights;
  const r = f.rect;
  const notches = [0.22, 0.5, 0.78].map((t, k) => r.z0 + 6 + (r.z1 - r.z0 - 12) * t + 3 * valueNoise(k * 3.7, 0.5, 821));
  let n = 0;
  tc.forEachIn(r, (i, x, z) => {
    if (z < tv.gateZ + 3 || info.pathD[i] <= PATH_SHOULDER + 1.5) return;
    let k: ReturnType<RiverIndex['sample']> = null;
    for (const ri of idx) {
      const h = ri.sample(x, z);
      if (h && (!k || h.dist - h.halfWidth < k.dist - k.halfWidth)) k = h;
    }
    if (!k) return;
    const e = k.dist - k.halfWidth; // (m from the water's edge)
    if (e < 0 || e > 9 || H[i] < k.surfaceY + 2) return;
    const back = 1.75 + 1.25 * clamp(0.65 * valueNoise(3.1, z / 9, 811) + 0.45 * valueNoise(7.7, z / 3.5, 812), -1, 1);
    const pitch = ((69 + 9 * clamp(valueNoise(1.3, z / 5, 813), -1, 1)) * Math.PI) / 180;
    let cap = k.surfaceY + 0.25 + Math.max(0, e - back) * Math.tan(pitch);
    // (the notches: a rounded dip in the lip, ≤ 3.5 m, its own sides at ≈ 40°)
    const bump = Math.max(...notches.map((zn) => Math.max(0, 1 - Math.abs(z - zn) / 5) ** 2));
    if (bump > 0) cap = Math.min(cap, Math.max(H[i] - 3.5 * bump, k.surfaceY + 0.25 + Math.max(0, e - back) * Math.tan((40 * Math.PI) / 180)));
    if (cap < H[i]) {
      H[i] = cap;
      n++;
    }
  });
  return n;
}

/** The forest walks: paths run AT GRADE through the forest (the user's reference: a torii tunnel over a flagstone path
 *  through lush forest), not in a trench — the cut stays only where a hard line needs it. */
export const GRADE_WALKS = ['thousand-gates'];
/** A walk's profile across it: the path + `verge` m each side at its height (lantern rows), a rounded bank ≤ `bank` m
 *  over `bankRun` m, then the forest floor rising at ≤ `floorDeg` back to its shelf; full within `reach` m of the path,
 *  faded out between `line1` and `line0` m of any containment line (the cut stays where a hard line needs it). */
export const GRADE = { verge: 1.2, bank: 1.5, bankRun: 4, floorDeg: 18, reach: 32, line0: 8, line1: 14 } as const;
/**
 * THE FOREST WALKS (the lead's T-ART 2 ruling; the user's reference `ref-torii-path.png`): along each GRADE_WALKS path
 * the shelf it climbs through comes DOWN to the path's own grade — the walk runs on the forest floor, its banks gentle
 * and rounded — except within `GRADE.line1` m of a containment line, where the cut keeps its walls (the hard line's way
 * on: the stair cut beyond the seal). Only lowers; marks every vertex it lowered (`info.graded`). Returns the vertices
 * lowered and, per walk, the length of path that stays in the cut (the path centre within `GRADE.line1` of a line).
 */
export function gradeWalk(tc: TerrainComposer, info: ReliefInfo): { lowered: number; cut: Record<string, number> } {
  const H = tc.heights;
  const N = H.length;
  const graded = info.graded ?? new Uint8Array(N);
  info.graded = graded;
  const pads = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const tFloor = Math.tan((GRADE.floorDeg * Math.PI) / 180);
  let lowered = 0;
  const cut: Record<string, number> = {};
  const g = info.grid;
  const cD = (x: number, z: number) => info.containD[clamp(Math.round((z - g.originZ) / g.cellSize), 0, g.rows - 1) * g.cols + clamp(Math.round((x - g.originX) / g.cellSize), 0, g.cols - 1)];
  for (const id of GRADE_WALKS) {
    const path = info.layout.paths.find((q) => q.id === id);
    if (!path || path.points.length < 2) continue;
    const pts = path.points;
    const hw = path.width / 2;
    // the cut's length: the path centre within GRADE.line1 m of a line
    let cl = 0;
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, , az] = pts[k];
      const [bx, , bz] = pts[k + 1];
      const L = Math.hypot(bx - ax, bz - az);
      for (let u = 0.25; u < L; u += 0.5) if (cD(ax + ((bx - ax) * u) / L, az + ((bz - az) * u) / L) < GRADE.line1) cl += 0.5;
    }
    cut[id] = cl;
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[2]);
    tc.forEachIn(rectXZ(Math.min(...xs) - GRADE.reach, Math.min(...zs) - GRADE.reach, Math.max(...xs) + GRADE.reach, Math.max(...zs) + GRADE.reach), (i, x, z) => {
      const f = smoothstep(GRADE.line0, GRADE.line1, info.containD[i]);
      if (f <= 0 || pads.some((p) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1)) return;
      let best = { d: Infinity, y: 0 };
      for (let k = 0; k + 1 < pts.length; k++) {
        const sn = segNear(pts[k][0], pts[k][2], pts[k + 1][0], pts[k + 1][2], x, z);
        if (sn.d < best.d) best = { d: sn.d, y: pts[k][1] + (pts[k + 1][1] - pts[k][1]) * sn.t };
      }
      if (best.d > GRADE.reach) return;
      const e = best.d - hw - GRADE.verge;
      const target = best.y + (e <= 0 ? 0 : e <= GRADE.bankRun ? GRADE.bank * smoothstep(0, GRADE.bankRun, e) : GRADE.bank + (e - GRADE.bankRun) * tFloor);
      if (target >= H[i]) return;
      H[i] -= f * (H[i] - target);
      graded[i] = 1;
      lowered++;
    });
  }
  info.gradeCut = cut;
  return { lowered, cut };
}

/** Within a forest walk's lantern verge (`GRADE.verge` + 0.5 m of its edge — a trunk's radius clear of the rows). */
export function onWalkVerge(info: ReliefInfo, x: number, z: number, within: number = GRADE.verge + 0.5): boolean {
  for (const id of GRADE_WALKS) {
    const q = info.layout.paths.find((pp) => pp.id === id);
    if (!q) continue;
    for (let k = 0; k + 1 < q.points.length; k++) {
      const sn = segNear(q.points[k][0], q.points[k][2], q.points[k + 1][0], q.points[k + 1][2], x, z);
      if (sn.d - q.width / 2 <= within) return true;
    }
  }
  return false;
}

/**
 * THE RIMS ROLL AND RAG (T-ART 2: "break the straight top edges, roll the faces"): on the UPPER side of every
 * containment line — the escarpments' tops, the stair cuts' rims, the A2 mesa — the rim and the ground up to 6 m behind
 * it rise by 0–2.5 m (two noises of different wavelength: a ragged, rounded skyline, tapering back into the shelf).
 * RAISE ONLY, on ground ≥ 6 m over the low side beside it: every line's margin only grows, nothing new is within reach.
 * Never on a path, a pad, water, the walks' graded ground, within 10 m of a hilltop sight line or 4 m of a seal.
 * Returns the vertices raised.
 */
export function rimRoll(tc: TerrainComposer, info: ReliefInfo): number {
  const H = tc.heights;
  const C = tc.cols;
  const R = tc.rows;
  const N = H.length;
  const L = info.layout;
  const pads = L.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const sights = sightLines(L);
  const seals = sealBoxes(L, info).map((s) => s.box);
  const feats = reliefFeatures(info);
  const label = new Int16Array(N);
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) label[r * C + c] = info.shelfIndex(tc.vx(c), tc.vz(r));
  const H0 = Float64Array.from(H);
  const NR = 3;
  let raised = 0;
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const i = r * C + c;
      const dl = info.containD[i];
      if (dl > 6 || info.pathD[i] <= PATH_SHOULDER + 1 || info.graded?.[i] || !tc.inClip(i)) continue;
      // the upper side: ≥ 6 m over the lowest lower-labelled ground within 6 m
      let low = Infinity;
      for (let dr = -NR; dr <= NR; dr++)
        for (let dc = -NR; dc <= NR; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
          const j = rr * C + cc;
          if (label[j] < label[i] && H0[j] < low) low = H0[j];
        }
      if (!(H0[i] - low >= 6)) continue;
      const x = tc.vx(c);
      const z = tc.vz(r);
      if (pads.some((p) => x >= p.x0 - 1 && x <= p.x1 + 1 && z >= p.z0 - 1 && z <= p.z1 + 1)) continue;
      if (seals.some((b) => x >= b.min.x - 4 && x <= b.max.x + 4 && z >= b.min.z - 4 && z <= b.max.z + 4)) continue;
      if (sights.some(([ax, az, bx, bz]) => segNear(ax, az, bx, bz, x, z).d < 10)) continue;
      const n = clamp(0.6 * valueNoise(x / 9, z / 9, 911) + 0.4 * valueNoise(x / 3.5, z / 3.5, 912), -1, 1);
      let up = 2.5 * Math.max(0, n) * (1 - smoothstep(0, 6, dl));
      // (outside the declared features no step to a neighbour grows past the carve's own (69°: ≤ 5.1 m a cell) — a
      // rim on a carved hillside must not become a face)
      if (!feats.inFeature(x, z))
        for (const j of [c > 0 ? i - 1 : -1, c < C - 1 ? i + 1 : -1, i - C, i + C])
          if (j >= 0 && j < N && H0[j] < H0[i]) up = Math.min(up, Math.max(0, H0[j] + 5.1 - H0[i]));
      if (up <= 0.05) continue;
      H[i] = H0[i] + up;
      raised++;
    }
  return raised;
}

/**
 * THE SPILL'S TERRACES ROUND (T-ART 2): beside the pond's spill — the biggest fall south of the pond, no hard line —
 * the terraces' flat facets and straight edges are rounded: twice, every vertex within 16 m of the fall (but its water
 * and its face) takes the mean of itself and its neighbours that stand within 2.5 m of it (a step, never the fall's
 * face). Returns the vertices moved.
 */
export function spillRound(tc: TerrainComposer, info: ReliefInfo, river: River, fallAfter: Set<number>): number {
  const L = info.layout;
  const pts = layoutRiver(L).points;
  let best: { x: number; z: number; drop: number } | null = null;
  for (const k of fallAfter) {
    if (k + 1 >= pts.length) continue;
    const a = pts[k];
    const b = pts[k + 1];
    const drop = a.y - b.y;
    // (the fall nearest south of the pond: its spill)
    if (a.z > L.pond.centre[1] || L.pond.centre[1] - a.z > L.pond.rz + 30) continue;
    if (!best || drop > best.drop) best = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, drop };
  }
  if (!best || best.drop < 6) return 0;
  const H = tc.heights;
  const C = tc.cols;
  const idx = new RiverIndex(river, 8);
  let moved = 0;
  for (let pass = 0; pass < 2; pass++) {
    const H0 = Float64Array.from(H);
    tc.forEachIn(rectXZ(best.x - 16, best.z - 16, best.x + 16, best.z + 16), (i, x, z) => {
      if (Math.hypot(x - best!.x, z - best!.z) > 16 || info.pathD[i] <= PATH_SHOULDER + 0.5 || info.containD[i] <= 14) return;
      const w = idx.sample(x, z);
      if (w && w.dist <= w.halfWidth + 1.5) return;
      // (and never the pond: its shore, its wading shelves)
      const pd = L.pond;
      if (((x - pd.centre[0]) / (pd.rx + 4)) ** 2 + ((z - pd.centre[1]) / (pd.rz + 4)) ** 2 <= 1) return;
      const c = i % C;
      let sum = H0[i];
      let n = 1;
      for (const j of [c > 0 ? i - 1 : -1, c < C - 1 ? i + 1 : -1, i - C, i + C]) {
        if (j < 0 || j >= H0.length || Math.abs(H0[j] - H0[i]) > 2.5) continue;
        sum += H0[j];
        n++;
      }
      const v = sum / n;
      if (Math.abs(v - H0[i]) > 0.01) {
        H[i] = v;
        moved++;
      }
    });
  }
  return moved;
}

/** The structures coder's gate tops (the lintel's top, m) on each hard line — the seal stand-ins stop lower. */
export const GATE_LINTEL_TOP: Record<string, number> = { A1: 19.0, A2: 36.0, A3: 58.0 };
/** The structures coder's gate: its lintel's top over the seal's foot (m). */
export const GATE_HEIGHT = 11;
/**
 * THE RIMS BESIDE THE GATE POSTS (the containment re-review): a long jump from the cut floor into the inside corner of
 * a post and the cut wall peaked 0.13 m over the rim there; the rims come up to the lintel's top for 4 m beyond each
 * post (vertex columns 2 m apart: the full 3 m stands at the lintel's top), ± 3 m across the seal — only where the ground is already wall (≥ 3 m over the seal's foot), never the floor in
 * front of the gate or the path. Returns the vertices raised.
 */
export function gatePostRims(tc: TerrainComposer, info: ReliefInfo): number {
  const H = tc.heights;
  let raised = 0;
  for (const sb of sealBoxes(info.layout, info)) {
    const b = sb.box;
    // (the gate stands 11 m over its foot — the table's tops for the 1A layout; a moved arena (the journey's A2 at y 30)
    // carries its gate with it)
    const top = Math.max(b.max.y, GATE_LINTEL_TOP[sb.arena] ?? b.max.y, sb.at.y + GATE_HEIGHT);
    const alongX = b.max.x - b.min.x >= b.max.z - b.min.z;
    const ends = alongX
      ? [rectXZ(b.min.x - 4, b.min.z - 3, b.min.x + 1, b.max.z + 3), rectXZ(b.max.x - 1, b.min.z - 3, b.max.x + 4, b.max.z + 3)]
      : [rectXZ(b.min.x - 3, b.min.z - 4, b.max.x + 3, b.min.z + 1), rectXZ(b.min.x - 3, b.max.z - 1, b.max.x + 3, b.max.z + 4)];
    for (const e of ends)
      tc.forEachIn(e, (i, x, z) => {
        // (THE CUT CLOSES ONTO THE POSTS — the lead: "the door stands as a free slab with hillside visible past its edge":
        // beside the posts the ground comes up to the lintel whether it was wall or not; the doorway and the path stay)
        if (H[i] >= top || info.pathD[i] <= PATH_SHOULDER + 0.2) return;
        // (on the ARENA's side of the gate only where the ground is already wall: the leaves swing into the arena — 5 m
        // clear in front of the door — and a raised floor there stood as a block before its half)
        const ahead = (x - sb.at.x) * sb.at.dx + (z - sb.at.z) * sb.at.dz;
        if (ahead < 0.5 && H[i] < b.min.y + 3) return;
        // (not under the seal itself: the doorway between the posts stays the path's)
        if (x > b.min.x + 1 && x < b.max.x - 1 && z > b.min.z + 1 && z < b.max.z - 1) return;
        H[i] = top;
        raised++;
      });
    // THE WALL BESIDE THE DOOR COMES DOWN AS HILLSIDE (the lead's a2-line frame: "one tall vertical plane"): in front of
    // the posts' rims, on the arena's side, the ground falls from the lintel's top in two benches — 64°, a 55° setback,
    // 64° (all steeper than the walk limit: no foothold) — out to 10 m; never the doorway's front (the leaves' swing),
    // the path or a pad
    const pads = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
    const lo = alongX ? b.min.x : b.min.z;
    const hi = alongX ? b.max.x : b.max.z;
    const prof = (d: number) => (d < 2.4 ? (5 * d) / 2.4 : d < 3.4 ? 5 + 1.43 * (d - 2.4) : 6.43 + 2.05 * (d - 3.4));
    tc.forEachIn(rectXZ(Math.min(b.min.x, b.max.x) - 16, Math.min(b.min.z, b.max.z) - 16, Math.max(b.min.x, b.max.x) + 16, Math.max(b.min.z, b.max.z) + 16), (i, x, z) => {
      const t = alongX ? x : z;
      if (t > lo - 0.5 && t < hi + 0.5) return;
      if (t < lo - 14 || t > hi + 14) return;
      const ahead = (x - sb.at.x) * sb.at.dx + (z - sb.at.z) * sb.at.dz;
      const d = -ahead - 1;
      if (d < 0 || d > 10) return;
      if (info.pathD[i] <= PATH_SHOULDER + 0.5 || pads.some((p) => x >= p.x0 - 0.5 && x <= p.x1 + 0.5 && z >= p.z0 - 0.5 && z <= p.z1 + 0.5)) return;
      // (fading out sideways past 4 m beyond the posts at 52° — hillside coming down to the gate, not a wedge with 71° sides
      // (the lead's a2-line frame); still steeper than the walk limit: no foothold up to the lintel)
      const side = t < lo ? lo - t : t - hi;
      // (past the first 4 m only ground that is wall already — ≥ 3 m over the seal's foot: raised floor walled a pocket in)
      if (side > 4 && H[i] < b.min.y + 3) return;
      const tgt = top - prof(d) - Math.max(0, side - 4) * 1.3;
      if (tgt > H[i]) {
        H[i] = tgt;
        raised++;
      }
    });
  }
  return raised;
}

/** A vertex a body can stand at: one of the four grid cells round it slopes ≤ `deg` (its mean gradient) — the foot of
 *  a face, whose own neighbour steps and central difference see the face, is still the top of a walkable cell. */
function cellStandable(H: ArrayLike<number>, C: number, R: number, cs: number, i: number, deg = 52): boolean {
  const c = i % C;
  const r = (i - c) / C;
  const lim = Math.tan((deg * Math.PI) / 180);
  for (const [dr, dc] of [[0, 0], [0, -1], [-1, 0], [-1, -1]]) {
    const r0 = r + dr;
    const c0 = c + dc;
    if (r0 < 0 || c0 < 0 || r0 + 1 >= R || c0 + 1 >= C) continue;
    const k = r0 * C + c0;
    const sx = (H[k + 1] - H[k] + H[k + C + 1] - H[k + C]) / (2 * cs);
    const sz = (H[k + C] - H[k] + H[k + C + 1] - H[k + 1]) / (2 * cs);
    if (Math.hypot(sx, sz) <= lim) return true;
  }
  return false;
}

export function containmentRims(tc: TerrainComposer, info: ReliefInfo): void {
  const H = tc.heights;
  const cols = tc.cols;
  const N = H.length;
  const cs = tc.cellSize;
  const pathD = info.pathD;
  const layout = info.layout;
  const arenaGroups = info.arenaGroups;
  const containD = info.containD;
  const padsAndAnnexes = layout.stops.flatMap((s) => [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])]);
  const label = new Int8Array(N);
  for (let r = 0; r < tc.rows; r++) for (let c = 0; c < cols; c++) label[r * cols + c] = info.shelfIndex(tc.vx(c), tc.vz(r));
// RIMS (containment with the real motor's reach): every upper-side cell on a containment line (off the path
// corridor — the seal closes that — and off pads) stands ≥ CONTAIN.rule + 0.2 m above the highest standable low-side
// cell within CONTAIN.near m (side slopes, wall ledges and floor noise included); raised where it does not
{
  const NR = Math.ceil(CONTAIN.reachH / cs);
  // standable by either test (the steepest neighbour step, or the central-difference slope the heightfield reports)
  const standable = (i: number) => {
    const c = i % cols;
    let m = 0;
    for (const j of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols]) if (j >= 0 && j < H.length) m = Math.max(m, Math.abs(H[i] - H[j]));
    if (m <= Math.tan((50 * Math.PI) / 180) * cs) return true;
    const gx = c > 0 && c < cols - 1 ? (H[i + 1] - H[i - 1]) / (2 * cs) : 0;
    const gz = i - cols >= 0 && i + cols < H.length ? (H[i + cols] - H[i - cols]) / (2 * cs) : 0;
    if (Math.atan(Math.hypot(gx, gz)) <= (52 * Math.PI) / 180) return true;
    // (or a cell round it is ≤ 52°: the foot of a face — its vertex's neighbour test and central difference both see
    // the face, yet the walkable cell below it rises to that vertex and a body stands there; on the shelf's own ground
    // only, ≤ 4 m over its height — never the crest country high above, which nobody reaches from below)
    const r = (i - c) / cols;
    return H[i] <= info.shelf(tc.vx(c), tc.vz(r)) + 4 && cellStandable(H, cols, tc.rows, cs, i);
  };
  const lowStand = new Uint8Array(H.length);
  // (a line judged WITH Phase — its arena in a leg the player has Phase in — also stands over the walkable low ground
  // out to the Phase lip reach, by that table; none in legs 1–3)
  const phaseGa = phaseGroups(info);
  const lowStandP = new Uint8Array(phaseGa.length ? H.length : 0);
  const NRP = Math.ceil(KIT_PHASE.lipMax / cs);
  // reachable low ground only: the standable ground a walker reaches from the paths and pads (steps ≤ 2.5 m — a jump
  // up); the crest country above a slide band is standable too, but nobody reaches it from below — rims raised over it
  // stood in the high country as 7–20 m crest steps (the structures coder's 20-seed sweep: (−65, 156…162) on 11 seeds)
  {
    const walk = new Uint8Array(N);
    const q: number[] = [];
    for (let i = 0; i < N; i++) {
      if (!standable(i)) continue;
      const x = tc.vx(i % cols);
      const z = tc.vz(Math.floor(i / cols));
      if (pathD[i] <= 2 || padsAndAnnexes.some((p) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1)) {
        walk[i] = 1;
        q.push(i);
      }
    }
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      const c = i % cols;
      for (const j of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
        if (j < 0 || j >= N || walk[j] || !standable(j) || Math.abs(H[j] - H[i]) > 2.5) continue;
        walk[j] = 1;
        q.push(j);
      }
    }
    // (and on its own shelf's ground: a vertex labelled low but standing > 4 m over its shelf is the upper shelf's — a
    // cut wall's top vertex carrying the arena's label raised a line 8 m over the upper shelf itself: a 12 m tower)
    if (phaseGa.length) for (let i = 0; i < N; i++) if (walk[i] && containD[i] <= KIT_PHASE.lipMax + cs) lowStandP[i] = 1;
    for (let i = 0; i < N; i++) {
      if (!walk[i] || containD[i] > CONTAIN.reachH + cs) continue;
      if (H[i] > info.shelf(tc.vx(i % cols), tc.vz(Math.floor(i / cols))) + 4) {
        // (one level with an UPPER-labelled neighbour: the upper shelf's own ground)
        const c = i % cols;
        if ([c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols].some((j) => j >= 0 && j < N && label[j] > label[i] && Math.abs(H[j] - H[i]) < 0.6)) continue;
      }
      lowStand[i] = 1;
    }
  }
  const isPad = (x: number, z: number) => padsAndAnnexes.some((p) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1);
  const raise: [number, number][] = [];
  // a line cell on the river (above a containment fall) cannot be lifted: its top is the water's surface — the low
  // ground within reach comes DOWN to the surface − the margin instead (a plunge basin's bank, ≤ a metre or so)
  const rptsW = layoutRiver(layout).points;
  const surfaceAt = (x: number, z: number): number | null => {
    let best: { d: number; y: number } | null = null;
    for (let k = 0; k + 1 < rptsW.length; k++) {
      const a = rptsW[k];
      const b2 = rptsW[k + 1];
      if (Math.abs(a.y - b2.y) > 1.5) continue; // (not across a fall)
      const sn = segNear(a.x, a.z, b2.x, b2.z, x, z);
      if (sn.d < riverWidthAt(layout, a.z, a.x) / 2 && (!best || sn.d < best.d)) best = { d: sn.d, y: a.y + (b2.y - a.y) * sn.t };
    }
    return best ? best.y : null;
  };
  const lowerTo = new Float64Array(N).fill(Infinity);
  // (a line cell under a sight line raised to pad + rule + 0.2 — the cell itself only, no tilt round it)
  const padRaise = new Set<number>();
  // (under the sight lines to the hilltop the line is not lifted either: the low ground comes down instead)
  const sightsR = sightLines(layout);
  const inSight = (x: number, z: number) => sightsR.some(([ax, az, bx, bz]) => segNear(ax, az, bx, bz, x, z).d < 10);
  for (let r = 0; r < tc.rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (containD[i] > 0 || pathD[i] <= PATH_SHOULDER + 0.2) continue;
      const gi = label[i];
      // the upper side of the line only
      if (!arenaGroups.some((ga) => gi > ga && [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols].some((j) => j >= 0 && j < N && label[j] <= ga))) continue;
      const x = tc.vx(c);
      const z = tc.vz(r);
      if (isPad(x, z)) continue;
      let need = -Infinity;
      let needPad = -Infinity;
      const sY0 = surfaceAt(x, z);
      const sY = sY0 !== null && sY0 > H[i] + 0.3 ? sY0 : inSight(x, z) ? H[i] : null; // (under the upper reach's water, or under a sight line)
      for (let dr = -NR; dr <= NR; dr++)
        for (let dc = -NR; dc <= NR; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= tc.rows || cc < 0 || cc >= cols || Math.hypot(dr, dc) * cs > CONTAIN.reachH) continue;
          const j = rr * cols + cc;
          if (!lowStand[j] || !arenaGroups.some((ga) => label[j] <= ga && gi > ga)) continue;
          if (sY !== null) {
            // (under a sight line a PAD within reach is never lowered: the line itself comes up to pad + rule + 0.2 —
            // the lead: the rule stays 8.2 everywhere; today's A3, seed 42, stood at 8.00 over its pad's edge)
            if (sY0 === null && Math.hypot(dr, dc) * cs <= CONTAIN.near && isPad(tc.vx(cc), tc.vz(rr))) needPad = Math.max(needPad, H[j] + CONTAIN.rule + 0.2);
            const to = Math.min(sY, H[i]) - CONTAIN.rule - 0.25; // (the lip's own bed where the reach ends short of it)
            // (≤ 1.5 m down — a basin's bank, never a pit — and dry ground only)
            if (H[j] > to && H[j] - to <= 1.5 && !isPad(tc.vx(cc), tc.vz(rr)) && pathD[j] > PATH_SHOULDER + 0.2 && surfaceAt(tc.vx(cc), tc.vz(rr)) === null) lowerTo[j] = Math.min(lowerTo[j], to);
            continue;
          }
          if ((globalThis as any).__RIMDBG && H[j] + CONTAIN.rule + 0.2 > need && Math.abs(x - 2) < 5 && Math.abs(z - 250) < 5) console.log('RIMSRC', x, z, tc.vx(cc), tc.vz(rr), H[j].toFixed(2), label[j], info.shelf(tc.vx(cc), tc.vz(rr)).toFixed(1));
          need = Math.max(need, H[j] + CONTAIN.rule + 0.2);
        }
      if (sY === null && phaseGa.some((ga) => gi > ga && [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols].some((j) => j >= 0 && j < N && label[j] <= ga)))
        for (let dr = -NRP; dr <= NRP; dr++)
          for (let dc = -NRP; dc <= NRP; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            const dist = Math.hypot(dr, dc) * cs;
            if (rr < 0 || rr >= tc.rows || cc < 0 || cc >= cols || dist <= CONTAIN.reachH || dist > KIT_PHASE.lipMax + cs) continue;
            const j = rr * cols + cc;
            if (!lowStandP[j] || !phaseGa.some((ga) => label[j] <= ga && gi > ga)) continue;
            const lp = KIT_PHASE.lip(Math.max(0, dist - cs));
            if (lp === -Infinity) continue;
            need = Math.max(need, H[j] + lp + LINE_TOP_MARGIN_MIRROR + 0.2);
          }
      if (sY === null && need > H[i]) raise.push([i, need]);
      // (only the rims' own 0.2 m slack: a deficit of more than 0.3 m under a sight line stays a reported finding — lifting
      // a lone cell by metres walled off a hollow beside the journey's A2)
      else if (sY !== null && needPad > H[i] && needPad - H[i] <= 0.3) {
        raise.push([i, needPad]);
        padRaise.add(i);
      }
    }
  // IN FRONT OF A SEAL: where a seal stands up its path past the step crossing, the cut floor between them is the
  // arena's ground (upper group by label): every other upper-group cell within a chain's reach stands ≥ 8.2 m over it
  for (const sb of sealBoxes(layout, info)) {
    const s0 = sb.at;
    const ga = label[Math.round((s0.z - s0.dz * 6 - tc.originZ) / cs) * cols + Math.round((s0.x - s0.dx * 6 - tc.originX) / cs)];
    const front: [number, number][] = []; // [vertex, floor height]
    for (let u = 0.5; u <= 10; u += 1) {
      const fx = s0.x - s0.dx * u;
      const fz = s0.z - s0.dz * u;
      const fi = Math.round((fz - tc.originZ) / cs) * cols + Math.round((fx - tc.originX) / cs);
      if (fi < 0 || fi >= N || label[fi] <= ga) break;
      front.push([fi, H[fi]]);
    }
    if (!front.length) continue;
    if ((globalThis as any).__RIMDBG) console.log('RIMSEAL', sb.arena, JSON.stringify(s0), JSON.stringify(front.map(([fi, fh]) => [tc.vx(fi % cols), tc.vz(Math.floor(fi / cols)), +fh.toFixed(2)])));
    const NR2 = Math.ceil(CONTAIN.reachH / cs);
    for (const [fi, fh] of front) {
      const fc = fi % cols;
      const fr = (fi - fc) / cols;
      for (let dr = -NR2; dr <= NR2; dr++)
        for (let dc = -NR2; dc <= NR2; dc++) {
          const rr = fr + dr;
          const cc = fc + dc;
          if (rr < 0 || rr >= tc.rows || cc < 0 || cc >= cols || Math.hypot(dr, dc) * cs > CONTAIN.reachH) continue;
          const k = rr * cols + cc;
          if (label[k] <= ga || pathD[k] <= PATH_SHOULDER + 0.2 || isPad(tc.vx(cc), tc.vz(rr))) continue;
          raise.push([k, fh + CONTAIN.rule + 0.2]);
        }
    }
  }
  // NO RAISED RIM (the lead's ruling: no blade of rock): a cell short of the margin lifts the UPPER SHELF behind it — a
  // tilt of its deficit fading over 12 m back from the lip (≤ 1–2 m over 12 m: a lip that leans out, never a ridge);
  // paths and pads keep their height
  const RB = Math.ceil(12 / cs);
  const lift = new Float32Array(N).fill(-Infinity);
  // (never the water: the river's course ± its half-width + 1 m, the pond + 3 m)
  const rpts = layoutRiver(layout).points;
  const pond = layout.pond;
  const wetAt = (x: number, z: number) => {
    if (((x - pond.centre[0]) / (pond.rx + 3)) ** 2 + ((z - pond.centre[1]) / (pond.rz + 3)) ** 2 < 1) return true;
    for (let k = 0; k + 1 < rpts.length; k++) if (segNear(rpts[k].x, rpts[k].z, rpts[k + 1].x, rpts[k + 1].z, x, z).d < riverWidthAt(layout, rpts[k].z, rpts[k].x) / 2 + 1) return true;
    return false;
  };
  for (const [i, v] of raise) {
    const def = v - H[i];
    if (!(def > 0)) continue;
    if ((globalThis as any).__RIMDBG && Math.abs(tc.vx(i % cols) - 2) < 6 && Math.abs(tc.vz(Math.floor(i / cols)) - 250) < 6) console.log('RIMRAISE', tc.vx(i % cols), tc.vz(Math.floor(i / cols)), H[i].toFixed(2), v.toFixed(2));
    const c0 = i % cols;
    const r0 = (i - c0) / cols;
    for (let dr = -RB; dr <= RB; dr++)
      for (let dc = -RB; dc <= RB; dc++) {
        const rr = r0 + dr;
        const cc = c0 + dc;
        if (rr < 0 || rr >= tc.rows || cc < 0 || cc >= cols) continue;
        const dist = Math.hypot(dr, dc) * cs;
        if (dist > 12) continue;
        const j = rr * cols + cc;
        if (label[j] !== label[i] || pathD[j] <= PATH_SHOULDER + 0.2 || isPad(tc.vx(cc), tc.vz(rr))) continue;
        // (a TARGET height, not an increment: the tilt plane through the needed height at the lip — re-run rims passes
        // compounded increments into 8 m towers over the cut walls, the a2-line frame's peak)
        const l = v - def * (dist / 12);
        if (l <= lift[j] || wetAt(tc.vx(cc), tc.vz(rr)) || (inSight(tc.vx(cc), tc.vz(rr)) && !(j === i && padRaise.has(i)))) continue;
        lift[j] = l;
      }
  }
  for (let j = 0; j < N; j++) if (lift[j] > H[j]) H[j] = lift[j];
  for (let j = 0; j < N; j++) if (lowerTo[j] < H[j]) H[j] = lowerTo[j];
}

}

/** The relief info of a composer `ascentRelief` shaped. */
export const RELIEF = new WeakMap<TerrainComposer, ReliefInfo>();

// ---------------------------------------------------------------------------------------------- water
export interface AscentWater {
  /** The whole course as ONE record (the carve's reference). DO NOT emit it as level water: its surface interpolates down
   *  every fall — a sloping sheet the motor swims and water-jumps up (the Opus re-review's B1 / B2). Emit `reaches`. */
  river: River;
  /** THE LEVEL'S RIVER: the course split at every fall — each reach ends ≥ its half-width short of a lip (its round end
   *  cap reaches the lip, never past it) and the next starts in the plunge pool. No surface crosses a fall. */
  reaches: River[];
  /** Every fall (the pond spill included): its lip (upper surface), its foot (the pool's surface), the flow direction
   *  (unit, x / z), half its width, its drop — `Level.falls` (World Art draws the waterfall from it). */
  falls: AscentFall[];
  /** South of this z (behind the spawn's gate) the river runs in a closed culvert through the rock: no way on. */
  closedBelowZ: number | null;
  pond: River;
  depths: number[];
  /** Plunge pools of the falls (centre, drop): the two biggest are proposed as deep-water hazards. */
  plunges: { x: number; z: number; drop: number; hazard: boolean }[];
  /** What `roughenCliffs` did to the cliff faces (skyline, buttresses, paint). */
  rough: CliffRoughening;
}

/** A ravine's sheer wall height (m over its floor): above it the sides lean back (out of every reach: 6.7 m). */
export const RAVINE_SHEER = 7.5;
/** The group id of the cut walls (plain kick walls of the slot ravine and the free cut: tag 'runnable'). */
export const CUT_WALL_GROUP = 9101;

/** A fall (the captain's `Fall`, `Level.falls`). */
/** A fall, and whether it stands on a hard line (its lip or foot within 8 m of a containment line). */
export type AscentFall = Fall & { boundary?: boolean };

/** Split a course record at its falls (see `AscentWater.reaches`). */
function splitAtFalls(river: River, fallAfter: Set<number>, sheetClear: (lip: { x: number; y: number }) => boolean = () => false, grid?: { originX: number; originZ: number; cellSize: number }): { reaches: River[]; falls: AscentFall[] } {
  const reaches: River[] = [];
  const falls: AscentFall[] = [];
  const P = river.points;
  let cur: { pts: { x: number; y: number }[]; w: number[]; s: number[] } = { pts: [], w: [], s: [] };
  const push = (k: number) => {
    cur.pts.push(P[k]);
    cur.w.push(river.widths[k]);
    cur.s.push(flatNext !== null ? Math.min(flatNext, river.surfaceY[k] + 0) : river.surfaceY[k]);
    if (flatNext !== null) cur.s[cur.s.length - 1] = flatNext;
    flatNext = null;
  };
  const close = () => {
    if (cur.pts.length >= 2) reaches.push({ points: cur.pts, widths: cur.w, surfaceY: cur.s, flow: river.flow });
    cur = { pts: [], w: [], s: [] };
  };
  let startAt: { k: number; pt: { x: number; y: number }; s: number; w: number; pre?: { x: number; y: number } } | null = null;
  // (a pool reach given a first point below its sheet stays flat to its next course point: the bend at its old start
  // stood as kerbs on the water a runner meets)
  let flatNext: number | null = null;
  for (let k = 0; k < P.length; k++) {
    if (startAt && k <= startAt.k) {
      if (k === startAt.k) {
        if (startAt.pre) {
          cur.pts.push(startAt.pre);
          cur.w.push(startAt.w);
          cur.s.push(startAt.s);
          flatNext = startAt.s;
        }
        cur.pts.push(startAt.pt);
        cur.w.push(startAt.w);
        cur.s.push(startAt.s);
        startAt = null;
      }
      continue;
    }
    push(k);
    if (!fallAfter.has(k) || k + 1 >= P.length) continue;
    // the lip: P[k]; pull the reach's end back by its half-width + 0.3 m along the flow
    const hw = river.widths[k] / 2;
    const back = hw + 0.3;
    const prev = k > 0 ? P[k - 1] : P[k];
    let dx = P[k].x - prev.x;
    let dz = P[k].y - prev.y;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    // drop the points within `back` of the lip, end at the pulled-back point
    cur.pts.pop();
    cur.w.pop();
    cur.s.pop();
    while (cur.pts.length > 0 && Math.hypot(cur.pts[cur.pts.length - 1].x - P[k].x, cur.pts[cur.pts.length - 1].y - P[k].y) < back) {
      cur.pts.pop();
      cur.w.pop();
      cur.s.pop();
    }
    // THE LIP ON THE GRID (the user: "the waterfall sits a bit off of the cliff … the water stream isnt levitating"): the
    // terrain breaks only between its 2 m vertex rows, so a lip line across the grid's diagonal can never carry a sheer
    // face under the curtain — the face stood 3 m behind it to 0.9 m in front. The curtain's line is put ON a vertex
    // row (or column): across the fall's own direction snapped to the nearer grid axis, at the first row at or past the
    // upper water's round tip; the upper reach ends so its round cap stops 0.1 m short of that line (its centre straight
    // back along the line's normal from the lip's centre); `lipShelf` then carries the bed out to the line and drops the
    // face at it
    let end = { x: P[k].x - dx * back, y: P[k].y - dz * back };
    let snapped: { lip: { x: number; z: number }; dir: { x: number; z: number } } | null = null;
    // (a brook's fall — under 4 m wide — stays on its course: its lip within a cell of a mill's footing, the grid's row
    // moved the footing's ground)
    if (grid && hw >= 2) {
      const fx0 = P[k + 1].x - P[k].x;
      const fz0 = P[k + 1].y - P[k].y;
      const fl0 = Math.hypot(fx0, fz0);
      const fdx0 = fl0 >= 1 ? fx0 / fl0 : dx;
      const fdz0 = fl0 >= 1 ? fz0 / fl0 : dz;
      const zAxis = Math.abs(fdz0) >= Math.abs(fdx0);
      const sd = Math.sign(zAxis ? fdz0 : fdx0) || 1;
      const ax = zAxis ? { x: 0, z: sd } : { x: sd, z: 0 };
      const o = zAxis ? grid.originZ : grid.originX;
      const c = zAxis ? P[k].y : P[k].x;
      let row = o + Math.round((c - o) / grid.cellSize) * grid.cellSize;
      // (of the two rows at the lip, the one whose plumb foot lies nearer where the plunge reach starts — the structures
      // coder's validator wants the foot within that reach's half-width + 1 m; a course that turns at its foot)
      {
        const tr = Math.min(2.4, Math.max(0.5, fl0));
        const S = P[k + 1];
        const footD = (rw: number) => (zAxis ? Math.hypot(P[k].x - S.x, rw + sd * tr - S.y) : Math.hypot(rw + sd * tr - S.x, P[k].y - S.y));
        const alt = row + sd * grid.cellSize;
        if (footD(alt) + 1.5 < footD(row) && Math.abs(alt - c) < grid.cellSize + 1e-6) row = alt;
      }
      const cosA = dx * ax.x + dz * ax.z;
      if (cosA > 0.5) {
        // (the reach stays straight on its course — a bend at its end stood as kerbs on the water a runner meets — and
        // ends where its round cap stops 0.1 m short of the line; the curtain is centred where that stream meets the
        // line: the cap's farthest point along the axis lies on the end's own axis line)
        const endA = (zAxis ? end.y : end.x) * sd;
        const e = (row * sd - hw - 0.1 - endA) / cosA;
        end = { x: end.x + dx * e, y: end.y + dz * e };
        snapped = { lip: zAxis ? { x: end.x, z: row } : { x: row, z: end.y }, dir: ax };
      }
    }
    // the next reach starts in the plunge pool ≥ 2 m out from the foot (its round cap reaches back to the face; a centre
    // point at the foot would sit on the face's lowest vertices)
    const fx = P[k + 1].x;
    const fz = P[k + 1].y;
    let j = k + 1;
    // (far enough that its round cap — radius its half-width — ends 2.2 m past the lip: no overlap with the upper reach,
    // and World Art's sheet, whose foot meets that cap, lands beyond the face's 2 m grid cell — at 0.5 m its middle
    // stood inside the face: the pale dome in front of the pond's waterfall)
    // (a sheet ≥ 12 m wide only — the pond's waterfall: the river's falls keep their pools as the real-motor falls test
    // proved them)
    const off = Math.max(2, river.widths[k + 1] / 2 - Math.hypot(P[k + 1].x - P[k].x, P[k + 1].y - P[k].y) + (river.widths[k + 1] >= 12 || sheetClear(P[k]) ? 2.2 : 0.5));
    while (j + 1 < P.length && Math.hypot(P[j + 1].x - fx, P[j + 1].y - fz) < off && !fallAfter.has(j)) j++;
    if (j + 1 < P.length && !fallAfter.has(j)) {
      const nx = P[j + 1].x - P[j].x;
      const nz = P[j + 1].y - P[j].y;
      const nl = Math.hypot(nx, nz) || 1;
      const need = off - Math.hypot(P[j].x - fx, P[j].y - fz);
      const t = clamp(need / nl, 0, 1);
      startAt = { k: j, pt: { x: P[j].x + nx * t, y: P[j].y + nz * t }, s: river.surfaceY[j] + (river.surfaceY[j + 1] - river.surfaceY[j]) * t, w: river.widths[j] };
    }
    // (a course that turns at its foot — its plunge reach starting more than its half-width + 0.9 m from the plumb
    // foot, the structures coder's validator's "foot at a lower reach's start": the plunge reach is given a first point
    // straight below the sheet, its half-width + 0.6 m past the lip's line (its round cap ends 0.6 m past it, clear of
    // the upper water), at the pool's own level, then runs on to its course; with no pool reach to start, the fall stays
    // on the course: the lip shelf still carries its stream over rock, its face the grid's diagonal (reported))
    if (snapped) {
      const S = startAt ? startAt.pt : P[k + 1];
      const sw = (startAt ? startAt.w : river.widths[k + 1]) / 2;
      const tr = Math.min(2.4, Math.max(0.5, Math.hypot(P[k + 1].x - P[k].x, P[k + 1].y - P[k].y)));
      if (Math.hypot(snapped.lip.x + snapped.dir.x * tr - S.x, snapped.lip.z + snapped.dir.z * tr - S.y) > sw + 0.9) {
        if (startAt) {
          const pre = { x: snapped.lip.x + snapped.dir.x * (sw + 0.6), y: snapped.lip.z + snapped.dir.z * (sw + 0.6) };
          if (Math.hypot(pre.x - S.x, pre.y - S.y) > 1) startAt.pre = pre;
        } else {
          snapped = null;
          end = { x: P[k].x - dx * back, y: P[k].y - dz * back };
        }
      }
    }
    cur.pts.push(end);
    cur.w.push(river.widths[k]);
    cur.s.push(river.surfaceY[k]);
    close();
    // (the sheet stands across the DROP — lip → foot — not across the flow into the lip: the spill leaves the pond 50°
    // off its incoming course, and a sheet across that course lay half over the pond's water — its dry edge stood as
    // cones through the curtain)
    const fdx = P[k + 1].x - P[k].x;
    const fdz = P[k + 1].y - P[k].y;
    const fdl = Math.hypot(fdx, fdz);
    if (snapped) {
      const travel = Math.min(2.4, Math.max(0.5, fdl));
      const foot = { x: snapped.lip.x + snapped.dir.x * travel, z: snapped.lip.z + snapped.dir.z * travel };
      falls.push({
        lip: { x: snapped.lip.x, y: river.surfaceY[k], z: snapped.lip.z },
        foot: { x: foot.x, y: river.surfaceY[k + 1], z: foot.z },
        dir: snapped.dir,
        halfWidth: hw,
        drop: river.surfaceY[k] - river.surfaceY[k + 1],
      });
    } else
    falls.push({
      lip: { x: P[k].x, y: river.surfaceY[k], z: P[k].y },
      foot: { x: P[k + 1].x, y: river.surfaceY[k + 1], z: P[k + 1].y },
      dir: fdl >= 1 ? { x: fdx / fdl, z: fdz / fdl } : { x: dx, z: dz },
      halfWidth: hw,
      drop: river.surfaceY[k] - river.surfaceY[k + 1],
    });
  }
  close();
  return { reaches, falls };
}

/**
 * THE FALLS' HAZARDS — one rule for the preview AND the real level (`buildAscent`): a FALL IS A WALL; water never makes a
 * step climbable. Per fall: the upper river's last 3 m before the lip (a swimmer swept to the lip is returned to safe
 * ground), the pool's first 4 m under the face (no launch from the foot of a fall), and the plunge pools proposed as
 * deep water (`plunges[].hazard`). Each box tops out 0.25 m over its water's surface: banks above the water stay safe.
 */
/** A fall at least this tall (m) is a wall to the real motor from its pool with no zone (measured: 0 of 180 runs per
 *  fall ≥ 9 m; the 4.3 m fall was climbed once): below it a fall on a hard line gets a plunge zone. */
export const FALL_NEEDS_ZONE = 8;
/** The mouths' numbers: the last `ease` m of a reach meeting still water ease to its level and widen to `widen` ×. */
export const MOUTH = { ease: 12, widen: 1.8 } as const;
/**
 * Clip every reach at the pond's outline (the ellipse): the parts inside are dropped, a reach entering ends ON the
 * shoreline, one leaving starts on it; each such end takes the pond's level exactly and, over MOUTH.ease m (resampled
 * every 2 m), eases its surface to it (never rising downstream) and widens to MOUTH.widen ×. Reaches clear of the pond
 * are returned as they are.
 */
/**
 * FLAT AT EVERY BEND (the water-run rule): core's `waterAt` reads the NEAREST segment, so where two sloping segments meet
 * at a bend the inside of the bend flips between them — a sawtooth a runner trips on. At every interior vertex that turns
 * by more than 3°, the water is held at the vertex's level for half its width + 1 m on both sides (two points inserted,
 * the slope taken further along; the surface only rises, never above the upstream level). Modifies `rv` in place.
 */
/**
 * THE SURFACE A RUNNER MEETS (the water-run rule), per flowing record:
 *  - no segment steeper than 9° (a "riffle" steeper than that — the A1 wading reach's 2.6 m in 5 m — spreads upstream over
 *    the segments before it, never below the downstream level);
 *  - on a curve the slope stays under 0.02 m / (half-width × turn): core's `waterAt` takes the nearest segment, so on the
 *    inside of a bend it flips between two — sloping segments make a step; the excess goes to the nearest sloping,
 *    straighter segments (flat runs stay flat);
 *  - at a mouth on the pond the widening is at the pond's level (the ribbon beside its end overlaps the pond's).
 * The end levels stay; the surface never rises downstream. Modifies `rv` in place.
 */
export function gradeWater(rv: River, pond: AscentLayout['pond']): void {
  if (rv.flow === 0 || rv.points.length < 2) return;
  const n = rv.points.length;
  const P = rv.points;
  const Y = rv.surfaceY;
  const len = (j: number) => Math.hypot(P[j + 1].x - P[j].x, P[j + 1].y - P[j].y);
  const turnAt = (k: number) => {
    if (k <= 0 || k >= n - 1) return 0;
    const ax = P[k].x - P[k - 1].x;
    const az = P[k].y - P[k - 1].y;
    const bx = P[k + 1].x - P[k].x;
    const bz = P[k + 1].y - P[k].y;
    const la = Math.hypot(ax, az);
    const lb = Math.hypot(bx, bz);
    return la > 1e-6 && lb > 1e-6 ? Math.acos(clamp((ax * bx + az * bz) / (la * lb), -1, 1)) : 0;
  };
  // the mouth's widening at the pond's level
  const end = P[n - 1];
  const onShore = Math.abs(Math.sqrt(((end.x - pond.centre[0]) / pond.rx) ** 2 + ((end.y - pond.centre[1]) / pond.rz) ** 2) - 1) < 0.05;
  if (onShore && Math.abs(Y[n - 1] - pond.surfaceY) < 0.02)
    for (let k = n - 2; k >= 0 && rv.widths[k] > rv.widths[0] + 0.01; k--) Y[k] = pond.surfaceY;
  const T9 = Math.tan((9 * Math.PI) / 180);
  // a riffle steeper than 9°: spread over just enough of the run upstream, anchored at both ends (the level below it and
  // the level where the spread starts stay — a wading reach keeps its level)
  for (let j = 0; j < n - 1; j++) {
    if (Y[j] - Y[j + 1] <= len(j) * T9 + 1e-6) continue;
    const bot = Y[j + 1];
    let k0 = j;
    let acc = len(j);
    while (k0 > 0 && acc * T9 < Y[k0] - bot) {
      k0--;
      acc += len(k0);
    }
    const top = Y[k0];
    let run = 0;
    for (let k = k0; k < j; k++) {
      run += len(k);
      Y[k + 1] = Math.min(Y[k + 1], top - (top - bot) * (run / acc));
    }
  }
  // on a curve: the slope under 0.02 m / (half-width × turn); the excess goes to the nearest sloping, straighter segments
  // within 12 segments (the levels between move with it; the reach's ends stay)
  const cap = (j: number) => {
    const hw = Math.max(rv.widths[j], rv.widths[j + 1]) / 2;
    const th = Math.max(turnAt(j), turnAt(j + 1));
    const curve = th > (3 * Math.PI) / 180 ? 0.02 / Math.max(1e-3, hw * Math.sin(th)) : Infinity;
    return len(j) * Math.min(T9, curve);
  };
  const d = Array.from({ length: n - 1 }, (_, j) => Math.max(0, Y[j] - Y[j + 1]));
  const sloping = d.map((v) => v > 1e-6);
  for (let j = 0; j < n - 1; j++) {
    let excess = d[j] - cap(j);
    if (excess <= 1e-6) continue;
    d[j] -= excess;
    // (inside its own sloping run only: a flat run between — a wading reach, the water beside a pad — keeps its level)
    let loOpen = true;
    let hiOpen = true;
    for (let r = 1; r <= 12 && excess > 1e-6; r++)
      for (const q of [j - r, j + r]) {
        if (q < 0 || q >= n - 1 || excess <= 1e-6) continue;
        if (!sloping[q]) {
          if (q < j) loOpen = false;
          else hiOpen = false;
        }
        if ((q < j && !loOpen) || (q > j && !hiOpen)) continue;
        const room = cap(q) - d[q];
        if (room <= 1e-6) continue;
        const t = Math.min(room, excess);
        d[q] += t;
        excess -= t;
      }
    d[j] += excess; // (no room near: what is left stays)
  }
  for (let j = 0; j < n - 1; j++) Y[j + 1] = Y[j] - d[j];
}

/**
 * THE BED FOLLOWS A LOWERED SURFACE: wherever `after`'s surface lies below `before`'s, the channel's ground (within the
 * half-width) comes down by the same amount — the water keeps its depth, no bed stands out of it.
 */
export function keepDepth(tc: TerrainComposer, before: River, after: River): void {
  const H = tc.heights;
  const bi = new RiverIndex(before, 2);
  const ai = new RiverIndex(after, 2);
  const hw = Math.max(...after.widths) / 2;
  const xs = after.points.map((q) => q.x);
  const zs = after.points.map((q) => q.y);
  tc.forEachIn(rectXZ(Math.min(...xs) - hw, Math.min(...zs) - hw, Math.max(...xs) + hw, Math.max(...zs) + hw), (i, x, z) => {
    const a = ai.sample(x, z);
    const b = bi.sample(x, z);
    if (!a || !b || a.dist > a.halfWidth) return;
    const dy = b.surfaceY - a.surfaceY;
    if (dy > 0.005 && H[i] < b.surfaceY) H[i] -= dy;
  });
}

export function flatBends(rv: River): void {
  if (rv.flow === 0 || rv.points.length < 3) return;
  const P = rv.points.map((q) => ({ ...q }));
  const W = [...rv.widths];
  const Y = [...rv.surfaceY];
  const outP: { x: number; y: number }[] = [P[0]];
  const outW: number[] = [W[0]];
  const outY: number[] = [Y[0]];
  for (let k = 1; k + 1 < P.length; k++) {
    const a = P[k - 1];
    const v = P[k];
    const c = P[k + 1];
    const la = Math.hypot(v.x - a.x, v.y - a.y);
    const lc = Math.hypot(c.x - v.x, c.y - v.y);
    const turn = la > 1e-6 && lc > 1e-6 ? Math.acos(clamp(((v.x - a.x) * (c.x - v.x) + (v.y - a.y) * (c.y - v.y)) / (la * lc), -1, 1)) : 0;
    const pad = W[k] / 2 + 1;
    const T9 = Math.tan((9 * Math.PI) / 180);
    // (a pad only where the shortened segment stays ≤ 9°: never squeeze a long riffle's drop into a step)
    const preOk = la > pad * 2 + 1 && (outY[outY.length - 1] - Y[k]) <= T9 * (la - pad);
    const postOk = lc > pad * 2 + 1 && (Y[k] - Y[k + 1]) <= T9 * (lc - pad);
    if (turn > (3 * Math.PI) / 180 && (preOk || postOk)) {
      if (preOk) {
        const ta = 1 - pad / la;
        outP.push({ x: a.x + (v.x - a.x) * ta, y: a.y + (v.y - a.y) * ta });
        outW.push(W[k - 1] + (W[k] - W[k - 1]) * ta);
        outY.push(Math.min(outY[outY.length - 1], Y[k]));
      }
      outP.push(v);
      outW.push(W[k]);
      outY.push(Math.min(outY[outY.length - 1], Y[k]));
      if (postOk) {
        const tc = pad / lc;
        outP.push({ x: v.x + (c.x - v.x) * tc, y: v.y + (c.y - v.y) * tc });
        outW.push(W[k] + (W[k + 1] - W[k]) * tc);
        outY.push(Math.min(outY[outY.length - 1], Y[k]));
      }
    } else {
      outP.push(v);
      outW.push(W[k]);
      outY.push(Math.min(outY[outY.length - 1], Y[k]));
    }
  }
  outP.push(P[P.length - 1]);
  outW.push(W[W.length - 1]);
  outY.push(Math.min(outY[outY.length - 1], Y[Y.length - 1]));
  rv.points = outP;
  rv.widths = outW;
  rv.surfaceY = outY;
}

/**
 * NOTHING HIDDEN UNDER THE SURFACE (the water-run rule): across every record (every 1 m along it, from its centre out to
 * each bank at 0.5 m steps), where the bed rises to within 0.3 m of the surface and then falls away again further out —
 * a bar, a lip under the water — the bar's vertices come down to the depth beyond it (at most 0.4 m under the surface).
 * Never within 3 m of a fall's lip or foot. Returns the vertices lowered.
 */
export function noBars(tc: TerrainComposer, recs: readonly River[], falls: readonly Fall[], reach = 0.3): number {
  const H = tc.heights;
  const cs = tc.cellSize;
  const vi = (x: number, z: number) => clamp(Math.round((z - tc.originZ) / cs), 0, tc.rows - 1) * tc.cols + clamp(Math.round((x - tc.originX) / cs), 0, tc.cols - 1);
  const nearFall = (x: number, z: number) => falls.some((f) => Math.hypot(f.lip.x - x, f.lip.z - z) < 3 || Math.hypot(f.foot.x - x, f.foot.z - z) < 3);
  let lowered = 0;
  for (const rv of recs) {
    const ix = new RiverIndex(rv);
    for (let k = 0; k + 1 < rv.points.length; k++) {
      const A = rv.points[k];
      const B = rv.points[k + 1];
      const L = Math.hypot(B.x - A.x, B.y - A.y);
      if (L < 1e-6) continue;
      const ux = (B.x - A.x) / L;
      const uz = (B.y - A.y) / L;
      for (let t = 0; t < L; t += 1) {
        const cx = A.x + ux * t;
        const cz = A.y + uz * t;
        if (nearFall(cx, cz)) continue;
        const hw = (rv.widths[k] + (rv.widths[k + 1] - rv.widths[k]) * (t / L)) / 2;
        for (const side of [-1, 1]) {
          const samples: { i: number; d: number; sy: number }[] = [];
          for (let u = 0; u <= hw; u += 0.5) {
            const x = cx - uz * u * side;
            const z = cz + ux * u * side;
            const h = ix.sample(x, z);
            if (!h || h.dist > h.halfWidth) break;
            const i = vi(x, z);
            samples.push({ i, d: h.surfaceY - H[i], sy: h.surfaceY });
          }
          for (let a = 0; a < samples.length; a++) {
            if (samples[a].d <= 0 || samples[a].d >= reach) continue;
            const deeper = samples.slice(a + 1).find((q) => q.d > samples[a].d + 0.05);
            if (!deeper) continue;
            const want = samples[a].sy - Math.min(0.4, deeper.d);
            if (H[samples[a].i] > want) {
              H[samples[a].i] = want;
              lowered++;
            }
          }
        }
      }
    }
  }
  return lowered;
}

/**
 * THE POND'S SHORE A RUNNER CAN LEAVE AND ENTER (the water-run rule: a step ≤ 0.34 m, a ramp ≤ 25° or a clear drop ≥ 1 m
 * — never an ambiguous lip): the dry ground within 3 m of the pond's waterline (the ellipse) stands no higher than a
 * 25° ramp from the surface — never on a path, a pad or within 14 m of a hard line. Returns the vertices lowered.
 */
export function pondShoreRamp(tc: TerrainComposer, info: ReliefInfo, pondRec: River, pond: AscentLayout['pond']): number {
  const H = tc.heights;
  const sy = pond.surfaceY;
  const ramp = Math.tan((24 * Math.PI) / 180);
  const pads = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const ix = new RiverIndex(pondRec, 4);
  let lowered = 0;
  const R = Math.max(pond.rx, pond.rz) + 6;
  tc.forEachIn(rectXZ(pond.centre[0] - R, pond.centre[1] - R, pond.centre[0] + R, pond.centre[1] + R), (i, x, z) => {
    const qq = Math.sqrt(((x - pond.centre[0]) / pond.rx) ** 2 + ((z - pond.centre[1]) / pond.rz) ** 2);
    if (qq <= 1) return;
    const d = (qq - 1) * Math.min(pond.rx, pond.rz);
    if (d > 3 || info.pathD[i] <= PATH_SHOULDER + 0.5 || info.containD[i] <= 14) return;
    if (pads.some((p) => x >= p.x0 - 1 && x <= p.x1 + 1 && z >= p.z0 - 1 && z <= p.z1 + 1)) return;
    const h = ix.sample(x, z);
    if (h && h.dist <= h.halfWidth) return;
    const cap = sy + 0.03 + ramp * d;
    if (H[i] > cap) {
      H[i] = cap;
      lowered++;
    }
  });
  return lowered;
}

export function mouthReaches(reaches: River[], pond: AscentLayout['pond']): River[] {
  const q = (x: number, z: number) => ((x - pond.centre[0]) / pond.rx) ** 2 + ((z - pond.centre[1]) / pond.rz) ** 2;
  const out: River[] = [];
  for (const rv of reaches) {
    const n = rv.points.length;
    if (!rv.points.some((p) => q(p.x, p.y) <= 1)) {
      out.push(rv);
      continue;
    }
    // pieces outside the outline, each end on the shoreline where it meets it
    let cur: { p: { x: number; y: number }[]; w: number[]; s: number[]; startMouth: boolean } | null = null;
    const pieces: { p: { x: number; y: number }[]; w: number[]; s: number[]; startMouth: boolean; endMouth: boolean }[] = [];
    const cross = (a: number, b: number) => {
      let lo = 0;
      let hi = 1;
      const A = rv.points[a];
      const B = rv.points[b];
      const inA = q(A.x, A.y) <= 1;
      for (let it = 0; it < 30; it++) {
        const m = (lo + hi) / 2;
        const inM = q(A.x + (B.x - A.x) * m, A.y + (B.y - A.y) * m) <= 1;
        if (inM === inA) lo = m;
        else hi = m;
      }
      const t = (lo + hi) / 2;
      return { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, w: rv.widths[a] + (rv.widths[b] - rv.widths[a]) * t };
    };
    for (let k = 0; k < n; k++) {
      const P = rv.points[k];
      const inside = q(P.x, P.y) <= 1;
      if (!inside) {
        if (!cur) {
          cur = { p: [], w: [], s: [], startMouth: false };
          if (k > 0) {
            const c = cross(k - 1, k);
            cur.p.push({ x: c.x, y: c.y });
            cur.w.push(c.w);
            cur.s.push(pond.surfaceY);
            cur.startMouth = true;
          }
        }
        cur.p.push({ ...P });
        cur.w.push(rv.widths[k]);
        cur.s.push(rv.surfaceY[k]);
      } else if (cur) {
        const c = cross(k - 1, k);
        cur.p.push({ x: c.x, y: c.y });
        cur.w.push(c.w);
        cur.s.push(pond.surfaceY);
        pieces.push({ ...cur, endMouth: true });
        cur = null;
      }
    }
    if (cur) pieces.push({ ...cur, endMouth: false });
    for (const pc of pieces) {
      if (pc.p.length < 2) continue;
      // resample to ≤ 2 m, then ease and widen within MOUTH.ease m of a mouth end
      const P: { x: number; y: number }[] = [pc.p[0]];
      const W = [pc.w[0]];
      const S = [pc.s[0]];
      for (let k = 1; k < pc.p.length; k++) {
        const A = pc.p[k - 1];
        const B = pc.p[k];
        const m = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / 2));
        for (let j = 1; j <= m; j++) {
          const t = j / m;
          P.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t });
          W.push(pc.w[k - 1] + (pc.w[k] - pc.w[k - 1]) * t);
          S.push(pc.s[k - 1] + (pc.s[k] - pc.s[k - 1]) * t);
        }
      }
      const arc = [0];
      for (let k = 1; k < P.length; k++) arc.push(arc[k - 1] + Math.hypot(P[k].x - P[k - 1].x, P[k].y - P[k - 1].y));
      const total = arc[arc.length - 1];
      for (let k = 0; k < P.length; k++) {
        const dEnd = pc.endMouth ? total - arc[k] : Infinity;
        const dStart = pc.startMouth ? arc[k] : Infinity;
        const d = Math.min(dEnd, dStart);
        if (d >= MOUTH.ease) continue;
        const f = 1 - d / MOUTH.ease; // 1 at the mouth
        W[k] *= 1 + (MOUTH.widen - 1) * f * f;
        S[k] = pond.surfaceY + (S[k] - pond.surfaceY) * (1 - f);
      }
      // (never rising downstream)
      for (let k = 1; k < S.length; k++) if (S[k] > S[k - 1]) S[k] = S[k - 1];
      if (pc.endMouth) S[S.length - 1] = pond.surfaceY;
      if (pc.startMouth) S[0] = pond.surfaceY;
      out.push({ points: P, widths: W, surfaceY: S, flow: rv.flow });
    }
  }
  return out;
}

/**
 * THE MOUTHS' BANKS ROUND (item 3 of the seam fix): within 12 m of every river mouth on the pond — a reach's end on its
 * shoreline at its level — the dry ground (never the water, a path's floor, or within 14 m of a hard line) is rounded:
 * twice, every vertex takes the mean of itself and its neighbours within a 2.5 m step. Returns the vertices moved.
 */
export function mouthRound(tc: TerrainComposer, info: ReliefInfo, reaches: readonly River[], pond: AscentLayout['pond']): number {
  const H = tc.heights;
  const C = tc.cols;
  const q = (x: number, z: number) => ((x - pond.centre[0]) / pond.rx) ** 2 + ((z - pond.centre[1]) / pond.rz) ** 2;
  const idx = reaches.map((r) => new RiverIndex(r, 12));
  const mouths = reaches
    .map((r) => r.points[r.points.length - 1])
    .filter((p, k) => Math.abs(Math.sqrt(q(p.x, p.y)) - 1) < 0.05 && Math.abs(reaches[k].surfaceY[reaches[k].surfaceY.length - 1] - pond.surfaceY) < 0.02);
  let moved = 0;
  for (const m of mouths)
    for (let pass = 0; pass < 2; pass++) {
      const H0 = Float64Array.from(H);
      tc.forEachIn(rectXZ(m.x - 12, m.y - 12, m.x + 12, m.y + 12), (i, x, z) => {
        if (Math.hypot(x - m.x, z - m.y) > 12 || info.pathD[i] <= PATH_SHOULDER + 0.5 || info.containD[i] <= 14) return;
        if (q(x, z) <= 1.02 || idx.some((ri) => {
          const h = ri.sample(x, z);
          return !!h && h.dist <= h.halfWidth + 0.5;
        })) return;
        const c = i % C;
        let sum = H0[i];
        let n = 1;
        for (const j of [c > 0 ? i - 1 : -1, c < C - 1 ? i + 1 : -1, i - C, i + C]) {
          if (j < 0 || j >= H0.length || Math.abs(H0[j] - H0[i]) > 2.5) continue;
          sum += H0[j];
          n++;
        }
        const v = sum / n;
        if (Math.abs(v - H0[i]) > 0.01) {
          H[i] = v;
          moved++;
        }
      });
    }
  return moved;
}

export function ascentWaterHazards(water: AscentWater, hf: Heightfield, bounds: Box3): { box: Box3; tag: string }[] {
  const out: { box: Box3; tag: string }[] = [];
  const rect = (cx: number, cz: number, f: { x: number; z: number }, a0: number, a1: number, half: number, top: number, tag: string) => {
    const xs: number[] = [];
    const zs: number[] = [];
    for (const a of [a0, a1])
      for (const c of [-half, half]) {
        xs.push(cx + f.x * a - f.z * c);
        zs.push(cz + f.z * a + f.x * c);
      }
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const z0 = Math.min(...zs);
    const z1 = Math.max(...zs);
    let lo = Infinity;
    for (let x = x0; x <= x1 + 1e-6; x += 1) for (let z = z0; z <= z1 + 1e-6; z += 1) lo = Math.min(lo, hf.height(x, z));
    out.push({ box: box3(x0, lo - 1, z0, x1, top + 0.25, z1), tag });
  };
  // WATER NEVER HURTS (the user's ruling): a deepWater zone stands only where a BOUNDARY needs one — a fall the motor
  // could climb on a hard line (FALL_NEEDS_ZONE: measured with no zone at all, every fall ≥ 8 m holds — 0 of 180 runs
  // per fall, swim-jumps and dashes included — so none of today's falls on a line needs one) — and the closed culvert
  // behind the gate (beyond the playable edge). No zone on the pond, a mouth, a crossing, a wading reach, a lip or a pool.
  for (const f of water.falls) {
    if (!f.boundary || f.drop >= FALL_NEEDS_ZONE) continue;
    // (a low fall on a hard line: its plunge footprint + 1 m only)
    rect(f.lip.x, f.lip.z, f.dir, 0, Math.hypot(f.foot.x - f.lip.x, f.foot.z - f.lip.z) + 1, f.halfWidth + 1, f.foot.y, 'fall-pool (boundary)');
  }
  void rect;
  // the closed gorge (cut 1A): south of the reveal the river and its gorge floor are deep water — a player who climbs
  // or swims down into it is returned (it runs outside the valley's wall to behind the gate: no way on). Boxes per
  // ≤ 4 m of course, ± half-width + 2.5 m, up to 1.2 m over the water (the gorge's sheer walls stand far above)
  if (water.closedBelowZ !== null) {
    const zc = water.closedBelowZ;
    for (const rv of water.reaches)
      for (let k = 0; k + 1 < rv.points.length; k++) {
        const a = rv.points[k];
        const c = rv.points[k + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.y - a.y) / 4));
        for (let j = 0; j < n; j++) {
          const p0 = { x: a.x + ((c.x - a.x) * j) / n, z: a.y + ((c.y - a.y) * j) / n };
          const p1 = { x: a.x + ((c.x - a.x) * (j + 1)) / n, z: a.y + ((c.y - a.y) * (j + 1)) / n };
          if (Math.max(p0.z, p1.z) > zc) continue;
          const hw = Math.max(rv.widths[k], rv.widths[k + 1]) / 2 + 2.5;
          const top = Math.max(rv.surfaceY[k], rv.surfaceY[k + 1]) + 1.2;
          const x0 = Math.min(p0.x, p1.x) - hw;
          const x1 = Math.max(p0.x, p1.x) + hw;
          const z0 = Math.min(p0.z, p1.z) - hw;
          const z1 = Math.min(zc, Math.max(p0.z, p1.z) + hw);
          let lo = Infinity;
          for (let x = x0; x <= x1 + 1e-6; x += 1) for (let z = z0; z <= z1 + 1e-6; z += 1) lo = Math.min(lo, hf.height(x, z));
          out.push({ box: box3(x0, lo - 1, z0, x1, top, z1), tag: 'closed-gorge' });
        }
      }
  }
  // the plunge pools proposed as deep water
  const all = water.reaches;
  for (const p of water.plunges.filter((q) => q.hazard)) {
    const rv = all.find((r) => r.points.length > 0 && Math.hypot(r.points[0].x - p.x, r.points[0].y - p.z) < 0.5);
    if (!rv) continue;
    const ri = new RiverIndex(rv);
    const footY = ri.surfaceAt(p.x, p.z) ?? -Infinity;
    for (const box of deepWaterBoxes(rv, hf, bounds, (x, z) => Math.hypot(x - p.x, z - p.z) < 14 && (ri.surfaceAt(x, z) ?? Infinity) <= footY + 0.5)) out.push({ box, tag: 'plunge-pool' });
  }
  return out;
}

/** River depth (m at the centreline) along the course, in a plunge pool, in the pond's stand-in record. */
const DEPTH = { run: 0.85, plunge: 2.4, pond: 2 };

/**
 * Carve the river (with gorge walls where it falls or runs below its banks: no bank ramp past a fall) and the mirror pond
 * (a still basin: shallow rims POND_RIM m wide, ≥ 1.2 m deep in the middle, the island a gentle mound to `topY`).
 * Composes with a river shaper the landform pass installed (river character). Returns the water records for the level.
 */
export function ascentWater(tc: TerrainComposer, layout: AscentLayout, info: ReliefInfo): AscentWater {
  const { points: rp, fallAfter } = layoutRiver(layout);
  const pond = layout.pond;
  // (beside the first arena's pad — the Bandit King's camp — a WADING reach: 0.4 m, no hazard; the camp's edge stands
  // over it as a bank)
  const a1p = layout.stops.find((q) => q.boss && q.pad)?.pad;
  const wading = (p: { x: number; z: number }) => !!a1p && p.x > a1p.x1 && p.x < a1p.x1 + 12 && p.z >= a1p.z0 - 12 && p.z <= a1p.z1 + 3;
  const depths = rp.map((p) => (wading(p) ? WADING_DEPTH : riverWidthAt(layout, p.z) === VALLEY_RIVER_W ? VALLEY_RIVER_DEPTH : DEPTH.run));
  const plunges: AscentWater['plunges'] = [];
  for (const k of fallAfter) {
    const drop = rp[k].y - rp[k + 1].y;
    if (k + 1 < depths.length) depths[k + 1] = DEPTH.plunge;
    plunges.push({ x: rp[k + 1].x, z: rp[k + 1].z, drop, hazard: false });
  }
  // hazards: the two biggest falls, and every fall on a containment line (a swimmer in its plunge rides the record's
  // interpolated surface up the fall — the hazard returns him to safe ground first)
  [...plunges].sort((a, b) => b.drop - a.drop).slice(0, 2).forEach((p) => (p.hazard = true));
  for (const p of plunges) if (info.containD[clamp(Math.round((p.z - tc.originZ) / tc.cellSize), 0, tc.rows - 1) * tc.cols + clamp(Math.round((p.x - tc.originX) / tc.cellSize), 0, tc.cols - 1)] < 6) p.hazard = true;
  const J = journeyOf(layout);
  if (J)
    rp.forEach((p, k) => {
      const d = J.depths.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.5);
      if (d) depths[k] = d.depth;
    });
  const jWidth = (p: { x: number; z: number }) => J?.widths.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.5)?.width;
  const river: River = { points: rp.map((p) => ({ x: p.x, y: p.z })), widths: rp.map((p) => jWidth(p) ?? riverWidthAt(layout, p.z, p.x)), surfaceY: rp.map((p) => p.y), flow: 1.4 };
  // THE JOURNEY'S GROUND before the carve: the hanging valley's notch, the paddies' terraces
  if (J) journeyGround(tc, info, J);
  const inPond = (x: number, z: number, grow = 0) => ((x - pond.centre[0]) / (pond.rx + grow)) ** 2 + ((z - pond.centre[1]) / (pond.rz + grow)) ** 2 < 1;
  const prev = tc.riverShaper;
  const before = tc.heights;
  tc.riverShaper = (target: number, k: CarveSample) => {
    if (inPond(k.x, k.z, 1)) return Infinity; // the pond carves its own basin
    if (k.dist >= k.halfWidth) {
      // a bank: where the ground stands > 3 m above the water (a gorge, a fall) the walls stay sheer
      if (before[k.i] - k.surfaceY > 3) return Infinity;
    }
    return prev ? prev(target, k) : target;
  };
  tc.carveRiver(river, { depths, bankReach: 10 });
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('carve', tc);
  tc.riverShaper = prev;
  // every wet vertex stays ≥ 0.4 m below the surface (the falls' steps: the carve interpolates across them)
  {
    const ri = new RiverIndex(river, 20);
    const H0 = tc.heights;
    tc.forEachIn(rectXZ(tc.originX, tc.originZ, tc.maxX, tc.maxZ), (i, x, z) => {
      // only the channel, each vertex under its own surface (a 3 × 3 minimum dug trenches upstream of the falls' lips:
      // a column of upper water over a plunge-deep bed — an elevator up the fall)
      const sY = ri.surfaceAt(x, z);
      if (sY !== null && H0[i] > sY - 0.4) H0[i] = sY - 0.4;
    });
    // each fall's foot: the four vertices round it below the foot's surface (the centre line samples the foot there)
    for (const k of fallAfter) {
      const f = rp[k + 1];
      const sy = f.y;
      for (const [vx2, vz2] of [[Math.floor((f.x - tc.originX) / tc.cellSize), Math.floor((f.z - tc.originZ) / tc.cellSize)]])
        for (const [dc, dr] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const c = vx2 + dc;
          const r = vz2 + dr;
          if (c < 0 || r < 0 || c >= tc.cols || r >= tc.rows) continue;
          const i = r * tc.cols + c;
          // only a vertex under the FOOT's water (one under the upper water keeps its bed: lowering it to the foot
          // dug a column of upper water over a plunge-deep bed — a swimmer's elevator up the fall)
          const own = ri.surfaceAt(tc.vx(c), tc.vz(r));
          if (own !== null && own > sy + 0.5) continue;
          if (H0[i] > sy - 0.4) H0[i] = sy - 0.4;
        }
    }
  }
  // the pond
  const H = tc.heights;
  const isl = pond.island;
  // the stepping-stone stretch of the path that crosses the pond (points at stone height over the water), with the
  // island's take-off and the far landing
  const stoneLine: [number, number][] = [];
  for (const pth of layout.paths) {
    const pts2 = pth.points;
    for (let k = 0; k < pts2.length; k++) {
      const [px, py, pz] = pts2[k];
      const inP = ((px - pond.centre[0]) / pond.rx) ** 2 + ((pz - pond.centre[1]) / pond.rz) ** 2 < 1;
      if (inP && py < pond.surfaceY + 0.6) {
        if (!stoneLine.length && k > 0) stoneLine.push([pts2[k - 1][0], pts2[k - 1][2]]);
        stoneLine.push([px, pz]);
        if (k + 1 < pts2.length && !(((pts2[k + 1][0] - pond.centre[0]) / pond.rx) ** 2 + ((pts2[k + 1][2] - pond.centre[1]) / pond.rz) ** 2 < 1 && pts2[k + 1][1] < pond.surfaceY + 0.6)) stoneLine.push([pts2[k + 1][0], pts2[k + 1][2]]);
      }
    }
  }
  const rMin = Math.min(pond.rx, pond.rz);
  tc.forEachIn(rectXZ(pond.centre[0] - pond.rx, pond.centre[1] - pond.rz, pond.centre[0] + pond.rx, pond.centre[1] + pond.rz), (i, x, z) => {
    const q = Math.hypot((x - pond.centre[0]) / pond.rx, (z - pond.centre[1]) / pond.rz);
    if (q >= 1) return;
    const inward = (1 - q) * rMin; // ≈ m inside the water's edge
    const depth = Math.max(1.2, pond.depth);
    let bed = pond.surfaceY - (inward < POND_RIM ? 0.25 + 0.05 * inward : 0.4 + (depth - 0.4) * smoothstep(POND_RIM, POND_RIM + 6, inward));
    const ri = Math.hypot(x - isl.centre[0], z - isl.centre[1]);
    if (ri < isl.r * 1.6) {
      // the island: a mound to topY, dry to ≈ 0.93 r; a clean bank below it (0.3 → 1.4 m deep within 1 m: you swim up
      // to a shore, no wading-on-a-slope stall), then the pond's depth by 1.6 r
      // cut 1: a WADING shelf round the island, 0.5 m deep for 3 m (no swim / wade hand-over anywhere on it), then a
      // clean step to the pond's depth (≥ 0.9 m within 1 m)
      const mound =
        ri <= isl.r
          ? pond.surfaceY - 0.3 + (isl.topY - pond.surfaceY + 0.3) * (1 - (ri / isl.r) ** 2)
          : ri <= isl.r + 3
            ? pond.surfaceY - 0.5
            : ri <= isl.r + 4
              ? pond.surfaceY - 0.5 - 1.1 * (ri - isl.r - 3)
              : pond.surfaceY - 1.6 - (depth - 1.6) * smoothstep(isl.r + 4, isl.r * 1.6 + 3, ri);
      bed = Math.max(bed, mound);
    }
    // cut 1: SHALLOW water round the stepping stones (the crossing's points at stone height): 0.5 m deep within 3 m of
    // their line — a slip lands you wading, never swimming, never in a hazard — then a clean step down
    if (stoneLine.length > 1) {
      let d = Infinity;
      for (let k = 0; k + 1 < stoneLine.length; k++) d = Math.min(d, segNear(stoneLine[k][0], stoneLine[k][1], stoneLine[k + 1][0], stoneLine[k + 1][1], x, z).d);
      if (d <= 4) bed = Math.max(bed, pond.surfaceY - 0.5);
      else if (d <= 5) bed = Math.max(bed, pond.surfaceY - 0.5 - 1.1 * (d - 4));
    }
    H[i] = bed;
  });
  // pads and annexes flat again where the carve's bank blend reached them (their dry vertices)
  {
    const ri = new RiverIndex(river, 10);
    for (const s of layout.stops)
      for (const p of [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])])
        tc.forEachIn(rectXZ(p.x0, p.z0, p.x1, p.z1), (i, x, z) => {
          if (info.pathD[i] <= PATH_SHOULDER && Math.abs(info.pathY[i] - s.y) > 0.2) return;
          if (ri.surfaceAt(x, z) !== null) return;
          H[i] = s.y;
        });
  }
  // the A1 river side: a wading riffle (0.5 m) within 4 m of the stone line (the ledge over the camp is a rock: the
  // strip between the camp and the water is one grid cell)
  {
    const rs = riverSide(layout);
    if (rs) {
      tc.forEachIn(rectXZ(rs.cx - rs.hw - 1, rs.z - 5, rs.cx + rs.hw + 1, rs.z + 5), (i, x, z) => {
        if (Math.abs(x - rs.cx) > rs.hw + 0.5) return;
        const w = 1 - smoothstep(4, 5, Math.abs(z - rs.z));
        if (w <= 0) return;
        const target = rs.surfaceY - 0.5;
        if (H[i] < target) H[i] = H[i] + (target - H[i]) * w;
      });
    }
  }
  // the pond's stand-in record: chords along x (the structures coder owns the real record: flow 0)
  const pts: { x: number; y: number }[] = [];
  const widths: number[] = [];
  // a ring halfway between the island's shore and the pond's, as wide as that gap (+ 1 m): the surface covers it all
  for (let k = 0; k <= 32; k++) {
    const a = (k / 32) * Math.PI * 2;
    const ls = Math.hypot(Math.cos(a) * pond.rx, Math.sin(a) * pond.rz);
    const rr = (ls + isl.r) / 2;
    pts.push({ x: pond.centre[0] + Math.cos(a) * rr, y: pond.centre[1] + Math.sin(a) * rr });
    widths.push(ls - isl.r + 1);
  }
  let pondRec: River = { points: pts, widths, surfaceY: pts.map(() => pond.surfaceY), flow: 0 };
  // THE FOREST WALKS (the thousand gates at grade, not in a trench) — before the carve and the rims judge the ground
  gradeWalk(tc, info);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('gradeWalk', tc);
  // every sheer face outside the declared features becomes slope (before the rims: they measure the filled ground)
  // (alternated: the rims lift the upper side where the fill's foot came near; the fill then carves the new step —
  // twice, ending on the fill so no face is left)
  carveSteps(tc, info, [river]);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('carve1', tc);
  // the escarpments' art (talus foot, rolling top) before the rims measure them
  escarpmentArt(tc, info, [river]);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('escArt', tc);
  // the carve made new line cells beside the channels: the rims again
  containmentRims(tc, info);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('rims1', tc);
  carveSteps(tc, info, [river]);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('carve2', tc);
  containmentRims(tc, info);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('rims2', tc);
  carveSteps(tc, info, [river]);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('carve3', tc);
  // (a last rims pass: its tilt is gentle — no face — and the margin is the rims' to keep)
  containmentRims(tc, info);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('rims3', tc);
  // THE AIR RULE (the motor's measured long jumps): the low side's standable ground within the air reach of a line
  // comes down until no long jump lands beyond it (with 2 m to spare)
  airCaps(tc, info, [river]);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('airCaps', tc);
  // (the caps' lean-back may take a line's top vertex down with the hillside — they carry the low side's label — so the
  // rims measure the line again over the capped ground: ≥ 8.2 m over every standable low cell within reach)
  containmentRims(tc, info);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('rims4', tc);
  // THE RIMS BESIDE THE GATE POSTS: the cut walls round each seal come up to its lintel's top beside the posts
  gatePostRims(tc, info);
  // (and the rims once more: the posts' hillside raised ground on the arenas' side, under the lines' margins)
  containmentRims(tc, info);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('posts', tc);
  // THE LEVEL YARDS (leg 1: the toll-road keeper's clearing)
  legOneYards(tc, layout);
  // THE BANDIT KING'S FORT (a user ruling: a real fort plan, ruined in places): its terrace, ditches and crossings
  fortBluff(tc, layout, info);
  // THE TEMPLE GROUND (last: the open stair's retaining terraces, the court's soft edges and the hilltop's lip)
  templeGround(tc, info);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('temple', tc);
  // T-ART 2: the hard lines' rims roll and rag (raise only: margins only grow); the spill's terraces round
  rimRoll(tc, info);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('rimRoll', tc);
  spillRound(tc, info, river, fallAfter);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('spill', tc);
  // a cut wall's skyline wanders and rolls (raise only, above every reach)
  cutWallRoll(tc, info);
  // an arena's annex flat at its floor, edges included (the Empress's annex, pad-relative everywhere)
  flatAnnexes(tc, info);
  // no knife on a cut wall's top (the gate posts' rims, the stair cuts): its outer side fills to 57°
  deblade(tc, info, reliefFeatures(info).ribExempt, [river]);
  lastFaceFill(tc, info, reliefFeatures(info).inFeature);
  fillPits(tc, [river]);
  // THE EMPRESS's COURT HAS NO WAY ROUND (the lead, from the user: "right now I can just run around it"; the journey only)
  empressRims(tc, layout);
  // the Ronin's entrance gate swings clear of the ground (the journey only; the structures coder's 7fd5883)
  gateSweepFlat(tc, layout);
  roninExitRim(tc, layout);
  // (the journey's leg 2: every fall's plunge reach starts clear of the sheet — the base layout's falls keep the pools
  // the real-motor falls test proved)
  const jBand = journeyBand(layout);
  // (the lips on the grid — the user's levitating waterfall — on the JOURNEY only: the lead's ruling (a); today's layout
  // stays cell for cell and id for id as on main until its falls get a placement that does not renumber)
  const onJourney = !!journeyOf(layout);
  const split = splitAtFalls(river, fallAfter, (p) => !!jBand && p.y > jBand.z0 && p.y < jBand.z1, onJourney ? info.grid : undefined);
  const falls = split.falls;
  // (the pond's water ends at any lip on its edge: never over the top of a curtain)
  pondRec = trimAtLips(pondRec, falls);

  {
    const gi = info.grid;
    const cD = (x: number, z: number) => info.containD[clamp(Math.round((z - gi.originZ) / gi.cellSize), 0, gi.rows - 1) * gi.cols + clamp(Math.round((x - gi.originX) / gi.cellSize), 0, gi.cols - 1)];
    for (const f of falls) f.boundary = Math.min(cD(f.lip.x, f.lip.z), cD(f.foot.x, f.foot.z)) <= 8;
  }
  // MOUTHS — ONE WATER LEVEL (the user: "the transition from river to pond … needs to be more consistent"): a reach
  // that runs into the pond ENDS AT ITS SHORELINE at the pond's level (the part lying on the pond is dropped — it
  // drew a river sheet above the pond); its last 12 m ease down to that level and WIDEN to 1.8× so the shoreline
  // curves into the mouth; a reach leaving the pond starts at the shoreline the same way round
  const reaches = mouthReaches(split.reaches, layout.pond);
  // THE JOURNEY'S OWN WATER: the pond's side stream and its fall, the mill brook and its drop, the paddies (still)
  const jReaches: River[] = [];
  const jFalls: AscentFall[] = [];
  if (J) {
    const jw = journeyWater(tc, J);
    reaches.push(...jw.reaches);
    falls.push(...jw.falls);
    jReaches.push(...jw.reaches.filter((r) => r.flow > 0));
    jFalls.push(...jw.falls);
  }
  // the mouths' banks round into the water (no faceted wedge standing in the shallows)
  mouthRound(tc, info, reaches, layout.pond);
  // THE POND'S OUTFLOW the same way round: a fall whose lip stands on the pond's edge (its spill) is fed by a short
  // outflow reach from the shoreline (0.5 m inside it) to the lip, at the pond's level — so every fall joins two reaches
  {
    const pd = layout.pond;
    const qOf = (x: number, z: number) => Math.hypot((x - pd.centre[0]) / pd.rx, (z - pd.centre[1]) / pd.rz);
    for (const f of falls) {
      const ql = qOf(f.lip.x, f.lip.z);
      const rl = Math.hypot(f.lip.x - pd.centre[0], f.lip.z - pd.centre[1]);
      if (Math.abs(rl * (1 - ql) / Math.max(ql, 1e-6)) > (onJourney ? 2.5 : 1.5)) continue; // (2.5: a lip put on the grid's row moves ≤ 1 m)
      if (reaches.some((rv) => Math.hypot(rv.points[rv.points.length - 1].x - f.lip.x, rv.points[rv.points.length - 1].y - f.lip.z) <= rv.widths[rv.widths.length - 1] / 2 + 1)) continue;
      // (2 m long, ending half its width + 0.3 m short of the lip as every reach does — its round end stops at the lip,
      // never over the drop nor over the pool's reach — at the pond's own level: no step on the pond)
      const w = Math.max(2 * f.halfWidth, riverWidthAt(layout, f.lip.z));
      const e = { x: f.lip.x - f.dir.x * (w / 2 + 0.3), y: f.lip.z - f.dir.z * (w / 2 + 0.3) };
      const s0 = { x: e.x - f.dir.x * 2, y: e.y - f.dir.z * 2 };
      // (in course order: before the reach that starts in its pool)
      const at = reaches.findIndex((rv) => Math.hypot(rv.points[0].x - f.foot.x, rv.points[0].y - f.foot.z) <= rv.widths[0] / 2 + 2.5);
      reaches.splice(at < 0 ? reaches.length : at, 0, { points: [s0, e], widths: [w, w], surfaceY: [pd.surfaceY, pd.surfaceY], flow: river.flow });
      f.lip.y = pd.surfaceY;
    }
  }
  // each pool's reach starts where its round start cap (radius its half-width) overlaps no other water at another
  // height (the upper reach, the pond): its start moves downstream 1 m at a time (≤ 14 m)
  for (let k = 1; k < reaches.length; k++) {
    const rv = reaches[k];
    if (rv.flow === 0) continue;
    const others = [...reaches.filter((_, j) => j !== k), pondRec].map((o) => new RiverIndex(o, 12));
    for (let step = 0; step < 14 && rv.points.length >= 2; step++) {
      const s0 = rv.points[0];
      const hw = rv.widths[0] / 2;
      const ring = [[0, 0], ...Array.from({ length: 16 }, (_, q) => [Math.cos((q / 16) * Math.PI * 2) * hw, Math.sin((q / 16) * Math.PI * 2) * hw])];
      const clash = ring.some(([ox, oz]) =>
        others.some((o) => {
          const h = o.sample(s0.x + ox, s0.y + oz);
          return !!h && h.dist <= h.halfWidth && Math.abs(h.surfaceY - rv.surfaceY[0]) > 0.25;
        }),
      );
      if (!clash) break;
      const s1 = rv.points[1];
      const L = Math.hypot(s1.x - s0.x, s1.y - s0.y);
      if (L <= 1.2) {
        rv.points.shift();
        rv.widths.shift();
        rv.surfaceY.shift();
        continue;
      }
      const t = 1 / L;
      rv.points[0] = { x: s0.x + (s1.x - s0.x) * t, y: s0.y + (s1.y - s0.y) * t };
      rv.surfaceY[0] = rv.surfaceY[0] + (rv.surfaceY[1] - rv.surfaceY[0]) * t;
    }
    // the bed under its new start
    const s0 = rv.points[0];
    tc.forEachIn(rectXZ(s0.x - 3, s0.y - 3, s0.x + 3, s0.y + 3), (i, x, z) => {
      if (Math.hypot(x - s0.x, z - s0.y) <= 2.9) H[i] = Math.min(H[i], rv.surfaceY[0] - 0.5);
    });
  }
  // each reach that starts in a plunge pool: its first metres' bed under its surface (the pool reaches that far)
  for (const rv of reaches.slice(1).filter((q) => q.flow > 0)) {
    const s0 = rv.points[0];
    const sy = rv.surfaceY[0];
    tc.forEachIn(rectXZ(s0.x - 3, s0.y - 3, s0.x + 3, s0.y + 3), (i, x, z) => {
      if (Math.hypot(x - s0.x, z - s0.y) <= 2.9) H[i] = Math.min(H[i], sy - 0.5);
    });
  }
  // WATER IS SMOOTH TO RUN ON (the user, 18:09): flat at every bend — core's sampler takes the nearest segment, so two
  // sloping segments meeting at a bend give a sawtooth on its inside
  for (const rv of reaches) {
    const before = rv.surfaceY.slice();
    const pts0 = rv.points.map((q) => ({ ...q }));
    gradeWater(rv, layout.pond);
    keepDepth(tc, { ...rv, points: pts0, surfaceY: before }, rv);
    const b2 = { ...rv, points: rv.points.map((q) => ({ ...q })), surfaceY: rv.surfaceY.slice(), widths: rv.widths.slice() };
    flatBends(rv);
    keepDepth(tc, b2, rv);
  }
  // (the journey's streams: every vertex under their water ≥ 0.3 m below it — the carve's junctions left a few high)
  for (const rv of jReaches) {
    const ix = new RiverIndex(rv);
    const xs = rv.points.map((q) => q.x);
    const zs3 = rv.points.map((q) => q.y);
    const hw = Math.max(...rv.widths) / 2;
    tc.forEachIn(rectXZ(Math.min(...xs) - hw, Math.min(...zs3) - hw, Math.max(...xs) + hw, Math.max(...zs3) + hw), (i, x, z) => {
      const k = ix.sample(x, z);
      if (k && k.dist <= k.halfWidth && H[i] > k.surfaceY - 0.3) H[i] = k.surfaceY - 0.3;
    });
  }
  // A TRIBUTARY JOINS AT ONE LEVEL: a flowing reach that ends inside another flowing reach's water ends at that water's
  // surface there (± 0 — the mill brook into the river), its last segment easing to it
  for (const rv of reaches) {
    if (rv.flow === 0) continue;
    const n = rv.points.length;
    const e = rv.points[n - 1];
    for (const o of reaches) {
      if (o === rv || o.flow === 0) continue;
      const k = new RiverIndex(o, 8).sample(e.x, e.y);
      if (!k || k.dist > k.halfWidth) continue;
      // (the last segment flat at that level: inside the overlap the two surfaces are one)
      if (rv.surfaceY[n - 1] >= k.surfaceY && (n < 2 || rv.surfaceY[n - 2] >= k.surfaceY)) {
        rv.surfaceY[n - 1] = k.surfaceY;
        if (n >= 3 && rv.surfaceY[n - 3] >= k.surfaceY) rv.surfaceY[n - 2] = k.surfaceY;
      }
      break;
    }
  }
  // BANKS MEET THE WATER'S EDGES: every record (with its round end caps) covers water no deeper than WATER_MAX_DEPTH;
  // ground under it that falls further away (a gorge or a fall face beyond a lip, the pond's ring past the spill) comes
  // up to 0.25 m over the surface — a dry edge, never water hanging over a drop (World Art's spill frame)
  const inSheet = curtainTest(falls, [...reaches, pondRec]); // (the frames once, not per vertex)
  for (const rec of [...reaches, pondRec]) {
    const hw = Math.max(...rec.widths) / 2;
    const xs = rec.points.map((q) => q.x);
    const zs2 = rec.points.map((q) => q.y);
    const ix = new RiverIndex(rec, hw + 1);
    tc.forEachIn(rectXZ(Math.min(...xs) - hw - 1, Math.min(...zs2) - hw - 1, Math.max(...xs) + hw + 1, Math.max(...zs2) + hw + 1), (i, x, z) => {
      const k = ix.sample(x, z);
      // (+ 2.5 m: the validator samples between vertices — a vertex just outside the cap with its neighbour inside
      // interpolates a deep column under the cap's edge: the falls' lips)
      if (!k || k.dist > k.halfWidth + 2.5) return;
      // (never inside a fall's curtain past its lip's own column: the drop there is the fall's — the pond's ring,
      // reaching 2.5 m past its edge, raised six vertices in front of the spill's face to the pond's level, and they
      // stood as two spikes through the white water: World Art's seam-head frame)
      if (inSheet(x, z)) return;
      if (k.surfaceY - H[i] > WATER_MAX_DEPTH) H[i] = k.surfaceY + 0.25;
    });
  }
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('banks', tc);
  // (the roughening is withdrawn — the lead's ruling replaced it by the carved slopes and the escarpments)
  const rough: CliffRoughening = { skyline: 0, buttress: 0, painted: 0, maxRaise: 0 };
  benchRoads(tc, info, [...reaches, pondRec]);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('bench', tc);
  // EVERY FLOWING REACH'S CENTRE LINE ≥ 0.3 m UNDER ITS WATER, to its very end (the structures coder's assembled level:
  // with a reach now ending at a declared lip — the A1 cascade — no riffle's carve took the bed down under its last
  // metres; the centre line stood 0.25 m over the surface 13 m above the lip)
  for (const rv of reaches) {
    if (rv.flow === 0) continue;
    const ix = new RiverIndex(rv);
    const xs = rv.points.map((q) => q.x);
    const zs4 = rv.points.map((q) => q.y);
    const hw = Math.max(...rv.widths) / 2;
    tc.forEachIn(rectXZ(Math.min(...xs) - hw, Math.min(...zs4) - hw, Math.max(...xs) + hw, Math.max(...zs4) + hw), (i, x, z) => {
      const k = ix.sample(x, z);
      if (k && k.dist <= Math.min(k.halfWidth * 0.6, k.halfWidth - 0.5) && H[i] > k.surfaceY - 0.3) H[i] = k.surfaceY - 0.3;
    });
  }
  // the journey's ford (a paved bed) and the washed-out gap (the road gone over the pool; the way back up)
  if (J) journeyAfterBench(tc, info, J, [...reaches, pondRec]);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('jafter', tc);
  // the spawn frame's gorge lip (the user's opening shot): no ruler-straight edge, no slab face
  spawnGorgeLip(tc, info, [...reaches, pondRec]);
  // (and nothing hidden under it, and banks a runner can leave and enter: no bar, the pond's shore a ramp)
  // (on the journey a vertex a hair deep of 0.3 still counts: the check samples the surface between vertices, and a bar
  // at 0.30 m — leg 4's river above the z 572 fall, once its lip sits on the grid — read as one; today's keeps 0.3)
  noBars(tc, [...reaches, pondRec], falls, journeyOf(layout) ? 0.35 : 0.3);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('noBars', tc);
  pondShoreRamp(tc, info, pondRec, layout.pond);
  // NO WATER STANDS ABOVE ITS OWN BANK (the lead, from the movement coder's A2 trace): every vertex within 1.5 m outside
  // a record's water line (and under no other water) stands at or above that water's surface — but a fall's own face
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('pre-dry', tc);
  // (the washed-out gap's pool keeps its depth to its edge: a miss lands in ≥ 1.4 m of water)
  dryEdges(tc, [...reaches, pondRec], falls, (x, z) => {
    if (!J) return false;
    const [fx, fz] = J.gap.from;
    const [gx, gz] = J.gap.to;
    return segNear(fx, fz, gx, gz, x, z).d < 6.5;
  });
  if (J) journeyFord(tc, info, J, [...reaches, pondRec]);
  // (a bank that is NEARLY a drop becomes a clear one: no ambiguous lip left to a few centimetres of grading)
  clearNearDrops(tc, info, reaches, falls);
  // (on the journey's leg 4 once more, after the shallow edges: at the brook's mouth the edge pass leaves the river's own
  // middle a hair under 0.3 m — a bar the run rule reads, at (76, 621); leg 4's river only: the ford's paved bed and the
  // brooks' low banks (≤ 0.3 m at their edges) stay)
  if (journeyOf(layout)) noBars(tc, reaches.filter((r) => r.widths[0] >= 6 && r.points.some((q) => q.y >= LEG4_JOURNEY.clearing.z0 - 40)), falls, 0.35);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('dry', tc);
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('pondShore', tc);
  // THE JOURNEY'S FALLS' FACES (the lead's first-sight frame: a pale wedge of ground standing in front of the sheet):
  // between a fall's lip and its foot, across its width, the ground is the plunge's bed — the face is the lip's own
  // column, the sheet falls clear in front of it
  const upperIx = jReaches.map((r) => new RiverIndex(r));
  for (const f of jFalls) {
    const L = Math.hypot(f.foot.x - f.lip.x, f.foot.z - f.lip.z) || 1;
    const ux = (f.foot.x - f.lip.x) / L;
    const uz = (f.foot.z - f.lip.z) / L;
    tc.forEachIn(rectXZ(Math.min(f.lip.x, f.foot.x) - f.halfWidth - 20, Math.min(f.lip.z, f.foot.z) - f.halfWidth - 20, Math.max(f.lip.x, f.foot.x) + f.halfWidth + 20, Math.max(f.lip.z, f.foot.z) + f.halfWidth + 20), (i, x, z) => {
      const a = (x - f.lip.x) * ux + (z - f.lip.z) * uz;
      const lat = Math.abs((x - f.lip.x) * uz - (z - f.lip.z) * ux);
      if (a > 1.2 && a < L + 0.5 && lat <= f.halfWidth + 0.5 && !upperIx.some((u) => { const k = u.sample(x, z); return !!k && k.dist <= k.halfWidth + 2.6 && k.surfaceY > f.foot.y + 1; })) H[i] = Math.min(H[i], f.foot.y - 1.2);
      // ROCK CHEEKS (the lead: "the sheet stands free of the notch's walls by a visible gap"): beside a wide sheet
      // (≥ 12 m), from 2 m above the lip to just past the foot, the ground stands at the lip's height + 0.5 within 4 m of
      // the sheet's edges, falling away outside at 70°
      // (the cheek's top rolls ± 0.8 m and its width 2–4.5 m along the face: broken rock, not a slab)
      // (6 m upstream along the upper water's banks, and the top never under the lip + 0.1: a cheek rolled under the
      // water's surface bared the upper water's side — the "pale flag" at the sheet's top right)
      if (f.halfWidth >= 6 && a > -6 && a < L + 1.5 && lat > f.halfWidth + 0.4) {
        const wv = 2 + 2.5 * (valueNoise(a / 3, lat / 3, 8803) * 0.5 + 0.5);
        const top = f.lip.y + 0.7 + 0.6 * valueNoise(a / 2.5, lat / 2.5, 8807) - Math.max(0, lat - (f.halfWidth + wv)) * Math.tan((70 * Math.PI) / 180);
        if (top > H[i]) H[i] = top;
      }
    });
  }
  paintSlopes(tc);
  frozenLake(tc, layout);
  // (no face limiter any more: `carveSteps` fills every face outside the declared features — lowering cascaded off the
  // gorges' rims into the floor)
  if ((globalThis as any).__TRACE) (globalThis as any).__TRACE('end', tc);
  // THE PLUNGE UNDER EVERY CURTAIN (a fall owns its face and its pool): inside the curtain's footprint past the lip's own
  // column — to where World Art's sheet lands (the plunge reach's start) + 1.5 m — the bed is the plunge's, 1.2 m under
  // the pool, so nothing rises through the sheet (the base carve and the pool's bank left ground 2–3 m over the spill's
  // pool there: the two cones)
  // (under the plunge water the pool's depth; elsewhere in the footprint a bank at the pool's level — never water
  // standing above its own bank)
  const plungeIdx = [...reaches, pondRec].map((r) => new RiverIndex(r));
  for (const f of falls) {
    const c = curtainFrame(f, [...reaches, pondRec]);
    const R = c.end + c.half + 2;
    // (a full cell beyond the footprint's sides and end: every rendered triangle under the sheet stands on low vertices —
    // the west gorge wall's vertex one cell out, at 21, made its triangles climb through the spill's west edge)
    tc.forEachIn(rectXZ(f.lip.x - R - 2, f.lip.z - R - 2, f.lip.x + R + 2, f.lip.z + R + 2), (i, x, z) => {
      if (!c.inCut(x, z, tc.cellSize)) return;
      // (the pool's depth in its middle; within 2 m of its water line the shallow margin a runner starts a water run
      // from — ≤ 0.3 m deep — as `dryEdges` keeps it: the wider cut had made the margin 1.2 m deep to 0.3 m off the edge,
      // and a crossing below the A2 fall lost its start)
      let t = f.foot.y + 0.05;
      for (const ix of plungeIdx) {
        const k = ix.sample(x, z);
        if (!k || k.dist > k.halfWidth - 0.3 || Math.abs(k.surfaceY - f.foot.y) > 0.5) continue;
        t = Math.min(t, k.dist > k.halfWidth - 2 ? k.surfaceY - 0.3 : f.foot.y - 1.2);
      }
      if (H[i] > t) H[i] = t;
    });
  }
  // THE LIP'S SHELF (the user's levitating waterfall): from 4 m back to the curtain's line, across its width + one cell,
  // ground not under the upper water comes UP to just under the lip's surface (0.35 m) — the stream's last metres run
  // over rock to the line, not over air; the row past the line comes DOWN to the pool's level — so the face drops at
  // the curtain's line itself, its edge columns too
  if (onJourney) lipShelf(tc, falls, [...reaches, pondRec]);
  const out: AscentWater = { river, reaches, falls, closedBelowZ: info.tight ? info.tight.gateZ - 1.5 : null, pond: pondRec, depths, plunges, rough };
  info.water = out;
  return out;
}

/** The lip's shelf (see the call): raise only, upstream of each curtain's line. */
export function lipShelf(tc: TerrainComposer, falls: readonly Fall[], water: readonly River[]): number {
  const H = tc.heights;
  const idx = water.map((r) => new RiverIndex(r));
  let n = 0;
  // (the band beside the curtain: 2.2 m on the river; a brook's 3 m fall keeps it to 0.6 of its half-width — the mill's
  // footing stands 2 m off the brook's lip)
  const side = (f: Fall) => Math.min(2.2, 0.6 * f.halfWidth);
  // (the plunge pool where a turning course's pool reach now starts straight below the sheet: the carve followed the
  // old course, so within 12 m of the foot every vertex inside the pool's water (1 m in from its edge) is under it —
  // ≤ the surface − 0.5 — or the water there reads as dry ground and the sheet lands on none)
  // (only falls on the grid: a fall left on its course — a brook's — keeps the carve's own lip)
  falls = falls.filter((f) => Math.abs(f.dir.x) < 1e-9 || Math.abs(f.dir.z) < 1e-9);
  for (const f of falls) {
    // (round the pool reach's own first point only — where the sheet lands)
    const recv = water.find((r) => r.flow > 0 && r.points.length >= 2 && Math.hypot(r.points[0].x - f.foot.x, r.points[0].y - f.foot.z) <= r.widths[0] / 2 + 6 && Math.abs(r.surfaceY[0] - f.foot.y) <= 0.5);
    if (!recv) continue;
    const s0 = recv.points[0];
    const rr = recv.widths[0] / 2 + 1;
    tc.forEachIn(rectXZ(s0.x - rr, s0.y - rr, s0.x + rr, s0.y + rr), (i, x, z) => {
      if (Math.hypot(x - s0.x, z - s0.y) > rr) return;
      for (const ix of idx) {
        const k = ix.sample(x, z);
        if (!k || k.dist > k.halfWidth - 1 || Math.abs(k.surfaceY - f.foot.y) > 0.5) continue;
        const t = k.surfaceY - 0.5;
        if (H[i] > t) {
          H[i] = t;
          n++;
        }
        return;
      }
    });
  }
  for (const f of falls) {
    const ux = f.dir.x;
    const uz = f.dir.z;
    const R = f.halfWidth + 6;
    tc.forEachIn(rectXZ(f.lip.x - R, f.lip.z - R, f.lip.x + R, f.lip.z + R), (i, x, z) => {
      const a = (x - f.lip.x) * ux + (z - f.lip.z) * uz;
      const l = Math.abs((x - f.lip.x) * uz - (z - f.lip.z) * ux);
      if (a > 0.05 && a <= 2.1 && l <= f.halfWidth + side(f)) {
        // the row past the line: the face's foot (≤ the pool's level; the plunge pass set it deeper under the sheet) —
        // one cell beyond the curtain's sides too, so its edge columns fall sheer as well
        const t = f.foot.y + 0.05;
        if (H[i] > t) {
          H[i] = t;
          n++;
        }
        return;
      }
      if (a > 0.05 || a < -4 || l > f.halfWidth + side(f)) return;
      // (under the upper water the bed is the carve's — a swimmer's depth to the lip)
      // (on the line's own row the bed shoals to 0.6 m: the lip is the stream's last rock, not a step down inside it)
      const wet = idx.some((ix) => {
        const k = ix.sample(x, z);
        return !!k && k.dist <= k.halfWidth && Math.abs(k.surfaceY - f.lip.y) < 0.5;
      });
      // (behind the line's row, under the stream: no deeper than the water rule — a lip moved a row downstream put the
      // stream over the old face)
      if (wet && a < -1.1) {
        const tw = f.lip.y - WATER_MAX_DEPTH;
        if (H[i] < tw) {
          H[i] = tw;
          n++;
        }
        return;
      }
      const t = f.lip.y - (wet ? 0.6 : 0.35);
      // (on the line's own row and the one behind, the shelf IS the lip: a bank the banks rule raised there stood 0.25 m
      // over the stream — a sill under the curtain's top — and is brought down to it, across the curtain's width only)
      if (a >= -2.1 && l <= f.halfWidth + 0.6 ? Math.abs(H[i] - t) > 1e-6 : H[i] < t) {
        H[i] = t;
        n++;
      }
    });
  }
  // (a vertex the face's band left standing alone beside it — higher than three of its four neighbours by > 4 m — is a
  // fin, not rock: it comes down to its neighbours' middle height)
  const C = tc.cols;
  for (const f of falls) {
    const R = f.halfWidth + 8;
    tc.forEachIn(rectXZ(f.lip.x - R, f.lip.z - R, f.lip.x + R, f.lip.z + R), (i, x, z) => {
      const a = (x - f.lip.x) * f.dir.x + (z - f.lip.z) * f.dir.z;
      const l = Math.abs((x - f.lip.x) * f.dir.z - (z - f.lip.z) * f.dir.x);
      if (a <= 0.05 || a > 4.1 || l > f.halfWidth + 2 * side(f)) return;
      const nb = [H[i - 1], H[i + 1], H[i - C], H[i + C]].filter((v) => v !== undefined).sort((p0, q0) => p0 - q0);
      if (nb.length < 4) return;
      if (H[i] - nb[2] > 4) {
        H[i] = (nb[1] + nb[2]) / 2;
        n++;
      }
    });
  }
  return n;
}

/** What `roughenCliffs` did: vertices raised for the broken skyline, buttress vertices, cliff vertices painted rock. */
export interface CliffRoughening {
  skyline: number;
  buttress: number;
  painted: number;
  maxRaise: number;
}

/**
 * THE CLIFF FACES READ AS ROCK, NOT EXTRUDED PANELS (the captain, from the user's frame), within the containment rule —
 * every change RAISES ground, never lowers it, and nothing standable is added within the motor's reach of a hard line:
 *  - BROKEN SKYLINE: behind every sheer lip (a ≥ 6 m drop to a 4-neighbour) the top rises by 0–4.5 m of noise (8–14 m
 *    wavelength) fading out 10 m back — crags and notches along the rim, never below the rule's minimum (it only adds);
 *  - BUTTRESSES (plan-view relief): at the foot of a sheer face, floor vertices come up to the lip's height in noise
 *    patches 1–2 cells (2–4 m) deep — ribs that stand out of the face, the recesses between them (so no straight panel
 *    runs for long); a buttress top joins the upper side and is as unreachable as the lip; a vertex left boxed in by
 *    buttresses comes up with them (no pit);
 *  - CLIFF PAINT: every vertex on a ≥ 3 m face is painted `rock` (PAINT.rock = 2: World Art's strata / cracks);
 *  - LEFT ALONE: paths (± 8 m), pads (+ 6 m; arenas + 24 m), the water (+ 4 m), the cuts, the falls (± 16 m), the
 *    sight lines and the spawn's view axis (± 12 m); near a containment line (≤ 22 m) the arena's low side gets no
 *    skyline raise and no buttress at all (the margins and the reach report stay as the rims set them).
 */
export function roughenCliffs(tc: TerrainComposer, info: ReliefInfo, water: readonly River[]): CliffRoughening {
  const H = tc.heights;
  const C = tc.cols;
  const R = tc.rows;
  const cs = tc.cellSize;
  const L = info.layout;
  const vx = (i: number) => tc.originX + (i % C) * cs;
  const vz = (i: number) => tc.originZ + Math.floor(i / C) * cs;
  const sights = [...sightLines(L)];
  const va = viewAxis(L);
  if (va) sights.push([va.from[0], va.from[2], va.to[0], va.to[2]]);
  const { points, fallAfter } = layoutRiver(L);
  const falls = [...fallAfter].map((k) => points[k]);
  const cutRects = info.cuts.map((c) => {
    const [w0, , , w3] = c.wall;
    const ln = c.lane;
    return c.axis === 'z' ? { x0: w0 - 4, z0: ln.z0 - 14, x1: w3 + 4, z1: ln.z1 + 14 } : { x0: ln.x0 - 14, z0: w0 - 4, x1: ln.x1 + 14, z1: w3 + 4 };
  });
  const waters = water.map((w) => new RiverIndex(w, 6));
  const keep = new Uint8Array(C * R);
  for (let i = 0; i < C * R; i++) {
    const x = vx(i);
    const z = vz(i);
    let k = info.pathD[i] < 8;
    if (!k)
      k = L.stops.some((q) => {
        const m = q.boss ? 24 : 6;
        return [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])].some((r) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m) || Math.hypot(x - q.centre[0], z - q.centre[1]) < m + 4;
      });
    if (!k) k = falls.some((f) => Math.hypot(f.x - x, f.z - z) < 7); // (the lip and the pool; the gorge walls beside a fall are roughened too — the user's frame)
    if (!k) k = cutRects.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
    if (!k) k = sights.some(([ax, az, bx, bz]) => segNear(ax, az, bx, bz, x, z).d < 12);
    if (!k)
      k = waters.some((w) => {
        const h = w.sample(x, z);
        return !!h && h.dist <= h.halfWidth + 4;
      });
    if (!k && info.containD[i] <= 22 && info.arenaGroups.includes(info.shelfIndex(x, z))) k = true;
    if (k) keep[i] = 1;
  }
  const nb = (i: number): number[] => {
    const c = i % C;
    const r = Math.floor(i / C);
    const o: number[] = [];
    if (c > 0) o.push(i - 1);
    if (c < C - 1) o.push(i + 1);
    if (r > 0) o.push(i - C);
    if (r < R - 1) o.push(i + C);
    return o;
  };
  const n2 = (x: number, z: number, sd: number) => clamp((valueNoise(x / 7, z / 7, sd) * 0.65 + valueNoise(x / 3.2, z / 3.2, sd + 1) * 0.35 - 0.3) / 0.55, 0, 1);
  // a buttress top must be out of reach of everything round it: every vertex within the longest hop (22 m) stands
  // either ≥ 8.2 m below the top or at / above it (a buttress is part of a true wall, never a relay up a stepped one)
  const KB = Math.ceil(22 / cs);
  const wallTop = (i: number, top: number): boolean => {
    const c0 = i % C;
    const r0 = Math.floor(i / C);
    for (let dr = -KB; dr <= KB; dr++)
      for (let dc = -KB; dc <= KB; dc++) {
        const rr = r0 + dr;
        const cc = c0 + dc;
        if (rr < 0 || rr >= R || cc < 0 || cc >= C || (dr * dr + dc * dc) * cs * cs > 484) continue;
        const h = H[rr * C + cc];
        if (h < top - 0.05 && top - h < 8.2) return false;
      }
    return true;
  };
  // BUTTRESSES: two passes (depth 1, then 2 cells), each low vertex at the foot of a ≥ 6 m face
  let buttress = 0;
  const raisedDir = new Int32Array(C * R).fill(0);
  for (let i = 0; i < C * R; i++) {
    if (keep[i] || info.containD[i] <= 22) continue;
    let best = -1;
    for (const j of nb(i)) if (H[j] - H[i] >= 6 && (best < 0 || H[j] > H[best])) best = j;
    if (best < 0) continue;
    if (n2(vx(i), vz(i), 4711) < 0.45) continue;
    // (no new access: every other neighbour stands no higher than this foot, so the buttress top is as far above
    // everything round it as the lip was)
    if (nb(i).some((j) => j !== best && H[j] > H[i] + 0.05)) continue;
    if (!wallTop(i, H[best])) continue;
    raisedDir[i] = best - i;
  }
  for (let i = 0; i < C * R; i++)
    if (raisedDir[i]) {
      H[i] = H[i + raisedDir[i]];
      buttress++;
    }
  const deep: number[] = [];
  for (let i = 0; i < C * R; i++) {
    const d = raisedDir[i];
    if (!d) continue;
    const f = i - d; // the vertex in front (away from the face)
    if (f < 0 || f >= C * R || keep[f] || raisedDir[f] || info.containD[f] <= 22) continue;
    if (Math.abs((f % C) - (i % C)) > 1) continue;
    if (H[i] - H[f] < 6 || n2(vx(f), vz(f), 4711) < 0.7) continue;
    if (nb(f).some((j) => j !== i && H[j] > H[f] + 0.05)) continue;
    if (!wallTop(f, H[i])) continue;
    H[f] = H[i];
    deep.push(f);
    buttress++;
  }
  // no pit: a vertex whose 4-neighbours all stand ≥ 3 m over it comes up to the lowest of them
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < C * R; i++) {
      const ns = nb(i);
      if (ns.length < 4 || keep[i]) continue;
      const m = Math.min(...ns.map((j) => H[j]));
      if (m - H[i] >= 3) H[i] = m;
    }
  // BROKEN SKYLINE: distance back from each sheer lip over the plateau behind it (not down the face), ≤ 10 m
  const dist = new Float32Array(C * R).fill(Infinity);
  const q: number[] = [];
  for (let i = 0; i < C * R; i++) {
    if (keep[i]) continue;
    if (nb(i).some((j) => H[i] - H[j] >= 6)) {
      dist[i] = 0;
      q.push(i);
    }
  }
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    for (const j of nb(i)) {
      const d = dist[i] + cs;
      if (d > 10 || d >= dist[j] || keep[j] || H[j] < H[i] - 1.5) continue;
      dist[j] = d;
      q.push(j);
    }
  }
  let skyline = 0;
  let maxRaise = 0;
  const lift = new Float32Array(C * R);
  for (let i = 0; i < C * R; i++) {
    if (!(dist[i] <= 10)) continue;
    const x = vx(i);
    const z = vz(i);
    const crag = clamp((valueNoise(x / 11, z / 11, 977) * 0.7 + valueNoise(x / 4.5, z / 4.5, 978) * 0.3 - 0.25) / 0.6, 0, 1);
    let r = 4.5 * crag * (1 - dist[i] / 10);
    if (r <= 0.05) continue;
    // EVERY UP-GAP THAT WAS A WALL STAYS ONE: ground within the motor's longest hop (22 m) standing ≥ 8.2 m over this
    // vertex keeps ≥ 8.2 m over it after the raise (a raised plateau must not become a relay up the stepped walls)
    const c0 = i % C;
    const r0 = Math.floor(i / C);
    const K = Math.ceil(22 / cs);
    for (let dr = -K; dr <= K && r > 0.05; dr++)
      for (let dc = -K; dc <= K; dc++) {
        const rr = r0 + dr;
        const cc = c0 + dc;
        if (rr < 0 || rr >= R || cc < 0 || cc >= C || (dr * dr + dc * dc) * cs * cs > 484) continue;
        const g = H[rr * C + cc] - H[i];
        if (g >= 8.2) r = Math.min(r, g - 8.2);
      }
    if (r > 0.05) lift[i] = r;
  }
  const mark = new Uint8Array(C * R);
  for (let i = 0; i < C * R; i++)
    if (lift[i] > 0) {
      H[i] += lift[i];
      skyline++;
      maxRaise = Math.max(maxRaise, lift[i]);
      mark[i] = 1;
    }
  for (let i = 0; i < C * R; i++) if (raisedDir[i]) mark[i] = 1;
  for (const f of deep) mark[f] = 1;
  const cliffs = info.cliffs ?? new Uint8Array(C * R);
  for (let i = 0; i < C * R; i++)
    if (mark[i]) {
      cliffs[i] = 1;
      for (const j of nb(i)) cliffs[j] = 1;
    }
  info.cliffs = cliffs;
  // CLIFF PAINT
  let painted = 0;
  for (let i = 0; i < C * R; i++)
    if (nb(i).some((j) => H[i] - H[j] >= 3)) {
      tc.paint[i] = PAINT_ROCK;
      painted++;
    }
  return { skyline, buttress, painted, maxRaise };
}
const PAINT_ROCK = 2;

// ---------------------------------------------------------------------------------------------- relief solids
/**
 * The solids that belong to the relief: plain rock walls lining each close-quarters cut (the kick faces), rocks at the
 * lips of the falls, and rocks along the pond's shore. Returns the keep-out rectangles for trees.
 */
export function ascentReliefSolids(b: LevelBuilder, info: ReliefInfo, water: AscentWater, rng: Rng, sites: readonly Site[]): Rect[] {
  const keep: Rect[] = [];
  const hf = b.hf;
  // cut walls: from the lane floor − 0.6 up to the rim beside it (flush), from the lane edge to the next rim vertex row,
  // in 4 m blocks along the lane (plain faces: the kick walls)
  for (const cut of info.cuts) {
    const L = cut.lane;
    const along = cut.axis === 'z' ? [L.z0, L.z1] : [L.x0, L.x1];
    const planned: { box: Box3; material: 'rock' }[] = [];
    // (a RAVINE's lanes: its walls WANDER in plan — each 4 m piece's face set 0.6 m in to 1.5 m out by a slow noise —
    // but the kick slot (≤ 2.8 m wide) keeps parallel faces; their tops stop at RAVINE_SHEER over the floor, where the
    // sides lean back)
    const cq0 = info.layout.closeQuarters.find((c) => c.name === cut.name);
    const ravine = !!cq0 && cq0.wallHeight >= 7;
    const kick = ravine && (cut.axis === 'z' ? L.x1 - L.x0 : L.z1 - L.z0) <= 2.8;
    for (let u = along[0]; u < along[1] - 0.01; u += 4) {
      // (pieces ABUT exactly — the 5 cm overlap they had made coplanar faces that z-fight in the renderer: the structures
      // coder's coplanar-faces rule)
      const u1 = Math.min(along[1], u + 4);
      for (const side of [-1, 1]) {
        const W0 = cut.wall;
        const off = ravine && !kick ? 0.45 + 1.05 * clamp(valueNoise((u + 2) / 9, side * 17, 5501) * 1.4, -1, 1) : 0;
        const W: [number, number, number, number] = [W0[0] - (side < 0 ? off : 0), W0[1] - (side < 0 ? off : 0), W0[2] + (side > 0 ? off : 0), W0[3] + (side > 0 ? off : 0)];
        const [x0, z0, x1, z1] = cut.axis === 'z' ? (side < 0 ? [W[0], u, W[1], u1] : [W[2], u, W[3], u1]) : side < 0 ? [u, W[0], u1, W[1]] : [u, W[2], u1, W[3]];
        const r = b.terrainRange(rectXZ(x0, z0, x1, z1));
        const floor = r.min;
        const top = ravine ? Math.min(Math.max(r.max, floor + 2), floor + RAVINE_SHEER + 0.3) : Math.max(r.max, floor + 2);
        planned.push({ box: box3(x0, floor - 0.6, z0, x1, top, z1), material: 'rock' });
      }
    }
    // (a ravine's floor: wet stones and a few reeds along its west / south side — a trickle's bed — and, outside the
    // kick slot, talus at both walls' feet: decor, ≤ 0.5 m, no collision)
    if (ravine) {
      const lo = cut.axis === 'z' ? L.x0 : L.z0;
      const hi = cut.axis === 'z' ? L.x1 : L.z1;
      for (let u = along[0] + 0.8; u < along[1] - 0.5; u += rng.range(1.2, 2)) {
        const c = lo + rng.range(0.25, 0.7);
        const [x, z] = cut.axis === 'z' ? [c, u] : [u, c];
        b.decorAt('rock', x, z, { scale: rng.range(0.2, 0.36), yaw: rng.range(0, 6.28), tag: 'wet' });
        if (rng.chance(0.25)) b.decorAt('reeds', x + rng.range(-0.3, 0.3), z + rng.range(-0.3, 0.3), { scale: rng.range(0.5, 0.8) });
        if (!kick && rng.chance(0.6)) {
          const c2 = hi - rng.range(0.25, 0.6);
          const [x2, z2] = cut.axis === 'z' ? [c2, u + rng.range(-0.5, 0.5)] : [u + rng.range(-0.5, 0.5), c2];
          b.decorAt('rock', x2, z2, { scale: rng.range(0.24, 0.38), yaw: rng.range(0, 6.28), tag: 'talus' });
        }
      }
    }
    // (the captain's rock rule: a kick face is set INTO the cut's side — a piece standing free at a ramp end is dropped;
    // the heightfield's own sheer side stands there; and never a piece on another lane's floor: a ravine of several
    // lanes turns a corner)
    const otherLanes = info.cuts.filter((o) => o !== cut).map((o) => o.lane);
    const cutWet = [...water.reaches, water.pond].map((w) => new RiverIndex(w, 6));
    for (const pc of planned) {
      if (otherLanes.some((o) => pc.box.min.x < o.x1 - 0.05 && pc.box.max.x > o.x0 + 0.05 && pc.box.min.z < o.z1 - 0.05 && pc.box.max.z > o.z0 + 0.05)) continue;
      if (buriedShare(hf, pc.box, planned as unknown as Solid[]) < ROCK_FACE_BURIED) continue;
      // (never standing in water a runner uses — the heightfield's own side stands at a river's edge)
      if ([[pc.box.min.x, pc.box.min.z], [pc.box.max.x, pc.box.min.z], [pc.box.min.x, pc.box.max.z], [pc.box.max.x, pc.box.max.z]].some(([qx, qz]) => cutWet.some((w) => {
        const h = w.sample(qx, qz);
        return !!h && h.dist <= h.halfWidth + 0.5;
      }))) continue;
      b.solid(pc.box, 'rock', { tag: 'runnable', group: CUT_WALL_GROUP });
      keep.push({ x0: pc.box.min.x, z0: pc.box.min.z, x1: pc.box.max.x, z1: pc.box.max.z });
    }
  }
  // TORS: climbable rock perches with flat tops 3.5–5 m above the nearby path (archer posts / drop-attack perches),
  // 6–22 m off the paths, ≥ SEAL_KEEP + 4 m from every shelf step, a step boulder beside each (the way up for a jumper)
  const g = info.grid;
  const vi = (x: number, z: number) => clamp(Math.round((z - g.originZ) / g.cellSize), 0, g.rows - 1) * g.cols + clamp(Math.round((x - g.originX) / g.cellSize), 0, g.cols - 1);
  const pond = info.layout.pond;
  const wet = (x: number, z: number, grow: number) => ((x - pond.centre[0]) / (pond.rx + grow)) ** 2 + ((z - pond.centre[1]) / (pond.rz + grow)) ** 2 < 1;
  const riverIdx = new RiverIndex(water.river, 30);
  const nearWater = (x: number, z: number, m: number) => {
    const k = riverIdx.sample(x, z);
    return (!!k && k.dist < k.halfWidth + m) || wet(x, z, m);
  };
  const free = (bx: Box3, gap = 0.6) => !siteTouching(sites, bx) && b.query(box3(bx.min.x - gap, -1e4, bx.min.z - gap, bx.max.x + gap, 1e4, bx.max.z + gap)).length === 0;
  const arenaPads = info.layout.stops.filter((q) => q.boss && q.pad).map((q) => q.pad!);
  const lr = layoutRiver(info.layout);
  const fallPts = [...lr.fallAfter].map((k) => lr.points[k]);
  const viewNear = viewAxisNear(info.layout);
  const floorOK = (x0: number, z0: number, x1: number, z1: number, seal: number) => {
    for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]) {
      if (viewNear(x, z).d < VIEW_LANE + 1.5) return false; // the spawn's view axis
      if (info.tight?.inStretch(x, z)) return false; // the tight valley: no rock on its floor (decor stones only)
      if (fallPts.some((f) => Math.hypot(f.x - x, f.z - z) < 16)) return false;
      if (info.containD[vi(x, z)] < CONTAIN.reachH + 2) return false; // no launch point within a chain's reach of a containment line
      if (arenaPads.some((p) => x > p.x0 - 8 && x < p.x1 + 8 && z > p.z0 - 8 && z < p.z1 + 8)) return false; // no perch over an arena
      const [xl, xr] = info.floorEdges(z);
      if (x < xl + 1 || x > xr - 1 || info.boundaryDistance(x, z) < seal) return false;
    }
    return true;
  };
  const tors: ReliefInfo['tors'] = [];
  const cands: { x: number; z: number; pd: number }[] = [];
  for (let z = g.originZ + 10; z < g.originZ + (g.rows - 6) * g.cellSize; z += 3)
    for (let x = g.originX + 10; x < g.originX + (g.cols - 6) * g.cellSize; x += 3) {
      const pd = info.pathD[vi(x, z)];
      if (pd >= 6 && pd <= 30) cands.push({ x: x + rng.range(-1, 1), z: z + rng.range(-1, 1), pd });
    }
  for (let k = cands.length - 1; k > 0; k--) {
    const j = rng.int(0, k);
    [cands[k], cands[j]] = [cands[j], cands[k]];
  }
  for (const c of cands) {
    if (tors.length >= 18) break;
    if (tors.some((t) => Math.hypot(t.x - c.x, t.z - c.z) < 34)) continue;
    const w = rng.range(3.6, 4.4);
    const x0 = c.x - w / 2;
    const z0 = c.z - w / 2;
    const x1 = c.x + w / 2;
    const z1 = c.z + w / 2;
    if (!floorOK(x0 - 3, z0 - 3, x1 + 3, z1 + 3, SEAL_KEEP + 4) || nearWater(c.x, c.z, 6) || hf.slopeDeg(c.x, c.z) > 18) continue;
    const r = b.terrainRange(rectXZ(x0, z0, x1, z1));
    if (r.max - r.min > 1.6) continue;
    const py = info.pathY[vi(c.x, c.z)];
    const top = Math.max(r.max + 3, py + rng.range(3.5, 5));
    if (top - py > 5.2 || top - r.min > 6) continue;
    // (rule P: within 18 m of an arena's pad nothing reachable stands > 4.5 m over its floor — a perch the boss cannot
    // reach lets the player farm it)
    if (info.layout.stops.some((st) => st.boss && st.pad && Math.hypot(Math.max(st.pad.x0 - c.x, 0, c.x - st.pad.x1), Math.max(st.pad.z0 - c.z, 0, c.z - st.pad.z1)) < 18 + w && top > st.y + 4.5)) continue;
    const box = box3(x0, r.min - 0.6, z0, x1, top, z1);
    if (!free(box, 1.5)) continue;
    // the step boulder on the side away from the path (1.5–1.9 m: a jump, then a grab onto the tor)
    const ang = rng.range(0, Math.PI * 2);
    let step: Box3 | null = null;
    for (let t = 0; t < 6 && !step; t++) {
      const a2 = ang + (t * Math.PI) / 3;
      // axis-aligned beside one face, overlapping the tor by 0.1 m (no wedge gap)
      const sw = rng.range(1.4, 1.8);
      const q = Math.round((a2 / (Math.PI / 2)) % 4 + 4) % 4;
      const d = w / 2 + sw / 2 - 0.1;
      const sx = c.x + (q === 0 ? d : q === 2 ? -d : 0);
      const sz = c.z + (q === 1 ? d : q === 3 ? -d : 0);
      const sr = b.terrainRange(rectXZ(sx - sw / 2, sz - sw / 2, sx + sw / 2, sz + sw / 2));
      const sb = box3(sx - sw / 2, sr.min - 0.5, sz - sw / 2, sx + sw / 2, sr.max + rng.range(1.5, 1.9), sz + sw / 2);
      if (info.pathD[vi(sx, sz)] > 3.5 && free(sb, 0.85) && top - sb.max.y <= 3.4) step = sb;
    }
    if (!step) continue;
    b.solid(box, 'rock', { tag: 'rock', climbable: true });
    b.solid(step, 'rock', { tag: 'rock' });
    keep.push({ x0, z0, x1, z1 }, { x0: step.min.x, z0: step.min.z, x1: step.max.x, z1: step.max.z });
    tors.push({ x: c.x, z: c.z, top, above: top - py, w, step: [(step.min.x + step.max.x) / 2, (step.min.z + step.max.z) / 2] });
  }
  info.tors = tors;
  // COVER BOULDERS beside the paths (2.5–9 m off the centre line, never on it): vault rocks (≤ 1.2 m) and cover rocks
  // (1.6–2.4 m), every ≈ 14 m along each path, alternating sides
  for (const p of info.layout.paths) {
    let acc = rng.range(0, 10);
    for (let k = 0; k + 1 < p.points.length; k++) {
      const [ax, , az] = p.points[k];
      const [bx2, , bz] = p.points[k + 1];
      const L = Math.hypot(bx2 - ax, bz - az);
      if (L < 1) continue;
      const tx = (bx2 - ax) / L;
      const tz = (bz - az) / L;
      for (let u = acc; u < L; u += rng.range(11, 17)) {
        const side = rng.chance(0.5) ? 1 : -1;
        const off = p.width / 2 + rng.range(3.4, 7.5);
        const x = ax + tx * u - tz * off * side;
        const z = az + tz * u + tx * off * side;
        if (nearWater(x, z, 2) || !floorOK(x - 1, z - 1, x + 1, z + 1, SEAL_KEEP)) continue;
        const vault = rng.chance(0.5);
        const w = vault ? rng.range(1.1, 1.6) : rng.range(1.6, 2.6);
        const r = b.terrainRange(rectXZ(x - w / 2, z - w / 2, x + w / 2, z + w / 2));
        if (r.max - r.min > 0.8) continue;
        // never a lone slab on flat ground: only at the foot of a bank (the ground 3.5 m further out from the path
        // stands ≥ 1.2 m higher — the rock is a piece of the slope behind it)
        if (b.th(x - tz * side * 3.5, z + tx * side * 3.5) - r.min < 1.2) continue;
        const h = vault ? rng.range(0.9, 1.15) : rng.range(1.6, 2.4);
        const bx3 = box3(x - w / 2, r.min - 0.4, z - w / 2, x + w / 2, r.max + h, z + w / 2);
        if (!free(bx3, 0.8)) continue;
        b.solid(bx3, 'rock', { tag: 'outcrop' });
        keep.push({ x0: bx3.min.x, z0: bx3.min.z, x1: bx3.max.x, z1: bx3.max.z });
      }
      acc = 0;
    }
  }
  // (no rocks at the falls' lips: a lip is a shelf step, and a rock there is a stair up it — stage 2 rock work)
  // the pond's rock shore: a rock every ≈ 9 m round the water's edge (off the paths and sites)
  const wetAll = [...water.reaches, water.pond].map((w) => new RiverIndex(w, 6));
  const n = Math.round((2 * Math.PI * Math.sqrt((pond.rx ** 2 + pond.rz ** 2) / 2)) / 9);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rng.range(-0.1, 0.1);
    const g = rng.range(1.5, 3);
    const x = pond.centre[0] + Math.cos(a) * (pond.rx + g);
    const z = pond.centre[1] + Math.sin(a) * (pond.rz + g);
    const s = rng.range(1.2, 2.4);
    const box = box3(x - s / 2, 0, z - s / 2, x + s / 2, 0, z + s / 2);
    if (siteTouching(sites, box) || b.query(box3(box.min.x - 1, -1e4, box.min.z - 1, box.max.x + 1, 1e4, box.max.z + 1)).length) continue;
    // (never in water a runner uses, nor within 1 m of it — a mouth's water runs out past the pond's edge: the movement
    // coder's diagnosis, a water-runner mantled onto such a rock at the inflow mouth)
    if (
      [[box.min.x - 1, box.min.z - 1], [box.max.x + 1, box.min.z - 1], [box.min.x - 1, box.max.z + 1], [box.max.x + 1, box.max.z + 1], [x, z]].some(([qx, qz]) =>
        wetAll.some((w) => {
          const h = w.sample(qx, qz);
          return !!h && h.dist <= h.halfWidth + 1;
        }),
      )
    )
      continue;
    const r = b.terrainRange(rectXZ(box.min.x, box.min.z, box.max.x, box.max.z));
    b.solid(box3(box.min.x, r.min - 0.5, box.min.z, box.max.x, r.max + rng.range(0.5, 1.1), box.max.z), 'rock', { tag: 'outcrop' });
    keep.push({ x0: box.min.x, z0: box.min.z, x1: box.max.x, z1: box.max.z });
  }
  // (no flat breakers: lone boulders dropped on flat ground read as concrete blocks — the Opus re-review; the dense
  // foliage fills the flats instead, and the flat metric counts it)
  // --- STAGE 2 ---------------------------------------------------------------------------------------------------
  // OPENERS (plan §11.11): at each squad off the arenas, a plain RUNNABLE rock face beside the path on the approach
  // (6.5–8 m long, 3.2–3.5 m tall, 1.4 m thick, 1.2–2 m off the path's edge) ending at a GRAB ledge block whose flat
  // top (2.6 × 2.6 m) stands 4.2–4.8 m over the path: wall-run the face and jump to the ledge, or grab the face's top
  // (≤ 3.5 m: a jump + grab), mantle, and step up 1–1.3 m — a perch over the squad for a drop attack
  const openers: ReliefInfo['openers'] = [];
  // near a containment line an opener may stand only on its UPPER side (beyond the line it raises no launch point for
  // the arena): every line cell within a chain's reach + 2 m is of a lower shelf group than the spot
  const upperSideOnly = (x: number, z: number) => {
    const gi = info.shelfIndex(x, z);
    const R = Math.ceil((CONTAIN.reachH + 2) / g.cellSize);
    const c0 = Math.round((x - g.originX) / g.cellSize);
    const r0 = Math.round((z - g.originZ) / g.cellSize);
    for (let dr = -R; dr <= R; dr++)
      for (let dc = -R; dc <= R; dc++) {
        const rr = r0 + dr;
        const cc = c0 + dc;
        if (rr < 0 || rr >= g.rows || cc < 0 || cc >= g.cols || Math.hypot(dr, dc) * g.cellSize > CONTAIN.reachH + 2) continue;
        const j = rr * g.cols + cc;
        if (info.containD[j] > 0.01) continue;
        // a LOW-side line cell (a 4-neighbour of a higher group) of this spot's group or above: the spot is inside
        const lx = g.originX + cc * g.cellSize;
        const lz = g.originZ + rr * g.cellSize;
        const lj = info.shelfIndex(lx, lz);
        const low = [[g.cellSize, 0], [-g.cellSize, 0], [0, g.cellSize], [0, -g.cellSize]].some(([ddx, ddz]) => info.shelfIndex(lx + ddx, lz + ddz) > lj);
        if (low && lj >= gi) return false;
      }
    return true;
  };
  const openerWet = [...water.reaches, water.pond].map((w) => new RiverIndex(w, 6));
  const openerFloorOK = (x0: number, z0: number, x1: number, z1: number) => {
    for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]) {
      if (info.tight?.inStretch(x, z)) return false; // the tight valley: no rock solid on its floor
      if (fallPts.some((f) => Math.hypot(f.x - x, f.z - z) < 12)) return false;
      if (info.containD[vi(x, z)] < CONTAIN.reachH + 2 && !upperSideOnly(x, z)) return false;
      if (arenaPads.some((p) => x > p.x0 - 8 && x < p.x1 + 8 && z > p.z0 - 8 && z < p.z1 + 8)) return false;
      const [xl, xr] = info.floorEdges(z);
      if (x < xl - 4 || x > xr + 4) return false;
      if (info.boundaryDistance(x, z) < 4) return false;
    }
    return true;
  };
  for (const grp of info.layout.groups) {
    if (grp.arena) continue;
    let placed = false;
    for (const p of info.layout.paths) {
      if (placed) break;
      for (let k = 0; k + 1 < p.points.length && !placed; k++) {
        const [ax, ay, az] = p.points[k];
        const [bx2, by2, bz] = p.points[k + 1];
        const L = Math.hypot(bx2 - ax, bz - az);
        if (L < 9 || Math.abs(by2 - ay) / L > 0.45) continue;
        const tx = (bx2 - ax) / L;
        const tz = (bz - az) / L;
        for (let u = 1; u + 8 < L && !placed; u += 1.5) {
          // the face ends 8–20 m before the squad (on the approach)
          const ex = ax + tx * (u + 8);
          const ez = az + tz * (u + 8);
          const dg = Math.hypot(ex - grp.at[0], ez - grp.at[1]);
          if (dg < 6 || dg > 30) continue;
          for (const side of [1, -1]) {
            const len = rng.range(6.5, 8);
            const off = p.width / 2 + PATH_SHOULDER + rng.range(1.2, 2) + 0.7; // the face 1.2–2 m off the path's flat floor
            const cx = ax + tx * (u + len / 2) - tz * off * side;
            const cz = az + tz * (u + len / 2) + tx * off * side;
            const alongX = Math.abs(tx) >= Math.abs(tz);
            const hx = alongX ? len / 2 : 0.7;
            const hz = alongX ? 0.7 : len / 2;
            // (a box: the face runs along the leg's dominant axis — within 45° of the path, still a wall to run)
            void 0;
            const fx0 = cx - hx;
            const fz0 = cz - hz;
            const fx1 = cx + hx;
            const fz1 = cz + hz;
            if (!openerFloorOK(fx0 - 2, fz0 - 2, fx1 + 2, fz1 + 2) || nearWater(cx, cz, 4)) continue;
            const r = b.terrainRange(rectXZ(fx0, fz0, fx1, fz1));
            if (r.max - r.min > 1) continue;
            const py = ay + (by2 - ay) * ((u + len / 2) / L);
            if (Math.abs(r.min - py) > 1.2 || Math.abs(r.max - py) > 1.5) continue; // on the path's own level (not up on a cut's rim)
            const fh = rng.range(3.2, 3.5);
            const face = box3(fx0, r.min - 0.5, fz0, fx1, py + fh, fz1);
            // the ledge block at the face's far end (towards the squad), overlapping it 0.1 m
            const lw = 2.6;
            const ax2 = alongX ? Math.sign(tx) : 0;
            const az2 = alongX ? 0 : Math.sign(tz);
            const nx2 = alongX ? 0 : -Math.sign(tz) * side;
            const nz2 = alongX ? Math.sign(tx) * side : 0;
            const lcx = cx + ax2 * (len / 2 + lw / 2 - 0.1) + nx2 * 1.2;
            const lcz = cz + az2 * (len / 2 + lw / 2 - 0.1) + nz2 * 1.2;
            const lr2 = b.terrainRange(rectXZ(lcx - lw / 2, lcz - lw / 2, lcx + lw / 2, lcz + lw / 2));
            const ledgeTop = py + fh + rng.range(1, 1.3);
            const ledge = box3(lcx - lw / 2, lr2.min - 0.5, lcz - lw / 2, lcx + lw / 2, ledgeTop, lcz + lw / 2);
            if (!openerFloorOK(ledge.min.x - 2, ledge.min.z - 2, ledge.max.x + 2, ledge.max.z + 2)) continue;
            if ([[ledge.min.x, ledge.min.z], [ledge.max.x, ledge.min.z], [ledge.min.x, ledge.max.z], [ledge.max.x, ledge.max.z], [fx0, fz0], [fx1, fz0], [fx0, fz1], [fx1, fz1]].some(([qx, qz]) => info.pathD[vi(qx, qz)] < PATH_SHOULDER + 1)) continue;
            // (beside the path on purpose: the path's site corridor is no bar here; its floor, pads and solids are)
            const onPad = (q: Box3) => info.layout.stops.some((st) => [...(st.pad ? [st.pad] : []), ...(st.annex ?? [])].some((pr) => q.max.x > pr.x0 - 1 && q.min.x < pr.x1 + 1 && q.max.z > pr.z0 - 1 && q.min.z < pr.z1 + 1));
            const clear = (q: Box3) => !onPad(q) && b.query(box3(q.min.x - 1, -1e4, q.min.z - 1, q.max.x + 1, 1e4, q.max.z + 1)).filter((o) => o !== undefined).length === 0;
            if (!clear(face) || !clear(box3(ledge.min.x, ledge.min.y, ledge.min.z, ledge.max.x, ledge.max.y, ledge.max.z))) continue;
            // (the captain's rock rule: a parkour face is set INTO a slope — a face and ledge standing free are blocks)
            if (buriedShare(b.hf, face) < ROCK_FACE_BURIED || buriedShare(b.hf, ledge) < ROCK_FACE_BURIED) continue;
            // (never standing in water a runner uses: a water-runner mantles onto a face's foot)
            if ([face, ledge].some((q) => [[q.min.x, q.min.z], [q.max.x, q.min.z], [q.min.x, q.max.z], [q.max.x, q.max.z]].some(([qx, qz]) => openerWet.some((w) => {
              const h = w.sample(qx, qz);
              return !!h && h.dist <= h.halfWidth + 0.5;
            })))) continue;
            b.solid(face, 'rock', { tag: 'runnable' });
            b.solid(ledge, 'rock', { tag: 'grab' });
            keep.push({ x0: face.min.x, z0: face.min.z, x1: face.max.x, z1: face.max.z }, { x0: ledge.min.x, z0: ledge.min.z, x1: ledge.max.x, z1: ledge.max.z });
            openers.push({
              group: grp.id,
              name: grp.name,
              path: p.id,
              face: { x0: face.min.x, z0: face.min.z, x1: face.max.x, z1: face.max.z, top: face.max.y, ground: r.min },
              ledge: { x: lcx, z: lcz, top: ledgeTop, w: lw },
              squad: [grp.at[0], grp.at[1]],
              aboveSquad: ledgeTop - py,
            });
            placed = true;
            break;
          }
        }
      }
    }
  }
  info.openers = openers;
  // LEG 3's SWITCHBACK SLABS (the lead: the bands' climb offered as a shortcut): on each band a 20 m runnable rock slab
  // set into it — its south face the band's own (straight, vertical: a wall-run's face), its body buried in the upper
  // bench, its top flush with the upper stretch's bench
  {
    const st = SWITCHBACKS.stretches.map((id) => info.layout.paths.find((p) => p.id === id));
    if (st.every(Boolean)) {
      const g = info.grid;
      for (const [k, x0, x1] of [[0, 24, 44], [1, 26, 46]] as const) {
        const lo = st[k]!;
        const hi = st[k + 1]!;
        let zb = 0;
        let nb = 0;
        let yTop = -Infinity;
        let yLo = Infinity;
        for (let x = x0; x <= x1; x += 2) {
          const a = stretchAt(lo, x);
          const c = stretchAt(hi, x);
          zb += (a.z + c.z) / 2;
          nb++;
          yTop = Math.max(yTop, c.y);
          yLo = Math.min(yLo, a.y);
        }
        zb /= nb;
        // (the step lies between the grid rows either side of the band line: the face 0.3 m past the lower row: ≥ 2.5 m of face over its foot)
        const zr = g.originZ + Math.floor((zb - g.originZ) / g.cellSize) * g.cellSize;
        const slab = box3(x0, yLo - 0.5, zr + 0.3, x1, yTop, zr + g.cellSize + 0.4);
        if (buriedShare(b.hf, slab) < ROCK_FACE_BURIED) continue;
        b.solid(slab, 'rock', { tag: 'runnable' });
        keep.push({ x0: slab.min.x, z0: slab.min.z, x1: slab.max.x, z1: slab.max.z });
      }
    }
  }
  // LEG 3's SLOT GORGE: the two faces (the structures coders' boxes — these stand in for them in the preview): straight,
  // vertical, down to the pit's floor for their whole length (nothing passes under), their tops at the rim's height
  if (info.layout.paths.some((p) => p.id === 'far-deck')) {
    for (const f of slotFaces()) {
      b.solid(f.box, 'stone', { tag: 'runnable' });
      keep.push({ x0: f.box.min.x, z0: f.box.min.z, x1: f.box.max.x, z1: f.box.max.z });
    }
  }
  // LEG 4's GORGE (the journey): its two faces, stand-ins for the journey coder's boxes
  if (info.layout.paths.some((p) => p.id === 'gorge-far')) {
    for (const f of templeGorgeFaces()) {
      b.solid(f.box, 'stone', { tag: 'runnable' });
      keep.push({ x0: f.box.min.x, z0: f.box.min.z, x1: f.box.max.x, z1: f.box.max.z });
    }
  }
  // FALL ROCK WORK at the falls that close no arena (≥ 16 m from every containment line): boulder steps on the bank
  // beside the drop (1.4 → 1.6 m risers, tops ≤ 1.7 m apart: jumps), the last a climbable rock up to the upper bank —
  // a climb beside the cascade (a flank: the step is no seal); plunge-pool rim boulders at the foot
  const fallWork: ReliefInfo['fallWork'] = [];
  // (the assembly's wet-rock rule: no water within 1 m of the footprint, sampled every 0.5 m — the water as built, its
  // reaches split at the falls, each pool reach from below its sheet)
  const builtWet = [...water.reaches, water.pond].map((w) => new RiverIndex(w, 6));
  const wetFoot = (bb: Box3) => {
    for (let qx = bb.min.x - 1; qx <= bb.max.x + 1 + 1e-6; qx += 0.5)
      for (let qz = bb.min.z - 1; qz <= bb.max.z + 1 + 1e-6; qz += 0.5)
        if (nearWater(qx, qz, 0) || builtWet.some((ix) => {
          const k = ix.sample(qx, qz);
          return !!k && k.dist <= k.halfWidth;
        })) return true;
    return false;
  };
  const dropLater = new Set<Solid>();
  // (journey only, as the lips: today's staircases stand as on main)
  const onJourney = !!journeyOf(info.layout);
  const sheets = onJourney ? water.falls.map((f) => curtainFrame(f as Fall, [...water.reaches, water.pond])) : [];
  for (const k of lr.fallAfter) {
    const top = lr.points[k];
    const foot = lr.points[k + 1];
    if (info.containD[vi(top.x, top.z)] < CONTAIN.reachH + 2 || info.containD[vi(foot.x, foot.z)] < CONTAIN.reachH + 2) continue;
    const dx = foot.x - top.x;
    const dz = foot.z - top.z;
    const L = Math.hypot(dx, dz) || 1;
    const ux = dx / L;
    const uz = dz / L;
    const rk = riverIdx.sample(foot.x, foot.z);
    const hw = rk ? rk.halfWidth : 3;
    const pieces: Box3[] = [];
    for (const side of [1, -1]) {
      if (pieces.length) break;
      // a column of boulders on this bank, from below the drop to its top
      // (its inner edge ≥ 1.5 m outside the curtain's footprint — the sheet's width + 0.5: the column stood through the
      // sheet's edge band; the curtain is framed by the flow INTO the lip, which turns from the top → foot line)
      // (clear of the sheet as built: a snapped lip moves the curtain up to 2.8 m — its footprint, grown 1.2 m, is kept
      // clear by stepping the column out up to 3 m; the assembly drops a rock in a curtain's footprint)
      let bankOff = hw + 3.6;
      for (let extra = 0; extra <= (onJourney ? 3 : 0); extra++) {
        const off = hw + 3.6 + extra;
        let hitsSheet = false;
        for (let s2 = 0; s2 < Math.max(2, Math.ceil((top.y - foot.y) / 1.6)) && !hitsSheet; s2++) {
          const back = 2.0 * (Math.max(2, Math.ceil((top.y - foot.y) / 1.6)) - s2);
          const sx = top.x + ux * back - uz * off * side;
          const sz = top.z + uz * back + ux * off * side;
          for (const [qx, qz] of [[sx - 1.05, sz - 1.05], [sx + 1.05, sz - 1.05], [sx - 1.05, sz + 1.05], [sx + 1.05, sz + 1.05], [sx, sz]]) if (sheets.some((c) => c.inFoot(qx, qz, 1.2))) hitsSheet = true;
        }
        bankOff = off;
        if (!hitsSheet) break;
      }
      const steps: Box3[] = [];
      const drop = top.y - foot.y;
      const n = Math.max(2, Math.ceil(drop / 1.6));
      let ok = true;
      for (let s2 = 0; s2 < n && ok; s2++) {
        const back = 2.0 * (n - s2); // downstream of the lip, stepping up toward it (blocks 2.1 m wide: they overlap, no wedge gap)
        const sx = top.x + ux * back - uz * bankOff * side;
        const sz = top.z + uz * back + ux * bankOff * side;
        const w = 2.1;
        const sr = b.terrainRange(rectXZ(sx - w / 2, sz - w / 2, sx + w / 2, sz + w / 2));
        const stepTop = Math.min(top.y + 0.6, sr.min + 1 + 1.5 * (s2 + 1) - (sr.min - foot.y));
        const tY = Math.max(sr.max + 0.6, foot.y + 1.5 * (s2 + 1));
        const bx4 = box3(sx - w / 2, sr.min - 0.5, sz - w / 2, sx + w / 2, Math.min(tY, top.y + 0.8), sz + w / 2);
        void stepTop;
        if (bx4.max.y < sr.max + 0.4 || nearWater(sx, sz, 0.6) || !free(bx4, 0.85) || info.pathD[vi(sx, sz)] < 4) ok = false;
        else steps.push(bx4);
      }
      if (!ok) continue;
      // (a staircase with a step within 1 m of water — the assembly's wet-rock rule — is placed as before, so every id
      // after it holds, and taken out at the end of the pass, whole: its middle step alone dropped left the rest standing
      // as lone tall rocks)
      const wetSteps = onJourney && steps.some(wetFoot);
      for (const st of steps) {
        const so = b.solid(st, 'rock', { tag: 'rock', climbable: st === steps[steps.length - 1] });
        if (wetSteps) {
          dropLater.add(so);
          continue;
        }
        keep.push({ x0: st.min.x, z0: st.min.z, x1: st.max.x, z1: st.max.z });
        pieces.push(st);
      }
    }
    // rim boulders round the plunge pool (out of the water)
    for (let j = 0; j < 4; j++) {
      const a = rng.range(0, Math.PI * 2);
      const d = hw + rng.range(2.5, 4.5);
      const x = foot.x + ux * 4 + Math.cos(a) * d;
      const z = foot.z + uz * 4 + Math.sin(a) * d;
      const w = rng.range(1.2, 2.2);
      const rr = b.terrainRange(rectXZ(x - w / 2, z - w / 2, x + w / 2, z + w / 2));
      const bx5 = box3(x - w / 2, rr.min - 0.4, z - w / 2, x + w / 2, rr.max + rng.range(0.8, 1.6), z + w / 2);
      if (nearWater(x, z, 0.8) || rr.max - rr.min > 1.2 || !free(bx5, 0.85) || info.pathD[vi(x, z)] < 4) continue;
      b.solid(bx5, 'rock', { tag: 'outcrop' });
      keep.push({ x0: bx5.min.x, z0: bx5.min.z, x1: bx5.max.x, z1: bx5.max.z });
      pieces.push(bx5);
    }
    fallWork.push({ x: top.x, z: top.z, drop: top.y - foot.y, pieces: pieces.length, climb: pieces.some((q) => q.max.y >= top.y) });
  }
  info.fallWork = fallWork;
  if (dropLater.size) for (let i = b.solids.length - 1; i >= 0; i--) if (dropLater.has(b.solids[i])) b.solids.splice(i, 1);
  info.keepOut.push(...keep);
  // (the level yards: no forest, no undergrowth, no thicket, no rock)
  if (info.layout.stops.some((st) => st.boss === 'banditKing')) info.keepOut.push(KEEPER_YARD_RECT, FORT_FOOTPRINT);
  // (no wedge gap between two cuts' wall pieces where their lanes meet: a gap < 0.8 m is closed — the one piece reaches
  // to the other)
  {
    const walls = b.solids.filter((s) => s.group === CUT_WALL_GROUP);
    for (const a of walls)
      for (const c of walls) {
        if (a === c) continue;
        const ov = (p0: number, p1: number, q0: number, q1: number) => Math.min(p1, q1) - Math.max(p0, q0);
        if (ov(a.box.min.y, a.box.max.y, c.box.min.y, c.box.max.y) <= 0) continue;
        const gx = c.box.min.x - a.box.max.x;
        if (gx > 0 && gx < 0.8 && ov(a.box.min.z, a.box.max.z, c.box.min.z, c.box.max.z) > 0) a.box.max.x = c.box.min.x;
        const gz = c.box.min.z - a.box.max.z;
        if (gz > 0 && gz < 0.8 && ov(a.box.min.x, a.box.max.x, c.box.min.x, c.box.max.x) > 0) a.box.max.z = c.box.min.z;
      }
  }
  return keep;
}

// ---------------------------------------------------------------------------------------------- sites (provisional)
/**
 * The keep-out sites a landform pass must respect, derived from the layout until the structures coder exports the
 * ascent's own list: every pad (2 m margin), every path (half width + 3 m), every close-quarters lane (3 m), the pond
 * (its water + 4 m shore), the bells (3 m) and the group posts (3 m).
 */
export function layoutSites(layout: AscentLayout): Site[] {
  const out: Site[] = [];
  for (const s of layout.stops) {
    // an arena's pad keeps 18 m clear of landforms (rule P: nothing reachable > 4.5 m over its floor within 18 m)
    if (s.pad) out.push({ kind: 'pad', name: s.id, rect: s.pad, margin: s.boss ? 18 : 2 });
    (s.annex ?? []).forEach((a, k) => out.push({ kind: 'pad', name: `${s.id} annex ${k + 1}`, rect: a, margin: 2 }));
  }
  for (const p of layout.paths) out.push({ kind: 'route', name: p.id, line: p.points.map((q) => [q[0], q[2]] as [number, number]), margin: p.width / 2 + 3 });
  for (const cq of layout.closeQuarters) out.push({ kind: 'pad', name: cq.name, rect: cq.lane, margin: 3 });
  const pd = layout.pond;
  out.push({ kind: 'pad', name: 'mirror pond', rect: { x0: pd.centre[0] - pd.rx, z0: pd.centre[1] - pd.rz, x1: pd.centre[0] + pd.rx, z1: pd.centre[1] + pd.rz }, margin: 4 });
  for (const b of layout.bells) out.push({ kind: 'post', name: `bell ${b.stop}`, line: [b.at], margin: 3 });
  for (const g of layout.groups) out.push({ kind: 'post', name: `group ${g.id}`, line: [g.at], margin: 3 });
  // the journey's own features: the paddies, the mill brook, the side stream, the washed-out gap
  const J = journeyOf(layout);
  if (J) {
    J.paddies.forEach((q, k) => out.push({ kind: 'pad', name: `paddy ${k + 1}`, rect: q.rect, margin: 2 }));
    out.push({ kind: 'route', name: 'mill brook', line: J.millBrook.points.map((q) => [q[0], q[2]] as [number, number]), margin: J.millBrook.width / 2 + 2 });
    out.push({ kind: 'route', name: 'side stream', line: J.sideStream.points.map((q) => [q[0], q[2]] as [number, number]), margin: J.sideStream.width / 2 + 2 });
    (J.brooks ?? []).forEach((st, k) => out.push({ kind: 'route', name: `brook ${k + 1}`, line: st.points.map((q) => [q[0], q[2]] as [number, number]), margin: st.width / 2 + 2 }));
    out.push({ kind: 'route', name: 'the washed-out gap', line: [[...J.gap.from], [...J.gap.to]], margin: 6 });
  }
  return out;
}

/** Ground the landform pass must leave alone in the ascent: SEAL_KEEP m round every shelf step, 16 m round every fall,
 *  the valley walls. */
export function reliefProtect(info: ReliefInfo): (x: number, z: number) => boolean {
  const viewNear = viewAxisNear(info.layout);
  // the falls too: the carve slopes the upper shelf's bank toward the water there, so a landform rise just below a fall
  // could close the step
  const { points, fallAfter } = layoutRiver(info.layout);
  const falls = [...fallAfter].map((k) => points[k]);
  // and the cuts (lane, walls, ramps + 3 m): the pit filler would read a trench as a closed depression and fill it
  const cutRects = info.cuts.map((c) => {
    const [w0, , , w3] = c.wall;
    const L = c.lane;
    return c.axis === 'z' ? { x0: w0 - 3, z0: L.z0 - 13, x1: w3 + 3, z1: L.z1 + 13 } : { x0: L.x0 - 13, z0: w0 - 3, x1: L.x1 + 13, z1: w3 + 3 };
  });
  // and the slot gorge (its pit is a trench too: the filler raised it to 50.7)
  const S = LEG3_SLOT;
  const gorge = info.layout.paths.some((p) => p.id === 'far-deck') ? { x0: S.bay.x0 - 3, z0: S.ramp.zTop - 4, x1: S.x + 6, z1: S.far.z1 + 6 } : null;
  // (and leg 4's gorge: its pit, decks, bay and ramp are level floors)
  const G4 = LEG4_JOURNEY.gorge;
  const gorge4 = info.layout.paths.some((p) => p.id === 'gorge-far') ? { x0: G4.faces.west.x0 - 3, z0: G4.stair.z0 - 2, x1: G4.bay.x1 + 3, z1: G4.far.z1 + 2 } : null;
  // (and leg 4's frozen lake: its ice is a level floor and its island a mound — no landform on them)
  const lake = gorge4 ? { x0: Math.min(...LEG4_LAKE.outline.map((q) => q[0])) - 4, z0: Math.min(...LEG4_LAKE.outline.map((q) => q[1])) - 4, x1: Math.max(...LEG4_LAKE.outline.map((q) => q[0])) + 4, z1: Math.max(...LEG4_LAKE.outline.map((q) => q[1])) + 4 } : null;
  return (x, z) => {
    if (falls.some((f) => Math.hypot(f.x - x, f.z - z) < 16)) return true;
    if (lake && x >= lake.x0 && x <= lake.x1 && z >= lake.z0 && z <= lake.z1) return true;
    if (gorge4 && x >= gorge4.x0 && x <= gorge4.x1 && z >= gorge4.z0 && z <= gorge4.z1) return true;
    if (cutRects.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)) return true;
    if (gorge && x >= gorge.x0 && x <= gorge.x1 && z >= gorge.z0 && z <= gorge.z1) return true;
    if (gorge && x >= S.lesson.bench.x0 - 2 && x <= S.lesson.bench.x1 + 2 && z >= S.lesson.bench.z0 - 2 && z <= S.lesson.rimZ0) return true;
    if (info.boundaryDistance(x, z) < SEAL_KEEP) return true;
    if (viewNear(x, z).d < VIEW_LANE + 4) return true; // the spawn's view axis: nothing taller than 0.5 m within 4 m
    if (info.tight?.inStretch(x, z)) return true; // the tight valley: no landform on its floor or walls
    // rule P (the structures coder's arena perch rule): no landform within 18 m of an arena pad (a rock there would
    // stand > floor + 4.5 m: a perch the boss cannot reach)
    if (info.layout.stops.some((q) => q.boss && q.pad && x > q.pad.x0 - 18 && x < q.pad.x1 + 18 && z > q.pad.z0 - 18 && z < q.pad.z1 + 18)) return true;
    const g = info.grid;
    const ci = clamp(Math.round((z - g.originZ) / g.cellSize), 0, g.rows - 1) * g.cols + clamp(Math.round((x - g.originX) / g.cellSize), 0, g.cols - 1);
    if (info.containD[ci] < CONTAIN.reachH + 2) return true;
    const [xl, xr] = info.floorEdges(z);
    return x < xl - 2 || x > xr + 2;
  };
}

/** The landform pass for the ascent: the library re-referenced to the shelves, the seal bands and walls protected. */
export function ascentLandforms(info: ReliefInfo, opts: LandformOptions = {}): LandformHook {
  const hook = createLandforms({ floorRef: (x, z) => info.shelf(x, z), protect: reliefProtect(info), noTerraces: true, dense: true, noFlatBreakers: true, noRapids: true, ...opts });
  // (the landform rocks within lip reach beyond a line go as soon as they are placed — in the preview and in the
  // structures coder's assembly alike: both place them through this hook)
  const place = hook.placeRocks;
  if (place)
    hook.placeRocks = (b, ctx) => {
      place(b, ctx);
      const nr = dropReachRocks(b, info);
      // (leg 4's summit behind the hall, raised last: see `applyTempleSummit`)
      applyTempleSummit(b, info);
      // (and the valley behind the spawn's gate, reshaped last: see `applySpawnValley`)
      applySpawnValley(b, info);
      // (and the ground at the Empress's back gate and her west rim, reshaped last: see `applyEmpressGround`)
      deferLateTerrain(b, (bb) => applyEmpressGround(bb, info));
      // (and the hillside by the falls camp, off by default: see `fallsHill.ts` — before the valley's edges, whose crest its west end meets:
      // it must come out the same with them on or off)
      deferLateTerrain(b, (bb) => {
        const n = applyFallsHill(bb, !!journeyOf(info.layout), clearEditedCells);
        if (n) (info.declared ??= []).push(...fallsHillRock().map((rect): ReliefFeature => ({ kind: 'cliff', name: 'the cliff by the falls camp', rect })));
        return n;
      });
      // (and the valley's head at the top of the map, variant B: after the rocks' rounding — its cluster and gap passes read
      // the ground — see `applyValleyHead`)
      // (and the valley's edges over legs 1–3, the user's study: a raise-only crest at the playable rim — BEFORE the valley
      // head's pass, whose far fields start from the grid's edge as it then stands: see `applyValleyEdges`)
      deferLateTerrain(b, (bb) => applyValleyEdges(bb, info));
      deferLateTerrain(b, (bb) => applyValleyHead(bb, info));
      // (and the forest loop's ground — the snow road's western loop, a late line: see `applyForestLoop`)
      deferLateTerrain(b, (bb) => applyForestLoop(bb, info));
      // (and the Shogun's fortress ground, variant B r3.1 step 1 — late, after every scatter: see `applyFortressGround`)
      deferLateTerrain(b, (bb) => applyFortressGround(bb, info));
      // (and the gully under the sakura maze's trail filled, off until the maze is on: see `sakuraGround.ts`)
      deferLateTerrain(b, (bb) => applySakuraGround(bb, !!journeyOf(info.layout), clearEditedCells));
      // (and that trail levelled across where it runs along the hillside: see `sakuraBank.ts`)
      deferLateTerrain(b, (bb) => applySakuraBank(bb, !!journeyOf(info.layout), clearEditedCells));
      // (and the level ring of the campfire's clearing, off until the clearing is on: see `campfireGround.ts`)
      deferLateTerrain(b, (bb) => applyCampfireGround(bb, !!journeyOf(info.layout), clearEditedCells));
      // (and the ground round the summer village's ring, off by default: see `ringGround.ts`; its faces declared, as the falls' are)
      deferLateTerrain(b, (bb) => {
        const n = applyRingGround(bb, !!journeyOf(info.layout), clearEditedCells);
        if (n) (info.declared ??= []).push(...RING_GROUND_LAST.rock.map((rect): ReliefFeature => ({ kind: 'cliff', name: 'the rock round the summer ring', rect })));
        return n;
      });
      // (and the rock north of the Bandit King's road, cut back from his fort's parapet: see `kingRock.ts`)
      // (on the journey only: the older one-stage level stays as it is)
      deferLateTerrain(b, (bb) => {
        const n = applyKingRock(bb, !!journeyOf(info.layout) && info.layout.stops.some((q) => q.boss === 'banditKing' && !!q.pad), clearEditedCells);
        if (n) (info.declared ??= []).push(KING_ROCK_FACES); // (for the validators: every pass that shapes the ground has run)
        return n;
      });
      // (and the moat round the Bandit King's fort, where that fort stands: see `banditMoat.ts`; switched off: nothing)
      deferLateTerrain(b, (bb) => {
        // (on the journey only: the older one-stage level gets no stone fronts, and stays as it is)
        const n = applyBanditMoat(bb, !!journeyOf(info.layout) && info.layout.stops.some((q) => q.boss === 'banditKing' && !!q.pad), clearEditedCells);
        if (n) (info.declared ??= []).push(...BANDIT_MOAT_FACES); // (for the validators, as above)
        applyBanditMoatWater(bb);
        return n;
      });
      // (and the clearing for the den beside the Empress's castle, off until the den is on: see `empressDen.ts`)
      deferLateTerrain(b, (bb) => {
        const n = applyEmpressDen(bb, !!journeyOf(info.layout), clearEditedCells);
        if (n) (info.declared ??= []).push(EMPRESS_DEN_FACES, ...EMPRESS_DEN_LAST.corners);
        return n;
      });
      // (and the crags by the Watch and the waterfall, their east part: see `watchCrags.ts`; the west one stands on the Ronin's ridge, which `buildJourney` lays later)
      deferLateTerrain(b, (bb) => {
        const n = applyWatchCrags(bb, !!journeyOf(info.layout), clearEditedCells);
        if (n) (info.declared ??= []).push(WATCH_CRAGS_FACES);
        return n;
      });
      // (and the bench under the far bank's trail, where it climbs the valley's side: see `autumnBank.ts`)
      deferLateTerrain(b, (bb) => applyAutumnBank(bb, !!journeyOf(info.layout), clearEditedCells));
      // (and the earth benches under the autumn paths, the fork's dry stretches and the far bank's middle curve: see `forkBank.ts`)
      deferLateTerrain(b, (bb) => applyForkBank(bb, !!journeyOf(info.layout), clearEditedCells, info.layout.paths));
      // (and the 3 m rocky lip above the Hollow Ronin's cemetery cove: see `coveRim.ts`)
      deferLateTerrain(b, (bb) => {
        const n = applyCoveRim(bb, !!journeyOf(info.layout));
        if (n) (info.declared ??= []).push(COVE_RIM_FACES);
        return n;
      });
      if ((globalThis as any).__ROCKS) (globalThis as any).__ROCKS(nr);
    };
  return hook;
}

// ---------------------------------------------------------------------------------------------- biome
/** The forest kinds (the user's SEASONS BY LEG): leg 1 spring — the bamboo road + SAKURA ('sakura'); leg 2 sakura giving
 *  way to a green SUMMER forest ('summer', 'cedar' where it suits); leg 3 MAPLE turning orange and red ('maple'); leg 4
 *  ONLY BAMBOO in snow ('bamboo'). 'pine' is kept for the type only (no leg plants pines now). */
export type BiomeKind = 'bamboo' | 'sakura' | 'summer' | 'cedar' | 'pine' | 'maple' | 'meadow' | 'rock' | 'none';
export interface Biome {
  kind: BiomeKind;
  density: number;
  /** Plant nothing climbable here (no tree ≥ the climb height): within a perch's reach (CONTAIN.dropH + 2 = 22 m) of a
   *  containment line, within 8 m of an arena pad, and on sheer rock beside a path (kind 'rock' there = shrubs, ferns,
   *  hanging grass on a cut's faces and lips). */
  noClimbable: boolean;
  /** A forest walk's fringe (from its lantern verge out to 8 m beyond it): the undergrowth there is planted at the
   *  opening's density under the trees too, so the verges read as the only clear strips. */
  walk?: boolean;
}

/**
 * The foliage biome of a built ascent terrain: what grows at x/z and how densely (0…1). None on pads, paths (± 1 m),
 * water and lanes; thick right up to the path edges elsewhere. Bamboo in the lower valley and along the thousand gates,
 * maples round the pond, cedar on the upper slopes, pines on crags and the crown, rock on cliffs; thinned along the sight
 * lines from the spawn grove and the pond to the hilltop.
 */
export function ascentBiome(terrain: TerrainData, info: ReliefInfo): (x: number, z: number) => Biome {
  const hf = new Heightfield(terrain);
  const layout = info.layout;
  const river = new RiverIndex({ points: layoutRiver(layout).points.map((p) => ({ x: p.x, y: p.z })), widths: layoutRiver(layout).points.map((p) => riverWidthAt(layout, p.z, p.x)), surfaceY: layoutRiver(layout).points.map((p) => p.y), flow: 1 }, 40);
  const Jb = journeyOf(layout);
  const fvB = fallView(layout);
  const arenaYs = layout.stops.filter((q) => q.boss && q.pad).map((q) => q.y);
  const jWet = Jb ? [Jb.sideStream, Jb.millBrook, ...(Jb.brooks ?? [])].map((st) => new RiverIndex({ points: st.points.map((q) => ({ x: q[0], y: q[2] })), widths: st.points.map(() => st.width), surfaceY: st.points.map((q) => q[1]), flow: 1 }, 20)) : [];
  const pond = layout.pond;
  const gates = layout.paths.find((p) => p.id === 'thousand-gates');
  const sightLines = sightTargets(layout);
  const viewNearB = viewAxisNear(layout);
  const g = info.grid;
  const idx = (x: number, z: number) => Math.round((z - g.originZ) / g.cellSize) * g.cols + Math.round((x - g.originX) / g.cellSize);
  const legEnds = layout.stops.filter((q) => q.boss && q.pad).map((q) => q.pad!.z1).sort((p, q) => p - q);
  const legOf = (z: number) => Math.min(4, 1 + legEnds.filter((e) => z > e).length); // (north of the Shogun's pad is still leg 4)
  const legT = (z: number) => {
    const k = legOf(z) - 1;
    const z0 = k === 0 ? layout.bounds.z0 : legEnds[k - 1];
    const z1 = legEnds[k] ?? layout.bounds.z1;
    return clamp((z - z0) / Math.max(1, z1 - z0), 0, 1);
  };
  // (a forest walk's fringe: from the lantern verge out to 8 m beyond it)
  const fringe = (x: number, z: number) => info.pathD[idx(x, z)] < GRADE.verge + 8.5 && onWalkVerge(info, x, z, GRADE.verge + 8.5);
  const base = biomeAt;
  return (x: number, z: number): Biome => {
    const b = base(x, z);
    if (b.kind !== 'none' && fringe(x, z)) b.walk = true;
    return b;
  };
  function biomeAt(x: number, z: number): Biome {
    const i = idx(x, z);
    if (i < 0 || i >= info.pathD.length) return { kind: 'none', density: 0, noClimbable: true };
    if (info.pathD[i] < 0.4) return { kind: 'none', density: 0, noClimbable: true }; // (the path and its rock edging; the fringe starts there)
    // (a forest walk's lantern verge: no trunk, no tall cover — the structures coder's lantern rows stand there)
    if (info.pathD[i] < GRADE.verge + 0.6 && onWalkVerge(info, x, z)) return { kind: 'none', density: 0, noClimbable: true };
    // roughened crags and buttresses: bare rock
    if (info.cliffs?.[i]) return { kind: 'rock', density: 0, noClimbable: true };
    // the lower valley's walls (the tight valley to A1's shelf + 60 m): nothing climbable on a ledge ≥ 6 m over the floor
    // — a tree perch there relays up the stepped walls into the high country over the tight valley's rims
    let lowWall = false;
    if (info.tight && !info.tight.onFloor(x, z)) {
      const a1p = layout.stops.find((q) => q.boss && q.pad)?.pad;
      if (a1p && z < a1p.z1 + 60) {
        const [fl, fr] = info.floorEdges(z);
        if ((x < fl || x > fr) && hf.height(x, z) > info.shelf(x, z) + 6) lowWall = true;
      }
    }
    // the tight valley (1A): bamboo wall to wall on its floor (decor canes: nothing climbable), the glade aside
    if (info.tight?.onFloor(x, z)) {
      const cp = layout.stops.find((q) => q.kind === 'camp')?.pad;
      if (cp && x >= cp.x0 && x <= cp.x1 && z >= cp.z0 && z <= cp.z1) return { kind: 'none', density: 0, noClimbable: true };
      if (viewNearB(x, z).d < VIEW_LANE) return { kind: 'meadow', density: 0, noClimbable: true };
      return { kind: 'bamboo', density: 0.9, noClimbable: true };
    }
    // the spawn's view corridor: no trees, no canes — low ground cover only (ferns and grass hide no view)
    if (viewNearB(x, z).d < VIEW_LANE) return { kind: 'meadow', density: 0, noClimbable: true };
    for (const s of layout.stops) if (s.pad && x >= s.pad.x0 - 1 && x <= s.pad.x1 + 1 && z >= s.pad.z0 - 1 && z <= s.pad.z1 + 1) return { kind: 'none', density: 0, noClimbable: true };
    for (const cq of layout.closeQuarters) if (x >= cq.lane.x0 - 2.5 && x <= cq.lane.x1 + 2.5 && z >= cq.lane.z0 - 1 && z <= cq.lane.z1 + 1) return { kind: 'none', density: 0, noClimbable: true };
    const pq = Math.hypot((x - pond.centre[0]) / pond.rx, (z - pond.centre[1]) / pond.rz);
    if (pq < 1.02) return { kind: 'none', density: 0, noClimbable: true };
    const rv = river.sample(x, z);
    if (rv && rv.dist < rv.halfWidth + 1.5) return { kind: 'none', density: 0, noClimbable: true };
    // (the pond's waterfall's view cone from the first sight of the pond: low cover only)
    if (fvB?.inCone(x, z)) return { kind: 'meadow', density: 0, noClimbable: true };
    // (the journey's own water: the side stream, the mill brook, the paddies)
    if (
      jWet.some((w) => {
        const h = w.sample(x, z);
        return !!h && h.dist < h.halfWidth + 1.5;
      }) ||
      (Jb?.paddies.some((q) => x >= q.rect.x0 - 1 && x <= q.rect.x1 + 1 && z >= q.rect.z0 - 1 && z <= q.rect.z1 + 1) ?? false)
    )
      return { kind: 'none', density: 0, noClimbable: true };
    const slope = hf.slopeDeg(x, z);
    // sheer rock: bare far from the paths; beside a path (a cut's faces and lips) shrubs, ferns and hanging grass —
    // dense, never climbable (noClimbable: true)
    if (slope > 52) return info.pathD[i] < 8 ? { kind: 'rock', density: 0.6, noClimbable: true } : { kind: 'rock', density: 0.15, noClimbable: info.containD[i] < CONTAIN.dropH + 2 };
    const y = hf.height(x, z);
    const moist = rv ? 1 - smoothstep(rv.halfWidth + 2, rv.halfWidth + 24, rv.dist) : 0;
    const shelfY = info.shelf(x, z);
    const above = y - shelfY;
    // sight lines to the hilltop: thin the trees under each line where it passes < 18 m over the ground
    // (the same lines the sight test measures: from the grove's north edge and the pond's south shore — the grove
    // itself, behind the eye point, stays thick)
    let sight = 1;
    for (const s of sightLines) {
      const sn = segNear(s.from[0], s.from[2], s.to[0], s.to[2], x, z);
      // (a lane ± 6 m: enough to see down, narrow enough that the corridor never opens into a field)
      if (sn.d < 6 && sn.t > 0) {
        const lineY = s.from[1] + (s.to[1] - s.from[1]) * sn.t;
        if (lineY - y < 18) sight = Math.min(sight, smoothstep(1.5, 6, sn.d));
      }
    }
    // zones
    const z0 = info.levels[0].z;
    const z1 = info.levels[info.levels.length - 1].z;
    const f = clamp((z - z0) / (z1 - z0), 0, 1);
    const nearGates = gates ? Math.min(...gates.points.slice(0, -1).map((p, k) => segNear(p[0], p[2], gates.points[k + 1][0], gates.points[k + 1][2], x, z).d)) : 1e9;
    let kind: BiomeKind;
    let density: number;
    // THE SEASONS BY LEG (the user): the leg is the stretch up to each arena's pad (its north edge)
    const leg = legOf(z);
    if (leg === 1) {
      // spring: the bamboo road (the tight valley's floor, above) — every other tree a sakura; river meadows away from
      // the paths
      kind = moist > 0.6 && info.pathD[i] > 30 ? 'meadow' : 'sakura';
      density = kind === 'meadow' ? 0.25 : 0.6;
      // the bamboo CLIMBS the valley's hillsides (the lead): canes step up the toe and the lower slide band in layers,
      // thinning toward the crest (gaps let rock, soil and scrub show)
      if (info.tight && above < 16 && z < info.tight.revealZ) {
        kind = 'bamboo';
        density = 0.75 * (1 - above / 18) * (0.7 + 0.3 * valueNoise(x / 9, z / 9, 101));
        // (spring: sakura groves on the toes — clumps where the grove noise is high)
        if (above < 6 && valueNoise(x / 13, z / 13, 613) > 0.35) {
          kind = 'sakura';
          density = 0.75;
        }
      }
    } else if (leg === 2) {
      // a sakura forest (round the pond and its island too) giving way along the climb to the green summer forest
      // (cedar on the steeper ground)
      const t = legT(z);
      const sak = pq < 1.9 || valueNoise(x / 15, z / 15, 95) * 0.5 + 0.5 > t * 1.3 - 0.15;
      kind = sak ? 'sakura' : slope > 30 || above > 6 ? 'cedar' : 'summer';
      density = sak ? 0.6 : 0.7;
    } else if (leg === 3) {
      // the maple forest turning orange and red (the thousand gates' avenue and the ravine included)
      kind = 'maple';
      density = 0.65;
      void nearGates;
    } else {
      // the snow: only bamboo
      kind = slope > 25 && f > 0.95 ? 'rock' : 'bamboo';
      density = kind === 'rock' ? 0.1 : 0.55;
    }
    // THE SEASONS GRADE (the lead): over a leg's last 35 m the next leg's species mixes in (none at 35 m, half at the
    // end) — leg 2's court rim begins to show maple, leg 3's shrine bamboo
    if (leg === 2 || leg === 3) {
      const dEnd = legEnds[leg - 1] - z;
      if (dEnd < 35 && kind !== 'rock' && kind !== 'meadow' && valueNoise(x / 7, z / 7, 7331) * 0.5 + 0.5 < 0.5 * (1 - Math.max(0, dEnd) / 35)) kind = leg === 2 ? 'maple' : 'bamboo';
    }
    if (slope > 44 && kind !== 'rock' && kind !== 'meadow') density *= 0.5;
    // thick right up to the path edges: the fringe 1–8 m off a path is dense whatever the zone (meadow and rock aside)
    let dens = density * (0.85 + 0.3 * valueNoise(x / 9, z / 9, 99));
    if (info.pathD[i] < 8 && kind !== 'meadow') dens = Math.max(dens, 0.7);
    const nearArena = layout.stops.some((q) => q.boss && q.pad && x > q.pad.x0 - 8 && x < q.pad.x1 + 8 && z > q.pad.z0 - 8 && z < q.pad.z1 + 8);
    // the tight valley's walls are hard lines: nothing climbable within 22 m of their lips and their ends
    const nearValley = !!info.tight && z <= info.tight.revealZ + 22 && info.tight.inStretch(x, Math.min(z, info.tight.revealZ));
    // (a trunk near a hard line is a relay only on its LOW side — the arena's: on the shelf above, beyond the lip's 4 m,
    // the season's trees stand and show over the escarpment)
    const lowSide = info.arenaGroups.includes(info.shelfIndex(x, z));
    // (on the shelf above: near the line where that shelf stands LOW over the arena's floor — a graded forest walk — a
    // trunk's top is a ledge within a long jump's grab from the cut floor: the lip rule; none there)
    const sY = info.shelf(x, z);
    const lowFloor = Math.max(-Infinity, ...arenaYs.filter((ay) => ay < sY - 0.5));
    const nearLine = info.containD[i] < (lowSide ? CONTAIN.dropH + 2 : 4) || (!lowSide && info.containD[i] < 26 && y + 2.5 - lowFloor < 12);
    return { kind, density: clamp(dens * sight, 0, 1), noClimbable: nearLine || nearArena || nearValley || lowWall };
  };
}

// ---------------------------------------------------------------------------------------------- the preview level
export interface AscentPreview {
  level: Level;
  info: ReliefInfo;
  water: AscentWater;
  sites: Site[];
  biome: (x: number, z: number) => Biome;
  hookSolids: number[];
  /** Rock boxes made round (the captain's rock rule): near-square → one cylinder; elongated → split into pieces. */
  rounded: { cylinders: number; split: number; pieces: number };
  /** The slope forest's decor counts per kind (`plantSlopeForest`). */
  slopeForest: Record<string, number>;
  ms: { relief: number; landforms: number; water: number; total: number };
}

/**
 * The ascent built by the terrain alone (relief + landforms + water + relief solids + a biome-planted forest + markers as
 * checkpoints at the stops): for the terrain POC and tests until the structures coder's `buildAscent` exists.
 */
/** `unsplitRiver` (POC only): emit the whole course as ONE record, as cut 0 did — the BEFORE frame of the fold. */
export function buildAscentPreview(
  layout: AscentLayout,
  seed = 1,
  opts: {
    landforms?: boolean;
    trees?: boolean;
    seals?: boolean;
    unsplitRiver?: boolean;
    /** The leg origins (`shiftLegs`): legs moved north / up, every leg after them following. */
    origins?: Partial<Record<LegId, LegOrigin>>;
    /** Plant only these legs (the per-leg planting passes; the rest of the build is whole). */
    legs?: LegId[];
  } = {},
): AscentPreview {
  const t0 = performance.now();
  if (opts.origins) layout = shiftLegs(layout, opts.origins);
  const B = layout.bounds;
  const cs = 2;
  const ox = Math.floor(B.x0 / cs) * cs;
  const oz = Math.floor(B.z0 / cs) * cs;
  const cols = Math.ceil((B.x1 - ox) / cs) + 1;
  const rows = Math.ceil((B.z1 - oz) / cs) + 1;
  const tc = new TerrainComposer(ox, oz, cs, cols, rows);
  const rng = new Rng(seed * 2654435 + 101);
  const info = ascentRelief(tc, layout, rng);
  const t1 = performance.now();
  const sites = layoutSites(layout);
  const bounds = box3(B.x0, -40, B.z0, B.x1, 220, B.z1);
  const { points } = layoutRiver(layout);
  const riverRec: River = { points: points.map((p) => ({ x: p.x, y: p.z })), widths: points.map((p) => riverWidthAt(layout, p.z, p.x)), surfaceY: points.map((p) => p.y), flow: 1.4 };
  const hook = opts.landforms === false ? null : ascentLandforms(info);
  const ctx: LandformCtx = { rng: new Rng(seed * 104729 + 9), sites, river: riverRec, bounds };
  if (hook?.shapeTerrain) hook.shapeTerrain(tc, ctx);
  const t2 = performance.now();
  const water = ascentWater(tc, layout, info);
  const t3 = performance.now();
  const b = new LevelBuilder('The Ascent (terrain preview)', tc.toData());
  for (const rv of opts.unsplitRiver ? [water.river] : water.reaches) b.river(rv);
  b.river(water.pond);
  // (`Level.falls` is the captain's — branch captain/level-falls; until it is on main the preview sets it via a shim)
  for (const hz of ascentWaterHazards(water, b.hf, bounds)) b.zone('deepWater', hz.box, hz.tag);
  // THE PADDIES (the lead's ruling): each terrace a 'grass' zone tagged 'paddy' (standing rice hides a sneaking player —
  // the stealth way into the hamlet) and one 'reeds' decor tagged 'paddy' at its centre on the water (World Art's marker:
  // rice rows, one water pass)
  const JF = journeyOf(layout);
  if (JF)
    for (const p of JF.paddies) {
      // (ROWS, not a carpet — the lead: 30–40 % of each paddy open water: strips 1.6 m wide every 2.6 m, running east–west
      // from the river's side toward the yard, so a crouched crossing stays in one)
      for (let z0 = p.rect.z0 + 0.5; z0 + 1.6 <= p.rect.z1 - 0.4; z0 += 2.6) b.zone('grass', box3(p.rect.x0 + 0.3, p.surfaceY - 0.4, z0, p.rect.x1 - 0.3, p.surfaceY + 1.0, z0 + 1.6), 'paddy');
      b.decorAt('reeds', (p.rect.x0 + p.rect.x1) / 2, (p.rect.z0 + p.rect.z1) / 2, { y: p.surfaceY, tag: 'paddy' });
    }
  // the hilltop's edge: a kill volume under the drop behind the court (falling off returns him)
  const te = templeEdge(info);
  if (te) b.zone('killVolume', te.kill, 'hilltop edge');
  // the A1 river side's stones and step (stand-ins: the structures coder places the real ones at these points)
  const rsd = riverSide(layout);
  if (rsd) {
    for (const st of rsd.stones) {
      const r = b.terrainRange(rectXZ(st.x - st.w / 2, st.z - st.w / 2, st.x + st.w / 2, st.z + st.w / 2));
      b.solid(box3(st.x - st.w / 2, r.min - 0.4, st.z - st.w / 2, st.x + st.w / 2, st.top, st.z + st.w / 2), 'rock', { tag: 'stepping-stone' });
    }
    const S = rsd.step;
    const r = b.terrainRange(rectXZ(S.x0, S.z0, S.x1, S.z1));
    b.solid(box3(S.x0, r.min - 0.4, S.z0, S.x1, S.top, S.z1), 'rock', { tag: 'rock' });
    // (the grab ledge over the camp is the structures coder's, set into the bank; no free-standing stand-in here)
  }
  ascentReliefSolids(b, info, water, new Rng(seed * 31 + 7), sites);
  // the seals' stand-ins, closed (the structures coder builds the real doors at the same points: SEAL_AT)
  // the TOLL BRIDGE's deck stand-in over the Bandit King's wading reach (the structures coder's deck: x 16…35.5 at the
  // toll road's last crossing, y 6.02) — the road meets the camp's floor over the water
  {
    const toll = layout.paths.find((q) => q.id === 'toll-road');
    const a1p = layout.stops.find((q) => q.boss && q.pad)?.pad;
    if (toll && a1p) {
      const end = toll.points[toll.points.length - 1];
      const zb = end[2];
      let x1 = a1p.x1;
      for (const v of toll.points) if (Math.abs(v[2] - zb) < 0.5 && v[0] > x1) x1 = v[0];
      x1 = Math.max(x1, a1p.x1 + 12);
      b.solid(box3(a1p.x1, end[1] - 0.4, zb - 2, x1, end[1] + 0.02, zb + 2), 'wood', { tag: 'bridge' });
    }
  }
  // (the journey's spawn gate and its palisades, the world coder's `spawnGate`, stand in as ONE wall: they close the valley
  // mouth behind the spawn — the ground behind them is the low valley `applySpawnValley` shapes, so the preview's
  // 'valley' line must see them as the real level does; top = the ground at the gate's middle + SPAWN_GATE.top)
  if (journeyOf(layout) && info.tight) {
    const G = SPAWN_GATE;
    const top = b.th((G.x0 + G.x1) / 2, (G.z0 + G.z1) / 2) + G.top;
    const r = b.terrainRange(rectXZ(46, G.z0, 86, G.z1));
    b.solid(box3(46, r.min - 0.3, G.z0, 86, top, G.z1), 'wood', { tag: 'gate-standin' });
  }
  for (const sb of opts.seals === false ? [] : sealBoxes(layout, info)) {
    const r = b.terrainRange(rectXZ(sb.box.min.x, sb.box.min.z, sb.box.max.x, sb.box.max.z));
    b.solid(box3(sb.box.min.x, r.min - 0.3, sb.box.min.z, sb.box.max.x, sb.box.max.y, sb.box.max.z), 'wood', { tag: 'seal' });
  }
  // SNOW by altitude (as the level sets it: the first flurries at the Hollow Ronin's shrine, full before the temple
  // gate's plaza): line = the third arena's floor + 1 m, full = the plaza − 1 m
  const arenasY = layout.stops.filter((q) => q.boss && q.pad).map((q) => q.y);
  const plazaY = layout.stops.find((q) => q.kind === 'gate')?.y;
  const snow = arenasY.length >= 3 && plazaY !== undefined ? { line: arenasY[2] + 1, full: plazaY - 1 } : undefined;
  // THE ROCKS BEFORE THE PLANTING (per-leg planting: the landforms never depend on which legs are planted — the trees
  // keep their 0.85 m from the rocks instead)
  const n0 = b.solids.length;
  if (hook?.placeRocks) hook.placeRocks(b, ctx);
  const hookSolids = b.solids.slice(n0).map((s) => s.id);
  // natural rock is not a box (the captain's rule): every rock box but the parkour faces becomes round
  const rounded = roundRocks(b);
  dropWetRocks(b, [...water.reaches, water.pond], water.falls);

  dropLipRocks(b, info);
  dropRocksOffWays(b, info);
  const biome = ascentBiome(b.terrain, info);
  let slopeForest: Record<string, number> = {};
  // PER-LEG PLANTING: each leg's planting is its own pass, seeded by (seed, leg, pass) — a leg rebuilt alone plants
  // exactly what the whole build plants there
  const legs = ascentLegs(layout);
  const plantLegs = legs.filter((L) => !opts.legs || opts.legs.includes(L.leg));
  const inLeg = (leg: LegId) => (x: number, z: number) => legOfZ(legs, z) === leg;
  if (opts.trees !== false) {
    for (const L of plantLegs) plantPreviewForest(b, biome, info, new Rng(legSeed(seed, L.leg, 1)), inLeg(L.leg));
    for (const L of plantLegs)
      for (const [k, v] of Object.entries(plantSlopeForest(b, info, new Rng(legSeed(seed, L.leg, 2)), inLeg(L.leg), undergrowthFalloff(info)))) slopeForest[k] = (slopeForest[k] ?? 0) + v;
  }
  // markers: the start and a checkpoint per stop (the run has none; the preview uses them for the analyses)
  const sp = layout.stops.find((s) => s.kind === 'spawn') ?? layout.stops[0];
  b.playerStart(sp.centre[0], sp.centre[1], 0);
  for (const s of layout.stops) if (s.pad) b.checkpoint((s.pad.x0 + s.pad.x1) / 2, (s.pad.z0 + s.pad.z1) / 2);
  // after every solid (the landform rocks included): the undergrowth to the coverage rule, then the thickets
  if (opts.trees !== false) {
    // the coverage rule: undergrowth in every walkable cell that is not designated open
    const gi = info.grid;
    const nearPath = (x: number, z: number) => info.pathD[clamp(Math.round((z - gi.originZ) / gi.cellSize), 0, gi.rows - 1) * gi.cols + clamp(Math.round((x - gi.originX) / gi.cellSize), 0, gi.cols - 1)] <= FOLIAGE_REACH;
    const openAt = designatedOpen(info, water.river);
    for (const L of plantLegs) {
      const here = inLeg(L.leg);
      plantUndergrowth(b, biome, openAt, new Rng(legSeed(seed, L.leg, 3)), info.keepOut, (x, z) => here(x, z) && nearPath(x, z), (x, z) => b.th(x, z) - info.shelf(x, z), snow?.line, undergrowthFalloff(info));
    }
    // thicket zones over the canes (bamboo hides you): 4 × 4 m cells holding a cane, merged along x while the ground
    // under the merged box spans ≤ 3 m (a patch follows the ground: top ≤ 5 m over its lowest point)
    // (NO THICKET FAR FROM A PATH — the lead's ruling: what looks like a thicket hides you, so a thicket more than
    // THICKET_REACH m from any path is neither zone nor cover: its canes go too — forest with no stealth meaning; the
    // slope forest's canes stay, they were never cover)
    const pathAt = (x: number, z: number) => info.pathD[clamp(Math.round((z - gi.originZ) / gi.cellSize), 0, gi.rows - 1) * gi.cols + clamp(Math.round((x - gi.originX) / gi.cellSize), 0, gi.cols - 1)];
    for (let i = b.decor.length - 1; i >= 0; i--) {
      const d = b.decor[i];
      if (d.kind === 'bamboo' && !(d.tag ?? '').split(' ').includes('slope') && pathAt(d.pos.x, d.pos.z) > THICKET_REACH) b.decor.splice(i, 1);
    }
    // (leg 4's first view of the temple hill open before the thickets are drawn over the canes)
    clearHillView(b, layout);
    // (and the gorges' play space bare: before the thickets are drawn over the canes)
    clearGorgeDecor(b, layout);
    // (every fall's sheet clear: nothing planted or placed stands in its plumb footprint — the reed in the user's
    // whitewater, a trunk and an outcrop the swung footprint had missed)
    clearCurtains(b, [...water.reaches, water.pond], water.falls);
    const cells = new Map<number, { x: number; z: number }>();
    const caneN = new Map<number, number>(); // canes per cell (a zone keeps ≥ one cane per 4 × 4 m: validate's support)
    for (const d of b.decor) {
      if (d.kind !== 'bamboo' || (d.tag ?? '').split(' ').includes('slope')) continue; // (no zone on the slopes)
      const cx = Math.floor(d.pos.x / 4);
      const cz = Math.floor(d.pos.z / 4);
      cells.set(cz * 10000 + cx, { x: cx, z: cz });
      caneN.set(cz * 10000 + cx, (caneN.get(cz * 10000 + cx) ?? 0) + 1);
    }
    // MERGED INTO RECTANGLES (the lead: ≤ 80 thicket zones per leg): a cell is usable when it holds no solid, no steep
    // ground and no water, lies outside every keep-out and its own ground spans ≤ 3 m; greedily, each unused cell grows
    // along x, then whole rows along z, while the box's ground spans ≤ 3 m and every cell stays in the same leg (a leg
    // rebuilt alone makes the same zones)
    const wetRi = b.rivers.map((rv) => new RiverIndex(rv, 12));
    const usable = new Map<number, boolean>();
    const ok = (cx: number, cz: number): boolean => {
      const k = cz * 10000 + cx;
      if (!cells.has(k)) return false;
      const memo = usable.get(k);
      if (memo !== undefined) return memo;
      const bad =
        b.query(box3(cx * 4 - 0.1, -1e4, cz * 4 - 0.1, cx * 4 + 4.1, 1e4, cz * 4 + 4.1)).length > 0 ||
        // (no zone over ground steeper than the walk limit: the slopes' canes are decor only)
        [[0.5, 0.5], [3.5, 0.5], [0.5, 3.5], [3.5, 3.5], [2, 2]].some(([ox, oz]) => b.hf.slopeDeg(cx * 4 + ox, cz * 4 + oz) > 48) ||
        [[0, 0], [4, 0], [0, 4], [4, 4], [2, 2]].some(([ox, oz]) => wetRi.some((ri) => ri.surfaceAt(cx * 4 + ox, cz * 4 + oz) !== null)) || // (or water)
        // (nor over a keep-out: the level yards hold no thicket)
        info.keepOut.some((ko) => cx * 4 + 4 > ko.x0 && cx * 4 < ko.x1 && cz * 4 + 4 > ko.z0 && cz * 4 < ko.z1) ||
        (() => { const r = b.terrainRange(rectXZ(cx * 4, cz * 4, cx * 4 + 4, cz * 4 + 4)); return r.max - r.min > 3; })();
      usable.set(k, !bad);
      return !bad;
    };
    const legAt = (cz: number) => legOfZ(legs, cz * 4 + 2);
    // (THE GROVES' LANES BRIDGED: a cell without a cane between two cane cells — the 2.2 m walk-through lanes cut every
    // grove into single cells — joins the thicket: "a path cell between clumps counts" (validate's cane support))
    for (const c of [...cells.values()]) {
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        const bx = c.x + dx, bz = c.z + dz;
        if (!cells.has(bz * 10000 + bx) && cells.has((bz + dz) * 10000 + bx + dx)) cells.set(bz * 10000 + bx, { x: bx, z: bz });
      }
    }
    const used = new Set<number>();
    const order = [...cells.values()].sort((p1, p2) => p1.z - p2.z || p1.x - p2.x);
    for (const c0 of order) {
      const k0 = c0.z * 10000 + c0.x;
      if (used.has(k0) || !ok(c0.x, c0.z)) continue;
      if (!(caneN.get(k0) ?? 0)) continue; // (a zone starts on a cane cell; a bridge only joins one)
      const lg = legAt(c0.z);
      let x1 = c0.x;
      let canes = caneN.get(k0) ?? 0;
      let r0 = b.terrainRange(rectXZ(c0.x * 4, c0.z * 4, c0.x * 4 + 4, c0.z * 4 + 4));
      while (ok(x1 + 1, c0.z) && !used.has(c0.z * 10000 + x1 + 1)) {
        const add = caneN.get(c0.z * 10000 + x1 + 1) ?? 0;
        if (canes + add < x1 + 1 - c0.x + 1) break; // (≥ one cane per cell)
        const r1 = b.terrainRange(rectXZ(c0.x * 4, c0.z * 4, (x1 + 1) * 4 + 4, c0.z * 4 + 4));
        if (r1.max - r1.min > 3) break;
        r0 = r1;
        canes += add;
        x1++;
      }
      // (a trailing bridge with nothing beyond it is dropped)
      while (x1 > c0.x && !(caneN.get(c0.z * 10000 + x1) ?? 0)) x1--;
      let z1 = c0.z;
      for (;;) {
        const nz = z1 + 1;
        if (legAt(nz) !== lg) break;
        let rowOk = true;
        let add = 0;
        for (let cx = c0.x; cx <= x1 && rowOk; cx++) {
          rowOk = ok(cx, nz) && !used.has(nz * 10000 + cx);
          add += caneN.get(nz * 10000 + cx) ?? 0;
        }
        if (!rowOk || add === 0 || canes + add < (x1 - c0.x + 1) * (nz - c0.z + 1)) break;
        const r1 = b.terrainRange(rectXZ(c0.x * 4, c0.z * 4, x1 * 4 + 4, nz * 4 + 4));
        if (r1.max - r1.min > 3) break;
        r0 = r1;
        canes += add;
        z1 = nz;
      }
      for (let cz = c0.z; cz <= z1; cz++) for (let cx = c0.x; cx <= x1; cx++) used.add(cz * 10000 + cx);
      b.zone('thicket', box3(c0.x * 4 + 0.05, r0.min - 0.3, c0.z * 4 + 0.05, x1 * 4 + 3.95, r0.min + 4.9, z1 * 4 + 3.95), 'bamboo');
    }
  }
  // the pond's waterfall in full view from the first sight of the pond (the journey): its view cone clear
  clearFallCone(b, layout);
  // ITS LIP'S ROCK RIM (the lead: "its top edge is ruler-straight"): three rocks straddling the lip, 0.3–0.6 m over the
  // water, breaking the sheet's top line (a fall ends a run: its own rock work)
  {
    const fv0 = fallView(layout);
    // (on the fall as built — its lip on the grid, its direction along an axis — not the layout's course: on the course's
    // diagonal the crest rocks stood through the plumb sheet)
    const wf = fv0 && water.falls.find((f) => Math.hypot(f.lip.x - fv0.lip.x, f.lip.z - fv0.lip.z) < 4);
    const fv = fv0 && wf ? { ...fv0, lip: wf.lip, foot: wf.foot, hw: wf.halfWidth, across: { x: -wf.dir.z, z: wf.dir.x } } : fv0;
    if (fv) {
      const L = Math.hypot(fv.foot.x - fv.lip.x, fv.foot.z - fv.lip.z) || 1;
      const ux = (fv.foot.x - fv.lip.x) / L;
      const uz = (fv.foot.z - fv.lip.z) / L;
      // (≈ 1 m over the water and 2–2.6 m across: at the first sight's 45 m they break the top line visibly)
      for (const [w, s0, h] of [[-0.62, 2.2, 0.85], [0.1, 2.0, 0.7], [0.72, 2.6, 1.05]] as const) {
        // (ON the crest, upstream of the lip — never in the curtain's footprint: rocks that break a fall's line sit on
        // its lip or at its sides, never standing through the sheet)
        // (centred on the crest: the front edge 0.8 m past the lip line — the curtain's footprint starts 0.9 m past it;
        // 1.2–1.5 m upstream they hid behind the sheet's crest from every low camera)
        const back = s0 / 2 - 0.8;
        const cx = fv.lip.x + fv.across.x * fv.hw * w - ux * back;
        const cz = fv.lip.z + fv.across.z * fv.hw * w - uz * back;
        const r = b.terrainRange(rectXZ(cx - s0 / 2, cz - s0 / 2, cx + s0 / 2, cz + s0 / 2));
        // (tagged 'outcrop': World Art draws a round rock as natural rock only for 'rock' / 'outcrop' — 'fall-rim' was not drawn)
        // (≤ 1.15 m over the ground at its centre: a lone round rock over 1.2 m stands in a cluster — the rock rule)
        b.solid(box3(cx - s0 / 2, r.min - 0.6, cz - s0 / 2, cx + s0 / 2, Math.min(fv.lip.y + h, b.th(cx, cz) + 1.15), cz + s0 / 2), 'rock', { tag: 'outcrop', shape: 'cylinder' });
      }
    }
  }
  // (the last word on lone rocks — a cluster whose companion stood in the water was dropped, a rim rock on a low crest: lowered to 1.15 m over its ground)
  for (const s of loneTallRocks(b.solids, (x, z) => b.th(x, z))) {
    const c = { x: (s.box.min.x + s.box.max.x) / 2, z: (s.box.min.z + s.box.max.z) / 2 };
    s.box.max.y = Math.max(s.box.min.y + 0.2, b.th(c.x, c.z) + 1.15);
  }
  // the late ground edits, AFTER every scatter and placement (the lead: they change nothing outside their own cells)
  runLateTerrain(b);
  b.zone('killVolume', box3(B.x0 - 30, -90, B.z0 - 30, B.x1 + 30, -30, B.z1 + 30), 'below-world');
  const level = b.build(bounds, { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0.12, y: 0.34, z: 0.93 }, fog: 0.004, seed, ...(snow ? { snow } : {}) });
  withFalls(level).falls = water.falls.map((f) => ({ lip: { ...f.lip }, foot: { ...f.foot }, dir: { ...f.dir }, halfWidth: f.halfWidth, drop: f.drop }));
  stampLegs(level, legs, withFalls(level).falls);
  const t4 = performance.now();
  return { level, info, water, sites, biome, hookSolids, rounded, slopeForest, ms: { relief: t1 - t0, landforms: t2 - t1 + (LANDFORM_INFO.get(level.terrain)?.ms.rocks ?? 0), water: t3 - t2, total: t4 - t0 } };
}

/** A forest planted from the biome (stand-in for the structures coder's forest pass): cedar is drawn as pine. */
function plantPreviewForest(b: LevelBuilder, biome: (x: number, z: number) => Biome, info: ReliefInfo, rng: Rng, only?: (x: number, z: number) => boolean): void {
  const B = info.layout.bounds;
  const bamboo = new Map<number, [number, number][]>();
  const wetIdx = b.rivers.map((rv) => new RiverIndex(rv, 12));
  for (let z = B.z0 + 4; z < B.z1 - 4; z += 6)
    for (let x = B.x0 + 4; x < B.x1 - 4; x += 6) {
      if (only && !only(x + 3, z + 3)) continue; // (a per-leg pass: its leg's cells only)
      const px = x + rng.range(0, 6);
      const pz = z + rng.range(0, 6);
      if (pz > B.z1 - 2 || px > B.x1 - 2) continue;
      const bm = biome(px, pz);
      if (bm.kind === 'none' || bm.kind === 'meadow' || bm.kind === 'rock' || rng.next() > bm.density) continue;
      // the seasons' decor kinds (until the captain adds summer / cedar kinds: an existing kind + a tag); NO tree is
      // climbable any more (the user: "climbing them is not important") — see `seasonTree`
      const { kind, tag } = SEASON_DECOR[bm.kind as Exclude<BiomeKind, 'none' | 'meadow' | 'rock'>];
      const scale = kind === 'bamboo' ? rng.range(0.9, 1.3) : kind === 'maple' || kind === 'blossom' ? rng.range(0.75, 1.1) : rng.range(0.9, 1.4);
      // (trees stand on walkable ground or as decor on the slopes: no trunk collider on the slide band)
      if (b.hf.slopeDeg(px, pz) > (kind === 'bamboo' ? 35 : 45)) continue; // (walkable ground: the slopes are the slope forest's; canes where their thicket can stand)
      if (info.keepOut.some((k) => px > k.x0 - 2 && px < k.x1 + 2 && pz > k.z0 - 2 && pz < k.z1 + 2)) continue;
      // (no trunk on a forest walk's lantern verge: the verge + the widest trunk's radius, measured at the tree itself —
      // the biome reads the path distance on the 2 m grid)
      if (kind !== 'bamboo' && onWalkVerge(info, px, pz, GRADE.verge + 0.5 + 0.45)) continue;
      // bamboo is decor only (it bends out of the way; no collider anywhere): clumps on this 6 m grid are ≥ 1.4 m apart
      if (kind === 'bamboo') {
        // (not by the water: a cane's thicket patch may not stand over it)
        if ([[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].some(([ox, oz]) => wetIdx.some((ri) => ri.surfaceAt(px + ox, pz + oz) !== null))) continue;
        // clump centres ≥ 1.6 m apart (the world's density rule: ≥ 1.4)
        const key = Math.floor(px / 4) * 1000 + Math.floor(pz / 4);
        let near = false;
        for (let dx = -1; dx <= 1 && !near; dx++) for (let dz = -1; dz <= 1 && !near; dz++) near = (bamboo.get(key + dx * 1000 + dz) ?? []).some(([qx, qz]) => Math.hypot(qx - px, qz - pz) < 1.6);
        if (near) continue;
        const yaw = rng.range(0, Math.PI * 2);
        // (walk-through lanes every 8 m both ways, 2.4 m wide: a grove always has a 1.6 m corridor through it — the
        // draw above is kept so the rest of the forest is unchanged)
        const lane = (v: number) => ((v % 8) + 8) % 8 < 2.4;
        // (on the bamboo road's floor: lanes along the valley only, every 10 m — the undergrowth fills them)
        const laneZ = (v: number) => ((v % 10) + 10) % 10 < 2.2;
        if (info.tight?.onFloor(px, pz) ? laneZ(px) : lane(px) || lane(pz)) continue;
        const arr = bamboo.get(key) ?? [];
        arr.push([px, pz]);
        bamboo.set(key, arr);
        b.decorAt('bamboo', px, pz, { scale, yaw, y: b.th(px, pz) });
      }
      else seasonTree(b, kind, tag, px, pz, scale, rng.range(0, Math.PI * 2), !!bm.noClimbable);
    }
}

/** The biome's forest kinds as decor (kind + tag): sakura = 'blossom'; summer = 'maple' tagged 'summer'; cedar = 'pine'
 *  tagged 'cedar'; the autumn maple = 'maple' (untagged: World Art's default); bamboo; pine (unused) = 'pine'. */
export const SEASON_DECOR: Record<Exclude<BiomeKind, 'none' | 'meadow' | 'rock'>, { kind: TreeKind; tag?: string }> = {
  sakura: { kind: 'blossom' },
  summer: { kind: 'maple', tag: 'summer' },
  cedar: { kind: 'pine', tag: 'cedar' },
  maple: { kind: 'maple' }, // (World Art's default maple is the autumn one: untagged)
  bamboo: { kind: 'bamboo' },
  pine: { kind: 'pine' },
};
/** A tree for looks, not climbing (the user): its decor, and on walkable ground (≤ 45°) a PLAIN trunk cylinder matching
 *  the drawn trunk to its fork — r 0.28 × scale, 2.65 × scale tall (the structures coder's plainTrunk), never climbable;
 *  no tree at all where the biome says noClimbable (containment bands, round seals and arenas) or on the slide band. On the
 *  slide band (> 45°) decor only: a trunk there would be a foothold. Returns false when the trunk would crowd a solid. */
export function seasonTree(b: LevelBuilder, kind: TreeKind, tag: string | undefined, x: number, z: number, scale: number, yaw: number, noTrunk = false): boolean {
  const y = b.th(x, z);
  // (the structures coder's `plainTrunk`: r 0.28 × scale, 2.65 × scale to the fork — World Art draws to it; none where
  // the biome says noClimbable: a flat trunk top near a hard line is a relay for the reach closure)
  // (every tree has its trunk — the world's rule — so where no trunk may stand, no tree: the slide band, the bands near
  // a hard line; bamboo and the undergrowth dress those)
  if (kind !== 'bamboo' && (noTrunk || b.hf.slopeDeg(x, z) > 45)) return false;
  if (kind !== 'bamboo') {
    const r = 0.28 * scale;
    const top = y + 2.65 * scale;
    const rect = { x0: x - r, z0: z - r, x1: x + r, z1: z + r };
    const probe = box3(rect.x0, b.terrainRange(rect).min - 1, rect.z0, rect.x1, top + 1, rect.z1);
    if (!b.clearOf(probe, 0.85)) return false;
    b.grounded(rect, top, 'wood', { tag: 'trunk', shape: 'cylinder' });
  }
  b.decorAt(kind, x, z, { scale, yaw, y, ...(tag ? { tag } : {}) });
  return true;
}

// ---------------------------------------------------------------------------------------------- analyses
export interface PathGrade {
  id: string;
  stairs: boolean;
  /** Steepest grade (degrees) along the centre line of the built terrain (1 m samples over 2 m). */
  max: number;
  /** Largest |terrain − layout height| along the centre line off the pond (m). */
  err: number;
  /** Where the steepest grade is. */
  at: [number, number];
}

/** Grades and height errors along every path's centre line. */
export function pathGrades(level: Level, layout: AscentLayout): PathGrade[] {
  const hf = new Heightfield(level.terrain);
  const pond = layout.pond;
  const wet = (x: number, z: number) => ((x - pond.centre[0]) / pond.rx) ** 2 + ((z - pond.centre[1]) / pond.rz) ** 2 < 1.05;
  // (every flowing reach: the river is split at its falls)
  const rvs = level.rivers.filter((q) => q.flow > 0).map((q) => new RiverIndex(q));
  const nearRiver = (x: number, z: number) =>
    rvs.some((rv) => {
      const k = rv.sample(x, z);
      return !!k && k.dist < k.halfWidth + 4.5;
    });
  return layout.paths.map((p) => {
    let max = 0;
    let err = 0;
    let at: [number, number] = [p.points[0][0], p.points[0][2]];
    for (let i = 0; i + 1 < p.points.length; i++) {
      const [ax, ay, az] = p.points[i];
      const [bx, by, bz] = p.points[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(L));
      for (let k = 0; k < n; k++) {
        const t0 = k / n;
        const t1 = Math.min(1, (k + 2) / n);
        const x0 = ax + (bx - ax) * t0;
        const z0 = az + (bz - az) * t0;
        const x1 = ax + (bx - ax) * t1;
        const z1 = az + (bz - az) * t1;
        if (wet(x0, z0) || wet(x1, z1) || nearRiver(x0, z0) || nearRiver(x1, z1)) continue; // bridges + abutments / stones
        const run = Math.hypot(x1 - x0, z1 - z0);
        let gr = run > 0.5 ? (Math.atan(Math.abs(hf.height(x1, z1) - hf.height(x0, z0)) / run) * 180) / Math.PI : 0;
        // the body's footprint (the structures coder's route rule): corners ± 0.35 m across, the rise over 0.75 m
        // ahead and behind, ≤ 35°
        {
          const ux = (bx - ax) / L;
          const uz = (bz - az) / L;
          for (const side of [-0.35, 0, 0.35]) {
            const px = x0 - uz * side;
            const pz = z0 + ux * side;
            // (on this path only: not behind its first point or ahead of its last — a stair joins there)
            const first = i === 0 && k === 0;
            const last = i + 2 === p.points.length && k + 1 >= n;
            const ahead = last || nearRiver(px + ux * 0.75, pz + uz * 0.75) || wet(px + ux * 0.75, pz + uz * 0.75) ? 0 : Math.abs(hf.height(px + ux * 0.75, pz + uz * 0.75) - hf.height(px, pz));
            const behind = first || nearRiver(px - ux * 0.75, pz - uz * 0.75) || wet(px - ux * 0.75, pz - uz * 0.75) ? 0 : Math.abs(hf.height(px, pz) - hf.height(px - ux * 0.75, pz - uz * 0.75));
            const rise = Math.max(ahead, behind); // (not under a bridge deck or over the pond)
            gr = Math.max(gr, (Math.atan(rise / 0.75) * 180) / Math.PI);
          }
        }
        if (gr > max) {
          max = gr;
          at = [x0, z0];
        }
        err = Math.max(err, Math.abs(hf.height(x0, z0) - (ay + (by - ay) * t0)));
      }
    }
    return { id: p.id, stairs: !!p.stairs, max, err, at };
  });
}

/** Largest |terrain − y| over each stop's pad (m). */
export function padErrors(level: Level, layout: AscentLayout, info?: ReliefInfo): { id: string; err: number }[] {
  const hf = new Heightfield(level.terrain);
  const lakeOn = layout.paths.some((p) => p.id === 'gorge-far');
  return layout.stops
    .filter((s) => s.pad)
    .map((s) => {
      // every terrain vertex inside the pad (the pad's flat floor; its edge between two vertex rows interpolates)
      const p = s.pad!;
      const t = level.terrain;
      let err = 0;
      for (let r = Math.ceil((p.z0 - t.originZ) / t.cellSize); t.originZ + r * t.cellSize <= p.z1 + 1e-6; r++)
        for (let c = Math.ceil((p.x0 - t.originX) / t.cellSize); t.originX + c * t.cellSize <= p.x1 + 1e-6; c++) {
          const i = r * t.cols + c;
          // a path at another height crossing the pad (the layout's own: e.g. the toll road climbing out of the camp)
          if (info && info.pathD[i] <= PATH_SHOULDER && Math.abs(info.pathY[i] - s.y) > 0.2) continue;
          // (leg 4's frozen lake in the garden: its basin and island are their own floor — asserted on their own)
          if (lakeOn && lakeDistance(t.originX + c * t.cellSize, t.originZ + r * t.cellSize) >= -2) continue;
          err = Math.max(err, Math.abs(t.heights[i] - s.y));
        }
      void hf;
      return { id: s.id, err };
    });
}

/** Clearance (m) of the straight sight line from an eye to a target over the terrain (min line − ground; < 0: blocked). */
export function sightClearance(level: Level, from: [number, number, number], to: [number, number, number]): { min: number; at: [number, number] } {
  const hf = new Heightfield(level.terrain);
  const L = Math.hypot(to[0] - from[0], to[2] - from[2]);
  let min = Infinity;
  let at: [number, number] = [from[0], from[2]];
  for (let s = 2; s < L - 6; s += 1) {
    const t = s / L;
    const x = from[0] + (to[0] - from[0]) * t;
    const z = from[2] + (to[2] - from[2]) * t;
    const c = from[1] + (to[1] - from[1]) * t - hf.height(x, z);
    if (c < min) {
      min = c;
      at = [x, z];
    }
  }
  return { min, at };
}

export interface BypassResult {
  from: string;
  to: string;
  /** Cells reached from the arena (path corridors removed). */
  reached: number;
  /** Did the flood reach the next arena's pad, or any ground on a shelf at or beyond its band? */
  bypass: boolean;
  /** Highest shelf index reached / the next arena's shelf index. */
  shelfReached: number;
  shelfNext: number;
  /** Where it first climbed onto a higher shelf, and the last steps of the way there. */
  at: [number, number] | null;
  trail: string;
  /** Per terrain vertex: 1 where the flood reached (for overlays). */
  mask: Uint8Array;
}

/**
 * The bypass flood fill: from each arena's pad, with every path corridor (path ± (half width + PATH_BLEND + 1 m)) taken
 * away, can a player reach the next arena's shelf? Moves on the vertex grid (8 neighbours): walk (rise ≤ tan 50° × 2 m on
 * terrain), any drop, a jump onto terrain ≤ 3.2 m (jump + double jump), a jump + ledge grab onto a solid top ≤ 3.6 m, a
 * climbable solid (any height), a WALL KICK between two plain faces 2–4.5 m apart (up to 6.5 m), swimming between river
 * cells whose surfaces differ ≤ 0.5 m and out onto a bank ≤ 1.2 m above the water; PHASE: a ≤ 6 m horizontal teleport
 * (from the jump apex: ≤ 3.2 m up, ≤ 4 m down) over nothing higher than the apex.
 */
export function bypassAnalysis(level: Level, layout: AscentLayout, info: ReliefInfo, opts: { seals?: Box3[] } = {}): BypassResult[] {
  const t = level.terrain;
  const C = t.cols;
  const n = C * t.rows;
  const cs = t.cellSize;
  const hf = new Heightfield(t);
  const g = new Float64Array(t.heights);
  const stand = new Uint8Array(n);
  const climb = new Uint8Array(n);
  const kick = new Float64Array(n).fill(-Infinity); // the highest top a kick ladder here reaches
  const water = new Float64Array(n).fill(NaN);
  const blocked = new Uint8Array(n);
  const rivers = level.rivers.map((r) => new RiverIndex(r));
  const padRects = layout.stops.flatMap((s) => [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])]);
  const onPad = (x: number, z: number) => padRects.some((p) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1);
  const vx = (i: number) => t.originX + (i % C) * cs;
  const vz = (i: number) => t.originZ + Math.floor(i / C) * cs;
  for (let i = 0; i < n; i++) {
    const x = vx(i);
    const z = vz(i);
    if (hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG) stand[i] = 1;
    for (const ri of rivers) {
      const s = ri.surfaceAt(x, z);
      if (s !== null && s - g[i] > 0.8) water[i] = s;
    }
    // without seals every path corridor is closed (the strict test: no way round any gate); with seals the paths are
    // open and only the seal boxes are closed (grown by 1 m: a 0.6 m gate between two 2 m vertex rows still blocks)
    if (opts.seals) {
      if (opts.seals.some((sb) => x >= sb.min.x - 1 && x <= sb.max.x + 1 && z >= sb.min.z - 1 && z <= sb.max.z + 1)) blocked[i] = 1;
    } else if (info.pathD[i] < PATH_BLEND + 1 && !onPad(x, z)) blocked[i] = 1;
  }
  const cover = (bx: Box3, fn: (i: number) => void) => {
    const c0 = Math.max(0, Math.ceil((bx.min.x - t.originX) / cs));
    const c1 = Math.min(C - 1, Math.floor((bx.max.x - t.originX) / cs));
    const r0 = Math.max(0, Math.ceil((bx.min.z - t.originZ) / cs));
    const r1 = Math.min(t.rows - 1, Math.floor((bx.max.z - t.originZ) / cs));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * C + c);
  };
  const solids = level.solids.filter((s) => s.tag !== 'trunk' && s.box.max.y - s.box.min.y > 0.5);
  for (const s of solids)
    cover(s.box, (i) => {
      if (s.box.max.y > g[i] && s.box.min.y < t.heights[i] + 1.7) {
        g[i] = s.box.max.y;
        stand[i] = 2;
        climb[i] = s.climbable ? 1 : 0;
        water[i] = NaN;
      }
    });
  // kick ladders: two plain faces 2–4.5 m apart overlapping ≥ 1.2 m along their length, both ≥ 2 m tall
  for (let a = 0; a < solids.length; a++)
    for (let b2 = a + 1; b2 < solids.length; b2++) {
      const A = solids[a].box;
      const Bx = solids[b2].box;
      for (const ax of ['x', 'z'] as const) {
        const ot = ax === 'x' ? 'z' : 'x';
        const gap = Math.max(A.min[ax], Bx.min[ax]) - Math.min(A.max[ax], Bx.max[ax]);
        const ov = Math.min(A.max[ot], Bx.max[ot]) - Math.max(A.min[ot], Bx.min[ot]);
        if (gap < 2 || gap > 4.5 || ov < 1.2) continue;
        const top = Math.min(A.max.y, Bx.max.y);
        const region = ax === 'x' ? box3(Math.min(A.max.x, Bx.max.x), 0, Math.max(A.min.z, Bx.min.z), Math.max(A.min.x, Bx.min.x), 0, Math.min(A.max.z, Bx.max.z)) : box3(Math.max(A.min.x, Bx.min.x), 0, Math.min(A.max.z, Bx.max.z), Math.min(A.max.x, Bx.max.x), 0, Math.max(A.min.z, Bx.min.z));
        cover(region, (i) => {
          if (top - g[i] <= 6.5) kick[i] = Math.max(kick[i], top);
        });
      }
    }
  const walk = Math.tan((50 * Math.PI) / 180) * cs * 0.9;
  const can = (i: number, j: number): boolean => {
    if (blocked[j]) return false;
    // swimming: the surface is the floor (up ≤ 0.6 m per cell, any way down); out onto a bank ≤ ESC_BANK above it
    const wi = !Number.isNaN(water[i]);
    const wj = !Number.isNaN(water[j]);
    if (wi && wj) return water[j] - water[i] <= 0.6;
    if (wj) return water[j] - g[i] <= 3.2;
    const dh = g[j] - g[i];
    if (wi) return g[j] - water[i] <= ESC_BANK || (stand[j] === 2 && climb[j] === 1);
    if (dh <= 0) return true;
    if (!stand[i]) return false;
    if (stand[j] === 1 && dh <= walk) return true;
    if (stand[j] === 1 && dh <= 3.2) return true;
    if (stand[j] === 2 && (dh <= 3.6 || climb[j] === 1)) return true;
    if (kick[i] >= g[j] - 0.01 && g[j] - g[i] <= 6.5) return true;
    return false;
  };
  const arenas = layout.stops.filter((s) => s.boss);
  const out: BypassResult[] = [];
  for (let k = 0; k + 1 < arenas.length; k++) {
    const A = arenas[k];
    const Nx = arenas[k + 1];
    const seen = new Uint8Array(n);
    const parent = new Int32Array(n).fill(-1);
    const q: number[] = [];
    const pa = A.pad!;
    for (let r = 0; r < t.rows; r++)
      for (let c = 0; c < C; c++) {
        const i = r * C + c;
        const x = vx(i);
        const z = vz(i);
        if (x >= pa.x0 && x <= pa.x1 && z >= pa.z0 && z <= pa.z1 && !blocked[i]) {
          seen[i] = 1;
          q.push(i);
        }
      }
    const nextShelf = info.shelfIndex((Nx.pad!.x0 + Nx.pad!.x1) / 2, (Nx.pad!.z0 + Nx.pad!.z1) / 2);
    const thisShelf = info.shelfIndex((pa.x0 + pa.x1) / 2, (pa.z0 + pa.z1) / 2);
    let maxShelf = thisShelf;
    let at: [number, number] | null = null;
    let bypass = false;
    let trail = '';
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      const x = vx(i);
      const z = vz(i);
      const si = info.shelfIndex(x, z);
      // standing at a shelf beyond the arena's band(s), at its height: past the seal
      if (si > maxShelf && g[i] >= info.shelf(x, z) - 1.5) {
        maxShelf = si;
        if (!at) {
          at = [x, z];
          // the trail into the new shelf (last 6 steps): where the seal leaked
          const tr: string[] = [];
          for (let u = i, m = 0; u >= 0 && m < 16; u = parent[u], m++) tr.push(`(${vx(u)},${vz(u)} g${g[u].toFixed(1)}${Number.isNaN(water[u]) ? '' : ' w' + water[u].toFixed(1)} s${info.shelfIndex(vx(u), vz(u))})`);
          trail = tr.reverse().join(' ← ');
        }
      }
      const np = Nx.pad!;
      if (x >= np.x0 && x <= np.x1 && z >= np.z0 && z <= np.z1) bypass = true;
      const c = i % C;
      for (const dr of [-C, 0, C])
        for (const dc of [-1, 0, 1]) {
          if ((dr === 0 && dc === 0) || (dc < 0 && c === 0) || (dc > 0 && c === C - 1)) continue;
          const j = i + dr + dc;
          if (j < 0 || j >= n || seen[j]) continue;
          if (!can(i, j)) continue;
          seen[j] = 1;
          parent[j] = i;
          q.push(j);
        }
      // PHASE: a horizontal teleport ≤ 6 m (from the jump apex: up to 3.2 m higher; never to a point > 4 m above the
      // ground), never through anything standing above the apex on the way
      if (stand[i] && Number.isNaN(water[i])) {
        const r0 = (i - c) / C;
        for (const [dr, dc, kmax] of PHASE_DIRS) {
          for (let k = 2; k <= kmax; k++) {
            const rr = r0 + dr * k;
            const cc = c + dc * k;
            if (rr < 0 || rr >= t.rows || cc < 0 || cc >= C) break;
            const j = rr * C + cc;
            let clear = true;
            for (let m = 1; m < k && clear; m++) {
              const mi = (r0 + dr * m) * C + c + dc * m;
              if (g[mi] > g[i] + 3.2 || blocked[mi]) clear = false; // never through a closed gate
            }
            if (!clear) break;
            const hj = Number.isNaN(water[j]) ? g[j] : water[j]; // into water: its surface is where the body lands
            if (seen[j] || blocked[j] || !stand[j] || hj > g[i] + 3.2 || hj < g[i] - 4) continue;
            seen[j] = 1;
            parent[j] = i;
            q.push(j);
          }
        }
      }
    }
    // the seal: off the path the flood must not reach the next arena's shelf (an intermediate shelf between two bands
    // of the same climb is reported, not failed: the band above it still seals)
    const crossed = maxShelf >= nextShelf;
    out.push({ from: A.id, to: Nx.id, reached: q.length, bypass: bypass || crossed, shelfReached: maxShelf, shelfNext: nextShelf, at, trail, mask: seen });
  }
  return out;
}
const ESC_BANK = 1.2;
/** PHASE directions on the 2 m grid: [dRow, dCol, max steps] (≤ 6 m: 3 straight, 2 diagonal). */
const PHASE_DIRS: [number, number, number][] = [[0, 1, 3], [0, -1, 3], [1, 0, 3], [-1, 0, 3], [1, 1, 2], [1, -1, 2], [-1, 1, 2], [-1, -1, 2]];

/**
 * Escapes per shelf: every standable cell of a shelf that a player can reach from that shelf's paths must get back to
 * them WITHOUT leaving the shelf (no drop to a lower shelf as the only way out). Uses landforms `escapeAnalysis` per
 * shelf with a mask.
 */
export function shelfEscapes(level: Level, info: ReliefInfo, sites: readonly Site[]): { shelf: number; pockets: number; floors: number; floorFails: number; example: [number, number] | null }[] {
  const e = escapeAnalysis(level, sites, { drops: 0 });
  const t = level.terrain;
  const shelves = info.bands.length + 1;
  const out: { shelf: number; pockets: number; floors: number; floorFails: number; example: [number, number] | null }[] = [];
  for (let s = 0; s < shelves; s++) {
    const pockets = e.pockets.filter((p) => info.shelfIndex(p.x, p.z) === s);
    const floors = e.floorPoints.filter((p) => info.shelfIndex(p.x, p.z) === s && e.isReachable(p.x, p.z));
    // a floor escapes on its shelf when its way out ends on that shelf's ground (the path corridor)
    let fails = 0;
    let example: [number, number] | null = pockets.length ? [pockets[0].x, pockets[0].z] : null;
    for (const f of floors) {
      const path = e.pathOut(f.x, f.z);
      if (!path) {
        fails++;
        example = example ?? [f.x, f.z];
        continue;
      }
      if (path.some((p) => info.shelfIndex(p.x, p.z) < s)) {
        fails++;
        example = example ?? [f.x, f.z];
      }
    }
    void t;
    out.push({ shelf: s, pockets: pockets.length, floors: floors.length, floorFails: fails, example });
  }
  return out;
}

export interface StepCrossing {
  path: string;
  from: number;
  to: number;
  x: number;
  z: number;
  y: number;
  /** Unit direction of the path there (x, z). */
  dx: number;
  dz: number;
  width: number;
}

/** Where every path crosses a shelf step (its height group changes): the places a seal gate closes a climb. */
export function stepCrossings(layout: AscentLayout, info: ReliefInfo): StepCrossing[] {
  const out: StepCrossing[] = [];
  for (const p of layout.paths) {
    let prev = -1;
    for (let k = 0; k + 1 < p.points.length; k++) {
      const [ax, ay, az] = p.points[k];
      const [bx, by, bz] = p.points[k + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-6) continue;
      for (let u = 0; u <= L; u += 0.5) {
        const x = ax + ((bx - ax) * u) / L;
        const z = az + ((bz - az) * u) / L;
        const si = info.shelfIndex(x, z);
        if (prev >= 0 && si !== prev) out.push({ path: p.id, from: prev, to: si, x, z, y: ay + ((by - ay) * u) / L, dx: (bx - ax) / L, dz: (bz - az) / L, width: p.width });
        prev = si;
      }
    }
  }
  return out;
}

function advanceSeal(layout: AscentLayout, c: StepCrossing): StepCrossing {
  const path = layout.paths.find((q) => q.id === c.path);
  if (!path) return c;
  const rects = layout.stops.flatMap((s) => [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])]);
  const clearOf = (x: number, z: number) => {
    const reach = c.width / 2 + PATH_SHOULDER + 3;
    return !rects.some((r) => Math.max(r.x0 - x, 0, x - r.x1) ** 2 + Math.max(r.z0 - z, 0, z - r.z1) ** 2 < reach * reach);
  };
  if (clearOf(c.x, c.z)) return c;
  let started = false;
  for (let k = 0; k + 1 < path.points.length; k++) {
    const [ax, ay, az] = path.points[k];
    const [bx, by, bz] = path.points[k + 1];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-6) continue;
    for (let u = 0; u <= L; u += 0.5) {
      const x = ax + ((bx - ax) * u) / L;
      const z = az + ((bz - az) * u) / L;
      if (!started) {
        if (Math.hypot(x - c.x, z - c.z) < 0.6) started = true;
        continue;
      }
      if (clearOf(x, z)) return { ...c, x, z, y: ay + ((by - ay) * u) / L, dx: (bx - ax) / L, dz: (bz - az) / L };
    }
  }
  return c;
}

/** The seal per arena (but the last): a gate across the exit path where it first climbs out of the arena's shelf (the
 *  path's floor + 0.5 m into the cut's walls each side, 0.6 m thick, 8 m tall), as the structures coder builds them. */
export function sealBoxes(layout: AscentLayout, info: ReliefInfo, terrain?: Level['terrain']): { arena: string; at: StepCrossing; box: Box3 }[] {
  const xs = stepCrossings(layout, info);
  const out: { arena: string; at: StepCrossing; box: Box3 }[] = [];
  const arenas = layout.stops.filter((s) => s.boss);
  // (with the terrain: the base reaches 0.2 m under the lowest ground beneath the box — the structures coder's journey
  // A3: a base at the crossing's height left 1.95 m under it where the stair dips, and a body slid in and was lifted onto
  // the lintel)
  const hf = terrain ? new Heightfield(terrain) : null;
  for (const a of arenas.slice(0, -1)) {
    const p = a.pad!;
    const g = info.shelfIndex((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2);
    const e = sealAt(layout, info, xs, a.id, g);
    if (!e) continue;
    if (hf) {
      let lo = Infinity;
      for (let x = e.box.min.x; x <= e.box.max.x + 1e-9; x += 0.25) for (let z = e.box.min.z; z <= e.box.max.z + 1e-9; z += 0.25) lo = Math.min(lo, hf.height(x, z));
      if (lo - 0.2 < e.box.min.y) e.box = box3(e.box.min.x, lo - 0.2, e.box.min.z, e.box.max.x, e.box.max.y, e.box.max.z);
    }
    out.push(e);
  }
  return out;
}

function sealAt(layout: AscentLayout, info: ReliefInfo, xs: StepCrossing[], id: string, g: number): { arena: string; at: StepCrossing; box: Box3 } | null {
  {
    const c0 = xs.find((q) => q.from === g && q.to === g + 1);
    if (!c0) return null;
    // up the path from the crossing to the first point where no pad / annex lies within 3 m of the cut's floor (a
    // terrace beside the cut would be level with the floor beyond the seal): the stretch below is the arena's side
    const c = advanceSeal(layout, c0);
    const half = c.width / 2 + PATH_SHOULDER + 0.5; // across the floor and into the cut's walls
    const nx = -c.dz;
    const nz = c.dx;
    const pts = [-1, 1].flatMap((s1) => [-1, 1].map((s2) => [c.x + nx * half * s1 + c.dx * 0.3 * s2, c.z + nz * half * s1 + c.dz * 0.3 * s2]));
    // its TOP is no landing: flush with the cut's rim (the shelf beside the cut) and ≥ 8.8 m over the arena's shelf
    // within a chain's reach (its floor + 0.6 m of cover + 8.2) — whichever is higher, and never under 8 m
    let rim = -Infinity;
    for (const sd of [-1, 1]) for (const off of [half + 1.5, half + 3]) rim = Math.max(rim, info.shelf(c.x + nx * off * sd, c.z + nz * off * sd));
    let low = -Infinity;
    for (let dx = -CONTAIN.reachH; dx <= CONTAIN.reachH; dx += 2)
      for (let dz = -CONTAIN.reachH; dz <= CONTAIN.reachH; dz += 2) {
        if (Math.hypot(dx, dz) > CONTAIN.reachH) continue;
        if (info.shelfIndex(c.x + dx, c.z + dz) <= g) low = Math.max(low, info.shelf(c.x + dx, c.z + dz));
      }
    const top = Math.max(c.y + CONTAIN.rule + 0.2, rim, low + 0.6 + CONTAIN.rule + 0.2);
    const box = box3(Math.min(...pts.map((q) => q[0])), c.y, Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), top, Math.max(...pts.map((q) => q[1])));
    return { arena: id, at: c, box };
  }
}

/**
 * A SEAL'S ENDS MEET ITS CHEEKS (the structures coder's journey validation, 7fd5883): a fine local walk round each shut
 * seal (`sealBoxes`) — 0.25 m cells in a window 4 m round it, free where the terrain is walkable and the body (radius
 * 0.35, the contract's) clears every solid standing ≥ 0.5 m over the ground there and the shut seal itself; a step up
 * ≤ 0.6 m, down any. A walk from the seal's near side (beyond 1 m before its near face, along the path) to its far side
 * (1 m past its far face) is a GAP: the shut seal is walked round. Returns the gaps (empty = every seal closes its cut).
 * (My 2 m flood counts any cell a solid touches as blocked — this is the sub-cell check it cannot make.)
 */
export function sealGaps(level: Level, layout: AscentLayout, info: ReliefInfo): { arena: string; from: [number, number]; to: [number, number]; under?: number }[] {
  const hf = new Heightfield(level.terrain);
  const out: { arena: string; from: [number, number]; to: [number, number]; under?: number }[] = [];
  const R = 0.35;
  const st = 0.25;
  // THE UNDERSIDE (the structures coder's journey A3): every BUILT seal (`Fort.seal`) and ward (`Fort.wards`) reaches its ground — no point of the
  // ground under it lies more than 0.5 m below its base, or a body slides under its edge
  // (and every WARD slab: the lead a8a714e5 / af554602 — the underside rule for every seal and ward on every layout)
  // (what stands under a slab fills its underside: the ground, any solid, a fort's shut gate — a ward over a doorway
  // sits on its gatehouse and gate)
  const fills: Box3[] = [...level.solids.map((so) => so.box), ...level.forts.flatMap((f) => (f.gate ? [f.gate] : []))];
  for (const f of level.forts)
    for (const sb of [...(f.seal ?? []), ...(f.wards ?? [])]) {
      const under = fills.filter((b) => b !== sb && b.max.x > sb.min.x && b.min.x < sb.max.x && b.max.z > sb.min.z && b.min.z < sb.max.z && b.max.y <= sb.min.y + 0.05);
      let worst = 0;
      let at: [number, number] = [sb.min.x, sb.min.z];
      for (let x = sb.min.x; x <= sb.max.x + 1e-9; x += 0.25)
        for (let z = sb.min.z; z <= sb.max.z + 1e-9; z += 0.25) {
          let base = hf.height(x, z);
          for (const b of under) if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z) base = Math.max(base, b.max.y);
          const gap = sb.min.y - base;
          // (only over walkable ground — a slab over a cliff face is no doorway: nobody walks under it)
          if (base === hf.height(x, z) && hf.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) continue;
          if (gap > worst) {
            worst = gap;
            at = [+x.toFixed(2), +z.toFixed(2)];
          }
        }
      if (worst > 0.5) out.push({ arena: f.name, from: at, to: at, under: +worst.toFixed(2) });
    }
  for (const sb of sealBoxes(layout, info, level.terrain)) {
    const B = sb.box;
    const dx = sb.at.dx;
    const dz = sb.at.dz;
    const wx0 = B.min.x - 4;
    const wz0 = B.min.z - 4;
    const nx = Math.ceil((B.max.x + 4 - wx0) / st) + 1;
    const nz = Math.ceil((B.max.z + 4 - wz0) / st) + 1;
    const corners = [B.min.x, B.max.x].flatMap((x) => [B.min.z, B.max.z].map((z) => x * dx + z * dz));
    const pNear = Math.min(...corners);
    const pFar = Math.max(...corners);
    const blocks = [B, ...level.solids.filter((so) => so.box.max.x > wx0 - 1 && so.box.min.x < wx0 + nx * st + 1 && so.box.max.z > wz0 - 1 && so.box.min.z < wz0 + nz * st + 1).map((so) => so.box)];
    const h = new Float64Array(nx * nz);
    const free = new Uint8Array(nx * nz);
    for (let r = 0; r < nz; r++)
      for (let c = 0; c < nx; c++) {
        const x = wx0 + c * st;
        const z = wz0 + r * st;
        const k = r * nx + c;
        h[k] = hf.height(x, z);
        if (hf.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) continue;
        const hit = blocks.some((b) => b.max.y > h[k] + 0.5 && b.min.y < h[k] + 1.7 && x > b.min.x - R && x < b.max.x + R && z > b.min.z - R && z < b.max.z + R);
        if (!hit) free[k] = 1;
      }
    const seen = new Int32Array(nx * nz).fill(-1);
    const q: number[] = [];
    for (let k = 0; k < nx * nz; k++) {
      const x = wx0 + (k % nx) * st;
      const z = wz0 + Math.floor(k / nx) * st;
      if (free[k] && x * dx + z * dz < pNear - 1 && h[k] <= B.min.y + 1.5) {
        seen[k] = k;
        q.push(k);
      }
    }
    let gap: { from: [number, number]; to: [number, number] } | null = null;
    for (let qi = 0; qi < q.length && !gap; qi++) {
      const k = q[qi];
      const c = k % nx;
      const r = (k - c) / nx;
      for (const [ddc, ddr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const cc = c + ddc;
        const rr = r + ddr;
        if (cc < 0 || cc >= nx || rr < 0 || rr >= nz) continue;
        const j = rr * nx + cc;
        if (seen[j] >= 0 || !free[j] || h[j] - h[k] > 0.6) continue;
        seen[j] = k;
        const x = wx0 + cc * st;
        const z = wz0 + rr * st;
        if (x * dx + z * dz > pFar + 1) {
          let o = j;
          while (seen[o] !== o) o = seen[o];
          gap = { from: [+(wx0 + (o % nx) * st).toFixed(2), +(wz0 + Math.floor(o / nx) * st).toFixed(2)], to: [+x.toFixed(2), +z.toFixed(2)] };
          break;
        }
        q.push(j);
      }
    }
    if (gap) out.push({ arena: sb.arena, ...gap });
  }
  return out;
}

/** THE ONE NARROW-TOP PREDICATE (the lead a8a714e5; agreed with the structures coder, whose closure imports it): a solid's
 *  top is a landing when it has any width at all — the motor (`groundUnder`) supports the body on any top within its
 *  radius. Headroom over the top is the caller's own test. */
export function standableTop(b: Box3): boolean {
  return Math.min(b.max.x - b.min.x, b.max.z - b.min.z) > 0;
}

/**
 * MY RIMS ARE NO ONE'S GROUND (the lead's ruling on A3's entrance, the structures coder's chain on 7fd5883: approach
 * posts (59.8) → the rim block (63) → the gatehouse top (64) → the river wall (65.5) → past seal 3). Leg 3's slot-gorge
 * rims — the block, the river wall, the west rim (`LEG3_SLOT.rim`, their tops) — stand out of every standable solid
 * top's reach within 38 m on the BUILT level: a top under a rim vertex at distance d by ≥ lip(d) + 0.8 m (no grab), a
 * top over it beyond the air reach (no drop onto it). Standable: both sides ≥ 0.6 m, not a trunk, not standing on the
 * rim itself. Leg 3's kit. Returns the worst problem per (rim, solid), slack < 0 (empty = the rims hold).
 */
export function rimReachProblems(level: Level, layout: AscentLayout, opts: { /** the structures coder's closure (narrow-top threshold dropped): a top it does not reach is WAIVED — still listed, `waived: true`, so a top that becomes reachable is one line from a failure (the lead a8a714e5) */ reachable?: (solidId: number) => boolean } = {}): { rim: string; solid: string; top: number; at: [number, number]; rimY: number; d: number; slack: number; waived: boolean }[] {
  if (!layout.paths.some((p) => p.id === 'far-deck')) return [];
  const S = LEG3_SLOT;
  const K = kitForLeg(3);
  const t = level.terrain;
  const cs = t.cellSize;
  const rims: { name: string; x0: number; x1: number; z0: number; z1: number; y: number }[] = [
    { name: 'the rim block', ...S.rim.block, y: S.rim.y },
    { name: 'the river wall', ...S.rim.river, y: S.rim.riverY },
    { name: 'the west rim', x0: S.rim.west.x0, x1: S.rim.west.x1, z0: S.rim.block.z0, z1: S.rim.block.z1, y: S.rim.y },
  ];
  const verts: { rim: string; x: number; z: number; h: number; ry: number }[] = [];
  for (const rm of rims)
    for (let z = Math.ceil((rm.z0 - t.originZ) / cs) * cs + t.originZ; z <= rm.z1; z += cs)
      for (let x = Math.ceil((rm.x0 - t.originX) / cs) * cs + t.originX; x <= rm.x1; x += cs) {
        const h = t.heights[Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs)];
        if (h >= rm.y - 0.5) verts.push({ rim: rm.name, x, z, h, ry: rm.y });
      }
  const onRim = (b: Box3) => rims.some((rm) => b.min.x >= rm.x0 - 0.5 && b.max.x <= rm.x1 + 0.5 && b.min.z >= rm.z0 - 0.5 && b.max.z <= rm.z1 + 0.5 && b.min.y >= rm.y - 1.5);
  const worst = new Map<string, { rim: string; solid: string; top: number; at: [number, number]; rimY: number; d: number; slack: number; waived: boolean }>();
  for (const so of level.solids) {
    const B = so.box;
    if (!standableTop(B) || /^(trunk|tree)/.test(so.tag ?? '') || onRim(B)) continue;
    const waived = !!opts.reachable && !opts.reachable(so.id);
    // (a solid at a rim's height that touches it — the slot's faces, topped at the rim — is part of the rim)
    if (verts.some((v) => B.max.y >= v.ry - 0.5 && B.max.y <= v.h + 0.5 && Math.hypot(Math.max(B.min.x - v.x, 0, v.x - B.max.x), Math.max(B.min.z - v.z, 0, v.z - B.max.z)) <= 1.5)) continue;
    for (const v of verts) {
      const d = Math.hypot(Math.max(B.min.x - v.x, 0, v.x - B.max.x), Math.max(B.min.z - v.z, 0, v.z - B.max.z));
      if (d > 38) continue;
      let slack: number;
      if (v.h >= B.max.y) {
        const lp = K.lip(d);
        if (lp === -Infinity) continue;
        slack = v.h - B.max.y - (lp + LINE_TOP_MARGIN_MIRROR);
      } else {
        const reach = K.airAny(v.h - B.max.y, 'terrain') * AIR_SAFETY;
        slack = d - reach;
      }
      if (slack >= 0) continue;
      const key = `${v.rim}|${so.id}`;
      const w = worst.get(key);
      if (!w || slack < w.slack) worst.set(key, { rim: v.rim, solid: `${so.tag ?? so.material} #${so.id}`, top: +B.max.y.toFixed(2), at: [v.x, v.z], rimY: +v.h.toFixed(2), d: +d.toFixed(1), slack: +slack.toFixed(2), waived });
    }
  }
  return [...worst.values()].sort((a, b) => Number(a.waived) - Number(b.waived) || a.slack - b.slack);
}
/** The rim check's lines for a log: every failure, the waived ones by name ("waived: unreached") — the assert counts
 *  only the rest. */
export function rimReachText(pr: ReturnType<typeof rimReachProblems>): string[] {
  return pr.map((p) => `${p.waived ? 'WAIVED (unreached)' : 'FAIL'}: ${p.rim} at (${p.at}) ${p.rimY} ← ${p.solid} top ${p.top}, ${p.d} m off, slack ${p.slack}`);
}

/**
 * A3's ENTRANCE GATE ON THE JOURNEY (mirrors the structures coder's arena-3 fort record: two 2 m leaves hinged at
 * x 39 and 43 on the pad's south edge + 0.6, swinging 90° into the court). The terrace's stairs ended on a ramp that
 * still stood 0.25 m over the hinges at z 489 … 489.6 — the leaves swept through it (7fd5883, the lead acb175da).
 */
export const A3_GATE = { x0: 39, x1: 43, leaf: 2, hingeDz: 0.6 } as const;
/** Ground ≤ A3's floor under both leaves' sweep (+ 0.4 m and every vertex of a cell it touches), the step above eased
 *  to the floor + 1.25 (≤ 32° both sides). Journey only (`far-deck`); lower only. Returns the vertices lowered. */
export function gateSweepFlat(tc: TerrainComposer, layout: AscentLayout): number {
  if (!layout.paths.some((p) => p.id === 'far-deck')) return 0;
  const a3 = layout.stops.find((q) => q.id === 'A3');
  if (!a3?.pad) return 0;
  const G = A3_GATE;
  const zH = a3.pad.z0 + G.hingeDz;
  const cs = tc.cellSize;
  const x0 = Math.floor((G.x0 - G.leaf - 0.4 - tc.originX) / cs) * cs + tc.originX;
  const x1 = Math.ceil((G.x1 + G.leaf + 0.4 - tc.originX) / cs) * cs + tc.originX;
  const zA = Math.floor((a3.pad.z0 - tc.originZ) / cs) * cs + tc.originZ; // the row at or south of the shut leaves
  const zB = Math.ceil((zH + G.leaf + 0.4 - tc.originZ) / cs) * cs + tc.originZ;
  let n = 0;
  tc.forEachIn(rectXZ(x0, zA - cs, x1, zB), (i, x, z) => {
    const cap = z >= zA - 1e-6 ? a3.y : a3.y + 1.25;
    if (tc.heights[i] > cap) {
      tc.heights[i] = cap;
      n++;
    }
  });
  return n;
}

/**
 * THE RONIN's EXIT RIM ON THE JOURNEY (the movement coder's real-motor proof at seal 3, HEAD 1 b8e3a27: 0 of 60 per seed
 * got past, but the cheek beside the seal's west post — about (33, 540.5) — stood only 7 m over the pocket in front of
 * the seal (53), against the kit's 6.5 m: 0.5 m of slack; the lead: at least 1.5 m). Mirrors the structures coder's
 * seal 3 (posts x 33.7 … 41.5, z 538 … 544, the great stair's foot; `rimExit` asserts it against `sealBoxes`): the
 * vertices west of the seal's west post within its depth come UP to A3's floor + 15 (67), so the cheek beside the post
 * stands ≥ 61 at 0.7 m from it — the pocket (53) + 8.0. Journey only (`far-deck`); raise only; nothing under the seal,
 * in the fort's bounds or the gate's forecourt moves. Returns the vertices raised.
 */
export const A3_EXIT_SEAL = { x0: 33.7, x1: 41.5, z0: 538, z1: 544, pocketY: 53 } as const;
export function roninExitRim(tc: TerrainComposer, layout: AscentLayout): number {
  if (!layout.paths.some((p) => p.id === 'far-deck')) return 0;
  const a3 = layout.stops.find((q) => q.id === 'A3');
  if (!a3?.pad) return 0;
  const S = A3_EXIT_SEAL;
  const T = a3.y + 15;
  let n = 0;
  tc.forEachIn(rectXZ(S.x0 - 3.7, S.z0, S.x0 - 0.5, S.z1), (i) => {
    if (tc.heights[i] < T) {
      tc.heights[i] = T;
      n++;
    }
  });
  return n;
}

/** THE PALACE FORTRESS's GROUND, all of it, behind this one switch (the lead's ruling): the post-stretch edit (`palaceGround.ts`,
 *  which re-exports it), K9's cleared rocks (`palace/palace.ts`) and the frozen lake's square island (`frozenLake` below; its tree
 *  and record in leg 4). Off, with the palace's stages off, nothing of the palace is left (`palaceOff.test.ts`). It stands here, not beside
 *  the edit, because `palaceGround.ts` imports the build and the build imports this file. */
export const PALACE_GROUND_ON = { on: true };
/**
 * LEG 4's FROZEN LAKE (the user: "a frozen lake here near the pagoda with a snow covered sakura on an island in the
 * middle"; the lead's ruling: about half the garden's open snow, the island in its middle, 1.2–1.5 m high). Mirrors the
 * journey structures coder's `LEG4.lake` (rn/journey 5daf275 — its outline and island are the authority; this copy is
 * asserted against the numbers it sent). The ice is GROUND, not water: no river record, no `waterAt`.
 */
export const LEG4_LAKE = {
  outline: [
    [-20, 762], [-16, 758.5], [-7.5, 758], [-5.5, 752], [0, 748.5], [7, 748], [12, 751], [14, 757], [12.5, 764], [9, 768.5],
    [4, 771.5], [4, 777], [9.5, 781], [12, 787], [9, 793], [1, 797], [-8, 797.5], [-15, 795], [-19.5, 789], [-20, 778],
  ] as readonly (readonly [number, number])[],
  /** the ice under the garden's floor (68 → 67.7) */
  under: 0.3,
  /** the island (the lead's rulings on the palace garden, the world coder's c72facfb and its correction; the journey
   *  coder's `LEG4.lake.island` changes to match): a FLAT SQUARE — every vertex x0 … x1, z0 … z1 on the 2 m grid at the ice
   *  + `top` (69.0 on the 67.7 ice), 10 × 10 m of flat top for a blade squad; its sides two 2 m cells down to the ice all
   *  round — the ring 2 m out at the ice + `top` / 2, the ring 4 m out at the ice (≈ 18°, as the shore). Footprint, sides
   *  included: x x0 − 4 … x1 + 4, z z0 − 4 … z1 + 4 */
  island: { x0: -12, x1: -2, z0: 768, z1: 778, top: 1.3, bank: 4 },
  /** main's island, built where `PALACE_GROUND_ON` is off: centre, radius, its top over the ice (69.0), flat over `flat` m; one
   *  gentle side facing −z (south) */
  round: { x: -3, z: 773, r: 3.5, top: 1.3, flat: 1.5 },
  /** World Art's ice signal: `TerrainData.paint[i] = 5` on the ice's vertices only */
  paint: 5,
} as const;
/** Signed distance to the lake's outline: positive inside. */
export function lakeDistance(x: number, z: number): number {
  const P = LEG4_LAKE.outline;
  let inside = false;
  let d = Infinity;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, zi] = P[i];
    const [xj, zj] = P[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    const ex = xj - xi;
    const ez = zj - zi;
    const t = clamp(((x - xi) * ex + (z - zi) * ez) / (ex * ex + ez * ez || 1), 0, 1);
    d = Math.min(d, Math.hypot(x - (xi + ex * t), z - (zi + ez * t)));
  }
  return inside ? d : -d;
}
/**
 * The lake's basin (journey only, `gorge-far`): every vertex inside the outline or within 1.9 m outside it (so the ice
 * is flat from 1 m inside: no cell there touches the garden's floor) stands at the garden − 0.3 (the shore: 0.3 m over
 * one 2 m cell, 8.5°); the island's square of vertices at the ice + 1.3, the ring 2 m out at the ice + 0.65, every other
 * vertex at the ice — its sides ≈ 18°, walked from the ice all round. Paint 5 on the ice's vertices ≥ 1 m inside and
 * beyond the island's footprint + 1 m (the journey coder's rule: `LEG4.lake.island`, bc14b3e4).
 * With `PALACE_GROUND_ON` off, main's round island: the vertices within 3.2 m of its centre at the ice + 1.3, its south side's next
 * ring (≤ 5.6 m, ≤ 2.5 m off its axis) at the ice + 0.4; paint 5 outside the island + 1 m, not raised.
 * Returns the vertices set.
 */
export function frozenLake(tc: TerrainComposer, layout: AscentLayout): number {
  if (!layout.paths.some((p) => p.id === 'gorge-far')) return 0;
  const L = LEG4_LAKE;
  const iceY = LEG4_JOURNEY.garden.y - L.under;
  const I = L.island;
  const xs = L.outline.map((q) => q[0]);
  const zs = L.outline.map((q) => q[1]);
  let n = 0;
  tc.forEachIn(rectXZ(Math.min(...xs) - 3, Math.min(...zs) - 3, Math.max(...xs) + 3, Math.max(...zs) + 3), (i, x, z) => {
    const sd = lakeDistance(x, z);
    if (sd < -1.9) return;
    if (!PALACE_GROUND_ON.on) {
      const O = L.round;
      const r = Math.hypot(x - O.x, z - O.z);
      const h = r <= 3.2 ? iceY + O.top : z < O.z && Math.abs(x - O.x) <= 2.5 && r <= 5.6 ? iceY + 0.4 : iceY;
      tc.heights[i] = h;
      n++;
      if (sd >= 1 && r >= O.r + 1 && h === iceY) tc.paint[i] = L.paint;
      return;
    }
    // (the island: by its square's distance — the top, the ring 2 m out half way down, the ice beyond)
    const out = Math.max(I.x0 - x, x - I.x1, I.z0 - z, z - I.z1, 0);
    const y = out <= 1e-6 ? iceY + I.top : out <= I.bank / 2 + 1e-6 ? iceY + I.top / 2 : iceY;
    tc.heights[i] = y;
    n++;
    // (no ice paint on the island's footprint + 1 m: the journey coder's ice-paint rule, bc14b3e4)
    if (sd >= 1 && out > I.bank + 1 + 1e-6) tc.paint[i] = L.paint;
  });
  return n;
}

/** How much of a fall's sheet a viewer sees (terrain only): rays from `eye` to a 5 × 5 grid on the sheet (lip → foot,
 *  across 0.9 of its width), blocked where the ground stands over the ray before the last 1.5 m. */
export function sheetHidden(level: Level, eye: [number, number, number], fall: { lip: { x: number; y: number; z: number }; foot: { x: number; y: number; z: number }; dir: { x: number; z: number }; halfWidth: number }): { hidden: number; total: number } {
  const hf = new Heightfield(level.terrain);
  let hidden = 0;
  let total = 0;
  const ax = -fall.dir.z;
  const az = fall.dir.x;
  for (let u = -1; u <= 1 + 1e-9; u += 0.5)
    for (let v = 0; v <= 1 + 1e-9; v += 0.25) {
      const x = fall.lip.x + (fall.foot.x - fall.lip.x) * v + ax * fall.halfWidth * u * 0.9;
      const z = fall.lip.z + (fall.foot.z - fall.lip.z) * v + az * fall.halfWidth * u * 0.9;
      const y = fall.lip.y + (fall.foot.y - fall.lip.y) * v;
      total++;
      const d = Math.hypot(x - eye[0], z - eye[2]);
      for (let s2 = 1; s2 < d - 1.5; s2 += 0.5) {
        const t2 = s2 / d;
        if (hf.height(eye[0] + (x - eye[0]) * t2, eye[2] + (z - eye[2]) * t2) > eye[1] + (y - eye[1]) * t2) {
          hidden++;
          break;
        }
      }
    }
  return { hidden, total };
}

/** The reference levels' stops used for the bypass test (arenas in order). */
export const arenaOrder = (layout: AscentLayout): AscentStop[] => layout.stops.filter((s) => s.boss);
/** Re-export for the POC. */
export { siteField };
export type { AscentPath };

// ---------------------------------------------------------------------------------------------- containment (v3)
/** The real motor's reach budget (captain's rule): from the last STANDABLE surface no jump / double jump / air dash /
 *  run-up / kick chain tops more than CAP m; horizontally a sprint + double jump + air dash carries ≤ REACH_H m. */
export const CONTAIN = { cap: 7.5, reachH: 14, rule: 8, near: 12, levelH: 18, levelRise: 2, dropH: 20 } as const;
// (mirrors MOTOR_REACH on main, src/mechanics/shared/motorReach.ts: a top is reachable from a stood surface when it is
// ≤ cap higher within reachH m, or ≤ levelRise higher within levelH m (sprint + double jump + air dash: 18.0–18.6 m at
// 0…+2 m), or lower within dropH m (19.9 m at −2 m))

export interface ContainmentResult {
  /** the reach kit the line was judged with ('phase' where the player has Phase) */
  kit?: 'base' | 'phase';
  arena: string;
  /** The flood reached ground beyond the arena's containment line (a bypass). */
  crossed: boolean;
  crossAt: [number, number] | null;
  /** The last steps of the way across. */
  trail: string;
  /** Least (line top − highest reached standable within CONTAIN.near m on the low side), and where. */
  margin: number;
  lineAt: [number, number];
  lowAt: [number, number];
  /** The launch point there: terrain / rock / tree perch / seal. */
  lowKind: string;
  reached: number;
  mask: Uint8Array;
  /** THE AIR QUESTION (the motor's measured long jumps): the tightest pair of a reached standable launch cell S on the
   *  low side and a landing cell T beyond the line — horizontal slack = airReach(runUp(S), T.y − S.y, onto, 'max') ×
   *  AIR_SAFETY − the gap (> 0: the motor's table says it is made), rise slack = the landing limit − the rise. */
  air: AirPair | null;
  /** THE LIP RULE (a SOLID's top beyond the line — a seal, a rock — or any seal): the tightest pair, slack = T.y − S.y −
   *  (lipReachMirror(gap) + LINE_TOP_MARGIN_MIRROR) (must be > 0: no jump grabs that top). */
  lip: { S: [number, number, number]; T: [number, number, number]; gap: number; slack: number; seal: boolean } | null;
}
export interface AirPair {
  leak: boolean;
  S: [number, number, number];
  T: [number, number, number];
  runUp: number;
  onto: 'solid' | 'terrain';
  gap: number;
  reach: number;
  hSlack: number;
  riseSlack: number;
}

// ---------------------------------------------------------------------------------------------- the motor's air reach
/** MIRROR of MOTOR_REACH.air + airReach() (src/mechanics/shared/motorReach.ts on rn/mechanics-lead @ 8f1b963; world
 *  code does not import mechanics): the largest edge-to-edge gap (m) crossed landing STANDING, by run-up × rise. */
export const AIR_MIRROR = {
  runUp: [0, 2, 4, 8, 14],
  rise: [-4, -2, -1, 0, 1, 2, 3, 3.5, 4],
  maxSolid: [
    [18.09, 16.85, 16.34, 15.57, 15.25, 14.59, 13.91, 13.43, 13.11],
    [27.7, 26.03, 25.19, 24.36, 23.94, 22.69, 21.65, 20.82, 19.78],
    [27.78, 26.11, 25.28, 24.44, 24.03, 22.78, 21.73, 20.9, 19.86],
    [27.74, 26.07, 25.24, 24.4, 23.98, 22.73, 21.69, 20.86, 19.82],
    [27.78, 26.11, 25.28, 24.45, 24.03, 22.78, 21.73, 20.9, 19.86],
  ],
  maxTerrain: [
    [17.44, 16.24, 15.38, 14.74, 13.95, 13.25, 12.14, 11.02, 0],
    [26.84, 25.16, 24.15, 22.87, 21.84, 20.06, 18.18, 17.06, 0],
    [26.94, 25.26, 24.23, 22.97, 21.94, 20.16, 17.96, 16.61, 0],
    [26.87, 25.23, 24.16, 22.94, 21.87, 20.23, 17.94, 16.55, 0],
    [26.94, 25.26, 24.23, 22.97, 21.94, 20.16, 17.96, 16.61, 0],
  ],
} as const;
export const AIR_REACH_MAX_MIRROR = 27.78;
/** MIRROR of MOTOR_REACH.lip (rn/mechanics-lead @ dc04efb): the highest SOLID top grabbed (m over the launch) by the
 *  horizontal distance from the launch edge to the face; beyond 30 m none. */
export const LIP_MIRROR = { dist: [0, 2, 5, 10, 15, 20, 25], rise: [6.39, 6.7, 6.7, 5.89, 5.81, 3.93, -0.65] } as const;
export const LINE_TOP_MARGIN_MIRROR = 0.8;
/** The highest solid top grabbed at `dist` m (an upper bound: the largest measured at this distance or beyond). */
export function lipReachMirror(dist: number): number {
  if (dist >= 30) return -Infinity;
  const L = LIP_MIRROR;
  let m = -Infinity;
  for (let k = L.dist.length - 1; k >= 0; k--) {
    m = Math.max(m, L.rise[k]);
    if (L.dist[k] <= dist) break;
  }
  return m;
}
/** The safety factor on the table for the closure (the lead: × 1.05). */
export const AIR_SAFETY = 1.05;
/** airReach(runUp, rise, onto, 'max'): the next LARGER run-up and the next LOWER rise; rise above 4 → 0; below −4
 *  the last segment's slope extrapolated. */
export function airReachMax(runUp: number, rise: number, onto: 'solid' | 'terrain'): number {
  const A = AIR_MIRROR;
  const tbl = onto === 'solid' ? A.maxSolid : A.maxTerrain;
  if (rise > A.rise[A.rise.length - 1] + 1e-9) return 0;
  let i = A.runUp.findIndex((r) => r >= Math.max(0, runUp) - 1e-9);
  if (i < 0) i = A.runUp.length - 1;
  const row = tbl[i];
  if (rise < A.rise[0] - 1e-9) return row[0] + ((row[0] - row[1]) / (A.rise[1] - A.rise[0])) * (A.rise[0] - rise);
  let j = 0;
  for (let k = 0; k < A.rise.length; k++) if (A.rise[k] <= rise + 1e-9) j = k;
  return row[j];
}

/**
 * Containment with the real motor's reach, per arena but the last: flood from the arena's pad over the level with every
 * solid as it stands (seal stand-ins closed, rocks, tors, logs, climbable tree trunks as perches), moves = any chain to a
 * cell ≤ CONTAIN.reachH m away whose top is ≤ CONTAIN.cap m above the launch surface (nothing higher on the way), climbing
 * a climbable solid from beside it, swimming (surface as floor, ≤ 0.6 m up a cell, out onto a bank ≤ 1.2 m). `crossed`
 * when it reaches a cell of a higher shelf than the arena's (off the path floor beyond the seal). `margin`: the rule's
 * number — the least (top of a cell beyond the line − a reached standable within CONTAIN.near m of it).
 */
/** The motor's air reach for a launch with any run-up (m, 'max'): the largest over the table's run-up rows — the run-up
 *  is direction-free (sprint speed survives a 90° turn) and the table is not monotone in it. */
export function airReachAny(rise: number, onto: 'solid' | 'terrain'): number {
  return Math.max(...AIR_MIRROR.runUp.map((ru) => airReachMax(ru, rise, onto)));
}

// ---------------------------------------------------------------------------------- the reach kits, per leg (Phase)
/** MIRROR of MOTOR_REACH.airPhase (src/mechanics/shared/motorReach.ts on main @ 2f60e24, movement a5df12c): the
 *  largest edge-to-edge gap (m) crossed with the Phase ability's two air steps, full-sprint run-up, by rise. */
export const AIR_PHASE_MIRROR = {
  rise: [-4, -2, -1, 0, 1, 2, 3, 3.5, 4],
  maxSolid: [37.91, 36.45, 35.82, 34.99, 34.78, 33.95, 32.9, 32.28, 31.06],
  maxTerrain: [36.84, 35.8, 34.95, 34.14, 33.19, 31.45, 26.38, 25.77, 0],
} as const;
export const AIR_REACH_PHASE_MAX_MIRROR = 37.91;
/** MIRROR of MOTOR_REACH.lipPhase's launch-0 row (the same file): the highest solid top grabbed WITH Phase, m over the
 *  launch, by the distance to the face; none at 40 m. (The rows for launches above the foot are this row + the launch
 *  — height comes from the launch; the rows below the foot add the climb to the foot's own ground, which the flood
 *  reaches as its own launch cell.) */
export const LIP_PHASE_MIRROR = { dist: [0, 5, 10, 15, 20, 25, 30, 35], rise: [5.24, 6.69, 6.69, 6.11, 6.57, 5.05, 5.24, 5.24] } as const;
/** The first leg the player has Phase in (the Hollow Ronin's bell, A3, grants it; A3's court belongs to leg 3, so its
 *  seal is judged without). */
export const PHASE_LEG: LegId = 4;
/** airReachPhase(rise, onto, 'max'): the next LOWER rise, and never less than any harder entry; rise above 4 → 0;
 *  below −4 the first segment's slope extrapolated. */
export function airReachPhaseMax(rise: number, onto: 'solid' | 'terrain'): number {
  const A = AIR_PHASE_MIRROR;
  const t = onto === 'solid' ? A.maxSolid : A.maxTerrain;
  const R = A.rise;
  if (rise > R[R.length - 1] + 1e-9) return 0;
  if (rise < R[0] - 1e-9) return t[0] + ((t[0] - t[1]) / (R[1] - R[0])) * (R[0] - rise);
  let j = 0;
  for (let k = 0; k < R.length; k++) if (R[k] <= rise + 1e-9) j = k;
  let v: number = t[j];
  for (let k = j; k < t.length; k++) v = Math.max(v, t[k]);
  return v;
}
/** The highest solid top grabbed WITH Phase at `dist` m (an upper bound: the largest at this distance or beyond). */
export function lipReachPhaseMirror(dist: number): number {
  if (dist >= 40) return -Infinity;
  const L = LIP_PHASE_MIRROR;
  let m = -Infinity;
  for (let k = L.dist.length - 1; k >= 0; k--) {
    m = Math.max(m, L.rise[k]);
    if (L.dist[k] <= dist) break;
  }
  return m;
}
/** safeRise with Phase: the least rise no jump — with or without the air steps — makes over `gap`, with AIR_MARGIN. */
export function safeRisePhase(gap: number, onto: 'solid' | 'terrain' = 'terrain'): number {
  const A = AIR_MIRROR;
  const tbl = onto === 'solid' ? A.maxSolid : A.maxTerrain;
  const row = A.rise.map((h, k) => Math.max(...tbl.map((rw) => rw[k]), airReachPhaseMax(h, onto)));
  let rho = 4.2;
  for (let k = A.rise.length - 1; k >= 0; k--) {
    if (row[k] * AIR_SAFETY + AIR_MARGIN <= gap) rho = A.rise[k];
    else break;
  }
  return rho;
}
/** The player's reach for one hard line: the motor's air and lip tables, with Phase or without. Every containment pass
 *  (the reach flood, the air caps, the rims) judges a line with the kit of the leg its arena belongs to. */
export interface ReachKit {
  name: 'base' | 'phase';
  /** the largest air gap (m), the search radius */
  airMax: number;
  /** the farthest a lip is grabbed (m) */
  lipMax: number;
  airAny(rise: number, onto: 'solid' | 'terrain'): number;
  lip(dist: number): number;
  safeRise(gap: number, onto?: 'solid' | 'terrain'): number;
}
export const KIT_BASE: ReachKit = { name: 'base', airMax: AIR_REACH_MAX_MIRROR, lipMax: 30, airAny: airReachAny, lip: lipReachMirror, safeRise };
export const KIT_PHASE: ReachKit = {
  name: 'phase',
  airMax: Math.max(AIR_REACH_MAX_MIRROR, AIR_REACH_PHASE_MAX_MIRROR),
  lipMax: 40,
  airAny: (rise, onto) => Math.max(airReachAny(rise, onto), airReachPhaseMax(rise, onto)),
  lip: (d) => Math.max(lipReachMirror(d), lipReachPhaseMirror(d)),
  safeRise: safeRisePhase,
};
export function kitForLeg(leg: LegId): ReachKit {
  return leg >= PHASE_LEG ? KIT_PHASE : KIT_BASE;
}
/** The kit a boss arena's line is judged with: its pad's leg. */
export function arenaKit(layout: AscentLayout, stop: { pad?: Rect | null }): ReachKit {
  const p = stop.pad;
  if (!p) return KIT_BASE;
  return kitForLeg(legOfZ(ascentLegs(layout), (p.z0 + p.z1) / 2));
}
/** The arena groups (shelf indexes) whose lines are judged with Phase. */
export function phaseGroups(info: ReliefInfo): number[] {
  const L = info.layout;
  const out: number[] = [];
  for (const st of L.stops)
    if (st.boss && st.pad && arenaKit(L, st) === KIT_PHASE) {
      const ga = info.shelfIndex((st.pad.x0 + st.pad.x1) / 2, (st.pad.z0 + st.pad.z1) / 2);
      if (info.arenaGroups.includes(ga)) out.push(ga);
    }
  return out;
}

export function containmentReport(level: Level, layout: AscentLayout, info: ReliefInfo, opts: { kitFor?: (arenaId: string) => ReachKit | undefined; walls?: WallsCheck[]; /** test only: pairs without the flight test */ noFlightTest?: boolean } = {}): ContainmentResult[] {
  const t = level.terrain;
  const C = t.cols;
  const R = t.rows;
  const n = C * R;
  const cs = t.cellSize;
  const hf = new Heightfield(t);
  const g = new Float64Array(t.heights);
  const stand = new Uint8Array(n);
  const climb = new Uint8Array(n);
  const kind = new Uint8Array(n); // 0 terrain, 1 rock / solid, 2 tree perch, 3 seal
  const water = new Float64Array(n).fill(NaN);
  const rivers = level.rivers.map((r) => new RiverIndex(r));
  const vx = (i: number) => t.originX + (i % C) * cs;
  const vz = (i: number) => t.originZ + Math.floor(i / C) * cs;
  for (let i = 0; i < n; i++) {
    const x = vx(i);
    const z = vz(i);
    // (STANDABLE = within the motor's walkable limit — core's MAX_WALK_SLOPE_DEG, the slope physics grounds a body on;
    // steeper terrain is a FACE: slid down, one way, to a lower cell, never stood on or launched from)
    if (hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG) stand[i] = 1;
    for (const ri of rivers) {
      const s = ri.surfaceAt(x, z);
      if (s !== null && s - g[i] > 0.8) water[i] = s;
    }
  }
  // solids: every vertex under a solid takes its top (a solid thinner than a cell takes its nearest vertex row)
  for (const s of level.solids) {
    const b = s.box;
    if (b.max.y - b.min.y < 0.3) continue;
    if (s.tag === 'trunk' && !s.climbable) continue; // a trunk you cannot climb is an obstacle, not a launch point
    // EVERY TOP IS A LANDING (`standableTop`, shared with the structures coder's closure: the motor supports a body on
    // any top within its radius — the lead a8a714e5). A stem (both sides < 0.6 m: a torii post, a lantern pole) stands
    // in the grid like any solid, except on a path's floor, where a 2 m cell would close the road it stands beside.
    const stem = b.max.x - b.min.x < 0.599 && b.max.z - b.min.z < 0.599;
    const thin = !standableTop(b);
    const cx = (b.min.x + b.max.x) / 2;
    const cz = (b.min.z + b.max.z) / 2;
    const hx = Math.max((b.max.x - b.min.x) / 2, cs / 2 + 0.01);
    const hz = Math.max((b.max.z - b.min.z) / 2, cs / 2 + 0.01);
    const c0 = Math.max(0, Math.ceil((cx - hx - t.originX) / cs));
    const c1 = Math.min(C - 1, Math.floor((cx + hx - t.originX) / cs));
    const r0 = Math.max(0, Math.ceil((cz - hz - t.originZ) / cs));
    const r1 = Math.min(R - 1, Math.floor((cz + hz - t.originZ) / cs));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const i = r * C + c;
        if (stem && !s.climbable && info.pathD[i] <= PATH_SHOULDER + 0.2) continue;
        if (b.max.y <= g[i] - 0.05 && !Number.isNaN(water[i]) === false) continue;
        if (b.max.y > g[i]) {
          g[i] = b.max.y;
          stand[i] = thin ? 0 : 1;
          climb[i] = s.climbable ? 1 : 0;
          kind[i] = s.tag === 'trunk' ? 2 : s.tag === 'seal' ? 3 : 1;
          water[i] = NaN;
        }
      }
  }
  const pathFloor = (i: number) => info.pathD[i] <= PATH_SHOULDER + 0.2;
  // deep-water HAZARD zones: entering one costs a pip and respawns the player on safe ground — never a way on
  const hazard = new Uint8Array(n);
  for (const zn of level.zones) {
    if (zn.kind !== 'deepWater') continue;
    const zb = zn.box;
    for (let r = Math.max(0, Math.ceil((zb.min.z - t.originZ) / cs)); r <= Math.min(R - 1, Math.floor((zb.max.z - t.originZ) / cs)); r++)
      for (let c = Math.max(0, Math.ceil((zb.min.x - t.originX) / cs)); c <= Math.min(C - 1, Math.floor((zb.max.x - t.originX) / cs)); c++) hazard[r * C + c] = 1;
  }
  const arenas = layout.stops.filter((s) => s.boss);
  const out: ContainmentResult[] = [];
  const RC = Math.ceil(CONTAIN.dropH / cs);
  const disk: [number, number, number][] = [];
  for (let dr = -RC; dr <= RC; dr++) for (let dc = -RC; dc <= RC; dc++) if ((dr || dc) && Math.hypot(dr, dc) * cs <= CONTAIN.dropH) disk.push([dr, dc, Math.hypot(dr, dc) * cs]);
  const NC = Math.ceil(CONTAIN.near / cs);
  const near: [number, number][] = [];
  for (let dr = -NC; dr <= NC; dr++) for (let dc = -NC; dc <= NC; dc++) if (Math.hypot(dr, dc) * cs <= CONTAIN.near) near.push([dr, dc]);
  const lr = layoutRiver(layout);
  const fallFeet = [...lr.fallAfter].filter((k) => k + 1 < lr.points.length).map((k) => lr.points[k + 1]);
  // THE AIR QUESTION: from every reached standable cell S (dry, no hazard) within AIR_REACH_MAX + 2 m of the far side,
  // every landing T beyond the line (standable terrain, or a solid's top) within that radius: is the gap inside the
  // motor's air reach for S's run-up (straight level walkable ground behind S, away from T, ≤ 14 m) and the rise?
  // (one cell further than the reach: the gap is measured as the distance less a cell)
  // (the kit — with Phase or without — is the line's: set before each flood)
  let K: ReachKit = KIT_BASE;
  let airDisk: [number, number, number][] = [];
  const setKit = (k: ReachKit) => {
    K = k;
    const AIR_RAD = K.airMax + 2 + cs * Math.SQRT2;
    const AR = Math.ceil(AIR_RAD / cs);
    airDisk = [];
    for (let dr = -AR; dr <= AR; dr++) for (let dc = -AR; dc <= AR; dc++) if ((dr || dc) && Math.hypot(dr, dc) * cs <= AIR_RAD) airDisk.push([dr, dc, Math.hypot(dr, dc) * cs]);
  };
  setKit(KIT_BASE);
  const runUpAt = (i: number, ux: number, uz: number): number => {
    const x0 = vx(i);
    const z0 = vz(i);
    let d = 0;
    for (let s1 = 1; s1 <= 14; s1++) {
      const c = Math.round((x0 - ux * s1 - t.originX) / cs);
      const r = Math.round((z0 - uz * s1 - t.originZ) / cs);
      if (c < 0 || r < 0 || c >= C || r >= R) break;
      const j = r * C + c;
      if (!stand[j] || hazard[j] || !Number.isNaN(water[j]) || Math.abs(g[j] - g[i]) > 0.5) break;
      d = s1;
    }
    return d;
  };
  // THE FLIGHT BETWEEN (the lead 0885d5c6: the motor disproved A1's parapet → stair-step pair 0 / 10 — the escarpment
  // stands between): a pair counts only if nothing on the straight line between its two cells stands more than 3.5 m
  // over the higher end (the air edges' own rule: the late double jump and dash buy airtime, not height)
  const flightClear = (i: number, j: number, hi: number): boolean => {
    if (opts.noFlightTest) return true;
    const c0 = i % C;
    const r0 = (i - c0) / C;
    const c1 = j % C;
    const r1 = (j - c1) / C;
    const steps = Math.max(Math.abs(r1 - r0), Math.abs(c1 - c0));
    const top = hi + 3.5;
    for (let u = 1; u < steps; u++) {
      const k = Math.round(r0 + ((r1 - r0) * u) / steps) * C + Math.round(c0 + ((c1 - c0) * u) / steps);
      if (g[k] > top) return false;
    }
    return true;
  };
  const cellAt = (x: number, z: number) => clamp(Math.round((z - t.originZ) / cs), 0, R - 1) * C + clamp(Math.round((x - t.originX) / cs), 0, C - 1);
  const airPair = (reached: Uint8Array, beyond: (i: number) => boolean, arenaId = ''): AirPair | null => {
    const far = new Uint8Array(n);
    let any = false;
    for (let i = 0; i < n; i++)
      if (beyond(i) && stand[i] && Number.isNaN(water[i]) && !hazard[i]) {
        far[i] = 1;
        any = true;
      }
    // (and the solids beyond the line the air rule protects — the Empress pavilion's top from A2's low side — edge to
    // edge: the launch cell's far edge to the solid's nearest point)
    const solidsHere = lineSolids(layout).filter((so) => so.arena === arenaId);
    let bestS: AirPair | null = null;
    for (const so of solidsHere)
      for (let i = 0; i < n; i++) {
        if (!reached[i] || !stand[i] || hazard[i] || !Number.isNaN(water[i])) continue;
        const x = vx(i);
        const z = vz(i);
        const R0 = so.rect;
        const ddx = Math.max(R0.x0 - x, 0, x - R0.x1);
        const ddz = Math.max(R0.z0 - z, 0, z - R0.z1);
        const dd = Math.hypot(ddx, ddz);
        if (dd > K.airMax + 4 || dd === 0) continue;
        const gap = Math.max(0, dd - (cs / 2) * ((ddx + ddz) / dd));
        const rise = so.top - g[i];
        if (rise > 4 + 1e-9) continue;
        const reach = K.airAny(rise, 'solid') * AIR_SAFETY;
        if (reach <= 0) continue;
        const hSlack = reach - gap;
        if (!bestS || hSlack > bestS.hSlack) {
          const tx = clamp(x, R0.x0, R0.x1);
          const tz = clamp(z, R0.z0, R0.z1);
          if (!flightClear(i, cellAt(tx, tz), Math.max(g[i], so.top))) continue;
          bestS = { leak: hSlack > 0, S: [x, +g[i].toFixed(2), z], T: [tx, +so.top.toFixed(2), tz], runUp: 14, onto: 'solid', gap: +gap.toFixed(2), reach: +reach.toFixed(2), hSlack: +hSlack.toFixed(2), riseSlack: +(4 - rise).toFixed(2) };
        }
      }
    if (!any) return bestS;
    // (distance to the far side, to skip launch cells out of every reach)
    const dFar = new Float32Array(n).fill(1e6);
    for (let i = 0; i < n; i++) if (far[i]) dFar[i] = 0;
    for (let pass = 0; pass < 2; pass++)
      for (let k = 0; k < n; k++) {
        const i = pass === 0 ? k : n - 1 - k;
        const c = i % C;
        const sg = pass === 0 ? -1 : 1;
        if ((sg < 0 ? c > 0 : c < C - 1) && dFar[i + sg] + cs < dFar[i]) dFar[i] = dFar[i + sg] + cs;
        const j = i + sg * C;
        if (j >= 0 && j < n && dFar[j] + cs < dFar[i]) dFar[i] = dFar[j] + cs;
      }
    let best: AirPair | null = null;
    for (let i = 0; i < n; i++) {
      if (!reached[i] || far[i] || !stand[i] || hazard[i] || !Number.isNaN(water[i]) || dFar[i] > K.airMax + 2) continue;
      const c = i % C;
      const r = (i - c) / C;
      for (const [dr, dc, d] of airDisk) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
        const j = rr * C + cc;
        if (!far[j]) continue;
        const rise = g[j] - g[i];
        const onto = kind[j] === 0 ? 'terrain' : 'solid';
        if (rise > (onto === 'terrain' ? 4 : 4) + 1e-9) continue;
        // (RUN-UP IS DIRECTION-FREE: the motor keeps sprint speed through a 90° turn — every launch gets the largest
        // reach over the table's run-up rows; `runUp` reports the straight run-up toward T for the record)
        const ru = runUpAt(i, (dc * cs) / d, (dr * cs) / d);
        const reach = K.airAny(rise, onto) * AIR_SAFETY;
        if (reach <= 0) continue;
        const gap = edgeGap(dr, dc, cs);
        const hSlack = reach - gap;
        if (best && hSlack <= best.hSlack) continue;
        // (the flight must clear what lies between: nothing higher than 3.5 m over the higher end — the late double
        // jump and dash buy airtime, not height — a seal, a wall, a face in the way blocks it)
        const top = Math.max(g[i], g[j]) + 3.5;
        let blocked = false;
        for (let u = 1; u < d / 1 && !blocked; u++) {
          const f = u / d;
          const k2 = Math.round(r + dr * f) * C + Math.round(c + dc * f);
          if (g[k2] > top) blocked = true;
        }
        if (blocked) continue;
        if (!best || hSlack > best.hSlack) best = { leak: hSlack > 0, S: [vx(i), +g[i].toFixed(2), vz(i)], T: [vx(j), +g[j].toFixed(2), vz(j)], runUp: ru, onto, gap: +gap.toFixed(2), reach: +reach.toFixed(2), hSlack: +hSlack.toFixed(2), riseSlack: +((onto === 'terrain' ? 3.5 : 4) - rise).toFixed(2) };
      }
    }
    return bestS && (!best || bestS.hSlack > best.hSlack) ? bestS : best;
  };
  // THE LIP RULE: every reached standable S on the low side within 30 m of a solid top T beyond the line (or of any
  // seal's top): T.y − S.y > K.lip(gap) + LINE_TOP_MARGIN_MIRROR
  // (its own seal only: a seal behind the player — an earlier line's, seen from above — closes nothing here)
  const sealOf = new Map<string, Box3>();
  for (const sb of sealBoxes(layout, info)) sealOf.set(sb.arena, sb.box);
  const lipPair = (reached: Uint8Array, beyond: (i: number) => boolean, seal: Box3 | null): ContainmentResult['lip'] => {
    let best: ContainmentResult['lip'] = null;
    const tops: number[] = [];
    const inSeal = (i: number) => !!seal && vx(i) >= seal.min.x - cs && vx(i) <= seal.max.x + cs && vz(i) >= seal.min.z - cs && vz(i) <= seal.max.z + cs;
    for (let i = 0; i < n; i++) if ((kind[i] === 3 && inSeal(i)) || (kind[i] !== 0 && kind[i] !== 3 && beyond(i))) tops.push(i);
    if (!tops.length) return null;
    const LR = Math.ceil(K.lipMax / cs);
    const isTop = new Uint8Array(n);
    for (const j of tops) isTop[j] = 1;
    for (let i = 0; i < n; i++) {
      if (!reached[i] || isTop[i] || !stand[i] || beyond(i) || !Number.isNaN(water[i])) continue;
      const c = i % C;
      const r = (i - c) / C;
      for (let dr = -LR; dr <= LR; dr++)
        for (let dc = -LR; dc <= LR; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
          const j = rr * C + cc;
          if (!isTop[j]) continue;
          const gap = edgeGap(dr, dc, cs);
          const need = K.lip(gap);
          if (need === -Infinity) continue;
          const slack = g[j] - g[i] - (need + LINE_TOP_MARGIN_MIRROR);
          if (best && slack >= best.slack) continue;
          if (!flightClear(i, j, Math.max(g[i], g[j]))) continue;
          if (!best || slack < best.slack) best = { S: [vx(i), +g[i].toFixed(2), vz(i)], T: [vx(j), +g[j].toFixed(2), vz(j)], gap: +gap.toFixed(2), slack: +slack.toFixed(2), seal: kind[j] === 3 };
        }
    }
    return best;
  };
  const floodFrom = (id: string, isStart: (x: number, z: number, i: number) => boolean, beyond: (i: number) => boolean, ga: number | null): ContainmentResult => {
    const seen = new Uint8Array(n);
    const parent = new Int32Array(n).fill(-1);
    const q: number[] = [];
    for (let i = 0; i < n; i++) {
      if (isStart(vx(i), vz(i), i)) {
        seen[i] = 1;
        q.push(i);
      }
    }
    let crossAt: [number, number] | null = null;
    let trail = '';
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      // (a crossing is a STAND beyond the line — a standable cell or the water; a face slid onto is no stand: the slide
      // goes on down, one way, and the cell it ends on is judged)
      if (!crossAt && beyond(i) && !pathFloor(i) && (stand[i] === 1 || !Number.isNaN(water[i]))) {
        crossAt = [vx(i), vz(i)];
        const tr: string[] = [];
        for (let u = i, m = 0; u >= 0 && m < 16; u = parent[u], m++) tr.push(`(${vx(u)},${vz(u)} ${g[u].toFixed(1)}${['', ' rock', ' perch', ' seal'][kind[u]]}${Number.isNaN(water[u]) ? '' : ' w'})`);
        trail = tr.reverse().join(' → ');
      }
      const c = i % C;
      const r = (i - c) / C;
      const wi = !Number.isNaN(water[i]);
      if (wi) {
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]]) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
          const j = rr * C + cc;
          if (seen[j] || hazard[j]) continue;
          // (swimming is a way to travel: water to water up ≤ 0.6 m, out onto a bank ≤ the swim-exit rise, 1.6 m)
          const ok = !Number.isNaN(water[j]) ? water[j] - water[i] <= 0.6 : (stand[j] && g[j] - water[i] <= 1.6) || climb[j];
          if (ok) {
            seen[j] = 1;
            parent[j] = i;
            q.push(j);
          }
        }
        continue;
      }
      if (!stand[i]) {
        // a steep cell: you slide down to a lower neighbour
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
          const j = rr * C + cc;
          if (!seen[j] && !hazard[j] && g[j] <= g[i]) {
            seen[j] = 1;
            parent[j] = i;
            q.push(j);
          }
        }
        continue;
      }
      const top = g[i] + CONTAIN.cap;
      for (const [dr, dc, dist] of disk) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
        const j = rr * C + cc;
        if (seen[j] || hazard[j]) continue;
        const near1 = Math.abs(dr) <= 1 && Math.abs(dc) <= 1;
        const hj = Number.isNaN(water[j]) ? g[j] : water[j];
        // the reach by distance: ≤ cap higher within reachH, ≤ levelRise higher within levelH, lower within dropH
        const lim = dist <= CONTAIN.reachH ? top : dist <= CONTAIN.levelH ? g[i] + CONTAIN.levelRise : g[i];
        if (!(hj <= lim || (near1 && climb[j]))) continue;
        // (onto bare TERRAIN the motor lands < 4 m up — its measured air table: "never at + 4 m"; the 7.5 m budget is
        // a solid's edge, grabbed — so a hop up a hillside from ledge to ledge tops out under 4 m)
        if (kind[j] === 0 && Number.isNaN(water[j]) && hj - g[i] >= 4 && !(near1 && climb[j])) continue;
        if (!stand[j] && Number.isNaN(water[j]) && hj > g[i]) continue; // a steep face above you is no landing
        // nothing higher than the chain's top on the way
        // (3 samples per cell along the line, each the highest of the 4 vertices round it: no corner-cutting past a
        // one-cell rim or a cut wall's corner)
        const steps = Math.max(Math.abs(dr), Math.abs(dc)) * 3;
        let clear = true;
        for (let m = 1; m < steps && clear; m++) {
          const fr = r + (dr * m) / steps;
          const fc = c + (dc * m) / steps;
          // the ground there as the body meets it: bilinear between the four vertices (a one-vertex rim is a knife edge
          // whose flanks an arc passes over — the max of the four would hide that)
          const r0 = Math.max(0, Math.min(R - 2, Math.floor(fr)));
          const c0 = Math.max(0, Math.min(C - 2, Math.floor(fc)));
          const tr = fr - r0;
          const tc2 = fc - c0;
          const k00 = r0 * C + c0;
          const hb = (g[k00] * (1 - tc2) + g[k00 + 1] * tc2) * (1 - tr) + (g[k00 + C] * (1 - tc2) + g[k00 + C + 1] * tc2) * tr;
          if (hb > top) clear = false;
        }
        if (!clear) continue;
        seen[j] = 1;
        parent[j] = i;
        q.push(j);
      }
      // AIR EDGES (the motor's long jumps, chained: a landing that only launches the next jump counts) — from every
      // reached standable dry cell, any landing within K.airAny(rise, onto) × 1.05 (gap = distance less a cell),
      // ≤ 4 m up, whose straight flight clears everything between by the higher end + 3.5 m; a deep-water hazard is
      // no landing (the player is returned)
      if (hazard[i]) continue;
      for (const [dr, dc, d] of airDisk) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
        const j = rr * C + cc;
        if (seen[j] || hazard[j]) continue;
        const wj = !Number.isNaN(water[j]);
        if (!wj && !stand[j]) continue;
        const hj = wj ? water[j] : g[j];
        const rise = hj - g[i];
        if (rise > 4) continue;
        const reach = K.airAny(rise, kind[j] === 0 || wj ? 'terrain' : 'solid') * AIR_SAFETY;
        if (edgeGap(dr, dc, cs) > reach) continue;
        const ftop = Math.max(g[i], hj) + 3.5;
        let fclear = true;
        for (let u = 1; u < d && fclear; u++) {
          const f = u / d;
          if (g[Math.round(r + dr * f) * C + Math.round(c + dc * f)] > ftop) fclear = false;
        }
        if (!fclear) continue;
        seen[j] = 1;
        parent[j] = i;
        q.push(j);
      }
    }
    let margin = Infinity;
    let lineAt: [number, number] = [0, 0];
    let lowAt: [number, number] = [0, 0];
    let lowKind = 'terrain';
    if (ga !== null) {
    // the rule's margin: beyond-line cells (off the path floor) vs reached standables of the low side within 12 m
    for (let i = 0; i < n; i++) {
      if (!beyond(i) || pathFloor(i)) continue;
      const c = i % C;
      const r = (i - c) / C;
      // only LINE cells: a beyond cell with a low-side 4-neighbour (the step's top edge)
      let onLine = false;
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr >= 0 && rr < R && cc >= 0 && cc < C && !beyond(rr * C + cc) && info.shelfIndex(vx(rr * C + cc), vz(rr * C + cc)) <= ga) onLine = true;
      }
      if (!onLine) continue;
      for (const [dr, dc] of near) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
        const j = rr * C + cc;
        if (!seen[j] || beyond(j) || !stand[j] || !Number.isNaN(water[j])) continue;
        const m = (Number.isNaN(water[i]) ? g[i] : water[i]) - g[j]; // a river on the line: its surface is the top
        if (m < margin) {
          margin = m;
          lineAt = [vx(i), vz(i)];
          lowAt = [vx(j), vz(j)];
          lowKind = ['terrain', 'rock', 'tree perch', 'seal'][kind[j]];
        }
      }
    }
    }
    return { arena: id, kit: K.name, crossed: !!crossAt, crossAt, trail, margin, lineAt, lowAt, lowKind, reached: q.length, mask: seen, air: airPair(seen, beyond, id), lip: lipPair(seen, beyond, sealOf.get(id) ?? null) };
    };
  for (const A of arenas.slice(0, -1)) {
    const p = A.pad!;
    const ga = info.shelfIndex((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2);
    // beyond the line: a higher shelf's ground AT that shelf's height (a river gorge carved through it is not)
    // (the flood also STARTS in the water below every fall on this side of the line: the Opus re-review's B1 / B2 climbed
    // the falls from their pools)
    const feet = fallFeet.filter((f) => info.shelfIndex(f.x, f.z) <= ga);
    // (pool cells only: under the foot's surface, never the face or the lip above it)
    // (the start is the pad's FLOOR: a pad cell under a solid's top — a pavilion's roof, a hall's — is no start; the flood
    // reaches it, or not, from the floor)
    const start = (x: number, z: number, i: number) => (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && g[i] <= A.y + 0.5) || feet.some((f) => Math.hypot(x - f.x, z - f.z) <= 4 && g[i] <= f.y);
    setKit(opts.kitFor?.(A.id) ?? arenaKit(layout, A));
    out.push(floodFrom(A.id, start, (i) => info.shelfIndex(vx(i), vz(i)) > ga && (g[i] >= info.shelf(vx(i), vz(i)) - 2 || !!info.graded?.[i]), ga));
  }
  // THE TIGHT VALLEY (1A): from the spawn, nothing behind the gate and nothing up on the walls is reached
  // LEG 3's SLOT GORGE (the required route — the lead: the ravine the only way on): from the low side (the top switchback's
  // bench and the slot's entry deck) nothing reaches the bowl (the far deck, the terrace, the court); the far deck is the
  // seal's far side (the slot's wall-run chain is its only crossing)
  setKit(KIT_BASE);
  if (layout.paths.some((p0) => p0.id === 'far-deck')) {
    const B0 = slotBowl();
    out.push(floodFrom('slot', (x, z, i) => x >= 12 && x <= 60 && z >= 424 && z <= 431 && g[i] <= LEG3_SLOT.deck.y + 0.5, (i) => {
      const x = vx(i);
      const z = vz(i);
      return x >= B0.x0 && x <= B0.x1 && z >= B0.z0 && z <= B0.z1;
    }, null));
  }
  // LEG 4's SLOT GORGE (the required route, judged WITH Phase — the player has it on leg 4): from the forecourt (and so
  // the garden, the gorge stair, the entry deck, the pit, the bay and the way back) nothing reaches the temple hill's
  // tops (the court, its annex, the far deck and its walk); the gorge's wall-run chain is the only crossing
  if (layout.paths.some((p0) => p0.id === 'gorge-far')) {
    const J = LEG4_JOURNEY;
    const G = J.gorge;
    const fc = J.forecourt.pad;
    const tops = [J.a4.pad, ...J.a4.annex, G.far, G.farExt, { x0: J.a4.pad.x1, x1: G.farExt.x1, z0: G.far.z0, z1: G.farExt.z1 }];
    setKit(KIT_PHASE);
    out.push(floodFrom('slot4', (x, z, i) => x >= fc.x0 && x <= fc.x1 && z >= fc.z0 && z <= fc.z1 && g[i] <= J.forecourt.y + 0.5, (i) => {
      const x = vx(i);
      const z = vz(i);
      return tops.some((t) => x >= t.x0 && x <= t.x1 && z >= t.z0 && z <= t.z1) && g[i] >= J.Y - 0.5;
    }, null));
    // THE MOUNTAIN BEHIND THE HALL (the lead b505901c): from the court, its annex, the far deck and its walk and the strips
    // behind them, with Phase, nothing reaches the summit — a player up the mountain is out of the level
    // (and the valley head's new rock — variant B: the west head, the east ward's head — the same rule: nobody up it)
    const vhRock = new Set(info.valleyHead?.edited ?? []);
    if (TEMPLE_SUMMIT_ON.on)
      out.push(floodFrom('summit', (x, z, i) => {
        // (the starts: the court, annex, far deck, walk and strips; and the ground at the shoulders' feet — beside each end
        // and north of the hill's west flank, within 8 m of the summit and under the court's level)
        const T = TEMPLE_SUMMIT.summit;
        const foot = !inTempleSummit(x, z) && x >= T.x0 - 8 && x <= T.x1 + 8 && z >= 852 && z <= T.z1 && g[i] <= J.Y - 2;
        return ((tops.some((t) => x >= t.x0 && x <= t.x1 && z >= t.z0 && z <= t.z1) || inSummitStrip(x, z)) && g[i] <= J.Y + 0.5) || foot;
      }, (i) => (inTempleSummit(vx(i), vz(i)) || vhRock.has(i)) && g[i] >= J.Y + 1, null));
    setKit(KIT_BASE);
  }
  const tv = info.tight;
  if (tv) {
    const sp = layout.stops.find((s0) => s0.kind === 'spawn')!.pad!;
    out.push(floodFrom('valley', (x, z) => x >= sp.x0 && x <= sp.x1 && z >= sp.z0 && z <= sp.z1, (i) => {
      const x = vx(i);
      const z = vz(i);
      if (z < tv.gateZ - 1.5) return true; // behind the gate (anywhere across the level: the river's gorge too)
      // (the Bandit King's fort's own walls and towers are the arena's, not the valley's: their tops are no wall of it)
      const FB = FORT_BLUFF.terrace;
      if (kind[i] !== 0 && x >= FB.x0 - 12 && x <= FB.x1 + 12 && z >= FB.z0 - 12 && z <= FB.z1 + 12) return false;
      if (z >= tv.gateZ - 1.5 && z <= tv.revealZ - 10 && !tv.onFloor(x, z) && Math.abs(x - tv.cx(z)) < tv.width(z) / 2 + 30 && g[i] > info.shelf(tv.cx(z), z) + 6) return true; // up on a wall
      return false;
    }, null));
  }
  // THE WARD CHECK ("nothing leaves with gate + wards solid" — the structures coder's integration): for each entry, its
  // gate, ward and exit-seal boxes stand in the grid as WALLS (each box widened by 1 m so a 0.4 m slab covers a vertex
  // row; raised to its top, unstandable — the flood's own step and flight clearance then cannot pass or overfly them);
  // the flood starts on the arena's pad (its annex too) and must reach nothing outside the walls' bounding rect
  for (const W of opts.walls ?? []) {
    const st = layout.stops.find((q) => q.id === W.arena);
    if (!st?.pad || !W.boxes.length) continue;
    const g0 = g.slice();
    const s0 = stand.slice();
    const k0 = kind.slice();
    const c0 = climb.slice();
    // (inside = the walls' bounding rect and the arena's pad and annex: an arena walled by its own hall — A4 — passes its
    // gate alone)
    // (default inside: the courtyard of the fort over this arena's pad — the structures coder: A2's annex strip north of
    // her pavilion lies outside her walled court; else the pad and annex)
    const P0 = st.pad;
    const court = level.forts.find((f) => f.courtyard.min.x < P0.x1 && f.courtyard.max.x > P0.x0 && f.courtyard.min.z < P0.z1 && f.courtyard.max.z > P0.z0)?.courtyard;
    const pads0 = W.inside ? [W.inside] : court ? [{ x0: court.min.x, x1: court.max.x, z0: court.min.z, z1: court.max.z }] : [st.pad, ...(st.annex ?? [])];
    const bx0 = Math.min(...W.boxes.map((b0) => b0.min.x), ...pads0.map((p0) => p0.x0));
    const bx1 = Math.max(...W.boxes.map((b0) => b0.max.x), ...pads0.map((p0) => p0.x1));
    const bz0 = Math.min(...W.boxes.map((b0) => b0.min.z), ...pads0.map((p0) => p0.z0));
    const bz1 = Math.max(...W.boxes.map((b0) => b0.max.z), ...pads0.map((p0) => p0.z1));
    for (const b0 of W.boxes) {
      const ca = Math.max(0, Math.ceil((b0.min.x - 1 - t.originX) / t.cellSize));
      const cb = Math.min(C - 1, Math.floor((b0.max.x + 1 - t.originX) / t.cellSize));
      const ra = Math.max(0, Math.ceil((b0.min.z - 1 - t.originZ) / t.cellSize));
      const rb = Math.min(R - 1, Math.floor((b0.max.z + 1 - t.originZ) / t.cellSize));
      for (let r = ra; r <= rb; r++)
        for (let c = ca; c <= cb; c++) {
          const i = r * C + c;
          g[i] = Math.max(g[i], b0.max.y);
          stand[i] = 0;
          kind[i] = 0;
          climb[i] = 0;
        }
    }
    const pads = pads0;
    setKit(opts.kitFor?.(W.arena) ?? arenaKit(layout, st));
    const res = floodFrom(`${W.arena}-ward`, (x, z, i) => stand[i] === 1 && g[i] <= st.y + 0.5 && pads.some((p0) => x >= p0.x0 && x <= p0.x1 && z >= p0.z0 && z <= p0.z1), (i) => {
      const x = vx(i);
      const z = vz(i);
      return x < bx0 - 1 || x > bx1 + 1 || z < bz0 - 1 || z > bz1 + 1;
    }, null);
    out.push(res);
    g.set(g0);
    stand.set(s0);
    kind.set(k0);
    climb.set(c0);
    setKit(KIT_BASE);
  }
  return out;
}
/** A ward check (`containmentReport`'s `walls`): an arena's gate, wards and shut exit seals as boxes. */
export interface WallsCheck {
  arena: string;
  boxes: Box3[];
  /** where the flood starts and what counts as inside (with the walls' bounding rect); default the courtyard of the fort
   *  over the arena's pad (`Fort.courtyard`), else the arena's pad and annex */
  inside?: Rect;
}

/** One hard line's containment, as the structures coder's order check and the level reviewer read it. */
export interface LineReport {
  line: string;
  leg: number;
  kit: 'base' | 'phase';
  seed: number;
  crossed: boolean;
  crossAt: [number, number] | null;
  trail: string;
  /** line top − the highest reached standable on the low side; null for a line without a seal top (slot, slot4, wards) */
  margin: number | null;
  /** the worst air pair: `slack` > 0 = SAFE (the gap beyond the reach × 1.05, or the rise beyond the landing limit, m);
   *  `leak` = the motor's table says the jump is made */
  air: { slack: number; leak: boolean; rise: number; gap: number; S: [number, number, number]; T: [number, number, number] } | null;
  /** the worst lip pair: `slack` > 0 = SAFE (the top over the best grab at that gap + the margin, m) */
  lip: { slack: number; gap: number; S: [number, number, number]; T: [number, number, number] } | null;
  /** where the margin is measured from: the highest reached standable on the low side */
  low: [number, number] | null;
  /** the real-motor proofs that settle this line's findings (`opts.proofs` matched by line, kind and place): a finding
   *  inside the 0.8 m margin with a proof of 0 crossings is "motor-proven", not re-raised */
  proven: MotorProof[];
}
/** THE REAL-MOTOR PROOFS ON RECORD (read by `lineReport` by default, besides `opts.proofs`): each settles a finding at its
 *  place on its line — with 0 crossings it is "inside the 0.8 margin, motor-proven", no longer raised. */
export const MOTOR_PROOFS: MotorProof[] = [
  // A2's wall post #643 (#638 on seed 2, #644 on 42), top 27.06, 7.30 m under the line top (4, 34.36, 26) on today's
  // layout (review/fort fa5c8a5b), seeds 1, 2, 42: 30 jittered tries (sprint / walk, jump, double jump, dash, wall
  // kick) + 30 standing high jumps with the grab-and-mantle, seal shut: 0 / 60; the feet top out 3.05 m under the line
  // (the structures coder, 2026-12-19)
  { line: 'A2', kind: 'margin', at: [-4, 18], id: 'A2-post643-motor@fa5c8a5b', tries: 60, crossed: 0 },
  // its twin on the journey (#433 / #422 / #424 on seeds 1 / 2 / 3), top 33.06, 6.57 m under the line top (4, 39.63, 240)
  // on seed 1 and 7.38 under (0, 40.44, 244) on seeds 2 and 3: the same two drives, every gate and seal shut, 0 / 60 per
  // seed; the feet top out 2.3 m (seed 1) and 3.1 m (seeds 2, 3) under the line (the structures coder, 2026-12-19)
  { line: 'A2', kind: 'margin', at: [-4, 234], id: 'A2-post-journey-motor@7fd5883+local', tries: 60, crossed: 0 },
];
/** A real-motor proof of a containment finding (the structures coder's or the level reviewer's jittered tries). */
export interface MotorProof {
  line: string;
  kind: 'margin' | 'lip' | 'air';
  /** the finding's low point (margin) or launch S (lip / air), x z — matched within 3 m */
  at: [number, number];
  id: string;
  tries: number;
  crossed: number;
}
/**
 * THE PER-LEG CONTAINMENT REPORT (the lead's item 2, agreed with the structures coder 11:58 UTC): every hard line of the
 * level — each arena's seal line, the slot gorges' required-route lines, the tight valley — and every ward check in
 * `walls`, each judged with its leg's kit; JSON-able, one entry per line, sorted by line. Call it on the ASSEMBLED level
 * with the relief info the build ran on (`RELIEF_OF.get(level)`) and the layout it was built from.
 */
export function lineReport(level: Level, layout: AscentLayout, info: ReliefInfo, seed: number, opts: { walls?: WallsCheck[]; proofs?: MotorProof[] } = {}): LineReport[] {
  const rs = containmentReport(level, layout, info, { walls: opts.walls });
  const legs = ascentLegs(layout);
  const legOfLine = (id: string): number => {
    if (id === 'slot') return legOfZ(legs, LEG3_SLOT.deck.z0);
    if (id === 'slot4' || id === 'summit') return legOfZ(legs, LEG4_JOURNEY.gorge.entry.z0);
    if (id === 'valley') return 1;
    const st = layout.stops.find((q) => q.id === id.replace(/-ward$/, ''));
    return st?.pad ? legOfZ(legs, (st.pad.z0 + st.pad.z1) / 2) : 0;
  };
  return rs
    .map((c): LineReport => ({
      line: c.arena,
      leg: legOfLine(c.arena),
      kit: c.kit ?? 'base',
      seed,
      crossed: c.crossed,
      crossAt: c.crossAt,
      trail: c.trail,
      margin: Number.isFinite(c.margin) && !/^slot|valley|-ward$/.test(c.arena) ? c.margin : null,
      // (a ward check's verdict is its wall-aware flood: the air and lip pairs see no walls, so none is reported)
      air: c.air && !c.arena.endsWith('-ward') ? { slack: Math.max(-c.air.hSlack, -c.air.riseSlack), leak: c.air.leak, rise: c.air.T[1] - c.air.S[1], gap: c.air.gap, S: c.air.S, T: c.air.T } : null,
      lip: c.lip && !c.arena.endsWith('-ward') ? { slack: c.lip.slack, gap: c.lip.gap, S: c.lip.S, T: c.lip.T } : null,
      low: Number.isFinite(c.margin) ? c.lowAt : null,
      proven: [...MOTOR_PROOFS, ...(opts.proofs ?? [])].filter((pf) => {
        if (pf.line !== c.arena) return false;
        const at = pf.kind === 'margin' ? (Number.isFinite(c.margin) ? c.lowAt : null) : pf.kind === 'lip' ? (c.lip ? [c.lip.S[0], c.lip.S[2]] : null) : c.air ? [c.air.S[0], c.air.S[2]] : null;
        return !!at && Math.hypot(at[0] - pf.at[0], at[1] - pf.at[1]) <= 3;
      }),
    }))
    .sort((p, q) => (p.line < q.line ? -1 : p.line > q.line ? 1 : 0));
}
/** One line per report: `A3 leg 3 base seed 2: margin 8.25 · air — · lip slack 2.10 · not crossed`. */
export function lineReportText(r: LineReport): string {
  const air = r.air ? `air slack ${r.air.slack.toFixed(2)} (gap ${r.air.gap.toFixed(1)}, rise ${r.air.rise.toFixed(1)}${r.air.leak ? ', LEAK' : ''})` : 'air —';
  const lip = r.lip ? `lip slack ${r.lip.slack.toFixed(2)}` : 'lip —';
  const pr = (k: MotorProof['kind']) => r.proven.find((p) => p.kind === k);
  const tag = (k: MotorProof['kind'], bad: boolean) => {
    const p = pr(k);
    return !bad ? '' : p && p.crossed === 0 ? ` (inside the 0.8 margin, motor-proven: ${p.id} 0/${p.tries})` : p ? ` (MOTOR CROSSED: ${p.id} ${p.crossed}/${p.tries})` : ' (a finding: no motor proof yet)';
  };
  const mg = r.margin === null ? '—' : `${r.margin.toFixed(2)}${tag('margin', r.margin < CONTAIN.rule + 0.2)}`;
  return `${r.line} leg ${r.leg} ${r.kit} seed ${r.seed}: margin ${mg} · ${air}${r.air ? tag('air', r.air.leak || r.air.slack <= 0) : ''} · ${lip}${r.lip ? tag('lip', r.lip.slack < 0) : ''} · ${r.crossed ? `CROSSED at (${r.crossAt?.join(', ')}): ${r.trail}` : 'not crossed'}`;
}

// ---------------------------------------------------------------------------------------------- the A1 river side
export interface RiverSide {
  /** The crossing's line (z), the river's centre and half-width there, its surface. */
  z: number;
  cx: number;
  hw: number;
  surfaceY: number;
  /** Stepping stones (centre x, z, top y, side): ≤ 3.4 m apart, 1.4 m wide, 0.35 m over the water. */
  stones: { x: number; z: number; top: number; w: number }[];
  /** The rock step on the camp bank's foot (top 1.6–1.9 m over the last stone) and the bank ledge above the camp. */
  step: { x0: number; z0: number; x1: number; z1: number; top: number };
  ledge: { x0: number; z0: number; x1: number; z1: number; top: number };
}
/**
 * The Bandit King's camp OPEN TO THE RIVER on its east (cut 1, the user's "parkour stepping stone path that helps you
 * over the wall"): a stone line over a wading riffle 6 m inside the camp's north edge, a rock step at the camp bank's
 * foot, a rock ledge 2.7 m over the camp floor to drop in from. The riffle is carved by `ascentWater`; the stones, the
 * step and the ledge are the structures coder's to place (the preview places stand-ins).
 */
export function riverSide(layout: AscentLayout): RiverSide | null {
  const a1 = layout.stops.find((s) => s.boss && s.pad);
  if (!a1 || !a1.pad) return null;
  const P = a1.pad;
  const z = P.z1 - 6;
  const { points } = layoutRiver(layout);
  let cx = NaN;
  let sY = NaN;
  for (let k = 0; k + 1 < points.length; k++) {
    const a = points[k];
    const b = points[k + 1];
    if ((a.z - z) * (b.z - z) <= 0 && Math.abs(b.z - a.z) > 1e-6) {
      const t = (z - a.z) / (b.z - a.z);
      const x = a.x + (b.x - a.x) * t;
      if (x > P.x1 && (Number.isNaN(cx) || x < cx)) {
        cx = x;
        sY = a.y + (b.y - a.y) * t;
      }
    }
  }
  if (Number.isNaN(cx)) return null;
  const hw = layout.river.width / 2;
  const west = cx - hw; // the camp-side water's edge
  if (west - P.x1 < 1.5) return null;
  const stones: RiverSide['stones'] = [];
  for (let x = cx + hw - 0.6; x > west + 1.2; x -= 3.2) stones.push({ x, z, top: sY + 0.35, w: 1.4 });
  const step = { x0: west - 0.2, z0: z - 1.2, x1: west + 1.3, z1: z + 1.2, top: sY + 0.35 + 1.7 };
  const ledge = { x0: P.x1 + 0.4, z0: z - 3, x1: west - 0.2, z1: z + 3, top: a1.y + 2.7 };
  return { z, cx, hw, surfaceY: sY, stones, step, ledge };
}

// ---------------------------------------------------------------------------------------------- the tight valley (1A)
export interface TightValley {
  /** The gate's line (z), the reveal (z where the bamboo ends and the valley opens onto the river and the fort). */
  gateZ: number;
  revealZ: number;
  /** The floor's centre x and width at z (12 m at the gate, 30 m 17 m on, 42 m from 37 m on). */
  cx(z: number): number;
  width(z: number): number;
  /** The road's curvature (1/m; + where it bends toward + x) at z: the outside of a bend stands tallest. */
  curve(z: number): number;
  /** Inside the valley's walkable floor (z between the gate and the reveal, x within the floor). */
  onFloor(x: number, z: number): boolean;
  /** Within the stretch (gate − 4 … reveal), walls and floor. */
  inStretch(x: number, z: number): boolean;
}
/** Cliff height (m over the floor) of the tight valley's walls: ≥ the hard line's 8.2 m over the undulating floor. */
export const VALLEY_WALL = 12;
/** A smooth minimum (polynomial, blend width k m): where two surfaces meet the crest is rounded over ≈ k. */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}
/** The carved valley side's three bands (1A-2): toe rise / run, slide band angle (± 4° of noise) and rise, crest run. */
export const CARVE = { toeRise: 3.5, toeRun: 6.5, slideDeg: 62, slideNoise: 3, endDeg: 68, slideRise: 26, crestRun: 14 } as const;
/** Depth (m, along the road) of the open band past the tight valley's end (the reveal). */
export const VALLEY_OPEN = 20;

/**
 * THE TIGHT VALLEY (cut 1A — the user: "it should fill the valley, which is tight — keeping the game more linear"): from
 * the spawn's gate (4 m south of the spawn pad) along the road ('grove', then 'toll-road') to the reveal (9 m short of the
 * first arena's pad: the bamboo ends, the valley opens onto the river and the fort). The floor is centred on the road
 * (smoothed over ± 15 m), 12 m wide for 3 m past the gate (walls flush with its posts), ≈ 30 m walkable 18 m on, ≈ 42 m
 * from 38 m on — and always wide enough for the glade.
 */
/** Whether `tightValley(layout)` is non-null — its own two null tests (the spawn's and the first arena's pads; the road's
 *  points), read by value on every call; `riverWidth.test.ts` holds the two equal. */
export function hasTightValley(layout: AscentLayout): boolean {
  if (!layout.stops.find((s) => s.kind === 'spawn')?.pad || !layout.stops.find((s) => s.boss && s.pad)?.pad) return false;
  let n = 0;
  for (const id of ['grove', 'toll-road']) n += layout.paths.find((p) => p.id === id)?.points.length ?? 0;
  return n >= 2;
}
export function tightValley(layout: AscentLayout): TightValley | null {
  const sp = layout.stops.find((s) => s.kind === 'spawn');
  const a1 = layout.stops.find((s) => s.boss && s.pad);
  const camp = layout.stops.find((s) => s.kind === 'camp');
  if (!sp?.pad || !a1?.pad) return null;
  // the gate: at the road's start when the road starts behind the spawn (the structures coder's gatehouse stands there),
  // else 4 m behind the spawn pad
  const g0 = layout.paths.find((p) => p.id === 'grove')?.points[0];
  const gateZ = g0 && g0[2] < sp.pad.z0 - 1 ? g0[2] - 0.5 : sp.pad.z0 - 4;
  const revealZ = a1.pad.z0 - 9;
  const road: [number, number][] = [];
  for (const id of ['grove', 'toll-road']) for (const q of layout.paths.find((p) => p.id === id)?.points ?? []) road.push([q[0], q[2]]);
  if (road.length < 2) return null;
  const roadX = (z: number): number => {
    // the road's x where it passes z (first crossing from the spawn on); beyond its ends, its end's x
    for (let k = 0; k + 1 < road.length; k++) {
      const [ax, az] = road[k];
      const [bx, bz] = road[k + 1];
      if ((az - z) * (bz - z) <= 0 && az !== bz) return ax + ((bx - ax) * (z - az)) / (bz - az);
    }
    return z < road[0][1] ? road[0][0] : road[road.length - 1][0];
  };
  const cxs = new Map<number, number>();
  const cx0 = (z: number): number => {
    const key = Math.round(z * 2);
    const hit = cxs.get(key);
    if (hit !== undefined) return hit;
    let sum = 0;
    let n = 0;
    for (let dz = -6; dz <= 6; dz += 1.5) {
      const zz = clamp(z + dz, gateZ, revealZ);
      sum += roadX(zz);
      n++;
    }
    const v = z < gateZ + 4 ? sp.centre[0] : sum / n;
    cxs.set(key, v);
    return v;
  };
  // THE CARVED VALLEY (1A-2, the user: "carve the path out of the valley"; the lead: the toe begins 10–20 m from the
  // road's edge): the floor is the road ± 13 m (12 m at the gate's throat: posts at x 56 / 68 + the water arch to 71),
  // widened to hold the river (+ 3 m of bank beyond its water) and the glade / the spawn pad (+ 3 m), never wider than
  // the road ± 22 m
  const ROAD_HALF = 13;
  const rpts = layout.river.points;
  const riverX = (z: number): number | null => {
    for (let k = 0; k + 1 < rpts.length; k++) {
      const [ax, , az] = rpts[k];
      const [bx, , bz] = rpts[k + 1];
      if ((az - z) * (bz - z) <= 0 && az !== bz) return ax + ((bx - ax) * (z - az)) / (bz - az);
    }
    return null;
  };
  const edgesRaw = (z: number): [number, number] => {
    const c = cx0(z);
    const sGate = z - gateZ;
    const half = sGate <= 3 ? 6 : sGate < 18 ? 6 + ((ROAD_HALF - 6) * (sGate - 3)) / 15 : ROAD_HALF;
    let lo = c - half;
    let hi = c + half;
    if (sGate <= 6) hi = Math.max(hi, 71.5); // the water arch beside the gate (x 68…71)
    const rx = riverX(z);
    if (rx !== null && sGate > 3) {
      const hw = VALLEY_RIVER_W / 2 + 3;
      lo = Math.min(lo, rx - hw);
      hi = Math.max(hi, rx + hw);
    }
    for (const st of [camp, sp]) {
      const P = st?.pad;
      if (P && z >= P.z0 - 3 && z <= P.z1 + 3) {
        lo = Math.min(lo, P.x0 - 3);
        hi = Math.max(hi, P.x1 + 3);
      }
    }
    return [Math.max(lo, c - 22), Math.min(hi, c + 22)];
  };
  // (in plan the edges move ≤ 0.6 m per m of z: a widening for the glade or the river eases in — the side never
  // turns its slide band to face along the road)
  const edgeCache = new Map<number, [number, number]>();
  const edges = (z: number): [number, number] => {
    const key = Math.round(z * 2);
    const hit = edgeCache.get(key);
    if (hit) return hit;
    let lo = Infinity;
    let hi = -Infinity;
    for (let dz = -16; dz <= 16; dz += 1) {
      const [l, h] = edgesRaw(z + dz);
      lo = Math.min(lo, l + 0.6 * Math.abs(dz));
      hi = Math.max(hi, h - 0.6 * Math.abs(dz));
    }
    const v: [number, number] = [lo, hi];
    edgeCache.set(key, v);
    return v;
  };
  const cx = (z: number) => {
    const [lo, hi] = edges(z);
    return (lo + hi) / 2;
  };
  const width = (z: number) => {
    const [lo, hi] = edges(z);
    return hi - lo;
  };
  // the road's curvature (1/m, + where it bends toward + x): the OUTSIDE of a bend stands tallest
  const curve = (z: number): number => {
    const h = 6;
    const a = cx0(z - h);
    const b = cx0(z);
    const c2 = cx0(z + h);
    const d1 = (c2 - a) / (2 * h);
    const d2 = (c2 - 2 * b + a) / (h * h);
    return d2 / Math.pow(1 + d1 * d1, 1.5);
  };
  return {
    gateZ,
    revealZ,
    cx,
    width,
    curve,
    onFloor: (x, z) => z >= gateZ - 1.5 && z <= revealZ && Math.abs(x - cx(z)) <= width(z) / 2,
    inStretch: (x, z) => z >= gateZ - 30 && z <= revealZ && Math.abs(x - cx(clamp(z, gateZ, revealZ))) <= width(clamp(z, gateZ, revealZ)) / 2 + 30,
  };
}

// ---------------------------------------------------------------------------------------------- the spawn frame
/** The spawn's VIEW AXIS (the user's opening frame): from the spawn stop down its straight first leg to the sakura camp. */
export function viewAxis(layout: AscentLayout): { from: [number, number, number]; to: [number, number, number] } | null {
  const sp = layout.stops.find((s) => s.kind === 'spawn');
  const camp = layout.stops.find((s) => s.kind === 'camp');
  if (!sp || !camp) return null;
  return { from: [sp.centre[0], sp.y, sp.centre[1]], to: [camp.centre[0], camp.y, camp.centre[1]] };
}
/** Distance (m) from the view axis's segment, and the fraction along it. */
function viewAxisNear(layout: AscentLayout): (x: number, z: number) => { d: number; t: number } {
  const ax = viewAxis(layout);
  if (!ax) return () => ({ d: Infinity, t: 0 });
  return (x, z) => segNear(ax.from[0], ax.from[2], ax.to[0], ax.to[2], x, z);
}
export const VIEW_LANE = 4;

// ---------------------------------------------------------------------------------------------- the guided corridor
/** Clearings where open ground beside the path is intended (spawn clearing, sakura camp, pond shore, arenas, plaza). */
export function corridorClearings(layout: AscentLayout): Rect[] {
  const out: Rect[] = [];
  for (const s of layout.stops) {
    if (s.kind === 'spawn' || s.kind === 'camp' || s.boss || s.kind === 'gate') {
      for (const r of [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])]) out.push({ x0: r.x0 - 8, z0: r.z0 - 8, x1: r.x1 + 8, z1: r.z1 + 8 });
    }
  }
  const p = layout.pond;
  out.push({ x0: p.centre[0] - p.rx - 8, z0: p.centre[1] - p.rz - 8, x1: p.centre[0] + p.rx + 8, z1: p.centre[1] + p.rz + 8 });
  return out;
}

export interface CorridorStretch {
  path: string;
  /** Sampled metres of path outside clearings. */
  length: number;
  /** Widest walkable OPEN ground beside the path (m from the path's edge), and where. */
  widest: number;
  at: [number, number];
}

/**
 * The guided corridor, measured: every 3 m along each path (outside the clearings), out from the path's edge on both
 * sides, the run of walkable OPEN ground — dry, ≤ 35°, no solid, and no foliage (biome density < 0.4, or meadow) —
 * until something closes it (a slope, rock, a thicket, water). The widest per path stretch.
 */
export function corridorWidths(p: { level: Level; info: ReliefInfo; biome: (x: number, z: number) => Biome }): CorridorStretch[] {
  const lv = p.level;
  const hf = new Heightfield(lv.terrain);
  const rivers = lv.rivers.map((r) => new RiverIndex(r));
  const clear = corridorClearings(p.info.layout);
  const inClear = (x: number, z: number) => clear.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
  const solidAt = (x: number, z: number) => lv.solids.some((s) => s.tag !== 'trunk' && x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z);
  const open = (x: number, z: number) => {
    if (hf.slopeDeg(x, z) > 35) return false;
    if (rivers.some((ri) => ri.surfaceAt(x, z) !== null)) return false;
    if (solidAt(x, z)) return false;
    const b = p.biome(x, z);
    return b.kind === 'meadow' || b.kind === 'none' || b.density < 0.4;
  };
  const out: CorridorStretch[] = [];
  for (const path of p.info.layout.paths) {
    const hw = path.width / 2;
    let widest = 0;
    let at: [number, number] = [path.points[0][0], path.points[0][2]];
    let length = 0;
    for (let k = 0; k + 1 < path.points.length; k++) {
      const [ax, , az] = path.points[k];
      const [bx, , bz] = path.points[k + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-6) continue;
      const tx = (bx - ax) / L;
      const tz = (bz - az) / L;
      for (let u = 0; u <= L; u += 3) {
        const x = ax + tx * u;
        const z = az + tz * u;
        if (inClear(x, z)) continue;
        length += 3;
        for (const sd of [-1, 1]) {
          let w = 0;
          // from the edge of the path's flat floor outward
          for (let d = hw + PATH_SHOULDER + 0.5; d <= hw + 60; d += 1) {
            const qx = x - tz * d * sd;
            const qz = z + tx * d * sd;
            if (inClear(qx, qz) || !open(qx, qz)) break;
            // another path's floor is the corridor too
            if (p.info.pathD[Math.round((qz - p.info.grid.originZ) / 2) * p.info.grid.cols + Math.round((qx - p.info.grid.originX) / 2)] <= PATH_SHOULDER) break;
            w += 1;
          }
          if (w > widest) {
            widest = w;
            at = [Math.round(x), Math.round(z)];
          }
        }
      }
    }
    out.push({ path: path.id, length, widest, at });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- foliage (density)
/** Why a place is DESIGNATED OPEN (everything else carries foliage: the user's "dense with foliage" rule). */
export type OpenReason = 'path' | 'arena' | 'clearing' | 'bank' | 'line' | 'view';
/** The foliage rule's domain: walkable ground within this many metres of a path's edge. */
export const FOLIAGE_REACH = 30;
export const OPEN_REASONS: OpenReason[] = ['path', 'arena', 'clearing', 'bank', 'line', 'view'];

/**
 * The declared open set: the path's own width; arena floors + a 3.5 m apron; the clearings (the spawn clearing, the
 * sakura glade, the squads' standing ground, the gate plaza, courts); river banks and the pond shore (a 4 m strip — reeds
 * and stones, not lawn); the platforming lines with their run-ups (openers, the A1 river side, the cuts' floors); the
 * view corridors (the spawn's axis to the sakura glade and the stop → hilltop sight lines, ± 6 m). Nothing else.
 */
export function designatedOpen(info: ReliefInfo, river: River): (x: number, z: number) => OpenReason | null {
  const L = info.layout;
  const g = info.grid;
  const vi = (x: number, z: number) => clamp(Math.round((z - g.originZ) / g.cellSize), 0, g.rows - 1) * g.cols + clamp(Math.round((x - g.originX) / g.cellSize), 0, g.cols - 1);
  const grow = (r: Rect, m: number): Rect => ({ x0: r.x0 - m, z0: r.z0 - m, x1: r.x1 + m, z1: r.z1 + m });
  const inR = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  const arenas: Rect[] = [];
  const clearings: Rect[] = [];
  const circles: [number, number, number][] = [];
  for (const s of L.stops) {
    const rects = [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])];
    if (s.boss) for (const r of rects) arenas.push(grow(r, 3.5));
    else if (s.kind === 'spawn' && s.pad) clearings.push(grow(s.pad, 6));
    else if (s.kind === 'camp' && s.pad) clearings.push(grow(s.pad, 2));
    else if (s.pad) clearings.push(grow(s.pad, s.kind === 'gate' ? 2 : 0));
  }
  for (const grp of L.groups) if (!grp.arena) circles.push([grp.at[0], grp.at[1], 6]); // the squads' standing ground
  // the level yards (leg 1: the gate stairs' open ground, the toll-road keeper's clearing)
  if (L.stops.some((q) => q.boss === 'banditKing')) clearings.push(KEEPER_YARD_RECT, FORT_FOOTPRINT);
  // the reveal: the open riverside clearing between the bamboo's end and the first fort (from the river to the east)
  if (info.tight) {
    const a1 = L.stops.find((q) => q.boss && q.pad)?.pad;
    if (a1) clearings.push({ x0: a1.x1, z0: info.tight.revealZ, x1: info.tight.cx(info.tight.revealZ) + info.tight.width(info.tight.revealZ) / 2 + 10, z1: a1.z0 + 16 });
  }
  const lines: Rect[] = [];
  for (const o of info.openers) {
    lines.push(grow({ x0: o.face.x0, z0: o.face.z0, x1: o.face.x1, z1: o.face.z1 }, 1.2));
    lines.push(grow({ x0: o.ledge.x - o.ledge.w / 2, z0: o.ledge.z - o.ledge.w / 2, x1: o.ledge.x + o.ledge.w / 2, z1: o.ledge.z + o.ledge.w / 2 }, 1));
    // the run-up: 6 m before the face along its long axis, on the path side
    const fx = o.face.x1 - o.face.x0 > o.face.z1 - o.face.z0;
    lines.push(fx ? { x0: o.face.x0 - 6, z0: o.face.z0 - 2.5, x1: o.face.x1 + 6, z1: o.face.z1 + 2.5 } : { x0: o.face.x0 - 2.5, z0: o.face.z0 - 6, x1: o.face.x1 + 2.5, z1: o.face.z1 + 6 });
  }
  const rs = riverSide(L);
  if (rs) lines.push({ x0: rs.ledge.x0 - 1, z0: rs.z - 3, x1: rs.cx + rs.hw + 7, z1: rs.z + 3 });
  for (const c of info.cuts) lines.push(grow(c.lane, 0.5));
  const ri = new RiverIndex(river, 12);
  const pond = L.pond;
  const view = viewAxisNear(L);
  const sights = sightTargets(L);
  return (x, z) => {
    const i = vi(x, z);
    if (info.pathD[i] <= 0.5) return 'path';
    if (info.pathD[i] < GRADE.verge + 0.6 && onWalkVerge(info, x, z)) return 'path'; // (a forest walk's lantern rows)
    if (arenas.some((r) => inR(r, x, z))) return 'arena';
    if (clearings.some((r) => inR(r, x, z)) || circles.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r)) return 'clearing';
    if (lines.some((r) => inR(r, x, z))) return 'line';
    const k = ri.sample(x, z);
    if (k && k.dist <= k.halfWidth + 4) return 'bank';
    const q = ((x - pond.centre[0]) / (pond.rx + 4)) ** 2 + ((z - pond.centre[1]) / (pond.rz + 4)) ** 2;
    if (q <= 1) return 'bank';
    // (the clear 3 m strip; the ± 6 m thinned band carries low cover — ferns, grass — which hides no view)
    if (view(x, z).d <= 1.5) return 'view';
    for (const s of sights) {
      const sn = segNear(s.from[0], s.from[2], s.to[0], s.to[2], x, z);
      if (sn.d <= 1.5 && sn.t > 0 && s.from[1] + (s.to[1] - s.from[1]) * sn.t - info.shelf(x, z) < 18) return 'view';
    }
    return null;
  };
}

/** The foliage knob: items per cell scale (1 = the rule; World Art / the captain may turn it down if frames drop). */
export const FOLIAGE = { density: 1, near: 12 };

/** Per 2 × 2 m cell (grid over the terrain): distance (m) to the nearest designated-open cell (the fringe the player
 *  looks at: the path, clearings, aprons, banks). Only cells where `near` holds are seeded / measured. */
function openDistance(t: TerrainData, open: (x: number, z: number) => OpenReason | null, near?: (x: number, z: number) => boolean): { d: Float32Array; C: number; R: number } {
  const cs = 2;
  const C = Math.floor((t.cols - 1) * (t.cellSize / cs));
  const R = Math.floor((t.rows - 1) * (t.cellSize / cs));
  const N = C * R;
  const d = new Float32Array(N).fill(1e6);
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const x = t.originX + c * cs + cs / 2;
      const z = t.originZ + r * cs + cs / 2;
      if (near && !near(x, z)) continue;
      if (open(x, z)) d[r * C + c] = 0;
    }
  const D1 = cs;
  const D2 = cs * Math.SQRT2;
  for (let i = 0; i < N; i++) {
    const c = i % C;
    let v = d[i];
    if (c > 0) v = Math.min(v, d[i - 1] + D1);
    if (i >= C) {
      v = Math.min(v, d[i - C] + D1);
      if (c > 0) v = Math.min(v, d[i - C - 1] + D2);
      if (c < C - 1) v = Math.min(v, d[i - C + 1] + D2);
    }
    d[i] = v;
  }
  for (let i = N - 1; i >= 0; i--) {
    const c = i % C;
    let v = d[i];
    if (c < C - 1) v = Math.min(v, d[i + 1] + D1);
    if (i + C < N) {
      v = Math.min(v, d[i + C] + D1);
      if (c < C - 1) v = Math.min(v, d[i + C + 1] + D2);
      if (c > 0) v = Math.min(v, d[i + C - 1] + D2);
    }
    d[i] = v;
  }
  return { d, C, R };
}

/** The ascent's stretches (for the foliage coverage table): each path belongs to one. */
export const STRETCH_OF: Record<string, string> = {
  grove: 'grove',
  'toll-road': 'camp → fort',
  'A1-floor': 'camp → fort',
  'gate-stairs': 'fort → pond',
  alley: 'fort → pond',
  'pond-stairs': 'fort → pond',
  'pond-crossing': 'pond → court',
  'court-stairs': 'pond → court',
  'A2-floor': 'pond → court',
  'thousand-gates': 'avenue',
  ravine: 'ravine → shrine',
  'shrine-stairs': 'ravine → shrine',
  'A3-floor': 'ravine → shrine',
  'great-stair': 'great stair',
  'temple-gate': 'temple approach',
  'upper-stair': 'temple approach',
  'A4-floor': 'temple approach',
};

export interface FoliageCoverage {
  /** Per stretch: walkable non-open 2 × 2 m cells, those with foliage, the fraction. */
  stretches: { name: string; cells: number; covered: number; fraction: number }[];
  overall: number;
  /** Designated-open share of the walkable level, and by reason. */
  openFraction: number;
  openBy: Record<OpenReason, number>;
  walkableCells: number;
  /** Bare walkable non-open cells (no foliage) — for the map. */
  bare: number;
}

/**
 * Foliage COVERAGE of a built level: over the walkable 2 × 2 m cells (dry, ≤ 45°, reachable, ≤ FOLIAGE_REACH from a path)
 * that are not designated open, the share holding foliage — a tree trunk or a bamboo cane, or undergrowth (≥ 2 items
 * within FOLIAGE.near m of an open edge, ≥ 1 further out: grass / fern / shrub / reeds decor), or a (mossy) rock solid or rock decor. Cells go to the stretch of their nearest
 * path. `cellOf` (optional) receives every counted cell's class for the map.
 */
export function foliageCoverage(
  level: Level,
  info: ReliefInfo,
  open: (x: number, z: number) => OpenReason | null,
  reachable: (x: number, z: number) => boolean,
  cellOf?: (x: number, z: number, cls: OpenReason | 'tree' | 'bamboo' | 'under' | 'rock' | 'bare') => void,
): FoliageCoverage {
  const t = level.terrain;
  const hf = new Heightfield(t);
  const rivers = level.rivers.map((r) => new RiverIndex(r));
  const cs = 2;
  const C = Math.floor((t.cols - 1) * (t.cellSize / cs));
  const R = Math.floor((t.rows - 1) * (t.cellSize / cs));
  const key = (x: number, z: number) => Math.floor((z - t.originZ) / cs) * C + Math.floor((x - t.originX) / cs);
  const tree = new Uint8Array(C * R);
  const cane = new Uint8Array(C * R);
  const under = new Uint8Array(C * R);
  const rock = new Uint8Array(C * R);
  for (const s of level.solids) {
    const cx = (s.box.min.x + s.box.max.x) / 2;
    const cz = (s.box.min.z + s.box.max.z) / 2;
    if (s.tag === 'trunk') tree[key(cx, cz)] = 1;
    else if (s.material === 'rock' && s.group !== CUT_WALL_GROUP && s.tag !== 'seal')
      for (let x = s.box.min.x; x <= s.box.max.x; x += cs) for (let z = s.box.min.z; z <= s.box.max.z; z += cs) rock[key(x, z)] = 1;
  }
  for (const d of level.decor) {
    const k = key(d.pos.x, d.pos.z);
    if (k < 0 || k >= C * R) continue;
    if (d.kind === 'bamboo') cane[k] = 1;
    else if (d.kind === 'pine' || d.kind === 'maple' || d.kind === 'blossom') tree[k] = 1;
    else if (d.kind === 'grass' || d.kind === 'reeds') under[k] = Math.min(255, under[k] + 1);
    else if (d.kind === 'rock' && d.tag === 'moss') rock[k] = 1;
  }
  // nearest path per cell (sampled polylines)
  const pathPts: { x: number; z: number; id: string }[] = [];
  for (const p of info.layout.paths)
    for (let k = 0; k + 1 < p.points.length; k++) {
      const [ax, , az] = p.points[k];
      const [bx, , bz] = p.points[k + 1];
      const L = Math.hypot(bx - ax, bz - az);
      for (let u = 0; u <= L; u += 4) pathPts.push({ x: ax + ((bx - ax) * u) / (L || 1), z: az + ((bz - az) * u) / (L || 1), id: p.id });
    }
  const od = openDistance(t, open, (x, z) => info.pathD[Math.min(info.pathD.length - 1, Math.max(0, Math.round((z - info.grid.originZ) / info.grid.cellSize) * info.grid.cols + Math.round((x - info.grid.originX) / info.grid.cellSize)))] <= FOLIAGE_REACH + 4);
  const stats = new Map<string, { cells: number; covered: number }>();
  const openBy = Object.fromEntries(OPEN_REASONS.map((r) => [r, 0])) as Record<OpenReason, number>;
  let walk = 0;
  let openN = 0;
  let bare = 0;
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const x = t.originX + c * cs + cs / 2;
      const z = t.originZ + r * cs + cs / 2;
      if (hf.slopeDeg(x, z) > 45 || rivers.some((ri) => ri.surfaceAt(x, z) !== null) || !reachable(x, z)) continue;
      let best = Infinity;
      let id = '';
      for (const q of pathPts) {
        const d = (q.x - x) ** 2 + (q.z - z) ** 2;
        if (d < best) {
          best = d;
          id = q.id;
        }
      }
      if (best > 60 * 60 || info.pathD[Math.min(info.pathD.length - 1, Math.max(0, Math.round((z - info.grid.originZ) / info.grid.cellSize) * info.grid.cols + Math.round((x - info.grid.originX) / info.grid.cellSize)))] > FOLIAGE_REACH) continue;
      walk++;
      const o = open(x, z);
      if (o) {
        openN++;
        openBy[o]++;
        cellOf?.(x, z, o);
        continue;
      }
      const k = r * C + c;
      const cls = tree[k] ? 'tree' : cane[k] ? 'bamboo' : under[k] >= (od.d[k] <= FOLIAGE.near ? 2 : 1) ? 'under' : rock[k] ? 'rock' : 'bare';
      cellOf?.(x, z, cls);
      const name = STRETCH_OF[id] ?? 'other';
      const st = stats.get(name) ?? { cells: 0, covered: 0 };
      st.cells++;
      if (cls !== 'bare') st.covered++;
      else bare++;
      stats.set(name, st);
    }
  const stretches = [...new Set(Object.values(STRETCH_OF))].map((name) => {
    const st = stats.get(name) ?? { cells: 0, covered: 0 };
    return { name, cells: st.cells, covered: st.covered, fraction: st.cells ? st.covered / st.cells : 1 };
  });
  const cells = stretches.reduce((a, s) => a + s.cells, 0);
  const covered = stretches.reduce((a, s) => a + s.covered, 0);
  return { stretches, overall: cells ? covered / cells : 1, openFraction: walk ? openN / walk : 0, openBy, walkableCells: walk, bare };
}

/**
 * UNDERGROWTH to the coverage rule (the user: "dense with foliage outside of forts and the occasional clearings/camps and
 * river banks"): after the trees are planted, every walkable 2 × 2 m cell that is not designated open and holds no tree,
 * cane, mossy rock or two undergrowth items gets them — a bamboo cane where the biome is bamboo (one per cell, within
 * ± 0.25 m of its centre: canes ≥ 1.5 m apart, ≤ 9 in any 4 × 4 m window), else two of fern / shrub / grass (walk-through
 * decor: no solids anywhere). River banks and the pond shore get reeds (one per cell, every other cell). Deterministic per
 * `rng`. Returns the counts it added by kind.
 */
export function plantUndergrowth(
  b: LevelBuilder,
  biome: (x: number, z: number) => Biome,
  open: (x: number, z: number) => OpenReason | null,
  rng0: Rng,
  keepOut: readonly Rect[] = [],
  /** Only here (e.g. within 30 m of a path: the ground a player walks and sees; the high country stays as it is). */
  near?: (x: number, z: number) => boolean,
  /** The ground's height over its shelf at x/z (`info.shelf`): the slope dressing thins with it. Omitted: all "low". */
  rise?: (x: number, z: number) => number,
  /** Backdrop.snow.line (m): above it leg 4's undergrowth is BAMBOO AND SNOW only (the user) — SASA (dwarf bamboo
   *  grass, `grass` tagged 'sasa' for World Art), no ferns or shrubs. Omitted: no snow rule. */
  snowLine?: number,
  /** THE BUDGET'S FALLOFF (the lead: leg 1's decor under 5,000 per leg in view): the share of UNDERGROUND items (ferns,
   *  shrubs, grass, maple scrub, sasa, mossy stones — not canes, not reeds) kept at x/z, 0–1; decided by a hash of the
   *  item's position, so it draws nothing from the cell's stream. Omitted: all kept. */
  thin?: (x: number, z: number) => number,
): Record<string, number> {
  const t = b.terrain;
  const cs = 2;
  const riverIx = b.rivers.map((rv) => new RiverIndex(rv, 8));
  const C = Math.floor((t.cols - 1) * (t.cellSize / cs));
  const R = Math.floor((t.rows - 1) * (t.cellSize / cs));
  const key = (x: number, z: number) => Math.floor((z - t.originZ) / cs) * C + Math.floor((x - t.originX) / cs);
  const covered = new Uint8Array(C * R);
  const under = new Uint8Array(C * R);
  const blocked = new Uint8Array(C * R); // a non-trunk solid in the cell (rocks, walls, buildings): never plant into it
  const level = { solids: b.solids, decor: b.decor, rivers: b.rivers };
  for (const s of level.solids) {
    if (s.tag === 'trunk') {
      covered[key((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)] = 1;
      continue;
    }
    for (let x = s.box.min.x - 0.6; x <= s.box.max.x + 0.6; x += 1) for (let z = s.box.min.z - 0.6; z <= s.box.max.z + 0.6; z += 1) {
      const k = key(x, z);
      if (k >= 0 && k < C * R) blocked[k] = 1;
    }
    if (s.material === 'rock') for (let x = s.box.min.x; x <= s.box.max.x; x += cs) for (let z = s.box.min.z; z <= s.box.max.z; z += cs) covered[key(x, z)] = 1;
  }
  for (const d of level.decor) {
    const k = key(d.pos.x, d.pos.z);
    if (k < 0 || k >= C * R) continue;
    if (d.kind === 'bamboo' || d.kind === 'pine' || d.kind === 'maple' || d.kind === 'blossom') covered[k] = 1;
    else if (d.kind === 'grass' || d.kind === 'reeds') under[k]++;
  }
  const added: Record<string, number> = {};
  // canes already planted (spatial hash, 2 m buckets) and 4 × 4 m thicket cells holding a solid
  const canes = new Map<number, [number, number][]>();
  for (const d of level.decor) if (d.kind === 'bamboo') {
    const hk = Math.floor(d.pos.x / 2) * 100000 + Math.floor(d.pos.z / 2);
    canes.set(hk, [...(canes.get(hk) ?? []), [d.pos.x, d.pos.z]]);
  }
  const thicketBlocked = new Map<number, boolean>();
  const wetRi = b.rivers.map((rv) => new RiverIndex(rv, 12));
  const od = openDistance(t, open, near);
  // (A RANDOM STREAM PER CELL, from the pass's seed and the cell: a cell's planting never depends on what the cells
  // before it drew — a tree of the next leg covering one cell at a leg's seam no longer shifts the whole leg's planting)
  const base = Math.floor(rng0.next() * 2147483646) + 1;
  let rng = rng0;
  let cellPlaced = 0; // (items planted in the current cell: the budget's falloff never empties a cell)
  let cellNeed = 1;
  const add = (kind: 'bamboo' | 'grass' | 'reeds' | 'rock' | 'maple', x: number, z: number, tag?: string, scale = 1) => {
    if (thin && kind !== 'bamboo' && kind !== 'reeds' && cellPlaced >= cellNeed) {
      // (what the foliage coverage rule asks of a cell always — 2 items near open ground, else 1; each further one at
      // the falloff × 0.35; a cell steeper than the coverage rule's 45° keeps nothing by right)
      const keep = 0.35 * thin(x, z);
      if (keep < 1 && ((Math.imul(Math.round(x * 97) | 0, 73856093) ^ Math.imul(Math.round(z * 97) | 0, 19349663)) >>> 0) / 4294967296 >= keep) return;
    }
    b.decorAt(kind, x, z, { scale, yaw: rng.range(0, Math.PI * 2), y: b.th(x, z), tag });
    cellPlaced++;
    const n = kind + (tag ? `:${tag}` : '');
    added[n] = (added[n] ?? 0) + 1;
  };
  const rivers = level.rivers.map((r) => new RiverIndex(r, 12));
  // the keep-outs as a cell mask (a rect test per cell per rect was the pass's cost)
  for (const q of keepOut)
    for (let x = q.x0 - 0.5; x <= q.x1 + 0.5 + cs; x += cs)
      for (let z = q.z0 - 0.5; z <= q.z1 + 0.5 + cs; z += cs) {
        const k = key(Math.min(x, q.x1 + 0.5), Math.min(z, q.z1 + 0.5));
        if (k >= 0 && k < C * R) blocked[k] = 1;
      }
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const k = r * C + c;
      rng = new Rng((base ^ Math.imul(k + 1, 0x9e3779b1)) >>> 0 || 1);
      cellPlaced = 0;
      cellNeed = b.hf.slopeDeg(t.originX + c * cs + cs / 2, t.originZ + r * cs + cs / 2) > 44 ? 0 : od.d[k] <= FOLIAGE.near + 2 ? 2 : 1;
      const x = t.originX + c * cs + cs / 2;
      const z = t.originZ + r * cs + cs / 2;
      // A FOREST WALK'S FRINGE (the lead: the verges the only clear strips): from the lantern verge outward the
      // undergrowth stands at the opening's density — under the trees too — ferns, maple scrub in maple country, grass
      if (!blocked[k] && under[k] < 3 && (!near || near(x, z)) && b.hf.slopeDeg(x, z) <= 50 && !open(x, z)) {
        const bw = biome(x, z);
        if (bw.walk) {
          for (let q = under[k]; q < 3; q++) {
            const px = x + rng.range(-0.9, 0.9);
            const pz = z + rng.range(-0.9, 0.9);
            if (bw.kind === 'maple' && rng.chance(0.5)) add('maple', px, pz, 'shrub', rng.range(0.28, 0.45));
            else add('grass', px, pz, rng.chance(0.55) ? 'fern' : undefined, rng.range(0.8, 1.3));
          }
          continue;
        }
      }
      if (covered[k] || blocked[k] || under[k] >= 2) continue;
      if (near && !near(x, z)) continue;
      const sl = b.hf.slopeDeg(x, z);
      if (sl > 70 || rivers.some((ri) => ri.surfaceAt(x, z) !== null)) continue;
      // THE SLIDE BAND READS AS HILLSIDE (the captain): on the toe's steeper part and the slide band (34–70°) scrub, ferns
      // and mossy stones as decor — no colliders (a foothold there would undo the band); the slope forest's canes and
      // trees are `plantSlopeForest`'s
      if (sl > 34) {
        if (open(x, z)) continue;
        const bmS = biome(x, z);
        if (bmS.kind === 'none' || under[k] >= 1) continue;
        // UNDERGROWTH × 3–4 (the lead): shrubs and ferns 2–4 per 2 m cell, clustered, on the toe and the lower slide band
        // (≤ 12 m over the shelf), 1 per cell higher up; rounded mossy decor rocks along the toe's crease (35–50°)
        const up = rise ? rise(x, z) : 0;
        const cl = valueNoise(x / 5, z / 5, 707);
        const want = up <= 12 ? (cl > 0.2 ? 4 : cl > -0.3 ? 3 : 2) : rng.chance(0.8) ? 1 : 0;
        // (in the snow — leg 4: bamboo and snow only — sasa; leg 3's maple country: autumn maple scrub)
        const snowy = snowLine !== undefined && b.th(x, z) > snowLine;
        for (let q = 0; q < want; q++) {
          const px = x + rng.range(-0.9, 0.9);
          const pz = z + rng.range(-0.9, 0.9);
          if (snowy) add('grass', px, pz, 'sasa', rng.range(0.7, 1.1));
          else if (bmS.kind === 'maple' && rng.chance(0.65)) add('maple', px, pz, 'shrub', rng.range(0.28, 0.45));
          else add('grass', px, pz, rng.chance(0.55) ? 'shrub' : 'fern', rng.range(0.8, 1.4));
        }
        if (sl <= 50 && rng.chance(0.18)) add('rock', x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8), 'moss', rng.range(0.3, 0.42));
        continue;
      }
      const o = open(x, z);
      if (o === 'bank') {
        // (a HIGH bank — a gorge's lip, ≥ 2 m over the water — is a planted verge, not a reed bed: ferns, shrubs, grass,
        // walk-through; the spawn frame's lip read as a bare straight edge)
        const wS = riverIx.map((ri) => ri.sample(x, z)).find((h) => !!h && h.dist <= h.halfWidth + 6);
        if (wS && b.th(x, z) - wS.surfaceY >= 2) {
          for (let q = 0; q < 2; q++) add('grass', x + rng.range(-0.8, 0.8), z + rng.range(-0.8, 0.8), rng.chance(0.5) ? 'fern' : rng.chance(0.5) ? 'shrub' : undefined, rng.range(0.7, 1.2));
          continue;
        }
        if ((r + c) % 2 === 0) add('reeds', x + rng.range(-0.6, 0.6), z + rng.range(-0.6, 0.6), undefined, rng.range(0.8, 1.2));
        continue;
      }
      if (o) continue;
      const bm = biome(x, z);
      if (bm.kind === 'none') continue;
      if (bm.kind === 'bamboo' && bm.density >= 0.3 && b.hf.slopeDeg(x, z) <= 25) {
        // a cane: ≥ 1.8 m from every other cane (clump centres ≥ 1.4; a walkable 1.6 m lane between any two), and only
        // where its thicket patch can stand
        // (no solid in its 4 × 4 m thicket cell)
        const px = x + rng.range(-0.1, 0.1);
        const pz = z + rng.range(-0.1, 0.1);
        const ck = Math.floor(px / 4) * 100000 + Math.floor(pz / 4);
        // (walk-through lanes, 2.2 m wide every 10 m both ways: every grove keeps a 1.6 m corridor through it — the lanes
        // carry ferns and shrubs instead, so the cover holds)
        const lane10 = (v: number) => ((v % 10) + 10) % 10 < 2.2;
        let ok = !thicketBlocked.has(ck) && !lane10(px) && !lane10(pz);
        if (ok && thicketBlocked.get(ck) === undefined) {
          const tx = Math.floor(px / 4) * 4;
          const tz = Math.floor(pz / 4) * 4;
          const span = b.terrainRange(rectXZ(tx, tz, tx + 4, tz + 4));
          const solid = span.max - span.min > 3 || b.query(box3(tx, -1e4, tz, tx + 4, 1e4, tz + 4)).length > 0 || [[0.5, 0.5], [3.5, 0.5], [0.5, 3.5], [3.5, 3.5], [2, 2]].some(([ox, oz]) => b.hf.slopeDeg(tx + ox, tz + oz) > 48) || [[0, 0], [4, 0], [0, 4], [4, 4], [2, 2]].some(([ox, oz]) => wetRi.some((ri) => ri.surfaceAt(tx + ox, tz + oz) !== null));
          if (solid) thicketBlocked.set(ck, true);
          ok = !solid;
        }
        const hk = Math.floor(px / 2) * 100000 + Math.floor(pz / 2);
        if (ok)
          for (let dx = -1; dx <= 1 && ok; dx++)
            for (let dz = -1; dz <= 1 && ok; dz++) for (const [qx, qz] of canes.get(hk + dx * 100000 + dz) ?? []) if (Math.hypot(qx - px, qz - pz) < 1.8) ok = false;
        if (ok) {
          canes.set(hk, [...(canes.get(hk) ?? []), [px, pz]]);
          add('bamboo', px, pz, 'cane', rng.range(0.9, 1.3));
          continue;
        }
      }
      const tags = bm.kind === 'meadow' ? ['grass', 'grass', 'shrub'] : bm.kind === 'rock' || bm.kind === 'pine' ? ['shrub', 'fern', 'grass'] : ['fern', 'fern', 'shrub'];
      // the TAPER: full cover (two items) within FOLIAGE.near m of the path or any open edge — the fringe the player
      // looks at; one item further out (the trees carry the far field); scaled by the FOLIAGE.density knob
      // (the bamboo valley's floor — biome bamboo ≥ 0.85 — is full cover wall to wall: the lead's 1A rule)
      const want = Math.max(1, Math.round((od.d[k] <= FOLIAGE.near || (bm.kind === 'bamboo' && bm.density >= 0.85) ? 2 : 1) * FOLIAGE.density));
      for (let n = under[k]; n < want; n++) {
        const ox = n === 0 ? -0.5 : 0.5;
        const tag = tags[rng.int(0, tags.length - 1)];
        // (leg 3 is MAPLE turning: its undergrowth — the ravine's rims included — is low autumn maple scrub, not green
        // fronds, with some grass)
        if (snowLine !== undefined && bm.kind === 'bamboo' && b.th(x, z) > snowLine) add('grass', x + ox + rng.range(-0.3, 0.3), z + rng.range(-0.6, 0.6), 'sasa', rng.range(0.7, 1.1));
        else if (bm.kind === 'maple' && rng.chance(0.65)) add('maple', x + ox + rng.range(-0.3, 0.3), z + rng.range(-0.6, 0.6), 'shrub', rng.range(0.28, 0.45));
        else add('grass', x + ox + rng.range(-0.3, 0.3), z + rng.range(-0.6, 0.6), tag === 'grass' || bm.kind === 'maple' ? undefined : tag, rng.range(0.8, 1.3));
      }
    }
  return added;
}

// ---------------------------------------------------------------------------------------------- the carved valley's evidence
export interface ValleySection {
  /** Distance (m) along the road from the gate, the station, the side (−1 left of the heading, +1 right). */
  s: number;
  at: [number, number];
  side: -1 | 1;
  /** Distance (m) from the road's centre to the toe's foot (ground 0.5 m over the road's height). */
  footD: number;
  toeRise: number;
  toeMaxDeg: number;
  slideRise: number;
  slideMinDeg: number;
  slideMaxDeg: number;
  /** The side's height over the road 40 m out, and its top within 60 m. */
  at40: number;
  top: number;
  /** The 25°-up look test: the ray from the eye (road + 1.7 m) hits terrain within 60 m, that far out and that high. */
  rayHit: { r: number; y: number } | null;
}

/** Road stations every `every` m from the gate to the reveal (the grove road, then the toll road). */
function valleyStations(layout: AscentLayout, every: number, toZ: number): { s: number; x: number; z: number; y: number; hx: number; hz: number }[] {
  const pts: { x: number; y: number; z: number }[] = [];
  for (const id of ['grove', 'toll-road']) for (const q of layout.paths.find((p) => p.id === id)?.points ?? []) pts.push(pl(q));
  const out: { s: number; x: number; z: number; y: number; hx: number; hz: number }[] = [];
  let acc = 0;
  let next = 0;
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 1e-6) continue;
    while (next <= acc + L) {
      const t = (next - acc) / L;
      const z = a.z + (b.z - a.z) * t;
      if (z > toZ) return out;
      out.push({ s: next, x: a.x + (b.x - a.x) * t, z, y: a.y + (b.y - a.y) * t, hx: (b.x - a.x) / L, hz: (b.z - a.z) / L });
      next += every;
    }
    acc += L;
  }
  return out;
}

/**
 * THE CARVED VALLEY'S SECTIONS (1A-2, the lead's validator): at road stations every `every` m from the gate to the reveal,
 * both sides, out along the road's normal: where the toe starts, its rise and steepest pitch (over 2 m), the slide band's
 * rise and its flattest / steepest pitch (over 2 m: the grid's own spacing), the height 40 m out, the top within 60 m,
 * and the 25°-up look test (from the eye at road + 1.7 m).
 */
export function valleySections(level: Level, info: ReliefInfo, every = 10): ValleySection[] {
  const tv = info.tight;
  if (!tv) return [];
  const hf = new Heightfield(level.terrain);
  const out: ValleySection[] = [];
  for (const st of valleyStations(info.layout, every, tv.revealZ - 4)) {
    if (st.z < tv.gateZ + 6) continue;
    for (const side of [-1, 1] as const) {
      // the section runs across the valley (along x: the sides are carved across it); the look test along the road's
      // normal (left / right of its heading)
      const h = (r: number) => hf.height(st.x + side * r, st.z) - st.y;
      const nx = side * st.hz;
      const nz = -side * st.hx;
      const hn = (r: number) => hf.height(st.x + nx * r, st.z + nz * r) - st.y;
      let r = 0;
      while (r < 60 && h(r) < 0.5) r += 0.5;
      const footD = r;
      // toe: until the 2 m pitch exceeds 50°
      const pitch = (q: number) => (Math.atan2(h(q + 2) - h(q), 2) * 180) / Math.PI;
      let toeMax = 0;
      const toe0 = h(footD);
      while (r < 60 && pitch(r) <= 50) {
        toeMax = Math.max(toeMax, pitch(r));
        r += 0.5;
      }
      const toeRise = h(r) - toe0 + 0.5;
      const slide0 = h(r);
      let sMin = 90;
      let sMax = 0;
      const r0 = r;
      while (r < 60 && pitch(r) > 50) {
        sMax = Math.max(sMax, pitch(r));
        if (r - r0 >= 2 && pitch(r + 2) > 50) sMin = Math.min(sMin, pitch(r)); // (the band's inside, not its ends)
        r += 0.5;
      }
      const slideRise = h(r) - slide0;
      let top = -Infinity;
      for (let q = 0; q <= 60; q += 1) top = Math.max(top, h(q));
      let rayHit: ValleySection['rayHit'] = null;
      const tan25 = Math.tan((25 * Math.PI) / 180);
      for (let q = 1; q <= 60; q += 0.5)
        if (hn(q) >= 1.7 + tan25 * q) {
          rayHit = { r: q, y: hn(q) };
          break;
        }
      out.push({ s: st.s, at: [+st.x.toFixed(1), +st.z.toFixed(1)], side, footD, toeRise, toeMaxDeg: toeMax, slideRise, slideMinDeg: sMin === 90 ? 0 : sMin, slideMaxDeg: sMax, at40: h(40), top, rayHit });
    }
  }
  return out;
}

/** The validator's face rule: outside the declared features no terrain face steeper than `maxDeg` taller than `maxH` m
 *  (a run of grid cells, each steeper than maxDeg, along x or z). Returns the faces found (location, height). */
export function sheerFaces(level: Level, exempt: (x: number, z: number) => boolean, maxDeg = 70, maxH = 4): { x: number; z: number; h: number }[] {
  const t = level.terrain;
  const C = t.cols;
  const R = t.rows;
  const cs = t.cellSize;
  const H = t.heights;
  const steep = Math.tan((maxDeg * Math.PI) / 180) * cs;
  const out: { x: number; z: number; h: number }[] = [];
  for (const [dc, dr] of [[1, 0], [0, 1]]) {
    for (let r = 0; r + dr < R; r++)
      for (let c = 0; c + dc < C; c++) {
        // the foot of a run: this step is steep and the one before it is not
        const i = r * C + c;
        const j = (r + dr) * C + c + dc;
        const d = H[j] - H[i];
        if (Math.abs(d) < steep) continue;
        const sg = Math.sign(d);
        const pc = c - dc;
        const pr = r - dr;
        if (pc >= 0 && pr >= 0 && sg * (H[i] - H[pr * C + pc]) >= steep) continue;
        let k = 0;
        let rise = 0;
        let cc = c;
        let rr = r;
        while (cc + dc < C && rr + dr < R) {
          const a = H[rr * C + cc];
          const b = H[(rr + dr) * C + cc + dc];
          if (sg * (b - a) < steep) break;
          rise += sg * (b - a);
          cc += dc;
          rr += dr;
          k++;
        }
        if (rise <= maxH) continue;
        const x = t.originX + (c + dc / 2) * cs;
        const z = t.originZ + (r + dr / 2) * cs;
        // (a declared feature at either end of the run, or under its middle)
        if (exempt(x, z) || exempt(t.originX + c * cs, t.originZ + r * cs) || exempt(t.originX + cc * cs, t.originZ + rr * cs)) continue;
        out.push({ x, z, h: rise });
      }
  }
  return out;
}

/** A declared rock feature where a sheer face is the story (the lead: "a real gorge / cliff only as a declared
 *  feature"): the validator's face rule exempts it. */
export interface ReliefFeature {
  kind: 'gorge' | 'cliff';
  name: string;
  rect: Rect;
}
/**
 * The ascent's declared rock features: every fall (± 12 m: the fall's gorge), the close-quarters cuts (the slot ravine
 * and the free cut, ± 4 m), the rock behind the spawn gate, the river's little gorge under the spawn rise (from the
 * gate's water arch to where its banks fall under 4 m), the level's edge (20 m), and — until they are carved — the
 * shelf steps between the arenas' shelves (± 3 m of the step line; legs 2–4).
 */
export function reliefFeatures(info: ReliefInfo): { list: ReliefFeature[]; inFeature: (x: number, z: number) => boolean; ribExempt: (x: number, z: number) => boolean } {
  const L = info.layout;
  const B = L.bounds;
  const list: ReliefFeature[] = [];
  const { points, fallAfter } = layoutRiver(L);
  for (const k of fallAfter) {
    const f = points[k];
    list.push({ kind: 'gorge', name: `fall at (${f.x.toFixed(0)}, ${f.z.toFixed(0)})`, rect: { x0: f.x - 12, z0: f.z - 12, x1: f.x + 12, z1: f.z + 12 } });
  }
  for (const c of info.cuts) {
    const [w0, , , w3] = c.wall;
    const ln = c.lane;
    const rect = c.axis === 'z' ? { x0: w0 - 4, z0: ln.z0 - 4, x1: w3 + 4, z1: ln.z1 + 4 } : { x0: ln.x0 - 4, z0: w0 - 4, x1: ln.x1 + 4, z1: w3 + 4 };
    list.push({ kind: 'gorge', name: `cut ${c.name}`, rect });
  }
  const tv = info.tight;
  if (tv) {
    list.push({ kind: 'cliff', name: 'the rock behind the spawn gate (and where it meets the hillsides)', rect: { x0: B.x0, z0: B.z0, x1: B.x1, z1: tv.gateZ + 8 } });
    const sp = L.stops.find((q) => q.kind === 'spawn');
    if (sp) {
      const zTo = sp.centre[1] + 40;
      const rp = points.filter((p) => p.z >= tv.gateZ - 4 && p.z <= zTo);
      if (rp.length) {
        const xs = rp.map((p) => p.x);
        list.push({ kind: 'gorge', name: "the river's gorge under the spawn rise", rect: { x0: Math.min(...xs) - VALLEY_RIVER_W / 2 - 6, z0: tv.gateZ - 4, x1: Math.max(...xs) + VALLEY_RIVER_W / 2 + 6, z1: zTo } });
      }
    }
  }
  const J = journeyOf(L);
  if (J) {
    const lip = J.sideStream.points[J.sideStream.fallAt];
    list.push({ kind: 'gorge', name: "the pond's waterfall (the side stream's fall from its hanging valley)", rect: { x0: lip[0] - 12, z0: lip[2] - 12, x1: lip[0] + 12, z1: lip[2] + 12 } });
    const [fx, fz] = J.gap.from;
    const [gx, gz] = J.gap.to;
    list.push({ kind: 'gorge', name: 'the washed-out gap (the bench ends over the pool)', rect: { x0: Math.min(fx, gx) - 6, z0: Math.min(fz, gz) - 6, x1: Math.max(fx, gx) + 6, z1: Math.max(fz, gz) + 6 } });
  }
  // LEG 3's SLOT GORGE (the journey): the slot, its decks, bay and ramp; the rim's cliffs over the switchbacks and round
  // the bowl
  if (L.paths.some((p) => p.id === 'far-deck')) {
    const S = LEG3_SLOT;
    const R = S.rim;
    list.push({ kind: 'gorge', name: 'the slot gorge (its pit, decks and way back)', rect: { x0: S.bay.x0 - 2, z0: S.ramp.zTop - 4, x1: S.x + 4, z1: S.far.z1 + 3 } });
    list.push({ kind: 'cliff', name: "the slot's rim block (over the switchbacks and the bowl)", rect: { x0: R.block.x0 - 2, z0: R.block.z0 - 4, x1: R.block.x1 + 2, z1: R.block.z1 + 4 } });
    list.push({ kind: 'cliff', name: "the slot's west rim (its spur up the valley side)", rect: { x0: -60, z0: S.deck.z0 - 8, x1: R.west.x1 + 2, z1: S.far.z1 + 4 } });
    list.push({ kind: 'cliff', name: "the slot's west rim (its spur against the crest)", rect: { x0: B.x0, z0: S.deck.z0 - 16, x1: -60, z1: S.far.z1 + 4 } });
    list.push({ kind: 'cliff', name: "the bowl's river wall", rect: { x0: R.river.x0 - 2, z0: R.river.z0 - 4, x1: R.river.x1 + 3, z1: R.river.z1 + 3 } });
  }
  // LEG 4's TEMPLE HILL (the journey): the court, annex, far deck and its walk stand 10 m over the garden and the low
  // ground round them (the required gorge is the only way up); the gorge itself, its decks, bay and ramp
  if (info.layout.paths.some((p) => p.id === 'gorge-far')) {
    const J = LEG4_JOURNEY;
    const G = J.gorge;
    list.push({ kind: 'gorge', name: 'the temple gorge (its stair, decks, pit, bay and ramp)', rect: { x0: G.faces.west.x0 - 3, z0: G.stair.z0 - 2, x1: G.bay.x1 + 3, z1: G.far.z1 + 2 } });
    for (const r of gorgeRidgeRects()) list.push({ kind: 'cliff', name: `the gorge's ${r.side} ridge (sheer flanks)`, rect: { x0: r.x0 - 2, z0: r.z0 - 2, x1: r.x1 + 2, z1: r.z1 + 2 } });
    list.push({ kind: 'cliff', name: 'the temple hill (the court over the garden and the hilltop lip)', rect: { x0: J.a4.pad.x0 - 8, z0: J.a4.pad.z0 - 3, x1: J.a4.pad.x1 + 4, z1: J.a4.pad.z1 + 8 } });
    list.push({ kind: 'cliff', name: "the temple hill (the annex's and the far deck's edges)", rect: { x0: J.a4.pad.x1 - 2, z0: J.a4.pad.z0 - 3, x1: G.far.x1 + 3, z1: G.far.z1 + 3 } });
    list.push({ kind: 'cliff', name: "the temple hill (the far deck's walk)", rect: { x0: G.farExt.x0 - 3, z0: G.farExt.z0 - 3, x1: G.farExt.x1 + 3, z1: G.farExt.z1 + 4 } });
  }
  list.push(...(info.declared ?? []));
  list.push({ kind: 'cliff', name: 'the level edge', rect: { x0: B.x0, z0: B.z0, x1: B.x0 + 20, z1: B.z1 } });
  list.push({ kind: 'cliff', name: 'the level edge', rect: { x0: B.x1 - 20, z0: B.z0, x1: B.x1, z1: B.z1 } });
  list.push({ kind: 'cliff', name: 'the level edge', rect: { x0: B.x0, z0: B.z1 - 20, x1: B.x1, z1: B.z1 } });
  list.push({ kind: 'cliff', name: 'the level edge', rect: { x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z0 + 20 } });
  // THE STAIR CUTS (declared gorges): every stairs path's corridor (± 13 m of its centre line) — a carved notch, its walls
  // the gorge's
  // (and every CLIMBING path — one whose course crosses from one shelf to another: the thousand gates, the ravine —
  // climbs through the same kind of carved notch)
  const climbs = (q: AscentPath) => new Set(q.points.map((v) => info.shelfIndex(v[0], v[2]))).size > 1;
  const stairs = L.paths.filter((q) => q.stairs || climbs(q)).map((q) => q.points.map(pl));
  for (const st of stairs) {
    const xs = st.map((q) => q.x);
    const zs = st.map((q) => q.z);
    list.push({ kind: 'gorge', name: 'a stair cut', rect: { x0: Math.min(...xs) - 13, z0: Math.min(...zs) - 13, x1: Math.max(...xs) + 13, z1: Math.max(...zs) + 13 } });
  }
  const inStair = (x: number, z: number) => stairs.some((st) => st.some((q, k) => k + 1 < st.length && segNear(q.x, q.z, st[k + 1].x, st[k + 1].z, x, z).d < 13));
  // THE ESCARPMENTS (the three declared 'cliff' features): each containment line across the valley (± 3 m) from side
  // to side — a waterfall escarpment, its ends set 30 m into the sides' slide bands (beyond, the sides are slope)
  const g = info.grid;
  const onLine = (x: number, z: number) => {
    const i = clamp(Math.round((z - g.originZ) / g.cellSize), 0, g.rows - 1) * g.cols + clamp(Math.round((x - g.originX) / g.cellSize), 0, g.cols - 1);
    if (info.containD[i] >= 6) return false;
    // (across the floor and up the sides' flat strips to 30 m into the slide band: its ends set into the hillsides)
    const [xl, xr] = info.floorEdges(z);
    const e = info.slopeEnd(z) + 30;
    if (x < xl - e || x > xr + e) return false;
    // (± 3 m of the line; at each END, ± 6 m: there, up in the crest country, the line's face meets the carved hillside
    // filled at 69° beyond it — the seam stood as a 7.2 m step 4 m off the line, (−65, 156…162) on 11 seeds)
    return info.containD[i] < 3 || x < xl - e + 4 || x > xr + e - 4;
  };
  for (const ga of info.arenaGroups) list.push({ kind: 'cliff', name: `the escarpment above shelf ${ga}`, rect: { x0: B.x0, z0: B.z0, x1: B.x0, z1: B.z0 } });
  // THE CASCADE GORGE (the user's: the river cascades past the Hollow Ronin's shrine): the river's course ± its
  // half-width + 8 m between the first fall above the pond and the spring — its banks are the gorge's walls
  const fallZs = [...fallAfter].map((k) => points[k].z).filter((z) => z > L.pond.centre[1] + L.pond.rz);
  if (fallZs.length) {
    const z0 = Math.min(...fallZs) - 4;
    for (let k = 0; k + 1 < points.length; k++) {
      const a = points[k];
      const b2 = points[k + 1];
      if (Math.max(a.z, b2.z) < z0) continue;
      const hw = riverWidthAt(L, a.z) / 2 + 8;
      list.push({ kind: 'gorge', name: 'the cascade gorge', rect: { x0: Math.min(a.x, b2.x) - hw, z0: Math.min(a.z, b2.z) - hw, x1: Math.max(a.x, b2.x) + hw, z1: Math.max(a.z, b2.z) + hw } });
    }
  }
  // THE HILLTOP'S EDGE (the open sky behind the Shogun's court: the ground falls away past its last terrace — a drop,
  // a kill volume under it); the temple's own ground — the open stair, its retaining terraces, the hillsides beside
  // it — is no cliff (the step up to the court is natural hillside, carved like any other)
  const te = templeEdge(info);
  if (te) list.push({ kind: 'cliff', name: "the hilltop's edge", rect: te.drop });
  // (a gorge's rect ± one grid cell: where carveSteps' fill meets a declared gorge's wall the seam stands one cell out —
  // the 7.2 m step beside the cascade gorge)
  const inRect = (x: number, z: number) => list.some((f) => { const m = f.kind === 'gorge' ? 2 : 0; return f.name !== 'a stair cut' && !f.name.startsWith('the escarpment') && x >= f.rect.x0 - m && x <= f.rect.x1 + m && z >= f.rect.z0 - m && z <= f.rect.z1 + m; });
  // (the no-blade rule exempts the gorges and the escarpments — NOT the stair cuts: a cut wall's top is no knife either,
  // the lead's a2-line frame)
  // (the no-blade rule exempts only the escarpments' bands and the falls' own faces — a knife inside a declared gorge
  // is still a knife in the player's eye: the lead, the gap's bench end)
  // (and the rock BEHIND the spawn's closed gate and the level's edge: beyond the playable edge, out of every view)
  const inFall = (x: number, z: number) => list.some((f) => f.name.startsWith('fall at') || f.name.startsWith("the pond's waterfall") || f.name.startsWith('the rock behind the spawn gate') || f.name === 'the level edge' ? x >= f.rect.x0 && x <= f.rect.x1 && z >= f.rect.z0 && z <= f.rect.z1 : false);
  // (the slot gorge's rim corners stand over two low sides at once — the bench and the pit — as a line's corners do)
  // (the Empress's rims: sheer behind her court — the journey only)
  if (journeyOf(L)) for (const r of EMPRESS_RIMS.rects) list.push({ kind: 'cliff', name: "the Empress's rim (sheer)", rect: { x0: r.x0 - 2, z0: r.z0 - 2, x1: r.x1 + 2, z1: r.z1 + 2 } });
  // (the cliff at her back gate's east side, once reshaped: `applyEmpressGround`)
  if (info.empressGround) {
    list.push({ kind: 'cliff', name: "the hill at the Empress's back gate", rect: { x0: EMPRESS_GROUND.nose.x0 - 2, z0: EMPRESS_GROUND.nose.z0 - 4, x1: EMPRESS_GROUND.nose.x1 + 4, z1: EMPRESS_GROUND.nose.z1 + 4 } });
    // (the faces under and behind the west wing: from her north yard up to the row at 41, and from it up to the rim)
    const B = EMPRESS_GROUND.buried;
    list.push({ kind: 'cliff', name: "the face under the Empress's west wing", rect: { x0: B.x0 - 2, z0: B.z - 4, x1: B.x1 + 2, z1: B.z + 4 } });
  }
  // (the valley behind the spawn's gate, once reshaped: outside play behind the closed gate — its slopes and spurs are
  // declared; the 'valley' line judges that nobody gets there)
  if (info.spawnValley) list.push({ kind: 'cliff', name: 'the valley behind the spawn gate (outside play)', rect: { x0: SPAWN_REAR.x0, z0: info.layout.bounds.z0 - 4, x1: SPAWN_REAR.x1, z1: SPAWN_REAR.z1 } });
  // (the forest loop's bench cut and the ground graded under the loop: `applyForestLoop`)
  if (info.forestLoop) list.push({ kind: 'cliff', name: "the forest loop's bench, its shelf and grade", rect: { x0: -68, z0: 586, x1: 4, z1: 640 } });
  // (the fortress's ground: the east ward's west rock — the shelf and the plug as one knife ridge — `applyFortressGround`)
  if (info.fortressGround) list.push({ kind: 'cliff', name: "the east ward's west rock (the fortress)", rect: { x0: FORTRESS_GROUND.rock.x0 - 4, z0: FORTRESS_GROUND.rock.z0 - 4, x1: FORTRESS_GROUND.rock.x1 + 4, z1: FORTRESS_GROUND.rock.z1 + 4 } });
  // (the valley's head, variant B, once reshaped: every edited rect is declared rock — `applyValleyHead`)
  // (the valley's edges over legs 1–3, once raised: the rim's outer faces, declared — `applyValleyEdges`)
  if (info.valleyEdges) for (const r of valleyEdgesFootprint()) list.push({ kind: 'cliff', name: "the valley's edges (raised crest)", rect: { x0: r.x0 - 4, z0: r.z0, x1: r.x1 + 4, z1: r.z1 } });
  if (info.valleyHead) for (const r of info.valleyHead.rects) list.push({ kind: 'cliff', name: "the valley's head (variant B)", rect: { x0: r.x0 - 4, z0: r.z0 - 4, x1: r.x1 + 4, z1: r.z1 + 4 } });
  // (leg 4's summit behind the hall, once raised: its sheer faces and tapered shoulders are declared cliffs — the validator
  // reads them here; the relief's own passes ran before it and never see it)
  if (info.summitRaised) {
    const T = TEMPLE_SUMMIT.summit;
    list.push({ kind: 'cliff', name: "the temple's summit (sheer faces, tapered shoulders)", rect: { x0: T.x0 - 4, z0: 852, x1: T.x1 + 4, z1: T.z1 + 4 } });
  }
  // (the Ronin's exit rim on the journey: the cheek west of seal 3's west post, raised to A3's floor + 15 — `roninExitRim`)
  if (info.layout.paths.some((p) => p.id === 'far-deck')) list.push({ kind: 'cliff', name: "the Ronin's exit rim (the cheek west of seal 3)", rect: { x0: A3_EXIT_SEAL.x0 - 4.7, z0: A3_EXIT_SEAL.z0 - 1, x1: A3_EXIT_SEAL.x0, z1: A3_EXIT_SEAL.z1 + 1 } });
  const slotG = list.filter((f) => /^the slot|^the bowl's river wall|^the temple (gorge|hill)|^the temple's summit|^the Empress's rim|^the Ronin's exit rim|^the valley's head|^the east ward's west rock|^the valley's edges|^the cliff by the falls camp|^the clearing for the den: solid cliff corner/.test(f.name));
  const inSlotG = (x: number, z: number) => slotG.some((f) => x >= f.rect.x0 && x <= f.rect.x1 && z >= f.rect.z0 && z <= f.rect.z1);
  // (on a stretched journey the query is in the stretched coordinates: the shapes are read at the old z; a post-stretch edit's
  // own faces are declared by it)
  const zo = info.zOld ?? ((z: number) => z);
  const extra = info.extraFeature;
  return {
    list,
    inFeature: (x, z) => {
      const q = zo(z);
      return inRect(x, q) || onLine(x, q) || inStair(x, q) || (extra ? extra(x, z) : false);
    },
    ribExempt: (x, z) => {
      const q = zo(z);
      return inFall(x, q) || onLine(x, q) || inSlotG(x, q);
    },
  };
}

/** The road bench's numbers: the bench reaches 0.6 m beyond the path's edge each side; the uphill cut bank rises at 60°,
 *  the downhill shoulder falls at 34°. */
export const BENCH = { margin: 0.6, cutDeg: 60, fillDeg: 34, reach: 6 } as const;
/**
 * THE ROAD IS CARVED (1A-2, the lead's ruling): every path is a CUT-AND-FILL BENCH — level across its width + 0.6 m each
 * side at the path's own height; uphill of it a cut bank rising at 60° until it meets the ground (on the valley floor a
 * few decimetres, into a toe up to 1.5 m); downhill a shoulder falling at 34° until it meets the ground. Over water (the
 * bridges, the ford, the stepping stones) the ground is left to the river; within 22 m of a hard line and in the declared
 * gorges / cuts the ground stays as the containment rule set it. Runs after the carve and the roughening.
 */
export function benchRoads(tc: TerrainComposer, info: ReliefInfo, water: readonly River[]): void {
  const H = tc.heights;
  const C = tc.cols;
  const R = tc.rows;
  const cs = tc.cellSize;
  const idx = water.map((w) => new RiverIndex(w, 8));
  const feats = reliefFeatures(info);
  const pads = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const tCut = Math.tan((BENCH.cutDeg * Math.PI) / 180);
  const tFill = Math.tan((BENCH.fillDeg * Math.PI) / 180);
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const i = r * C + c;
      const d = info.pathD[i];
      if (!(d < BENCH.margin + BENCH.reach) || !tc.inClip(i)) continue;
      const x = tc.originX + c * cs;
      const z = tc.originZ + r * cs;
      // (not at the hard lines — a stair's cut walls and rims stay as the containment rule set them — nor in a declared
      // gorge / cut)
      if (info.containD[i] < 22 || feats.inFeature(x, z)) continue;
      // (the pond and its island: the crossing is bridges and stones over the water — the island's mound stays)
      const pd = info.layout.pond;
      if (((x - pd.centre[0]) / (pd.rx + 6)) ** 2 + ((z - pd.centre[1]) / (pd.rz + 6)) ** 2 < 1) continue;
      // (pads and annexes keep their own flat height)
      if (pads.some((q) => x >= q.x0 - 1 && x <= q.x1 + 1 && z >= q.z0 - 1 && z <= q.z1 + 1)) continue;
      if (idx.some((w) => {
        const h = w.sample(x, z);
        return !!h && h.dist <= h.halfWidth + 1.5;
      }))
        continue;
      const y = info.pathY[i];
      const e = Math.max(0, d - BENCH.margin);
      if (e <= 0) H[i] = y;
      else if (H[i] > y) H[i] = Math.min(H[i], y + e * tCut);
      else H[i] = Math.max(H[i], y - e * tFill);
    }
}

/**
 * MATERIAL PER BAND (the captain: "the slide band reads as a hillside"; the lead's mix), in the terrain's paint channel
 * (TerrainData.paint, World Art's hint: 0 earth, 1 grass, 2 rock, 3 shore, 4 path): ground ≤ 35° grass; the toe's crease
 * (35–50°) earth; the slide band (> 50°) mostly GRASS and EARTH in noisy contour-following strata (≈ 55 % grass, 30 %
 * earth) with ROCK only as broken horizontal outcrop bands (≈ 15 %: a band every ≈ 8 m of height, 1.2 m thick, broken by
 * noise — 2–4 per side, never a sheet); the path and the shore keep their paint. A steep grassy slope is told from a
 * meadow by the heightfield's normal (World Art shades by it).
 */
export function paintSlopes(tc: TerrainComposer): { grass: number; earth: number; rock: number } {
  const C = tc.cols;
  const R = tc.rows;
  const cs = tc.cellSize;
  const H = tc.heights;
  const n = { grass: 0, earth: 0, rock: 0 };
  for (let r = 1; r < R - 1; r++)
    for (let c = 1; c < C - 1; c++) {
      const i = r * C + c;
      const p = tc.paint[i];
      if (p === 3 || p === 4) continue;
      const gx = (H[i + 1] - H[i - 1]) / (2 * cs);
      const gz = (H[i + C] - H[i - C]) / (2 * cs);
      const deg = (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
      const x = tc.originX + c * cs;
      const z = tc.originZ + r * cs;
      if (deg <= 35) tc.paint[i] = 1;
      else if (deg <= 50) tc.paint[i] = 0;
      else {
        // contour strata: the height (wobbled) through bands; rock where a band's 1.2 m and the break noise agree
        const hw = H[i] + 1.5 * valueNoise(x / 11, z / 11, 433);
        const band = ((hw % 8) + 8) % 8;
        const rock = band < 1.2 && valueNoise(x / 9, z / 9, 435) > -0.35;
        tc.paint[i] = rock ? 2 : valueNoise(x / 6 + hw / 3, z / 6, 437) > -0.25 ? 1 : 0;
        if (tc.paint[i] === 1) n.grass++;
        else if (tc.paint[i] === 0) n.earth++;
        else n.rock++;
      }
    }
  return n;
}

/**
 * THE SLOPE FOREST (the lead: "real trees on the slopes, as decor only"): the valley sides' toe and slide band carry the
 * leg's own species as COLLIDER-LESS decor tagged 'slope' — leg 1 bamboo canes (the floor's kind and scale, 8–12 m) with
 * a sakura here and there on the toe; leg 2 sakura / summer; leg 3 maple; leg 4 bamboo. Density ≈ 0.30 canes / m² at the
 * toe, thinning with the height over the shelf to ≈ 0.05 near the slide band's top, in noise clumps with gaps (a ragged
 * canopy line); trees (not canes) at a sixth of that. Nothing on the crest zone (open scrub: the look-up test), on paths,
 * pads, water, the declared rock features, or walkable ground (the floor's forest is `plantPreviewForest`'s). Every item
 * is decor only: the floor's cane rules (density caps, clumps, thicket zones) are for walkable ground; on the slopes the
 * rule is "no solid, no zone". Returns the counts per kind.
 */
export function plantSlopeForest(b: LevelBuilder, info: ReliefInfo, rng: Rng, only?: (x: number, z: number) => boolean, thin?: (x: number, z: number) => number): Record<string, number> {
  const L = info.layout;
  const t = b.terrain;
  const feats = reliefFeatures(info);
  const legEnds = L.stops.filter((q) => q.boss && q.pad).map((q) => q.pad!.z1).sort((p, q) => p - q);
  const legOf = (z: number) => Math.min(4, 1 + legEnds.filter((e) => z > e).length); // (north of the Shogun's pad is still leg 4)
  const pads = L.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const wet = b.rivers.map((rv) => new RiverIndex(rv, 10));
  const top = CARVE.toeRise + CARVE.slideRise;
  const counts: Record<string, number> = {};
  const add = (kind: TreeKind, x: number, z: number, scale: number, tag = 'slope') => {
    const yaw = rng.range(0, Math.PI * 2);
    // (the budget's falloff — `undergrowthFalloff` — by a hash of the position: the stream is not disturbed)
    if (thin) {
      const keep = thin(x, z);
      if (keep < 1 && ((Math.imul(Math.round(x * 97) | 0, 73856093) ^ Math.imul(Math.round(z * 97) | 0, 19349663)) >>> 0) / 4294967296 >= keep) return;
    }
    b.decorAt(kind, x, z, { scale, yaw, y: b.th(x, z), tag });
    counts[kind] = (counts[kind] ?? 0) + 1;
  };
  const cs = 2;
  for (let z = t.originZ + 1; z < t.originZ + (t.rows - 1) * t.cellSize - 1; z += cs)
    for (let x = t.originX + 1; x < t.originX + (t.cols - 1) * t.cellSize - 1; x += cs) {
      if (only && !only(x, z)) continue; // (a per-leg pass: its leg's cells only)
      const sl = b.hf.slopeDeg(x, z);
      if (sl < 46 || sl > 70) continue; // the toe's crease and the slide band (walkable ground keeps the floor's forest and its rules)
      const gi = Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
      if (info.pathD[gi] < 3 || feats.inFeature(x, z)) continue;
      if (pads.some((p) => x > p.x0 - 2 && x < p.x1 + 2 && z > p.z0 - 2 && z < p.z1 + 2)) continue;
      if (wet.some((w) => {
        const h = w.sample(x, z);
        return !!h && h.dist <= h.halfWidth + 2;
      }))
        continue;
      const rise = b.th(x, z) - info.shelf(x, z);
      const f = clamp(rise / top, 0, 1);
      if (rise < 0.5 || rise > top - 5) continue; // the crest zone (its last 5 m) stays open scrub
      const clump = clamp(0.6 + 0.8 * valueNoise(x / 7, z / 7, 611), 0, 1.4);
      // (≈ 0.30 / m² low thinning upward, never under 0.12 / m² on the band's lower half nor 0.05 on its upper half)
      const perM2 = 0.05 + 0.25 * Math.pow(1 - f, 1.6);
      const leg = legOf(z);
      const canes = leg === 1 || leg === 4;
      // (trees on legs 2–3: a third of the canes' count — the lead: "the upper valley sides are still bare above the tree
      // line": a thin layer to the crest)
      let e = Math.max(perM2 * clump, f < 0.5 ? 0.12 : 0.05) * cs * cs * (canes ? 1 : 1 / 3);
      let n = Math.floor(e);
      e -= n;
      if (rng.next() < e) n++;
      for (let k = 0; k < Math.min(n, 3); k++) {
        const px = x + rng.range(-1, 1);
        const pz = z + rng.range(-1, 1);
        if (b.hf.slopeDeg(px, pz) < 46) continue; // (never on walkable ground: the floor's rules hold there)
        if (leg === 1) {
          // spring: SAKURA GROVES (clumps of 5–12 where the grove noise is high) on the lower slopes, bamboo above
          if (rise < 12 && valueNoise(x / 13, z / 13, 613) > 0.35) {
            if (rng.chance(0.35)) add('blossom', px, pz, rng.range(0.75, 1.05));
          } else add('bamboo', px, pz, rng.range(0.9, 1.3));
        } else if (leg === 4) add('bamboo', px, pz, rng.range(0.9, 1.3));
        else if (leg === 3) add('maple', px, pz, rng.range(0.75, 1.1));
        else {
          const lt = clamp((z - legEnds[0]) / Math.max(1, (legEnds[1] ?? z) - legEnds[0]), 0, 1);
          if (valueNoise(x / 15, z / 15, 95) * 0.5 + 0.5 > lt * 1.3 - 0.15) add('blossom', px, pz, rng.range(0.75, 1.05));
          else add('maple', px, pz, rng.range(0.75, 1.1), 'slope summer');
        }
      }
    }
  return counts;
}

/**
 * EVERY SHEER FACE OUTSIDE A DECLARED FEATURE BECOMES SLOPE (legs 2–4, the lead's ruling): the foot of any 2 m step steeper
 * than CARVE_FILL_DEG is filled up to that pitch (the higher ground stays; the slope reaches out over the lower ground),
 * repeated until nothing moves. Inside the declared features (the three escarpments on the valley floor, the stair cuts,
 * the cuts, the falls, the gate's rock, the level edge) the faces stay; pads, paths and water are never raised. Where a
 * shelf step runs up a valley side it becomes a ≈ 64° slope meeting the side's slide band in a gully ≥ 53°.
 */
export const CARVE_FILL_DEG = 69; // (a gully where it meets a 59–65° slide band still falls > 55°)
export function carveSteps(tc: TerrainComposer, info: ReliefInfo, water: readonly River[]): number {
  const H = tc.heights;
  const C = tc.cols;
  const R = tc.rows;
  const cs = tc.cellSize;
  const feats = reliefFeatures(info);
  const lim = Math.tan((CARVE_FILL_DEG * Math.PI) / 180) * cs;
  const idx = water.map((w) => new RiverIndex(w, 8));
  const pads = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const fixed = new Uint8Array(C * R);
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const i = r * C + c;
      const x = tc.originX + c * cs;
      const z = tc.originZ + r * cs;
      // (the level edge is a feature for the face rule only: its foot fills like any other — a pocket would stay there)
      const B = info.layout.bounds;
      const nearEdge = Math.min(x - B.x0, B.x1 - x, z - B.z0, B.z1 - z) < 22 && z > (info.tight ? info.tight.gateZ + 8 : -Infinity);
      if (!tc.inClip(i) || info.pathD[i] < 3 || (!nearEdge && feats.inFeature(x, z)) || pads.some((p) => x >= p.x0 - 1 && x <= p.x1 + 1 && z >= p.z0 - 1 && z <= p.z1 + 1)) fixed[i] = 1;
      else if (idx.some((w) => {
        const h = w.sample(x, z);
        return !!h && h.dist <= h.halfWidth + 3;
      }))
        fixed[i] = 1;
      else {
        // (the pond and its shore + 3 m)
        const pd = info.layout.pond;
        if (((x - pd.centre[0]) / (pd.rx + 3)) ** 2 + ((z - pd.centre[1]) / (pd.rz + 3)) ** 2 < 1) fixed[i] = 1;
      }
    }
  let moved = 0;
  let changed = 1;
  // (the same sweeps in the same order; a vertex is re-tested only when a neighbour rose since it was last tested — a
  // vertex whose neighbours have not changed would fail the same test again — so the result is identical, the passes
  // after the first touch only the moving front)
  const dirty = new Uint8Array(C * R).fill(1);
  for (let pass = 0; pass < 60 && changed; pass++) {
    changed = 0;
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) {
        const i = r * C + c;
        if (fixed[i] || !dirty[i]) continue;
        dirty[i] = 0;
        let m = -Infinity;
        if (c > 0) m = Math.max(m, H[i - 1]);
        if (c < C - 1) m = Math.max(m, H[i + 1]);
        if (r > 0) m = Math.max(m, H[i - C]);
        if (r < R - 1) m = Math.max(m, H[i + C]);
        if (m - H[i] > lim + 1e-6) {
          H[i] = m - lim;
          changed++;
          moved++;
          if (c > 0) dirty[i - 1] = 1;
          if (c < C - 1) dirty[i + 1] = 1;
          if (r > 0) dirty[i - C] = 1;
          if (r < R - 1) dirty[i + C] = 1;
        }
      }
  }
  // NO BLADE (the lead's no-rib rule): outside the declared features, a vertex whose two opposite neighbours both fall
  // away steeper than 58° comes down to the higher of them + that pitch — the crest rounds over, never a fin
  {
    const rl = Math.tan((58 * Math.PI) / 180) * cs;
    for (let pass = 0; pass < 6; pass++)
      for (let r = 1; r < R - 1; r++)
        for (let c = 1; c < C - 1; c++) {
          const i = r * C + c;
          if (fixed[i]) continue;
          const ew = Math.max(H[i - 1], H[i + 1]);
          const ns = Math.max(H[i - C], H[i + C]);
          const ewD = Math.min(H[i] - H[i - 1], H[i] - H[i + 1]);
          const nsD = Math.min(H[i] - H[i - C], H[i] - H[i + C]);
          if (ewD > rl) H[i] = ew + rl;
          else if (nsD > rl) H[i] = ns + rl;
          else continue;
          moved++;
        }
  }
  // NO SLOT, NO PIT (the escarpments included): a vertex whose two opposite neighbours (N and S, or E and W) both stand
  // ≥ 3 m over it — a one-cell trench or a pit a label's tongue left — comes up to the lower of the pair
  const pathOrPad = (i: number) => {
    const c = i % C;
    const x = tc.originX + c * cs;
    const z = tc.originZ + ((i - c) / C) * cs;
    return info.pathD[i] < 1 || pads.some((p) => x >= p.x0 - 1 && x <= p.x1 + 1 && z >= p.z0 - 1 && z <= p.z1 + 1) || idx.some((w) => {
      const h = w.sample(x, z);
      return !!h && h.dist <= h.halfWidth + 3;
    });
  };
  for (let pass = 0; pass < 4; pass++) {
    for (let r = 1; r < R - 1; r++)
      for (let c = 1; c < C - 1; c++) {
        const i = r * C + c;
        const ew = Math.min(H[i - 1], H[i + 1]);
        const ns = Math.min(H[i - C], H[i + C]);
        const up = Math.max(ew, ns);
        if (up - H[i] < 3 || !tc.inClip(i) || pathOrPad(i)) continue;
        H[i] = up;
        moved++;
      }
  }
  return moved;
}

/** The no-RIB rule (the lead): a terrain blade — a vertex whose two opposite neighbours (E/W, N/S or a diagonal) both fall away
 *  steeper than 60° (> 3.46 m over 2 m) — anywhere outside the declared features. Returns the blades found. */
export function terrainRibs(level: Level, exempt: (x: number, z: number) => boolean): { x: number; z: number; drop: number }[] {
  const t = level.terrain;
  const C = t.cols;
  const R = t.rows;
  const H = t.heights;
  const lim = Math.tan((60 * Math.PI) / 180) * t.cellSize;
  const out: { x: number; z: number; drop: number }[] = [];
  for (let r = 1; r < R - 1; r++)
    for (let c = 1; c < C - 1; c++) {
      const i = r * C + c;
      const ew = Math.min(H[i] - H[i - 1], H[i] - H[i + 1]);
      const ns = Math.min(H[i] - H[i - C], H[i] - H[i + C]);
      // (and the DIAGONALS: a ridge running NE–SW is a blade too — the a2-line frame's peak; over √2 cells)
      const d1 = Math.min(H[i] - H[i - C - 1], H[i] - H[i + C + 1]) / Math.SQRT2;
      const d2 = Math.min(H[i] - H[i - C + 1], H[i] - H[i + C - 1]) / Math.SQRT2;
      const drop = Math.max(ew, ns, d1, d2);
      if (drop <= lim) continue;
      const x = t.originX + c * t.cellSize;
      const z = t.originZ + r * t.cellSize;
      if (exempt(x, z)) continue;
      out.push({ x, z, drop });
    }
  return out;
}

/**
 * THE ESCARPMENTS' ART (the lead: "it reads as a block standing on the floor"): along each containment line
 *  - a TALUS FOOT on the low side: fans 0.5–1.5 m high reaching 2–6 m out (noise: depths vary, the foot line wanders),
 *    concave — walkable, and counted by the rims as the highest reachable ground (they lift the top to keep the margin);
 *  - a ROLLING TOP on the upper side: the shelf 3–20 m behind the lip rises 0–1.8 m in noise swells (raise only), so
 *    the skyline over the lip is not a mesa's ruler line;
 * paths, pads, water and the stair cuts are left alone. Returns the vertices changed.
 */
export function escarpmentArt(tc: TerrainComposer, info: ReliefInfo, water: readonly River[]): number {
  const H = tc.heights;
  const C = tc.cols;
  const R = tc.rows;
  const cs = tc.cellSize;
  const idx = water.map((w) => new RiverIndex(w, 8));
  const L = info.layout;
  const pads = L.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const stairs = L.paths.filter((q) => q.stairs || new Set(q.points.map((v) => info.shelfIndex(v[0], v[2]))).size > 1).map((q) => q.points.map(pl));
  const pd = L.pond;
  // (not in the gorges — the falls, the cascade gorge, the cuts — nor under the sight lines to the hilltop)
  // (a stair cut's declared rect is its path's bounding box ± 13 m — far wider than the cut: the stairs themselves
  // are kept clear by distance below)
  const gorges = reliefFeatures(info).list.filter((f) => (f.kind === 'gorge' && f.name !== 'a stair cut') || f.name === 'the temple rock').map((f) => f.rect);
  const sights = sightLines(L);
  let n = 0;
  for (let r = 0; r < R; r++)
    for (let c = 0; c < C; c++) {
      const i = r * C + c;
      const cd = info.containD[i];
      if (cd > 20 || !tc.inClip(i)) continue;
      const x = tc.originX + c * cs;
      const z = tc.originZ + r * cs;
      if (sights.some(([ax, az, bx, bz]) => segNear(ax, az, bx, bz, x, z).d < 12)) continue;
      // (in a gorge — the falls' and the cascade's walls — only the upper stratum: raise-only above the lip, no talus
      // into the pools)
      const inGorge = gorges.some((g) => g.x0 <= x && x <= g.x1 && g.z0 <= z && z <= g.z1);
      if (info.pathD[i] < 2 || pads.some((p) => x >= p.x0 - 2 && x <= p.x1 + 2 && z >= p.z0 - 2 && z <= p.z1 + 2)) continue;
      if (((x - pd.centre[0]) / (pd.rx + 4)) ** 2 + ((z - pd.centre[1]) / (pd.rz + 4)) ** 2 < 1) continue;
      if (idx.some((w) => {
        const h = w.sample(x, z);
        return !!h && h.dist <= h.halfWidth + 3;
      }))
        continue;
      if (stairs.some((st) => st.some((q, k) => k + 1 < st.length && segNear(q.x, q.z, st[k + 1].x, st[k + 1].z, x, z).d < 6))) continue;
      const low = info.arenaGroups.includes(info.shelfIndex(x, z));
      if (low && inGorge) continue;
      if (low) {
        // the talus: a fan's reach 2–6 m and height 0.5–1.5 m from two noises along the line
        const reach = 2 + 4 * (0.5 + 0.5 * valueNoise(x / 9, z / 9, 811));
        if (cd > reach) continue;
        const ht = 0.5 + 1.0 * (0.5 + 0.5 * valueNoise(x / 6, z / 6, 813));
        const t = 1 - cd / reach;
        H[i] += ht * Math.pow(t, 1.6);
        n++;
      } else {
        if (cd < 1) continue;
        // an UPPER STRATUM where the band noise is high: above the sheer face a second rock band rises ≈ 60° for one
        // cell (2.5–4 m), then eases back down to the shelf over 6 m — a setback with a kink, out of every reach (it
        // stands above the lip), so the face reads as two strata and the skyline breaks into buttresses and notches
        const band = smoothstep(-0.15, 0.2, valueNoise(x / 11, z / 11, 821));
        const amp = band * (2.5 + 1.5 * (0.5 + 0.5 * valueNoise(x / 5, z / 5, 823)));
        const prof = cd < 3 ? 0.85 : cd < 5 ? 1 : Math.max(0, 1 - (cd - 5) / 6);
        const swell = Math.max(0, fbm(x, z, 817, 14, 2)) * 1.8 * smoothstep(3, 8, cd) * (1 - smoothstep(14, 20, cd));
        const up = Math.max(amp * prof, swell);
        if (up > 0.05) {
          H[i] += up;
          n++;
        }
      }
    }
  return n;
}

/** One escarpment face run (World Art's anchor data for rock meshes against the face): the lip (top edge) and the
 *  foot below it, point by point (≤ 4 m apart), with the face's height at each point. */
export interface EscarpmentFace {
  /** The arena whose hard line this is (its stop id). */
  arena: string;
  lip: [number, number, number][];
  foot: [number, number, number][];
  height: number[];
}

/**
 * THE ESCARPMENTS AS DATA: for each arena's hard line, the runs of the step between its shelf (and below) and the
 * shelves above — every upper-side vertex beside a low-side vertex, chained along the line (a run breaks where the
 * line breaks: the stair cut, the river, a gap > 6 m), thinned to ≤ 4 m spacing. Faces under 3 m (the river's notch, a
 * cut's floor) are left out.
 */
export function escarpmentFaces(terrain: TerrainData, layout: AscentLayout, info: ReliefInfo): EscarpmentFace[] {
  const C = terrain.cols;
  const R = terrain.rows;
  const cs = terrain.cellSize;
  const H = terrain.heights;
  const arenas = layout.stops.filter((s) => s.boss && s.pad).slice(0, -1);
  const out: EscarpmentFace[] = [];
  const lab = (c: number, r: number) => info.shelfIndex(terrain.originX + c * cs, terrain.originZ + r * cs);
  arenas.forEach((stop, k) => {
    const ga = info.arenaGroups[k];
    const pick = new Map<number, number>(); // upper vertex → its lowest low-side neighbour
    for (let r = 1; r < R - 1; r++)
      for (let c = 1; c < C - 1; c++) {
        if (lab(c, r) <= ga) continue;
        const i = r * C + c;
        let best = -1;
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (lab(c + dc, r + dr) > ga) continue;
          const j = (r + dr) * C + c + dc;
          if (best < 0 || H[j] < H[best]) best = j;
        }
        if (best >= 0 && H[i] - H[best] >= 3) pick.set(i, best);
      }
    const left = new Set(pick.keys());
    const nb = (i: number) => {
      const c = i % C;
      const r = (i - c) / C;
      const o: number[] = [];
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dc || dr) o.push((r + dr) * C + c + dc);
      return o;
    };
    while (left.size) {
      // start a run at an end: a vertex with at most one picked neighbour (or any, for a loop)
      let start = -1;
      for (const i of left) if (nb(i).filter((j) => left.has(j)).length <= 1) { start = i; break; }
      if (start < 0) start = left.values().next().value as number;
      const run: number[] = [];
      let cur = start;
      while (cur >= 0) {
        run.push(cur);
        left.delete(cur);
        const next = nb(cur).filter((j) => left.has(j));
        // (prefer the edge neighbour over the diagonal: the line walks cell by cell)
        const diag = (j: number) => (j % C !== cur % C && Math.floor(j / C) !== Math.floor(cur / C) ? 1 : 0);
        cur = next.length ? next.sort((a, b) => diag(a) - diag(b))[0] : -1;
      }
      if (run.length < 3) continue;
      const face: EscarpmentFace = { arena: stop.id, lip: [], foot: [], height: [] };
      const at = (i: number) => [terrain.originX + (i % C) * cs, terrain.originZ + Math.floor(i / C) * cs];
      let last = -1;
      run.forEach((i, n) => {
        // (≤ 4 m apart: keep a point when skipping it would leave a longer gap to the next)
        if (last >= 0 && n !== run.length - 1) {
          const [ax, az] = at(last);
          const [bx, bz] = at(run[n + 1]);
          if (Math.hypot(bx - ax, bz - az) <= 4) return;
        }
        last = i;
        const j = pick.get(i)!;
        const x = terrain.originX + (i % C) * cs;
        const z = terrain.originZ + Math.floor(i / C) * cs;
        const xf = terrain.originX + (j % C) * cs;
        const zf = terrain.originZ + Math.floor(j / C) * cs;
        face.lip.push([x, +H[i].toFixed(2), z]);
        face.foot.push([xf, +H[j].toFixed(2), zf]);
        face.height.push(+(H[i] - H[j]).toFixed(2));
      });
      out.push(face);
    }
  });
  return out;
}

/** The Empress pavilion's body height over A2's floor (the world coder's `crimson-pavilion`, `arenas.ts`). */
export const EMPRESS_PAVILION_H = 12.6;
/**
 * THE SOLIDS BEYOND A LINE that the air rule protects as landings (the Opus re-review of c6d6574: from past seal 1 the
 * closure missed the Empress pavilion's roof by 0.26 m from a terrace edge, and from the roof went on past seal 2):
 * A2's pavilion over its annex, its top at the court's y + EMPRESS_PAVILION_H. Each with the arena whose low side it
 * must be out of reach from.
 */
export function lineSolids(layout: AscentLayout): { arena: string; rect: Rect; top: number }[] {
  const a2 = layout.stops.find((q) => q.id === 'A2');
  return a2?.annex?.length ? [{ arena: 'A2', rect: a2.annex[0], top: a2.y + EMPRESS_PAVILION_H }] : [];
}

/** The horizontal margin (m) every hard-line pair keeps beyond the motor's air reach × AIR_SAFETY (the lead's ruling). */
export const AIR_MARGIN = 2;
/** The least rise (m) from a launch to a landing `gap` m away (edge to edge) that no long jump makes, with AIR_MARGIN
 *  to spare, from any run-up: > 4 m onto terrain always; lower when the gap is long. */
export function safeRise(gap: number, onto: 'solid' | 'terrain' = 'terrain'): number {
  const A = AIR_MIRROR;
  // (the largest over every run-up: the table is not monotone in run-up — 2 m beats 14 m at some rises)
  const tbl = onto === 'solid' ? A.maxSolid : A.maxTerrain;
  const row = A.rise.map((_, k) => Math.max(...tbl.map((rw) => rw[k])));
  // 'max' lookup: a rise in [r_k, r_k+1) reaches row[k]; safe from r_k up when every row[k..] × safety + margin ≤ gap
  let rho = 4.2;
  for (let k = A.rise.length - 1; k >= 0; k--) {
    if (row[k] * AIR_SAFETY + AIR_MARGIN <= gap) rho = A.rise[k];
    else break;
  }
  return rho;
}

/**
 * THE AIR CAPS: on the LOW side of every hard line (the arenas'), every standable cell within
 * AIR_REACH_MAX + 2 m of a standable cell beyond the line is lowered (never raised) until, for every such pair, the
 * rise S → T is at least `safeRise(gap)` — no long jump from it lands beyond (with AIR_MARGIN). Pads, path floors and
 * water are left alone. Returns the vertices lowered.
 */
export function airCaps(tc: TerrainComposer, info: ReliefInfo, water: readonly River[]): number {
  const H = tc.heights;
  const C = tc.cols;
  const R = tc.rows;
  const N = H.length;
  const cs = tc.cellSize;
  const L = info.layout;
  const idx = water.map((w) => new RiverIndex(w, 8));
  const wet = (x: number, z: number) => idx.some((w) => {
    const h = w.sample(x, z);
    return !!h && h.dist <= h.halfWidth + 1;
  });
  const pads = L.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const groups = info.arenaGroups;
  const label = new Int16Array(N);
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) label[r * C + c] = info.shelfIndex(tc.vx(c), tc.vz(r));
  // (standable by either test — the steepest neighbour step, or the central-difference slope the heightfield reports —
  // as the rims and the reach flood judge it)
  const standable = (i: number) => {
    const c = i % C;
    let m = 0;
    for (const j of [c > 0 ? i - 1 : -1, c < C - 1 ? i + 1 : -1, i - C, i + C]) if (j >= 0 && j < N) m = Math.max(m, Math.abs(H[i] - H[j]));
    if (m <= Math.tan((52 * Math.PI) / 180) * cs) return true;
    const gx = c > 0 && c < C - 1 ? (H[i + 1] - H[i - 1]) / (2 * cs) : 0;
    const gz = i - C >= 0 && i + C < N ? (H[i + C] - H[i - C]) / (2 * cs) : 0;
    if (Math.atan(Math.hypot(gx, gz)) <= (52 * Math.PI) / 180) return true;
    // (or any of the four cells round the vertex is ≤ 52°: the reach flood and the structures coder's 1 m closure stand
    // inside a cell, between vertices — a launch spot the vertex tests miss is still a launch spot)
    return cellStandable(H, C, R, cs, i);
  };
  // (the gap is measured as the distance less a cell: the disk reaches one cell further, so every pair within the air
  // reach by that measure is seen)
  // each disk offset with its safe rise precomputed (safeRise(edgeGap) is a pure function of the offset; computing it
  // per launch cell × offset rebuilt the air table's rows every call — most of this pass's time); one disk per kit
  const geomOf = new Map<string, { RAD: number; AR: number; disk: [number, number, number][] }>();
  const geom = (K: ReachKit) => {
    let g0 = geomOf.get(K.name);
    if (!g0) {
      const RAD = K.airMax + 2 + cs * Math.SQRT2;
      const AR = Math.ceil(RAD / cs);
      const disk: [number, number, number][] = [];
      for (let dr = -AR; dr <= AR; dr++) for (let dc = -AR; dc <= AR; dc++) if ((dr || dc) && Math.hypot(dr, dc) * cs <= RAD) disk.push([dr, dc, K.safeRise(edgeGap(dr, dc, cs))]);
      g0 = { RAD, AR, disk };
      geomOf.set(K.name, g0);
    }
    return g0;
  };
  // a coarse index of the far side's cells (BLK × BLK vertex blocks): a launch cell whose disk touches no block holding
  // a far cell has no pair, so its disk scan is skipped (the same caps: only empty scans are skipped)
  const BLK = 8;
  const BC = Math.ceil(C / BLK);
  const BR = Math.ceil(R / BLK);
  let lowered = 0;
  const cut = new Uint8Array(N);
  const declared = reliefFeatures(info).list.filter((f) => f.name !== 'a stair cut' && !f.name.startsWith('the escarpment')).map((f) => f.rect);
  const arenaStops = L.stops.filter((q) => q.boss && q.pad);
  const solidsBy = lineSolids(L).map((so) => {
    const st = arenaStops.find((q) => q.id === so.arena)!;
    return { ...so, ga: info.shelfIndex((st.pad!.x0 + st.pad!.x1) / 2, (st.pad!.z0 + st.pad!.z1) / 2) };
  });
  for (const ga of groups) {
    const stK = arenaStops.find((q) => info.shelfIndex((q.pad!.x0 + q.pad!.x1) / 2, (q.pad!.z0 + q.pad!.z1) / 2) === ga);
    const K = stK ? arenaKit(L, stK) : KIT_BASE;
    const { RAD, AR, disk } = geom(K);
    const solidsHere = solidsBy.filter((so) => so.ga === ga);
    // the far side's standable dry ground at its shelf's height, within RAD of the line
    const far = new Uint8Array(N);
    let any = false;
    for (let i = 0; i < N; i++) {
      if (label[i] <= ga || info.containD[i] > RAD + 4) continue;
      const x = tc.vx(i % C);
      const z = tc.vz(Math.floor(i / C));
      if (!standable(i) || (H[i] < info.shelf(x, z) - 2 && !info.graded?.[i]) || wet(x, z)) continue;
      far[i] = 1;
      any = true;
    }
    if (!any && !solidsHere.length) continue;
    const farBlock = new Uint8Array(BC * BR);
    for (let i = 0; i < N; i++) if (far[i]) farBlock[Math.floor(Math.floor(i / C) / BLK) * BC + Math.floor((i % C) / BLK)] = 1;
    const nearFar = (r: number, c: number): boolean => {
      const b0 = Math.max(0, Math.floor((r - AR) / BLK));
      const b1 = Math.min(BR - 1, Math.floor((r + AR) / BLK));
      const a0 = Math.max(0, Math.floor((c - AR) / BLK));
      const a1 = Math.min(BC - 1, Math.floor((c + AR) / BLK));
      for (let br = b0; br <= b1; br++) for (let bc = a0; bc <= a1; bc++) if (farBlock[br * BC + bc]) return true;
      return false;
    };
    // (the launch cells: the low side's ground a walker reaches from its paths and pads — never a crest above a slide
    // band, which nobody stands on — the reach flood then judges the rest, jumps included)
    const walk = new Uint8Array(N);
    const q: number[] = [];
    for (let i = 0; i < N; i++) {
      if (label[i] > ga || !standable(i)) continue;
      const x = tc.vx(i % C);
      const z = tc.vz(Math.floor(i / C));
      if (info.pathD[i] <= 2 || pads.some((p) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1)) {
        walk[i] = 1;
        q.push(i);
      }
    }
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      const c = i % C;
      for (const j of [c > 0 ? i - 1 : -1, c < C - 1 ? i + 1 : -1, i - C, i + C]) {
        if (j < 0 || j >= N || walk[j] || label[j] > ga || !standable(j) || Math.abs(H[j] - H[i]) > 1.6) continue;
        walk[j] = 1;
        q.push(j);
      }
    }
    // (and every vertex next to a launch cell: the surface a body stands on between vertices rises to the highest
    // corner of its cell — capping the walked vertices alone leaves a steep corner above them as a launch height)
    const launch = new Uint8Array(walk);
    for (let i = 0; i < N; i++) {
      if (!walk[i]) continue;
      const c = i % C;
      for (const j of [c > 0 ? i - 1 : -1, c < C - 1 ? i + 1 : -1, i - C, i + C, c > 0 ? i - C - 1 : -1, c < C - 1 ? i - C + 1 : -1, c > 0 ? i + C - 1 : -1, c < C - 1 ? i + C + 1 : -1])
        // (never a vertex on or by the line itself — a face's top edge carries the low side's label too, and capping it
        // would lower the line)
        // (and only the corner just above a walked vertex — ≤ 2.5 m over it — never the hillside beyond)
        if (j >= 0 && j < N && label[j] <= ga && info.containD[j] > 2 * cs + 0.01 && H[j] - H[i] <= 2.5) launch[j] = 1;
    }
    for (let i = 0; i < N; i++) {
      if (!launch[i]) continue;
      const c = i % C;
      const r = (i - c) / C;
      const x = tc.vx(c);
      const z = tc.vz(r);
      if (info.pathD[i] <= PATH_SHOULDER + 0.5 || pads.some((p) => x >= p.x0 - 1 && x <= p.x1 + 1 && z >= p.z0 - 1 && z <= p.z1 + 1) || wet(x, z)) continue;
      let cap = Infinity;
      if (any && nearFar(r, c))
        for (const [dr, dc, rise] of disk) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
          const j = rr * C + cc;
          if (!far[j]) continue;
          cap = Math.min(cap, H[j] - rise);
        }
      // (the solids beyond the line: edge to edge — the launch cell's far edge to the solid's nearest point)
      for (const so of solidsHere) {
        const R0 = so.rect;
        const ddx = Math.max(R0.x0 - x, 0, x - R0.x1);
        const ddz = Math.max(R0.z0 - z, 0, z - R0.z1);
        const dd = Math.hypot(ddx, ddz);
        if (dd > RAD) continue;
        const gap = Math.max(0, dd - (dd > 0 ? (cs / 2) * ((Math.abs(ddx) + Math.abs(ddz)) / dd) : 0));
        cap = Math.min(cap, so.top - K.safeRise(gap, 'solid'));
      }
      if (cap < H[i]) {
        H[i] = cap;
        cut[i] = 1;
        lowered++;
      }
    }
    // (no face left where a cap meets the slope above it: from every lowered cell the ground round it, on the same
    // side, falls to it at ≤ 65° — the hillside behind leans back instead of standing over the cut as a wall; the
    // declared rock features keep their faces)
    const STEP = Math.tan((65 * Math.PI) / 180) * cs;
    const q2: number[] = [];
    for (let i = 0; i < N; i++) if (cut[i] && label[i] <= ga) q2.push(i);
    for (let h = 0; h < q2.length; h++) {
      const i = q2[h];
      const c = i % C;
      for (const j of [c > 0 ? i - 1 : -1, c < C - 1 ? i + 1 : -1, i - C, i + C]) {
        if (j < 0 || j >= N || label[j] > ga || H[j] <= H[i] + STEP || info.pathD[j] <= PATH_SHOULDER + 0.5) continue;
        const x = tc.vx(j % C);
        const z = tc.vz(Math.floor(j / C));
        if (declared.some((f) => x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) || pads.some((p) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1)) continue;
        H[j] = H[i] + STEP;
        q2.push(j);
      }
    }
  }
  return lowered;
}

// ---------------------------------------------------------------------------------------------- the temple ground
/** The open stair up to the Shogun's court: the climbing stairs from the temple gate's plaza (the forecourt) to the last
 *  arena's pad — the widest is the central flight, the others its flanks — in the central flight's frame (along = up
 *  the stair, lat = across it). Null when the layout has no such stair. */
export function templeStair(info: ReliefInfo): {
  ax: number; az: number; ux: number; uz: number; foot: number; top: number; y0: number; y1: number;
  central: [number, number]; flanks: [number, number][];
  benches: { lat0: number; lat1: number; a0: number; a1: number; y: number }[];
} | null {
  const L = info.layout;
  const gate = L.stops.find((s) => s.kind === 'gate' && s.pad);
  const a4 = L.stops.filter((s) => s.boss && s.pad).slice(-1)[0];
  if (!gate || !a4) return null;
  const gp = gate.pad!;
  const ap = a4.pad!;
  const on = (p: Rect, v: [number, number, number], m = 3) => v[0] >= p.x0 - m && v[0] <= p.x1 + m && v[2] >= p.z0 - m && v[2] <= p.z1 + m;
  const flights = L.paths.filter((q) => q.stairs && q.points.length >= 2 && on(gp, q.points[0], 4) && on(ap, q.points[q.points.length - 1], 1));
  if (!flights.length) return null;
  const c = [...flights].sort((p, q) => q.width - p.width)[0];
  const a = c.points[0];
  const b = c.points[c.points.length - 1];
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const ux = (b[0] - a[0]) / len;
  const uz = (b[2] - a[2]) / len;
  const latOf = (x: number, z: number) => (x - a[0]) * uz - (z - a[2]) * ux;
  const central: [number, number] = [-c.width / 2, c.width / 2];
  const flanks: [number, number][] = flights.filter((q) => q !== c).map((q) => {
    const m = latOf(q.points[0][0], q.points[0][2]);
    return [m - q.width / 2, m + q.width / 2];
  });
  const N = 4;
  const benches: { lat0: number; lat1: number; a0: number; a1: number; y: number }[] = [];
  for (const f of flanks) {
    const [l0, l1] = f[0] > 0 ? [central[1], f[0]] : [f[1], central[0]];
    if (l1 - l0 < 1) continue;
    for (let k = 0; k < N; k++) benches.push({ lat0: l0, lat1: l1, a0: (len * k) / N, a1: (len * (k + 1)) / N, y: a[1] + ((b[1] - a[1]) * (k + 1)) / N });
  }
  return { ax: a[0], az: a[2], ux, uz, foot: 0, top: len, y0: a[1], y1: b[1], central, flanks, benches };
}

/** The hilltop's edge behind the court: the drop's rect (declared) and the kill volume under it. */
export function templeEdge(info: ReliefInfo): { drop: Rect; kill: Box3; lip: number } | null {
  const L = info.layout;
  const a4 = L.stops.filter((s) => s.boss && s.pad).slice(-1)[0];
  const st = templeStair(info);
  if (!a4?.pad) return null;
  const p = a4.pad;
  const B = L.bounds;
  // the court's far side: away from the open stair it is reached by — or, with no open stair in the layout (the
  // assembled level before the leg-4 draft lands), the pad's side nearer the level's edge
  if (st && Math.abs(st.uz) < 0.7) return null;
  const north = st ? st.uz > 0 : B.z1 - p.z1 <= p.z0 - B.z0;
  const back = north ? p.z1 : p.z0;
  const room = north ? B.z1 - back : back - B.z0;
  if (room < 12) return null;
  const lip = back + (north ? 1 : -1) * Math.min(18, room - 8); // the last terrace's lip
  const drop: Rect = north ? { x0: p.x0 - 40, z0: lip - 1, x1: p.x1 + 40, z1: B.z1 } : { x0: p.x0 - 40, z0: B.z0, x1: p.x1 + 40, z1: lip + 1 };
  const kill = box3(drop.x0, a4.y - 60, north ? lip + 3 : B.z0 - 2, drop.x1, a4.y - 8, north ? B.z1 + 2 : lip - 3);
  return { drop, kill, lip };
}

/**
 * THE TEMPLE GROUND (the user's reference: Kiyomizu-dera's Niōmon — an open stone staircase): the retaining terraces
 * between the open stair's central flight and its flanks are stepped benches (exact heights: the structures coder's
 * retaining walls stand at their risers); behind the court the ground falls away in terraces (1.2 m every 5 m) to the
 * hilltop's LIP, then drops to the level's edge (open sky; a kill volume under it) — the sides lean back at ≤ 60° from
 * 30 m out. Only ever lowers, but for the benches.
 */
export function templeGround(tc: TerrainComposer, info: ReliefInfo): void {
  const st = templeStair(info);
  const H = tc.heights;
  const pads = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  if (st) tc.forEachIn(rectXZ(st.ax - 40, Math.min(st.az, st.az + st.uz * st.top) - 40, st.ax + 40, Math.max(st.az, st.az + st.uz * st.top) + 40), (i, x, z) => {
    const along = (x - st.ax) * st.ux + (z - st.az) * st.uz;
    const lat = (x - st.ax) * st.uz - (z - st.az) * st.ux;
    for (const bn of st.benches) if (along >= bn.a0 && along <= bn.a1 && lat >= bn.lat0 && lat <= bn.lat1) H[i] = bn.y;
    // BESIDE the stair (outside its outermost flight, out to 26 m — fading into the ground beyond by 34 m): natural
    // HILLSIDE climbing with the stair from the forecourt's edge to the terrace — no plateau reaching down to the foot,
    // no cut face (a scramble up beside the stair is an allowed optional line)
    const outer = Math.max(st.central[1], ...st.flanks.map((f) => Math.max(Math.abs(f[0]), Math.abs(f[1]))));
    const al = Math.abs(lat);
    if (al > outer + 0.5 && al < 34 && along > -4 && along < st.top + 1 && !pads.some((p) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1)) {
      const t = clamp((along - 3) / (st.top - 3), 0, 1);
      const hill = st.y0 + (st.y1 - st.y0) * t * t * (3 - 2 * t) + 0.6 * valueNoise(x / 5, z / 5, 4241);
      const w = 1 - smoothstep(26, 34, al);
      H[i] += (hill - H[i]) * w;
    }
  });
  const te = templeEdge(info);
  const a4 = info.layout.stops.filter((s) => s.boss && s.pad).slice(-1)[0];
  if (!te || !a4) return;
  const p = a4.pad!;
  const sg = te.lip > (p.z0 + p.z1) / 2 ? 1 : -1;
  const back = sg > 0 ? p.z1 : p.z0;
  const cx = (p.x0 + p.x1) / 2;
  const half = (p.x1 - p.x0) / 2;
  const lipD = Math.abs(te.lip - back);
  // (through the grid's last vertex row too — it lies a cell past the level's bounds, and left at the edge's height it
  // stood behind the court as a wall: World Art's frame)
  const cs = tc.cellSize;
  tc.forEachIn(rectXZ(p.x0 - 80, sg > 0 ? back : te.drop.z0 - 2 * cs, p.x1 + 80, sg > 0 ? te.drop.z1 + 2 * cs : back), (i, x, z) => {
    const d = (z - back) * sg;
    if (d < 1) return;
    let cap: number;
    if (d <= lipD) cap = a4.y - 1.2 * Math.min(4, Math.floor((d - 1) / 5) + 1);
    else cap = a4.y - 1.2 * 4 - (d - lipD) * Math.tan((72 * Math.PI) / 180);
    cap += Math.max(0, Math.abs(x - cx) - half - 8) * Math.tan((60 * Math.PI) / 180);
    if (H[i] > cap) H[i] = cap;
  });
}

/**
 * THE EMPRESS's COURT HAS NO WAY ROUND (the lead's ruling on the movement coder's route, the journey only): her court
 * (the structures coder's fort, x −37 … −3, z 216 … 247; her pavilion on its annex to z 257.5; seal 2, her back gate,
 * at x −7.6 … −1.8, z 251.4 … 254.5) stood on a shelf as wide as the valley floor — a walk west of her west wall
 * (x ≈ −40) and east behind her north side to the gate's outside. Nothing north of her court's line is reached but
 * through that gate: the ground behind her court — from the valley's west side across the corridor's north end, behind
 * her pavilion and east of it to the road cut's west wall — stands as rock at `EMPRESS_RIMS.top`, sheer from the
 * corridor (30) and the court; raise only. Today's layout: not one cell.
 */
export const EMPRESS_RIMS = {
  top: 50,
  rects: [
    { x0: -62, x1: -37, z0: 248, z1: 264 },
    { x0: -37, x1: -10, z0: 258, z1: 264 },
    { x0: -14, x1: -10, z0: 254, z1: 258 }, // (from z 254: the row under the west wing, z 252, is no rim — `applyEmpressGround` holds it at 41, under the wing's top)
  ],
} as const;
export function empressRims(tc: TerrainComposer, layout: AscentLayout): number {
  if (!journeyOf(layout)) return 0;
  const H = tc.heights;
  let n = 0;
  for (const r of EMPRESS_RIMS.rects)
    tc.forEachIn(rectXZ(r.x0, r.z0, r.x1, r.z1), (i) => {
      if (H[i] < EMPRESS_RIMS.top) {
        H[i] = EMPRESS_RIMS.top;
        n++;
      }
    });
  return n;
}

/**
 * NO ROCK STANDS UP OUT OF RUNNABLE WATER (the movement coder: a water-runner mantles onto it): every rock solid — but a
 * stepping stone, a seal, a parkour face (each placed clear of the water by its own pass) and a fall's own rock work
 * (within 14 m of its foot: a run ends at a fall) — whose footprint reaches over water with its top above the surface
 * is removed. The rule `waterRunProblems` asserts.
 */
/**
 * THE REQUIRED WAYS CLEAR OF LANDFORM ROCKS (the journey coder, seed 1: an outcrop on the slot gorge's way back stalled
 * its faller at the ramp's top): no landform rock (anything but the parkour faces, seals, stepping stones, grabs and
 * bridges) stands on the slot's entry deck, in its pit, its bay, on its way-back ramp or its far deck (1 m margin).
 * Returns the rocks dropped.
 */
/**
 * LEG 4 ON THE JOURNEY (the lead's approval 11:08 UTC; `src/poc/terrain/PLAN-leg4.md`): the snow road from the great
 * stair's top through a bamboo forest and over a shallow brook, a mountain village of three terraces, the climb to the
 * temple's forecourt, and the required SLOT GORGE at x 50 onto the far deck and the doorway. Journey coordinates; A4's
 * pad Z0 = 806, Y = 78 (the world coder's pad and annex, translated). The great stair (A3's exit → (22, 68, 562)) and
 * A3's seal on it are held.
 */
export const LEG4_JOURNEY = {
  Z0: 806,
  Y: 78,
  boundsZ1: 890,
  a4: { pad: { x0: -22, z0: 806, x1: 22, z1: 862 }, annex: [{ x0: 22, z0: 806, x1: 30, z1: 816 }], centre: [0, 834] as [number, number] },
  doorway: [26, 78, 820] as [number, number, number],
  forecourt: { centre: [37, 731] as [number, number], y: 68, pad: { x0: 14, z0: 718, x1: 60, z1: 744 } },
  /** the gorge (x 50, 4.0 m between faces): faces' boxes x, z; decks; the pit; the bay and the ramp; the shrine */
  gorge: {
    x: 55, width: 4, top: 86.5, thick: 1.2,
    faces: { west: { x0: 51.8, x1: 53, z0: 764, z1: 816 }, east: { x0: 57, x1: 58.2, z0: 776, z1: 816 } },
    stair: { x0: 53, x1: 57, z0: 744, z1: 764, y0: 68, y1: 78 },
    entry: { x0: 53, x1: 57, z0: 764, z1: 770, y: 78 },
    pit: { x0: 53, x1: 57, z0: 770, z1: 816, y: 70 },
    far: { x0: 22, x1: 58.2, z0: 816, z1: 824, y: 78 },
    farExt: { x0: 52, x1: 61, z0: 824, z1: 852, y: 78 },
    shrine: { x0: 53, x1: 59, z0: 844, z1: 850, y: 78 },
    bay: { x0: 58.2, x1: 65, z0: 770, z1: 776, y: 70 },
    ramp: { x0: 61, x1: 65, zTop: 776, zFoot: 744, yTop: 70, yFoot: 68 },
    /** the before-gorge ground beside the gorge and the court (garden, the east strip) — 10 m under Y */
    low: 68,
  },
  garden: { x0: -22, z0: 744, x1: 38, z1: 804, y: 68, east: { x0: 30, z0: 806, x1: 38, z1: 816 } },
  clearing: { x0: -2, z0: 594, x1: 10, z1: 606, y: 67 },
  /** the assassin forest's second fight clearing, at the road's far bend (≥ 30.5 m from the village shrine's hides) */
  clearing2: { x0: -20, z0: 603, x1: -8, z1: 615, y: 66.6 },
  village: {
    west: { x0: -10, z0: 640, x1: 11, z1: 678, y: 64 },
    middle: { x0: 13, z0: 640, x1: 33, z1: 678, y: 63 },
    east: { x0: 35, z0: 640, x1: 56, z1: 678, y: 62 },
    shrine: { x0: -8, z0: 642, x1: -4, z1: 646, y: 64 },
    /** the entry torii (on the road at the upper terrace's south edge) and the well (upper terrace) */
    torii: [0, 64, 641] as [number, number, number],
    well: [4, 64, 664] as [number, number, number],
    /** THE WATCHTOWER (an archer post in waiting, the lead's ruling 4; placed by the journey coder 11:34 UTC): its
     *  footprint on the lower terrace, its top a normal tower's (≈ 9 m) — out of reach from ALL ground within `reach`
     *  by Phase's lip at each distance + 0.8 m (`lipReachPhaseMirror`); its way up is the lower terrace's roofs, within
     *  10 m and under its lip (the journey coder's). */
    tower: { x0: 51, x1: 55.5, z0: 651, z1: 655.5, top: 71, reach: 38 },
  },
  landing: { x0: 18, z0: 694, x1: 30, z1: 706, y: 65 },
};
/**
 * LEG 4's TEMPLE HILL (the journey; PLAN-leg4.md): the court, its annex, the far deck and its walk stand flat at Y; all
 * other ground within `HILL_LOW_R` m of them comes DOWN to `HILL_LOW` (≥ 7.5 m under Y: out of every mantle, and more
 * than 4 m under it: out of every air move with Phase) — except the gorge's own ground (its stair, decks, pit, bay and
 * ramp) and the leg's pads (the forecourt, the garden: 68). Beyond that radius the valley sides may rise again at the
 * walk limit's tangent. Lower only (the hill's tops excepted). Returns the vertices changed.
 */
export const HILL_LOW = 69;
export const HILL_LOW_R = 41;
export function templeHill(tc: TerrainComposer, info: ReliefInfo): number {
  if (!info.layout.paths.some((p) => p.id === 'gorge-far')) return 0;
  const J = LEG4_JOURNEY;
  const G = J.gorge;
  const H = tc.heights;
  // (the ground between the court, the far deck and its walk is the hill's top too: beyond the gorge, one block)
  const tops = [J.a4.pad, ...J.a4.annex, G.far, G.farExt, { x0: J.a4.pad.x1, x1: G.farExt.x1, z0: G.far.z0, z1: G.farExt.z1 }];
  const gorge = [G.stair, G.entry, G.pit, G.bay, { x0: G.ramp.x0, x1: G.ramp.x1, z0: G.ramp.zFoot, z1: G.ramp.zTop }, G.faces.west, G.faces.east];
  const pads = info.layout.stops.filter((q) => q.pad && !q.boss && !q.id.startsWith('gorge-')).map((q) => q.pad!);
  const inR = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number, m = 0) => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m;
  const dist = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
  const slope = Math.tan((50 * Math.PI) / 180);
  let n = 0;
  tc.forEachIn(rectXZ(-80, G.stair.z0 - HILL_LOW_R - 20, 120, J.boundsZ1 + 2), (i, x, z) => {
    if (tops.some((t) => inR(t, x, z))) {
      if (Math.abs(H[i] - J.Y) > 1e-6) {
        H[i] = J.Y;
        n++;
      }
      return;
    }
    if (gorge.some((g) => inR(g, x, z, 0.5))) return;
    // (the garden's old strip beside the gorge stair, west of it below the ridge — the garden's ground as before the
    // ridge took its east part: else the base shelf's 78 stands there, a box within a grab of the ridge's crest)
    if (x >= J.garden.x1 - 0.5 && x < G.stair.x0 && z >= G.stair.z0 - 0.5 && z < G.faces.west.z0) {
      if (H[i] > J.garden.y + 1e-6) {
        H[i] = J.garden.y;
        n++;
      }
      return;
    }
    const onPad = pads.some((p) => inR(p, x, z, 0.5));
    const d = Math.min(...tops.map((t) => dist(t, x, z)));
    const cap = onPad ? H[i] : d <= HILL_LOW_R ? HILL_LOW : HILL_LOW + (d - HILL_LOW_R) * slope;
    if (H[i] > cap + 1e-6) {
      H[i] = cap;
      n++;
    }
  });
  return n;
}

/**
 * LEG 4's GORGE AS A CLEFT THROUGH A RIDGE (the lead 5099ba4c, part B (4)): outside each face the ground rises to the
 * faces' top and above — a crest 87.0 … 90.5 (raise only: containment can only improve), 6 … 12 m wide with an irregular
 * outer edge, sheer flanks — so the slot is a crack through a ridge that joins the temple hill at the far deck (z 816).
 * The bay and the ramp untouched (the east ridge starts north of the bay's edge row). Court-side ground nobody reaches:
 * `courtSideReach` judges it. Journey only.
 */
// (the crest from 87.0, not the faces' 86.5: the journey coder's entry-stub posts (top 79.15) stand 7.35 m under 86.5 —
// inside Phase's grab at ≤ 10 m (6.70 + 0.8); at 87.0 the crest clears them by 0.35)
export const GORGE_RIDGE = { crest: 87.0, crestRise: 3.5, wMin: 6, wMax: 12 } as const;
/** The ridge's vertices stand at least this far OUTSIDE each face's outer side — one 2 m grid cell, so no interpolated
 * slope between a ridge vertex and a slot vertex reaches a face's run side (the journey coder's blocker on f5a464a1:
 * crest vertices at x 52 and 58 sloped the entry deck to 83.2 and the pit to 79–80 at the run lines). */
const RIDGE_OFF = 1.5;
const ridgeW = (z: number, side: number) => {
  const R = GORGE_RIDGE;
  return R.wMin + (R.wMax - R.wMin) * (valueNoise(z / 13, side * 1.7, 9301) * 0.5 + 0.5) * 0.85 + 0.9 * (valueNoise(z / 4.5, side * 2.3, 9307) * 0.5 + 0.5);
};
/** The ridges' extents (their widest), for the features and the pins. */
export function gorgeRidgeRects(): { side: 'west' | 'east'; x0: number; x1: number; z0: number; z1: number }[] {
  const G = LEG4_JOURNEY.gorge;
  const W = GORGE_RIDGE.wMax + 1;
  return [
    { side: 'west', x0: G.faces.west.x0 - W, x1: G.faces.west.x0 - RIDGE_OFF, z0: G.faces.west.z0, z1: G.far.z0 - 0.01 },
    { side: 'east', x0: G.faces.east.x1 + RIDGE_OFF, x1: G.faces.east.x1 + W, z0: G.faces.east.z0 + 2, z1: G.far.z0 - 0.01 },
  ];
}
/** Is (x, z) ridge ground? */
export function inGorgeRidge(x: number, z: number): boolean {
  const G = LEG4_JOURNEY.gorge;
  const [w, e] = gorgeRidgeRects();
  if (z >= w.z0 && z <= w.z1 && x <= w.x1 && x >= G.faces.west.x0 - ridgeW(z, 1)) return true;
  if (z >= e.z0 && z <= e.z1 && x >= e.x0 && x <= G.faces.east.x1 + ridgeW(z, 2)) return true;
  return false;
}
export function gorgeRidge(tc: TerrainComposer, info: ReliefInfo): number {
  if (!info.layout.paths.some((p) => p.id === 'gorge-far')) return 0;
  const R = GORGE_RIDGE;
  const H = tc.heights;
  let n = 0;
  for (const r of gorgeRidgeRects())
    tc.forEachIn(rectXZ(r.x0, r.z0, r.x1, r.z1), (i, x, z) => {
      if (!inGorgeRidge(x, z)) return;
      const c = R.crest + R.crestRise * (valueNoise(x / 9, z / 11, 9311) * 0.5 + 0.5);
      if (H[i] < c) {
        H[i] = c;
        n++;
      }
    });
  return n;
}
/**
 * COURT-SIDE GROUND NOBODY REACHES (the lead 5099ba4c, (b) and plan item 13): on the built level, every court-side vertex
 * (the gorge's ridges, the court, its annex, the far deck and its walk) stands ≥ Phase's lip(d) + 0.8 m over every
 * standing place before the gorge within 38.7 m — walkable ground, a water surface, EVERY solid top (`standableTop`;
 * not a ridge's own solids at its crest, not a trunk) — and, where it stands lower, beyond Phase's air reach. Leg 4's
 * kit. Returns the worst problems (slack < 0), at most 12.
 */
/**
 * LEG 4's TEMPLE UNDER A MOUNTAIN, its smallest version (the lead b505901c: "the summit alone is the part the eye needs";
 * the pagoda stays in the garden — no footing): behind the hall a summit rises sheer, crest 105 … 110, over x −44 … 62
 * to the level's north edge. Behind the court (x −22 … 22) a strip at the court's 78 runs one cell past its north edge
 * (z 864) and the face starts at z 866 — 3.7 m off the hall's back wall at its roof's height (87.2; the movement coder's
 * 2.7 m); behind the hilltop block (x 22 … 62) the same strip at z 854, the face from z 856. Nobody reaches it (the
 * `summit` line: from the court, annex, far deck, walk and strips, with Phase). Journey only (`gorge-far`).
 */
export const TEMPLE_SUMMIT = {
  summit: { x0: -44, x1: 62, z0: 854, z1: 890, crest: 105, rise: 5 },
  /** the strips at the court's level behind the court and the hilltop block, one vertex row each */
  strips: [{ x0: -22, x1: 22, z: 864 }, { x0: 22.5, x1: 62, z: 854 }],
} as const;
/** For the tests' build-both comparison: the summit off. */
export const TEMPLE_SUMMIT_ON = { on: true };
/** Is (x, z) the summit's ground (court-side, nobody's)? */
export function inTempleSummit(x: number, z: number): boolean {
  const T = TEMPLE_SUMMIT.summit;
  // (its two end columns are the ground beside it: the shoulders taper down to them)
  if (x <= T.x0 || x >= T.x1 || z > T.z1 + 2) return false;
  return z >= (x <= 22 ? 866 : 856) - 1e-6;
}
/** The strips behind the court and the hilltop block, at the court's level. */
export function inSummitStrip(x: number, z: number): boolean {
  return TEMPLE_SUMMIT.strips.some((s0) => x >= s0.x0 - 1e-6 && x <= s0.x1 + 1e-6 && Math.abs(z - s0.z) < 1.01);
}
/** The summit's crest height at (x, z): 105 + two peaks (x ≈ −8 the higher, x ≈ 38) and a low wander, never under 105. */
export function summitCrest(x: number, z: number): number {
  const T = TEMPLE_SUMMIT.summit;
  const g = (c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));
  const peaks = 14 * g(-8, 11) + 9 * g(38, 8) + 4 * g(14, 5);
  const wander = 3.5 * (valueNoise(x / 13, z / 10, 9401) * 0.5 + 0.5);
  return T.crest + peaks + wander;
}
/** How far up its shoulder (x, z) stands: 0 at the summit's end columns, 1 where the crest begins — over a width that varies
 *  row by row (11 … 16 m) on a knee profile whose every part keeps the face steeper than the walk limit. */
export function summitShoulder(x: number, z: number): number {
  const T = TEMPLE_SUMMIT.summit;
  const wl = 11 + 5 * (valueNoise(-3.1, z / 7, 9411) * 0.5 + 0.5);
  const wr = 11 + 5 * (valueNoise(5.7, z / 6, 9413) * 0.5 + 0.5);
  const s = Math.min(1, (x - T.x0) / wl, (T.x1 - x) / wr);
  if (s <= 0) return 0;
  // (the knee: f' = 1.45 over the lowest 40 %, 0.72 over the buttress, 0.68 to the crest — ∫ = 1)
  if (s < 0.4) return 1.45 * s;
  if (s < 0.7) return 0.58 + 0.72 * (s - 0.4);
  return Math.min(1, 0.796 + 0.68 * (s - 0.7));
}
/**
 * The summit is raised LAST — after every solid main's level places has taken its id (the lead's rule: no solid id may
 * change): from the landform hook's rock placement (after the trees, before the rounding), the summit's vertices come
 * UP to its crest and the strips to the court's 78, in the level's own terrain; a rock standing on that ground goes at the
 * rounding with its pieces (`deferRockDrop`), any other solid there (a tree's trunk) and the decor and zones on it go now,
 * and the undergrowth planted after keeps off it (`keepOut`). So everything before it is main's, id for id.
 */
/**
 * THE GROUND AT THE EMPRESS's BACK GATE AND HER WEST RIM (the user: "can we make the terrain to its side and the way the
 * gate fits through the back more natural?"; the lead df785988 / a295ea8f), on the world coder's walls (its wings at 42,
 * the back gate between them), journey only, raised LAST (no solid renumbers):
 *  - THE NOSE AND THE SPIKE in front of the gate (x −4 … 2, z 244 … 250) come down to her floor: the front of the passage
 *    shows the whole gate; her north-east corner's wedge (the 76–80° face inside her box against her fire walls) is gone
 *    with it. The hill's new cliff is ONE face from the floor up to its top between x 2 and 4 — ≥ 5 m clear of her east
 *    fire wall's outer face (x −3), no facing pair 1 … 3.5 m apart (no chimney); (0, 250) stops at 35.5 so the east wing's
 *    underside stays on ground; (2, 250), at the wing's front, is kept.
 *  - THE LANE east of her gallery ends 4 m earlier against the hill (its last vertices, x 0 … 2, z 240 … 242, risen to 41): the
 *    opened floor does not join it — no way round her court before her fight.
 *  - THE ROW under the west wing (z 252, x −14 … −10) is held at 41, under the wing's top (42) — no longer rim (the rim's
 *    third block starts at z 254): the wing's top stands free; the ground behind it is a face up to the rim.
 *  - THE WEST RIM's CRAGS: the rim's three blocks (`EMPRESS_RIMS`) only RISE — every point stays ≥ today's 50 — into an
 *    uneven crest (ridged peaks up to ≈ 56), and every rim point within reach of the gate's standable tops (the west
 *    wing's exposed top, the east wing's, the crown over the gate) stands ≥ that top + the lip at its distance + 1.5 m.
 */
export const EMPRESS_GROUND = { nose: { x0: -4, x1: 2, z0: 244, z1: 250 }, floor: 30.5, woken: { x: 0, z: 250, y: 35.5 }, keep: [{ x: 2, z: 250 }], buried: { x0: -14, x1: -10, z: 252, y: 41 }, laneEnd: { at: [{ x: 0, z: 240 }, { x: 0, z: 242 }, { x: 2, z: 240 }], y: 41 }, slack: 1.5, cragPeak: 6 } as const;
export const EMPRESS_GROUND_ON = { on: true };
export function applyEmpressGround(b: LevelBuilder, info: ReliefInfo): number {
  if (!EMPRESS_GROUND_ON.on || !journeyOf(info.layout)) return 0;
  info.empressGround = true;
  const G = EMPRESS_GROUND;
  const t = b.terrain;
  const H = t.heights;
  const cs = t.cellSize;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  let n = 0;
  const changed = new Uint8Array(t.cols * t.rows);
  const set = (i: number, h: number) => {
    if (Math.abs(H[i] - h) > 1e-6) {
      H[i] = h;
      changed[i] = 1;
      n++;
    }
  };
  // the nose and the spike
  for (let x: number = G.nose.x0; x <= G.nose.x1; x += cs)
    for (let z: number = G.nose.z0; z <= G.nose.z1; z += cs) {
      if (G.keep.some((q) => q.x === x && q.z === z)) continue;
      const i = at(x, z);
      const y = x === G.woken.x && z === G.woken.z ? G.woken.y : G.floor;
      if (H[i] > y) set(i, y);
    }
  // the buried row under the west wing
  for (let x: number = G.buried.x0; x <= G.buried.x1; x += cs) set(at(x, G.buried.z), G.buried.y);
  // the lane east of her gallery (x 0 … 2, between the gallery's east face and the hill) ends 4 m earlier, against the hill
  // risen over its last vertices: the floor now opened in front of her back gate must not join it (the world coder's
  // closure, before her fight: the lane → the lowered floor → a wall run along her north fire wall into the west strip)
  for (const q of G.laneEnd.at) {
    const i = at(q.x, q.z);
    if (H[i] < G.laneEnd.y) set(i, G.laneEnd.y);
  }
  // the gate's standable tops near the rim: the solids standing over the back gate's line (the wings, the crown, the
  // lintel, the posts) — each sampled where its top stands clear of the ground (its exposed part)
  const tops: { x: number; z: number; y: number }[] = [];
  const hf = new Heightfield(t);
  for (const so of b.solids) {
    const B = so.box;
    if (!standableTop(B) || B.max.y < 38 || B.max.x < -16 || B.min.x > 4 || B.max.z < 248 || B.min.z > 256) continue;
    for (let x = B.min.x; x <= B.max.x + 1e-6; x += 0.5)
      for (let z = B.min.z; z <= B.max.z + 1e-6; z += 0.5) if (hf.height(x, z) < B.max.y - 0.1) tops.push({ x: Math.min(x, B.max.x), z: Math.min(z, B.max.z), y: B.max.y });
  }
  // the crags: raise only, every rim point ≥ today's 50, ≥ the reach rule from the gate's tops
  // (on the grid's own vertices: a block's edge need not fall on one)
  const g0 = (v: number, o: number) => o + Math.ceil((v - o) / cs - 1e-9) * cs;
  for (const r of EMPRESS_RIMS.rects)
    for (let z = g0(r.z0, t.originZ); z <= r.z1 + 1e-9; z += cs)
      for (let x = g0(r.x0, t.originX); x <= r.x1 + 1e-9; x += cs) {
        const i = at(x, z);
        if (H[i] < EMPRESS_RIMS.top - 1e-6) continue;
        const ridge = 1 - Math.abs(valueNoise(x / 9, z / 7, 9611));
        const peak = Math.max(0, valueNoise(x / 17, z / 13, 9613));
        let y = EMPRESS_RIMS.top + G.cragPeak * (0.55 * ridge * ridge + 0.45 * peak);
        for (const q of tops) {
          const d = Math.hypot(q.x - x, q.z - z);
          if (d > 38) continue;
          // (judged a full cell diagonal nearer: a point inside a cell blends all four of its vertices — the ground between vertices
          // holds the rule too)
          y = Math.max(y, q.y + lipReachMirror(Math.max(0, d - cs * Math.SQRT2)) + G.slack);
        }
        if (y > H[i]) set(i, y);
      }
  info.empressGroundCleared = clearEditedCells(b, changed);
  return n;
}

/**
 * THE VALLEY's HEAD, VARIANT B (the user: "the valley ends in such a way that you can go the edge … the fortress walls
 * would block going up the valley further"; the lead 2a4d74f8 / 05325640, the journey coder's B needs r3): journey only,
 * LATE — after every structure, trunk and rock has its id (the summit's and the palace's order): the main grid, the level's
 * bounds and every random pass stay as on main. Edits (raise only, but for the side crests' outer strip and the spring's
 * notch):
 *  - THE WEST HEAD closed: x ≤ −30, z ≥ 836 rises sheer to 105 … 130 (the west valley no longer runs to the edge).
 *  - THE EAST WARD's HEAD closed: x ≥ 62, z ≥ 800 rises sheer to 100 … 135; the river springs from a fall out of a notch
 *    in the face (lip (85.5, 92.8, 800) on the face's own grid line, the notch's bed 0.28 m under the stream to it: out of every air reach from the far deck (78)) into the pool at its foot; its record north of the head is cut, in place.
 *  - THE SIDE CRESTS moved in (z ≥ 660, leg 4): at |x| 127.5 a crest ≥ the old cut's height, the outer strip falling
 *    back behind it, so the grid's cut at x ±150 is never the skyline.
 *  - THE CURTAIN's RIMS (the journey coder's curtain at z 679 … 682, x −40 … 112, top 80): sheer ≥ 92 from x −40 west and
 *    from x 112 east, over z 668 … 720; the barbican's west side yard (x −38 … 12, z 682 … 716: 2 m off the forecourt pad) down to the floor (≤ 67):
 *    nothing standable within 38 m of the curtain's line above 80 − 1.5 − Phase's lip at its distance.
 *  - THE WEST TERRACE at 73 (x −58 … −24, z 770 … 830): sheer edges (the journey coder's retaining walls).
 * Run after the rocks' rounding (`deferLateTerrain`): pieces on edited cells — rocks with their pieces, any other solid,
 * the decor — are removed, their ids staying used.
 */
export const VALLEY_HEAD = {
  west: { x1: -30, z0: 836, base: 105 },
  east: { x0: 62, z0: 800, base: 100 },
  spring: { x0: 84, x1: 87, z0: 800, z1: 813, bed: 92.52, surface: 92.8, lip: { x: 85.5, z: 800 }, foot: { x: 85.5, z: 798.6 }, half: 1.5 },
  sides: { z0: 660, crestAt: 127.5, inner: 118, outer: 150, fall: 0.9, rise: 5 },
  rims: { z0: 668, z1: 720, west: -40, east: 112, top: 92 },
  /** The barbican's west side yard (the journey coder's): floor, ≤ 67 — its ground already at the floor (62 … 67) untouched, so the rocks there stay (the curtain's top 80 out of every standable reach). */
  yard: { x0: -38, x1: 12, z0: 682, z1: 716, y: 67 },
  terrace: { x0: -58, x1: -26, z0: 770, z1: 830, y: 72.5 },
  /** THE STRIP WEST OF THE SHOGUN's HALL (x −22, z 835 … 861, pad 78; the court's west wall #371 ends at its south end,
   *  (−21.7, 835)) stays out of reach from the west (the lead 67c200d4): every resting place within 10 m of its edge and of
   *  #371's north end at ≤ 69.8 (78 − 8.2) — the pocket stays at its 69, and the terrace's north-east corner comes down to
   *  the pocket's 69 inside 10.5 m, graded up to the terrace's 72.5 beyond at 25° (walkable: the pocket's way out). */
  strip: { x: -22, z0: 835, z1: 861, wallEnd: { x: -21.7, z: 835 }, low: 69, reach: 10.5, grade: 25 },
} as const;
/** The far ground beyond the level (render only, `Level.farTerrain`): 4 m cells. NORTH (z 890 … 1,050): the ridge at
 *  z 960 … 1,000 standing 150 … 190 m with peaks to ≈ 210, falling to 120 … 140 at its far edge. The SIDES (x ±150 …
 *  ±238, the level's length): a ridge 30 … 40 m over the side mountains at the cut, at |x| ≈ 190, falling 45 m to the far
 *  edge — so the grid's cut is never the skyline. Each field's edge row / column is the main grid's (its in-between
 *  vertices on their neighbours' average: `applyValleyHead`); the north field's first row runs on over the side fields'. */
export const FAR = { cell: 4, north: { z1: 1050, ridgeZ: 980, ridgeH: 170, edgeH: 130, peaks: [{ x: -95, h: 38, w: 22 }, { x: 10, h: 30, w: 26 }, { x: 105, h: 40, w: 20 }] }, side: { width: 88, crestAt: 40, over: 32, fall: 45, z0: 60 } } as const;
/** THE SIDE FAR FIELDS' SWITCH (the lead d61934c1: perf measures the variants from one SHA; the default is as built):
 *  `z0` the sides' southern start (60 as built; 250; 400; null = no side fields, the north ridge only); `cell` their spacing
 *  (2 m on the main grid's own rows; 4 m on every other one, the renderer stitching the grid's in-between edge vertices into
 *  the far mesh's seam — the playable grid is never changed for them). Overrides, read at build time: the
 *  environment (`FAR_SIDE_Z0` = 60 | 250 | 400 | none, `FAR_SIDE_CELL` = 2 | 4) or the page's query (`?farSideZ0=…&farSideCell=…`). */
// (the valley's edges, the user's study: the sides now run the level's whole length, from z −460 — the sakura saddle and leg 1
// had none; 60 / 250 / 400 / none stay on the switch)
// (and at 4 m: the lead 454acaca, on perf's numbers on 08193abe — GPU at the worst view +0.07 ms against +0.29 ms at 2 m;
// the prebuilt journey 1,078 KiB gzipped against 1,467 at 2 m. The side fields' seam column is the grid's edge on every
// 4 m row; the grid's in-between 2 m edge vertices are stitched into the far mesh by the renderer — the playable grid is
// never averaged for them)
export const FAR_SIDES: { z0: number | null; cell: 2 | 4 } = { z0: -460, cell: 4 };
export function farSides(): { z0: number | null; cell: 2 | 4 } {
  const g = globalThis as unknown as { process?: { env?: Record<string, string | undefined> }; location?: { search?: string } };
  let z0s = g.process?.env?.FAR_SIDE_Z0;
  let cs = g.process?.env?.FAR_SIDE_CELL;
  if (g.location?.search) {
    const q = new URLSearchParams(g.location.search);
    z0s = q.get('farSideZ0') ?? z0s;
    cs = q.get('farSideCell') ?? cs;
  }
  const z0 = z0s === undefined ? FAR_SIDES.z0 : z0s === 'none' ? null : Number(z0s);
  const cell = cs === undefined ? FAR_SIDES.cell : cs === '4' ? 4 : 2;
  return { z0: z0 !== null && Number.isFinite(z0) ? z0 : null, cell };
}
/** ONE ROW of a side far field at z: its heights at 0, `scs`, 2 `scs` … m out from the grid's edge (the ridge's crest over the
 *  highest near ground within 30 m of the edge, its noise, the valley edges' pointed peaks to `end`; not its seam vertex, which
 *  is the grid's own edge). `farFields` builds the fields from it; the stretch builds the ground of its inserted strips. */
export function farSideRow(main: Heightfield, sgn: 1 | -1, z: number, scs: number, end: number = VALLEY_EDGES.z1): number[] {
  const S = FAR.side;
  const t = main.data;
  const xe = sgn > 0 ? t.originX + (t.cols - 1) * t.cellSize : t.originX;
  const zc = Math.max(t.originZ, z);
  const s0 = main.height(xe, zc);
  let hc = s0;
  for (let k = 0; k <= 30; k += 2) hc = Math.max(hc, main.height(xe - sgn * k, zc));
  const crest = hc + S.over + 10 * (valueNoise(sgn * 4.1, z / 45, 9911) * 0.5 + 0.5) + 6 * (1 - Math.abs(valueNoise(sgn * 7.3, z / 17, 9913)));
  const out: number[] = [];
  for (let j = 0; j < Math.round(S.width / scs) + 1; j++) {
    const off = j * scs;
    let y = off <= S.crestAt ? s0 + (crest - s0) * smoothstep(0, S.crestAt, off) : crest - S.fall * smoothstep(S.crestAt, S.width, off);
    y += 4 * (1 - Math.abs(valueNoise((xe + sgn * off) / 13, z / 11, 9915))) * smoothstep(0, 12, off);
    // (legs 1–3, the valley's edges: POINTED PEAKS at |x| ≈ 185 … 207, tallest behind the near crest's gaps — fading out
    // by z 560, so leg 4's far ground is as the valley head built it)
    y += valleyEdgePeak(sgn, z, off, end);
    out.push(y);
  }
  return out;
}
export function farFields(t: TerrainData): TerrainData[] {
  const SW = farSides();
  const cs = FAR.cell;
  const main = new Heightfield(t);
  const mx0 = t.originX;
  const mx1 = t.originX + (t.cols - 1) * t.cellSize;
  const mz0 = t.originZ;
  const mz1 = t.originZ + (t.rows - 1) * t.cellSize;
  // (the sides: from z 60 — as far south as leg 4's eyes see the grid's cut within the fog's 600 m (from z 110 two bearings at 570–582 m, from z 250 three, still showed it) — to the main's last row, on the main grid's own 2 m cells — their seam column one for
  // one with the main's edge vertices)
  const scs = SW.cell;
  // (rounded outward: at 4 m from z −460 the first row would otherwise fall 2 m inside the grid's south edge, leaving its
  //  last 2 m of side uncovered; a row south of the edge is sampled on the edge's own heights — `zc` below)
  const zS = mz1 - Math.ceil((mz1 - Math.max(mz0, SW.z0 ?? mz1)) / scs) * scs;
  const slopeAt = (hs: number[], cols: number, rows: number, c: number) => {
    const paint = new Array<number>(cols * rows);
    for (let r = 0; r < rows; r++)
      for (let j = 0; j < cols; j++) {
        const gx = (hs[r * cols + Math.min(cols - 1, j + 1)] - hs[r * cols + Math.max(0, j - 1)]) / (2 * c);
        const gz = (hs[Math.min(rows - 1, r + 1) * cols + j] - hs[Math.max(0, r - 1) * cols + j]) / (2 * c);
        paint[r * cols + j] = Math.atan(Math.hypot(gx, gz)) * (180 / Math.PI) > 35 ? 2 : 0;
      }
    return paint;
  };
  const slope = (hs: number[], cols: number, rows: number) => {
    const paint = new Array<number>(cols * rows);
    for (let r = 0; r < rows; r++)
      for (let j = 0; j < cols; j++) {
        const gx = (hs[r * cols + Math.min(cols - 1, j + 1)] - hs[r * cols + Math.max(0, j - 1)]) / (2 * cs);
        const gz = (hs[Math.min(rows - 1, r + 1) * cols + j] - hs[Math.max(0, r - 1) * cols + j]) / (2 * cs);
        paint[r * cols + j] = Math.atan(Math.hypot(gx, gz)) * (180 / Math.PI) > 35 ? 2 : 0;
      }
    return paint;
  };
  // the sides
  const S = FAR.side;
  const sideCols = Math.round(S.width / scs) + 1;
  const sideRows = Math.round((mz1 - zS) / scs) + 1;
  const side = (sgn: 1 | -1): TerrainData => {
    const heights = new Array<number>(sideCols * sideRows);
    for (let r = 0; r < sideRows; r++) {
      const z = zS + r * scs;
      const zc = Math.max(mz0, z);
      const xe = sgn > 0 ? mx1 : mx0;
      const s0 = main.height(xe, zc);
      const row = farSideRow(main, sgn, z, scs);
      for (let j = 0; j < sideCols; j++) {
        let y = row[j];
        if (j === 0) y = s0;
        // (a row south of the grid's edge: its seam vertex carries the edge's line on, so the field's first segment passes
        //  through the grid's own edge vertex — no step at z −460)
        if (j === 0 && z < mz0) {
          const zn = z + scs;
          y = s0 + ((s0 - main.height(xe, zn)) * (mz0 - z)) / (zn - mz0);
        }
        // (the column order runs west → east in both fields)
        heights[r * sideCols + (sgn > 0 ? j : sideCols - 1 - j)] = y;
      }
    }
    // (its last row meets the north field's 4 m row: its in-between vertices on their neighbours' average)
    const lr = (sideRows - 1) * sideCols;
    const odd0 = 1; // (the north field's 4 m vertices fall on the side fields' even columns, both sides)
    if (scs < cs) for (let j = odd0; j < sideCols - 1; j += 2) if (j > 0) heights[lr + j] = (heights[lr + j - 1] + heights[lr + j + 1]) / 2;
    return { originX: sgn > 0 ? mx1 : mx0 - S.width, originZ: zS, cellSize: scs, cols: sideCols, rows: sideRows, heights, paint: slopeAt(heights, sideCols, sideRows, scs) };
  };
  const sides = SW.z0 !== null;
  const west = side(-1);
  const east = side(1);
  // the north, over the sides' width too (or the main's width alone, with no side fields)
  const N = FAR.north;
  const nx0 = sides ? mx0 - S.width : mx0;
  const nCols = Math.round((mx1 - mx0 + (sides ? 2 * S.width : 0)) / cs) + 1;
  const nRows = Math.round((N.z1 - mz1) / cs) + 1;
  const nh = new Array<number>(nCols * nRows);
  const seam = (x: number) => (x < mx0 - 1e-6 ? west.heights[(sideRows - 1) * sideCols + Math.round((x - west.originX) / scs)] : x > mx1 + 1e-6 ? east.heights[(sideRows - 1) * sideCols + Math.round((x - east.originX) / scs)] : main.height(x, mz1));
  for (let r = 0; r < nRows; r++) {
    const z = mz1 + r * cs;
    for (let j = 0; j < nCols; j++) {
      const x = nx0 + j * cs;
      const zc = N.ridgeZ + 20 * valueNoise(x / 60, 0.7, 9901);
      const peak = N.peaks.reduce((m, p) => Math.max(m, p.h * Math.exp(-(((x - p.x) / p.w) ** 2))), 0);
      const s0 = seam(x);
      const crest = Math.max(N.ridgeH + 20 * valueNoise(x / 40, 2.3, 9903) + peak, s0 + 25);
      let y = z <= zc ? s0 + (crest - s0) * smoothstep(mz1, zc, z) : crest + (N.edgeH + 10 * valueNoise(x / 30, 5.1, 9907) - crest) * smoothstep(zc, N.z1, z);
      y += 6 * (1 - Math.abs(valueNoise(x / 14, z / 12, 9905))) * smoothstep(mz1, mz1 + 12, z);
      if (r === 0) y = s0;
      nh[r * nCols + j] = y;
    }
  }
  const north: TerrainData = { originX: nx0, originZ: mz1, cellSize: cs, cols: nCols, rows: nRows, heights: nh, paint: slope(nh, nCols, nRows) };
  return sides ? [north, west, east] : [north];
}
/**
 * THE FOREST LOOP (the user: the forest extended, more ambushes; the journey coder's study r2, the lead's ruling: a LATE
 * line): the snow road's far bend re-routed west round a loop — (−8, 610) → clearing 2 → the bench cut into the west slope
 * at (−54, 614) → back along z ≈ 627 → the brook bridge (1, 617): the forest's road 135 → ≈ 220 m. The LAYOUT keeps
 * `LEG4_ROAD` (every early pass — the walks' grading, the path field, the tors' candidates — sees main's line); the late
 * pass `applyForestLoop` grades this line, and the readers that draw or walk the road read `LEG4_ROAD_LOOPED` (the same
 * pieces, in order, `snow-road-3` the loop: every id keeps its `snow-road` prefix).
 */
export const LEG4_ROAD_LOOP: { id: string; name: string; width: number; points: [number, number, number][] } = {
  id: 'snow-road-3',
  name: 'the snow road (the western loop)',
  width: 4,
  points: [[-8, 66.6, 610], [-14, 66.6, 609], [-30, 66.4, 610], [-46, 66.4, 610], [-54, 66.8, 614], [-46, 66.6, 626], [-28, 66.2, 628], [-20, 66.1, 619], [-8, 66.0, 618], [1, 66.2, 617]],
};
/** The loop's fight ground (12 × 12 m, ≤ 10°): C3 where the loop leaves the road, C4 the bench, C5 the return leg (C1, C2
 *  are the road's own, as on main). */
/** THE BENCH's SHELF (the lead 0abd0f28: the bench widened into the hill for the second new ambush's hides): level at the
 *  bench's height south-west of it, joining the outbound road and the bench along its north-east edge with no step; its
 *  west and south edges sheer faces into the hill (one grid cell each) — the journey coder's rect (F4's three hides at
 *  (−54.6, 599.8), (−57.1, 598.1), (−59.7, 596.4) + 2 m, run north-east to the road). */
export const LEG4_LOOP_SHELF = { x0: -62, x1: -50, z0: 594, z1: 608, y: 66.8 } as const;
export const LEG4_LOOP_CLEARINGS = { C3: { x0: -20, x1: -8, z0: 603, z1: 615, y: 66.6 }, C4: { x0: -60, x1: -48, z0: 608, z1: 620, y: 66.8 }, C5: { x0: -44, x1: -32, z0: 622, z1: 634, y: 66.5 } } as const;
export const FOREST_LOOP_ON = { on: true };
/** THE FOREST LOOP's GROUND, late (after every scatter: `runLateTerrain`): the loop's line graded to its profile (≤ 1:8)
 *  across its width + 1 m, blended to the ground over 3 m beyond; the bench (C4) cut level into the west slope, its uphill
 *  side a face; the return leg's clearing (C5) levelled; the ditch at x −38 filled where the loop crosses its north ramp (z ≥ 608, past the end of its
 *  run faces, z ≥ 605). Changes under 5 cm are left alone (the ground already on the line stays as main's). */
export function applyForestLoop(b: LevelBuilder, info: ReliefInfo): number {
  if (!FOREST_LOOP_ON.on || !info.layout.paths.some((p) => p.id === 'gorge-far')) return 0;
  const t = b.terrain;
  const H = t.heights;
  const cs = t.cellSize;
  const changed = new Uint8Array(t.cols * t.rows);
  let n = 0;
  const set = (i: number, h: number) => {
    if (Math.abs(H[i] - h) > 0.05) {
      H[i] = h;
      changed[i] = 1;
      n++;
    }
  };
  const P = LEG4_ROAD_LOOP.points;
  const half = LEG4_ROAD_LOOP.width / 2;
  const near = (x: number, z: number) => {
    let best = Infinity;
    let y = 0;
    for (let k = 1; k < P.length; k++) {
      const [ax, ay, az] = P[k - 1];
      const [bx, by, bz] = P[k];
      const ex = bx - ax;
      const ez = bz - az;
      const L2 = ex * ex + ez * ez || 1;
      const u = clamp(((x - ax) * ex + (z - az) * ez) / L2, 0, 1);
      const d = Math.hypot(ax + ex * u - x, az + ez * u - z);
      if (d < best) [best, y] = [d, ay + (by - ay) * u];
    }
    return { d: best, y };
  };
  const C = LEG4_LOOP_CLEARINGS;
  const rectD = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
  const base = Float64Array.from(H);
  // the run gap's north end (seed 1 only: its run faces end at z 606, beside the loop's fill): the row they end on
  const ends = b.solids.filter((so) => so.tag === 'runnable' && so.box.min.x >= -42.5 && so.box.max.x <= -31.5 && Math.abs(so.box.max.z - 606) < 0.25);
  const creaseBefore = new Map<number, number>();
  const gapEnd = ends.length ? { z: Math.round(Math.max(...ends.map((so) => so.box.max.z)) / cs) * cs, x0: Math.min(...ends.map((so) => so.box.min.x)), x1: Math.max(...ends.map((so) => so.box.max.x)), top: Math.max(...ends.map((so) => so.box.max.y)) } : null;
  // (no grading within 1 m of any water: the brook's banks stay main's — the loop keeps clear of them)
  const wIdx = b.rivers.map((rv) => new RiverIndex(rv, 10));
  const nearWater = (x: number, z: number) => wIdx.some((w) => {
    const h = w.sample(x, z);
    return !!h && h.dist <= h.halfWidth + 1;
  });
  for (let r = 0; r < t.rows; r++) {
    const z = t.originZ + r * cs;
    if (z < 584 || z > 642) continue;
    for (let c = 0; c < t.cols; c++) {
      const x = t.originX + c * cs;
      // (the loop's last stretch to the bridge stays main's ground — the brook's banks, its stepping stones and the bridge's
      // footing are not the loop's)
      if (x < -70 || x > -3) continue;
      if (nearWater(x, z)) continue;
      const i = r * t.cols + c;
      const h0 = base[i];
      // (the run gap's north end, seed 1: the row under its run faces' end faces raised flush with their tops, so the end
      // faces are buried and no vertical face meets the loop's fill slope in a V — the crease the boss coder's bench found;
      // the slot's north slope moves one row south, between the faces' sides)
      if (gapEnd && Math.abs(z - gapEnd.z) < 1e-6 && x >= gapEnd.x0 - 1e-6 && x <= gapEnd.x1 + 1e-6) {
        creaseBefore.set(i, h0);
        set(i, gapEnd.top);
        continue;
      }
      // (the run gap between the ditch's run faces — seed 1's, main's parkour piece, z 582 … 606, floor 61 — stays untouched)
      if (x >= -42 && x <= -32 && z >= 578 && z <= 606.5 && h0 < 64) continue;
      let y = h0;
      // the ditch's north ramp (z ≥ 608, past its run faces' ends at z 606 — seed 1's run gap, main's) filled under the loop;
      // the run gap itself (z 582 … 606, floor 61) stays as main has it
      if (x >= -42 && x <= -32 && z >= 607.5 && z <= 616) y = Math.max(y, 66.4);
      // the line
      const q = near(x, z);
      if (q.d <= half + 1) y = q.y;
      else if (q.d <= half + 4) y = y + (q.y - y) * ((half + 4 - q.d) / 3);
      // the clearings: level, blended over 4 m (C4's uphill side a face)
      for (const R of [C.C3, C.C4, C.C5]) {
        const d = rectD(R, x, z);
        if (d <= 2.5) y = R.y;
        else if (d <= 6.5) y = y + (R.y - y) * ((6.5 - d) / 4);
      }
      // the bench's shelf: level, its edges against the hill sheer (no blend: the hill's own vertices beyond stay)
      const SH = LEG4_LOOP_SHELF;
      if (x >= SH.x0 && x <= SH.x1 && z >= SH.z0 && z <= SH.z1) y = SH.y;
      else if ((x < SH.x0 && x >= SH.x0 - 6.5 && z >= SH.z0 - 6.5 && z <= SH.z1) || (z < SH.z0 && z >= SH.z0 - 6.5 && x >= SH.x0 - 6.5 && x <= SH.x1 + 2)) {
        // (the faces' tops: the hill as it was — the row and column next to the shelf at least 5.6 m over it, so each face
        // is ≥ 70° over its one cell, raise only)
        y = h0;
        const edge = (Math.abs(x - (SH.x0 - cs)) < 1e-6 && z >= SH.z0 - cs && z <= SH.z1) || (Math.abs(z - (SH.z0 - cs)) < 1e-6 && x >= SH.x0 - cs && x <= SH.x1);
        if (edge) y = Math.max(y, SH.y + 5.6);
      }
      set(i, y);
    }
  }
  const cleared = clearEditedCells(b, changed, base);
  if (creaseBefore.size) RUNGAP_CREASE.set(t.heights, creaseBefore);
  info.forestLoop = { edited: [...changed.keys()].filter((i) => changed[i]), removed: cleared.solids, decor: cleared.decor, structures: cleared.structures };
  return n;
}
/**
 * THE SHOGUN's FORTRESS, STEP 1: ITS GROUND (variant B r3.1, `PLAN-fortress.md` B10; the lead 97e8a63b / c35e4ddc; the
 * journey coder's footprints). A late edit (after every scatter: `runLateTerrain`), journey only:
 *  - `rock`: THE EAST WARD's WEST ROCK — the base relief's 78 shelf (x 64 … 72, z 740 … 770) and a plug north of it to the
 *    gorge's east ridge (z 768 … 778), one KNIFE RIDGE: its columns x 66 / 68 / 70 / 72 at `profile` (crest 89 at x 68), every
 *    cell ≥ 70° to the gorge's ramp and bay on the west and to the ward on the east, so nothing on its faces is standable and
 *    the bay no longer opens into the ward (the shell's inner east wall runs only x 62, z 682 … 742). Its crest line (the motor's
 *    normal, a central difference over ±1 m, reads it level within ≈ 0.5 m of x 68) is a top: court-side rock nobody reaches,
 *    judged as the ridges are (`courtSideReach`: ≥ the lip + 1.5 m over every standing place before the gorge within 38.7 m);
 *  - `t3`: the watchtower T3's ground level at `y` within `r` of (96, 672), blended out over `blend` m;
 *  - `w1Mound`: W1's mound (x −18 … −6, z 718 … 732) cut down to the ward's 68 (lower only);
 *  - `stables`: the stables' footing flat (the journey coder's x −21 … −7, z 699 … 713);
 *  - `sills`: W0's two side gates' sills flat at the landing's 65.0, both sides of each gate.
 * (The water yard's step — the fall's cliff line, x 55 … 63, z 701 … 705 — stays: the journey coder moves the yard's two
 * blades ≥ 10.8 m from it instead.)
 * Changes under 5 cm are left alone; what stands on an edited cell is removed (`clearEditedCells`, ids kept used).
 */
export const FORTRESS_GROUND = {
  rock: { x0: 66, x1: 72, z0: 740, z1: 778, profile: [80, 89, 82.5, 76] as const },
  t3: { x: 96, z: 672, y: 62.3, r: 4.5, blend: 2.5 },
  w1Mound: { x0: -18, x1: -6, z0: 718, z1: 732, y: 68 },
  // (THE FLATS BY THEIR VERTICES, inclusive — Sol's review of #426: each is its declared footprint, and nothing outside the
  // declared footprints changes (`FORTRESS_FOOTPRINT`, asserted by `lateEdits.test`). The stables: the journey coder's rect
  // x −21 … −7, z 699 … 713 and the vertices under its edges)
  stables: { x0: -22, x1: -6, z0: 698, z1: 714, y: 65.5 },
  // (the east gate at 64.9, inside the journey coder's ± 0.15: at 65 its mouth's south-east corner came within Phase's lip
  // of the village's old watchtower's top (71) at 37.8 m by 0.04 m — `relief.journey`)
  // (the sills: x 11 … 17 and 35 … 41, z 698.5 … 701.5, and the vertices under their edges)
  sills: [{ x0: 10, x1: 18, z0: 698, z1: 702, y: 65 }, { x0: 34, x1: 42, z0: 698, z1: 702, y: 64.9 }],
  /** W0's side gates' mouths and approaches, flat at the landing's 65 (the lead 5672e9be, its option 2): 4 m either side of
   *  each wall line (x 14, x 38), z 692 … 708, by their vertices; and a BLEND RING `blend` m wide round each, graded from the
   *  flat back to the ground as it was (Sol's review of #426: an approach with no step — the old flat's unintended extra row
   *  and column left a 46–51° bank at its edge) — the ring is part of the declared footprint */
  // (each ring stops 2 m short of the climb's flights — their steps, x ≈ 22 … 30, are built on the ground as it was: the
  // west ring to x 20, the east from x 32)
  gateMouths: [
    { x0: 10, x1: 18, z0: 692, z1: 708, y: 65, blend: 4, ring: { x0: 6, x1: 20, z0: 688, z1: 712 } },
    { x0: 34, x1: 42, z0: 692, z1: 708, y: 64.9, blend: 4, ring: { x0: 32, x1: 46, z0: 688, z1: 712 } },
  ],
  /** The shell's OPENINGS (the journey coder's list): every existing natural solid (rock, trunk column) standing in one or
   *  within 1 m of it goes — with its whole rock cluster, so none is left alone — before the walls stand. Ground and decor
   *  there stay; the cells are recorded (`FORTRESS_CLEARED`) as this edit's own. */
  openings: [
    { name: "W0's west side gate", x0: 10, x1: 18, z0: 697.5, z1: 702.5 },
    { name: "W0's east side gate", x0: 34, x1: 42, z0: 697.5, z1: 702.5 },
    { name: "G0's mouth", x0: 22, x1: 30, z0: 674, z1: 688 },
    { name: 'checkpoint 19', x0: 30, x1: 37, z0: 709.5, z1: 716.5 },
    { name: "rampart 1's postern", x0: -4, x1: 2, z0: 741.5, z1: 749.5 },
    { name: "W1's east postern", x0: 58, x1: 66, z0: 727, z1: 733 },
    { name: 'the barred gate', x0: 27, x1: 33, z0: 743.5, z1: 747.5 },
    { name: "the gorge stair's passage through rampart 1", x0: 47, x1: 53, z0: 743, z1: 748 },
    { name: 'inner gate 2', x0: -26, x1: -18, z0: 808, z1: 813 },
    { name: "K2's foot and top", x0: -25, x1: -20, z0: 793, z1: 801 },
  ],
} as const;
export const FORTRESS_GROUND_ON = { on: true };
export function applyFortressGround(b: LevelBuilder, info: ReliefInfo): number {
  if (!FORTRESS_GROUND_ON.on || !info.layout.paths.some((p) => p.id === 'gorge-far')) return 0;
  const t = b.terrain;
  const H = t.heights;
  const cs = t.cellSize;
  const F = FORTRESS_GROUND;
  const changed = new Uint8Array(t.cols * t.rows);
  const base = Float64Array.from(H);
  let n = 0;
  const idx = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const set = (i: number, h: number) => {
    if (Math.abs(H[i] - h) > 0.05) {
      H[i] = h;
      changed[i] = 1;
      n++;
    }
  };
  const vx = (x0: number, x1: number) => {
    const out: number[] = [];
    for (let x = Math.ceil(x0 / cs) * cs; x <= x1 + 1e-6; x += cs) out.push(x);
    return out;
  };
  // the east ward's west rock: one knife ridge, its columns at the profile (every row of it)
  const R = F.rock;
  // (the gorge's east ridge's own vertices — at its crest, ≥ 85 — stay: the rock runs into it, never under it)
  for (let z = R.z0; z <= R.z1 + 1e-6; z += cs)
    R.profile.forEach((y, k) => {
      const i = idx(R.x0 + k * cs, z);
      if (base[i] < 85) set(i, y);
    });
  // T3's ground
  for (const x of vx(F.t3.x - F.t3.r - F.t3.blend, F.t3.x + F.t3.r + F.t3.blend))
    for (const z of vx(F.t3.z - F.t3.r - F.t3.blend, F.t3.z + F.t3.r + F.t3.blend)) {
      const d = Math.max(Math.abs(x - F.t3.x), Math.abs(z - F.t3.z));
      const i = idx(x, z);
      const w = d <= F.t3.r ? 1 : d >= F.t3.r + F.t3.blend ? 0 : 1 - (d - F.t3.r) / F.t3.blend;
      if (w > 0) set(i, base[i] + (F.t3.y - base[i]) * w);
    }
  // W1's mound, down to the ward's floor (lower only)
  for (const x of vx(F.w1Mound.x0, F.w1Mound.x1)) for (const z of vx(F.w1Mound.z0, F.w1Mound.z1)) {
    const i = idx(x, z);
    if (base[i] > F.w1Mound.y + 0.1) set(i, F.w1Mound.y);
  }
  // the stables' footing, the side gates' sills and their mouths: flat (their vertices, and the ones under their edges)
  // (exactly: a floor a gate opens onto is one height, not within the 5 cm the other edits leave alone)
  // (the mouths' blend rings first, from the ground as it was: weight 1 at the flat's edge falling to 0 one cell past the ring)
  for (const r of F.gateMouths)
    for (const x of vx(r.ring.x0, r.ring.x1))
      for (const z of vx(r.ring.z0, r.ring.z1)) {
        const d = Math.max(r.x0 - x, 0, x - r.x1, r.z0 - z, z - r.z1);
        if (d <= 0) continue;
        const i = idx(x, z);
        set(i, base[i] + (r.y - base[i]) * (1 - d / (r.blend + cs)));
      }
  for (const r of [F.stables, ...F.sills, ...F.gateMouths])
    for (const x of vx(r.x0, r.x1))
      for (const z of vx(r.z0, r.z1)) {
        const i = idx(x, z);
        if (Math.abs(H[i] - r.y) > 0.005) {
          if (!changed[i]) n++;
          H[i] = r.y;
          changed[i] = 1;
        }
      }
  const cleared = clearEditedCells(b, changed, base);
  // the openings: every natural solid in one or within 1 m of it, with its whole rock cluster
  const natural = (so: Solid) => so.tag === 'trunk' || (so.material === 'rock' && (so.tag === undefined || so.tag === 'rock'));
  const near = (B: Box3, r: { x0: number; x1: number; z0: number; z1: number }, m: number) => B.max.x >= r.x0 - m && B.min.x <= r.x1 + m && B.max.z >= r.z0 - m && B.min.z <= r.z1 + m;
  const gap = (a: Box3, c: Box3) => Math.hypot(Math.max(a.min.x - c.max.x, 0, c.min.x - a.max.x), Math.max(a.min.z - c.max.z, 0, c.min.z - a.max.z));
  const out = new Set<Solid>(b.solids.filter((so) => natural(so) && F.openings.some((r) => near(so.box, r, 1))));
  for (let grew = true; grew; ) {
    grew = false;
    for (const so of b.solids)
      if (!out.has(so) && so.material === 'rock' && (so.tag === undefined || so.tag === 'rock') && [...out].some((q) => q.material === 'rock' && gap(q.box, so.box) < 0.1)) {
        out.add(so);
        grew = true;
      }
  }
  const openingsRemoved: { id: number; tag: string; at: [number, number, number]; opening: string }[] = [];
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const so = b.solids[i];
    if (!out.has(so)) continue;
    const o = F.openings.find((r) => near(so.box, r, 1));
    openingsRemoved.push({ id: so.id, tag: `${so.material}/${so.tag ?? ''}`, at: [(so.box.min.x + so.box.max.x) / 2, so.box.max.y, (so.box.min.z + so.box.max.z) / 2], opening: o ? o.name : 'cluster partner' });
    b.solids.splice(i, 1);
  }
  info.fortressGround = { edited: [...changed.keys()].filter((i) => changed[i]), removed: cleared.solids, decor: cleared.decor, structures: cleared.structures, openings: openingsRemoved };
  return n;
}
/** THE FORTRESS GROUND's DECLARED FOOTPRINT (Sol's review of #426): every vertex it may change, as inclusive vertex rects —
 *  the knife ridge, T3's ground and its blend, W1's mound, the stables, the sills, the gate mouths. `lateEdits.test` asserts
 *  that the edit changes no vertex outside them (the openings' clearing changes no height: its removals are listed in
 *  `info.fortressGround.openings`, and only those ids are exempt). */
export function fortressFootprint(): { name: string; x0: number; x1: number; z0: number; z1: number }[] {
  const F = FORTRESS_GROUND;
  const R = F.rock;
  const reach = F.t3.r + F.t3.blend;
  const even = (v: number, up: boolean) => (up ? Math.ceil(v / 2) * 2 : Math.floor(v / 2) * 2);
  return [
    { name: "the east ward's west rock", x0: R.x0, x1: R.x0 + 2 * (R.profile.length - 1), z0: R.z0, z1: R.z1 },
    { name: "T3's ground", x0: even(F.t3.x - reach + 1e-6, true), x1: even(F.t3.x + reach - 1e-6, false), z0: even(F.t3.z - reach + 1e-6, true), z1: even(F.t3.z + reach - 1e-6, false) },
    { name: "W1's mound", ...F.w1Mound },
    { name: "the stables' footing", ...F.stables },
    ...F.sills.map((r) => ({ name: 'a side gate sill', ...r })),
    ...F.gateMouths.map((r) => ({ name: 'a side gate mouth and its blend ring', ...r.ring })),
  ];
}
/** THE RUN GAP's CREASE FIX's vertices (`applyForestLoop`, seed 1): their heights before it, by the terrain they belong to. */
export const RUNGAP_CREASE = new WeakMap<ArrayLike<number>, Map<number, number>>();
/** The terrain as it stood BEFORE the run gap's crease fix (a copy with those vertices restored; the terrain itself where
 *  there was none): the forest loop's placement search reads this, so the fix moves no ambush (Sol's review of #424: F4's
 *  phantoms, thickets and canes exactly as on main). */
export function beforeRunGapCrease(t: TerrainData): TerrainData {
  const m = RUNGAP_CREASE.get(t.heights);
  if (!m) return t;
  const heights = Array.from(t.heights);
  for (const [i, h] of m) heights[i] = h;
  return { ...t, heights };
}
/**
 * THE VALLEY's EDGES (the user: "the valley tops … look like a facade"; World Art's study, approved; the lead e17c3bf9): over
 * legs 1–3 and leg 4's forest (z −438 … 650 — the lead ad16cd91: below the fortress's curtain line (z 679), its rims (x ≥ 112
 * from z 668) and the valley head's sides (from z 660)) the playable rim's outer face (the grid's last 10 m, |x| 140 … 150) is RAISED — never cut — by
 * 5 … 15 m at the edge column, staggered side to side, so no run of crest stays within 2 m for more than about 20 m; the raise
 * falls to nothing toward the face's foot (|x| 140) as ((|x| − 138) / 12)^1.5 and fades over 24 m at both ends of the
 * stretch. Faces only get steeper; nothing reachable comes nearer (the farthest reachable ground on legs 1–3 stands at
 * |x| ≤ 126). Late, after every scatter; journey only; before the valley head's pass (its far fields start from the edge).
 * The far side fields (`farFields`) run from z −460 and carry pointed peaks at |x| ≈ 185 … 207 behind the near crest's
 * gaps (`valleyEdgePeak`); draw only.
 */
export const VALLEY_EDGES = { z0: -438, z1: 650, fade: 24, x0: 140, x1: 150, lo: 5, hi: 15, phase: { west: 0, east: 1.9 } } as const;
export const VALLEY_EDGES_ON = { on: true };
/** the near crest's raise fraction (0 … 1) along a side at z: three sines (41, 17 and 9.5 m), staggered side to side */
export function valleyEdgeFraction(sgn: 1 | -1, z: number): number {
  const ph = sgn < 0 ? VALLEY_EDGES.phase.west : VALLEY_EDGES.phase.east;
  return clamp(0.5 + 0.3 * Math.sin((2 * Math.PI * z) / 41 + ph) + 0.16 * Math.sin((2 * Math.PI * z) / 17 + 2.3 * ph + 0.7) + 0.1 * Math.sin((2 * Math.PI * z) / 9.5 + 3.1 * ph + 1.9), 0, 1);
}
/** the stretch's fade at its ends (1 inside, 0 beyond) */
const valleyEdgeFade = (z: number) => {
  const E = VALLEY_EDGES;
  return smoothstep(E.z0, E.z0 + E.fade, z) * (1 - smoothstep(E.z1 - E.fade, E.z1, z));
};
/** the far side fields' pointed peaks (draw only): at `off` m past the grid's edge, ≈ 35 … 57 m (|x| ≈ 185 … 207), up to
 *  ≈ 34 m — tallest where the near crest is low (behind its gaps); along the crest's stretch, faded out over 25 m past
 *  its end (z 675: north of it the far ground is the valley head's) */
export function valleyEdgePeak(sgn: 1 | -1, z: number, off: number, end: number = VALLEY_EDGES.z1): number {
  if (!VALLEY_EDGES_ON.on) return 0;
  const leg = smoothstep(-460, -436, z) * (1 - smoothstep(end, end + 25, z));
  if (leg <= 0) return 0;
  const behind = 1 - valleyEdgeFraction(sgn, z);
  // (the tip line on one of the side fields' 4 m columns — 44 m out on the west, 48 on the east — so the fields draw the
  // tip itself at either spacing, not a sample beside it: a moving tip loses up to 22 % of its height at 4 m)
  const at = sgn < 0 ? 44 : 48;
  const w = 15 + 3 * valueNoise(sgn * 5.1, z / 40, 9933);
  const sharp = Math.pow(Math.max(0, 1 - Math.abs(off - at) / w), 1.6);
  const ridge = 1 - Math.abs(valueNoise(sgn * 2.7, z / 21, 9935));
  return leg * sharp * (8 + 26 * behind * ridge);
}
/** THE VALLEY's EDGES' DECLARED FOOTPRINT: the vertices the pass may change (inclusive vertex rects) */
export function valleyEdgesFootprint(): { name: string; x0: number; x1: number; z0: number; z1: number }[] {
  const E = VALLEY_EDGES;
  return [
    { name: "the west edge's face", x0: -E.x1, x1: -E.x0, z0: E.z0, z1: E.z1 },
    { name: "the east edge's face", x0: E.x0, x1: E.x1, z0: E.z0, z1: E.z1 },
  ];
}
/** WHERE WORLD ART MAY PLACE ITS CREST PINES on the playable grid (its draw-only layer; serializable): the edge's top 6 m,
 *  |x| 144 … 150, z −430 … 645 (clear of the spawn gate's keep-out at its south end) — unreachable (`valleyEdges.test` floods every path: nothing reached there), outside
 *  every keep-out, court, road, shrine and pinned sightline; heights read from the built level. The far fields are all
 *  placeable beyond a 12 m setback. */
export const VALLEY_EDGE_MASK = { cell: 2, z0: -430, z1: 645, west: { x0: -150, x1: -144 }, east: { x0: 144, x1: 150 }, farSetback: 12 } as const;
export function inValleyEdgeMask(x: number, z: number): boolean {
  const M = VALLEY_EDGE_MASK;
  if (z < M.z0 || z > M.z1) return false;
  return (x >= M.west.x0 && x <= M.west.x1) || (x >= M.east.x0 && x <= M.east.x1);
}
export function applyValleyEdges(b: LevelBuilder, info: ReliefInfo): number {
  if (!VALLEY_EDGES_ON.on || !info.layout.paths.some((p) => p.id === 'gorge-far')) return 0;
  const t = b.terrain;
  const H = t.heights;
  const cs = t.cellSize;
  const E = VALLEY_EDGES;
  const changed = new Uint8Array(t.cols * t.rows);
  const base = Float64Array.from(H);
  let n = 0;
  for (let r = 0; r < t.rows; r++) {
    const z = t.originZ + r * cs;
    if (z < E.z0 || z > E.z1) continue;
    const fade = valleyEdgeFade(z);
    if (fade <= 0) continue;
    for (const sgn of [-1, 1] as const) {
      const D = E.lo + (E.hi - E.lo) * valleyEdgeFraction(sgn, z);
      for (let x = E.x0; x <= E.x1 + 1e-6; x += cs) {
        const c = Math.round((sgn * x - t.originX) / cs);
        if (c < 0 || c >= t.cols) continue;
        const i = r * t.cols + c;
        const w = Math.pow(Math.max(0, (x - 138) / 12), 1.5);
        const dy = D * w * fade;
        if (dy > 0.05) {
          H[i] = base[i] + dy;
          changed[i] = 1;
          n++;
        }
      }
    }
  }
  const cleared = clearEditedCells(b, changed, base);
  info.valleyEdges = { edited: [...changed.keys()].filter((i) => changed[i]), removed: cleared.solids, decor: cleared.decor, structures: cleared.structures };
  return n;
}
export const VALLEY_HEAD_ON = { on: true };
/** The vertices the valley head's late pass changed, by the terrain they belong to (the checks that read a built level). */
export const VALLEY_HEAD_EDITED = new WeakMap<ArrayLike<number>, Set<number>>();
/** Every LATE ground edit's switch (`runLateTerrain` jobs): `lateEdits.test` builds each level with them off and on — what
 *  stands outside their cells must be identical. In the order they run (`ascentLandforms`). A new late edit adds its switch
 *  here and its row in `lateHooks.test`. */
export const LATE_EDITS: { on: boolean }[] = [EMPRESS_GROUND_ON, FALLS_HILL_ON, VALLEY_EDGES_ON, VALLEY_HEAD_ON, FOREST_LOOP_ON, FORTRESS_GROUND_ON, SAKURA_GROUND_ON, CAMPFIRE_GROUND_ON, RING_GROUND_ON, KING_ROCK_ON, BANDIT_MOAT_ON, EMPRESS_DEN_ON, WATCH_CRAGS_ON, AUTUMN_BANK_ON, FORK_BANK_ON, SAKURA_BANK_ON, COVE_RIM_ON];
/** What a LATE ground edit removes (it runs after every scatter: `runLateTerrain`): only what stands on its own cells — a
 *  cell any of whose four vertices it changed. Decor; the natural pieces (rocks, trunk columns); a thicket zone is cut back
 *  off them. Structures stay (a structure standing on an edited cell is the edit's own problem: it is reported). Ids stay
 *  used; nothing is re-placed. */
export function clearEditedCells(b: Pick<LevelBuilder, 'terrain' | 'solids' | 'decor' | 'zones'>, changed: Uint8Array, before?: ArrayLike<number>, withTrees = false): { decor: number; solids: { id: number; tag: string; at: [number, number, number] }[]; structures: number[] } {
  const t = b.terrain;
  const cs = t.cellSize;
  const onCell = (x: number, z: number) => {
    const c = Math.floor((x - t.originX) / cs);
    const r = Math.floor((z - t.originZ) / cs);
    for (const [dc, dr] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const cc = c + dc;
      const rr = r + dr;
      if (cc >= 0 && rr >= 0 && cc < t.cols && rr < t.rows && changed[rr * t.cols + cc]) return true;
    }
    return false;
  };
  const touches = (B: Box3) => {
    const sx = Math.max(0.25, Math.min(cs / 2, B.max.x - B.min.x));
    const sz = Math.max(0.25, Math.min(cs / 2, B.max.z - B.min.z));
    for (let x = B.min.x; x <= B.max.x + 1e-6; x += sx) for (let z = B.min.z; z <= B.max.z + 1e-6; z += sz) if (onCell(Math.min(x, B.max.x), Math.min(z, B.max.z))) return true;
    return false;
  };
  const natural = (so: Solid) => so.tag === 'trunk' || (so.material === 'rock' && (so.tag === undefined || so.tag === 'rock'));
  const solids: { id: number; tag: string; at: [number, number, number] }[] = [];
  const structures: number[] = [];
  // (a rock on the edited cells whose cluster partner stands off them stays — its partner would stand alone, and the rock
  // rule's later passes would take the partner too, off the edited cells: it is grounded on the edited ground instead)
  const gap = (a: Box3, c: Box3) => Math.hypot(Math.max(a.min.x - c.max.x, 0, c.min.x - a.max.x), Math.max(a.min.z - c.max.z, 0, c.min.z - a.max.z));
  const isRock = (so: Solid) => so.material === 'rock' && (so.tag === undefined || so.tag === 'rock');
  const offRocks = b.solids.filter((so) => isRock(so) && !touches(so.box));
  const hf = new Heightfield(t);
  // (`withTrees`, the moat: a trunk's body stays where its tree stays, by the same rule as the decor below, and moves with the ground under its
  // middle. Without it a tree beside the digging keeps its drawing and loses its body: he walks through it)
  const hWas = withTrees && before ? new Heightfield({ ...t, heights: Array.from(before) }) : null;
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const so = b.solids[i];
    if (!touches(so.box)) continue;
    if (!natural(so)) {
      structures.push(so.id);
      continue;
    }
    if (hWas && so.tag === 'trunk') {
      const x = (so.box.min.x + so.box.max.x) / 2, z = (so.box.min.z + so.box.max.z) / 2, dy = hf.height(x, z) - hWas.height(x, z);
      if (!onCell(x, z) || Math.abs(dy) <= 0.3) {
        so.box.min.y += dy;
        so.box.max.y += dy;
        continue;
      }
    }
    if (isRock(so) && offRocks.some((q) => gap(q.box, so.box) < 0.1)) {
      let lo = Infinity;
      for (let x = so.box.min.x; x <= so.box.max.x + 1e-6; x += 0.25) for (let z = so.box.min.z; z <= so.box.max.z + 1e-6; z += 0.25) lo = Math.min(lo, hf.height(Math.min(x, so.box.max.x), Math.min(z, so.box.max.z)));
      if (so.box.min.y > lo - 0.2) so.box.min.y = lo - 0.2;
      continue;
    }
    solids.push({ id: so.id, tag: `${so.material}/${so.tag ?? ''}`, at: [(so.box.min.x + so.box.max.x) / 2, so.box.max.y, (so.box.min.z + so.box.max.z) / 2] });
    b.solids.splice(i, 1);
  }
  // (with the heights from before the edit: decor whose ground moved ≤ 0.3 m stays, re-seated on the new ground, and a
  // thicket whose ground stays inside its box stays — a small grade under a cane changes nothing a player sees or uses)
  const hNew = new Heightfield(t);
  const hOld = before ? new Heightfield({ ...t, heights: Array.from(before) }) : null;
  let decor = 0;
  for (let i = b.decor.length - 1; i >= 0; i--) {
    const d = b.decor[i];
    if (!onCell(d.pos.x, d.pos.z)) continue;
    if (hOld) {
      const dy = hNew.height(d.pos.x, d.pos.z) - hOld.height(d.pos.x, d.pos.z);
      if (Math.abs(dy) <= 0.3) {
        d.pos.y += dy;
        continue;
      }
    }
    b.decor.splice(i, 1);
    decor++;
  }
  for (let i = b.zones.length - 1; i >= 0; i--) {
    const zn = b.zones[i];
    if (zn.kind !== 'thicket' || !touches(zn.box)) continue;
    if (hOld) {
      let ok = true;
      for (let x = zn.box.min.x; x <= zn.box.max.x + 1e-6 && ok; x += 0.5) for (let z = zn.box.min.z; z <= zn.box.max.z + 1e-6 && ok; z += 0.5) {
        const g = hNew.height(Math.min(x, zn.box.max.x), Math.min(z, zn.box.max.z));
        if (g < zn.box.min.y || g > zn.box.max.y - 1.8) ok = false;
      }
      // (and only while it still holds its canes: one per 16 m², as the thickets' own rule)
      const area = (zn.box.max.x - zn.box.min.x) * (zn.box.max.z - zn.box.min.z);
      const canes = b.decor.filter((d) => d.kind === 'bamboo' && d.pos.x >= zn.box.min.x - 1 && d.pos.x <= zn.box.max.x + 1 && d.pos.z >= zn.box.min.z - 1 && d.pos.z <= zn.box.max.z + 1).length;
      if (ok && canes >= area / 16) continue;
    }
    b.zones.splice(i, 1);
  }
  return { decor, solids, structures };
}

export function applyValleyHead(b: LevelBuilder, info: ReliefInfo): number {
  if (!VALLEY_HEAD_ON.on || !info.layout.paths.some((p) => p.id === 'gorge-far')) return 0;
  const V = VALLEY_HEAD;
  const t = b.terrain;
  const H = t.heights;
  const cs = t.cellSize;
  const zTop = t.originZ + (t.rows - 1) * cs;
  const changed = new Uint8Array(t.cols * t.rows);
  const raised = new Uint8Array(t.cols * t.rows);
  let n = 0;
  const set = (i: number, h: number) => {
    if (Math.abs(H[i] - h) > 1e-6) {
      if (h > H[i]) raised[i] = 1;
      H[i] = h;
      changed[i] = 1;
      n++;
    }
  };
  for (let r = 0; r < t.rows; r++) {
    const z = t.originZ + r * cs;
    if (z < V.sides.z0) continue;
    // the side crests' height on this row, from the row as it stands before any edit (each side: the highest ground from
    // the crest's line out to the cut, + a little)
    const crestOf = (sg: number) => {
      let hi = -Infinity;
      for (let xx = V.sides.crestAt; xx <= V.sides.outer + 1e-6; xx += cs) hi = Math.max(hi, H[r * t.cols + Math.round((sg * xx - t.originX) / cs)]);
      return hi + V.sides.rise * (valueNoise(sg * 3.3, z / 9, 9817) * 0.5 + 0.5);
    };
    const crestE = crestOf(1);
    const crestW = crestOf(-1);
    for (let c = 0; c < t.cols; c++) {
      const x = t.originX + c * cs;
      const i = r * t.cols + c;
      let y = H[i];
      // the curtain's rims
      if (z >= V.rims.z0 && z <= V.rims.z1 && (x <= V.rims.west || x >= V.rims.east)) y = Math.max(y, V.rims.top + 3 * (valueNoise(x / 7, z / 5, 9811) * 0.5 + 0.5));
      // the barbican's west side yard: down to the floor
      if (x >= V.yard.x0 && x <= V.yard.x1 && z >= V.yard.z0 && z <= V.yard.z1) y = Math.min(y, V.yard.y);
      // (and within 10.5 m of the west curtain's north end (−40, 720), east of the rim: held at the yard's floor — the movement
      // coder's standable slope cells at 71.9 … 74.3 along z 718)
      if (x > V.rims.west && Math.hypot(x - V.rims.west, z - V.rims.z1) <= 10.5) y = Math.min(y, V.yard.y);
      // the west terrace
      if (x >= V.terrace.x0 && x <= V.terrace.x1 && z >= V.terrace.z0 && z <= V.terrace.z1) {
        y = V.terrace.y;
        // (its north-east corner down out of the strip's reach, graded back up beyond it)
        const S = V.strip;
        const dS = Math.min(Math.hypot(x - S.x, z - Math.max(S.z0, Math.min(S.z1, z))), Math.hypot(x - S.wallEnd.x, z - S.wallEnd.z));
        y = Math.min(y, S.low + Math.max(0, dS - S.reach) * Math.tan((S.grade * Math.PI) / 180));
      }
      // the west head
      if (x <= V.west.x1 && z >= V.west.z0) y = Math.max(y, V.west.base + 12 * (valueNoise(x / 15, z / 11, 9813) * 0.5 + 0.5) + Math.min(14, 0.3 * (z - V.west.z0)));
      // the east ward's head (the spring's notch below)
      if (x >= V.east.x0 && z >= V.east.z0) y = Math.max(y, V.east.base + 12 * (valueNoise(x / 15, z / 11, 9815) * 0.5 + 0.5) + Math.min(20, 0.35 * (z - V.east.z0)));
      if (x >= V.spring.x0 && x <= V.spring.x1 && z >= V.spring.z0 && z <= V.spring.z1) y = V.spring.bed;
      // the side crests: the crest at |x| crestAt, the outer strip falling back behind it (never higher than the crest)
      const ax = Math.abs(x);
      if (ax >= V.sides.inner) {
        // (all at once from the first row past z0: a blend over z leaves diagonal blades along the crest)
        const w = z > V.sides.z0 + 1e-6 ? 1 : 0;
        const crest = x > 0 ? crestE : crestW;
        if (ax >= V.sides.crestAt) {
          const cap = crest - V.sides.fall * (ax - V.sides.crestAt);
          const target = Math.max(cap, crest - V.sides.fall * (V.sides.outer - V.sides.crestAt));
          const yy = ax <= V.sides.crestAt + cs ? Math.max(y, crest) : Math.min(y, target);
          y = y + (yy - y) * w;
        } else if (ax >= V.sides.crestAt - cs) y = y + (Math.max(y, crest) - y) * w;
      }
      set(i, y);
    }
  }
  // THE APPROACH's SLOPES OUTSIDE THE CURTAIN (the lead 89b6de65): every standable vertex within 38 m of the curtain's line
  // (x −40 … 112, z 679 … 682) on its outer side stands under its top (80) − 1.5 − Phase's lip at its distance — the west
  // slope beside the approach (x −62 … −42, z 636 … 679) and the east (x 112 … 130) cut down to that line where they stood
  // over it; the cut's back is a face (declared: the curtain's rims)
  {
    const hf0 = new Heightfield(t);
    for (let r = 0; r < t.rows; r++) {
      const z = t.originZ + r * cs;
      if (z < 636 || z >= V.rims.z0) continue; // (the rims' own band, sheer, is not cut)
      for (let c = 0; c < t.cols; c++) {
        const x = t.originX + c * cs;
        if (!((x >= -62 && x <= -42) || (x >= 112 && x <= 130))) continue;
        const d = Math.hypot(x - Math.max(-40, Math.min(112, x)), z - Math.max(679, Math.min(682, z)));
        if (d > 38) continue;
        const i = r * t.cols + c;
        const lim = 80 - 1.5 - lipReachPhaseMirror(d) - 0.15;
        if (H[i] > lim && hf0.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG + 5) set(i, lim);
      }
    }
  }
  // the seams for the far fields: the main grid's LAST ROW's odd columns on their neighbours' average (inside the summit's
  // rock; the north field is 4 m). The side columns are never averaged (below; Sol's review of #437)
  {
    const r = t.rows - 1;
    for (let c = 1; c < t.cols - 1; c += 2) set(r * t.cols + c, (H[r * t.cols + c - 1] + H[r * t.cols + c + 1]) / 2);
    // (the side columns are NEVER averaged — the playable ground is collision: Sol's review of #437. At 4 m the side fields
    // share the grid's edge vertices on their own 4 m rows exactly; the renderer stitches the grid's in-between 2 m knots
    // into the far mesh's seam (World Art's `ground.ts`), so no height of the playable grid moves for the far fields)
  }
  // the river: its record north of the head cut in place; the spring's reach on the notch and its fall into the pool
  const W = info.water;
  if (W) {
    for (const rv of W.reaches) {
      const P = rv.points;
      if (!P.some((p) => p.y > V.spring.foot.z) || !P.some((p) => p.y < V.east.z0)) continue;
      // (the cut reach's round cap must end short of the spring's lip: its first point a half-width + 0.5 m before it)
      const hw0 = Math.max(...rv.widths) / 2;
      const zCut = Math.min(V.spring.foot.z - 1.5, V.spring.lip.z - hw0 - 0.5);
      let k = P.findIndex((p) => p.y <= zCut);
      if (k <= 0) continue;
      const a = P[k - 1];
      const q = P[k];
      const u = (a.y - zCut) / (a.y - q.y || 1);
      const first = { x: a.x + (q.x - a.x) * u, y: zCut };
      const wd = rv.widths[k - 1] + (rv.widths[k] - rv.widths[k - 1]) * u;
      const sy = rv.surfaceY[k - 1] + (rv.surfaceY[k] - rv.surfaceY[k - 1]) * u;
      rv.points.splice(0, k, first);
      rv.widths.splice(0, k, wd);
      rv.surfaceY.splice(0, k, sy);
      // (the old bed beyond the cut reach's new cap is dry now: its ground comes up out of the water — a bank 0.2 m over the
      // pool's surface, up to the head's face)
      for (let r = 0; r < t.rows; r++) {
        const z = t.originZ + r * cs;
        if (z <= first.y || z >= V.east.z0) continue;
        for (let c = 0; c < t.cols; c++) {
          const x = t.originX + c * cs;
          const i = r * t.cols + c;
          const d = Math.hypot(x - first.x, z - first.y);
          if (d > wd / 2 + 0.05 && d < wd / 2 + 6 && H[i] < sy + 0.2) set(i, sy + 0.2);
        }
      }
      const S = V.spring;
      // (its plunge pool deepened under the sheet's foot — 1.2 m under the pool's surface within 5 m of the foot: the fall's
      // footprint lies on the edited cells, so what the curtain's clearing takes there is the edit's own)
      for (let r = 0; r < t.rows; r++) {
        const z = t.originZ + r * cs;
        if (Math.abs(z - S.foot.z) > 6 || z >= V.east.z0) continue;
        for (let c = 0; c < t.cols; c++) {
          const x = t.originX + c * cs;
          if (Math.hypot(x - S.foot.x, z - S.foot.z) <= 5) {
            const i = r * t.cols + c;
            if (H[i] > sy - 1.2) set(i, sy - 1.2);
          }
        }
      }
      b.river({ points: [{ x: S.lip.x, y: S.z1 - 1 }, { x: S.lip.x, y: S.lip.z + S.half + 0.1 }], widths: [S.half * 2, S.half * 2], surfaceY: [S.surface, S.surface], flow: 1.4 });
      W.falls.push({ lip: { x: S.lip.x, y: S.surface, z: S.lip.z }, foot: { x: S.foot.x, y: sy, z: S.foot.z }, dir: { x: 0, z: -1 }, halfWidth: S.half, drop: S.surface - sy });
      break;
    }
  }
  // what stands on the edited cells goes (decor, rocks, trunk columns, thickets); structures there are reported
  const cleared = clearEditedCells(b, changed);
  const removed = cleared.solids;
  const decorRemoved: Record<string, number> = { all: cleared.decor };
  if (cleared.structures.length) decorRemoved.structuresOnEditedCells = cleared.structures.length;
  info.farTerrain = farFields(t);
  // (the new ROCK — raised vertices, not the yard's floor nor the terrace: the court-side targets nobody may reach)
  const inYT = (i: number) => {
    const x = t.originX + (i % t.cols) * cs;
    const z = t.originZ + Math.floor(i / t.cols) * cs;
    return (x >= V.yard.x0 - cs && x <= V.yard.x1 + cs && z >= V.yard.z0 - cs && z <= V.yard.z1 + cs) || (x >= V.terrace.x0 - cs && x <= V.terrace.x1 + cs && z >= V.terrace.z0 - cs && z <= V.terrace.z1 + cs);
  };
  VALLEY_HEAD_EDITED.set(t.heights, new Set([...raised.keys()].filter((i) => raised[i] && !inYT(i))));
  info.valleyHead = {
    rects: [
      { x0: t.originX, z0: V.west.z0, x1: V.west.x1, z1: zTop },
      { x0: V.east.x0, z0: V.east.z0, x1: t.originX + (t.cols - 1) * cs, z1: zTop },
      { x0: t.originX, z0: V.sides.z0, x1: -V.sides.inner, z1: zTop },
      { x0: V.sides.inner, z0: V.sides.z0, x1: t.originX + (t.cols - 1) * cs, z1: zTop },
      { x0: t.originX, z0: V.rims.z0, x1: V.rims.west, z1: V.rims.z1 },
      { x0: V.rims.east, z0: V.rims.z0, x1: t.originX + (t.cols - 1) * cs, z1: V.rims.z1 },
      { x0: V.terrace.x0, z0: V.terrace.z0, x1: V.terrace.x1, z1: V.terrace.z1 },
      // (the approach's slopes cut under the curtain's reach)
      { x0: -62, z0: 636, x1: -42, z1: V.rims.z0 },
      { x0: 112, z0: 636, x1: 130, z1: V.rims.z0 },
      { x0: t.originX, z0: zTop - 2, x1: t.originX + (t.cols - 1) * cs, z1: zTop },
    ],
    edited: [...changed.keys()].filter((i) => changed[i]),
    removed,
    decorRemoved,
  };
  return n;
}

/**
 * THE VALLEY BEHIND THE SPAWN (the user, on the journey: "we should improve the valley shape when looking behind you from
 * the spawn" — two flat-topped slabs with a slot of sky between them): behind the closed gate (z ≤ −436) the ground
 * becomes a valley mouth running on south — its floor low along the river (x ≈ 70, the culvert's water), its two flanks
 * rising from it as uneven slopes with spurs stepping down toward the floor and ridged skylines, the far edge's crest
 * notched over the valley instead of standing as a wall. Outside play: the gate and its palisade (x 46 … 86, top 22.1)
 * close the valley; beside the palisade's ends the flanks stand at ≥ 26 m within 8 m of the gate line (the spawn side's
 * own walls stand there, steep) — the 'valley' containment line judges that nothing reaches z < the gate − 1.5. Raised
 * LAST like the summit (no solid renumbers); journey only. Returns the vertices set.
 */
export const SPAWN_REAR = { x0: -150, x1: 150, z1: -436, axisX: 66, floor: 12, river: { x: 70, half: 4 }, gateX0: 46, gateX1: 86 } as const;
export const SPAWN_VALLEY_ON = { on: true };
export function applySpawnValley(b: LevelBuilder, info: ReliefInfo): number {
  if (!SPAWN_VALLEY_ON.on || !journeyOf(info.layout) || !info.tight) return 0;
  info.spawnValley = true;
  const R = SPAWN_REAR;
  const t = b.terrain;
  const H = t.heights;
  const zEdge = t.originZ;
  let n = 0;
  const rear = (x: number, z: number) => z <= R.z1 + 1e-6 && x >= R.x0 && x <= R.x1;
  for (let r = 0; r < t.rows; r++) {
    const z = t.originZ + r * t.cellSize;
    if (z > R.z1 + 1e-6) continue;
    const u = clamp((R.z1 - z) / Math.max(1, R.z1 - zEdge), 0, 1); // 0 at the gate's back, 1 at the far edge
    for (let c = 0; c < t.cols; c++) {
      const x = t.originX + c * t.cellSize;
      const i = r * t.cols + c;
      const old = H[i];
      // (the river's channel keeps its own bed: the culvert's water)
      const dr = Math.abs(x - R.river.x);
      if (dr <= R.river.half && old <= 3) continue;
      const d = Math.abs(x - R.axisX);
      // the flank: a slope of ≈ 40° from the floor's edge, steepening with depth (the far crest the highest), broken
      // into spurs by a ridged noise along z and a skyline wobble; near the gate line beside the palisade's ends, at
      // least the gate's top + 4 m (the spawn side's walls continue there)
      const spur = 1 - Math.abs(valueNoise(x / 17, z / 9, 7711));
      const wob = valueNoise(x / 11, z / 13, 7713);
      const rise = Math.max(0, d - 7) * (0.62 + 0.35 * u) * (0.8 + 0.45 * spur) + 6 * wob * Math.min(1, Math.max(0, d - 7) / 12);
      let h = R.floor - 2 * u + rise + 26 * u * u * smoothstep(10, 40, d);
      // (full height for the first 8 m behind the gate line, tapering out by 14 m)
      const nearGate = 1 - smoothstep(8, 14, R.z1 - z);
      // (behind the palisade sections and beyond them the ground stays high near the gate line — only the gatehouse's
      // doors and the river's arch, x 58 … 72, whose tops nobody reaches, open onto the low floor)
      // (a spur stepping down to the gate: rising away from its span, uneven — never a level top)
      const off = x < 58 ? 58 - x : x - 72;
      if (x < 58 || x > 72) h = Math.max(h, (22.1 + 6 + 1.1 * off + 5 * (valueNoise(x / 6, z / 5, 7717) * 0.5 + 0.5)) * nearGate + h * (1 - nearGate));
      // (the floor falls to the river's bank: 3 m over its bed at its edge, the slope rising from there)
      // (… only behind the gatehouse's doors and the river's own arch, x 58 … 72: behind the palisades and the west
      // gatepost the spur stands)
      if (dr <= 14 && x >= 58 && x <= 72) h = Math.min(h, 3 + Math.max(0, dr - R.river.half) * 0.9 + 8 * u);
      // blend into the map's own ground far to each side (beyond 70 m off the axis), and never above it there
      const w = 1 - smoothstep(60, 80, d);
      h = old + (Math.min(h, 95) - old) * w;
      if (Math.abs(h - old) > 1e-6) {
        H[i] = h;
        n++;
      }
    }
  }
  // what stood on the old ground there goes — a rock at the rounding with its pieces (`deferRockDrop`), any other solid
  // now — but never the gate, its posts, roofs, grate or palisade (they stand at z ≥ −436.1)
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const B = b.solids[i].box;
    if (B.max.z > R.z1 - 0.1 || !rear((B.min.x + B.max.x) / 2, B.max.z)) continue;
    if (b.solids[i].material === 'rock') deferRockDrop(b, b.solids[i]);
    else b.solids.splice(i, 1);
  }
  for (let i = b.decor.length - 1; i >= 0; i--) if (rear(b.decor[i].pos.x, b.decor[i].pos.z)) b.decor.splice(i, 1);
  for (let i = b.zones.length - 1; i >= 0; i--) {
    const zb = (b.zones[i] as { box?: Box3 }).box;
    if (zb && zb.min.z < R.z1) {
      if (zb.max.z <= R.z1) b.zones.splice(i, 1);
      else zb.min.z = R.z1;
    }
  }
  info.keepOut.push({ x0: R.x0, z0: zEdge - 4, x1: R.x1, z1: R.z1 });
  return n;
}

/** The summit's shoulders: the width over which each end falls to the ground beside it (m). */
export const SHOULDER = 16;
export function applyTempleSummit(b: LevelBuilder, info: ReliefInfo): number {
  if (!TEMPLE_SUMMIT_ON.on || !info.layout.paths.some((p) => p.id === 'gorge-far')) return 0;
  info.summitRaised = true;
  const T = TEMPLE_SUMMIT.summit;
  const t = b.terrain;
  const H = t.heights;
  let n = 0;
  const on = (x: number, z: number) => inTempleSummit(x, z) || inSummitStrip(x, z);
  for (let r = 0; r < t.rows; r++) {
    const z = t.originZ + r * t.cellSize;
    if (z < 852 || z > T.z1 + 2) continue;
    for (let c = 0; c < t.cols; c++) {
      const x = t.originX + c * t.cellSize;
      if (x < T.x0 || x > T.x1) continue;
      const i = r * t.cols + c;
      if (inSummitStrip(x, z)) {
        H[i] = LEG4_JOURNEY.Y;
        n++;
      } else if (inTempleSummit(x, z)) {
        // (a MOUNTAIN, not a slab — Sol's review: the crest rises from 105 into two peaks with saddles between them and a
        // low-frequency wander (raise-only over 105: the saddles stay ≥ 17 m over the hall's roof); each shoulder falls to
        // the ground beside it over 11 … 16 m that vary row by row (its outline in plan broken into spurs) on a KNEE
        // profile — steep at the foot, gentler at a buttress, steeper again — every part of it steeper than the walk limit
        // (≥ 56° for the shallowest drop: a face, never a tread), the crest's own relief fading into the shoulder with it)
        const crest = summitCrest(x, z);
        const t = summitShoulder(x, z);
        const v = H[i] + (crest - H[i]) * t;
        if (H[i] < v) {
          H[i] = v;
          n++;
        }
      }
    }
  }
  const touches = (B: Box3) => [[B.min.x, B.min.z], [B.max.x, B.min.z], [B.min.x, B.max.z], [B.max.x, B.max.z], [(B.min.x + B.max.x) / 2, (B.min.z + B.max.z) / 2]].some(([x, z]) => on(x, z));
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const so = b.solids[i];
    if (!touches(so.box)) continue;
    if (so.material === 'rock') deferRockDrop(b, so);
    else b.solids.splice(i, 1);
  }
  for (let i = b.decor.length - 1; i >= 0; i--) if (on(b.decor[i].pos.x, b.decor[i].pos.z)) b.decor.splice(i, 1);
  // (a thicket zone reaching onto it is cut back to its foot — not dropped: its canes south of it stay covered)
  for (let i = b.zones.length - 1; i >= 0; i--) {
    const zb = (b.zones[i] as { box?: Box3 }).box;
    if (!zb || !touches(zb)) continue;
    const foot = zb.min.x <= 22 ? 865 : 855;
    if (zb.min.z >= foot - 1) b.zones.splice(i, 1);
    else zb.max.z = Math.min(zb.max.z, foot - 1);
  }
  info.keepOut.push({ x0: T.x0 - 1, z0: 865, x1: 23, z1: T.z1 + 3 }, { x0: 22, z0: 855, x1: T.x1 + 1, z1: T.z1 + 3 });
  return n;
}

export function courtSideReach(level: Level, layout: AscentLayout, opts: { extraCourt?: (x: number, z: number) => boolean } = {}): { court: [number, number, number]; from: string; d: number; slack: number }[] {
  if (!layout.paths.some((p) => p.id === 'gorge-far')) return [];
  const J = LEG4_JOURNEY;
  const G = J.gorge;
  const K = kitForLeg(4);
  const t = level.terrain;
  const cs = t.cellSize;
  const hf = new Heightfield(t);
  const W = new PhysicsWorld(level);
  const tops = [J.a4.pad, ...J.a4.annex, G.far, G.farExt, { x0: J.a4.pad.x1, x1: G.farExt.x1, z0: G.far.z0, z1: G.farExt.z1 }];
  const gz = [G.stair, G.entry, G.pit, G.bay, { x0: G.ramp.x0, x1: G.ramp.x1, z0: G.ramp.zFoot, z1: G.ramp.zTop }];
  const inR = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  // (and the strips behind the court and the block: court-side ground; the summit itself — its walkable crest a target,
  // its faces and shoulders neither: a face is no standing place — below)
  const court = (x: number, z: number) => tops.some((r) => inR(r, x, z)) || inGorgeRidge(x, z) || (TEMPLE_SUMMIT_ON.on && inSummitStrip(x, z)) || !!opts.extraCourt?.(x, z);
  const C: [number, number, number][] = [];
  const S: { x: number; z: number; y: number; what: string }[] = [];
  const vhRock = VALLEY_HEAD_EDITED.get(t.heights);
  const x0 = -90;
  const x1 = 130;
  const z0 = G.stair.z0 - 45;
  const z1 = J.boundsZ1;
  for (let z = Math.ceil((z0 - t.originZ) / cs) * cs + t.originZ; z <= z1; z += cs)
    for (let x = Math.ceil((x0 - t.originX) / cs) * cs + t.originX; x <= x1; x += cs) {
      const h = t.heights[Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs)];
      // (the valley head's new rock, variant B: neither a source nor a target here — it ties into the side mountains, whose
      // natural tops nobody stands on either; `valleyHead.test` judges it with a flood from every path: unreached, and out of
      // reach of every reached point)
      if (vhRock?.has(Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs))) continue;
      // (and the west terrace beside the court, variant B — the journey coder's middle ward at 72.5, its retaining edge on the
      // court's west wall: the WALL is the barrier there (top 81.1), and `valleyHead.test` holds the terrace out of its reach)
      if (vhRock && x >= VALLEY_HEAD.terrace.x0 && x <= VALLEY_HEAD.terrace.x1 + cs && z >= VALLEY_HEAD.terrace.z0 && z <= VALLEY_HEAD.terrace.z1) continue;
      if (TEMPLE_SUMMIT_ON.on && inTempleSummit(x, z)) {
        if (hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG) C.push([x, h, z]);
        continue;
      }
      // (and the fortress's east-ward rock, a knife ridge: its crest line a target — court-side rock, as the ridges — its faces
      // neither: `applyFortressGround`)
      if (FORTRESS_GROUND_ON.on && h >= 80 && x >= FORTRESS_GROUND.rock.x0 && x <= FORTRESS_GROUND.rock.x1 && z >= FORTRESS_GROUND.rock.z0 && z <= FORTRESS_GROUND.rock.z1) {
        if (hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG) C.push([x, h, z]);
        continue;
      }
      if (court(x, z)) C.push([x, h, z]);
      else {
        const w = W.waterAt(x, z);
        if (w && w.surfaceY > h) S.push({ x, z, y: w.surfaceY, what: 'water' });
        else if (hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG || gz.some((g) => inR(g, x, z))) S.push({ x, z, y: h, what: 'ground' });
      }
    }
  for (const so of level.solids) {
    const B = so.box;
    if (!standableTop(B) || /^(trunk|tree)/.test(so.tag ?? '')) continue;
    const cx = (B.min.x + B.max.x) / 2;
    const cz = (B.min.z + B.max.z) / 2;
    if (court(cx, cz)) continue;
    // (the gorge's own faces: their tops are out of every reach — 8.5 m over the entry deck, the ridge's crest beyond
    // them; their being so is the faces' own assert and slot4's flood — not a standing place before the gorge)
    {
      const GF = LEG4_JOURNEY.gorge.faces;
      if ([GF.west, GF.east].some((f) => B.min.x >= f.x0 - 0.3 && B.max.x <= f.x1 + 0.3 && B.min.z >= f.z0 - 0.3 && B.max.z <= f.z1 + 0.3)) continue;
    }
    // (a ridge's own solid: a face topped at the crest, touching it)
    if (B.max.y >= GORGE_RIDGE.crest - 0.5 && C.some(([x, y, z]) => y >= GORGE_RIDGE.crest - 0.5 && Math.hypot(Math.max(B.min.x - x, 0, x - B.max.x), Math.max(B.min.z - z, 0, z - B.max.z)) <= 1.5)) continue;
    if (cx < x0 || cx > x1 || cz < z0 || cz > z1) continue;
    S.push({ x: cx, z: cz, y: B.max.y, what: `${so.tag ?? so.material} #${so.id}` });
  }
  const out: { court: [number, number, number]; from: string; d: number; slack: number }[] = [];
  for (const [cx, cy, cz] of C)
    for (const s of S) {
      const d = Math.hypot(cx - s.x, cz - s.z);
      if (d > 38.7) continue;
      let slack: number;
      if (cy >= s.y) {
        const lp = K.lip(d);
        if (lp === -Infinity) continue;
        slack = cy - s.y - (lp + LINE_TOP_MARGIN_MIRROR);
      } else slack = d - K.airAny(cy - s.y, 'terrain') * AIR_SAFETY;
      if (slack < 0) out.push({ court: [cx, +cy.toFixed(2), cz], from: `${s.what} (${s.x.toFixed(1)}, ${s.y.toFixed(2)}, ${s.z.toFixed(1)})`, d: +d.toFixed(1), slack: +slack.toFixed(2) });
    }
  return out.sort((a, b) => a.slack - b.slack).slice(0, 12);
}

/**
 * LEG 4's SLOT GORGE's GROUND (the journey; PLAN-leg4.md; the lead 10:40 and 11:08 UTC): the entry deck at Y; the pit
 * (and the ground under both faces) dry and flat at Y − 8; the bay east of the pit at the pit's level; the way-back ramp
 * from the bay down south to the forecourt (Y − 8 → the forecourt's 68). The gorge stair is the path's own grade.
 * Returns the vertices set.
 */
export function templeGorge(tc: TerrainComposer, info: ReliefInfo): number {
  if (!info.layout.paths.some((p) => p.id === 'gorge-far')) return 0;
  const G = LEG4_JOURNEY.gorge;
  const H = tc.heights;
  let n = 0;
  const set = (i: number, v: number) => {
    if (Math.abs(H[i] - v) > 1e-6) {
      H[i] = v;
      n++;
    }
  };
  tc.forEachIn(rectXZ(G.entry.x0, G.entry.z0, G.entry.x1, G.entry.z1 - 0.01), (i) => set(i, G.entry.y));
  tc.forEachIn(rectXZ(G.faces.west.x0, G.pit.z0, G.faces.east.x1, G.pit.z1 - 0.01), (i) => set(i, G.pit.y));
  tc.forEachIn(rectXZ(G.bay.x0, G.bay.z0, G.bay.x1, G.bay.z1), (i) => set(i, G.bay.y));
  const R = G.ramp;
  tc.forEachIn(rectXZ(R.x0, R.zFoot, R.x1, R.zTop), (i, _x, z) => set(i, R.yFoot + ((R.yTop - R.yFoot) * (z - R.zFoot)) / (R.zTop - R.zFoot)));
  return n;
}
/** LEG 4's gorge faces as boxes (the journey coder's; these stand in for them in the preview): down to the pit's floor
 *  − 0.5 for their whole length (nothing passes under), their tops at `top`, both ENDING at the far deck's lip. */
export function templeGorgeFaces(): { side: 'east' | 'west'; box: Box3 }[] {
  const G = LEG4_JOURNEY.gorge;
  return (['west', 'east'] as const).map((side) => {
    const f = G.faces[side];
    return { side, box: box3(f.x0, G.pit.y - 0.5, f.z0, f.x1, G.top, f.z1) };
  });
}

/** No thicket (zone or its canes) farther than this from any path, m (the lead's ruling, 11:08 UTC 2026-12-19). */
export const THICKET_REACH = 30;

/**
 * THE GORGES' PLAY SPACE (the lead: "a faller and a wall-runner must see bare stone and floor"): leg 3's and leg 4's
 * slot gorges — each pit, deck, bay, way-back ramp (and leg 4's stair), and 1.5 m round each face (its running side,
 * its outer side, its far end). No decor and no landform rock in these rects. [] on a layout without them.
 */
export function gorgePlaySpace(layout: AscentLayout): { name: string; x0: number; x1: number; z0: number; z1: number }[] {
  const out: { name: string; x0: number; x1: number; z0: number; z1: number }[] = [];
  const m = 1.5;
  if (layout.paths.some((p) => p.id === 'far-deck')) {
    const S = LEG3_SLOT;
    const hw = S.width / 2;
    out.push({ name: "leg 3's slot (decks, pit)", x0: S.x - hw - 2, x1: S.x + hw + 2, z0: S.deck.z0 - 4, z1: S.far.z1 });
    out.push({ name: "leg 3's bay", x0: S.bay.x0, x1: S.bay.x1, z0: S.bay.z0, z1: S.bay.z1 });
    out.push({ name: "leg 3's ramp", x0: S.ramp.x0, x1: S.ramp.x1, z0: S.ramp.zTop, z1: S.ramp.zFoot });
    for (const f of slotFaces()) out.push({ name: `leg 3's ${f.side} face`, x0: f.box.min.x - m, x1: f.box.max.x + m, z0: f.box.min.z - m, z1: f.box.max.z + m });
  }
  if (layout.paths.some((p) => p.id === 'gorge-far')) {
    const G = LEG4_JOURNEY.gorge;
    for (const [nm, r] of [['stair', G.stair], ['entry deck', G.entry], ['pit', G.pit], ['far deck', G.far], ['bay', G.bay]] as const) out.push({ name: `leg 4's ${nm}`, x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 });
    out.push({ name: "leg 4's ramp", x0: G.ramp.x0, x1: G.ramp.x1, z0: G.ramp.zFoot, z1: G.ramp.zTop });
    for (const f of templeGorgeFaces()) out.push({ name: `leg 4's ${f.side} face`, x0: f.box.min.x - m, x1: f.box.max.x + m, z0: f.box.min.z - m, z1: f.box.max.z + m });
    // (the temple's clean ground beyond the gorge — the annex, the far deck's walk and the block joining them: a grove
    // there hid the doorway, the journey coder's frames)
    const J = LEG4_JOURNEY;
    for (const r of J.a4.annex) out.push({ name: "leg 4's annex", x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 });
    out.push({ name: "leg 4's hill top (the far deck's walk)", x0: J.a4.pad.x1, x1: G.farExt.x1, z0: G.far.z0, z1: G.farExt.z1 });
  }
  return out;
}
/** Every decor item (fern, cane, bamboo, shrub, grass, rock) in a gorge's play space goes. Returns the items dropped. */
export function clearGorgeDecor(b: LevelBuilder, layout: AscentLayout): number {
  const rs = gorgePlaySpace(layout);
  if (!rs.length) return 0;
  let n = 0;

  // (leg 4's faces: beyond their bare 1.5 m the planting thins in, not a wall of canes — an item 1.5…6 m off a face
  // stays with a chance rising 0 → 1, by a hash of its place; the lead cd7d6861)
  const faces4 = layout.paths.some((p) => p.id === 'gorge-far') ? templeGorgeFaces().map((f) => f.box) : [];
  const keep = (x: number, z: number) => {
    let d = Infinity;
    for (const B of faces4) d = Math.min(d, Math.hypot(Math.max(B.min.x - x, 0, x - B.max.x), Math.max(B.min.z - z, 0, z - B.max.z)));
    if (d >= 6) return true;
    const h = Math.abs(Math.sin(x * 127.1 + z * 311.7) * 43758.5453) % 1;
    return h < (d - 1.5) / 4.5;
  };
  for (let i = b.decor.length - 1; i >= 0; i--) {
    const d = b.decor[i];
    if (rs.some((r) => d.pos.x >= r.x0 && d.pos.x <= r.x1 && d.pos.z >= r.z0 && d.pos.z <= r.z1) || (faces4.length && !keep(d.pos.x, d.pos.z))) {
      b.decor.splice(i, 1);
      n++;
    }
  }
  return n;
}
export function dropRocksOffWays(b: LevelBuilder, info: ReliefInfo): number {
  const clear = gorgePlaySpace(info.layout);
  if (!clear.length) return 0;
  const keep = new Set(['stepping-stone', 'seal', 'runnable', 'grab', 'bridge']);
  let dropped = 0;
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const so = b.solids[i];
    if (so.material !== 'rock' || keep.has(so.tag ?? '')) continue;
    const B = so.box;
    if (clear.some((r) => B.max.x > r.x0 - 1 && B.min.x < r.x1 + 1 && B.max.z > r.z0 - 1 && B.min.z < r.z1 + 1)) {
      b.solids.splice(i, 1);
      dropped++;
    }
  }
  return dropped;
}

/**
 * EVERY FALL'S SHEET CLEAR (the user's waterfall; World Art's frame: a reed standing in the whitewater): inside each
 * curtain's footprint (+ 1 m), no decor at all and no rock, outcrop or trunk solid (sampled every 0.5 m over its plan; a
 * trunk takes its tree with it). Stepping stones, seals, parkour faces and bridges stay. Returns what it removed.
 */
export function clearCurtains(b: LevelBuilder, water: readonly River[], falls: readonly Fall[]): { decor: number; solids: number } {
  const frames = falls.map((f) => curtainFrame(f, water));
  const inAny = (x: number, z: number) => frames.some((c) => c.inFoot(x, z, 1));
  const keep = new Set(['stepping-stone', 'seal', 'runnable', 'grab', 'bridge']);
  let nd = 0;
  let ns = 0;
  const gone: { x: number; z: number }[] = [];
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const so = b.solids[i];
    const t = so.tag ?? '';
    if (keep.has(t) || !(so.material === 'rock' || t === 'trunk')) continue;
    const B = so.box;
    let hit = false;
    for (let x = B.min.x; x <= B.max.x + 1e-6 && !hit; x += 0.5) for (let z = B.min.z; z <= B.max.z + 1e-6 && !hit; z += 0.5) hit = inAny(Math.min(x, B.max.x), Math.min(z, B.max.z));
    if (!hit) continue;
    if (t === 'trunk') gone.push({ x: (B.min.x + B.max.x) / 2, z: (B.min.z + B.max.z) / 2 });
    b.solids.splice(i, 1);
    ns++;
  }
  for (let i = b.decor.length - 1; i >= 0; i--) {
    const d = b.decor[i];
    if (inAny(d.pos.x, d.pos.z) || gone.some((g) => Math.hypot(g.x - d.pos.x, g.z - d.pos.z) < 0.6)) {
      b.decor.splice(i, 1);
      nd++;
    }
  }
  return { decor: nd, solids: ns };
}

export function dropWetRocks(b: LevelBuilder, water: readonly River[], falls: readonly Fall[]): number {
  const idx = water.map((w) => new RiverIndex(w, 6));
  const surf = (x: number, z: number): number | null => {
    let s: number | null = null;
    for (const w of idx) {
      const v = w.surfaceAt(x, z);
      if (v !== null && v > b.hf.height(x, z) && (s === null || v > s)) s = v;
    }
    return s;
  };
  const keep = new Set(['stepping-stone', 'seal', 'runnable', 'grab', 'bridge']);
  const inSheet = curtainTest(falls, water); // (the frames once, not per sample point)
  let dropped = 0;
  const gone: Box3[] = [];
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const so = b.solids[i];
    if (so.material !== 'rock' || keep.has(so.tag ?? '')) continue;
    const B = so.box;
    const cx = (B.min.x + B.max.x) / 2;
    const cz = (B.min.z + B.max.z) / 2;
    // (a fall's own rock work stands within 14 m of it — but never in its curtain's footprint: a landform rock that
    // landed there stands through the sheet — the curtain rule)
    // (every metre of its footprint, not its corners only: a long outcrop spanned a narrow footprint corner to corner)
    const pts: number[][] = [];
    for (let x = B.min.x; x <= B.max.x + 1e-6; x += Math.max(0.5, Math.min(1, B.max.x - B.min.x))) for (let z = B.min.z; z <= B.max.z + 1e-6; z += Math.max(0.5, Math.min(1, B.max.z - B.min.z))) pts.push([x, z]);
    pts.push([cx, cz], [B.max.x, B.max.z]);
    if (pts.some(([x, z]) => inSheet(x, z))) {
      { gone.push(b.solids[i].box); b.solids.splice(i, 1); }
      dropped++;
      continue;
    }
    if (falls.some((f) => Math.hypot(f.foot.x - cx, f.foot.z - cz) < 14 || Math.hypot(f.lip.x - cx, f.lip.z - cz) < 14)) continue;
    let wet = false;
    for (const [x, z] of [[cx, cz], [B.min.x, B.min.z], [B.max.x, B.min.z], [B.min.x, B.max.z], [B.max.x, B.max.z]]) {
      const sY = surf(x, z);
      if (sY !== null && B.max.y > sY + 0.05) wet = true;
    }
    if (wet) {
      { gone.push(b.solids[i].box); b.solids.splice(i, 1); }
      dropped++;
    }
  }
  // (a dropped piece's cluster goes with it: a cluster's mates left alone stood as lone tall rocks — the rock rule)
  {
    const first = gone.length;
    for (let i = b.solids.length - 1; i >= 0; i--) {
      const so = b.solids[i];
      if (so.material !== 'rock' || keep.has(so.tag ?? '')) continue;
      const B = so.box;
      if (!gone.some((g) => B.min.x <= g.max.x + 0.1 && B.max.x >= g.min.x - 0.1 && B.min.z <= g.max.z + 0.1 && B.max.z >= g.min.z - 0.1)) continue;
      b.solids.splice(i, 1);
      dropped++;
    }
    void first;
  }
  return dropped;
}

// ---------------------------------------------------------------------------------------------- THE JOURNEY (leg 2)
/** Leg 2's features beyond the layout's own (the journey draft's `journey`): the pond's side stream from its hanging
 *  valley, the mill brook, the paddies, the washed-out gap, the pool's depths and widths, the ford. */
export interface JourneyFeatures {
  sideStream: { width: number; points: readonly (readonly [number, number, number])[]; fallAt: number };
  millBrook: { width: number; points: readonly (readonly [number, number, number])[]; fallAt: number };
  /** Further brooks (leg 3's side stream): carved and judged like the mill brook. */
  brooks?: readonly { width: number; points: readonly (readonly [number, number, number])[]; fallAt: number }[];
  paddies: readonly { rect: Rect; surfaceY: number }[];
  /** `way`: the way back up from the pool (its shore end → the bench), when given. */
  gap: { from: readonly [number, number]; to: readonly [number, number]; road: number; lane: readonly (readonly [number, number])[]; way?: readonly (readonly [number, number])[] };
  depths: readonly { x: number; z: number; depth: number }[];
  widths: readonly { x: number; z: number; width: number }[];
  ford: { x: number; z: number; halfLen: number; depth: number };
}
/** The journey's features, when the layout carries them. */
export function journeyOf(layout: AscentLayout): JourneyFeatures | null {
  return (layout as AscentLayout & { journey?: JourneyFeatures }).journey ?? null;
}
/** Leg 2's z band in the journey: from 6 m south of the pond to 12 m past the court's north edge. */
export function journeyBand(layout: AscentLayout): { z0: number; z1: number } | null {
  if (!journeyOf(layout)) return null;
  const a2 = layout.stops.filter((s) => s.boss && s.pad)[1];
  return { z0: layout.pond.centre[1] - layout.pond.rz - 6, z1: (a2?.pad?.z1 ?? layout.pond.centre[1]) + 12 };
}

/** Distance from (x, z) to a polyline's segments [k0, k1) and the surface there (linear in the segment). */
function polyNear(pts: readonly (readonly [number, number, number])[], x: number, z: number, k0 = 0, k1 = pts.length - 1): { d: number; y: number; k: number; t: number } {
  let best = { d: Infinity, y: 0, k: 0, t: 0 };
  for (let k = k0; k < k1; k++) {
    const [ax, ay, az] = pts[k];
    const [bx, by, bz] = pts[k + 1];
    const s = segNear(ax, az, bx, bz, x, z);
    if (s.d < best.d) best = { d: s.d, y: ay + (by - ay) * s.t, k, t: s.t };
  }
  return best;
}

/**
 * THE JOURNEY'S GROUND before the water carve:
 *  - THE HANGING VALLEY: the side stream's course above its lip is a notch in the east valley side — its banks 0.6 m over
 *    the water, its sides 58° (a slide band: nothing climbs out of it, nothing climbs into it), over 30 m; at the lip the
 *    notch ends and the fall's face drops to the plunge channel;
 *  - THE PADDIES: each terrace a flat bed 0.15 m under its water, its edge vertices dykes 0.25 m over the higher of the
 *    two terraces they part (retaining banks ≤ 1.2 m), the dyke on the river's side 0.25 m over the lowest.
 */
export function journeyGround(tc: TerrainComposer, info: ReliefInfo, J: JourneyFeatures): void {
  const H = tc.heights;
  const ss = J.sideStream;
  const lip = ss.points[ss.fallAt];
  const hw = ss.width / 2;
  const T58 = Math.tan((58 * Math.PI) / 180);
  const xs = ss.points.slice(0, ss.fallAt + 1).map((p) => p[0]);
  const zs = ss.points.slice(0, ss.fallAt + 1).map((p) => p[2]);
  tc.forEachIn(rectXZ(Math.min(...xs) - 40, Math.min(...zs) - 40, Math.max(...xs) + 40, Math.max(...zs) + 40), (i, x, z) => {
    const q = polyNear(ss.points, x, z, 0, ss.fallAt);
    // (only beside the course above the lip: past the lip's end the fall's face and the plunge channel)
    if (q.k === ss.fallAt - 1 && q.t >= 0.999) {
      const [px, , pz] = ss.points[ss.fallAt - 1];
      const ux = lip[0] - px;
      const uz = lip[2] - pz;
      // (the lip's own column — within 1 m past the lip line, the grid's rows tilt across it — is the notch's floor: the
      // upper reach's round end reaches it)
      if (((x - lip[0]) * ux + (z - lip[2]) * uz) / (Math.hypot(ux, uz) || 1) > 1.0) return;
    }
    if (q.d > 40) return;
    const bank = q.y + 0.6;
    // (within 8 m of the lip the notch's walls close in: the floor ends at the water's edge and the walls rise at 75° —
    // rock cheeks right against the sheet's edges, the lead's "no visible gap")
    const dl = Math.hypot(x - lip[0], z - lip[2]);
    const near = 1 - smoothstep(4, 8, dl);
    const flat = hw + 2 - (2 + 0.2) * near;
    const steep = T58 + (Math.tan((75 * Math.PI) / 180) - T58) * near;
    const target = q.d <= flat ? bank : bank + (q.d - flat) * steep;
    if (q.d <= flat) H[i] = target;
    else if (H[i] > target) H[i] = target;
  });
  // the paddies (higher terraces first: a shared edge keeps the higher dyke)
  const pad = [...J.paddies].sort((a, b) => b.surfaceY - a.surfaceY);
  const dyke = new Map<number, number>();
  for (const p of pad)
    tc.forEachIn(rectXZ(p.rect.x0, p.rect.z0, p.rect.x1, p.rect.z1), (i, x, z) => {
      const edge = x <= p.rect.x0 + 0.01 || x >= p.rect.x1 - 0.01 || z <= p.rect.z0 + 0.01 || z >= p.rect.z1 - 0.01;
      if (edge) {
        // (the bund: 0.3 m over the higher water — with the 0.6 m between terraces an earth face of ≈ 1.05 m over the
        // lower bed; on the 2 m grid the face is a 2 m ramp: a crisp retaining face is the structures coder's or World
        // Art's)
        const v = Math.max(dyke.get(i) ?? -Infinity, p.surfaceY + 0.3);
        dyke.set(i, v);
        H[i] = v;
      } else if (!dyke.has(i)) H[i] = p.surfaceY - 0.15;
    });
  void info;
}

/** The journey's own water records: the side stream (its upper reach, its fall, the plunge reach into the pond), the mill
 *  brook (upper, the 1.8 m drop, lower to the river), the paddies (still, flow 0) — carved. */
export function journeyWater(tc: TerrainComposer, J: JourneyFeatures): { reaches: River[]; falls: AscentFall[] } {
  const reaches: River[] = [];
  const falls: AscentFall[] = [];
  for (const [s, flow, deep] of [[J.sideStream, 1.2, 0.9], [J.millBrook, 0.9, 0.7], ...(J.brooks ?? []).map((b) => [b, 0.9, 0.7] as const)] as const) {
    const rec: River = { points: s.points.map((p) => ({ x: p[0], y: p[2] })), widths: s.points.map(() => s.width), surfaceY: s.points.map((p) => p[1]), flow };
    const depths = s.points.map((_, k) => (k === s.fallAt + 1 ? Math.max(deep, 1.6) : deep));
    if (s.fallAt < 0) {
      // (a brook without a fall: one reach, carved whole)
      tc.carveRiver(rec, { depths: s.points.map(() => deep), bankReach: 3 });
      reaches.push(rec);
      continue;
    }
    const prev = tc.riverShaper;
    // (carved in two pieces — above the lip, below the foot — so no channel is cut down the fall's face; each piece's
    // round end cap stops at the fall's line: the plunge piece's start cap dug 10 m back under the upper reach)
    const lp = s.points[s.fallAt];
    const fp = s.points[s.fallAt + 1];
    const fdx = fp[0] - lp[0];
    const fdz = fp[2] - lp[2];
    const fdl = Math.hypot(fdx, fdz) || 1;
    const along = (x: number, z: number, o: readonly number[]) => ((x - o[0]) * fdx + (z - o[2]) * fdz) / fdl;
    for (const [a, b] of [[0, s.fallAt], [s.fallAt + 1, s.points.length - 1]]) {
      if (b <= a) continue;
      const upper = a === 0;
      tc.riverShaper = (target: number, k: CarveSample) => (upper ? along(k.x, k.z, lp) > 0.5 : along(k.x, k.z, fp) < -0.5) ? Infinity : target;
      const piece: River = { points: rec.points.slice(a, b + 1), widths: rec.widths.slice(a, b + 1), surfaceY: rec.surfaceY.slice(a, b + 1), flow };
      tc.carveRiver(piece, { depths: depths.slice(a, b + 1), bankReach: 3 });
    }
    tc.riverShaper = prev;
    const sp = splitAtFalls(rec, new Set([s.fallAt]), undefined, { originX: tc.originX, originZ: tc.originZ, cellSize: tc.cellSize });
    reaches.push(...sp.reaches);
    falls.push(...sp.falls);
  }
  const H = tc.heights;
  for (const p of J.paddies) {
    const cx = (p.rect.x0 + p.rect.x1) / 2;
    const w = p.rect.x1 - p.rect.x0 - 1;
    const rec: River = { points: [{ x: cx, y: p.rect.z0 + w / 2 }, { x: cx, y: p.rect.z1 - w / 2 }], widths: [w, w], surfaceY: [p.surfaceY, p.surfaceY], flow: 0 };
    tc.forEachIn(rectXZ(p.rect.x0 + 0.01, p.rect.z0 + 0.01, p.rect.x1 - 0.01, p.rect.z1 - 0.01), (i) => {
      H[i] = Math.min(H[i], p.surfaceY - 0.15);
    });
    reaches.push(rec);
  }
  return { reaches, falls };
}

/**
 * THE JOURNEY AFTER THE ROADS' BENCH: the FORD's paved bed (the road's corridor across the river, `ford.depth` under its
 * surface — the motor runs over anything ≥ 0.1 m under); THE WASHED-OUT GAP (the bench gone between its ends: the road's
 * strip comes down to the pool's bed, 1.6 m under the water) and THE WAY BACK UP (a ≤ 24° ramp from the pool's near
 * shore to the road behind the sprint lane: a miss costs a swim and a short climb).
 */
/** THE FORD's paved bed: the road's corridor across the river (its half-width + 1.5 m: the ground under the road line
 *  never blends with the channel's) `ford.depth` under the surface — laid again after the last water pass (the bars'
 *  pass took it for a bar: 0.39 m on the road line, the journey structures coder measured). */
export function journeyFord(tc: TerrainComposer, info: ReliefInfo, J: JourneyFeatures, water: readonly River[]): number {
  const H = tc.heights;
  const ford = info.layout.paths.find((p) => p.id === 'ford');
  if (!ford) return 0;
  const idx = water.map((w) => new RiverIndex(w, 8));
  let n = 0;
  tc.forEachIn(rectXZ(J.ford.x - J.ford.halfLen - 4, J.ford.z - J.ford.halfLen - 4, J.ford.x + J.ford.halfLen + 4, J.ford.z + J.ford.halfLen + 4), (i, x, z) => {
    const q = polyNear(ford.points, x, z);
    if (q.d > ford.width / 2 + 1.5) return;
    for (const w of idx) {
      const h = w.sample(x, z);
      if (h && h.dist <= h.halfWidth) {
        H[i] = h.surfaceY - J.ford.depth;
        n++;
        return;
      }
    }
  });
  return n;
}

export function journeyAfterBench(tc: TerrainComposer, info: ReliefInfo, J: JourneyFeatures, water: readonly River[]): void {
  const H = tc.heights;
  const idx = water.map((w) => new RiverIndex(w, 8));
  const surf = (x: number, z: number): number | null => {
    for (const w of idx) {
      const h = w.sample(x, z);
      if (h && h.dist <= h.halfWidth) return h.surfaceY;
    }
    return null;
  };
  journeyFord(tc, info, J, water);
  // the gap
  const [fx, fz] = J.gap.from;
  const [gx, gz] = J.gap.to;
  const L = Math.hypot(gx - fx, gz - fz);
  const ux = (gx - fx) / L;
  const uz = (gz - fz) / L;
  tc.forEachIn(rectXZ(Math.min(fx, gx) - 4, Math.min(fz, gz) - 4, Math.max(fx, gx) + 4, Math.max(fz, gz) + 4), (i, x, z) => {
    const a = (x - fx) * ux + (z - fz) * uz;
    const lat = Math.abs((x - fx) * uz - (z - fz) * ux);
    if (a < 0 || a > L || lat > 2.6) return;
    const sY = surf(x, z);
    if (sY !== null) H[i] = Math.min(H[i], sY - 1.6);
  });
  // (the SPRINT LANE is a full-width bench to the gap's edge, not a one-vertex causeway: on its open side the ground
  // rises to it as a 31° shoulder within 3.5 m — the "tent" in the lead's gap frame was the lane's ridge seen end-on)
  {
    const [a0x, a0z] = J.gap.lane[0];
    const [fx2, fz2] = J.gap.from;
    tc.forEachIn(rectXZ(Math.min(a0x, fx2) - 6, Math.min(a0z, fz2) - 6, Math.max(a0x, fx2) + 6, Math.max(a0z, fz2) + 6), (i, x, z) => {
      const sn = segNear(a0x, a0z, fx2, fz2, x, z);
      if (sn.d > 3.5 || sn.t <= 0 || sn.t >= 1) return;
      if (surf(x, z) !== null) return;
      const tgt = J.gap.road - Math.max(0, sn.d - 1.8) * 0.6;
      if (tgt > H[i]) H[i] = tgt;
    });
  }
  // (the bench's end at the gap: no pointed peak — the lead's gap frame: local peaks come down to their neighbours)
  for (let round = 0; round < 4; round++)
    tc.forEachIn(rectXZ(fx - 6, fz - 6, fx + 6, fz + 6), (i) => {
      const C = tc.cols;
      const nb = [H[i - 1], H[i + 1], H[i - C], H[i + C]];
      const mx = Math.max(...nb);
      const mean = nb.reduce((a, v) => a + v, 0) / 4;
      if (H[i] > mx && H[i] - mean > 0.8) H[i] = Math.max(mx, mean + 0.3);
    });
  // the way back up: given (`gap.way`) — from the pool's south shore to the lane's start, a ≤ 24° ramp, well clear of the
  // lane's end (a ramp beside the lane's end left the lane a one-vertex ridge: the "tent" in the lead's gap frame)
  if (J.gap.way) {
    const [wa, wb] = J.gap.way;
    const sW = surf(wa[0], wa[1]) ?? surf(wa[0] - 2, wa[1]);
    const yA = (sW ?? H[Math.round((wa[1] - tc.originZ) / tc.cellSize) * tc.cols + Math.round((wa[0] - tc.originX) / tc.cellSize)]) + 0.25;
    const yB = J.gap.road;
    tc.forEachIn(rectXZ(Math.min(wa[0], wb[0]) - 4, Math.min(wa[1], wb[1]) - 4, Math.max(wa[0], wb[0]) + 4, Math.max(wa[1], wb[1]) + 4), (i, x, z) => {
      const sn = segNear(wa[0], wa[1], wb[0], wb[1], x, z);
      if (sn.d > 3) return;
      if (surf(x, z) !== null && sn.t < 0.1) return;
      const y = yA + (yB - yA) * sn.t;
      const w = 1 - smoothstep(1.6, 3, sn.d);
      H[i] += (y - H[i]) * w;
    });
    return;
  }
  // the way back up: from the pool's near shore (beside the lane's end, on its open side) to the road behind the lane
  const [l0x, l0z] = J.gap.lane[0];
  const [l1x, l1z] = J.gap.lane[1];
  const lx = l1x - l0x;
  const lz = l1z - l0z;
  const ll = Math.hypot(lx, lz);
  // (the open side: away from the slab — the slab stands on the gap's uphill side, −x here: the ramp on the lane's +x)
  const nx = lz / ll;
  const nz = -lx / ll;
  const sd = nx > 0 ? 1 : -1;
  const A = { x: l1x + sd * nx * 4 + (lx / ll) * 1, z: l1z + sd * nz * 4 + (lz / ll) * 1 };
  const B = { x: l0x + sd * nx * 4, z: l0z + sd * nz * 4 };
  const sA = surf(A.x, A.z) ?? surf(A.x + (lx / ll) * 2, A.z + (lz / ll) * 2);
  if (sA === null) return;
  const yA = sA + 0.25;
  const yB = J.gap.road;
  const rl = Math.hypot(B.x - A.x, B.z - A.z);
  const pads = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  tc.forEachIn(rectXZ(Math.min(A.x, B.x) - 4, Math.min(A.z, B.z) - 4, Math.max(A.x, B.x) + 4, Math.max(A.z, B.z) + 4), (i, x, z) => {
    const s = segNear(A.x, A.z, B.x, B.z, x, z);
    if (s.d > 3) return;
    const y = yA + (yB - yA) * s.t;
    const w = 1 - smoothstep(1.6, 3, s.d);
    if (surf(x, z) !== null && s.t < 0.05) return;
    if (pads.some((p) => x >= p.x0 - 1 && x <= p.x1 + 1 && z >= p.z0 - 1 && z <= p.z1 + 1)) return;
    H[i] += (y - H[i]) * w;
  });
  void rl;
}

type P3o = { x: number; y: number; z: number };
/**
 * THE POND'S WATERFALL FROM THE FIRST SIGHT OF THE POND (the lead: "the fall must be the thing the eye goes to"): the eye
 * at the pond stairs' top (+ 1.7 m), the fall's lip and foot, its half-width and the lip's across direction; and the
 * VIEW CONE (the triangle from the eye to the lip's two corners, + 2 m): no tree, no rock in it.
 */
export function fallView(layout: AscentLayout): { eye: P3o; lip: P3o; foot: P3o; hw: number; across: { x: number; z: number }; inCone: (x: number, z: number) => boolean } | null {
  const J = journeyOf(layout);
  const st = layout.paths.find((q) => q.id === 'pond-stairs');
  if (!J || !st) return null;
  const top = st.points[st.points.length - 1];
  const eye = { x: top[0], y: top[1] + 1.7, z: top[2] };
  const ss = J.sideStream;
  const l = ss.points[ss.fallAt];
  const f = ss.points[ss.fallAt + 1];
  const lip = { x: l[0], y: l[1], z: l[2] };
  const foot = { x: f[0], y: f[1], z: f[2] };
  const dx = foot.x - lip.x;
  const dz = foot.z - lip.z;
  const dl = Math.hypot(dx, dz) || 1;
  const across = { x: -dz / dl, z: dx / dl };
  const hw = ss.width / 2;
  const A = { x: eye.x, z: eye.z };
  const B = { x: lip.x + across.x * hw, z: lip.z + across.z * hw };
  const C = { x: lip.x - across.x * hw, z: lip.z - across.z * hw };
  const sideOf = (p: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }) => (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
  const inCone = (x: number, z: number) => {
    const p = { x, z };
    const s1 = sideOf(p, A, B);
    const s2 = sideOf(p, B, C);
    const s3 = sideOf(p, C, A);
    if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return true;
    return segNear(A.x, A.z, B.x, B.z, x, z).d < 2 || segNear(A.x, A.z, C.x, C.z, x, z).d < 2;
  };
  return { eye, lip, foot, hw, across, inCone };
}

/** Clear the fall's view cone of solids (trunks, rocks) and decor taller than 1 m. Returns how many went. */
/**
 * LEG 4's FIRST VIEW OF THE TEMPLE HILL (the journey): from the village's middle terrace at eye height, the hill's
 * south face (x −22 … 53, z 806) in view — a wedge from the eye to the face's two ends kept free of trees, canes and
 * standing rocks (undergrowth stays). `null` on a layout without leg 4's gorge.
 */
export function hillView(layout: AscentLayout): { eye: { x: number; y: number; z: number }; a: [number, number]; b: [number, number]; inCone: (x: number, z: number) => boolean } | null {
  if (!layout.paths.some((p) => p.id === 'gorge-far')) return null;
  const J = LEG4_JOURNEY;
  const eye = { x: 23, y: J.village.middle.y + 1.7, z: 662 };
  const a: [number, number] = [J.a4.pad.x0, J.a4.pad.z0];
  const b2: [number, number] = [J.gorge.far.x1, J.a4.pad.z0];
  const side = (p: [number, number], q: [number, number], x: number, z: number) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const e: [number, number] = [eye.x, eye.z];
  const inCone = (x: number, z: number) => {
    if (Math.hypot(x - eye.x, z - eye.z) < 8 || z > J.a4.pad.z0) return false;
    const s1 = side(e, a, x, z);
    const s2 = side(a, b2, x, z);
    const s3 = side(b2, e, x, z);
    return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
  };
  return { eye, a, b: b2, inCone };
}
export function clearHillView(b: LevelBuilder, layout: AscentLayout): number {
  const hv = hillView(layout);
  if (!hv) return 0;
  let n = 0;
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const s = b.solids[i];
    if (s.tag !== 'trunk' && !(s.material === 'rock' && !['seal', 'stepping-stone', 'runnable', 'grab', 'bridge'].includes(s.tag ?? '') && s.box.max.y - s.box.min.y > 1.5)) continue;
    if (!hv.inCone((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)) continue;
    b.solids.splice(i, 1);
    n++;
  }
  for (let i = b.decor.length - 1; i >= 0; i--) {
    const d = b.decor[i];
    if (!hv.inCone(d.pos.x, d.pos.z)) continue;
    if (d.kind === 'grass' || d.kind === 'reeds' || (d.kind === 'rock' && d.scale < 0.6)) continue;
    if ((d.tag ?? '').includes('shrub') || (d.tag ?? '').includes('fern')) continue;
    b.decor.splice(i, 1);
    n++;
  }
  return n;
}

export function clearFallCone(b: LevelBuilder, layout: AscentLayout): number {
  const fv = fallView(layout);
  if (!fv) return 0;
  let n = 0;
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const s = b.solids[i];
    if (s.material !== 'rock' && s.tag !== 'trunk') continue;
    if (s.tag === 'seal' || s.tag === 'stepping-stone') continue;
    const cx = (s.box.min.x + s.box.max.x) / 2;
    const cz = (s.box.min.z + s.box.max.z) / 2;
    if (!fv.inCone(cx, cz)) continue;
    b.solids.splice(i, 1);
    n++;
  }
  for (let i = b.decor.length - 1; i >= 0; i--) {
    const d = b.decor[i];
    if (!fv.inCone(d.pos.x, d.pos.z)) continue;
    if (d.kind === 'grass' || d.kind === 'reeds' || (d.kind === 'rock' && d.scale < 0.6)) continue;
    if ((d.tag ?? '').includes('shrub') || (d.tag ?? '').includes('fern')) continue;
    b.decor.splice(i, 1);
    n++;
  }
  return n;
}

/**
 * NO KNIFE ON A CUT WALL (the lead's a2-line frame: "the left wall rises to a sharp peak"): a vertex outside the gorges
 * and the escarpments whose two opposite neighbours both fall away steeper than 60° — a blade, a stair cut's wall top
 * with its outer side sheer too — gets its OUTER side filled (raise only: margins only grow) to 57°: the wall's top
 * becomes a shoulder falling away into the hillside. The cut's own side (the path, a pad, water) is never touched.
 * Iterates outward (≤ 40 rounds). Returns the vertices raised.
 */
/**
 * AN ARENA'S ANNEX FLAT AT ITS FLOOR, edges included, like its pad (the combat coder's pad-relative Empress court, a
 * ruling: her annex is x −37…−15 by her pad on every layout and her pavilion stands on it to its corners — a later rim
 * lifted its north-east edge vertex to the escarpment's 42). Lower only. Returns the vertices lowered.
 */
export function flatAnnexes(tc: TerrainComposer, info: ReliefInfo): number {
  // (THE JOURNEY ONLY — the structures coder's cell-by-cell check: on today's layout this pulled her annex's north-east
  // edge vertex (−16, 42), which the rims lift to the escarpment's 36, down to 24: a 2 m notch 12 m deep beside seal 2.
  // Today's layout keeps main's ground; on the journey her pavilion needs the annex flat to its corners — the corner there
  // is court-side floor under the escarpment, 7.4 m west of seal 2's post, and lowers no line)
  if (!journeyOf(info.layout)) return 0;
  const H = tc.heights;
  let n = 0;
  for (const st of info.layout.stops) {
    if (!st.boss || !st.annex?.length) continue;
    for (const R of st.annex)
      tc.forEachIn(rectXZ(R.x0, R.z0, R.x1, R.z1), (i) => {
        if (H[i] > st.y + 0.05) {
          H[i] = st.y;
          n++;
        }
      });
  }
  return n;
}

export function deblade(tc: TerrainComposer, info: ReliefInfo, exempt: (x: number, z: number) => boolean, rivers: readonly River[] = []): number {
  const H = tc.heights;
  // (the benches never walk into a river's bed or its bank: a bench raised a bank's foot into a lip the water rules read
  // as ambiguous)
  const wIx = rivers.map((rv) => new RiverIndex(rv));
  const nearWater = (j: number) => {
    const x = tc.originX + (j % tc.cols) * tc.cellSize;
    const z = tc.originZ + Math.floor(j / tc.cols) * tc.cellSize;
    return wIx.some((ix) => { const k = ix.sample(x, z); return !!k && k.dist <= k.halfWidth + 3; });
  };
  const C = tc.cols;
  const R = tc.rows;
  const cs = tc.cellSize;
  const lim = Math.tan((60 * Math.PI) / 180) * cs;
  const fill = Math.tan((57 * Math.PI) / 180) * cs;
  const pads = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const fixed = (j: number) => {
    const x = tc.vx(j % C);
    const z = tc.vz(Math.floor(j / C));
    return info.pathD[j] <= PATH_SHOULDER + 0.5 || pads.some((p) => x >= p.x0 - 1 && x <= p.x1 + 1 && z >= p.z0 - 1 && z <= p.z1 + 1);
  };
  let raised = 0;
  for (let round = 0; round < 40; round++) {
    let n = 0;
    for (let r = 1; r < R - 1; r++)
      for (let c = 1; c < C - 1; c++) {
        const i = r * C + c;
        for (const [a, b, k] of [[i - 1, i + 1, 1], [i - C, i + C, 1], [i - C - 1, i + C + 1, Math.SQRT2], [i - C + 1, i + C - 1, Math.SQRT2]]) {
          if (H[i] - H[a] <= lim * k || H[i] - H[b] <= lim * k) continue;
          if (exempt(tc.vx(c), tc.vz(r))) continue;
          // the outer side: the neighbour that is not the cut's (path / pad); else the one farther from a path
          const fa = fixed(a);
          const fb = fixed(b);
          if (fa && fb) {
            // (a tip between two paths — a terrace's corner poking between a stair's two sides: no outer side to fill, so the
            // tip itself comes down just under the limit, never a path or pad and never by more than 1.5 m)
            const to = Math.max(H[a], H[b]) + lim * k - 0.05;
            if (!fixed(i) && H[i] - to <= 1.5 && H[i] > to) {
              H[i] = to;
              n++;
            }
            continue;
          }
          const o = fa ? b : fb ? a : info.pathD[a] >= info.pathD[b] ? a : b;
          // (the outer side comes down from the blade's top as HILLSIDE in two benches — 57°, a 51° setback, 57°; every
          // part steeper than the walk limit — walked out along the same direction until it meets the ground: the lead's
          // "step it back in two benches so it reads as the hillside coming down to the gate")
          const dirC = (o % C) - c;
          const dirR = Math.floor(o / C) - r;
          const top = H[i];
          // (57° → a 51° setback → 57°: under the blade check's 58° — a 64° first step left a 3.7–3.9 m crest with steep
          // faces both sides — and over the 50° walk limit everywhere: no foothold on a hard line)
          const prof = (d: number) => (d < 2.4 ? d * 1.54 : d < 4.4 ? 3.7 + (d - 2.4) * 1.24 : 6.18 + (d - 4.4) * 1.54);
          for (let st = 1; st <= 10; st++) {
            const cc = c + dirC * st;
            const rr = r + dirR * st;
            if (cc < 0 || rr < 0 || cc >= C || rr >= R) break;
            const j = rr * C + cc;
            if (fixed(j)) break;
            // (near a containment line — within the rims' reach — only the first cell, as the fill always did: this pass
            // runs after the last rims, and a bench walked out onto the low side raised ground under a line's margin)
            if (st > 1 && (info.containD[j] < CONTAIN.reachH + 2 || nearWater(j))) break;
            const to = top - prof(st * cs * k);
            if (H[j] >= to) break;
            H[j] = to;
            n++;
          }
          void fill;
        }
      }
    raised += n;
    if (!n) break;
  }
  return raised;
}

/**
 * THE LAST FACE FILL (raise only): after the late passes (the rims' tilts, the temple ground, the blades' fill) a step
 * steeper than 69° outside the declared features — `carveSteps` ran before them — gets its foot raised to 69°; never a
 * path, a pad or water. Returns the vertices raised.
 */
/**
 * NO PITS (raise only, last): a vertex more than 0.6 m below all four neighbours — a one-cell hole the raise-only passes
 * left round it (a walker who drops in cannot step out: a pocket) — comes up to its lowest neighbour − 0.3 m; never
 * under or beside water. Returns the vertices raised.
 */
export function fillPits(tc: TerrainComposer, rivers: readonly River[]): number {
  const H = tc.heights;
  const C = tc.cols;
  const R = tc.rows;
  const wIx = rivers.map((rv) => new RiverIndex(rv));
  let n = 0;
  for (let r = 1; r < R - 1; r++)
    for (let c = 1; c < C - 1; c++) {
      const i = r * C + c;
      const lo = Math.min(H[i - 1], H[i + 1], H[i - C], H[i + C]);
      if (H[i] >= lo - 0.6) continue;
      const x = tc.vx(c);
      const z = tc.vz(r);
      if (wIx.some((ix) => { const k = ix.sample(x, z); return !!k && k.dist <= k.halfWidth + 3; })) continue;
      H[i] = lo - 0.3;
      n++;
    }
  return n;
}

export function lastFaceFill(tc: TerrainComposer, info: ReliefInfo, inFeature: (x: number, z: number) => boolean): number {
  const H = tc.heights;
  const C = tc.cols;
  const R = tc.rows;
  const step = Math.tan((69 * Math.PI) / 180) * tc.cellSize;
  const pads = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const fixed = (j: number) => {
    const x = tc.vx(j % C);
    const z = tc.vz(Math.floor(j / C));
    return info.pathD[j] <= PATH_SHOULDER + 0.5 || pads.some((p) => x >= p.x0 - 1 && x <= p.x1 + 1 && z >= p.z0 - 1 && z <= p.z1 + 1) || inFeature(x, z);
  };
  let raised = 0;
  for (let round = 0; round < 12; round++) {
    let n = 0;
    for (let r = 1; r < R - 1; r++)
      for (let c = 1; c < C - 1; c++) {
        const i = r * C + c;
        for (const j of [i - 1, i + 1, i - C, i + C]) {
          if (H[i] - H[j] <= step + 0.05 || fixed(j)) continue;
          H[j] = H[i] - step;
          n++;
        }
      }
    raised += n;
    if (!n) break;
  }
  return raised;
}

/**
 * NO GRAB LEDGE BEYOND A LINE (the lip rule): on the shelf above a containment line, within 26 m of it, where that shelf
 * stands low over the arena's floor (< 12 m — a graded forest walk past the seal), no free rock solid: its top is a
 * ledge within a long jump's grab from the cut floor in front of the seal. Returns the rocks removed.
 */
export function dropLipRocks(b: LevelBuilder, info: ReliefInfo): number {
  const keep = new Set(['stepping-stone', 'seal', 'runnable', 'grab', 'bridge']);
  const arenaYs = info.layout.stops.filter((q) => q.boss && q.pad).map((q) => q.y);
  const g = info.grid;
  let n = 0;
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const so = b.solids[i];
    if (so.material !== 'rock' || keep.has(so.tag ?? '')) continue;
    const x = (so.box.min.x + so.box.max.x) / 2;
    const z = (so.box.min.z + so.box.max.z) / 2;
    const k = clamp(Math.round((z - g.originZ) / g.cellSize), 0, g.rows - 1) * g.cols + clamp(Math.round((x - g.originX) / g.cellSize), 0, g.cols - 1);
    if (info.containD[k] >= 26 || info.arenaGroups.includes(info.shelfIndex(x, z))) continue;
    const sY = info.shelf(x, z);
    const low = Math.max(-Infinity, ...arenaYs.filter((ay) => ay < sY - 0.5));
    if (so.box.max.y - low >= 12) continue;
    b.solids.splice(i, 1);
    n++;
  }
  return n;
}

/**
 * NO LANDFORM ROCK WITHIN LIP REACH BEYOND A LINE (the lead 0885d5c6: outcrop #959 beyond A2's line, 5.88 m over standable
 * ground 19.8 m off against the table's 5.81): a landform rock (not a parkour face, seal, stepping stone, grab or bridge)
 * on a shelf above an arena's, within 40 m of a containment line, goes when its top stands within the leg's lip reach
 * (`kitForLeg(...).lip(gap)` + 0.8 m) of any standable ground (≤ the walk limit) on that arena's side within 40 m. Raise
 * nothing, remove only: containment can only improve. Returns the rocks removed.
 */
export function dropReachRocks(b: LevelBuilder, info: ReliefInfo): number {
  const keep = new Set(['stepping-stone', 'seal', 'runnable', 'grab', 'bridge']);
  const g = info.grid;
  const legs = ascentLegs(info.layout);
  const hf = b.hf;
  let n = 0;
  for (let i = b.solids.length - 1; i >= 0; i--) {
    const so = b.solids[i];
    if (so.material !== 'rock' || keep.has(so.tag ?? '')) continue;
    const B = so.box;
    const x = (B.min.x + B.max.x) / 2;
    const z = (B.min.z + B.max.z) / 2;
    const k = clamp(Math.round((z - g.originZ) / g.cellSize), 0, g.rows - 1) * g.cols + clamp(Math.round((x - g.originX) / g.cellSize), 0, g.cols - 1);
    if (info.containD[k] >= 40) continue;
    const si = info.shelfIndex(x, z);
    const below = info.arenaGroups.filter((ga) => ga < si);
    if (!below.length) continue;
    const K = kitForLeg(legOfZ(legs, z));
    let hit = false;
    for (let gx = x - 40; gx <= x + 40 && !hit; gx += g.cellSize)
      for (let gz = z - 40; gz <= z + 40 && !hit; gz += g.cellSize) {
        const d = Math.hypot(Math.max(B.min.x - gx, 0, gx - B.max.x), Math.max(B.min.z - gz, 0, gz - B.max.z));
        if (d > 40 || d < 0.5) continue;
        // (the near side as the report judges it: a lower shelf's ground, or a cell labelled higher that stands more than
        // 2 m under its shelf — a cut, a court's floor)
        const gh = hf.height(gx, gz);
        const sIdx = info.shelfIndex(gx, gz);
        if (!below.some((ga) => sIdx <= ga) && !(sIdx >= si && gh < info.shelf(gx, gz) - 2)) continue;
        if (hf.slopeDeg(gx, gz) > MAX_WALK_SLOPE_DEG) continue;
        const lp = K.lip(d);
        if (lp === -Infinity) continue;
        if (B.max.y - gh <= lp + LINE_TOP_MARGIN_MIRROR) hit = true;
      }
    if (hit) {
      // (recorded, not removed: `roundRocks` takes it out after it splits it, so its pieces take their ids as on main —
      // the lead's rule: on today's layout no solid that exists on main changes its id)
      deferRockDrop(b, so);
      n++;
    }
  }
  return n;
}

/**
 * A CUT WALL'S SKYLINE WANDERS AND ROLLS (the lead's a2-line frame: "bare planes with ruler-straight top edges"): within
 * 13 m of a path, ground standing ≥ 7 m over the path beside it (above every reach from the cut's floor) rises by a slow
 * noise of 0–2.4 m (wavelengths 6–15 m), raise only — the margins only grow. Returns the vertices raised.
 */
export function cutWallRoll(tc: TerrainComposer, info: ReliefInfo): number {
  const H = tc.heights;
  const pads = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  let n = 0;
  tc.forEachIn(rectXZ(tc.originX, tc.originZ, tc.maxX, tc.maxZ), (i, x, z) => {
    const d = info.pathD[i];
    if (d < 2.5 || d > 13) return;
    if (H[i] < info.pathY[i] + 7) return;
    if (pads.some((p) => x >= p.x0 - 1 && x <= p.x1 + 1 && z >= p.z0 - 1 && z <= p.z1 + 1)) return;
    const w = 0.6 * (valueNoise(x / 6, z / 6, 9901) * 0.5 + 0.5) + 0.4 * (valueNoise(x / 15, z / 15, 9907) * 0.5 + 0.5);
    const r = 2.4 * clamp((w - 0.35) / 0.5, 0, 1) * smoothstep(2.5, 5, d);
    if (r > 0.05) {
      H[i] += r;
      n++;
    }
  });
  return n;
}

/**
 * NO WATER ABOVE ITS OWN BANK: a vertex just outside a record's water line (≤ 1.5 m past it) and under no other water,
 * standing below that water's surface, comes up to it + 0.02 m (raise only). A fall's lip and face (within 3 m of the
 * lip, downstream of it) keep their drop. Returns the vertices raised.
 */
/**
 * A BANK THAT IS NEARLY A DROP BECOMES A CLEAR ONE (the water-run rule: within 2 m beyond the water the ground is a step,
 * a ramp ≤ 25° or a clear drop ≥ 1 m — never in between). On the journey, a dry vertex within 2.2 m of a flowing reach's
 * edge standing 0.55 … 1.15 m over its surface comes up to the surface + 1.15 (raise only; never on a path's floor, never
 * by a fall).
 * Upstream grading shifts banks by centimetres: a lip that was a drop by 0.02 m became ambiguous (journey seed 2,
 * (77, 326.7), the lead cd7d6861's river bends). Returns the vertices raised.
 */
export function clearNearDrops(tc: TerrainComposer, info: ReliefInfo, reaches: readonly River[], falls: readonly { lip: { x: number; z: number }; foot: { x: number; z: number } }[]): number {
  if (!journeyOf(info.layout)) return 0; // (the journey only: today's level and its pins stay as they are)
  const ix = reaches.filter((r) => r.flow > 0).map((r) => new RiverIndex(r));
  const H = tc.heights;
  // (never on a declared flat: a stop's pad or annex (+ 1 m) — the pond camp's pad sits on its bank — or what the relief
  // protects)
  const flats = info.layout.stops.flatMap((q) => [...(q.pad ? [q.pad] : []), ...(q.annex ?? [])]);
  const prot = reliefProtect(info);
  let n = 0;
  tc.forEachIn(rectXZ(tc.originX, tc.originZ, tc.maxX, tc.maxZ), (i, x, z) => {
    if (info.pathD[i] <= PATH_SHOULDER + 0.2) return;
    if (flats.some((r) => x >= r.x0 - 1 && x <= r.x1 + 1 && z >= r.z0 - 1 && z <= r.z1 + 1) || prot(x, z)) return;
    if (falls.some((f) => Math.hypot(f.lip.x - x, f.lip.z - z) < 6 || Math.hypot(f.foot.x - x, f.foot.z - z) < 6)) return;
    for (const r of ix) {
      const k = r.sample(x, z);
      // (the vertex within 2.2 m beyond the edge carries the drop itself: at 1.15 m it puts ≥ 1.045 m under the rule's 2 m
      // sample whatever lies between — the bilinear surface, not the vertex, is what the rule samples)
      if (!k || k.dist <= k.halfWidth || k.dist > k.halfWidth + 2.2) continue;
      const rise = H[i] - k.surfaceY;
      if (rise >= 0.55 && rise < 1.15) {
        H[i] = k.surfaceY + 1.15;
        n++;
      }
      break;
    }
  });
  return n;
}

export function dryEdges(tc: TerrainComposer, water: readonly River[], falls: readonly { lip: { x: number; y: number; z: number }; foot: { x: number; z: number }; dir: { x: number; z: number }; halfWidth: number }[], deepKeep: (x: number, z: number) => boolean = () => false): number {
  const H = tc.heights;
  const idx = water.map((w) => new RiverIndex(w));
  // (a fall's face: from 1.5 m above its lip to 1 m past its foot, across its width + 2 m)
  const faceOf = (x: number, z: number) =>
    falls.some((f) => {
      const a = (x - f.lip.x) * f.dir.x + (z - f.lip.z) * f.dir.z;
      const lat = Math.abs((x - f.lip.x) * f.dir.z - (z - f.lip.z) * f.dir.x);
      return a > -1.5 && a < Math.hypot(f.foot.x - f.lip.x, f.foot.z - f.lip.z) + 1 && lat < f.halfWidth + 2;
    });
  let n = 0;
  water.forEach((rv, k) => {
    const hw = Math.max(...rv.widths) / 2;
    const xs = rv.points.map((q) => q.x);
    const zs = rv.points.map((q) => q.y);
    tc.forEachIn(rectXZ(Math.min(...xs) - hw - 2, Math.min(...zs) - hw - 2, Math.max(...xs) + hw + 2, Math.max(...zs) + hw + 2), (i, x, z) => {
      const h = idx[k].sample(x, z);
      if (!h || h.dist > h.halfWidth + 3.5) return;
      // (inside the water line, within 2 m of it (≤ 40 % of the half-width): the bed no deeper than 0.3 m — a shallow margin, so the ground between
      // the last wet vertex and the first dry one never dips under the surface on the 2 m grid)
      if (h.dist <= h.halfWidth) {
        // (at least 1 m: a 3 m brook kept 0.55 m of water 0.76 m inside its edge)
        if (h.dist > h.halfWidth - Math.min(2, Math.max(1, h.halfWidth * 0.4)) && H[i] < h.surfaceY - 0.3 && !faceOf(x, z) && !deepKeep(x, z)) {
          H[i] = h.surfaceY - 0.3;
          n++;
        }
        return;
      }
      // (+ 0.05: the bilinear ground 1 m out, between this vertex and a shallow-margin one at − 0.3, then clears the
      // movement coder's 0.155 m with margin — + 0.02 sat on it, and a ring trimmed at a lip tipped it under)
      if (H[i] >= h.surfaceY + 0.05) return;
      if (idx.some((o) => { const q = o.sample(x, z); return !!q && q.dist <= q.halfWidth; })) return;
      if (faceOf(x, z)) return;
      H[i] = h.surfaceY + 0.05;
      n++;
    });
  });
  return n;
}

/**
 * WEDGES (lead 88a18baa — a chasing henchman and a test player stuck at a steep toe): grid cells where a body that slid
 * there can neither slide on nor walk away — steeper than the walk limit (either triangle), a sink (no neighbour's lowest
 * corner lower by > 5 cm), walled by ≥ 2 steeper side neighbours rising from it, with no walkable cell among its eight
 * neighbours, and not in water (water is its own way out). A report: the real motor is the judge of any it lists.
 */
export function wedgeCells(level: Level, walkDeg = MAX_WALK_SLOPE_DEG): { x: number; z: number; y: number; slope: number }[] {
  const t = level.terrain;
  const C = t.cols;
  const R = t.rows;
  const cs = t.cellSize;
  const H = t.heights;
  const v = (c: number, r: number) => H[r * C + c];
  const slope = new Float32Array((C - 1) * (R - 1));
  const lo = new Float32Array((C - 1) * (R - 1));
  for (let r = 0; r < R - 1; r++)
    for (let c = 0; c < C - 1; c++) {
      const a = v(c, r);
      const b = v(c + 1, r);
      const d = v(c, r + 1);
      const e = v(c + 1, r + 1);
      const g1 = Math.hypot((b - a) / cs, (d - a) / cs);
      const g2 = Math.hypot((e - d) / cs, (e - b) / cs);
      slope[r * (C - 1) + c] = (Math.atan(Math.max(g1, g2)) * 180) / Math.PI;
      lo[r * (C - 1) + c] = Math.min(a, b, d, e);
    }
  const water = level.rivers.map((rv) => new RiverIndex(rv));
  const wet = (x: number, z: number) => water.some((ix) => { const k = ix.sample(x, z); return !!k && k.dist <= k.halfWidth; });
  const out: { x: number; z: number; y: number; slope: number }[] = [];
  for (let r = 1; r < R - 2; r++)
    for (let c = 1; c < C - 2; c++) {
      const k = r * (C - 1) + c;
      if (slope[k] <= walkDeg) continue;
      let walkN = false;
      let sink = true;
      let walls = 0;
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const kk = (r + dr) * (C - 1) + (c + dc);
          if (slope[kk] <= walkDeg) walkN = true;
          if (lo[kk] < lo[k] - 0.05) sink = false;
          if ((!dr || !dc) && slope[kk] > walkDeg && lo[kk] > lo[k]) walls++;
        }
      if (walkN || !sink || walls < 2) continue;
      const x = t.originX + (c + 0.5) * cs;
      const z = t.originZ + (r + 0.5) * cs;
      if (wet(x, z)) continue;
      out.push({ x, z, y: lo[k], slope: slope[k] });
    }
  return out;
}

/**
 * LEVEL YARDS (flat, dry, clear ground for a set-piece encounter): 8 m round a post, ≤ 6° on the interpolated surface, no
 * planting, no thicket or tall grass, no rock.
 * - the GATE-STAIRS YARD (−20, 6.0, −121): open ground below the A1 gate stairs, 7 m south of the first ask (−21, −114) —
 *   A1's cut wall (18–20 m) stands at z −108, and on seed 42 its face wanders to z −110 as far as x −22. Kept as open
 *   ground (no encounter is posted there now).
 * - the TOLL-ROAD KEEPER's YARD (45.1, 4.7, −173.7) (lead / world coder: the lone heavy a player meets before the King,
 *   in the reveal's river-bank clearing): the river moved ≈ 3–5.5 m west there (`VALLEY_RIVER`) so its edge keeps
 *   ≈ 11.5 m off; the road's line and height through it unchanged (it already runs at ≈ 4.7).
 */
export interface LevelYard {
  x: number;
  z: number;
  r: number;
  /** Levelled to every vertex within `r + full` m (the knolls included); to `r + full + 0.5` m only those within 1.6 m. */
  full: number;
}
export const GATE_STAIRS_YARD: LevelYard = { x: -20, z: -121, r: 8, full: 1.5 };
export const KEEPER_YARD: LevelYard = { x: 45.1, z: -173.7, r: 8, full: 3 };
export const yardRect = (y: LevelYard): Rect => ({ x0: y.x - y.r, z0: y.z - y.r, x1: y.x + y.r, z1: y.z + y.r });
/** The keeper's yard's keep-out (the world coder's 17 m square). */
export const KEEPER_YARD_RECT: Rect = { x0: 36.6, z0: -182.2, x1: 53.6, z1: -165.2 };
export const GATE_STAIRS_YARD_RECT: Rect = yardRect(GATE_STAIRS_YARD);
/** Levels a yard to `y`. Returns the vertices changed. */
export function levelYard(tc: TerrainComposer, Y: LevelYard, y: number): number {
  const H = tc.heights;
  let n = 0;
  const R = Y.r + Y.full + 0.5;
  tc.forEachIn(rectXZ(Y.x - R, Y.z - R, Y.x + R, Y.z + R), (i, x, z) => {
    const d = Math.hypot(x - Y.x, z - Y.z);
    if (d > R || H[i] === y) return;
    if (d > Y.r + Y.full && Math.abs(H[i] - y) > 1.6) return;
    H[i] = y;
    n++;
  });
  return n;
}
/** The leg-1 yards (only where the A1 camp is): the gate stairs' at the camp floor, the keeper's at the road (4.7). */
export function legOneYards(tc: TerrainComposer, layout: AscentLayout): number {
  const a1 = layout.stops.find((st) => st.boss === 'banditKing' && st.pad);
  if (!a1) return 0;
  // (the gate stairs' yard is gone: the fort's NW tower and north wall stand on it — `fortBluff`)
  return levelYard(tc, KEEPER_YARD, 4.7);
}

/**
 * THE BANDIT KING'S FORT (the user: "a more fort style layout but with walls that have crumbled in certain regions … you
 * can regenerate the landscape in the first region"; the lead's d9032fc2; the world coder's first cut): the ground a
 * ruined fort stands on — the numbers the world coder's plan uses, in one place so they cannot drift.
 * - the TERRACE (x −24 … 16, z −162 … −118) level at the King's pad height: every wall line, tower and the court on it
 *   (flat within 10 cm under each wall). The King's pad (x −16 … 16, z −156 … −124) and his east bank (x 16 → 18, a
 *   2.5–3.05 m drop along z −156 … −126) are unchanged.
 * - DRY DITCHES under the west, north and south walls: the inner slope under the wall 40°, a floor, the outer slope 28°
 *   (walkable) up to the ground — only ever lowering; the north one keeps 6 m off A1's cut wall (its rim by z −112), the
 *   south one climbs into the valley side's toe.
 * - CROSSINGS: the north BREACH (x −12 … −4) and the west postern (z −140) and the south crossing (x 0): causeways at
 *   the terrace's height, ramps ≤ 24° down into the ditch's floor either side (the chasers cross there).
 * - (the east gatehouse's footings over the teeter bank: pending the lead's ruling — the bank is not touched here.)
 */
export const FORT_BLUFF = {
  y: 6.0,
  terrace: { x0: -24, z0: -162, x1: 16, z1: -118 },
  innerDeg: 40,
  outerDeg: 28,
  rampDeg: 24,
  ditches: [
    // inner edge (the wall's outer face) as a line, the outward direction, its extent along the line, depth, floor width
    { id: 'west', axis: 'x' as const, at: -24, out: -1, from: -168, to: -112, depth: 2.5, floor: 1.5, maxOff: 99 },
    { id: 'north', axis: 'z' as const, at: -118, out: 1, from: -32, to: 6, depth: 2.0, floor: 0, maxOff: 99 },
    // (the south one stops short of the valley side's toe — its outer side IS the toe, untouched beyond 3.5 m: cutting
    // into the toe's 68° foot left a cliff the face fill raised back)
    { id: 'south', axis: 'z' as const, at: -162, out: -1, from: -32, to: 10, depth: 2.0, floor: 0, maxOff: 3.5 },
  ],
  // (the approved plan: the north BREACH x −6 … 2 is the only opening in the curtain besides the gatehouse — no west
  // postern, no south breach (the lead: no fifth opening); a walker in the west or south ditch walks out along it)
  crossings: [
    { ditch: 'north', at: -2, half: 4 }, // the breach, x −6 … 2
  ] as readonly { ditch: 'west' | 'north' | 'south'; at: number; half: number }[],
  // THE GATEHOUSE'S FOOTINGS (the lead f60540e2): the two gate towers stand to x 18, over the teeter bank — level ground
  // at the terrace's height under each; the teeter keeps z −156 … −152, −134 … −126 and the passage z −147.5 … −142.5;
  // the river's west edge held ≥ 18.3 along them (relief.draft's VALLEY_RIVER)
  footings: [
    { id: 'gate south', x0: 14, z0: -152, x1: 18, z1: -147.5 },
    { id: 'gate north', x0: 14, z0: -142.5, x1: 18, z1: -138 },
  ],
  /** The teeter bank's stretches (the King teeters there): a 2.5–3.05 m drop from x 16 to x 18. */
  teeter: [
    { z0: -156, z1: -152 },
    { z0: -147.5, z1: -142.5 },
    { z0: -134, z1: -126 },
  ],
} as const;

/** The fort's footprint — its terrace and ditches: no forest, no undergrowth, no thicket (a designated clearing). */
export const FORT_FOOTPRINT: Rect = { x0: -34, z0: -168, x1: 16, z1: -112 };

/** THE PLANTING BUDGET'S FALLOFF (the lead, the world coder's rule): undergrowth at full density within 12 m of a path,
 *  thinning linearly to 25 % by 40 m and staying there — the ground a player walks and sees keeps its cover. */
export function undergrowthFalloff(info: ReliefInfo): (x: number, z: number) => number {
  const gi = info.grid;
  return (x, z) => {
    const d = info.pathD[clamp(Math.round((z - gi.originZ) / gi.cellSize), 0, gi.rows - 1) * gi.cols + clamp(Math.round((x - gi.originX) / gi.cellSize), 0, gi.cols - 1)];
    return d <= 12 ? 1 : d >= 40 ? 0.25 : 1 - (0.75 * (d - 12)) / 28;
  };
}

/**
 * THE PER-LEG BUDGET (the perf worker's measurement on the journey layout, brief c25a3fcf, via the lead): per-frame cost
 * follows bamboo canes and, less, tree trunks; grass, ferns, shrubs, rocks and reeds are close to free. Per leg and for
 * the whole map.
 * RAISED 2026-12-22 (the captain, on the performance worker's check): the map's decor from 22,000 and its zones from 500, which protect
 * loading time and memory, NOT frame time, and leg 3's solids from 1300. No free pass: how much may stand close to a path is a limit of its
 * own (`near`, the performance worker's).
 */
export const LEG_BUDGET = {
  leg: { decor: 7500, canes: 3000, trees: 1500, solids: 1300, zones: 160 },
  /** a leg's own limit where it differs */
  // (leg 3: 2,000 solids, was 1,600 — the captain, on Performance's word, 2026-12-23, with the fork in the thousand gates. Tree trunks are filed by
  // square, so more of them cost loading time and not a measurable amount per game step (1,600 more trunks measured). It guards the loading, not the frame)
  // (leg 2: 1,600, was 1,300 — the captain, 2026-12-23, Performance agrees: the summer maze, the walled village and the wood inside it)
  // (leg 2: 1,900, was 1,600 — Captain & Performance, 2026-12-24: both cobbled pond arches + wooden bridges + summer maze/village hit ~1,804; spatially indexed, ≤ 4.98 M world tris)
  // (leg 3: 2,600, was 2,000 — Captain, 2026-12-24: Watch v2 (tower, wood, crags); Performance: standing solids cost no measurable time per step (24 Dec), the near density decides)
  legs: { 2: { solids: 1900, zones: 320 }, 3: { solids: 2600 } } as Record<number, { solids?: number; zones?: number }>,
  // Zones: leg 2 raised from 160, the map from 600 (the captain, on the performance worker's measurement, 2026-12-23). The old limits bounded a lookup
  // that walked every dense zone of the map with each question: 0.8 µs with 160 zones, 2.4 to 3.1 µs with 481. Since the lookup by squares
  // (growth.ts) a question asks only the zones near him: 0.07 µs with 481, whatever stands elsewhere.
  // (decor: 30,000 and zones: 600, were 22,000 and 500 — the captain, 2026-12-22, for the woods and mazes to come. Scenery protects
  // LOAD TIME and memory, not frame time)
  // (solids: 4,200, was 3,500 — Performance, 2026-12-22, with the palace and leg 3's far bank in. It protects loading, not frame time:
  // crowding in one spot is what costs during play. Need more? Bring a load measurement)
  // (solids: 5,600, was 4,200 — the captain, 2026-12-23, on Performance's measurement: the sakura maze brings about 450 and costs 91 ms of loading on a normal
  // computer. In one step for all the woods and mazes to come)
  // (decor: 34,000, was 30,000; zones: 800, was 600 — the captain on Performance's proposal, 2026-12-23, for the summer woods and the village)
  // (solids: 6,000, was 5,600 — Performance, 2026-12-23: summer + sakura + maple den + both cobbled arches reach ~5,690; indexed in spatial grid, no per-step cost)
  // (solids: 6,800, was 6,000 — Captain & Performance, 2026-12-24: campfire clearing + mausoleum + summer reached 6,047, with graveyard and Watch to follow; no measurable per-step cost, < 40 ms estimated load, room to ~7,500 without a new check)
  map: { decor: 34000, canes: 6000, solids: 6800, zones: 800 },
  /**
   * How many pieces may stand within `r` metres of a path, a SAMPLED check (a point every 10 m or less along each path, `densestNearPaths`):
   * this one protects FRAME TIME, because what stands around the camera is what costs while playing. The first numbers were the densest place that had been measured and passed
   * (the thousand gates: 3,736 and 9,629). Need more? Bring the performance worker a timing.
   */
  near: [
    // 7,000 within 60 m, was 4,000 (Performance, 2026-12-23, measured in the summer maze at (-23, 31), sprinting): 8,407 plants cost
    // 0.3 to 0.5 ms a frame more than 4,235. The triangles set the limit: the view passes 5 M at about 7,300.
    { r: 60, decor: 7000 },
    // (12,000 within 140 m, was 10,250 — the captain on Performance's proposal, 2026-12-23. It replaces the 10,250 that was to go back to
    // 10,000 with leg 3's fork)
    { r: 140, decor: 12000 },
  ],
} as const;

/** The densest place along the level's paths for each `LEG_BUDGET.near` radius: pieces within `r` of a point on a path
 *  (paths sampled every 10 m or less). */
export function densestNearPaths(level: Level): { r: number; decor: number; x: number; z: number; path: string }[] {
  const CELL = 35;
  const cells = new Map<string, { x: number; z: number }[]>();
  for (const { pos } of level.decor) {
    const k = `${Math.floor(pos.x / CELL)},${Math.floor(pos.z / CELL)}`;
    const c = cells.get(k);
    if (c) c.push(pos);
    else cells.set(k, [pos]);
  }
  const count = (x: number, z: number, r: number): number => {
    let n = 0;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++)
        for (const p of cells.get(`${i},${j}`) ?? []) if ((p.x - x) ** 2 + (p.z - z) ** 2 <= r * r) n++;
    return n;
  };
  const worst = LEG_BUDGET.near.map(({ r }) => ({ r, decor: 0, x: 0, z: 0, path: '' }));
  for (const path of level.paths ?? [])
    for (let i = 0; i < path.points.length; i++) {
      const a = path.points[i];
      const b = path.points[i + 1] ?? a;
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 10));
      for (let k = 0; k < steps; k++) {
        const x = a.x + ((b.x - a.x) * k) / steps;
        const z = a.z + ((b.z - a.z) * k) / steps;
        for (const w of worst) {
          const n = count(x, z, w.r);
          if (n > w.decor) Object.assign(w, { decor: n, x, z, path: path.id });
        }
      }
    }
  return worst;
}

/** The budget's breaches (empty when every leg and the map fit). Trees: maple, pine, blossom (not shrub-tagged scrub). */
export function legBudgetProblems(level: Level): string[] {
  const out: string[] = [];
  const per = new Map<number, { decor: number; canes: number; trees: number; solids: number; zones: number }>();
  const g = (leg: number | undefined) => {
    if (leg === undefined) return null;
    if (!per.has(leg)) per.set(leg, { decor: 0, canes: 0, trees: 0, solids: 0, zones: 0 });
    return per.get(leg)!;
  };
  for (const d of level.decor) {
    const e = g(d.leg);
    if (!e) continue;
    e.decor++;
    if (d.kind === 'bamboo') e.canes++;
    else if ((d.kind === 'maple' || d.kind === 'pine' || d.kind === 'blossom') && d.tag !== 'shrub') e.trees++;
  }
  for (const s of level.solids) { const e = g(s.leg); if (e) e.solids++; }
  for (const z of level.zones) { const e = g(z.leg); if (e) e.zones++; }
  for (const [leg, e] of [...per].sort((a, c) => a[0] - c[0]))
    for (const k of ['decor', 'canes', 'trees', 'solids', 'zones'] as const) {
      const most = (k === 'solids' || k === 'zones' ? LEG_BUDGET.legs[leg]?.[k] : undefined) ?? LEG_BUDGET.leg[k];
      if (e[k] > most) out.push(`leg ${leg}: ${e[k]} ${k} (≤ ${most})`);
    }
  const mapN = { decor: level.decor.length, canes: level.decor.filter((d) => d.kind === 'bamboo').length, solids: level.solids.length, zones: level.zones.length };
  for (const k of ['decor', 'canes', 'solids', 'zones'] as const) if (mapN[k] > LEG_BUDGET.map[k]) out.push(`the map: ${mapN[k]} ${k} (≤ ${LEG_BUDGET.map[k]})`);
  densestNearPaths(level).forEach((w, i) => {
    const max = LEG_BUDGET.near[i].decor;
    if (w.decor > max) out.push(`near the paths: ${w.decor} decor within ${w.r} m of (${w.x.toFixed(0)}, ${w.z.toFixed(0)}) on '${w.path}' (≤ ${max})`);
  });
  return out;
}

/** Shapes the fort's ground (only where the A1 camp is). Returns the vertices changed. */
export function fortBluff(tc: TerrainComposer, layout: AscentLayout, info?: ReliefInfo): number {
  const a1 = layout.stops.find((st) => st.boss === 'banditKing' && st.pad);
  if (!a1) return 0;
  const F = FORT_BLUFF;
  const y = a1.y;
  const H = tc.heights;
  let n = 0;
  const set = (i: number, v: number) => {
    if (Math.abs(H[i] - v) > 1e-6) {
      H[i] = v;
      n++;
    }
  };
  // the terrace, and the gate towers' footings over the bank
  tc.forEachIn(rectXZ(F.terrace.x0, F.terrace.z0, F.terrace.x1, F.terrace.z1), (i) => set(i, y));
  for (const f of F.footings) tc.forEachIn(rectXZ(f.x0, f.z0, f.x1, f.z1), (i) => set(i, y));
  // the ditches (lower only), then the crossings (raise back to a causeway, ramps ≤ 24° into the floor)
  const tI = Math.tan((F.innerDeg * Math.PI) / 180);
  const tO = Math.tan((F.outerDeg * Math.PI) / 180);
  const tR = Math.tan((F.rampDeg * Math.PI) / 180);
  for (const d of F.ditches) {
    const a = d.depth / tI;
    const reach = a + d.floor + d.depth / tO + 2;
    const r = d.axis === 'x' ? rectXZ(Math.min(d.at, d.at + d.out * reach), d.from, Math.max(d.at, d.at + d.out * reach), d.to) : rectXZ(d.from, Math.min(d.at, d.at + d.out * reach), d.to, Math.max(d.at, d.at + d.out * reach));
    tc.forEachIn(r, (i, x, z) => {
      const off = ((d.axis === 'x' ? x : z) - d.at) * d.out; // outward from the wall's face
      if (off <= 0 || off > d.maxOff) return;
      // (never under a path: the gate stairs run on the north ditch's outer side — a berm at the terrace's height)
      if (info && info.pathD[i] <= PATH_SHOULDER + 0.6) return;
      const dep = off < a ? off * tI : off < a + d.floor ? d.depth : Math.max(0, d.depth - (off - a - d.floor) * tO);
      // (the extent's ends ease out over 3 m: no square end)
      const along = d.axis === 'x' ? z : x;
      const endFade = Math.min(1, Math.max(0, Math.min(along - d.from, d.to - along) / 3));
      const tgt = y - dep * endFade;
      if (tgt < H[i]) set(i, tgt);
    });
  }
  for (const c of F.crossings) {
    const d = F.ditches.find((q) => q.id === c.ditch)!;
    const reach = d.depth / tI + d.floor + d.depth / tO + 2;
    const r = d.axis === 'x' ? rectXZ(Math.min(d.at, d.at + d.out * reach), c.at - c.half - 8, Math.max(d.at, d.at + d.out * reach), c.at + c.half + 8) : rectXZ(c.at - c.half - 8, Math.min(d.at, d.at + d.out * reach), c.at + c.half + 8, Math.max(d.at, d.at + d.out * reach));
    tc.forEachIn(r, (i, x, z) => {
      const along = d.axis === 'x' ? z : x;
      const off = Math.max(0, Math.abs(along - c.at) - c.half);
      const tgt = y - off * tR;
      if (tgt > H[i]) set(i, Math.min(y, tgt));
    });
  }
  return n;
}

