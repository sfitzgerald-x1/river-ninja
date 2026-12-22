// THE ASCENT — `buildAscent(seed)`: one run up a rising valley (src/world/ascent/layout.ts): the spawn grove, the
// sakura camp, the Bandit King's toll camp, the gate stairs and the shrine alley, the mirror pond with its island and
// great tree, the Dragon Empress's lantern court, the thousand gates and the slot ravine, the Hollow Ronin's sunken
// shrine, the great stair to the temple gate, and the Shogun's hilltop temple. Seeds vary the relief noise and the
// dressing (forest, understory, bamboo); the path, the arenas and every post are the same on every seed.
import { MAX_WALK_SLOPE_DEG, type Backdrop, type EnemySpawn, type Fort, type Level, type LevelPath, type PathSurface, type Solid } from '../../core/contract';
import { addShrines, arenaStartOf, chainArc, quietStartProblem, type ArenaStart, chainOf, entryArc, shrineOrder, type ChainPt, type ShrineApproach } from '../shrines';
import { pathChain } from './closure';
import { alleySignposts } from './alleySigns';
import { box3, clamp, Rng } from '../../core/math';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { LevelBuilder } from '../builder';
import { bambooGrove, densestWindow, GROVE_DATA, jitterGrid, nearSolid, tree, type BambooGrove, type TreeKind } from '../forest';
import { BAMBOO, DECOR_ROCK_MAX_H, DECOR_SIZE, FEET_LIFT, plainTrunk } from '../metrics';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../trunks';
import { segRectDist, type LandformCtx, type LandformHook, type Site } from '../sites';
import { loneTallRocks, roundRocks, runLateTerrain } from '../landforms';
import { rectXZ } from '../terrain';
import { Heightfield } from '../../core/terrain';
import { vinedBlock } from '../structures';
import { A2, arenaFrames, ARENAS, BOSS_IDS, buildArenas, closedCourt, FORT_POST_ARCHERS, TEMPLE_CLIFF_GROUP, type ArenaFrame, FORT_SHRINE_ACTIVATION, FORT_SHRINE_SPOTS, keepArenas, OPEN_FORTS, setClass } from './arenas';
import { LATE_SOLIDS } from './arenaKit';
import { platform, RONIN_COLUMNS, stairs, templeGate, torii, TORII, TORII_PLACED, toriiScale, wall } from './kit';
import { ASCENT, CROSSINGS, legAt, LEGS, SNOW, SPAWN_AXIS, SPAWN_GATE, stop as stopOf, type AscentLayout, type AscentPath, type PlannedClass } from './layout';
import { mergedDeepWater } from './hazards';
import { curtainFrame, trimAtLips, withFalls } from '../water';
import { inCorridor, newComposer, resetCorridorField } from './relief';
import { attachLines, buildLines, lineKeepOut } from './lines';
import { ascentBiome, ascentLandforms, ascentRelief, ascentReliefSolids, ascentWater, ascentWaterHazards, designatedOpen, FOLIAGE_REACH, layoutRiver, plantSlopeForest, plantUndergrowth, RELIEF, sealBoxes, templeEdge, type Biome, type ReliefInfo, clearCurtains } from '../relief';
import type { Box3 } from '../../core/math';
/** THE LAYOUT BEING BUILT (step S): set by `buildAscent` from `opts.layout` for the duration of one build (builds are
 *  synchronous and never nest), read by every builder below instead of the module constant `ASCENT`. */
let LY: AscentLayout = ASCENT;
/** WHAT I AUTHOR on that layout (the thin journey): the paths, groups, bells and lanes south of `opts.cut` and the arenas
 *  in `opts.arenas` — the relief, water, seals' ground and generic planting still read the whole `LY`. Default: all. */
let OWN: AscentLayout = ASCENT;
let CUT = Infinity;
let ARENAS_ON: readonly string[] = ['A1', 'A2', 'A3', 'A4'];
const own = (z: number) => z < CUT;
/** The layout trimmed to what I author: paths wholly south of the cut, groups posted there (an arena's escort only with
 *  its arena), the bells and close-quarters lanes there. */
function trimmedLayout(L: AscentLayout, cut: number, on: readonly string[]): AscentLayout {
  if (L === ASCENT && cut === Infinity && on.length === 4) return L;
  // (on another layout my generic pieces — stairs, torii, the alley — take only the paths that are MINE by id: the
  // journey's own legs build their own roads and stairs; a built arena's guards and bells stand in its frame past the cut)
  const mine = L === ASCENT ? null : new Set(ASCENT.paths.map((p) => p.id));
  const arenaOwn = (stop: string, arena?: boolean) => !!arena && on.includes(stop);
  return {
    ...L,
    paths: L.paths.filter((p) => p.points.every((q) => q[2] < cut) && (!mine || mine.has(p.id))),
    groups: L.groups.filter((g) => (g.at[1] < cut || arenaOwn(g.stop, g.arena)) && !(g.arena && !on.includes(g.stop)) && !(g.fort !== undefined && !on.includes(`A${g.fort}`))),
    bells: L.bells.filter((q) => on.includes(q.stop) && (q.at[1] < cut || q.stop !== 'spawn')),
    closeQuarters: L.closeQuarters.filter((c) => c.lane.z1 < cut),
  };
}


export const ASCENT_NAME = 'The Ascent';
export interface AscentOptions {
  /** The layout to build (default today's `ASCENT`; the journey: `ascentJourneyDraft()`). */
  layout?: AscentLayout;
  /** Build my authored content (paths' stairs and torii, squads, checkpoints, platforms, sections, shrines) only south of
   *  this z (the thin journey: the pond crossing's end, where the journey coder's legs begin). Default: everywhere. */
  cut?: number;
  /** The arenas to build (default all four); the others get no fort, no boss, no seal gate. */
  arenas?: readonly string[];
  /** Arenas not built that stand as a CLOSED COURT (walled, the gate shut): stop id → its gate box on TODAY's layout
   *  (moved by the arena's frame). */
  closed?: Record<string, Box3>;
  /** Arenas built as SEAL-ONLY FORTS (the lead's ruling for a closed arena): the arena's own walls, hall and exit seal in its
   *  frame, no boss and nothing of its garrison spawned, no `gate`, `entrances: []`, `bossSpawnId: -1`, and `seal` =
   *  [its shut entrance (seal[0]: the captain's chapter end keys on it), its exit seal]: solid from the level's start
   *  through the GateController, both removed by a debug skip that covers the fort. Listed in `arenas` or not. */
  sealed?: readonly string[];
  /** Called on the built level after the planting, before the finished-level passes (the journey's `applyLeg`). */
  extend?: (level: Level, ctx: { info: ReliefInfo; layout: AscentLayout; seed: number }) => void;
  /** The level's name (default 'The Ascent'). */
  name?: string;
  /** The landform hook (rocks, terrain character) run on the terrain coder's relief; default the terrain coder's
   *  `ascentLandforms(info)`; null: none (the bare relief). */
  landforms?: LandformHook | null;
  /** The fort's three post archers (default `FORT_POST_ARCHERS`). */
  postArchers?: boolean;
}
let POST_ARCHERS = FORT_POST_ARCHERS;

/** The great trees: the sakura at the camp and the great tree on the pond's island (decor tag 'great-tree'). */
export const GREAT_TREES = {
  // at the glade's west edge, 11 m from the fire (outside its crown's drip line): the fire and its smoke stand free of
  // the tree as seen from the spawn; the crown rises behind-left of them
  sakura: { x: 43, z: -255, scale: 2.3 },
  island: { x: -32.8, z: -39, scale: 2.3 },
} as const;
/** The sakura camp's fire: the glade's centre, on the spawn's view axis (the camp stop's centre). */
export const CAMP_FIRE = { x: SPAWN_AXIS.to[0], z: SPAWN_AXIS.to[1] } as const;
/** Where the stepping stones stand (the pond-crossing path's 0.35 m-over-water points). */
export const STONE_SIZE = 1.3;
/** The spawn grove (bamboo). */
/** The bamboo valley: the grove fills the valley floor wall to wall from the spawn gate to where the valley opens at
 *  the river (z −165); the road and the glade are its only openings. */
// (layout v0.8: the floor from the spawn gate (z −433) to the reveal (z −165))
export const SPAWN_GROVE = { name: 'bamboo valley', cx: 56, cz: -300, rx: 52, rz: 152, zEnd: -165 } as const; // (the ellipse overruns both ends: its thin fringe lies outside the floor)
/** The sakura glade: round, 24 m across — the only clearing on the road through the bamboo. */
export const GLADE = { x: SPAWN_AXIS.to[0], z: SPAWN_AXIS.to[1], r: 12 } as const;
/** The reveal's river-bank clearing (cut 1A-2b): the last 20 m of the bamboo road before the reveal open onto the river —
 *  no canes within `bank` m of the river's bank there; grass, reeds and a few rocks instead. */
export const REVEAL_CLEARING = { z0: SPAWN_GROVE.zEnd - 20, bank: 6 } as const;
/** The view corridor out of the spawn (x/z lines; no cane within `half` m, denser bamboo beyond): to the fire and to
 *  the sakura's trunk. */
/** The spawn camera (core's rig at the spawn pose: 6.3 m behind the player, 3.1 m over the feet) and the sight lines the
 *  opening frame needs to pass OVER the bamboo: to the great sakura's crown and the fire's smoke column. The bamboo along
 *  them is drawn shorter (a height band, never a cleared strip). */
export const SPAWN_CAMERA = { x: 62.39, y: 13.1, z: -431.3 } as const;
// (memoised PER LAYOUT: the targets read the layout's camp stop — a memo kept across layouts gave a journey built after
// today's level today's sight lines, and moved its spawn grove's canes and trunks)
let SIGHT_TARGETS: { ly: AscentLayout; t: { x: number; y: number; z: number }[] } | null = null;
export function sightTargets(): { x: number; y: number; z: number }[] {
  if (!SIGHT_TARGETS || SIGHT_TARGETS.ly !== LY) SIGHT_TARGETS = { ly: LY, t: sightTargetsOf() };
  return SIGHT_TARGETS.t;
}
function sightTargetsOf(): { x: number; y: number; z: number }[] {
  const t = GREAT_TREES.sakura;
  const g = stopY('camp');
  const h = DECOR_SIZE.blossom.h * t.scale;
  return [
    { x: t.x, y: g + 0.62 * h, z: t.z },
    { x: t.x - 3, y: g + 0.62 * h, z: t.z },
    { x: t.x + 3, y: g + 0.62 * h, z: t.z },
    { x: CAMP_FIRE.x, y: g + 6, z: CAMP_FIRE.z },
    { x: CAMP_FIRE.x, y: g + 9, z: CAMP_FIRE.z },
    // the first scout's chest and head (he stands on the road ≈ 24 m ahead)
    ...[1.2, 1.7].map((dy) => ({ x: ROAD_AT(32).x, y: roadY(32) + dy, z: ROAD_AT(32).z })),
  ];
}

/** The ascent's groves (the shared registry, forest.ts GROVE_DATA). */
export const GROVES = GROVE_DATA;
export const HOOK_SOLIDS = new WeakMap<Level, number[]>();
/** Where the seals stand (x/z) in the level built last (torii keep 5 m off them). */
const SEAL_SPOTS: { x: number; z: number }[] = [];
/** The relief info each built ascent was made with (shelves, bands, cuts, tors). */
export const RELIEF_OF = new WeakMap<Level, ReliefInfo>();

const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** The hard line's tall gates (cut 1A-2b): the lintel top ≥ `over` over every standable surface on the arena's side within
 *  `radius` (AIR_REACH_MAX + 2 m), the arena's decks counted at floor + `deck` (ruling P), its walkable ground to floor +
 *  `ground`. Parts: posts `post` m at the span's ends and a lintel beam `lintel` m tall, both over the leaves' whole
 *  footprint (no top of the leaves left uncovered). */
export const SEAL_RULE = { over: 7.5, radius: 30, deck: 4.5, ground: 6, post: 1, lintel: 1 } as const;
const SEAL_GROUP = 1400;
const yawTo = (dx: number, dz: number) => r3(Math.atan2(dx, dz));
const path = (id: string): AscentPath => LY.paths.find((p) => p.id === id)!;
/** (dx, dz) from (x, z) to the nearest point of segment a–b (x/z of layout points). */
const nearestOn = (a: [number, number, number], b: [number, number, number], x: number, z: number): [number, number] => {
  const ex = b[0] - a[0];
  const ez = b[2] - a[2];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[2]) * ez) / (ex * ex + ez * ez || 1)));
  return [x - (a[0] + ex * t), z - (a[2] + ez * t)];
};

// ------------------------------------------------------------------------------------------------ sites
// (memoised PER LAYOUT: a journey built after today's level in the same process must not reuse today's keep-outs —
// World Art's find: six extra 'slot-wall' rocks)
let sitesMemo: { ly: AscentLayout; sites: Site[] } | null = null;
/** Keep-out shapes for the landform hook: every flat, every path corridor, the crossings, the vine foot. */
export function ascentSites(): Site[] {
  if (sitesMemo && sitesMemo.ly === LY) return sitesMemo.sites;
  const out: Site[] = [];
  for (const s of LY.stops) for (const r of [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])]) out.push({ kind: 'pad', name: s.id, rect: rectXZ(r.x0, r.z0, r.x1, r.z1), margin: 2 });
  for (const p of LY.paths) out.push({ kind: 'route', name: p.id, line: p.points.map(([x, , z]) => [x, z]), margin: p.width / 2 + 3 });
  out.push({ kind: 'crossing', name: 'toll bridge', rect: rectXZ(16, -147, 35, -143), margin: 2 });
  const P = LY.pond;
  out.push({ kind: 'crossing', name: 'mirror pond', rect: rectXZ(P.centre[0] - P.rx, P.centre[1] - P.rz, P.centre[0] + P.rx, P.centre[1] + P.rz), margin: 2 });
  out.push({ kind: 'vine', name: 'temple cliff vine', rect: rectXZ(30, 216, 38, 226), margin: 2 });
  sitesMemo = { ly: LY, sites: out };
  return out;
}

// ------------------------------------------------------------------------------------------------ pieces
/** Torii along every path that asks for them (`torii` spacing), facing along the path. */
function toriiAlong(b: LevelBuilder): void {
  for (const p of OWN.paths) {
    if (!p.torii) continue;
    const sc = toriiScale(p.width);
    let next = p.torii / 2;
    let run = 0;
    for (let k = 1; k < p.points.length; k++) {
      const [ax, , az] = p.points[k - 1];
      const [bx, , bz] = p.points[k];
      const len = Math.hypot(bx - ax, bz - az);
      while (next <= run + len) {
        const t = (next - run) / len;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        // never over a stair tread edge mid-flight: torii stand where the ground is the path (posts grounded anyway)
        // keep clear of the arenas' torii and of any structure (a torii post never wedges against a wall)
        const cx = Math.cos(yawTo(bx - ax, bz - az));
        const cz = -Math.sin(yawTo(bx - ax, bz - az));
        const clear = [-1, 1].every((s) => {
          const px = x + cx * s * TORII.postX * sc;
          const pz = z + cz * s * TORII.postX * sc;
          // …and never on another path's walked band (a corner where two paths meet)
          const onPath = LY.paths.some((q) => q.points.some((pt, k) => k > 0 && Math.hypot(...nearestOn(q.points[k - 1], pt, px, pz)) < q.width / 2 + 0.3));
          return !onPath && b.query(box3(px - 1.2, -1e4, pz - 1.2, px + 1.2, 1e4, pz + 1.2)).every((o) => o.tag === 'temple-step');
        });
        // no torii within 18 m of a seal: a post top there would be a relay over the hard line
        const nearSeal = SEAL_SPOTS.some((q) => Math.hypot(q.x - x, q.z - z) < 18 + TORII.postX);
        // …nor within 18 m of an arena pad (a post top there would be a perch over the fight: plan §11.2a)
        const nearArena = LY.stops.some((st) => st.kind === 'arena' && st.pad && x > st.pad.x0 - 18 - TORII.postX && x < st.pad.x1 + 18 + TORII.postX && z > st.pad.z0 - 18 - TORII.postX && z < st.pad.z1 + 18 + TORII.postX);
        if (clear && !nearSeal && !nearArena && !TORII_PLACED.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 4.5)) torii(b, r3(x), r3(z), yawTo(bx - ax, bz - az), sc);
        next += p.torii;
      }
      run += len;
    }
  }
}

/**
 * NO POST IN A STEEP BAND BESIDE A STAIR (the user's stuck spot at the pond stair; the lead's ruling, option 2): a torii
 * post standing on a stair's outer tread metre where the cut beside it rises steeper than the walk limit makes a V with
 * that face that a sliding body lodges in. Such a post's COLLIDER is removed after it is built (its id left unused,
 * nothing renumbered); the drawn torii stays — a player passes through a 0.5 m post standing half in the rock.
 * THE CLEAN FIX IS PARKED (the lead): the terrain coder softens the cut's shoulders to the walk limit beside the treads,
 * and these posts are solid again. Returns the removed ids.
 */
export function stairPostsOutOfSteepBands(b: LevelBuilder): number[] {
  const gone: number[] = [];
  const hf = new Heightfield(b.terrain);
  for (const p of LY.paths.filter((q) => q.stairs)) {
    const hw = p.width / 2 + 1;
    const onBand: number[] = [];
    let anySteep = false;
    for (let k = 1; k < p.points.length; k++) {
      const [ax, , az] = p.points[k - 1];
      const [bx, , bz] = p.points[k];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz, nz = ux;
      for (const s of b.solids.filter((q) => q.tag === 'torii-post')) {
        const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2;
        const t = (cx - ax) * ux + (cz - az) * uz;
        const o = (cx - ax) * nx + (cz - az) * nz;
        if (t < 0 || t > len || Math.abs(o) > hw + 0.3 || Math.abs(o) < hw - 1.2) continue;
        // the ground just outside the treads' edge beside the post: steeper than the walk limit?
        const side = Math.sign(o);
        const steep = [0, 0.25, 0.5, 0.75, 1.0, 1.25].some((d) => hf.slopeDeg(ax + ux * t + nx * side * (hw - 0.5 + d), az + uz * t + nz * side * (hw - 0.5 + d)) > MAX_WALK_SLOPE_DEG);
        onBand.push(s.id);
        if (steep) anySteep = true;
      }
    }
    // (a stair with ANY post in a steep band loses every post's collider along it: the lead ruled the pond stair's six —
    // its top pair stands on walkable ground yet still boxed a body in against the cut)
    if (anySteep) for (const id of onBand) if (!gone.includes(id)) gone.push(id);
  }
  for (let k = b.solids.length - 1; k >= 0; k--) if (gone.includes(b.solids[k].id)) b.solids.splice(k, 1);
  return gone;
}

/**
 * A STAIR's FOOT BESIDE A WALL's END POST (the user's stuck spot, the pond stair; the lead's option (b)): a wall end post
 * standing out past the treads' edge at a stair's foot, against a cut rising steeper than the walk limit, made a V a
 * sliding body lodged in. The post's COLLIDER is pulled back to 6 cm inside the treads' edge and made ROUND, and its wall's end is cut
 * back 0.15 m into the post's footprint (the wall otherwise kept: its 1.6 m top is the terrace archers' 2 × 1.5 m post):
 * no vertical face stands in the steep band, and NO NEW TOP exists (an earlier fill there was a step toward the post
 * top: the captain's reviewer). Both keep their ids (changed boxes). Returns how many posts were pulled back.
 */
