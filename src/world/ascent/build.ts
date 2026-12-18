// THE ASCENT — `buildAscent(seed)`: one run up a rising valley (src/world/ascent/layout.ts): the spawn grove, the
// sakura camp, the Bandit King's toll camp, the gate stairs and the shrine alley, the mirror pond with its island and
// great tree, the Dragon Empress's lantern court, the thousand gates and the slot ravine, the Hollow Ronin's sunken
// shrine, the great stair to the temple gate, and the Shogun's hilltop temple. Seeds vary the relief noise and the
// dressing (forest, understory, bamboo); the path, the arenas and every post are the same on every seed.
import type { Backdrop, EnemySpawn, Level, River } from '../../core/contract';
import { box3, clamp, Rng } from '../../core/math';
import { LevelBuilder } from '../builder';
import { bambooGrove, GROVE_DATA, jitterGrid, nearSolid, tree, type BambooGrove, type TreeKind } from '../forest';
import { DECOR_ROCK_MAX_H, DECOR_SIZE, greatTrunk } from '../metrics';
import { segRectDist, type LandformCtx, type LandformHook, type Site } from '../sites';
import { rectXZ } from '../terrain';
import { ARENAS, BOSS_IDS, buildArenas, keepArenas, setClass } from './arenas';
import { platform, stairs, torii, TORII, TORII_PLACED, toriiScale, wall } from './kit';
import { ASCENT, stop, type AscentPath, type PlannedClass } from './layout';
import { mergedDeepWater } from './hazards';
import { ascentRivers, CHANNEL, inCorridor, newComposer } from './relief';
import { trunkClimbable } from '../metrics';
import { attachLines, buildLines, LESSON_CLEARING, lineKeepOut, STREAM } from './lines';
import { ascentBiome, ascentLandforms, ascentRelief, ascentReliefSolids, ascentWater, layoutRiver, RELIEF, sealBoxes, type Biome, type ReliefInfo } from '../relief';
import type { Box3 } from '../../core/math';

export const ASCENT_NAME = 'The Ascent';
export interface AscentOptions {
  /** The landform hook (rocks, terrain character) run on the terrain coder's relief; default the terrain coder's
   *  `ascentLandforms(info)`; null: none (the bare relief). */
  landforms?: LandformHook | null;
}

/** The great trees: the sakura at the camp and the great tree on the pond's island (decor tag 'great-tree'). */
export const GREAT_TREES = {
  sakura: { x: 35, z: -196, scale: 1.9 },
  island: { x: -32.8, z: -39, scale: 2.3 },
} as const;
/** The sakura camp's fire (under the sakura's branch). */
export const CAMP_FIRE = { x: 35.5, z: -191.5 } as const;
/** Where the stepping stones stand (the pond-crossing path's 0.35 m-over-water points). */
export const STONE_SIZE = 1.3;
/** The spawn grove (bamboo). */
export const SPAWN_GROVE = { name: 'spawn grove', cx: 54, cz: -232, rx: 17, rz: 30 } as const;
/** The ascent's groves (the shared registry, forest.ts GROVE_DATA). */
export const GROVES = GROVE_DATA;
export const HOOK_SOLIDS = new WeakMap<Level, number[]>();
/** Where the seals stand (x/z) in the level built last (torii keep 5 m off them). */
const SEAL_SPOTS: { x: number; z: number }[] = [];
/** The relief info each built ascent was made with (shelves, bands, cuts, tors). */
export const RELIEF_OF = new WeakMap<Level, ReliefInfo>();

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const yawTo = (dx: number, dz: number) => r3(Math.atan2(dx, dz));
const path = (id: string): AscentPath => ASCENT.paths.find((p) => p.id === id)!;
/** (dx, dz) from (x, z) to the nearest point of segment a–b (x/z of layout points). */
const nearestOn = (a: [number, number, number], b: [number, number, number], x: number, z: number): [number, number] => {
  const ex = b[0] - a[0];
  const ez = b[2] - a[2];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[2]) * ez) / (ex * ex + ez * ez || 1)));
  return [x - (a[0] + ex * t), z - (a[2] + ez * t)];
};

