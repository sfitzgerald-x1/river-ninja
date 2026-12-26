// THE WOODS ABOVE THE SWITCHBACKS AND THE TREE LINE TO THE BROKEN BRIDGE (leg 3, before the Hollow Ronin's cemetery):
// 1. A dense wood across the high snow plateau (`LEG3_SLOT.rim.block`, `LEG3_SLOT.rim.river`, and the west rim edge) so that
//    from the waystation, thousand gates, river path, Watch top, and the air the cliff rises into one closed crown line —
//    predominantly fiery autumn maples across the near/middle plateau, cooling into darker pines right beside the cemetery.
//    These rims stand 12+ m above every reachable ground (`relief.ts:1724`), so their trees are decor-only (0 solids, 0 climb paths).
// 2. A framing tree line along the last switchback (`switchback-3`) toward the broken bridge, using the exact `gates-wood`
//    decor + cylindrical non-climbable trunk column (`shape: 'cylinder', climbable: false, slideTop: true`, `TRUNK_COLUMN_HEIGHT`)
//    so every drawn trunk and its solid match down to the roots with zero visible boxes. Spacing leaves golden sun stripes
//    across the path, and no tree or low crown stands within 10 m of the broken bridge entry deck so the gorge, posts, and
//    first wall stay open and readable from afar.
import type { Decor, Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { TREE } from '../metrics';
import { LEG3_SLOT } from '../relief';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius, trunkVariantIndex } from '../trunks';

export const RONIN_WAY_WOODS_ON = { on: true };

type Rect = { x0: number; z0: number; x1: number; z1: number };
type P2 = { x: number; z: number };

export const RONIN_WAY_WOODS = {
  leg: 3 as const,
  /** Negative solid & decor ID block for path tree trunks (watchV2Woods uses -4500..-4899, others to -4907). */
  firstId: -5000,
  lastId: -5059,
  /** High unreachable plateau areas (decor-only: y >= 61.5, >= 10.5 m above every walkable ground). */
  plateau: {
    block: { x0: 18.2, z0: 434.2, x1: 75.8, z1: 469.5 } as Rect,
    river: { x0: 65.8, z0: 469.5, x1: 76.2, z1: 534.0 } as Rect,
    west: { x0: -14.0, z0: 436.0, x1: 9.6, z1: 469.0 } as Rect,
    minY: 61.5,
    maxSlope: 50,
    cell: 0.9,
    space: 2.55,
    /** Predominantly fiery autumn maples across z 434..456; pines transition in along z 456..470 beside the cemetery. */
    mapleZ0: 454,
    mapleZ1: 464,
    /** Slightly lower on the south lip (z < 444) so the sun (north, +Z) still throws golden patches onto the waystation. */
    southMapleScale: [1.05, 1.32] as const,
    mapleScale: [1.28, 1.65] as const,
    pineScale: [1.25, 1.65] as const,
    most: 300,
  },
  /** Walkable path tree line along switchback-3 (60,426 -> 25,427.1), staying >= 10 m clear of the bridge entry deck at (14,428..434). */
  path: {
    area: { x0: 24.5, z0: 421.5, x1: 62.5, z1: 432.5 } as Rect,
    line: [
      { x: 60, z: 426 },
      { x: 36, z: 427 },
      { x: 18, z: 427.2 },
    ] as readonly P2[],
    minDist: 2.55,
    maxDist: 4.5,
    /** Wide staggered spacing (5.4 m) so golden sunlight stripes fall across the path while crowns arch overhead. */
    space: 5.4,
    oldTree: 3.2,
    solid: 1.1,
    shrine: 4.0,
    post: 2.2,
    maxSlope: 38,
    minY: 49.0,
    maxY: 53.5,
    /** Hard keep-outs: lesson slot and 10 m clear zone around the broken bridge entry deck. */
    keepOuts: [
      { x0: 20.5, z0: 430.0, x1: 35.5, z1: 438.0 }, // LEG3_SLOT.lesson
      { x0: 4.0, z0: 420.0, x1: 24.5, z1: 438.0 },  // 10 m clear sightline to broken bridge entry deck
    ] as readonly Rect[],
    most: 24,
    mapleScale: [1.18, 1.42] as const,
    pineScale: [1.15, 1.38] as const,
  },
  /** Old dark stone lanterns framing the approach toward the broken bridge (decor-only, clear of the run lines). */
  lanterns: [
    { x: 52.5, z: 423.8, yaw: 0.25 },
    { x: 38.0, z: 429.4, yaw: -2.85 },
    { x: 25.0, z: 424.5, yaw: 0.55 },
    { x: 18.2, z: 424.2, yaw: 0.95 },
    { x: 11.2, z: 429.6, yaw: 1.45 },
  ] as readonly { x: number; z: number; yaw: number }[],
};