function stairFootPostsBack(b: LevelBuilder): number {
  const hf = new Heightfield(b.terrain);
  let n = 0;
  for (const p of LY.paths.filter((q) => q.stairs)) {
    const [ax, , az] = p.points[0];
    const [bx, , bz] = p.points[1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6 || (ax !== bx && az !== bz)) continue;
    const ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz, nz = ux;
    const hw = p.width / 2 + 1; // (the treads' half-width: `stairs`)
    for (const s of b.solids.filter((q) => q.tag === 'wall-post')) {
      const c = [[s.box.min.x, s.box.min.z], [s.box.max.x, s.box.max.z]].map(([x, z]) => ({ t: (x - ax) * ux + (z - az) * uz, o: (x - ax) * nx + (z - az) * nz }));
      const t0 = Math.min(c[0].t, c[1].t), t1 = Math.max(c[0].t, c[1].t), o0 = Math.min(c[0].o, c[1].o), o1 = Math.max(c[0].o, c[1].o);
      if (t1 < -0.1 || t0 > 0.5) continue; // (at the foot's line)
      for (const side of [-1, 1]) {
        const outer = side > 0 ? o1 : -o0, inner = side > 0 ? o0 : -o1;
        if (!(outer > hw + 0.05 && inner < hw)) continue; // (stands out past the treads' edge on this side)
        if (![0.25, 0.5, 0.75].some((d) => hf.slopeDeg(ax + ux * (t1 + 0.3) + nx * side * (outer + d), az + uz * (t1 + 0.3) + nz * side * (outer + d)) > MAX_WALK_SLOPE_DEG)) continue;
        // the treads' edge in world x / z (the stair runs along one axis)
        const edge = (ux !== 0 ? az : ax) + (ux !== 0 ? nz : nx) * side * hw;
        const lo = s.box.min, hi = s.box.max;
        const wall = b.solids.find((w) => w.tag && WALL_RUN_TAGS.has(w.tag) && w.box.min.x <= hi.x && w.box.max.x >= lo.x && w.box.min.z <= hi.z && w.box.max.z >= lo.z && w.box.max.z <= hi.z + 0.05 && w.box.max.z > lo.z);
        // (6 cm inside the treads' edge — POST_PROUD — so no face of it is coplanar with the treads')
        const e = edge - Math.sign(side * (ux === 0 ? nx : nz)) * POST_PROUD;
        if (ux === 0) { if (side * nx > 0) hi.x = e; else lo.x = e; } else { if (side * nz > 0) hi.z = e; else lo.z = e; }
        // …and ROUND (a vertical cylinder inscribed in it): a moving player mashing jump into a flat face there still looped
        // wallSlide → air on it (the movement coder, the west post; my harness, the east) — a round face sheds him
        s.shape = 'cylinder';
        // its wall's end cut back 0.15 m into the post's footprint — enough to clear the corner; the terrace archer's
        // 2 × 1.5 m post on the wall's top (archer 125 at (−35.7, −79.2): its square runs to z −78.2) keeps its surface
        if (wall) wall.box.max.z = Math.min(wall.box.max.z, lo.z + 0.55);
        n++;
      }
    }
  }
  return n;
}

/** The shrine alley: two plain plaster walls 3 m apart, 5 m tall, 1.6 m thick (their tops are the high line). */
function shrineAlley(b: LevelBuilder, info: ReliefInfo): void {
  const cq = LY.closeQuarters.find((c) => c.name === 'the shrine alley')!;
  const L = cq.lane;
  // the relief cuts the alley into the pond shelf and lines it with rock: then no plaster walls of mine
  const cut = info.cuts.some((c) => c.lane.x0 < L.x1 && c.lane.x1 > L.x0 && c.lane.z0 < L.z1 && c.lane.z1 > L.z0);
  if (!cut) {
    // 1.6 m thick: their tops are the high line and the terrace archers' level posts (≥ 2 × 1.5 m)
    wall(b, rectXZ(L.x0 - 1.6, L.z0, L.x0, L.z1), cq.wallHeight, 'plaster', { tag: 'shrine-wall', group: 1101 });
    wall(b, rectXZ(L.x1, L.z0, L.x1 + 1.6, L.z1), cq.wallHeight, 'plaster', { tag: 'shrine-wall', group: 1101 });
  }
  // (the mouth's two lanterns: `alleyMouthSteps` stands them on the mouth steps' tops, after every scatter)
  b.decorAt('stoneLantern', L.x0 + 0.4, L.z0 - 1.2, {});
  b.decorAt('stoneLantern', L.x1 - 0.4, L.z0 - 1.2, {});
}

/** The arched bridge to the island and the stepping stones off its north shore. */
function pondCrossing(b: LevelBuilder): void {
  const pts = path('pond-crossing').points;
  const P = LY.pond;
  const water = P.surfaceY;
  // the bridge: from the last dry point of the south shore to the first dry point of the island, in 1 m deck pieces on
  // an arch (rise ≤ 0.15 m per piece), two rails, piers into the water
  const x = pts[1][0];
  const dry = (z: number) => b.th(x, z) > water + 0.15;
  // from 1.5 m before the south shore's water to 1.5 m onto the island's dry ground (each end bears ≥ 0.75 m on dry bank
  // and stands 0.5 m clear of the water: the user's "the bridge doesnt fully cross the river")
  let wet = pts[1][2];
  while (dry(wet) && wet < pts[3][2]) wet += 0.25;
  const z0 = wet - 1.5;
  let z1 = pts[3][2];
  for (let z = wet; z <= pts[3][2]; z += 0.25)
    if (dry(z)) {
      z1 = z + 1.5;
      break;
    }
  const y0 = b.th(x, z0) + 0.05;
  const y1 = b.th(x, z1) + 0.05;
  const n = Math.ceil(z1 - z0);
  const apex = Math.min(0.15 * n * 0.3, 0.9);
  const deck = (t: number) => y0 + (y1 - y0) * t + apex * 4 * t * (1 - t);
  let prev = y0;
  const bottoms: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = z0 + ((z1 - z0) * i) / n;
    const c = z0 + ((z1 - z0) * (i + 1)) / n;
    let top = deck((i + 0.5) / n);
    top = clamp(top, prev - 0.15, prev + 0.15);
    prev = top;
    bottoms.push(r3(top - 0.35));
    b.solid(box3(x - 1.4, r3(top - 0.35), r3(a), x + 1.4, r3(top), r3(c)), 'wood', { tag: 'bridge', group: 2002 });
    if (i > 0 && i < n - 1)
      for (const s of [-1, 1]) b.solid(box3(x + s * 1.4 - (s > 0 ? 0.15 : 0), r3(top), r3(a), x + s * 1.4 + (s < 0 ? 0.15 : 0), r3(top + 0.9), r3(c)), 'wood', { tag: 'beam', group: 2002 });
  }
  // two pairs of piers, each under the middle of one deck piece, up to its underside
  for (const k of [Math.floor(n / 3), Math.floor((2 * n) / 3)]) {
    // a timber pier as long as its deck piece (no wedge gap to the pieces beside it)
    const a0 = z0 + ((z1 - z0) * k) / n;
    const a1 = z0 + ((z1 - z0) * (k + 1)) / n;
    for (const s of [-1, 1]) b.grounded(rectXZ(x + s * 1.1 - 0.25, a0, x + s * 1.1 + 0.25, a1), bottoms[k], 'wood', { tag: 'pillar', group: 2002 });
  }
  // the stepping stones: flat rocks 0.35 m over the water
  for (const [sx, sy, sz] of pts) if (Math.abs(sy - (water + 0.35)) < 1e-6) b.grounded(rectXZ(sx - STONE_SIZE / 2, sz - STONE_SIZE / 2, sx + STONE_SIZE / 2, sz + STONE_SIZE / 2), water + 0.35, 'rock', { tag: 'stepping-stone', group: 2003, shape: 'cylinder' });
  // the north shore's stone landing (the last hop lands on it; the court stairs climb from it)
  const shore = pts[pts.length - 1];
  // (2.6 m either side: 10 cm wider than the court stairs' first tread, never flush with its ends — `coplanarFaces`)
  b.grounded(rectXZ(shore[0] - 2.6, shore[2] - 2.75, shore[0] + 2.6, shore[2] + 0.4), shore[1], 'stone', { tag: 'temple-step', group: 2003 });
  // stone lanterns at both bridge ends, reeds round the shore
  b.decorAt('stoneLantern', x - 2.2, z0 - 1, {});
  b.decorAt('stoneLantern', x + 2.2, z0 - 1, {});
}

/** A great tree (the glade's sakura, the island's): the crown decor (tag 'great-tree') over a plain round trunk to its
 *  fork (≤ 3.5 m) — not climbable, no bough, nothing to stand on: a landmark, not a perch. */
function greatTree(b: LevelBuilder, x: number, z: number, scale: number): void {
  const y = b.th(x, z);
  const t = plainTrunk(scale, true);
  b.grounded(rectXZ(x - t.half, z - t.half, x + t.half, z + t.half), r3(y + t.rise), 'wood', { tag: 'trunk', climbable: false, shape: 'cylinder' });
  b.decorAt('blossom', x, z, { scale, yaw: 0.6, y, tag: 'great-tree' });
}

/** THE SHRINE ALLEY's MOUTH STEPS (the user: "move the archers to be reachable"; the lead's ruling): the two wall-end posts
 *  at the alley's south mouth — over the gate stairs' head — become STEPS, their boxes changed in place (ids kept): each a
 *  block beside the stair's last 2 m, from 6 cm inside the treads' edge (POST_PROUD: no face coplanar with a tread's) out
 *  past its wall's outer face, `ALLEY_STEP.top` over the alley's floor — 1.1 m over the stair cut's shoulder, 2.6–3.3 m
 *  over the treads beside it, 2.8 m under the wall's top: tread → shoulder → step → wall top, outside the lane, landing
 *  beside that wall's archer. Their inner faces close the cut's steep band beside the top treads (no V). Returns the
 *  number changed (2). Retagged `alley-step` (a floor: FLOOR_TAGS). Run AFTER every scatter (no draw moves): the mouth's
 *  lanterns move onto the steps' tops, and decor / rocks / trunks the scatter put inside a step's footprint go. */
/** The shrine alley's mouth steps: top over the alley floor, how far past the wall's outer face, and how far south / north of
 *  the lane's mouth. SOUTH 1.8 (was 2.0): at 2.0 (z −94) the step's south face stood in the gate stairs' cut shoulder's steep
 *  band (49°, falling toward it) — a stair-wedge V on seeds 7, 13 and 100 (`validateAscent`'s stair rule); 1.0…1.8 validate
 *  clean on the 12 CI seeds of both layouts. 1.8 keeps the step's face beside the treads 1.8 m long (z −93.8…−92, the wall's
 *  end), so the jump from the treads lands across ± 0.5 m of where he stands (at 1.0 it was 1 m: lined up only). */
// `out` −0.05 (Sol's #455 review): the step stops at its wall's outer face (5 cm inside it: no coplanar faces) — 1.8 m past it, the east step's outer part
// was a standing place beside the wall's outside, 16.6 m up, that neither archer could see (both lines blocked by the walls);
// trimmed, every standing point on the east step draws a shot, and on the west step only the strip against the wall's south
// end, under archer 124, does not (its own wall's foot: the rest the player earns at the foot of its way up)
export const ALLEY_STEP = { top: 1.0, out: -0.05, south: 1.8, north: 1.7, inward: 0.9 } as const; // (out −0.05: 5 cm INSIDE the wall's outer face, the coplanar rule's 5 cm)
function alleyMouthSteps(b: LevelBuilder): number {
  const cq = LY.closeQuarters.find((c) => c.name === 'the shrine alley');
  const gate = LY.paths.find((q) => q.id === 'gate-stairs');
  if (!cq || !gate) return 0;
  const L = cq.lane, floor = b.groundAt((L.x0 + L.x1) / 2, L.z0 + 1);
  const hw = gate.width / 2 + 1; // (the treads' half-width: `stairs`)
  const cx = (L.x0 + L.x1) / 2;
  let n = 0;
  for (const side of [-1, 1] as const) {
    const wallOuter = side < 0 ? L.x0 - 1.6 : L.x1 + 1.6;
    const post = b.solids.find((q) => q.tag === 'wall-post' && q.group === 1101 && q.box.min.z < L.z0 && q.box.max.z > L.z0 && (side < 0 ? q.box.max.x <= L.x0 + 0.1 : q.box.min.x >= L.x1 - 0.1));
    if (!post) continue;
    const inner = cx + side * (hw - POST_PROUD - ALLEY_STEP.inward), outer = wallOuter + side * ALLEY_STEP.out;
    post.box = box3(Math.min(inner, outer), floor - 1.5, L.z0 - ALLEY_STEP.south, Math.max(inner, outer), floor + ALLEY_STEP.top, L.z0 + ALLEY_STEP.north);
    post.tag = 'alley-step'; // (a step, not a post: a standing place — World Art draws it as a stone stair block; a floor for its lantern)
    post.material = 'stone';
    const B = post.box;
    const inside = (x: number, z: number) => x > B.min.x - 0.05 && x < B.max.x + 0.05 && z > B.min.z - 0.05 && z < B.max.z + 0.05;
    // the mouth's lantern on that side stands on the step's top (the steps read as places, the way up)
    const lantern = b.decor.find((d) => d.kind === 'stoneLantern' && Math.abs(d.pos.z - (L.z0 - 1.2)) < 0.01 && Math.abs(d.pos.x - (side < 0 ? L.x0 + 0.4 : L.x1 - 0.4)) < 0.01);
    if (lantern) lantern.pos = { x: r3((B.min.x + B.max.x) / 2), y: r3(B.max.y), z: r3(B.min.z + 0.6) }; // (centred on the step, 0.6 m in from its south edge: seen from the stair head)
    // (what the scatter planted where the step now stands goes: its ids left unused — nothing renumbered)
    for (let i = b.decor.length - 1; i >= 0; i--) if (b.decor[i] !== lantern && inside(b.decor[i].pos.x, b.decor[i].pos.z)) b.decor.splice(i, 1);
    for (let i = b.solids.length - 1; i >= 0; i--) { const q = b.solids[i]; if ((q.tag === 'rock' || q.tag === 'trunk') && inside((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2)) b.solids.splice(i, 1); }
    n++;
  }
  return n;
}

// ------------------------------------------------------------------------------------------------ wall ends
/** How far an end post stands proud of its wall's faces and top (m). */
export const POST_PROUD = 0.06;
const WALL_RUN_TAGS = new Set(['wall', 'palisade', 'temple-wall', 'shrine-wall', 'fence']);
/** Every wall run ends complete: where a wall's end stands free (no solid beyond it, no rising ground), an end post
 *  stands over its last 0.7 m (6 cm proud of the wall's faces and top, never flush: a gatepost at an opening, a pier at an alley's
 *  mouth). Ruins (the sunken shrine, group 103) keep their broken ends. */
function wallEndPosts(b: LevelBuilder, forts: Fort[]): number {
  let n = 0;
  const walls = b.solids.filter((sd) => WALL_RUN_TAGS.has(sd.tag ?? '') && sd.group !== 103);
  for (const sd of walls) {
    const bx = sd.box;
    const alongX = bx.max.x - bx.min.x >= bx.max.z - bx.min.z;
    const y = (bx.min.y + bx.max.y) / 2;
    for (const end of [0, 1]) {
      const q = alongX ? { x: end ? bx.max.x + 0.3 : bx.min.x - 0.3, z: (bx.min.z + bx.max.z) / 2 } : { x: (bx.min.x + bx.max.x) / 2, z: end ? bx.max.z + 0.3 : bx.min.z - 0.3 };
      const blocked = b.solids.some((o) => o.id !== sd.id && q.x >= o.box.min.x - 0.05 && q.x <= o.box.max.x + 0.05 && q.z >= o.box.min.z - 0.05 && q.z <= o.box.max.z + 0.05 && o.box.max.y >= y && o.box.min.y <= y);
      if (blocked || b.th(q.x, q.z) >= y) continue;
      // the post stands PROUD of its wall by POST_PROUD on every face but its inner one (inside the wall): no face of it is
      // coplanar with the wall's (the shimmering corners — `coplanarFaces`)
      const P = POST_PROUD;
      const mk = (e: number) =>
        alongX
          ? box3(end ? bx.max.x - 0.7 : bx.min.x - e, bx.min.y - P, bx.min.z - P, end ? bx.max.x + e : bx.min.x + 0.7, bx.max.y + P, bx.max.z + P)
          : box3(bx.min.x - P, bx.min.y - P, end ? bx.max.z - 0.7 : bx.min.z - e, bx.max.x + P, bx.max.y + P, end ? bx.max.z + e : bx.min.z + 0.7);
      let box = mk(P);
      const pokes = forts.some((f) => [...f.entrances, ...(f.gate ? [f.gate] : [])].some((e) => box.min.x < e.max.x && box.max.x > e.min.x && box.min.y < e.max.y && box.max.y > e.min.y && box.min.z < e.max.z && box.max.z > e.min.z));
      // (at a doorway the WALL stays the jamb, its end exactly on the opening — World Art draws the jambs from it — and the
      // post's own end face stands P back from the doorway instead: still no shared plane, nothing in the opening)
      if (pokes) box = mk(-P);
      b.solid(box, sd.material === 'plaster' || sd.material === 'stone' ? 'stone' : 'wood', { tag: 'wall-post', group: sd.group });
      n++;
    }
  }
  return n;
}

// ------------------------------------------------------------------------------------------------ the spawn gate
/** The closed gate behind the spawn: a complete timber gatehouse spanning the valley mouth between its rock walls —
 *  two great posts, the closed doors (6.5 m), the gatehouse body above them and its roof; every top ≥ 10.6 m over the
 *  road (≥ 8.2 m above anything standable within 18 m: a level boundary, never climbed). */
function spawnGate(b: LevelBuilder): void {
  const G = SPAWN_GATE;
  const g = b.th((G.x0 + G.x1) / 2, (G.z0 + G.z1) / 2);
  const top = r3(g + G.top);
  const grp = 1300;
  // (the posts stop 6 cm under the roof and inside its ends: no face of a post is coplanar with the roof's — `coplanarFaces`)
  // (the posts' tops stand 0.3 m up inside the 0.6 m roof; the roof stops 6 cm inside the posts' outer faces: no face of a
  // post shares a plane with the roof's, and nothing leaves a gap a body wedges in)
  const postTop = r3(top - 0.3);
  b.grounded(rectXZ(G.x0, G.z0 - 0.3, G.x0 + 1.2, G.z1 + 0.3), postTop, 'wood', { tag: 'gatepost', group: grp });
  b.grounded(rectXZ(G.x1 - 1.2, G.z0 - 0.3, G.x1 + 0.06, G.z1 + 0.3), postTop, 'wood', { tag: 'gatepost', group: grp }); // (6 cm into the arch's bay: not flush with the roof's end)
  b.grounded(rectXZ(G.x0 + 1.2, G.z0 + 0.4, G.x1 - 1.2, G.z1 - 0.4), r3(g + 6.5), 'wood', { tag: 'gate-door', group: grp });
  b.solid(box3(G.x0 + 1.2, r3(g + 6.5), G.z0, G.x1 - 1.2, r3(top - 0.6), G.z1), 'wood', { tag: 'gatehouse', group: grp });
  b.solid(box3(G.x0 + 0.06, r3(top - 0.6), G.z0 - 0.5, G.x1, top, G.z1 + 0.5), 'roof', { tag: 'gatehouse-roof', group: grp });
  // the river's grated water arch beside it (x 68…71): the gatehouse's east bay, an iron grate from the river bed up
  const A = G.arch;
  b.grounded(rectXZ(A.x0, G.z0 + 0.8, A.x1, G.z1 - 0.8), r3(top - 0.6), 'wood', { tag: 'grate', group: grp });
  b.solid(box3(A.x0, r3(top - 0.6), G.z0 - 0.5, A.x1 + 1.14, top, G.z1 + 0.5), 'roof', { tag: 'gatehouse-roof', group: grp });
  b.grounded(rectXZ(A.x1, G.z0 - 0.3, A.x1 + 1.2, G.z1 + 0.3), postTop, 'wood', { tag: 'gatepost', group: grp });
  // the WING WALLS: timber palisades from the posts into the hillsides on both sides, as high as the gatehouse — the
  // gate spans the valley's throat (west: the toe and the slide band to x 46; east: past the river's gorge, over the
  // low ground at x 74–80, into the east hillside to x 86); nothing standable comes within reach of their tops
  for (const [xa, xb] of [[46, G.x0], [A.x1 + 1.2, 86]] as const)
    for (let x = xa; x < xb - 1e-6; x += 2) {
      const xe = Math.min(xb, x + 2);
      b.grounded(rectXZ(r3(x), G.z0 + 0.7, r3(xe), G.z1 - 0.7), top, 'wood', { tag: 'palisade', group: grp });
    }
  // two lanterns before it, on the road's edges
  for (const x of [G.x0 + 2.4, G.x1 - 2.4]) b.decorAt('stoneLantern', x, G.z1 + 1.6, { scale: 0.9, y: r3(b.th(x, G.z1 + 1.6)) });
}

// ------------------------------------------------------------------------------------------------ the crossings
/** The river's surface and its local course at (x, z): the nearest flowing segment's interpolated surface, its
 *  half width and its direction. */
function riverAt(b: LevelBuilder, x: number, z: number): { y: number; half: number; dx: number; dz: number; d: number } {
  let best = { y: 0, half: 0, dx: 1, dz: 0, d: Infinity };
  for (const rv of b.rivers) {
    if (!(rv.flow > 0)) continue;
    for (let k = 1; k < rv.points.length; k++) {
      const a = rv.points[k - 1];
      const c = rv.points[k];
      const ex = c.x - a.x;
      const ez = c.y - a.y;
      const L2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / L2));
      const d = Math.hypot(a.x + ex * t - x, a.y + ez * t - z);
      if (d < best.d) {
        const L = Math.sqrt(L2);
        best = { y: rv.surfaceY[k - 1] + (rv.surfaceY[k] - rv.surfaceY[k - 1]) * t, half: (rv.widths[k - 1] + (rv.widths[k] - rv.widths[k - 1]) * t) / 2, dx: ex / L, dz: ez / L, d };
      }
    }
  }
  return best;
}
/** The road's three crossings of the valley river (cut 1A-2), all complete things on the road:
 *  (i) a PLANK BRIDGE: a timber deck at the road's height along the road, abutting the banks, with 0.3 m rails;
 *  (ii) STEPPING STONES: round, flat-topped river stones (1.1 m across, 0.4 m gaps: walked, not jumped) 0.3 m over the
 *       water;
 *  (iii) a paved FORD: flat stone pavers 0.3 m under the water across the road's width. */