// ------------------------------------------------------------------------------------------------ sites
let sitesMemo: Site[] | null = null;
/** Keep-out shapes for the landform hook: every flat, every path corridor, the crossings, the vine foot. */
export function ascentSites(): Site[] {
  if (sitesMemo) return sitesMemo;
  const out: Site[] = [];
  for (const s of ASCENT.stops) for (const r of [...(s.pad ? [s.pad] : []), ...(s.annex ?? [])]) out.push({ kind: 'pad', name: s.id, rect: rectXZ(r.x0, r.z0, r.x1, r.z1), margin: 2 });
  for (const p of ASCENT.paths) out.push({ kind: 'route', name: p.id, line: p.points.map(([x, , z]) => [x, z]), margin: p.width / 2 + 3 });
  out.push({ kind: 'crossing', name: 'toll bridge', rect: rectXZ(16, -147, 35, -143), margin: 2 });
  const P = ASCENT.pond;
  out.push({ kind: 'crossing', name: 'mirror pond', rect: rectXZ(P.centre[0] - P.rx, P.centre[1] - P.rz, P.centre[0] + P.rx, P.centre[1] + P.rz), margin: 2 });
  out.push({ kind: 'vine', name: 'temple cliff vine', rect: rectXZ(30, 216, 38, 226), margin: 2 });
  return (sitesMemo = out);
}

// ------------------------------------------------------------------------------------------------ pieces
/** Torii along every path that asks for them (`torii` spacing), facing along the path. */
function toriiAlong(b: LevelBuilder): void {
  for (const p of ASCENT.paths) {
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
          return b.query(box3(px - 1.2, -1e4, pz - 1.2, px + 1.2, 1e4, pz + 1.2)).every((o) => o.tag === 'temple-step');
        });
        // no torii within 18 m of a seal: a post top there would be a relay over the hard line
        const nearSeal = SEAL_SPOTS.some((q) => Math.hypot(q.x - x, q.z - z) < 18 + TORII.postX);
        // …nor within 18 m of an arena pad (a post top there would be a perch over the fight: plan §11.2a)
        const nearArena = ASCENT.stops.some((st) => st.kind === 'arena' && st.pad && x > st.pad.x0 - 18 - TORII.postX && x < st.pad.x1 + 18 + TORII.postX && z > st.pad.z0 - 18 - TORII.postX && z < st.pad.z1 + 18 + TORII.postX);
        if (clear && !nearSeal && !nearArena && !TORII_PLACED.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 4.5)) torii(b, r3(x), r3(z), yawTo(bx - ax, bz - az), sc);
        next += p.torii;
      }
      run += len;
    }
  }
}

/** The shrine alley: two plain plaster walls 3 m apart, 5 m tall, 1.6 m thick (their tops are the high line). */
function shrineAlley(b: LevelBuilder, info: ReliefInfo): void {
  const cq = ASCENT.closeQuarters.find((c) => c.name === 'the shrine alley')!;
  const L = cq.lane;
  // the relief cuts the alley into the pond shelf and lines it with rock: then no plaster walls of mine
  const cut = info.cuts.some((c) => c.lane.x0 < L.x1 && c.lane.x1 > L.x0 && c.lane.z0 < L.z1 && c.lane.z1 > L.z0);
  if (!cut) {
    // 1.6 m thick: their tops are the high line and the terrace archers' level posts (≥ 2 × 1.5 m)
    wall(b, rectXZ(L.x0 - 1.6, L.z0, L.x0, L.z1), cq.wallHeight, 'plaster', { tag: 'shrine-wall', group: 1101 });
    wall(b, rectXZ(L.x1, L.z0, L.x1 + 1.6, L.z1), cq.wallHeight, 'plaster', { tag: 'shrine-wall', group: 1101 });
  }
  b.decorAt('stoneLantern', L.x0 + 0.4, L.z0 - 1.2, {});
  b.decorAt('stoneLantern', L.x1 - 0.4, L.z0 - 1.2, {});
}