const inRect = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
const segD = (p: P2, a: P2, b: P2) => {
  const ex = b.x - a.x, ez = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(a.x + ex * t - p.x, a.z + ez * t - p.z);
};
const lineD = (line: readonly P2[], x: number, z: number) => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) best = Math.min(best, segD({ x, z }, line[i - 1], line[i]));
  return best;
};
/** Pick a maple seed whose cultivar hash draws fiery autumn foliage while preserving trunk variant thickness. */
function mapleSeed(seed: number): number {
  const trunk = trunkVariantIndex(seed);
  let s = seed;
  while (((Math.imul(s ^ (s >>> 16), 0x45d9f3b) >>> 0) >>> 7) % 6 >= 2 || trunkVariantIndex(s) !== trunk) s++;
  return s;
}

export const roninWayWoodsAfterStretch: PostStretchJob = (level) => {
  const W = RONIN_WAY_WOODS;
  const hf = new Heightfield(level.terrain);
  const ph = new PhysicsWorld(level);
  const rng = new Rng(0x3f8a1c7d);

  const solidIds = new Set(level.solids.map((s) => s.id));
  const decorIds = new Set(level.decor.map((d) => d.id));
  let nextDecorId = Math.max(0, ...level.decor.map((d) => d.id)) + 1;
  const allocDecorId = () => {
    while (decorIds.has(nextDecorId)) nextDecorId++;
    decorIds.add(nextDecorId);
    return nextDecorId++;
  };

  // --- 1. DENSE PLATEAU WOOD (unreachable high rims: decor-only, 0 solids) ---
  const P = W.plateau;
  const existingPlateauTrees: P2[] = level.decor
    .filter((d) => (d.kind === 'maple' || d.kind === 'pine') && d.tag !== 'shrub' && d.pos.z >= 430 && d.pos.z <= 538)
    .map((d) => ({ x: d.pos.x, z: d.pos.z }));
  const placedPlateau: P2[] = [];

  const plateauAreas: readonly Rect[] = [P.block, P.river, P.west];
  const plateauSpots: { x: number; z: number; area: number }[] = [];
  for (let ai = 0; ai < plateauAreas.length; ai++) {
    const r = plateauAreas[ai];
    for (let x = r.x0; x <= r.x1; x += P.cell) {
      for (let z = r.z0; z <= r.z1; z += P.cell) {
        const jx = x + (rng.next() - 0.5) * P.cell * 0.9;
        const jz = z + (rng.next() - 0.5) * P.cell * 0.9;
        if (inRect(r, jx, jz)) plateauSpots.push({ x: jx, z: jz, area: ai });
      }
    }
  }
  for (let i = plateauSpots.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [plateauSpots[i], plateauSpots[j]] = [plateauSpots[j], plateauSpots[i]];
  }

  const S = LEG3_SLOT;
  for (const pt of plateauSpots) {
    if (placedPlateau.length >= P.most) break;
    const { x, z } = pt;
    if (Math.abs(x - S.x) < 4.5 && z <= S.far.lip + 1) continue;
    const y = hf.height(x, z);
    if (y < P.minY || hf.slopeDeg(x, z) > P.maxSlope) continue;
    let tooClose = false;
    for (const o of existingPlateauTrees) if (Math.hypot(o.x - x, o.z - z) < P.space * 0.85) { tooClose = true; break; }
    if (tooClose) continue;
    for (const o of placedPlateau) if (Math.hypot(o.x - x, o.z - z) < P.space) { tooClose = true; break; }
    if (tooClose) continue;

    // Fiery autumn maples across most of the plateau (z <= 456), cooling into darker pines only toward the cemetery
    const t = Math.max(0, Math.min(1, (z - P.mapleZ0) / (P.mapleZ1 - P.mapleZ0)));
    const isPine = pt.area === 1 || rng.next() < t * 0.9;
    const kind = isPine ? 'pine' : 'maple';
    const rawSeed = Math.floor(rng.next() * 1_000_000);
    const seed = kind === 'maple' ? mapleSeed(rawSeed) : rawSeed;
    const [sLo, sHi] = kind === 'maple' ? (z < 444 ? P.southMapleScale : P.mapleScale) : P.pineScale;
    const scale = sLo + rng.next() * (sHi - sLo);

    placedPlateau.push({ x, z });
    level.decor.push({
      id: allocDecorId(),
      leg: W.leg,
      kind,
      pos: { x, y, z },
      yaw: rng.next() * Math.PI * 2,
      scale,
      seed,
      tag: 'gates-wood',
    });

    // Undergrowth tucked around plateau trunks so no bare white snow shows from any angle
    if (rng.next() < 0.72) {
      const ux = x + (rng.next() - 0.5) * 2.2;
      const uz = z + (rng.next() - 0.5) * 2.2;
      const uy = hf.height(ux, uz);
      if (uy >= P.minY - 0.5 && hf.slopeDeg(ux, uz) <= P.maxSlope) {
        const southShrub = uz < P.mapleZ1 && rng.next() < 0.78;
        level.decor.push({
          id: allocDecorId(),
          leg: W.leg,
          kind: southShrub ? 'maple' : 'grass',
          pos: { x: ux, y: uy, z: uz },
          yaw: rng.next() * Math.PI * 2,
          scale: southShrub ? 0.55 + rng.next() * 0.35 : 0.85 + rng.next() * 0.45,
          seed: Math.floor(rng.next() * 1_000_000),
          tag: southShrub ? 'shrub' : 'sasa',
        });
      }
    }
  }

  // --- 2. TREE LINE ALONG SWITCHBACK-3 (real cylindrical non-climbable trunk solids matching drawn bark) ---
  const R = W.path;
  const existingSolids = level.solids.filter((s) => s.box.max.z >= 415 && s.box.min.z <= 445);
  const nonTrunkSolids = existingSolids.filter((s) => s.tag !== 'trunk');
  const existingPathTrees: P2[] = level.decor
    .filter((d) => (d.kind === 'maple' || d.kind === 'pine') && d.tag !== 'shrub' && d.pos.z >= 416 && d.pos.z <= 440)
    .map((d) => ({ x: d.pos.x, z: d.pos.z }));
  const shrines = level.checkpoints.filter((c) => c.pos.z >= 410 && c.pos.z <= 490).map((c) => c.pos);
  const posts = level.spawns.enemies.filter((e) => e.pos.z >= 410 && e.pos.z <= 490).map((e) => e.pos);

  const pathSpots: P2[] = [];
  for (let x = R.area.x0; x <= R.area.x1; x += 1.0) {
    for (let z = R.area.z0; z <= R.area.z1; z += 1.0) {
      const jx = x + (rng.next() - 0.5) * 0.8;
      const jz = z + (rng.next() - 0.5) * 0.8;
      const d = lineD(R.line, jx, jz);
      if (d >= R.minDist && d <= R.maxDist) pathSpots.push({ x: jx, z: jz });
    }
  }
  for (let i = pathSpots.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [pathSpots[i], pathSpots[j]] = [pathSpots[j], pathSpots[i]];
  }

  const placedPath: { x: number; z: number; r: number }[] = [];
  let nextSolidId = W.firstId;
  for (const pt of pathSpots) {
    if (placedPath.length >= R.most || nextSolidId < W.lastId) break;
    const { x, z } = pt;
    if (R.keepOuts.some((k) => inRect(k, x, z))) continue;
    const y = hf.height(x, z);
    if (y < R.minY || y > R.maxY || hf.slopeDeg(x, z) > R.maxSlope) continue;
    if (shrines.some((s) => Math.hypot(s.x - x, s.z - z) < R.shrine)) continue;
    if (posts.some((p) => Math.hypot(p.x - x, p.z - z) < R.post)) continue;
    if (W.lanterns.some((l) => Math.hypot(l.x - x, l.z - z) < 1.8)) continue;

    // Warm autumn maples along switchback-3, with an occasional pine only toward x < 30
    const kind = x < 30 && rng.next() < 0.3 ? 'pine' : 'maple';
    const rawSeed = Math.floor(rng.next() * 1_000_000);
    const seed = kind === 'maple' ? mapleSeed(rawSeed) : rawSeed;
    const [sLo, sHi] = kind === 'maple' ? R.mapleScale : R.pineScale;
    const scale = sLo + rng.next() * (sHi - sLo);
    const r = trunkBaseRadius(kind, scale, seed);
    if (r === null) continue;

    if (existingPathTrees.some((o) => Math.hypot(o.x - x, o.z - z) < R.oldTree)) continue;
    if (placedPath.some((o) => Math.hypot(o.x - x, o.z - z) < Math.max(R.space, o.r + r + TREE.minGap))) continue;

    const hitsSolid = nonTrunkSolids.some(({ box: b }) => {
      const dx = Math.max(b.min.x - x, 0, x - b.max.x);
      const dz = Math.max(b.min.z - z, 0, z - b.max.z);
      return Math.hypot(dx, dz) < r + R.solid;
    });
    if (hitsSolid) continue;

    const gh = ph.groundHeight(x, z, y + 0.6);
    if (gh.solid && gh.solid.tag !== 'trunk') continue;

    while (solidIds.has(nextSolidId) || decorIds.has(nextSolidId)) nextSolidId--;
    if (nextSolidId < W.lastId) break;
    const id = nextSolidId--;
    solidIds.add(id);
    decorIds.add(id);

    // Exact same trunk column recipe as watchV2Woods.ts & autumnPatches.ts (shape: 'cylinder', climbable: false, slideTop: true, tag: 'gates-wood' on decor)
    const trunkSolid: Solid = {
      id,
      leg: W.leg,
      box: box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r),
      material: 'wood',
      tag: 'trunk',
      shape: 'cylinder',
      climbable: false,
      slideTop: true,
    };
    const treeDecor: Decor = {
      id,
      leg: W.leg,
      kind,
      pos: { x, y, z },
      yaw: rng.next() * Math.PI * 2,
      scale,
      seed,
      tag: 'gates-wood',
    };
    level.solids.push(trunkSolid);
    level.decor.push(treeDecor);
    placedPath.push({ x, z, r });

    // Verge undergrowth & mossy root-rocks beside each path trunk
    const sideZ = z > 427 ? 1 : -1;
    const rx = x + (rng.next() - 0.5) * 1.1;
    const rz = z + sideZ * (r + 0.55 + rng.next() * 0.6);
    if (lineD(R.line, rx, rz) >= 2.25 && !R.keepOuts.some((k) => inRect(k, rx, rz))) {
      const ry = hf.height(rx, rz);
      if (ry >= R.minY && ry <= R.maxY && hf.slopeDeg(rx, rz) <= 40) {
        const warm = x > 28 && rng.next() < 0.7;
        level.decor.push({
          id: allocDecorId(),
          leg: W.leg,
          kind: warm ? 'maple' : 'grass',
          pos: { x: rx, y: ry, z: rz },
          yaw: rng.next() * Math.PI * 2,
          scale: warm ? 0.45 + rng.next() * 0.3 : 0.75 + rng.next() * 0.4,
          seed: Math.floor(rng.next() * 1_000_000),
          tag: warm ? 'shrub' : 'sasa',
        });
      }
    }
    if (rng.next() < 0.45) {
      const bx = x + (rng.next() - 0.5) * 1.3;
      const bz = z + sideZ * (r + 0.4 + rng.next() * 0.5);
      if (lineD(R.line, bx, bz) >= 2.35 && !R.keepOuts.some((k) => inRect(k, bx, bz))) {
        const by = hf.height(bx, bz);
        if (by >= R.minY && by <= R.maxY) {
          level.decor.push({
            id: allocDecorId(),
            leg: W.leg,
            kind: 'rock',
            pos: { x: bx, y: by - 0.14, z: bz },
            yaw: rng.next() * Math.PI * 2,
            scale: 0.45 + rng.next() * 0.35,
            seed: Math.floor(rng.next() * 1_000_000),
            tag: 'moss',
          });
        }
      }
    }
  }

  // --- 3. OLD DARK STONE LANTERNS ALONG THE APPROACH TO THE BROKEN BRIDGE ---
  for (const l of W.lanterns) {
    const y = hf.height(l.x, l.z);
    if (y < R.minY || y > R.maxY) continue;
    level.decor.push({
      id: allocDecorId(),
      leg: W.leg,
      kind: 'stoneLantern',
      pos: { x: l.x, y: y - 0.12, z: l.z },
      yaw: l.yaw,
      scale: 0.82,
      seed: Math.floor(rng.next() * 1_000_000),
      tag: 'forest-lantern-dark',
    });
  }
};