function riverCrossings(b: LevelBuilder): void {
  const G = 1320; // the crossings' site
  // (i) the plank bridge: the road runs ≈ +z there; span the river along z with 1.5 m on each bank
  {
    const c = CROSSINGS.bridge;
    const r = riverAt(b, c.x, c.z);
    // the deck spans the road's straight stretch over the water (z −369.56 … −357.56): the river crosses it at an angle
    const z0 = r3(c.z - 7);
    const z1 = r3(c.z + 7);
    const deck = r3(Math.max(r.y + 1.0, b.th(c.x, z0), b.th(c.x, z1)));
    // the deck is 4.4 m wide (the 3.6 m road runs straight along it, x 59.0…59.6) with 0.3 m rails
    b.solid(box3(c.x - 2.0, r3(deck - 0.35), z0, c.x + 2.4, deck, z1), 'wood', { tag: 'bridge', group: G });
    for (const sx of [-1, 1]) b.solid(box3(sx < 0 ? c.x - 2.3 : c.x + 2.4, deck, z0 + 0.6, sx < 0 ? c.x - 2.0 : c.x + 2.7, r3(deck + 0.9), z1 - 0.6), 'wood', { tag: 'beam', group: G });
    // two piers in the water under the deck's middle
    for (const sx of [-1, 1]) b.grounded(rectXZ(c.x + sx * 1.3 - 0.25, c.z - 0.25, c.x + sx * 1.3 + 0.25, c.z + 0.25), r3(deck - 0.35), 'wood', { tag: 'pillar', group: G, shape: 'cylinder' });
  }
  // (ii) the stepping stones: on the road's own line across the channel, 0.9–1.6 m across, nearly touching (a walk, no jump)
  {
    const c = CROSSINGS.stones;
    const r = riverAt(b, c.x, c.z);
    const across = r.half / Math.max(0.3, Math.abs(r.dx)) + 0.2;
    const top = r3(r.y + 0.25); // (≤ 0.35 m above the wading bank on either side: walked onto, no jump)
    const road = LY.paths.find((p) => p.id === 'grove')!.points;
    const xAtZ = (z: number) => {
      for (let k = 1; k < road.length; k++) {
        const [ax, , az] = road[k - 1];
        const [bx, , bz] = road[k];
        if ((az - z) * (bz - z) <= 0 && az !== bz) return ax + ((bx - ax) * (z - az)) / (bz - az);
      }
      return c.x;
    };
    // the stones run from bank to bank: until the road's ground on each side is within 0.3 m of their tops (the bench
    // dips to the water at the edges, so the channel's width alone would leave a step)
    let za = c.z - across;
    let zb = c.z + across;
    while (za > c.z - across - 6 && b.th(xAtZ(za), za) < top - 0.3) za -= 0.2;
    while (zb < c.z + across + 6 && b.th(xAtZ(zb), zb) < top - 0.3) zb += 0.2;
    // natural stones (cut 1A-2b): radii 0.45–0.8 m, tops ± 0.1 m (≤ 0.2 m steps: a walk, no jump), each just touching the
    // next, a little off the line; the same on every seed (the run)
    const sr = new Rng(7331);
    let zc = za;
    const stones: { x: number; z: number; rr: number; y: number }[] = [];
    while (zc < zb - 0.3) {
      const rr = r3(sr.range(0.45, 0.8));
      const z = Math.min(zc + rr, zb - rr * 0.5);
      const x = r3(xAtZ(z) + sr.range(-0.15, 0.15));
      stones.push({ x, z, rr, y: r3(top + sr.range(-0.1, 0.1)) });
      zc = z + rr - sr.range(0.03, 0.08); // (neighbours overlap a few cm: no gap a foot — or the river bed — shows in)
    }
    for (const t of stones) b.grounded(rectXZ(r3(t.x - t.rr), r3(t.z - t.rr), r3(t.x + t.rr), r3(t.z + t.rr)), t.y, 'rock', { tag: 'stepping-stone', shape: 'cylinder', group: G });
  }
  // (iii) the ford: pavers across the road's width where it crosses the water
  {
    const c = CROSSINGS.ford;
    const r = riverAt(b, c.x, c.z);
    const along = r.half / 0.6 + 0.5;
    const top = r3(r.y - 0.3);
    b.solid(box3(c.x - 1.8, r3(top - 0.3), r3(c.z - along), c.x + 1.8, top, r3(c.z + along)), 'stone', { tag: 'ford-paving', group: G });
  }
}

// ------------------------------------------------------------------------------------------------ paths
/** Each layout path's surface: worn earth on the grove path, the toll road and through the toll camp; stairs where it
 *  climbs on treads; dressed stone elsewhere (courts, the avenue, the pond crossing). */
export function pathSurface(p: AscentPath): PathSurface {
  if (p.stairs) return 'stairs';
  return EARTH_PATHS.has(p.id) ? 'earth' : 'stone';
}
const EARTH_PATHS = new Set(['grove', 'toll-road', 'A1-floor', 'fort-shrine', 'A1-court']);
/** `Level.paths`: the layout's paths in walking order (all of them are the critical path). */
/**
 * A LATE PATH OVERRIDE, for what DRAWS or WALKS a path only (the level's paths, the debug starts) — never the early passes
 * (grading, the path-distance field, the scatter), which read the layout's own points (the terrain coder's late-edits
 * rule). On the journey her court's floor path `A2-floor` starts at her CENTRED gate (the Empress front: x −20) instead of
 * the layout's old door (x −30); her floor is flat, so no ground follows it.
 */
function latePoints(p: AscentPath): AscentPath['points'] {
  if (LY === ASCENT || p.id !== 'A2-floor') return p.points;
  const st = LY.stops.find((q) => q.id === 'A2');
  if (!st?.pad) return p.points;
  const gx = st.pad.x0 + (A2.gateJourney.u0 + A2.gateJourney.u1) / 2;
  return p.points.map((q, k) => (k === 0 ? ([gx, q[1], q[2]] as typeof q) : q));
}
function levelPaths(): LevelPath[] {
  return OWN.paths.map((p) => ({ id: p.id, points: latePoints(p).map(([x, y, z]) => ({ x, y, z })), width: p.width, surface: pathSurface(p), main: true }));
}
/** THE ROAD'S EDGING (the user: "a clear and established path … lined with rocks to denote it"): stones on both edges
 *  of every earth road outside the arenas, every 1–2 m with irregular gaps (one in ten skipped; offset ± 0.25 m from the
 *  edge line, so never fence-straight), mixed sizes 0.15–0.45 m tall with a 0.5 m marker stone now and then, set
 *  40 % into the ground, a few doubled. Decor 'rock' tag 'path-edge' (≤ 0.5 m: no collider), scale = height / 1.1. */
function pathEdgeRocks(b: LevelBuilder, rng: Rng): number {
  const segs: [number, number, number, number, number][] = [];
  for (const rv of b.rivers) for (let k = 1; k < rv.points.length; k++) segs.push([rv.points[k - 1].x, rv.points[k - 1].y, rv.points[k].x, rv.points[k].y, Math.max(rv.widths[k - 1], rv.widths[k]) / 2 + 0.4]);
  const wet = (x: number, z: number) => segs.some(([ax, az, bx, bz, m]) => Math.hypot(...nearestOn([ax, 0, az], [bx, 0, bz], x, z)) < m);
  const onOther = (own: AscentPath, x: number, z: number) => LY.paths.some((p) => p !== own && p.points.some((q, k) => k > 0 && Math.hypot(...nearestOn(p.points[k - 1], q, x, z)) < p.width / 2 + 0.15));
  const inArena = (x: number, z: number) => LY.stops.some((st) => st.kind === 'arena' && st.pad && x > st.pad.x0 - 2 && x < st.pad.x1 + 2 && z > st.pad.z0 - 2 && z < st.pad.z1 + 2);
  // the renderer drops a loose stone whose footprint crosses a fold (the ground > 0.14 m under the tangent plane at its
  // centre within 1.65 / 1.48 × its diameter): only ground that passes with a margin (0.12 m) takes a stone
  const flat = (x: number, z: number, D: number) => {
    const e = (D / 1.48) * 1.65;
    const h0 = b.th(x, z);
    const gx = (b.th(x + 0.25, z) - b.th(x - 0.25, z)) / 0.5;
    const gz = (b.th(x, z + 0.25) - b.th(x, z - 0.25)) / 0.5;
    for (const i of [-1, -0.5, 0, 0.5, 1])
      for (const j of [-1, -0.5, 0, 0.5, 1]) if (h0 + gx * i * e + gz * j * e - b.th(x + i * e, z + j * e) > 0.12) return false;
    return true;
  };
  let n = 0;
  let count = 0;
  /** A stone of long diameter D (m; the renderer's path-edge scale) at (x, z), or a nudge up to ± 0.3 m along the normal
   *  (nx, nz) onto ground that takes it; never nearer the centre than `minOff`. */
  const put = (own: AscentPath, cx: number, cz: number, nx: number, nz: number, off: number, minOff: number, D: number) => {
    for (const dd of [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3]) {
      const o = off + dd;
      if (o < minOff) continue;
      const x = cx + nx * o;
      const z = cz + nz * o;
      if (onOther(own, x, z) || wet(x, z) || inArena(x, z) || nearSolid(b, x, z, 0.4) || !flat(x, z, D)) continue;
      b.decorAt('rock', r3(x), r3(z), { scale: r3(D), yaw: r3(rng.range(0, Math.PI * 2)), tag: 'path-edge', y: r3(b.th(x, z)) });
      n++;
      return true;
    }
    return false;
  };
  for (const p of LY.paths.filter((q) => pathSurface(q) === 'earth' && q.id !== 'A1-floor' && q.id !== 'fort-shrine' && q.id !== 'A1-court')) {
    const pts = p.points;
    for (const side of [-1, 1]) {
      let carry = rng.range(0, 1.5);
      for (let k = 1; k < pts.length; k++) {
        const [ax, , az] = pts[k - 1];
        const [bx, , bz] = pts[k];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-6) continue;
        const nx = (bz - az) / len;
        const nz = -(bx - ax) / len;
        let t = carry;
        for (; t < len; t += rng.range(1, 2)) {
          // stones 0.3–0.5 m across, every third 0.55–0.7 m; centred on the road's edge ± 0.3 m, never within 1.6 m of
          // the centre line (+ their own half); one in ten skipped
          const big = count++ % 3 === 2;
          const D = big ? rng.range(0.55, 0.7) : rng.range(0.3, 0.5);
          const jit = rng.range(-0.3, 0.3);
          if (rng.next() < 0.1) continue;
          const cx = ax + ((bx - ax) * t) / len;
          const cz = az + ((bz - az) * t) / len;
          const minOff = Math.max(1.6, p.width / 2 - 0.2) + D / 2;
          const off = Math.max(minOff, p.width / 2 + D / 2 - 0.1 + jit);
          put(p, cx, cz, side * nx, side * nz, off, minOff, D);
        }
        carry = t - len;
      }
    }
  }
  return n;
}

/** THE VERGE (the forest starts AT the road): ferns, grass and low shrubs from 0.3 m off the road's edge, and thin young
 *  canes (3–6.5 m; decor 'bamboo' tag 'young') from 0.8 m — kept ≥ 0.9 m from any other cane, out of the opening's
 *  sight lines (each cane's drawn silhouette + 0.5 m), off water, solids, the glade and the arenas. */
function vergePlanting(b: LevelBuilder, rng: Rng): { plants: number; canes: number } {
  const out = { plants: 0, canes: 0 };
  const canes: { x: number; z: number }[] = b.decor.filter((d) => d.kind === 'bamboo').map((d) => ({ x: d.pos.x, z: d.pos.z }));
  const grid = new Map<string, { x: number; z: number }[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
  for (const c of canes) grid.set(key(c.x, c.z), [...(grid.get(key(c.x, c.z)) ?? []), c]);
  const near = (x: number, z: number, r: number) => {
    let n = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const c of grid.get(`${Math.floor(x / 2) + i},${Math.floor(z / 2) + j}`) ?? []) if (Math.hypot(c.x - x, c.z - z) < r) n++;
    return n;
  };
  const C = SPAWN_CAMERA;
  const blocksSight = (x: number, z: number, h: number, scale: number) =>
    sightTargets().some((t) => {
      const dx = t.x - C.x;
      const dz = t.z - C.z;
      const L2 = dx * dx + dz * dz;
      const k = ((x - C.x) * dx + (z - C.z) * dz) / L2;
      if (k <= 0 || k >= 1) return false;
      const lat = Math.hypot(C.x + dx * k - x, C.z + dz * k - z);
      return lat < (DECOR_SIZE.bamboo.w / 2) * scale + 1.2 && b.th(x, z) + h > C.y + (t.y - C.y) * k - 0.5; // (1.2 m: the game camera sits ± 0.5 m off the spawn axis)
    });
  const inArena = (x: number, z: number) => LY.stops.some((st) => st.kind === 'arena' && st.pad && x > st.pad.x0 - 2 && x < st.pad.x1 + 2 && z > st.pad.z0 - 2 && z < st.pad.z1 + 2);
  const bad = (x: number, z: number, clear: number) => wetAt(b, x, z, 0.3) || nearSolid(b, x, z, clear) || inArena(x, z) || Math.hypot(x - GLADE.x, z - GLADE.z) < GLADE.r + 1 || onAnyPath(x, z, 0.25);
  for (const id of ['grove', 'toll-road']) {
    const p = path(id);
    const pts = p.points;
    const edge = p.width / 2;
    for (const side of [-1, 1]) {
      for (let k = 1; k < pts.length; k++) {
        const [ax, , az] = pts[k - 1];
        const [bx, , bz] = pts[k];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-6) continue;
        const nx = (bz - az) / len;
        const nz = -(bx - ax) / len;
        for (let t = rng.range(0, 0.9); t < len; t += rng.range(0.7, 1.3)) {
          const at = (off: number): [number, number] => [ax + ((bx - ax) * t) / len + side * nx * off, az + ((bz - az) * t) / len + side * nz * off];
          // a low plant on the verge
          {
            const [x, z] = at(edge + rng.range(0.3, 1.4));
            if (!bad(x, z, 0.3)) {
              const r = rng.next();
              b.decorAt('grass', r3(x), r3(z), { scale: r3(rng.range(0.45, 0.85)), yaw: r3(rng.range(0, Math.PI * 2)), ...(r < 0.45 ? { tag: 'fern' } : r < 0.75 ? { tag: 'shrub' } : {}) });
              out.plants++;
            }
          }
          // a young cane behind it, every other step or so
          if (rng.next() < 0.55) {
            const [x, z] = at(edge + rng.range(0.8, 1.8));
            const h = rng.range(3, 6.5);
            const scale = r3(h / DECOR_SIZE.bamboo.h);
            if (bad(x, z, 0.5) || inRevealClearing(b, x, z) || near(x, z, BAMBOO.spacing[0] + 0.05) > 0 || blocksSight(x, z, h, scale)) continue;
            // the density cap holds with it: ≤ 0.7 canes per m² in every 4 × 4 m window round it
            const local: { x: number; z: number }[] = [{ x, z }];
            for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) for (const c of grid.get(`${Math.floor(x / 2) + i},${Math.floor(z / 2) + j}`) ?? []) if (Math.abs(c.x - x) < 4.5 && Math.abs(c.z - z) < 4.5) local.push(c);
            if (densestWindow(local, BAMBOO.window).n > Math.floor(BAMBOO.maxDensity * BAMBOO.window * BAMBOO.window)) continue;
            b.decorAt('bamboo', r3(x), r3(z), { scale, yaw: r3(rng.range(0, Math.PI * 2)), y: r3(b.th(x, z)), tag: 'young' });
            const c = { x, z };
            grid.set(key(x, z), [...(grid.get(key(x, z)) ?? []), c]);
            out.canes++;
          }
        }
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ enemies
interface Post {
  x: number;
  z: number;
  yaw: number;
  patrol?: [number, number][];
  sit?: boolean;
  watch?: [number, number, number][];
  /** Stands on a structure: feet on the highest support under it. */
  onTop?: boolean;
  /** Lies in wait in the bamboo until the player comes within `radius` of the road point (EnemySpawn.ambush). */
  ambush?: { x: number; z: number; radius: number };
}
/** The camp's seats round the fire (x, z): r 2.1 m at 60°, 125°, 190°, 250° (x = cos, z = sin). */
const CAMP_SEATS: [number, number][] = [60, 125, 190, 250].map((deg) => [r3(CAMP_FIRE.x + 2.1 * Math.cos((deg * Math.PI) / 180)), r3(CAMP_FIRE.z + 2.1 * Math.sin((deg * Math.PI) / 180))]);
/** The camp's site group (seats, tents' pegs: everything of the camp belongs to it). */
const CAMP_SITE = 1310;

/** The camp round the fire: a sitting log under each seat (0.4 m, lying tangent to the ring — a declared seat), two
 *  small tents at the glade's edge. */
function campRing(b: LevelBuilder): void {
  for (const [x, z] of CAMP_SEATS) {
    const g = b.th(x, z);
    const tx = -(z - CAMP_FIRE.z);
    const tz = x - CAMP_FIRE.x;
    const alongX = Math.abs(tx) >= Math.abs(tz);
    const r = alongX ? rectXZ(x - 0.5, z - 0.3, x + 0.5, z + 0.3) : rectXZ(x - 0.3, z - 0.5, x + 0.3, z + 0.5);
    b.solid(box3(r.x0, r3(g - 0.1), r.z0, r.x1, r3(g + 0.4), r.z1), 'wood', { tag: 'seat', group: CAMP_SITE });
  }
  for (const [x, z, yaw, sc] of [[45, -260.5, 1.2, 0.6], [47.5, -270.5, 0.5, 0.55]] as const) b.decorAt('house', x, z, { yaw, scale: sc, tag: 'bandit-tent', y: r3(b.th(x, z)) });
}

/** A point on the grove road `s` metres from the spawn gate, `off` metres along its normal (+off = +X while the road
 *  heads north: the normal's yaw is the heading + π/2), with the walking heading. */
function ROAD_AT(s: number, off = 0): { x: number; z: number; yaw: number } {
  const pts = LY.paths.find((p) => p.id === 'grove')!.points;
  let run = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, , az] = pts[k - 1];
    const [bx, , bz] = pts[k];
    const L = Math.hypot(bx - ax, bz - az);
    if (run + L >= s || k === pts.length - 1) {
      const t = Math.min(1, Math.max(0, (s - run) / (L || 1)));
      const nx = (bz - az) / (L || 1);
      const nz = -(bx - ax) / (L || 1);
      return { x: r3(ax + (bx - ax) * t + nx * off), z: r3(az + (bz - az) * t + nz * off), yaw: r3(Math.atan2(bx - ax, bz - az)) };
    }
    run += L;
  }
  return { x: pts[0][0], z: pts[0][2], yaw: 0 };
}

/** Distance (m, x/z) from the grove road's centre line (the spawn → reveal road and the toll road). */
let ROAD_GRID: { ly: AscentLayout; cells: Map<number, number[]>; segs: [number, number, number, number][] } | null = null;
/** (exact within ROAD_GRID_M; farther: some value ≥ it — every caller tests well inside: the verge's 2.4 m, the
 *  canes' height cap's 12 m) */