/** The arched bridge to the island and the stepping stones off its north shore. */
function pondCrossing(b: LevelBuilder): void {
  const pts = path('pond-crossing').points;
  const P = ASCENT.pond;
  const water = P.surfaceY;
  // the bridge: from the last dry point of the south shore to the first dry point of the island, in 1 m deck pieces on
  // an arch (rise ≤ 0.15 m per piece), two rails, piers into the water
  const x = pts[1][0];
  const dry = (z: number) => b.th(x, z) > water + 0.15;
  // from 1 m before the south shore's water to 1 m onto the island's dry ground
  let wet = pts[1][2];
  while (dry(wet) && wet < pts[3][2]) wet += 0.25;
  const z0 = Math.max(pts[1][2], wet - 1);
  let z1 = pts[3][2];
  for (let z = wet; z <= pts[3][2]; z += 0.25)
    if (dry(z)) {
      z1 = z + 1;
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
  for (const [sx, sy, sz] of pts) if (Math.abs(sy - (water + 0.35)) < 1e-6) b.grounded(rectXZ(sx - STONE_SIZE / 2, sz - STONE_SIZE / 2, sx + STONE_SIZE / 2, sz + STONE_SIZE / 2), water + 0.35, 'rock', { tag: 'rock', group: 2003 });
  // the north shore's stone landing (the last hop lands on it; the court stairs climb from it)
  const shore = pts[pts.length - 1];
  b.grounded(rectXZ(shore[0] - 2.5, shore[2] - 2.75, shore[0] + 2.5, shore[2] + 0.4), shore[1], 'stone', { tag: 'temple-step', group: 2003 });
  // stone lanterns at both bridge ends, reeds round the shore
  b.decorAt('stoneLantern', x - 2.2, z0 - 1, {});
  b.decorAt('stoneLantern', x + 2.2, z0 - 1, {});
}

/** A great tree: blossom decor (tag 'great-tree'), a thick round climbable trunk to its fork; optional branch along +z. */
function greatTree(b: LevelBuilder, x: number, z: number, scale: number, branch: number): void {
  const y = b.th(x, z);
  const t = greatTrunk(scale);
  b.grounded(rectXZ(x - t.half, z - t.half, x + t.half, z + t.half), r3(y + t.rise), 'wood', { tag: 'trunk', climbable: true, shape: 'cylinder' });
  b.decorAt('blossom', x, z, { scale, yaw: 0.6, y, tag: 'great-tree' });
  if (branch > 0) b.solid(box3(x - 0.5, r3(y + t.rise - 0.5), r3(z + t.half), x + 0.5, r3(y + t.rise), r3(z + t.half + branch)), 'wood', { tag: 'branch' });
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
}
/** Every group's posts, in the layout's group order. */
const POSTS: Record<number, Post[]> = {
  1: [
    { x: 33.6, z: -193.2, yaw: yawTo(CAMP_FIRE.x - 33.6, CAMP_FIRE.z + 193.2), sit: true },
    { x: 36.2, z: -193.8, yaw: 0, sit: true },
    { x: 37.4, z: -193.2, yaw: yawTo(CAMP_FIRE.x - 37.4, CAMP_FIRE.z + 193.2), sit: true },
    { x: 33.2, z: -190.6, yaw: yawTo(CAMP_FIRE.x - 33.2, CAMP_FIRE.z + 190.6), sit: true },
  ],
  2: [
    { x: 37.9, z: -152.3, yaw: Math.PI },
    { x: 38.6, z: -158.5, yaw: Math.PI, patrol: [[38.6, -158.5], [41.4, -170]] },
    { x: -2.3, z: -142.3, yaw: yawTo(24, -3), onTop: true, watch: [[16.5, -145, 1.2], [20, -145, 1.2], [24, -145, 1.2]] },
  ],
  10: [
    { x: -7, z: -147.5, yaw: Math.PI / 2 },
    { x: 7.5, z: -147, yaw: -Math.PI / 2 },
    { x: -18, z: -140.5, yaw: Math.PI / 2 },
    { x: -0.5, z: -158.5, yaw: 0 },
  ],
  13: [
    { x: -22, z: -116.5, yaw: yawTo(22, -7.5) },
    { x: -26.5, z: -120, yaw: yawTo(26.5, -4), patrol: [[-26.5, -120], [-14, -121]] },
  ],
  3: [
    { x: -38, z: -88.5, yaw: Math.PI },
    { x: -37.6, z: -84, yaw: 0 },
    { x: -38.2, z: -81.5, yaw: Math.PI },
  ],
  4: [
    { x: -40.3, z: -90.8, yaw: Math.PI, onTop: true, watch: [[-38, -100, 1.2], [-38, -106, 1.2], [-38, -112, 1.2]] },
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

/** Where bodies stand on the terrain (posts on the ground, patrol ends, checkpoints): flattened in the relief. */
function groundSpots(): [number, number][] {
  const out: [number, number][] = [...ASCENT_CHECKPOINTS];
  for (const posts of Object.values(POSTS))
    for (const p of posts) {
      if (p.onTop) continue;
      out.push([p.x, p.z]);
      for (const q of p.patrol ?? []) out.push(q);
    }
  return out;
}

function placeEnemies(b: LevelBuilder): void {
  for (const g of ASCENT.groups) {
    const posts = POSTS[g.id];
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
      if (p.watch) e.watch = p.watch.map(([wx, wz, h]) => ({ x: wx, y: r3(b.groundAt(wx, wz) + h), z: wz }));
      // an arena's squad is the boss's own group (the bosses' escort logic keys on it): group 90 + the arena's fort id
      if (g.arena) e.groupId = 90 + Number(g.stop.slice(1));
    });
  }
}

/** Checkpoints along the run (each within 2.5 m of a path line). */
export const ASCENT_CHECKPOINTS: [number, number][] = [
  [39.2, -160],
  [-22, -117.6],
  [-34, -62],
  [-4.9, 46.3],
  [35, 80.95],
  [40, 163],
  [40, 208],
  [12, 230],
];

// ------------------------------------------------------------------------------------------------ foliage
const TREE_MAX_SLOPE: Record<TreeKind, number> = { pine: 44, bamboo: 40, blossom: 30, maple: 35 };

function foliage(b: LevelBuilder, rng: Rng, riverDist: Float32Array, cols: number, biome: (x: number, z: number) => Biome, info: ReliefInfo): void {
  const kept = (x: number, z: number) => info.keepOut.some((k) => x > k.x0 - 2 && x < k.x1 + 2 && z > k.z0 - 2 && z < k.z1 + 2);
  const t = b.terrain;
  const rd = (x: number, z: number) => riverDist[Math.round((z - t.originZ) / t.cellSize) * cols + Math.round((x - t.originX) / t.cellSize)];
  const P = ASCENT.pond;
  const inPond = (x: number, z: number, m: number) => ((x - P.centre[0]) / (P.rx + m)) ** 2 + ((z - P.centre[1]) / (P.rz + m)) ** 2 <= 1;
  const B = ASCENT.bounds;
  // trees off the paths, from the terrain coder's biome (cedar drawn as pine; a little blossom in the maple and bamboo
  // zones); bamboo is decor only — one cane per point (the grid keeps them ≥ 1.4 m apart)
  jitterGrid(rectXZ(B.x0 + 4, B.z0 + 4, B.x1 - 4, B.z1 - 4), 7, rng, (x, z) => {
    const bm = biome(x, z);
    const roll = rng.next();
    const kind0: TreeKind | null = bm.kind === 'cedar' || bm.kind === 'pine' ? 'pine' : bm.kind === 'maple' ? (roll < 0.15 ? 'blossom' : 'maple') : bm.kind === 'bamboo' ? 'bamboo' : null;
    const dense = rng.next();
    if (!kind0 || dense > bm.density) return;
    if (inCorridor(x, z, 6) || rd(x, z) < 9 || inPond(x, z, 4) || kept(x, z)) return;
    const kind = kind0;
    if (kind === 'bamboo') {
      if (b.hf.slopeDeg(x, z) > TREE_MAX_SLOPE.bamboo || inCorridor(x, z, 10)) return;
      b.decorAt('bamboo', r3(x), r3(z), { scale: r3(rng.range(0.9, 1.3)), yaw: rng.range(0, Math.PI * 2), y: b.th(x, z), tag: 'cane' });
      return;
    }
    if (b.hf.slopeDeg(x, z) > TREE_MAX_SLOPE[kind]) return;
    if (nearSolid(b, x, z, 1.6)) return;
    const scale = kind === 'pine' ? rng.range(0.85, 1.5) : kind === 'maple' ? rng.range(0.8, 1.3) : rng.range(0.75, 1.15);
    const yaw = rng.range(0, Math.PI * 2);
    // no climbable tree by a containment line (the biome's noClimbable band) or within 14 m of a seal
    // no climbable tree by a containment line (the biome's noClimbable band), within 20 m of a seal, or within 18 m of an
    // arena pad (its perch would be a reachable top over the arena: plan §11.2a)
    const nearArena = ASCENT.stops.some((st) => st.kind === 'arena' && st.pad && x > st.pad.x0 - 18 && x < st.pad.x1 + 18 && z > st.pad.z0 - 18 && z < st.pad.z1 + 18);
    if (trunkClimbable(kind, Math.round(scale * 1000) / 1000) && (bm.noClimbable || nearArena || SEAL_SPOTS.some((q) => Math.hypot(q.x - x, q.z - z) < 20))) return;
    tree(b, kind, x, z, scale, yaw);
  });
  // understory: ferns and shrubs between the trees; tufts of grass on the corridor's aprons
  jitterGrid(rectXZ(B.x0 + 4, B.z0 + 4, B.x1 - 4, B.z1 - 4), 7, rng, (x, z) => {
    if (inCorridor(x, z, 5) || rd(x, z) < 7 || inPond(x, z, 1) || b.hf.slopeDeg(x, z) > 42) return;
    if (nearSolid(b, x, z, 0.6)) return;
    b.decorAt('grass', x, z, { scale: rng.range(0.8, 1.4), yaw: rng.range(0, Math.PI * 2), tag: rng.next() < 0.55 ? 'fern' : 'shrub' });
  });
  jitterGrid(rectXZ(B.x0 + 4, B.z0 + 4, B.x1 - 4, B.z1 - 4), 4, rng, (x, z) => {
    if (!inCorridor(x, z, 3.5) || inCorridor(x, z, 0.6) || rd(x, z) < 6.5 || inPond(x, z, 0.5) || b.hf.slopeDeg(x, z) > 30) return;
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
    if (inCorridor(x, z, 0.6) || nearSolid(b, x, z, 0.6)) continue;
    b.decorAt('reeds', x, z, { scale: rng.range(0.8, 1.2), yaw: a });
  }
  jitterGrid(rectXZ(B.x0 + 4, B.z0 + 4, B.x1 - 4, B.z1 - 4), 4, rng, (x, z) => {
    const d = rd(x, z);
    if (d < 5.5 || d > 7.5 || inCorridor(x, z, 0.6) || inPond(x, z, 0) || nearSolid(b, x, z, 0.6)) return;
    b.decorAt('reeds', x, z, { scale: rng.range(0.8, 1.2), yaw: rng.range(0, Math.PI * 2) });
  });
}

/**
 * Thicket zones over the spawn grove: 4 m cells holding ≥ 2 canes, and the cells the grove's paths run through between
 * canes (≥ 2 canes within 3 m: the footpath is concealed too — only the clearings stay open), merged along rows.
 */
function groveThickets(b: LevelBuilder, g: BambooGrove): void {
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
      const onPath = g.paths.some((p) => p.some((q, k) => k > 0 && segRectDist(p[k - 1][0], p[k - 1][1], q[0], q[1], r) === 0)) && canes.some((c) => Math.hypot(c.x - x - 2, c.z - z - 2) <= 4);
      if ((n < 2 && !onPath) || inClearing(x + 2, z + 2)) continue;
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
export function buildAscent(seed = 1, opts: AscentOptions = {}): Level {
  const rng = new Rng(seed * 7919 + 13);
  const tc = newComposer();
  const B = ASCENT.bounds;
  const bounds = box3(B.x0, -40, B.z0, B.x1, 160, B.z1);
  // THE RELIEF (terrain coder, src/world/relief.ts): shelves, sheer bands between them, cuts, path floors, pads
  const info = ascentRelief(tc, ASCENT, new Rng(seed * 2654435 + 101));
  RELIEF.set(tc, info);
  const hook = opts.landforms === undefined ? ascentLandforms(info) : opts.landforms;
  const { points: rp } = layoutRiver(ASCENT);
  const riverRec = { points: rp.map((q) => ({ x: q.x, y: q.z })), widths: rp.map(() => ASCENT.river.width), surfaceY: rp.map((q) => q.y), flow: 1.4 };
  const ctx: LandformCtx | null = hook ? { rng: new Rng(seed * 104729 + 9), sites: ascentSites(), river: riverRec, bounds } : null;
  if (hook?.shapeTerrain && ctx) hook.shapeTerrain(tc, ctx);
  // THE SEALS: where each arena's exit path first climbs out of its shelf (the terrain coder's step crossings)
  const sealList = sealBoxes(ASCENT, info);
  SEAL_SPOTS.length = 0;
  for (const q of sealList) SEAL_SPOTS.push({ x: q.at.x, z: q.at.z });
  for (const q of sealList) {
    const sa = { x: q.at.x, z: q.at.z };
    const onStairs = ASCENT.paths.some((p) => p.stairs && p.points.some((q, k) => k > 0 && Math.hypot(...nearestOn(p.points[k - 1], q, sa.x, sa.z)) < 0.5));
    if (!onStairs) tc.pad(rectXZ(sa.x - 1.6, sa.z - 1.6, sa.x + 1.6, sa.z + 1.6), Math.round(tc.sample(sa.x, sa.z) * 100) / 100, 1.5);
  }
  // small flats under every ground post, patrol end and checkpoint (bodies stand level; ≤ 0.3 m steps on the ramps)
  for (const [x, z] of groundSpots()) tc.pad(rectXZ(x - 2, z - 2, x + 2, z + 2), Math.round(tc.sample(x, z) * 100) / 100, 2);
  // a level landing where a plain (not stair) exit path crosses its shelf step: the seal's threshold
  // the water (terrain coder): the river with its falls as steps, the mirror pond (a ring round the island); the
  // Empress's reflecting channel (mine: still, ankle deep — fire does not burn on it)
  const water = ascentWater(tc, ASCENT, info);
  const channel = ascentRivers().channel;
  tc.carveRiver(channel, { depths: channel.points.map(() => CHANNEL.depth), bankSlope: 1, bankReach: 0.2 });
  // the lesson's shallow stream across the grove path (still, 0.45 m: wet feet, never a hazard)
  const streamY = r3(Math.min(...[STREAM.x0, (STREAM.x0 + STREAM.x1) / 2, STREAM.x1].map((x) => tc.sample(x, STREAM.z))) - 0.1);
  const stream: River = {
    points: [STREAM.x0, (STREAM.x0 + STREAM.x1) / 2, STREAM.x1].map((x) => ({ x, y: STREAM.z })),
    widths: [STREAM.width, STREAM.width, STREAM.width],
    surfaceY: [streamY, streamY, streamY],
    flow: 0,
  };
  tc.carveRiver(stream, { depths: stream.points.map(() => STREAM.depth), bankSlope: 1, bankReach: 0.3 });
  const b = new LevelBuilder(ASCENT_NAME, tc.toData());
  for (const r of [water.river, water.pond, channel, stream]) b.river(r);
  // the relief's own solids: the rock walls lining the cuts (kick faces), rocks at the falls' lips and on the shore
  ascentReliefSolids(b, info, water, new Rng(seed * 31 + 7), ascentSites());
  // --- the path: stairs, torii, the alley, the ravine, the pond crossing
  TORII_PLACED.length = 0;
  for (const p of ASCENT.paths) stairs(b, p, 1100);
  shrineAlley(b, info);
  pondCrossing(b);
  // --- the arenas (Fort records, bosses), the path's torii (clear of the arenas'), the great trees, the camp
  // each seal fills its cut to the rim (its top is the rim, not a landing below it: plan §11.2a)
  const seals: Record<string, Box3 | null> = {};
  for (const q of sealList) {
    const bx = q.box;
    let rim = bx.max.y;
    const wide = bx.max.x - bx.min.x >= bx.max.z - bx.min.z;
    for (let t = 0; t <= 1.0001; t += 0.1)
      for (const off of [-1.5, -0.75, 0.75, 1.5]) {
        const x = wide ? bx.min.x + (bx.max.x - bx.min.x) * t : (bx.min.x + bx.max.x) / 2 + off;
        const z = wide ? (bx.min.z + bx.max.z) / 2 + off : bx.min.z + (bx.max.z - bx.min.z) * t;
        rim = Math.max(rim, b.th(x, z));
      }
    seals[q.arena] = box3(bx.min.x, bx.min.y, bx.min.z, bx.max.x, r3(rim), bx.max.z);
  }
  const forts = buildArenas(b, seals);
  toriiAlong(b);
  greatTree(b, GREAT_TREES.sakura.x, GREAT_TREES.sakura.z, GREAT_TREES.sakura.scale, 4.2);
  greatTree(b, GREAT_TREES.island.x, GREAT_TREES.island.z, GREAT_TREES.island.scale, 0);
  b.decorAt('campfire', CAMP_FIRE.x, CAMP_FIRE.z, { scale: 1 });
  b.grass(rectXZ(31, -199.5, 39.5, -194.6), 1.2, 'camp');
  // the bridge archer's watch platform beside the thousand gates, a covered spot for the terrace archers' alley
  platform(b, 17.8, 70.6, 1.1, 3.2, 1103);
  // the temple gate archer's platform on the plaza's east side, facing the vine across the plaza (deck 3.2 m: a jump
  // and a ledge grab from behind reaches him)
  platform(b, 50.8, 213, 1.1, 3.2, 1104);
  // --- the platforming LINES (lessons, openers, flanks, shortcuts, caches, entries) before the foliage keeps off them
  const sk = GREAT_TREES.sakura;
  const trunk = b.solids.find((sd) => sd.tag === 'trunk' && sd.climbable && Math.hypot((sd.box.min.x + sd.box.max.x) / 2 - sk.x, (sd.box.min.z + sd.box.max.z) / 2 - sk.z) < 0.1);
  const branch = b.solids.find((sd) => sd.tag === 'branch' && Math.abs((sd.box.min.x + sd.box.max.x) / 2 - sk.x) < 0.1);
  buildLines(b, trunk && branch ? { trunk, branch } : null);
  // --- enemies, the start, checkpoints
  b.nextNinjaId(100);
  placeEnemies(b);
  const first = path('grove').points;
  b.playerStart(first[0][0], first[0][2], yawTo(first[1][0] - first[0][0], first[1][2] - first[0][2]));
  for (const [x, z] of ASCENT_CHECKPOINTS) b.checkpoint(x, z);
  // --- the spawn grove (bamboo, the grove path carved through it, the spawn clearing)
  const grove = bambooGrove(
    b,
    { ...SPAWN_GROVE, paths: [first.map(([x, , z]) => [x, z] as [number, number])], pathWidth: 2.4, clearings: [{ x: first[0][0], z: first[0][2], r: 3 }, { ...LESSON_CLEARING }] },
    rng,
    (x, z, R) => {
      const A = stop('spawn').annex![0];
      return x >= A.x0 + R + 0.5 && x <= A.x1 - R - 0.5 && z >= A.z0 + R + 0.5 && z <= A.z1 - R - 0.5 && b.hf.slopeDeg(x, z) <= 30 && !nearSolid(b, x, z, R + 0.6);
    },
    30000,
  );
  groveThickets(b, grove);
  foliage(b, rng, tc.riverDist, tc.cols, ascentBiome(b.terrain, info), { ...info, keepOut: [...info.keepOut, ...lineKeepOut()] });
  // --- the landform pass places its rocks now: every structure and trunk is in place
  const hookSolids: number[] = [];
  if (hook?.placeRocks && ctx) {
    const n0 = b.solids.length;
    hook.placeRocks(b, ctx);
    for (const sd of b.solids.slice(n0)) hookSolids.push(sd.id);
  }
  // --- hazards: the flowing river (not the pond, not the court's channel), a kill volume under everything
  // (merged: a few large boxes, each ceiling between the wading line and the deep bodies' feet — ascent/hazards.ts)
  for (const box of mergedDeepWater([water.river], [water.pond, channel, stream], b.hf, bounds).boxes) b.zone('deepWater', box, 'river');
  b.zone('killVolume', box3(B.x0 - 10, -90, B.z0 - 10, B.x1 + 10, -30, B.z1 + 10), 'below-world');
  const backdrop: Backdrop = { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: -0.2, y: 0.38, z: 0.9 }, fog: 0.0035, seed };
  const level = b.build(bounds, backdrop);
  GROVES.set(level, [grove]);
  RELIEF_OF.set(level, info);
  attachLines(level);
  keepArenas(level, ARENAS.map((a) => ({ ...a })));
  if (hook) HOOK_SOLIDS.set(level, hookSolids);
  void forts;
  void BOSS_IDS;
  return level;
}

/** Spawns of a class (by the planned class string). */
export const spawnsOfClass = (level: Level, cls: string): EnemySpawn[] => level.spawns.enemies.filter((e) => (e as unknown as { class?: string }).class === cls);