const ROAD_GRID_M = 16;
function roadDistXZ(x: number, z: number): number {
  if (!ROAD_GRID || ROAD_GRID.ly !== LY) {
    const cells = new Map<number, number[]>();
    const segs: [number, number, number, number][] = [];
    for (const id of ['grove', 'toll-road']) {
      const pts = LY.paths.find((p) => p.id === id)!.points;
      for (let k = 1; k < pts.length; k++) {
        const [ax, , az] = pts[k - 1];
        const [bx, , bz] = pts[k];
        const sid = segs.push([ax, az, bx, bz]) - 1;
        for (let i = Math.floor((Math.min(ax, bx) - ROAD_GRID_M) / 4); i <= Math.floor((Math.max(ax, bx) + ROAD_GRID_M) / 4); i++)
          for (let j = Math.floor((Math.min(az, bz) - ROAD_GRID_M) / 4); j <= Math.floor((Math.max(az, bz) + ROAD_GRID_M) / 4); j++) {
            const kk = i * 100003 + j;
            const l = cells.get(kk);
            if (l) l.push(sid);
            else cells.set(kk, [sid]);
          }
      }
    }
    ROAD_GRID = { ly: LY, cells, segs };
  }
  const l = ROAD_GRID.cells.get(Math.floor(x / 4) * 100003 + Math.floor(z / 4));
  if (!l) return ROAD_GRID_M;
  let best = ROAD_GRID_M;
  for (const sid of l) {
    const [ax, az, bx, bz] = ROAD_GRID.segs[sid];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

/** True within `m` metres of any layout path's edge (its half width + m from the centre line). */
function onAnyPath(x: number, z: number, m: number): boolean {
  for (const p of LY.paths)
    for (let k = 1; k < p.points.length; k++) {
      const [ax, , az] = p.points[k - 1];
      const [bx, , bz] = p.points[k];
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < p.width / 2 + m) return true;
    }
  return false;
}

/** The road's height `s` metres from the gate. */
function roadY(s: number): number {
  const pts = LY.paths.find((p) => p.id === 'grove')!.points;
  let run = 0;
  for (let k = 1; k < pts.length; k++) {
    const L = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]);
    if (run + L >= s) return pts[k - 1][1] + ((pts[k][1] - pts[k - 1][1]) * (s - run)) / (L || 1);
    run += L;
  }
  return pts[pts.length - 1][1];
}

/** Every group's posts, in the layout's group order. */
const POSTS: Record<number, Post[]> = {
  // the scout ON the road 24 m ahead of the spawn, looking down it; the first ambush (s ≈ 88, past the plank bridge):
  // two bandits in ONE cane patch 6 m off the road's +X side (≥ 3 m past its rock line), facing it, springing when the
  // player passes the road point opposite them
  // (one group per encounter: alerting or killing the scout wakes no ambush)
  14: [
    // (the spawn stands ≈ 8 m along the road from the gate: the scout ≈ 24 m ahead of it)
    { x: ROAD_AT(32).x, z: ROAD_AT(32).z, yaw: ROAD_AT(32).yaw },
  ],
  15: [86, 89.5].map((s) => ({ x: ROAD_AT(s, 6).x, z: ROAD_AT(s, 6).z, yaw: ROAD_AT(s, 6).yaw - Math.PI / 2, ambush: { x: ROAD_AT(87.75).x, z: ROAD_AT(87.75).z, radius: 9 } })),
  // a patrol pair walking the road toward the player (s 140 → 112 and back), 1 m either side of the centre line
  16: [-0.6, 0.6].map((off) => ({ x: ROAD_AT(140, off).x, z: ROAD_AT(140, off).z, yaw: ROAD_AT(140).yaw + Math.PI, patrol: [140, 136, 132, 128, 124, 120, 116, 112, 116, 120, 124, 128, 132, 136].map((s) => [ROAD_AT(s, off).x, ROAD_AT(s, off).z] as [number, number]) })),
  // the second ambush: three bandits in one cane patch 6 m off the road's −X side just before the ford, springing when the
  // player wades it
  17: [212, 215.5, 219].map((s) => ({ x: ROAD_AT(s, -6).x, z: ROAD_AT(s, -6).z, yaw: ROAD_AT(s, -6).yaw + Math.PI / 2, ambush: { x: CROSSINGS.ford.x, z: CROSSINGS.ford.z, radius: 8 } })),
  // round the fire in a ring (r 2.1 m), each on a sitting log, facing it; the ring is open toward the road (east) and
  // toward the spawn's line of sight (south-south-east)
  1: CAMP_SEATS.map(([x, z]) => ({ x, z, yaw: yawTo(CAMP_FIRE.x - x, CAMP_FIRE.z - z), sit: true })),
  // the keeper faces back down the road, toward the player coming from the ford (the road 20 m back: (54.6, −190.8))
  18: [{ x: 45.1, z: -173.7, yaw: yawTo(9.5, -17.1) }],
  // the fort's three archer posts (the user: "more archer positions … because that adds more challenge"): the NE tower's
  // top (+10), the west wall-walk (+6), the gatehouse's south stub (+7.5) — each looks into the court from its own side
  2: [
    { x: 13.5, z: -120.5, yaw: yawTo(-13.5, -19.5), onTop: true, watch: [[-9, -119.3, 1.2], [-12, -119.3, 1.2], [-16, -119.3, 1.2]] }, // 3.5 m in from the tower top's edges (its own edge hides the near court): the north wall-walk, the way to the west walk
    { x: -22, z: -134, yaw: yawTo(22, -6), onTop: true, watch: [[-4, -134, 1.2], [-5, -128, 1.2], [-3, -138, 1.2]] }, // on the wall-walk's landing: the court's west half
    { x: 15, z: -148.4, yaw: yawTo(-15, 8.4), onTop: true, watch: [[8, -141, 1.2], [5, -137, 1.2], [10, -135, 1.2]] }, // the court's east half inside the gate
  ],
  // the King's henchmen: three SITTING round the cook fire at the bench fixture's seats (src/mechanics/bandit/ascent.ts:
  // 1.9 m out, at k·120° + 0.5 rad) — his tuned starting three (the bench: a fourth standing by the gate cost the average
  // player 3–4 wins of 40)
  10: [
    ...[0, 1, 2].map((k) => { const a = (k / 3) * Math.PI * 2 + 0.5; return { x: r3(-2 + Math.sin(a) * 1.9), z: r3(-146 + Math.cos(a) * 1.9), yaw: a + Math.PI, sit: true }; }),
  ],
  // the stair-foot watch, on the north ditch's berm by the gate-stairs path (the fort's north curtain stands where it was)
  13: [
    { x: -22, z: -110.3, yaw: yawTo(-16, 0) },
    { x: -28, z: -110, yaw: Math.PI / 2, patrol: [[-28, -110], [-12, -110]] },
  ],
  3: [
    { x: -38, z: -88.5, yaw: Math.PI },
    { x: -37.6, z: -84, yaw: 0 },
    { x: -38.2, z: -81.5, yaw: Math.PI },
  ],
  4: [
    // (the alley's south end, below the wall-top post's edge: from −106 down the alley)
    { x: -40.3, z: -90.8, yaw: Math.PI, onTop: true, watch: [[-38, -106, 1.2], [-38, -112, 1.2]] },
    { x: -35.7, z: -79.2, yaw: 0, onTop: true, watch: [[-38, -74, 1.2], [-38, -69, 1.2], [-38, -64, 1.2]] },
  ],
  11: [
    { x: -24, z: 25.5, yaw: Math.PI },
    { x: -16, z: 25.5, yaw: Math.PI },
  ],
  5: [
    { x: -3.8, z: 47.6, yaw: 0.7, patrol: [[-3.8, 47.6], [3.6, 56.4]] },
    { x: 13.5, z: 64, yaw: yawTo(-8.5, -6) },
    { x: 24.5, z: 72, yaw: 0.9, patrol: [[24.5, 72], [30, 76.6]] },
    { x: 17.8, z: 70.6, yaw: yawTo(-12, -12), onTop: true, watch: [[8, 60.1, 1.2], [2, 54.5, 1.2], [-1, 51.4, 1.2]] },
  ],
  6: [
    { x: 41, z: 93.5, yaw: Math.PI },
    { x: 41, z: 87.5, yaw: 0 },
    { x: 41.4, z: 90.5, yaw: Math.PI },
  ],
  12: [
    { x: 40, z: 135, yaw: Math.PI / 2 },
    { x: 58, z: 130, yaw: -Math.PI / 2 },
    { x: 53, z: 144.5, yaw: Math.PI },
  ],
  7: [
    { x: 40, z: 163, yaw: Math.PI },
    { x: 42, z: 160.6, yaw: Math.PI },
  ],
  8: [
    { x: 40.6, z: 206.8, yaw: Math.PI },
    { x: 39.5, z: 219.5, yaw: Math.PI },
    { x: 46, z: 218, yaw: Math.PI },
    { x: 50.8, z: 213, yaw: yawTo(-16.2, 8), onTop: true, watch: [[34.6, 221, 1.2], [38.6, 221, 1.2], [34.6, 221, 5]] },
  ],
};

/** A group's posts in the BUILT layout's frame: an arena's own group (its guards, its fort's post archers) moves with its
 *  arena's frame (today's layout: unchanged). */
function postsOf(g: { id: number; stop: string; arena?: boolean; fort?: number }): Post[] | undefined {
  const posts = POSTS[g.id];
  const id = g.arena ? g.stop : g.fort !== undefined ? `A${g.fort}` : null;
  if (!posts || !id || LY === ASCENT) return posts;
  const f = arenaFrames(LY).find((q) => q.stop.id === id);
  if (!f || (f.dx === 0 && f.dz === 0)) return posts;
  const m = ([x, z]: [number, number]): [number, number] => [r3(x + f.dx), r3(z + f.dz)];
  return posts.map((p) => ({
    ...p,
    x: r3(p.x + f.dx),
    z: r3(p.z + f.dz),
    patrol: p.patrol?.map(m),
    watch: p.watch?.map(([x, z, h]) => [r3(x + f.dx), r3(z + f.dz), h] as [number, number, number]),
    ambush: p.ambush && { ...p.ambush, x: r3(p.ambush.x + f.dx), z: r3(p.ambush.z + f.dz) },
  }));
}

/** Where bodies stand on the terrain (posts on the ground, patrol ends, checkpoints): flattened in the relief. */
function groundSpots(): [number, number][] {
  const out: [number, number][] = ASCENT_CHECKPOINTS.filter(([, z]) => own(z));
  for (const g of OWN.groups) {
    const posts = postsOf(g);
    if (!posts) continue;
    for (const p of posts) {
      if (p.onTop) continue;
      out.push([p.x, p.z]);
      for (const q of p.patrol ?? []) out.push(q);
    }
  }
  return out;
}

function placeEnemies(b: LevelBuilder): void {
  for (const g of OWN.groups) {
    if (g.fort !== undefined && !POST_ARCHERS) continue; // (the fort's post archers, switched off)
    const posts = postsOf(g);
    if (!posts || posts.length !== g.members.length) throw new Error(`ascent group ${g.id}: ${posts?.length ?? 0} posts for ${g.members.length} members`);
    const spawns = b.squad(
      g.id,
      posts.map((p) => ({ x: p.x, z: p.z, yaw: r3(p.yaw), patrol: p.patrol })),
    );
    spawns.forEach((e, i) => {
      const p = posts[i];
      const cls: PlannedClass = g.members[i];
      setClass(e, cls);
      if (cls === 'heavy') e.pos = b.feet(p.x, p.z, 0.5);
      if (p.sit) e.rest = 'sit';
      if (p.ambush) e.ambush = { at: { x: p.ambush.x, y: r3(b.th(p.ambush.x, p.ambush.z)), z: p.ambush.z }, radius: p.ambush.radius };
      if (p.watch) e.watch = p.watch.map(([wx, wz, h]) => ({ x: wx, y: r3(b.groundAt(wx, wz) + h), z: wz }));
      // an arena's squad is the boss's own group (the bosses' escort logic keys on it): group 90 + the arena's fort id
      if (g.arena) e.groupId = 90 + Number(g.stop.slice(1));
      if (g.fort) e.fortId = g.fort;
    });
  }
}

/** THE AMBUSHERS' SCREENS: a crescent of tall shrubs (decor 'grass' tag 'shrub', ≈ 2.6 m) between each ambusher and
 *  the road — bamboo stems are see-through below their crowns, so the bush hides him from the road (at the player's
 *  eye and from the game camera above and behind him) until he springs. */
function ambushScreens(b: LevelBuilder): number {
  const road = [...path('grove').points, ...path('toll-road').points];
  let n = 0;
  for (const e of b.enemies) {
    if (!e.ambush) continue;
    let best = road[0];
    for (const q of road) if (Math.hypot(q[0] - e.pos.x, q[2] - e.pos.z) < Math.hypot(best[0] - e.pos.x, best[2] - e.pos.z)) best = q;
    const toward = Math.atan2(best[0] - e.pos.x, best[2] - e.pos.z);
    for (const da of [-70, -35, 0, 35, 70]) {
      const a = toward + (da * Math.PI) / 180;
      const x = e.pos.x + Math.sin(a) * 1.5;
      const z = e.pos.z + Math.cos(a) * 1.5;
      b.decorAt('grass', r3(x), r3(z), { scale: 2.8, yaw: r3(a), tag: 'shrub', y: r3(b.th(x, z)) });
      n++;
    }
  }
  return n;
}

/** Checkpoints along the run (each within 2.5 m of a path line). */
export const ASCENT_CHECKPOINTS: [number, number][] = [
  // CP1 on the toll road where the bamboo ends (the reveal), ≈ 4 m past its start
  ((p) => [p[0], p[2]] as [number, number])(LY.paths.find((q) => q.id === 'toll-road')!.points[2]),
  [-20, -110], // (the gate stairs' foot, on the north ditch's berm beside the fort)
  [-34, -62],
  [-4.9, 46.3],
  [35, 80.95],
  [40, 163],
  [40, 208],
  [0, 240], // (was (12, 230): 2.8 m from the Temple shrine — a plain checkpoint heals within 3 m, so the shrine "healed")
];

// ------------------------------------------------------------------------------------------------ foliage
const TREE_MAX_SLOPE: Record<TreeKind, number> = { pine: 44, bamboo: 40, blossom: 30, maple: 35 };

function foliage(b: LevelBuilder, rng: Rng, riverDist: Float32Array, cols: number, biome: (x: number, z: number) => Biome, info: ReliefInfo): void {
  const kept = (x: number, z: number) => info.keepOut.some((k) => x > k.x0 - 2 && x < k.x1 + 2 && z > k.z0 - 2 && z < k.z1 + 2);
  const t = b.terrain;
  const rd = (x: number, z: number) => riverDist[Math.round((z - t.originZ) / t.cellSize) * cols + Math.round((x - t.originX) / t.cellSize)];
  const P = LY.pond;
  const inPond = (x: number, z: number, m: number) => ((x - P.centre[0]) / (P.rx + m)) ** 2 + ((z - P.centre[1]) / (P.rz + m)) ** 2 <= 1;
  const B = LY.bounds;
  // trees off the paths, from the terrain coder's biome (cedar drawn as pine; a little blossom in the maple and bamboo
  // zones); bamboo is decor only — one cane per point (the grid keeps them ≥ 1.4 m apart)
  // the leg each point belongs to (the nearest path's — the validator's own rule)
  const legOf = (x: number, z: number) => legAt(x, z, LY);
  // leg 2's climb: sakura giving way to the green summer forest from the toll camp (z −124) to the lantern court (z 0)
  const summerShare = (z: number) => Math.min(1, Math.max(0, (z + 124) / 124));
  // trees off the paths by SEASON (the user): leg 1 bamboo and sakura only; leg 2 sakura giving way to summer green
  // (maple 'summer', cedar on the cedar biome); leg 3 the turning maples; leg 4 bamboo in the snow. Trunks are plain
  // cylinders to the fork, never climbable (trees are for looks); bamboo is decor only.
  jitterGrid(rectXZ(B.x0 + 4, B.z0 + 4, B.x1 - 4, B.z1 - 4), 7, rng, (x, z) => {
    const bm = biome(x, z);
    const roll = rng.next();
    const dense = rng.next();
    const leg = legOf(x, z);
    if (!bm.kind || bm.kind === 'none' || dense > bm.density || !leg) return;
    let kind: TreeKind;
    let tag: string | undefined;
    if (leg.season === 'spring') kind = bm.kind === 'bamboo' ? 'bamboo' : 'blossom';
    else if (leg.season === 'spring-summer') {
      if (roll >= summerShare(z)) kind = 'blossom';
      else if (bm.kind === 'cedar' || bm.kind === 'pine') (kind = 'pine'), (tag = 'cedar');
      else (kind = 'maple'), (tag = 'summer');
    } else if (leg.season === 'autumn') kind = 'maple';
    else kind = 'bamboo';
    if (inCorridor(x, z, 6) || rd(x, z) < 9 || inPond(x, z, 4) || kept(x, z)) return;
    if (kind === 'bamboo') {
      // (the opening valley's floor is the bamboo valley grove's: no second set of canes there)
      if (b.hf.slopeDeg(x, z) > TREE_MAX_SLOPE.bamboo || inCorridor(x, z, 10) || (x > 22 && x < 100 && z > SPAWN_GATE.z0 - 3 && z < SPAWN_GROVE.zEnd + 2)) return;
      // (under the opening's sight lines too: no cane taller than the line over it)
      const sc = rng.range(0.9, 1.3);
      const yaw = rng.range(0, Math.PI * 2);
      if (sc * DECOR_SIZE.bamboo.h > sightCap(b, x, z)) return;
      b.decorAt('bamboo', r3(x), r3(z), { scale: r3(sc), yaw, y: b.th(x, z), tag: 'cane' });
      return;
    }
    if (b.hf.slopeDeg(x, z) > TREE_MAX_SLOPE[kind]) return;
    if (nearSolid(b, x, z, 1.6)) return;
    const scale = kind === 'pine' ? rng.range(0.85, 1.5) : kind === 'maple' ? rng.range(0.8, 1.3) : rng.range(0.75, 1.15);
    const yaw = rng.range(0, Math.PI * 2);
    // a plain trunk to the fork (World Art's: 2.65 × scale tall, radius 0.28 × scale), never climbable — sized on the
    // stored scale, as the validator checks it
    const pt = plainTrunk(Math.round(scale * 1000) / 1000);
    // a trunk's flat top is a foothold: none by a containment line (the biome's noClimbable band), within 20 m of a
    // seal, or within 18 m of an arena pad above 4.4 m over its floor (plan §11.2a: no relay over a hard line, no
    // player-only perch); the crowns there are the understory's
    const arena = LY.stops.find((st) => st.kind === 'arena' && st.pad && x > st.pad.x0 - 18 && x < st.pad.x1 + 18 && z > st.pad.z0 - 18 && z < st.pad.z1 + 18);
    if (arena && b.th(x, z) + pt.rise > arena.y + 4.4) return;
    if (bm.noClimbable || SEAL_SPOTS.some((q) => Math.hypot(q.x - x, q.z - z) < 20)) return;
    tree(b, kind, x, z, scale, yaw, { climbable: false, rise: pt.rise, halfWidth: pt.half, tag });
  });
  // understory: the terrain coder's plantUndergrowth (the coverage rule, by season) fills every walkable cell near a path
  // after the solids (below); here only tufts of grass on the corridor's aprons
  jitterGrid(rectXZ(B.x0 + 4, B.z0 + 4, B.x1 - 4, B.z1 - 4), 4, rng, (x, z) => {
    if (!inCorridor(x, z, 3.5) || inCorridor(x, z, 0.6) || onAnyPath(x, z, 0.5) || rd(x, z) < 6.5 || inPond(x, z, 0.5) || b.hf.slopeDeg(x, z) > 30) return;
    if (nearSolid(b, x, z, 0.5)) return;
    b.decorAt('grass', x, z, { scale: rng.range(0.6, 1.1), yaw: rng.range(0, Math.PI * 2) });
  });
  // pebbles (rock decor stays ankle high: big rocks are the terrain coder's solids)
  const maxRock = DECOR_ROCK_MAX_H / DECOR_SIZE.rock.h;
  jitterGrid(rectXZ(B.x0 + 4, B.z0 + 4, B.x1 - 4, B.z1 - 4), 11, rng, (x, z) => {
    if (inCorridor(x, z, 1) || inPond(x, z, 0.5) || nearSolid(b, x, z, 0.6)) return;
    b.decorAt('rock', x, z, { scale: r3(rng.range(0.25, maxRock * 0.98)), yaw: rng.range(0, Math.PI * 2) });
  });
  // reeds round the pond's shore and along the river's banks
  for (let i = 0; i < 80; i++) {
    const a = rng.range(0, Math.PI * 2);
    const m = rng.range(0.3, 2.2);
    const x = P.centre[0] + Math.cos(a) * (P.rx + m);
    const z = P.centre[1] + Math.sin(a) * (P.rz + m);
    if (inCorridor(x, z, 0.6) || onAnyPath(x, z, 0.6) || nearSolid(b, x, z, 0.6)) continue;
    b.decorAt('reeds', x, z, { scale: rng.range(0.8, 1.2), yaw: a });
  }
  jitterGrid(rectXZ(B.x0 + 4, B.z0 + 4, B.x1 - 4, B.z1 - 4), 4, rng, (x, z) => {
    const d = rd(x, z);
    if (d < 5.5 || d > 7.5 || inCorridor(x, z, 0.6) || onAnyPath(x, z, 0.6) || inPond(x, z, 0) || nearSolid(b, x, z, 0.6)) return;
    b.decorAt('reeds', x, z, { scale: rng.range(0.8, 1.2), yaw: rng.range(0, Math.PI * 2) });
  });
}

/**
 * Thicket zones over the spawn grove: 4 m cells holding ≥ 2 canes, and the cells the grove's paths run through between
 * canes (≥ 2 canes within 3 m: the footpath is concealed too — only the clearings stay open), merged along rows.
 */
const stopY = (id: string) => LY.stops.find((st) => st.id === id)!.y;
/** VIEW GAPS beside the bamboo road (the user: "I want to see the valley walls as I look up"): every ≈ 20 m of road, on
 *  alternating sides, a 5 m patch 3.5 m off the centre line where only one cane in four stands (still thicket-zoned). */
function viewGaps(): { x: number; z: number; r: number; keep: number }[] {
  const pts = LY.paths.find((p) => p.id === 'grove')!.points;
  const out: { x: number; z: number; r: number; keep: number }[] = [];
  let run = 0;
  let next = 15;
  let side = 1;
  for (let k = 1; k < pts.length; k++) {
    const [ax, , az] = pts[k - 1];
    const [bx, , bz] = pts[k];
    const L = Math.hypot(bx - ax, bz - az);
    while (next <= run + L) {
      const t = (next - run) / L;
      const nx = (bz - az) / L;
      const nz = -(bx - ax) / L;
      out.push({ x: ax + (bx - ax) * t + side * nx * 4.5, z: az + (bz - az) * t + side * nz * 4.5, r: 2.8, keep: 0.25 });
      side = -side;
      next += 20;
    }
    run += L;
  }
  return out;
}
/** The tallest a cane at (x, z) may be (its leaf crown 1.45 m + 0.3 m clear of every opening sight line). */
function sightCap(b: LevelBuilder, x: number, z: number): number {
  const C = SPAWN_CAMERA;
  let cap = 99;
  for (const t of sightTargets()) {
    const dx = t.x - C.x;
    const dz = t.z - C.z;
    const L2 = dx * dx + dz * dz;
    const k = Math.max(0, Math.min(1, ((x - C.x) * dx + (z - C.z) * dz) / L2));
    const lat = Math.hypot(C.x + dx * k - x, C.z + dz * k - z);
    // (a cane is drawn as a 4.1 m-wide clump × its scale ≤ 1.4: its silhouette + the 0.3 m test margin + 0.2)
    if (lat > (DECOR_SIZE.bamboo.w / 2) * 1.4 + 0.3 + 0.2) continue;
    cap = Math.min(cap, C.y + (t.y - C.y) * k - b.th(x, z) - 0.8); // (0.8 m under the line: a clump's canes stand ± 0.2 m off its centre)
  }
  return cap;
}

/** Over a river or pond (within its half width + 0.4 m). */
function wetAt(b: LevelBuilder, x: number, z: number, margin = 0.4): boolean {
  for (const rv of b.rivers)
    for (let k = 1; k < rv.points.length; k++) {
      const m = Math.max(rv.widths[k - 1], rv.widths[k]) / 2 + margin;
      if (Math.hypot(...nearestOn([rv.points[k - 1].x, 0, rv.points[k - 1].y], [rv.points[k].x, 0, rv.points[k].y], x, z)) < m) return true;
    }
  return false;
}

/** The flowing river's centre x where it crosses z (the reach spanning z nearest to x0), or null. */
function riverCentreX(b: LevelBuilder, z: number, x0: number): number | null {
  let best: number | null = null;
  for (const rv of b.rivers) {
    if (!(rv.flow > 0)) continue;
    for (let k = 1; k < rv.points.length; k++) {
      const a = rv.points[k - 1];
      const c = rv.points[k];
      if ((a.y - z) * (c.y - z) > 0 || a.y === c.y) continue;
      const x = a.x + ((c.x - a.x) * (z - a.y)) / (c.y - a.y);
      if (best === null || Math.abs(x - x0) < Math.abs(best - x0)) best = x;
    }
  }
  return best;
}

/** The far (west) bank before the reveal: the open valley that widens into A1 (no bamboo — the fort stays in view). */
function farBankBeforeReveal(b: LevelBuilder, x: number, z: number): boolean {
  if (z < REVEAL_CLEARING.z0 - 10) return false;
  const rx = riverCentreX(b, z, x);
  return rx !== null && x < rx;
}

/** Trees placed before the rocks: any trunk now within 1.2 m of a rock (box to box, x/z) is removed with its decor. */
/** THE OPENING'S STEPPING STONES MEET THEIR BANKS (on the finished ground: later relief passes raise the banks): a stone
 *  a body would stand on the bank from (the highest ground under its footprint at or over the stone's top) is dropped — the row ends before it; then where
 *  a bank stands more than 0.25 m over the end stone beside it, that stone rises to 0.2 m under the bank and the one
 *  before it to half way (every step a walk, ≤ 0.34 m), and a raised stone just TOUCHES its neighbour (no overlap: a
 *  body on the lower one never catches the higher rim; no gap: no wedge). */
function fitStonesToBanks(level: Level, group: number): void {
  const H = level.terrain;
  const hf = new PhysicsWorld({ ...level, solids: [] }).terrain;
  void H;
  const row = level.solids.filter((s) => s.tag === 'stepping-stone' && s.group === group);
  if (row.length < 3) return;
  const along = (s: Level['solids'][number]) => (s.box.min.z + s.box.max.z) / 2;
  row.sort((a, b) => along(a) - along(b));
  const c = (s: Level['solids'][number]) => ({ x: (s.box.min.x + s.box.max.x) / 2, z: along(s), r: (s.box.max.z - s.box.min.z) / 2 });
  // (the ground a body standing at its centre would meet: the highest terrain under the body's footprint)
  const buried = (s: Level['solids'][number]) => Math.max(...[[0, 0], [-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]].map(([dx, dz]) => hf.height(c(s).x + dx, c(s).z + dz))) >= s.box.max.y - 0.02;
  const drop = new Set<Level['solids'][number]>();
  while (row.length > 2 && buried(row[row.length - 1])) drop.add(row.pop()!);
  while (row.length > 2 && buried(row[0])) drop.add(row.shift()!);
  // the row reaches DRY ground at both ends on the finished relief (a later water-edge pass may move the line): while the
  // ground just past an end stone is still wet, another stone in line (r 0.55, 5 cm overlap, level with its neighbour)
  const water = new PhysicsWorld({ ...level, solids: [] });
  let nextId = Math.max(...level.solids.map((s) => s.id)) + 1;
  for (const dir of [1, -1] as const)
    for (let k = 0; k < 3; k++) {
      const e = dir > 0 ? row[row.length - 1] : row[0];
      const n = dir > 0 ? row[row.length - 2] : row[1];
      const ce = c(e), cn = c(n);
      const w = water.waterAt(ce.x + (ce.x - cn.x) / Math.max(1e-6, Math.abs(ce.z - cn.z)) * (ce.r + 0.45), ce.z + dir * (ce.r + 0.45));
      if (!w || w.depth < 0.05) break;
      const r = 0.55;
      const nz = ce.z + dir * (ce.r + r - 0.05);
      const nx = ce.x + ((ce.x - cn.x) / Math.max(1e-6, Math.abs(ce.z - cn.z))) * (ce.r + r - 0.05);
      const t = hf.height(nx, nz);
      const add: Level['solids'][number] = { id: nextId++, box: box3(Math.round((nx - r) * 1000) / 1000, Math.round((t - 0.5) * 1000) / 1000, Math.round((nz - r) * 1000) / 1000, Math.round((nx + r) * 1000) / 1000, e.box.max.y, Math.round((nz + r) * 1000) / 1000), material: e.material, tag: 'stepping-stone', shape: e.shape, group };
      level.solids.push(add);
      if (dir > 0) row.push(add);
      else row.unshift(add);
    }
  for (const [e, n, dir] of [[row[row.length - 1], row[row.length - 2], 1], [row[0], row[1], -1]] as const) {
    const ce = c(e);
    const bank = hf.height(ce.x, ce.z + dir * (ce.r + 0.3));
    if (bank - e.box.max.y <= 0.25) continue;
    const ey = Math.round((bank - 0.2) * 1000) / 1000;
    const cn = c(n);
    const nz = Math.round((cn.z + dir * (cn.r + ce.r)) * 1000) / 1000;
    e.box = box3(e.box.min.x, e.box.min.y, nz - ce.r, e.box.max.x, ey, nz + ce.r);
    if (ey - n.box.max.y > 0.2) n.box = box3(n.box.min.x, n.box.min.y, n.box.min.z, n.box.max.x, Math.round(((n.box.max.y + ey) / 2) * 1000) / 1000, n.box.max.z);
  }
  if (drop.size) level.solids = level.solids.filter((s) => !drop.has(s));
}

/** NO LOOSE ROCK IN RUNNABLE WATER (the water-run rule: a run ends on it; "a fall is a wall": no staircase of rocks up a
 *  fall): a rock solid — not a stepping stone, a seal, a parkour face — whose footprint, or the metre round it, meets
 *  water it stands up out of. Beside a fall (within 14 m of its foot) only LOW plunge-pool rock work is spared: its top
 *  ≤ the fall's foot + 1 m. */
export function wetRock(level: Level, phys: PhysicsWorld, s: Level['solids'][number]): boolean {
  if (s.material !== 'rock' || WET_ROCK_KEEP.has(s.tag ?? '')) return false;
  const cx = (s.box.min.x + s.box.max.x) / 2;
  const cz = (s.box.min.z + s.box.max.z) / 2;
  if ((level.falls ?? []).some((f) => Math.hypot(f.foot.x - cx, f.foot.z - cz) < 14 && s.box.max.y <= f.foot.y + 1)) return false;
  for (let x = s.box.min.x - 1; x <= s.box.max.x + 1 + 1e-6; x += 0.5)
    for (let z = s.box.min.z - 1; z <= s.box.max.z + 1 + 1e-6; z += 0.5) {
      const w = phys.waterAt(x, z);
      if (w && s.box.max.y > w.surfaceY + 0.02) return true;
    }
  return false;
}
const WET_ROCK_KEEP = new Set(['stepping-stone', 'seal', 'runnable', 'grab', 'run-rock']); // ('run-rock': a leg's runnable face — leg 2's gap face stands in its pool; the journey coder's finding)

/** NOTHING THROUGH A CURTAIN (the captain's blocker): a loose rock — a landform outcrop or boulder, not a stepping stone,
 *  seal or parkour face — standing > 0.1 m over a plunge pool inside a fall's drawn curtain footprint is dropped. */
/** TREES ARE SCENERY YOU COLLIDE WITH AT THE BASE (the user: "Drop tree climbing"): on the finished level, every tree's
 *  trunk solid — mine, the great trees, the terrain coder's slope forest — becomes World Art's short collision column:
 *  a cylinder centred on its decor, radius `trunkBaseRadius` (by drawn variant; 0.30 × scale for a great tree),
 *  `TRUNK_COLUMN_HEIGHT` (1.8 m) above the ground, never climbable. Bamboo is untouched. */
function fitTrunks(level: Level): number {
  const hf = new PhysicsWorld({ ...level, solids: [] }).terrain;
  const byCell = new Map<string, Solid[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  for (const s of level.solids) if (s.tag === 'trunk' && s.material === 'wood') {
    const k = key((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2);
    byCell.set(k, [...(byCell.get(k) ?? []), s]);
  }
  let n = 0;
  for (const d of level.decor) {
    if (d.kind === 'bamboo') continue;
    const scale = d.scale ?? 1;
    const r = trunkBaseRadius(d.kind, scale, d.seed, d.tag);
    if (r === null) continue;
    const s = (byCell.get(key(d.pos.x, d.pos.z)) ?? []).find((q) => Math.hypot((q.box.min.x + q.box.max.x) / 2 - d.pos.x, (q.box.min.z + q.box.max.z) / 2 - d.pos.z) <= 0.01);
    if (!s) continue;
    const top = Math.round((hf.height(d.pos.x, d.pos.z) + TRUNK_COLUMN_HEIGHT) * 1000) / 1000;
    s.box = box3(d.pos.x - r, s.box.min.y, d.pos.z - r, d.pos.x + r, top, d.pos.z + r);
    s.shape = 'cylinder';
    s.climbable = false;
    n++;
  }
  return n;
}
function dropCurtainRocks(level: Level): number {
  const keep = new Set(['stepping-stone', 'seal', 'runnable', 'grab', 'run-rock']);
  const frames = (withFalls(level).falls ?? []).map((f) => ({ f, c: curtainFrame(f, level.rivers) }));
  const n0 = level.solids.length;
  level.solids = level.solids.filter((s) => {
    if (s.material !== 'rock' || keep.has(s.tag ?? '')) return true;
    const B = s.box;
    const pts: [number, number][] = [];
    for (const u of [0, 0.5, 1]) for (const v of [0, 0.5, 1]) pts.push([B.min.x + (B.max.x - B.min.x) * u, B.min.z + (B.max.z - B.min.z) * v]);
    return !frames.some(({ f, c }) => B.max.y > f.foot.y + 0.1 && pts.some(([x, z]) => c.inFoot(x, z)));
  });
  return n0 - level.solids.length;
}

function dropWetRocks(level: Level): number {
  const phys = new PhysicsWorld(level);
  const n0 = level.solids.length;
  level.solids = level.solids.filter((s) => !wetRock(level, phys, s));
  // a tall rock whose cluster partners went with them stands alone now: it goes too (the rock rule: > 1.2 m in a cluster)
  if (level.solids.length < n0)
    for (;;) {
      const lone = new Set(loneTallRocks(level.solids, (x, z) => phys.terrain.height(x, z)).map((s) => s.id));
      if (!lone.size) break;
      level.solids = level.solids.filter((s) => !lone.has(s.id));
    }
  return n0 - level.solids.length;
}

function dropCrowdedTrees(b: LevelBuilder): void {
  const rocks = b.solids.filter((s) => s.tag === 'rock' || s.material === 'rock');
  if (!rocks.length) return;
  const gap = (a: Box3, c: Box3) => Math.hypot(Math.max(a.min.x - c.max.x, 0, c.min.x - a.max.x), Math.max(a.min.z - c.max.z, 0, c.min.z - a.max.z));
  const drop = new Set<number>();
  for (const t of b.solids) {
    if (t.tag !== 'trunk') continue;
    if (rocks.some((r) => r !== t && gap(t.box, r.box) < 1.2)) drop.add(t.id);
  }
  if (!drop.size) return;
  const at = new Set<string>();
  for (const t of b.solids) if (drop.has(t.id)) at.add(`${Math.round(((t.box.min.x + t.box.max.x) / 2) * 100)},${Math.round(((t.box.min.z + t.box.max.z) / 2) * 100)}`);
  for (let i = b.solids.length - 1; i >= 0; i--) if (drop.has(b.solids[i].id)) b.solids.splice(i, 1);
  for (let i = b.decor.length - 1; i >= 0; i--) {
    const d = b.decor[i];
    if ((d.kind === 'pine' || d.kind === 'blossom' || d.kind === 'maple') && at.has(`${Math.round(d.pos.x * 100)},${Math.round(d.pos.z * 100)}`)) b.decor.splice(i, 1);
  }
}

/**
 * `TerrainData.arenaEdges` (renderer-only): the grid edges across an arena-exit escarpment — for every vertex on a
 * containment line (the relief's `containD` 0) each cardinal neighbour across an arena shelf's step (the lip on a shelf
 * above an arena group, the foot on it or below), LIP FIRST, and only where the lip stands strictly above the foot.
 */
export function arenaEdgesOf(t: { originX: number; originZ: number; cellSize: number; cols: number; rows: number; heights: number[] }, info: ReliefInfo): number[] {
  const out: number[] = [];
  const N = t.cols * t.rows;
  if (info.containD.length !== N) return out;
  const vx = (i: number) => t.originX + (i % t.cols) * t.cellSize;
  const vz = (i: number) => t.originZ + Math.floor(i / t.cols) * t.cellSize;
  for (let i = 0; i < N; i++) {
    if (info.containD[i] !== 0) continue;
    const c = i % t.cols;
    const si = info.shelfIndex(vx(i), vz(i));
    for (const j of [c > 0 ? i - 1 : -1, c < t.cols - 1 ? i + 1 : -1, i - t.cols, i + t.cols]) {
      if (j < 0 || j >= N) continue;
      const sj = info.shelfIndex(vx(j), vz(j));
      if (!info.arenaGroups.some((g) => si > g && sj <= g)) continue;
      if (!(t.heights[i] > t.heights[j])) continue;
      out.push(i, j);
    }
  }
  return out;
}

/** In the reveal's river-bank clearing: the last 20 m of the road, within REVEAL_CLEARING.bank m (+ r) of the bank. */
function inRevealClearing(b: LevelBuilder, x: number, z: number, r = 0): boolean {
  if (z < REVEAL_CLEARING.z0 - r) return false;
  const rv = riverAt(b, x, z);
  return rv.d < rv.half + REVEAL_CLEARING.bank + r;
}

/** The reveal's river bank: grass and reeds along the water, a few rocks (decor; the rock rule: ≤ 0.5 m, no collider). */
function revealBank(b: LevelBuilder, rng: Rng): void {
  const near = (x: number, z: number) => roadDistXZ(x, z) < 2.4 || nearSolid(b, x, z, 0.4) || wetAt(b, x, z, 0.2) || b.hf.slopeDeg(x, z) > 32;
  let rocks = 0;
  jitterGrid(rectXZ(20, REVEAL_CLEARING.z0, 60, SPAWN_GROVE.zEnd + 2), 1.6, rng, (x, z) => {
    if (!inRevealClearing(b, x, z) || near(x, z)) return;
    const rv = riverAt(b, x, z);
    const fromBank = rv.d - rv.half;
    if (fromBank < 1.6 && rng.next() < 0.7) b.decorAt('grass', x, z, { tag: 'reed', scale: rng.range(0.9, 1.4), yaw: rng.range(0, Math.PI * 2) });
    else if (rng.next() < 0.45) b.decorAt('grass', x, z, { scale: rng.range(0.6, 1.0), yaw: rng.range(0, Math.PI * 2) });
    else if (rocks < 6 && rng.next() < 0.08) {
      rocks++;
      b.decorAt('rock', x, z, { tag: 'bank', scale: rng.range(0.25, 0.45), yaw: rng.range(0, Math.PI * 2) });
    }
  });
}

/** The road grove's thicket zones: per 4 m band of the valley, one zone each side of the road from the canes' outer
 *  edge to the road's rock line (half width + 0.3 m), split round the glade and any solid; the road and the glade
 *  stay open. Returns the zones' footprints (the foliage keeps off them). */
function roadThickets(b: LevelBuilder, g: BambooGrove): ReturnType<typeof rectXZ>[] {
  const canes = g.clumps.flatMap((c) => c.canes);
  const out: ReturnType<typeof rectXZ>[] = [];
  if (!canes.length) return out;
  const pieces: { r: ReturnType<typeof rectXZ>; outer: -1 | 1 }[] = [];
  const road = g.paths[0];
  const half = (g.spec.pathWidth ?? 3.6) / 2 + 0.3;
  const clear = g.clearings;
  const z0 = Math.floor(Math.min(...canes.map((c) => c.z))) - 0.5;
  const z1 = Math.max(...canes.map((c) => c.z)) + 0.5;
  const emit = (x0: number, x1: number, za: number, zb: number, outer: -1 | 1) => {
    if (x1 - x0 < 1) return;
    // split at solids (relief rocks, the gate), at the clearings and at the river (a thicket is never over water)
    const cuts: [number, number][] = [];
    let wetFrom: number | null = null;
    for (let x = x0; x <= x1 + 0.25; x += 0.5) {
      const rv = riverAt(b, x, (za + zb) / 2);
      const wet = rv.d < rv.half + 0.05;
      if (wet && wetFrom === null) wetFrom = x;
      if (!wet && wetFrom !== null) (cuts.push([wetFrom - 0.5, x]), (wetFrom = null));
    }
    if (wetFrom !== null) cuts.push([wetFrom - 0.5, x1]);
    for (const sd of b.query(box3(x0, -1e4, za, x1, 1e4, zb))) cuts.push([sd.box.min.x - 0.3, sd.box.max.x + 0.3]);
    for (const c of clear) {
      const dz = Math.max(0, Math.abs((za + zb) / 2 - c.z) - (zb - za) / 2);
      if (dz < c.r) {
        const w = Math.sqrt(c.r * c.r - dz * dz);
        cuts.push([c.x - w, c.x + w]);
      }
    }
    cuts.sort((p, q) => p[0] - q[0]);
    let x = x0;
    for (const [a, bb] of [...cuts, [x1, x1] as [number, number]]) {
      const xa = x;
      const xb = Math.min(a, x1);
      // pieces ≤ 12 m wide, so each follows its own ground (a band reaching up the valley's toe keeps its cover)
      const nPieces = Math.max(1, Math.ceil((xb - xa) / 12));
      for (let pc = 0; pc < nPieces && xb - xa >= 1; pc++) {
        const pa = xa + ((xb - xa) * pc) / nPieces;
        const pb = xa + ((xb - xa) * (pc + 1)) / nPieces;
        // a patch follows its ground (≤ 3 m of relief under it): where the floor rises to a wall's foot or drops to the
        // river's bank, the piece splits in halves until each half does — both halves keep their canes' cover (trimming
        // one side away left the floor beside the road bare where the bank fell to the water)
        const fit = (r: ReturnType<typeof rectXZ>): void => {
          const tr = b.terrainRange(r);
          if (tr.max - tr.min > 3) {
            if (r.x1 - r.x0 < 2) return;
            const m = r3((r.x0 + r.x1) / 2);
            fit(rectXZ(r.x0, r.z0, m, r.z1));
            fit(rectXZ(m, r.z0, r.x1, r.z1));
            return;
          }
          const n = canes.filter((c) => c.x >= r.x0 && c.x <= r.x1 && c.z >= r.z0 && c.z <= r.z1).length;
          if (n >= 2) pieces.push({ r, outer });
        };
        fit(rectXZ(r3(pa), za, r3(pb), zb));
      }
      x = Math.max(x, bb);
    }
  };
  for (let z = z0; z < z1; z += 6) {
    const zb = Math.min(z + 6, z1);
    const band = canes.filter((c) => c.z >= z && c.z < zb);
    if (band.length < 2) continue;
    // the road's x extent within the band
    let rl = Infinity;
    let rr = -Infinity;
    for (let k = 1; k < road.length; k++) {
      const [ax, az] = road[k - 1];
      const [bx, bz] = road[k];
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const x = ax + (bx - ax) * t;
        const zz = az + (bz - az) * t;
        if (zz >= z - half && zz <= zb + half) (rl = Math.min(rl, x)), (rr = Math.max(rr, x));
      }
    }
    const lo = Math.min(...band.map((c) => c.x)) - 0.5;
    const hi = Math.max(...band.map((c) => c.x)) + 0.5;
    if (!Number.isFinite(rl)) emit(lo, hi, z, zb, 1);
    else {
      emit(lo, rl - half, z, zb, -1);
      emit(rr + half, hi, z, zb, 1);
    }
  }
  // merge a piece into the one below it where both hug the same side of the road with near-equal edges and the ground
  // under the union still varies ≤ 3 m (fewer zones: physics scans them linearly)
  pieces.sort((p, q) => p.r.z0 - q.r.z0 || p.r.x0 - q.r.x0);
  const merged: { r: ReturnType<typeof rectXZ>; outer: -1 | 1 }[] = [];
  for (const p of pieces) {
    const m = merged.find((q) => q.outer === p.outer && Math.abs(q.r.z1 - p.r.z0) < 1e-6 && Math.abs(q.r.x0 - p.r.x0) <= 1.5 && Math.abs(q.r.x1 - p.r.x1) <= 1.5);
    if (m) {
      // the edge toward the road keeps the farther of the two; the outer edge takes the union
      const x0 = p.outer > 0 ? Math.max(m.r.x0, p.r.x0) : Math.min(m.r.x0, p.r.x0);
      const x1 = p.outer > 0 ? Math.max(m.r.x1, p.r.x1) : Math.min(m.r.x1, p.r.x1);
      const u = rectXZ(x0, m.r.z0, x1, p.r.z1);
      const tr = b.terrainRange(u);
      if (tr.max - tr.min <= 3) {
        m.r = u;
        continue;
      }
    }
    merged.push({ ...p });
  }
  for (const { r } of merged) {
    // (a zone is emitted only with the validator's cane support: one cane per zoneArea m² in it or within 2 m of it)
    const area = (r.x1 - r.x0) * (r.z1 - r.z0);
    const n = canes.filter((c) => c.x >= r.x0 - 2 && c.x <= r.x1 + 2 && c.z >= r.z0 - 2 && c.z <= r.z1 + 2).length;
    if (n < 1 || n * BAMBOO.zoneArea < area) continue;
    const tr = b.terrainRange(r);
    b.zone('thicket', box3(r.x0, r3(tr.min - 0.5), r.z0, r.x1, r3(tr.min + 4.9), r.z1), 'bamboo');
    out.push(r);
  }
  // a second pass for the canes no band piece covers (the far bank, a shelf beside the river gorge): one zone round each
  // 6 m cell with ≥ 2 of them, following its ground (≤ 3 m of relief), off the road, the water, the clearings and solids
  const covered = (c: { x: number; z: number }) => out.some((r) => c.x >= r.x0 && c.x <= r.x1 && c.z >= r.z0 && c.z <= r.z1);
  const cells = new Map<string, { x: number; z: number }[]>();
  for (const c of canes) {
    if (covered(c)) continue;
    const k = `${Math.floor(c.x / 6)},${Math.floor(c.z / 6)}`;
    cells.set(k, [...(cells.get(k) ?? []), c]);
  }
  for (const [, cs] of [...cells].sort((p, q) => (p[0] < q[0] ? -1 : 1))) {
    if (cs.length < 2) continue;
    let r = rectXZ(r3(Math.min(...cs.map((c) => c.x)) - 0.5), r3(Math.min(...cs.map((c) => c.z)) - 0.5), r3(Math.max(...cs.map((c) => c.x)) + 0.5), r3(Math.max(...cs.map((c) => c.z)) + 0.5));
    if (r.x1 - r.x0 < 1 || r.z1 - r.z0 < 1) continue;
    if (out.some((o) => o.x0 < r.x1 && o.x1 > r.x0 && o.z0 < r.z1 && o.z1 > r.z0)) continue;
    const tr = b.terrainRange(r);
    if (tr.max - tr.min > 3) continue;
    let bad = false;
    for (let x = r.x0; x <= r.x1 + 1e-6 && !bad; x += 0.5)
      for (let z = r.z0; z <= r.z1 + 1e-6 && !bad; z += 0.5) {
        const rv = riverAt(b, x, z);
        if (rv.d < rv.half + 0.05 || roadDistXZ(x, z) < half || clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) bad = true;
      }
    if (bad || b.query(box3(r.x0, -1e4, r.z0, r.x1, 1e4, r.z1)).length) continue;
    const area = (r.x1 - r.x0) * (r.z1 - r.z0);
    if (cs.length * BAMBOO.zoneArea < area) continue;
    b.zone('thicket', box3(r.x0, r3(tr.min - 0.5), r.z0, r.x1, r3(tr.min + 4.9), r.z1), 'bamboo');
    out.push(r);
  }
  return out;
}

/** Thicket zones over the canes the undergrowth plants (the terrain coder's preview rule): 4 × 4 m cells holding a cane,
 *  merged along x while the ground under the merged box spans ≤ 3 m; no zone over a solid, over ground steeper than
 *  48° (the slopes' canes are decor only) or over water. */
function undergrowthThickets(b: LevelBuilder, decor: { kind: string; tag?: string; pos: { x: number; z: number } }[]): void {
  const cells = new Map<number, { x: number; z: number }>();
  for (const d of decor) {
    if (d.kind !== 'bamboo' || (d.tag ?? '').split(' ').includes('slope')) continue;
    const cx = Math.floor(d.pos.x / 4);
    const cz = Math.floor(d.pos.z / 4);
    cells.set(cz * 10000 + cx, { x: cx, z: cz });
  }
  const byRow = new Map<number, number[]>();
  for (const c of cells.values()) byRow.set(c.z, [...(byRow.get(c.z) ?? []), c.x]);
  for (const [cz, xs] of byRow) {
    xs.sort((p1, p2) => p1 - p2);
    const bad = (cx: number) =>
      b.query(box3(cx * 4 - 0.1, -1e4, cz * 4 - 0.1, cx * 4 + 4.1, 1e4, cz * 4 + 4.1)).length > 0 ||
      [[0.5, 0.5], [3.5, 0.5], [0.5, 3.5], [3.5, 3.5], [2, 2]].some(([ox, oz]) => b.hf.slopeDeg(cx * 4 + ox, cz * 4 + oz) > 48) ||
      [[0, 0], [4, 0], [0, 4], [4, 4], [2, 2]].some(([ox, oz]) => wetAt(b, cx * 4 + ox, cz * 4 + oz, 0));
    let k = 0;
    while (k < xs.length) {
      let r0 = b.terrainRange(rectXZ(xs[k] * 4, cz * 4, xs[k] * 4 + 4, cz * 4 + 4));
      if (r0.max - r0.min > 3 || bad(xs[k])) {
        k++;
        continue;
      }
      let e = k;
      while (e + 1 < xs.length && xs[e + 1] === xs[e] + 1 && !bad(xs[e + 1])) {
        const r1 = b.terrainRange(rectXZ(xs[k] * 4, cz * 4, xs[e + 1] * 4 + 4, cz * 4 + 4));
        if (r1.max - r1.min > 3) break;
        r0 = r1;
        e++;
      }
      b.zone('thicket', box3(xs[k] * 4 + 0.05, r3(r0.min - 0.3), cz * 4 + 0.05, xs[e] * 4 + 3.95, r3(r0.min + 4.9), cz * 4 + 3.95), 'bamboo');
      k = e + 1;
    }
  }
}

/** (The valley's groves' 4 m-cell thicket patches; the ascent's road grove uses roadThickets.) */
export function groveThickets(b: LevelBuilder, g: BambooGrove): void {
  const canes = g.clumps.flatMap((c) => c.canes);
  if (!canes.length) return;
  const x0 = Math.floor(Math.min(...canes.map((c) => c.x))) - 0.5;
  const z0 = Math.floor(Math.min(...canes.map((c) => c.z))) - 0.5;
  const x1 = Math.max(...canes.map((c) => c.x)) + 0.5;
  const z1 = Math.max(...canes.map((c) => c.z)) + 0.5;
  const inClearing = (x: number, z: number) => g.clearings.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 0.5);
  const segs: [number, number, number, number, number][] = [];
  for (const rv of b.rivers) for (let k = 1; k < rv.points.length; k++) segs.push([rv.points[k - 1].x, rv.points[k - 1].y, rv.points[k].x, rv.points[k].y, Math.max(rv.widths[k - 1], rv.widths[k]) / 2 + 0.5]);
  const overWater = (r: ReturnType<typeof rectXZ>) =>
    segs.some(([ax, az, bx, bz, m]) => Math.min(ax, bx) - m <= r.x1 && Math.max(ax, bx) + m >= r.x0 && Math.min(az, bz) - m <= r.z1 && Math.max(az, bz) + m >= r.z0 && segRectDist(ax, az, bx, bz, r) <= m);
  const rows: { r: ReturnType<typeof rectXZ>; lo: number; hi: number }[][] = [];
  for (let z = z0; z < z1; z += 4) {
    const row: { r: ReturnType<typeof rectXZ>; lo: number; hi: number }[] = [];
    for (let x = x0; x < x1; x += 4) {
      const r = rectXZ(x, z, x + 4, z + 4);
      const n = canes.filter((c) => c.x >= r.x0 && c.x < r.x1 && c.z >= r.z0 && c.z < r.z1).length;
      const onPath = !g.spec.road && g.paths.some((p) => p.some((q, k) => k > 0 && segRectDist(p[k - 1][0], p[k - 1][1], q[0], q[1], r) === 0)) && canes.some((c) => Math.hypot(c.x - x - 2, c.z - z - 2) <= 4);
      // a road stays open: no thicket cell reaches more than 0.5 m over the road's edge (its rock line)
      const onRoad = !!g.spec.road && g.paths.some((p) => p.some((q, k) => k > 0 && Math.hypot(...nearestOn([p[k - 1][0], 0, p[k - 1][1]], [q[0], 0, q[1]], x + 2, z + 2)) < (g.spec.pathWidth ?? 3.6) / 2 + 1.5));
      if ((n < 2 && !onPath) || onRoad || inClearing(x + 2, z + 2)) continue;
      const tr = b.terrainRange(r);
      if (tr.max - tr.min > 1) continue;
      if (b.query(box3(r.x0, -1e4, r.z0, r.x1, 1e4, r.z1)).length) continue; // thickets are bamboo only (no rock, no wall)
      // …and never over water (the lesson's stream runs through the grove)
      if (overWater(r)) continue;
      const last = row[row.length - 1];
      if (last && Math.abs(last.r.x1 - r.x0) < 1e-9 && Math.max(last.hi, tr.max) - Math.min(last.lo, tr.min) <= 1) {
        last.r = rectXZ(last.r.x0, last.r.z0, r.x1, r.z1);
        last.lo = Math.min(last.lo, tr.min);
        last.hi = Math.max(last.hi, tr.max);
      } else row.push({ r, lo: tr.min, hi: tr.max });
    }
    rows.push(row);
  }
  for (const row of rows) for (const p of row) b.zone('thicket', box3(p.r.x0, p.lo - 0.3, p.r.z0, p.r.x1, p.hi + 4, p.r.z1), 'bamboo');
}

// ------------------------------------------------------------------------------------------------ build
/** Milliseconds per phase of the last `buildAscent` (profiling). */
/** THE ARENAS' APPROACHES (the lead's ruling for the split: an arena module owns its pad, court, hall and annex; what
 *  stands OUTSIDE the pad on the way in is leg data, built here and moved with the leg by the frame's offset). */
function arenaApproach(b: LevelBuilder, f: ArenaFrame, when: 'before' | 'after'): void {
  const { dx, dz } = f;
  const id = f.stop.id;
  // the court's south torii — ON THE JOURNEY on her centred gate's axis (x −20) and on the near bank's firm ground before
  // the river (z 192: the bank's top, 29.5, runs to z 196 — at 199.5 its posts stood in the water; at 196 a post top was 0.6 m of
  // lip slack under her gatehouse, at 192 it is 2.49 m) — World Art's front-pair mock
  if (id === 'A2' && when === 'after') torii(b, (LY !== ASCENT ? -20 : -30) + dx, (LY !== ASCENT ? -24 : -16.5) + dz, 0, toriiScale(3));
  if (id === 'A3' && when === 'after') torii(b, 41 + dx, 110 + dz, 0, toriiScale(3), 'ronin'); // the sunken stair's torii
  // (A4's approach is today's layout's only: on the journey, leg 4's own approach is the journey coder's `journeyLeg4`)
  if (id === 'A4' && LY !== ASCENT) return;
  if (id === 'A4' && when === 'before') {
    // the temple gate (sanmon) on the plaza, the great stair's head
    templeGate(b, 40 + dx, 212 + dz, 0, 1);
    // the cliff between the plaza and the court's cliff-top annex: sheer rock with ONE vine strand on its plaza face
    vinedBlock(b, rectXZ(30 + dx, 216 + dz, 34 + dx, 226 + dz), f.stop.y, 'stone', { tag: 'cliff', group: TEMPLE_CLIFF_GROUP }, [{ side: '+x', a0: 220.8 + dz, a1: 221.2 + dz }]);
  }
  if (id === 'A4' && when === 'after') {
    // the pagoda behind the hall: the landmark seen from the valley floor (on the terrain: a rock there is rounded later)
    b.decorAt('pagoda', 0 + dx, 288 + dz, { scale: 1.6, yaw: 0, y: Math.round(b.th(0 + dx, 288 + dz) * 1000) / 1000 });
  }
}

/** A closed arena as a SEAL-ONLY FORT (see AscentOptions.sealed): its record loses its boss and its doors, its shut
 *  entrance becomes seal[0] before its exit seal, and nothing of it is spawned (its boss, its group 90 + id, its posts,
 *  anything inside its bounds). */
function sealOnly(level: Level, sealed: readonly string[]): void {
  for (const id of sealed) {
    const f = level.forts.find((q) => `A${q.id}` === id);
    if (!f) continue;
    const entry = f.gate ?? f.entrances[0];
    const bossId = f.bossSpawnId;
    const B = f.bounds;
    level.spawns.enemies = level.spawns.enemies.filter((e) => e.id !== bossId && e.fortId !== f.id && e.groupId !== 90 + f.id && !(e.pos.x >= B.min.x && e.pos.x <= B.max.x && e.pos.z >= B.min.z && e.pos.z <= B.max.z));
    // (then its own WARD RING, the lead's ruling: an arena whose sides only its wards close — the Ronin's slot, 13–14 m side
    // gaps, walls a player mantles — stays closed all round from the level's start; seal[0] stays the door)
    f.seal = [...(entry ? [entry] : []), ...(f.seal ?? []), ...((f as { wards?: Box3[] }).wards ?? [])];
    delete f.gate;
    delete f.gateLeaves;
    delete f.gateCloseTime;
    delete (f as { wards?: unknown }).wards;
    delete f.shrine;
    f.entrances = [];
    f.bossSpawnId = -1;
  }
}

/** The journey's ground cover beyond 6 m of a path, as a share of today's density (the map's decor budget). */
export const JOURNEY_COVER_KEEP = 0.75;
/** Leg 4's snow grass (`sasa`) on the journey: this share of what the cover thinning keeps. */
export const JOURNEY_SASA_KEEP = 0.5;
export const BUILD_PROFILE: Record<string, number> = {};
export function buildAscent(seed = 1, opts: AscentOptions = {}): Level {
  POST_ARCHERS = opts.postArchers ?? FORT_POST_ARCHERS;
  const prev = [LY, OWN, CUT, ARENAS_ON] as const;
  LY = opts.layout ?? ASCENT;
  // A LEVEL IS A FUNCTION OF ITS SEED AND OPTIONS ONLY (Sol on #475): every layout-derived memo lives for ONE build call. They were
  // keyed on the layout object's identity, and a layout edited in place between two builds (the same object, new numbers) kept
  // the first build's sight lines, sites and road grid — so the second build depended on what had been built before it.
  SIGHT_TARGETS = null;
  sitesMemo = null;
  ROAD_GRID = null;
  resetCorridorField();
  CUT = opts.cut ?? Infinity;
  ARENAS_ON = [...new Set([...(opts.arenas ?? ['A1', 'A2', 'A3', 'A4']), ...(opts.sealed ?? [])])];
  OWN = trimmedLayout(LY, CUT, ARENAS_ON);
  // (a module still in today's absolute coordinates refuses another layout itself: `todayOnly`; my own authored
  // content south of the cut is leg 1 + the pond's half of leg 2, which the journey layout keeps exactly)
  try {
    return buildOn(seed, opts);
  } finally {
    [LY, OWN, CUT, ARENAS_ON] = prev;
  }
}
function buildOn(seed: number, opts: AscentOptions): Level {
  // (build phases timed into BUILD_PROFILE: ms per phase of the last build)
  let tMark = performance.now();
  for (const k of Object.keys(BUILD_PROFILE)) delete BUILD_PROFILE[k];
  const mark = (name: string) => {
    const t = performance.now();
    BUILD_PROFILE[name] = (BUILD_PROFILE[name] ?? 0) + t - tMark;
    tMark = t;
  };
  const rng = new Rng(seed * 7919 + 13);
  const tc = newComposer(LY);
  const B = LY.bounds;
  const bounds = box3(B.x0, -40, B.z0, B.x1, 160, B.z1);
  // THE RELIEF (terrain coder, src/world/relief.ts): shelves, sheer bands between them, cuts, path floors, pads
  const info = ascentRelief(tc, LY, new Rng(seed * 2654435 + 101));
  RELIEF.set(tc, info);
  mark('relief');
  const hook = opts.landforms === undefined ? ascentLandforms(info) : opts.landforms;
  const { points: rp } = layoutRiver(LY);
  const riverRec = { points: rp.map((q) => ({ x: q.x, y: q.z })), widths: rp.map(() => LY.river.width), surfaceY: rp.map((q) => q.y), flow: 1.4 };
  const ctx: LandformCtx | null = hook ? { rng: new Rng(seed * 104729 + 9), sites: ascentSites(), river: riverRec, bounds } : null;
  if (hook?.shapeTerrain && ctx) hook.shapeTerrain(tc, ctx);
  // THE SEALS: where each arena's exit path first climbs out of its shelf (the terrain coder's step crossings)
  const sealList = sealBoxes(LY, info);
  SEAL_SPOTS.length = 0;
  for (const q of sealList) SEAL_SPOTS.push({ x: q.at.x, z: q.at.z });
  for (const q of sealList) {
    const sa = { x: q.at.x, z: q.at.z };
    const onStairs = LY.paths.some((p) => p.stairs && p.points.some((q, k) => k > 0 && Math.hypot(...nearestOn(p.points[k - 1], q, sa.x, sa.z)) < 0.5));
    if (!onStairs) tc.pad(rectXZ(sa.x - 1.6, sa.z - 1.6, sa.x + 1.6, sa.z + 1.6), Math.round(tc.sample(sa.x, sa.z) * 100) / 100, 1.5);
  }
  // small flats under every ground post, patrol end and checkpoint (bodies stand level; ≤ 0.3 m steps on the ramps)
  for (const [x, z] of groundSpots()) tc.pad(rectXZ(x - 2, z - 2, x + 2, z + 2), Math.round(tc.sample(x, z) * 100) / 100, 2);
  // a level landing where a plain (not stair) exit path crosses its shelf step: the seal's threshold
  // the water (terrain coder): the river with its falls as steps, the mirror pond (a ring round the island); the
  // Empress's reflecting channel (mine: still, ankle deep — fire does not burn on it)
  const water = ascentWater(tc, LY, info);
  mark('water');
  // (HER REFLECTING CHANNEL IS GONE — the user: "theres a water region in the fire empresses temple, which doesnt make a lot
  // of sense, we should remove that": her floor runs flush where it was, no water record, both layouts)
  const b = new LevelBuilder(opts.name ?? ASCENT_NAME, tc.toData());
  mark('composer');
  // the river split at every fall (no surface crosses a fall: a fall is a wall), the pond, the court's channel
  // (the pond's ring ends at the spill's lip: World Art's pond surface must not run past the lip over the sheet's top)
  for (const r of [...water.reaches, trimAtLips(water.pond, water.falls)]) b.river(r);
  // the relief's own solids: the rock walls lining the cuts (kick faces), rocks at the falls' lips and on the shore
  ascentReliefSolids(b, info, water, new Rng(seed * 31 + 7), ascentSites());
  // the hilltop's edge behind the temple court: a kill volume under the drop (the terrain coder's templeEdge; tag
  // 'hilltop edge' — World Art finds the open sky and the distant mists by it)
  const te = templeEdge(info);
  if (te) b.zone('killVolume', te.kill, 'hilltop edge');
  mark('reliefSolids');
  // --- the path: stairs, torii, the alley, the ravine, the pond crossing
  TORII_PLACED.length = 0;
  RONIN_COLUMNS.on = LY !== ASCENT; // (the sunken stair's torii as base columns: on the journey only)
  LATE_SOLIDS.length = 0;
  for (const p of OWN.paths) stairs(b, p, 1100);
  shrineAlley(b, info);
  pondCrossing(b);
  // --- the arenas (Fort records, bosses), the path's torii (clear of the arenas'), the great trees, the camp
  // each seal is a TALL GATE across its cut (cut 1A-2b, the hard-line rule): two posts, a heavy lintel beam on them and
  // the door leaves between (the leaves are `Fort.seal`). Its top — the lintel's — fills the cut to the rim and stands
  // ≥ SEAL_RULE.over (7.5 m: the motor's vertical budget) over every standable surface on the arena's side within
  // AIR_REACH_MAX + 2 m: the lower shelf's terrain, and the arena's decks (ruling P: ≤ floor + 4.5 m). The door's top lies
  // under the lintel (no landing); the lintel is the line's only top.
  const seals: Record<string, Box3 | null> = {};
  for (const q of sealList.filter((q) => ARENAS_ON.includes(q.arena))) {
    const bx = q.box;
    // (from the layout's shelves, not the noisy ground: the gate is the same on every seed — the closure judges it on
    // the real terrain)
    let rim = bx.max.y;
    const wide = bx.max.x - bx.min.x >= bx.max.z - bx.min.z;
    for (let t = 0; t <= 1.0001; t += 0.1)
      for (const off of [-1.5, -0.75, 0.75, 1.5]) {
        const x = wide ? bx.min.x + (bx.max.x - bx.min.x) * t : (bx.min.x + bx.max.x) / 2 + off;
        const z = wide ? (bx.min.z + bx.max.z) / 2 + off : bx.min.z + (bx.max.z - bx.min.z) * t;
        rim = Math.max(rim, info.shelf(x, z));
      }
    const arena = stopOf(q.arena, LY);
    const g = info.shelfIndex((arena.pad!.x0 + arena.pad!.x1) / 2, (arena.pad!.z0 + arena.pad!.z1) / 2);
    const cx = (bx.min.x + bx.max.x) / 2;
    const cz = (bx.min.z + bx.max.z) / 2;
    let low = arena.y + SEAL_RULE.deck;
    for (let dx = -SEAL_RULE.radius; dx <= SEAL_RULE.radius; dx += 1)
      for (let dz = -SEAL_RULE.radius; dz <= SEAL_RULE.radius; dz += 1) {
        if (Math.hypot(dx, dz) > SEAL_RULE.radius) continue;
        // (the arena side's shelves, to the floor + SEAL_RULE.ground: higher is a hillside its containment keeps away)
        if (info.shelfIndex(cx + dx, cz + dz) <= g) low = Math.max(low, Math.min(info.shelf(cx + dx, cz + dz), arena.y + SEAL_RULE.ground));
      }
    const top = r3(Math.ceil(Math.max(rim, low + SEAL_RULE.over) * 2) / 2);
    // the parts: posts 1 m at the span's ends, a 1 m lintel over all, the leaves between the posts — all over the seal's
    // whole footprint (the leaves' top is covered everywhere)
    const L = SEAL_RULE.lintel;
    const P = SEAL_RULE.post;
    const [a0, a1] = wide ? [bx.min.x, bx.max.x] : [bx.min.z, bx.max.z];
    const [c0, c1] = wide ? [bx.min.z, bx.max.z] : [bx.min.x, bx.max.x];
    const box = (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number) => (wide ? box3(r3(u0), r3(y0), r3(v0), r3(u1), r3(y1), r3(v1)) : box3(r3(v0), r3(y0), r3(u0), r3(v1), r3(y1), r3(u1)));
    const grp = SEAL_GROUP + sealList.indexOf(q);
    // THE SEAL REACHES THE GROUND under its whole footprint (a guard; the terrain coder's sealBoxes does it at the source):
    // where the ground under it falls more than 0.5 m below its bottom, a body pressed against its face slid under the edge
    let lo = Infinity;
    for (let x = bx.min.x; x <= bx.max.x + 1e-6; x += 0.25) for (let z = bx.min.z; z <= bx.max.z + 1e-6; z += 0.25) lo = Math.min(lo, b.th(x, z));
    const y0 = bx.min.y - lo > 0.5 ? r3(lo - 0.2) : bx.min.y;
    for (const [u0, u1] of [[a0, a0 + P], [a1 - P, a1]]) b.solid(box(u0, u1, c0, c1, Math.min(bx.min.y, y0) - 0.5, top - L), 'wood', { tag: 'seal-post', group: grp });
    b.solid(box(a0, a1, c0, c1, top - L, top), 'wood', { tag: 'seal-lintel', group: grp });
    seals[q.arena] = wide ? box3(r3(a0 + P), y0, bx.min.z, r3(a1 - P), r3(top - L), bx.max.z) : box3(bx.min.x, y0, r3(a0 + P), bx.max.x, r3(top - L), r3(a1 - P));
  }
  const forts = buildArenas(b, seals, LY, ARENAS_ON, arenaApproach);
  for (const f of arenaFrames(LY, seals))
    if (opts.closed?.[f.stop.id] && !ARENAS_ON.includes(f.stop.id)) {
      const g = opts.closed[f.stop.id];
      closedCourt(b, f, box3(g.min.x + f.dx, g.min.y + f.dy, g.min.z + f.dz, g.max.x + f.dx, g.max.y + f.dy, g.max.z + f.dz), 1900 + Number(f.stop.id.slice(1)));
    }
  mark('stairs+arenas');
  spawnGate(b);
  riverCrossings(b);
  toriiAlong(b);
  stairPostsOutOfSteepBands(b);
  // (no branch: nothing sticks out of the trunk — the climbable trunk's top is the perch)
  greatTree(b, GREAT_TREES.sakura.x, GREAT_TREES.sakura.z, GREAT_TREES.sakura.scale);
  campRing(b);
  greatTree(b, GREAT_TREES.island.x, GREAT_TREES.island.z, GREAT_TREES.island.scale);
  // the fire stands on the TERRAIN (not on the branch solid above it)
  b.decorAt('campfire', CAMP_FIRE.x, CAMP_FIRE.z, { scale: 1, y: r3(b.th(CAMP_FIRE.x, CAMP_FIRE.z)) });
  // grass to the south-west sitter's back (the stealth approach from the grove), clear of the spawn's line to the fire
  b.grass(rectXZ(CAMP_FIRE.x - 8, CAMP_FIRE.z - 6, CAMP_FIRE.x - 3, CAMP_FIRE.z - 2), 1.2, 'camp');
  // the bridge archer's watch platform beside the thousand gates, a covered spot for the terrace archers' alley
  if (own(70.6)) platform(b, 17.8, 70.6, 1.1, 3.2, 1103);
  // the temple gate archer's platform on the plaza's east side, facing the vine across the plaza (deck 3.2 m: a jump
  // and a ledge grab from behind reaches him)
  if (own(213)) platform(b, 50.8, 213, 1.1, 3.2, 1104);
  wallEndPosts(b, forts);
  stairFootPostsBack(b);
  // --- the platforming LINES (lessons, openers, flanks, shortcuts, caches, entries) before the foliage keeps off them
  buildLines(b);
  mark('structures+lines');
  // --- enemies, the start, checkpoints
  b.nextNinjaId(100);
  placeEnemies(b);
  ambushScreens(b);
  mark('enemies');
  const first = path('grove').points;
  // the player starts ON the road, 8 m in front of the closed gate, looking down the road (the view axis)
  b.playerStart(SPAWN_AXIS.from[0], SPAWN_AXIS.from[1], yawTo(SPAWN_AXIS.to[0] - SPAWN_AXIS.from[0], SPAWN_AXIS.to[1] - SPAWN_AXIS.from[1]));
  for (const [x, z] of ASCENT_CHECKPOINTS) if (own(z)) b.checkpoint(x, z);
  // --- the spawn grove (bamboo, the grove path carved through it, the spawn clearing)
  const road = [...first, ...path('toll-road').points].map(([x, , z]) => [x, z] as [number, number]);
  // the valley floor and the hillsides' walkable toes (≤ 30°, up to the road beside it + 4 m: the toe rises 3.5 m); the
  // slide band above is the terrain coder's planting
  const roadPts = path('grove').points;
  const floorTop = (z: number) => {
    let best = roadPts[0];
    for (const p of roadPts) if (Math.abs(p[2] - z) < Math.abs(best[2] - z)) best = p;
    return best[1] + 4;
  };
  const grove = bambooGrove(
    b,
    {
      name: SPAWN_GROVE.name,
      cx: SPAWN_GROVE.cx,
      cz: SPAWN_GROVE.cz,
      rx: SPAWN_GROVE.rx,
      rz: SPAWN_GROVE.rz,
      // (the floor is bounded by the accept rule below — wall to wall, gate to reveal — so no thinning fringe inside it)
      shape: 'box',
      paths: [road],
      pathWidth: 3.6,
      clearings: [{ ...GLADE }],
      road: true,
      // floor canes 8–12 m (the valley sides show above them), shorter under the opening sight lines
      heights: [8, 12],
      // … and the canes step up away from the road (≤ 6.5 m on the verge, then + 0.9 m per metre: the 12 m band starts
      // ≈ 12 m out), so the canopy never closes over the road and, looking up from it to either side, the valley's
      // sides show above the bamboo (the user: "I want to see the valley walls as I look up")
      heightCap: (x, z) => Math.min(sightCap(b, x, z), 6.5 + Math.max(0, roadDistXZ(x, z) - 6) * 0.9),
      thin: viewGaps(),
    },
    rng,
    // the valley floor only: between the gate and the river opening, below the walls' feet, off water and solids
    (x, z, R) => z > SPAWN_GATE.z1 + 0.6 + R && z < SPAWN_GROVE.zEnd + 1 - R && b.th(x, z) <= floorTop(z) && b.hf.slopeDeg(x, z) <= 32 && !nearSolid(b, x, z, R + 0.4) && !wetAt(b, x, z, 1.0) && !inRevealClearing(b, x, z, R) && !farBankBeforeReveal(b, x, z),
    60000, // (the grove now spans the whole 270 m valley floor)
  );
  const thick = roadThickets(b, grove);
  revealBank(b, new Rng(seed * 211 + 5));
  mark('bamboo');
  // the worn earth paths are edged with small stones (decor, no collider) on both sides; the verge is planted
  pathEdgeRocks(b, new Rng(seed * 131 + 17));
  vergePlanting(b, new Rng(seed * 173 + 41));
  mark('edging+verge');
  foliage(b, rng, tc.riverDist, tc.cols, ascentBiome(b.terrain, info), { ...info, keepOut: [...info.keepOut, ...lineKeepOut(), ...thick] });
  mark('foliage');
  // the valley sides' slide band (≥ 46°): the terrain coder's slope forest, decor only (tag 'slope…'), no colliders
  plantSlopeForest(b, info, new Rng(seed * 6007 + 29));
  mark('slopeForest');
  // (where a road thicket reaches the slide band's foot, the slope forest gives way: no slope decor inside a thicket)
  {
    const th = b.zones.filter((z) => z.kind === 'thicket');
    for (let i = b.decor.length - 1; i >= 0; i--) {
      const d = b.decor[i];
      if (d.tag?.startsWith('slope') && th.some((z) => d.pos.x >= z.box.min.x && d.pos.x <= z.box.max.x && d.pos.z >= z.box.min.z && d.pos.z <= z.box.max.z)) b.decor.splice(i, 1);
    }
  }
  // --- the landform pass places its rocks now: every structure and trunk is in place
  const hookSolids: number[] = [];
  if (hook?.placeRocks && ctx) {
    const n0 = b.solids.length;
    hook.placeRocks(b, ctx);
    for (const sd of b.solids.slice(n0)) hookSolids.push(sd.id);
  }
  // natural rock is round (the lead's rule): every rock box the relief, the landform pass and I placed becomes the round
  // solid inscribed in it (runnable / grab faces, seals and ≤ 0.5 m boxes stay)
  const rocksRounded = roundRocks(b);
  void rocksRounded;
  // a tree whose trunk the rocks now crowd (< 1.2 m: a body always passes between) goes, trunk and decor
  dropCrowdedTrees(b);
  mark('landformRocks+round');
  // THE KEEPER'S YARD dressed (the lead: the terrain coder's levelled square reads as a bare lawn): outside his 8.5 m
  // fighting circle, low cover on a jittered 1.3 m grid and verge stones along the road's edges; two blossoms at the
  // square's off-road corners. Nothing within his circle; nothing on the road; nothing in the water.
  {
    const K = { x: 45.1, z: -173.7 };
    const rng = new Rng(seed * 7919 + 18);
    const road = path('toll-road');
    const roadD = (x: number, z: number) => Math.min(...road.points.map((q) => Math.hypot(q[0] - x, q[2] - z)));
    for (let x = 36.9; x <= 53.4; x += 1.3)
      for (let z = -181.9; z <= -165.5; z += 1.3) {
        const px = r3(x + rng.range(-0.45, 0.45)), pz = r3(z + rng.range(-0.45, 0.45));
        if (Math.hypot(px - K.x, pz - K.z) < 8.5) continue;
        const d = roadD(px, pz);
        if (d < road.width / 2 + 0.4 || onAnyPath(px, pz, 0.4)) continue;
        if (b.th(px, pz) < 4.2) continue; // (the river's bank: the margin below the yard)
        if (d < road.width / 2 + 1.2 && rng.next() < 0.5) b.decorAt('rock', px, pz, { scale: r3(rng.range(0.25, 0.45)), yaw: r3(rng.range(0, Math.PI * 2)), tag: 'path-edge', y: r3(b.th(px, pz)) });
        else { const r = rng.next(); b.decorAt('grass', px, pz, { scale: r3(rng.range(0.45, 0.85)), yaw: r3(rng.range(0, Math.PI * 2)), ...(r < 0.4 ? { tag: 'fern' } : r < 0.7 ? { tag: 'shrub' } : {}) }); }
      }
    for (const [x, z] of [[52.2, -166.6], [38.1, -180.9]] as const)
      if (roadD(x, z) > road.width / 2 + 2 && !onAnyPath(x, z, 2) && !b.zones.some((q) => x > q.box.min.x - 1 && x < q.box.max.x + 1 && z > q.box.min.z - 1 && z < q.box.max.z + 1)) tree(b, 'blossom', x, z, 0.9, r3(rng.range(0, Math.PI * 2)));
  }
  // the undergrowth (the terrain coder's coverage rule, T-ART 1), after every solid: in every walkable cell not
  // designated open, within FOLIAGE_REACH of a path; by season — SASA above the snow line on leg 4 (bamboo and snow
  // only), autumn maple scrub in leg 3's maple country
  {
    const gi = info.grid;
    const vtx = (x: number, z: number) => Math.min(gi.rows - 1, Math.max(0, Math.round((z - gi.originZ) / gi.cellSize))) * gi.cols + Math.min(gi.cols - 1, Math.max(0, Math.round((x - gi.originX) / gi.cellSize)));
    const n0 = b.decor.length;
    plantUndergrowth(b, ascentBiome(b.terrain, info), designatedOpen(info, water.river), new Rng(seed * 104651 + 3), info.keepOut, (x, z) => info.pathD[vtx(x, z)] <= FOLIAGE_REACH, (x, z) => b.th(x, z) - info.shelf(x, z), SNOW.line);
    // (the terrain reaches past the level's bounds: nothing is planted out there)
    // (nor on a road: my paths are the wandered centrelines, the relief's open band the layout's — a plant within a
    // path's half width + 0.3 m goes; its bamboo stays on leg 4 (leg 1's bamboo is the road grove's alone, to its density
    // caps and its clearings); and the autumn maple scrub stays in
    // leg 3: elsewhere it is a plain shrub)
    for (let i = b.decor.length - 1; i >= n0; i--) {
      const d = b.decor[i];
      const p = d.pos;
      const season = legAt(p.x, p.z, LY)?.season;
      if (p.x < bounds.min.x || p.x > bounds.max.x || p.z < bounds.min.z || p.z > bounds.max.z || onAnyPath(p.x, p.z, 0.3) || d.kind === 'bamboo') b.decor.splice(i, 1);
      else if (d.kind === 'maple' && d.tag === 'shrub' && season !== 'autumn') b.decor[i] = { ...d, kind: 'grass', scale: r3(Math.max(0.8, (d.scale ?? 1) * 3)) };
    }
    // (its bamboo goes too — my foliage plants leg 4's canes, the road grove leg 1's: the cane budget)
    void undergrowthThickets;
    // THE DECOR BUDGET (the performance worker's: ≤ 16 000 decor, ≤ 12 500 undergrowth, ≤ 3 500 canes — aim ≤ 14 500):
    // ground cover (grass of every tag, reeds, the maple scrub, pebbles and moss stones) keeps full density within 12 m
    // of a path — what the player walks through and sees from the road — and thins with the distance beyond, to 25 % by
    // 40 m; none in a thicket's interior (> 4 m inside its edge: hidden behind the canes). Path-edge stones, bank rocks and
    // the ambushers' screens (all within 12 m) are untouched; decor has no collider, so nothing the closure reads changes.
    const thick = b.zones.filter((z) => z.kind === 'thicket');
    // (and leg 4's bamboo forest — my foliage's canes beyond leg 1: the road grove and its verge keep full density)
    const cover = (d: { kind: string; tag?: string; pos: { x: number; z: number } }) =>
      d.kind === 'grass' || d.kind === 'reeds' || (d.kind === 'maple' && d.tag === 'shrub') || (d.kind === 'rock' && (!d.tag || d.tag === 'moss')) || (d.kind === 'bamboo' && d.tag === 'cane' && legAt(d.pos.x, d.pos.z, LY)?.season === 'winter');
    const hash = (x: number, z: number) => {
      const v = Math.sin(x * 12.9898 + z * 78.233 + seed * 0.1373) * 43758.5453;
      return v - Math.floor(v);
    };
    let w = 0;
    for (let r = 0; r < b.decor.length; r++) {
      const d = b.decor[r];
      let keep = true;
      if (cover(d)) {
        const dist = info.pathD[vtx(d.pos.x, d.pos.z)];
        const p0 = dist <= 12 ? 1 : Math.max(0.25, 1 - (0.75 * (dist - 12)) / 28);
        // (on any layout but today's — the journey's legs are far longer: the map's decor budget — ground cover beyond 6 m of a
        // path keeps JOURNEY_COVER_KEEP of its density; the road itself still reads full)
        const p1 = LY !== ASCENT && dist > 6 ? p0 * JOURNEY_COVER_KEEP : p0;
        // (leg 4's snow grass, `sasa`, at half its share on the journey: the lead's ruling, leg 4 makes its own room for
        // the assassin forest under the map's 22,000 — the least visible kind under snow; the canes stay)
        const p = LY !== ASCENT && d.tag === 'sasa' ? p1 * JOURNEY_SASA_KEEP : p1;
        if (p < 1 && hash(d.pos.x, d.pos.z) >= p) keep = false;
        if (keep && d.kind !== 'rock' && d.kind !== 'bamboo' && thick.some((z) => d.pos.x > z.box.min.x + 4 && d.pos.x < z.box.max.x - 4 && d.pos.z > z.box.min.z + 4 && d.pos.z < z.box.max.z - 4)) keep = false;
      }
      if (keep) b.decor[w++] = d;
    }
    b.decor.length = w;
  }
  mark('undergrowth');
  // --- hazards: the flowing river (not the pond, not the court's channel), a kill volume under everything
  // (merged: a few large boxes, each ceiling between the wading line and the deep bodies' feet — ascent/hazards.ts)
  // WATER NEVER HURTS THE PLAYER (the user's ruling): deep water is swum, shallow water waded — no 'deepWater' zone on the
  // river, the pond, a mouth, a crossing, a wading reach or a fall's lip and pool (every fall drops downstream: no swimmer
  // climbs one, and going down one never skips the run's order, which climbs). The only deep-water zones left are
  // BOUNDARIES: the culvert behind the spawn gate where the river leaves the level ('boundary:edge'). The whole-map order
  // check proves the rest swimmable without a way round a seal (the closure walks calm water).
  {
    // (the culvert's stacked boxes as ONE boundary: from the gate line south to the level's edge)
    const gorge = ascentWaterHazards(water, b.hf, bounds).filter((hz) => hz.tag === 'closed-gorge').map((hz) => hz.box);
    if (gorge.length) b.zone('deepWater', box3(Math.min(...gorge.map((g) => g.min.x)), Math.min(...gorge.map((g) => g.min.y)), Math.min(...gorge.map((g) => g.min.z)), Math.max(...gorge.map((g) => g.max.x)), Math.max(...gorge.map((g) => g.max.y)), Math.max(...gorge.map((g) => g.max.z))), 'boundary:edge');
  }
  void mergedDeepWater;
  b.zone('killVolume', box3(B.x0 - 10, -90, B.z0 - 10, B.x1 + 10, -30, B.z1 + 10), 'below-world');
  const backdrop: Backdrop = { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: -0.2, y: 0.38, z: 0.9 }, fog: 0.0035, seed, snow: { ...SNOW } };
  mark('zones');
  // the terrain coder's late ground edits, AFTER every scatter (the lead: they change nothing outside their own cells)
  runLateTerrain(b);
  // the shrine alley's mouth steps, AFTER every scatter so no draw of it moves (`alleyMouthSteps`)
  alleyMouthSteps(b);
  // every fall's sheet clear of what was planted or placed in its plumb footprint (the terrain coder's `clearCurtains`, the
  // user's waterfall: the reed in the whitewater) — on the journey (its ruling: today's layout pinned unchanged)
  if (LY !== ASCENT) clearCurtains(b, [...water.reaches, water.pond], water.falls);
  const level = b.build(bounds, backdrop);
  // the render-only far ground beyond the bounds (the terrain coder's far fields; `Level.farTerrain`)
  if (info.farTerrain) level.farTerrain = info.farTerrain;
  const lateFrom = b.nextSolidId; // (the late solids take ids from here: a removed solid's id stays unused, never reused)
  level.terrain.arenaEdges = arenaEdgesOf(level.terrain, info);
  level.paths = levelPaths();
  // the falls for the renderer's split water (proposed contract field `Level.falls`; attached as an extra property
  // until it is on main)
  level.falls = water.falls;
  const sectionsBefore = new Set((level.sections ?? []).map((q) => q.id));
  opts.extend?.(level, { info, layout: LY, seed });
  // (the sections an extension added — the journey's legs' own debug starts — survive the rebuild below)
  const extSections = (level.sections ?? []).filter((q) => !sectionsBefore.has(q.id));
  dropWetRocks(level);
  dropCurtainRocks(level);
  fitStonesToBanks(level, 1320);
  fitTrunks(level);
  GROVES.set(level, [grove]);
  RELIEF_OF.set(level, info);
  attachLines(level);
  // (mine south of the cut, and every BUILT arena's own entry start in its frame — `A2-entry` on the journey)
  const mineSections = ascentSections(level).filter((q) => own(q.pos.z) || (LY !== ASCENT && /^A\d-entry$/.test(q.id) && ARENAS_ON.includes(q.id.slice(0, 2))));
  level.sections = [...mineSections, ...extSections.filter((q) => !mineSections.some((m) => m.id === q.id))];
  ascentShrines(level);
  sealOnly(level, opts.sealed ?? []);
  keepArenas(level, ARENAS.map((a) => ({ ...a })));
  if (hook) HOOK_SOLIDS.set(level, hookSolids);
  // the arenas' LATE solids last, ids past every other (no existing solid renumbered: the renderer seeds meshes from ids)
  {
    let id = Math.max(lateFrom, ...level.solids.map((q) => q.id + 1));
    for (const q of [...LATE_SOLIDS].sort((u, v) => (u.rank ?? 0) - (v.rank ?? 0))) {
      q.onId?.(id);
      level.solids.push({ id: id++, box: box3(r3(q.box.min.x), r3(q.box.min.y), r3(q.box.min.z), r3(q.box.max.x), r3(q.box.max.y), r3(q.box.max.z)), material: q.material, tag: q.tag, group: q.group });
    }
  }
  // the shrine alley's signposts (decor only), the level's LAST decor on today's layout (the journey adds them at its own end)
  if (LY === ASCENT) alleySignposts(level);
  mark('finish');
  void forts;
  void BOSS_IDS;
  return level;
}

/** The main walked line (the layout's paths in walking order) for the resume shrines. */
export const ascentMainLine = (layout: AscentLayout = OWN): ChainPt[] => chainOf(pathChain(layout));
/** Where the shrines' search ran (the arc windows), for the tests. */
export const SHRINE_NAMES = ['Sakura shrine', 'Fort shrine', 'Pond shrine', 'Sunken shrine', 'Temple shrine'] as const;
/** THE INTENDED APPROACHES (the captain's review of the shrines head): each a stretch of the main line's arc holding
 *  exactly one shrine — the Sakura shrine between the camp glade's far edge and the ford ambush's trigger, then each
 *  arena's approach from the hard line behind it (the ford, for A1) to where the road enters its box. */
export function ascentShrineApproaches(level: Level): ShrineApproach[] {
  const ch = ascentMainLine();
  const forts = level.forts.map((f) => ({ f, s: entryArc(ch, f.bounds) })).filter((e): e is { f: Fort; s: number } => e.s !== null).sort((a, b) => a.s - b.s);
  const sealArc = (f: Fort) => Math.max(...(f.seal ?? []).map((b) => chainArc(ch, (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2).s));
  const glade = chainArc(ch, GLADE.x, GLADE.z).s + GLADE.r;
  const ford = chainArc(ch, CROSSINGS.ford.x, CROSSINGS.ford.z).s - 12; // (the ford ambush's trigger: radius 8 + 4)
  const out: ShrineApproach[] = [{ name: SHRINE_NAMES[0], s0: glade, s1: ford }];
  // (an OPEN fort's approach runs on through it to its seal: its shrine stands inside the gate — the lead's ruling ii)
  // (EVERY arena's shrine stands on its approach BEFORE the road enters its box — the open fort's too: the lead's ruling on
  // the user's bug, "falling in the fort shrine spawned me in this weird section": its shrine had stood in the barracks'
  // west room inside the King's fort, armed from the bridge, so a death resumed him inside the arena past the river)
  forts.forEach((e, i) => out.push({ name: SHRINE_NAMES[i + 1] ?? `Shrine ${i + 2}`, fort: e.f.id, s0: i === 0 ? ford : sealArc(forts[i - 1].f), s1: e.s }));
  return out;
}
/** RESUME SHRINES (the lead, 18:15 / 18:43; the captain's review): one on each approach — the Sakura shrine at the first
 *  quiet stand past the glade's edge, an arena's 20–30 m before the road enters its box, else the first quiet stand
 *  farther back within its approach. Each with its stone-lantern marker. Failures are left to `shrineProblems`
 *  (validateAscent) to report. */
function ascentShrines(level: Level): void {
  SHRINE_MISSES.length = 0;
  const phys = new PhysicsWorld(level);
  const ch = ascentMainLine();
  const plan = ascentShrineApproaches(level).map((a) => ({
    name: a.name,
    order: (a.fort === undefined ? shrineOrder(a.s0 + 2, a.s0 + 40, a.s0) : shrineOrder(a.s1 - 30, a.s1 - 20, a.s0)).filter((s) => s >= a.s0 && s <= a.s1),
    spots: a.fort !== undefined && OPEN_FORTS.includes(a.fort) ? FORT_SHRINE_SPOTS : undefined, // (the Fort shrine: the bridgehead)
  }));
  SHRINE_MISSES.push(...addShrines(level, phys, ch, plan));
  // the Fort shrine (before the King's fort, on the near side of the river) is ARMED as he passes it AND across the toll
  // bridge's whole deck (Checkpoint.activateZones, #269: he asked for it to hold "across the river"); NOT from the north
  // breach's approach, which lies on the fort's side of the river (a resume from there would cross the bridge twice)
  for (const f of level.forts.filter((q) => OPEN_FORTS.includes(q.id))) {
    const cp = level.checkpoints.find((c) => c.shrine && c.name === SHRINE_NAMES[1]);
    const y = f.courtyard.min.y;
    if (cp) {
      cp.activateZones = FORT_SHRINE_ACTIVATION.map((r) => box3(r.x0, y - 1, r.z0, r.x1, y + 4, r.z1));
      cp.yaw = Math.round((-Math.PI / 2) * 1000) / 1000; // (facing the bridge, west, as a resume faces the way on)
    }
  }
}
/** The shrines the last build could not place (and why) — for the tests' messages. */
export const SHRINE_MISSES: string[] = [];

/** DEBUG STARTS (`Level.sections`, `?at=<id>`): the spawn, every beat of the opening (ambushes, crossings, the glade,
 *  the reveal), each arena's entry, each leg's start, each platforming line's start and each ink cache. A section stands
 *  on the walked line facing the way on; `skip` = the bosses behind it (the leg's index). Poses are on the ground
 *  (feet + FEET_LIFT) — `validateAscent` checks each like a checkpoint. */
function ascentSections(level: Level): NonNullable<Level['sections']> {
  const phys = new PhysicsWorld(level);
  const out: NonNullable<Level['sections']> = [];
  const skipAt = (x: number, z: number) => {
    const leg = legAt(x, z, LY);
    return leg ? LEGS.indexOf(leg) : 0;
  };
  const add = (id: string, name: string, x: number, z: number, yaw: number, skip = skipAt(x, z)) => {
    // feet on the highest ground under the body's footprint (a section on a sloping road stands clear of it) — at the
    // nearest spot along its facing (± 1.5 m) where that is the ground under its centre too (a level stand)
    const foot = (px: number, pz: number) => {
      const top0 = phys.terrainHeight(px, pz) + 6;
      const g = Math.max(...[[0, 0], [-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]].map(([dx, dz]) => phys.groundHeight(px + dx, pz + dz, top0).y));
      return { g, level: g - phys.groundHeight(px, pz, top0).y <= 0.04 };
    };
    let best = { x, z, ...foot(x, z) };
    for (let k = 1; k <= 6 && !best.level; k++)
      for (const sgn of [-1, 1]) {
        const px = x + Math.sin(yaw) * 0.25 * k * sgn;
        const pz = z + Math.cos(yaw) * 0.25 * k * sgn;
        const f = foot(px, pz);
        if (f.level) {
          best = { x: px, z: pz, ...f };
          break;
        }
      }
    out.push({ id, name, pos: { x: r3(best.x), y: r3(best.g + FEET_LIFT), z: r3(best.z) }, yaw: r3(yaw), ...(skip ? { skip } : {}) });
  };
  /** The point `s` metres along a path (negative: from its end), facing along it. */
  const along = (id: string, s: number): [number, number, number] => {
    const pts = latePoints(path(id));
    const seg: number[] = [];
    let total = 0;
    for (let k = 1; k < pts.length; k++) seg.push((total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2])));
    let want = s < 0 ? total + s : s;
    want = Math.max(0.01, Math.min(total - 0.01, want));
    const k = seg.findIndex((v) => v >= want) + 1;
    const [ax, , az] = pts[k - 1];
    const [bx, , bz] = pts[k];
    const t = (want - (seg[k - 2] ?? 0)) / ((seg[k - 1] - (seg[k - 2] ?? 0)) || 1);
    return [ax + (bx - ax) * t, az + (bz - az) * t, yawTo(bx - ax, bz - az)];
  };
  /** `s` metres along a leg's paths laid end to end (past one path's end, on into the next). */
  const alongLeg = (ids: string[], s: number): [number, number, number] | null => {
    for (const id of ids) {
      const pts = path(id).points;
      let len = 0;
      for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]);
      if (s <= len) return along(id, s);
      s -= len;
    }
    return null;
  };
  /** `off` metres back from a path's start, along the path that ends there (the way in). */
  const roadBack = (id: string, off: number): [number, number, number] | null => {
    const st = path(id).points[0];
    const prev = (level.paths ?? []).find((p) => p.id !== id && Math.hypot(p.points[p.points.length - 1].x - st[0], p.points[p.points.length - 1].z - st[2]) < 1.5);
    return prev ? along(prev.id, -off) : null;
  };
  /** The grove road's point nearest (x, z), a few metres before it (the way on ahead). */
  const roadBefore = (x: number, z: number, back: number) => {
    const pts = path('grove').points;
    let best = 0;
    for (let k = 1; k < pts.length; k++) if (Math.hypot(pts[k][0] - x, pts[k][2] - z) < Math.hypot(pts[best][0] - x, pts[best][2] - z)) best = k;
    let s = 0;
    for (let k = 1; k <= best; k++) s += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][2] - pts[k - 1][2]);
    return along('grove', s - back);
  };
  /** THE DEBUG START RULE (`quietStartProblem`, the lead's ruling): from the authored spot `at(0)`, the NEAREST quiet spot
   *  along its stretch (offsets 0, +2, −2, +4 … m, + = back down the way); `at` may return null where there is no road.
   *  The name says where it moved. Falls back to the authored spot (the validator then reports it). */
  const quietOf = (at: (off: number) => [number, number, number] | null, name: string, arena?: ArenaStart, reach = 60): [number, number, number, string] => {
    for (let k = 0; k <= 2 * Math.ceil(reach / 2); k++) {
      const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * 2 * Math.ceil(k / 2);
      const c = at(off);
      if (!c) continue;
      const foot = phys.groundHeight(c[0], c[1], phys.terrainHeight(c[0], c[1]) + 6).y;
      // a return pose: on bare, level ground (no tread, stone or deck under any footprint sample; within 4 cm)
      const samples = [[0, 0], [-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]].map(([dx, dz]) => ({ g: phys.groundHeight(c[0] + dx, c[1] + dz, phys.terrainHeight(c[0] + dx, c[1] + dz) + 6).y, t: phys.terrainHeight(c[0] + dx, c[1] + dz) }));
      const bare = samples.every((q) => q.g - q.t <= 0.02) && Math.max(...samples.map((q) => q.g)) - samples[0].g <= 0.04 && !phys.waterAt(c[0], c[1]);
      if (bare && !quietStartProblem(level, phys, c[0], foot, c[1], arena)) return [...c, off === 0 ? name : `${name} — ${Math.abs(off)} m ${off > 0 ? 'back' : 'on'} (the nearest quiet spot)`];
    }
    return [...at(0)!, name];
  };
  const sp = level.spawns.player;
  add('spawn', 'the spawn gate', sp.x, sp.z, level.spawns.playerYaw, 0);
  for (const e of level.spawns.enemies) {
    const amb = (e as { ambush?: { at: Vec3 } }).ambush;
    if (!amb) continue;
    // (only the ambushes on MY road, south of the cut: a later leg's ambush starts are that leg's own — this search walks
    // back along my road, and put leg 4's assassins' starts in leg 1 once the live Ronin let them spawn)
    if (amb.at.z >= CUT) continue;
    const id = `ambush-${e.groupId}`;
    if (out.some((q) => q.id === id)) continue;
    const [x, z, yaw, nm] = quietOf((o) => roadBefore(amb.at.x, amb.at.z, 14 + o), `before the ambush (group ${e.groupId})`);
    add(id, nm, x, z, yaw);
  }
  for (const [id, name, c] of [
    ['bridge', 'the plank bridge', CROSSINGS.bridge],
    ['stones', 'the stepping stones', CROSSINGS.stones],
    ['ford', 'the ford', CROSSINGS.ford],
  ] as const) {
    // (the plank bridge's start stands on its deck's south end: flat boards, the river ahead)
    const [x, z, yaw, nm] = quietOf((o) => roadBefore(c.x, c.z, (id === 'bridge' ? 5 : 12) + o), name);
    add(id, nm, x, z, yaw);
  }
  {
    const [x, z, yaw, nm] = quietOf((o) => roadBefore(CAMP_FIRE.x, CAMP_FIRE.z, 22 + o), 'arriving at the sakura glade');
    add('glade', nm, x, z, yaw);
    const [rx, rz, ryaw, rnm] = quietOf((o) => (o >= 0 ? along('grove', -2 - o) : null), 'the reveal: the river and the first fort');
    add('reveal', rnm, rx, rz, ryaw);
  }
  // arenas: entry (the floor path's start), legs: the first path of each later leg
  for (const [id, name, pathId] of [
    ['A1-entry', "the Bandit King's camp, at its gate", 'A1-floor'],
    ['A2-entry', "the Dragon Empress's court, at its gate", 'A2-floor'],
    ['A3-entry', "the Hollow Ronin's shrine, at its gate", 'A3-floor'],
    ['A4-entry', "the Shogun's temple court, at its gate", 'A4-floor'],
  ] as const) {
    const [x, z, yaw, nm] = quietOf((o) => (o <= 0 && o >= -14 ? along(pathId, 1.5 - o) : o > 0 ? along(pathId, 1.5) && roadBack(pathId, o) : null), name, arenaStartOf(level, Number(id[1]) - 1));
    add(id, nm, x, z, yaw);
  }
  // a later leg starts on its own first path, just past the previous arena's (open) exit seal, that boss skipped — NOT on
  // the previous arena's floor: a debug start skips the boss but its guards still spawn there (the quiet rule)
  for (const leg of LEGS.slice(1)) {
    const prev = LEGS[LEGS.indexOf(leg) - 1];
    const floor = prev.paths.find((id) => id.endsWith('-floor'))!;
    const [x, z, yaw, legName] = quietOf((o) => (o <= 0 ? alongLeg(leg.paths, 2 - o) : null), `${leg.id} — its start (past the ${floor.replace('-floor', '')} boss)`, undefined, 600);
    add(`leg-${LEGS.indexOf(leg) + 1}`, legName, x, z, yaw, LEGS.indexOf(leg));
  }
  for (const r of level.routes ?? []) add(`line-${r.id}`, `line start: ${r.id} (${r.kind})`, r.start.x, r.start.z, yawTo(r.end.x - r.start.x, r.end.z - r.start.z));
  for (const pk of level.pickups ?? []) add(`cache-${pk.id}`, `ink cache ${pk.id}`, pk.pos.x, pk.pos.z, 0);
  return out;
}

/** Spawns of a class (by the planned class string). */
export const spawnsOfClass = (level: Level, cls: string): EnemySpawn[] => level.spawns.enemies.filter((e) => (e as unknown as { class?: string }).class === cls);
