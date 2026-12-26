// THE WOODS ABOVE THE SWITCHBACKS AND ALONG THE SWITCHBACK PATH TO THE BROKEN BRIDGE (leg 3, before the Hollow Ronin's cemetery):
// 1. A dense wood across the high snow plateau (`LEG3_SLOT.rim.block`, `LEG3_SLOT.rim.river`, and the narrow SW lip above
//    `LEG3_SLOT.lesson`) — predominantly fiery autumn maples across the near/middle plateau, cooling into darker pines right
//    beside the cemetery. Tagged `'plateau-wood'` (decor-only, 0 solids on unreachable rims y >= 61.5) so these high trees
//    skip shadow-casting and leave the waystation yard's golden sun patches intact (Woods 9f086f18).
// 2. A framing tree line along the last switchback (`switchback-3`) toward the broken bridge, plus natural groups and gaps of
//    autumn maples along the lower switchback bends (`switchback-1`, `hairpin-1`, `switchback-2`, `hairpin-2`) and the slopes
//    between the bends so the hillside reads as one continuous autumn wood while keeping every bend's road wide open and clear.
//    Every reachable trunk has a real cylindrical non-climbable solid (`shape: 'cylinder', climbable: false, slideTop: true`)
//    matching its drawn `gates-wood` trunk; total map solids stay <= 6,800.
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
  /** Negative solid & decor ID block for reachable path tree trunks (watchV2Woods uses -4500..-4899, others to -4907). */
  firstId: -5000,
  lastId: -5059,
  /** High unreachable plateau areas (decor-only, tag 'plateau-wood': no shadow cast down onto the waystation). */
  plateau: {
    block: { x0: 18.2, z0: 434.2, x1: 75.8, z1: 469.5 } as Rect,
    river: { x0: 65.8, z0: 469.5, x1: 76.2, z1: 534.0 } as Rect,
    minY: 61.5,
    maxSlope: 50,
    cell: 0.9,
    space: 2.95,
    /** Predominantly fiery autumn maples across z 434..456; pines transition in along z 456..470 beside the cemetery. */
    mapleZ0: 454,
    mapleZ1: 464,
    southMapleScale: [1.08, 1.35] as const,
    mapleScale: [1.32, 1.7] as const,
    pineScale: [1.28, 1.7] as const,
    most: 210,
  },
  /** Explicit maples closing the narrow south-west lip above LEG3_SLOT.lesson (x 22..32, z 436..439). */
  swLip: [
    { x: 22.8, z: 437.2, scale: 1.24, yaw: 0.4, seed: 41011 },
    { x: 25.4, z: 437.6, scale: 1.28, yaw: 1.9, seed: 41023 },
    { x: 28.0, z: 437.8, scale: 1.26, yaw: 3.3, seed: 41037 },
    { x: 30.6, z: 437.4, scale: 1.22, yaw: 4.8, seed: 41051 },
    { x: 32.8, z: 436.6, scale: 1.25, yaw: 5.7, seed: 41069 },
  ] as readonly { x: number; z: number; scale: number; yaw: number; seed: number }[],
  /** Walkable path tree line along switchback-3 (60,426 -> 25,427.1), staying >= 10 m clear of the bridge entry deck. */
  path: {
    area: { x0: 24.5, z0: 421.5, x1: 62.5, z1: 432.5 } as Rect,
    line: [
      { x: 60, z: 426 },
      { x: 36, z: 427 },
      { x: 18, z: 427.2 },
    ] as readonly P2[],
    minDist: 2.55,
    maxDist: 4.5,
    space: 5.4,
    oldTree: 3.2,
    solid: 1.1,
    shrine: 4.0,
    post: 2.2,
    maxSlope: 38,
    minY: 49.0,
    maxY: 53.5,
    keepOuts: [
      { x0: 20.5, z0: 430.0, x1: 35.5, z1: 438.0 }, // LEG3_SLOT.lesson
      { x0: 4.0, z0: 420.0, x1: 24.5, z1: 438.0 },  // 10 m clear sightline to broken bridge entry deck
    ] as readonly Rect[],
    most: 18,
    mapleScale: [1.18, 1.42] as const,
    pineScale: [1.15, 1.38] as const,
  },
  /** Lower switchback bends (waystation exit -> switchback-1 -> hairpin-1 -> switchback-2 -> hairpin-2) & slopes between bends. */
  lower: {
    area: { x0: 3.0, z0: 392.0, x1: 72.5, z1: 423.5 } as Rect,
    /** All lower road segments (path centerline stays wide open: >= 2.55 m clearance to every trunk). */
    lines: [
      [{ x: 54, z: 382 }, { x: 58, z: 392 }, { x: 60, z: 400 }, { x: 36, z: 401 }, { x: 14, z: 402 }],
      [{ x: 14, z: 402 }, { x: 7, z: 404.5 }, { x: 5, z: 408 }, { x: 8, z: 411.5 }, { x: 14, z: 413 }],
      [{ x: 14, z: 413 }, { x: 36, z: 414 }, { x: 60, z: 415 }],
      [{ x: 60, z: 415 }, { x: 67, z: 417.5 }, { x: 69, z: 421 }, { x: 66, z: 424.5 }, { x: 60, z: 426 }],
      [{ x: 74.2, z: 416.5 }, { x: 71.2, z: 422.6 }, { x: 66.9, z: 425.0 }, { x: 60, z: 426 }], // gates-fork-top
    ] as readonly (readonly P2[])[],
    /** Organic cluster centres along the lower bends and slopes (groups & sunny gaps, not a uniform street). */
    clusters: [
      { x: 58, z: 396.5, r: 6.5 },
      { x: 30, z: 397, r: 6.5 },
      { x: 17, z: 398, r: 6.0 },
      { x: 19, z: 407, r: 6.5 },
      { x: 38, z: 407.5, r: 7.5 },
      { x: 58.5, z: 408, r: 6.5 },
      { x: 12, z: 417.5, r: 6.0 },
      { x: 29, z: 419, r: 6.5 },
      { x: 56, z: 419.5, r: 7.0 },
      { x: 65, z: 412, r: 5.5 },
    ] as readonly { x: number; z: number; r: number }[],
    /** Keep squad K3's fight ground around (36, 414.1) completely clear of solid trunks. */
    k3KeepOut: { x0: 27.5, z0: 406.0, x1: 44.5, z1: 422.5 } as Rect,
    /** No trunk here: it stood right in the line from the road to the sentry at the first switchback (2107), who is to be seen 20 to 40 m before him. */
    sentryView: { x0: 5.2, z0: 401.0, x1: 6.7, z1: 402.5 } as Rect,
    roadClear: 2.55,
    space: 3.5,
    oldTree: 2.8,
    solid: 1.0,
    post: 3.0,
    shrine: 4.0,
    /** Trunks on gentle ground (<= reachableSlope) get real cylindrical solids; steeper slope risers between bends are decor-only. */
    reachableSlope: 34,
    maxSlope: 56,
    minY: 42.5,
    maxY: 51.8,
    /** Solid budget cap for lower reachable trunks (leaves total map solids <= 6,796 <= 6,800). */
    mostSolids: 36,
    mostSlope: 28,
    mapleScale: [1.02, 1.32] as const,
  },
  /** Old dark stone lanterns framing the upper approach and two at the lower switchback bends (decor-only). */
  lanterns: [
    { x: 52.5, z: 423.8, yaw: 0.25 },
    { x: 38.0, z: 429.4, yaw: -2.85 },
    { x: 25.0, z: 424.5, yaw: 0.55 },
    { x: 18.2, z: 424.2, yaw: 0.95 },
    { x: 11.2, z: 429.6, yaw: 1.45 },
    { x: 56.5, z: 397.2, yaw: -0.6 },
    { x: 16.5, z: 410.4, yaw: 1.2 },
  ] as readonly { x: number; z: number; yaw: number }[],
};

/** Sun corridor from the waystation yard (47.5, 384) along sunDir (-0.2, 0.38, 0.9) so golden sun patches still reach the yard. */
const inWaystationSun = (x: number, z: number) => {
  if (z < 391 || z > 432) return false;
  const cx = 47.5 - 0.222 * (z - 384);
  return Math.abs(x - cx) < 7.2;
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
const linesD = (lines: readonly (readonly P2[])[], x: number, z: number) => {
  let best = Infinity;
  for (const l of lines) best = Math.min(best, lineD(l, x, z));
  return best;
};
/** Pick a maple seed whose cultivar hash draws fiery autumn foliage while preserving trunk variant thickness. */
function mapleSeed(seed: number): number {
  const trunk = trunkVariantIndex(seed);
  let s = seed;
  while (((Math.imul(s ^ (s >>> 16), 0x45d9f3b) >>> 0) >>> 7) % 6 >= 2 || trunkVariantIndex(s) !== trunk) s++;
  return s;
}

export const roninWayWoodsAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  if (!RONIN_WAY_WOODS_ON.on || !stretch) return;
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

  // --- 1. DENSE PLATEAU WOOD (unreachable high rims: decor-only, tag 'plateau-wood' -> no shadow onto waystation) ---
  const P = W.plateau;
  const existingPlateauTrees: P2[] = level.decor
    .filter((d) => (d.kind === 'maple' || d.kind === 'pine') && d.tag !== 'shrub' && d.pos.z >= 430 && d.pos.z <= 538)
    .map((d) => ({ x: d.pos.x, z: d.pos.z }));
  const placedPlateau: P2[] = [];

  const plateauAreas: readonly Rect[] = [P.block, P.river];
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
      tag: 'plateau-wood',
    });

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

  // Close the narrow south-west plateau lip above LEG3_SLOT.lesson (x 22..32, z 436..439)
  for (const m of W.swLip) {
    const y = hf.height(m.x, m.z);
    if (y < P.minY - 3) continue;
    placedPlateau.push({ x: m.x, z: m.z });
    level.decor.push({
      id: allocDecorId(),
      leg: W.leg,
      kind: 'maple',
      pos: { x: m.x, y, z: m.z },
      yaw: m.yaw,
      scale: m.scale,
      seed: mapleSeed(m.seed),
      tag: 'plateau-wood',
    });
  }

  // --- Shared context for switchback-3 and lower switchback bends ---
  const nonTrunkSolids = level.solids.filter((s) => s.tag !== 'trunk' && s.box.max.z >= 386 && s.box.min.z <= 445);
  const existingTrees: P2[] = level.decor
    .filter((d) => (d.kind === 'maple' || d.kind === 'pine') && d.tag !== 'shrub' && d.pos.z >= 386 && d.pos.z <= 440)
    .map((d) => ({ x: d.pos.x, z: d.pos.z }));
  const shrines = level.checkpoints.filter((c) => c.pos.z >= 380 && c.pos.z <= 490).map((c) => c.pos);
  const posts = level.spawns.enemies.filter((e) => e.pos.z >= 380 && e.pos.z <= 490).map((e) => e.pos);
  const allPlacedTrunks: { x: number; z: number; r: number }[] = [];
  let nextSolidId = W.firstId;

  const allocSolidId = () => {
    while (solidIds.has(nextSolidId) || decorIds.has(nextSolidId)) nextSolidId--;
    if (nextSolidId < W.lastId) return null;
    const id = nextSolidId--;
    solidIds.add(id);
    decorIds.add(id);
    return id;
  };

  // --- 2. TREE LINE ALONG SWITCHBACK-3 (real cylindrical non-climbable trunk solids matching drawn bark) ---
  const R = W.path;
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

  let placedUpper = 0;
  for (const pt of pathSpots) {
    if (placedUpper >= R.most) break;
    const { x, z } = pt;
    if (R.keepOuts.some((k) => inRect(k, x, z)) || inWaystationSun(x, z)) continue;
    const y = hf.height(x, z);
    if (y < R.minY || y > R.maxY || hf.slopeDeg(x, z) > R.maxSlope) continue;
    if (shrines.some((s) => Math.hypot(s.x - x, s.z - z) < R.shrine)) continue;
    if (posts.some((p) => Math.hypot(p.x - x, p.z - z) < R.post)) continue;
    if (W.lanterns.some((l) => Math.hypot(l.x - x, l.z - z) < 1.8)) continue;

    // All path-side trees in autumn (leg 3) are maples on every seed (autumnPathMaples.test.ts: no pine within 15 m of a path)
    const kind = 'maple' as const;
    const rawSeed = Math.floor(rng.next() * 1_000_000);
    const seed = mapleSeed(rawSeed);
    const [sLo, sHi] = R.mapleScale;
    const scale = sLo + rng.next() * (sHi - sLo);
    const r = trunkBaseRadius(kind, scale, seed);
    if (r === null) continue;

    if (existingTrees.some((o) => Math.hypot(o.x - x, o.z - z) < R.oldTree)) continue;
    if (allPlacedTrunks.some((o) => Math.hypot(o.x - x, o.z - z) < Math.max(R.space, o.r + r + TREE.minGap))) continue;

    const hitsSolid = nonTrunkSolids.some(({ box: b }) => {
      const dx = Math.max(b.min.x - x, 0, x - b.max.x);
      const dz = Math.max(b.min.z - z, 0, z - b.max.z);
      return Math.hypot(dx, dz) < r + R.solid;
    });
    if (hitsSolid) continue;

    const gh = ph.groundHeight(x, z, y + 0.6);
    if (gh.solid && gh.solid.tag !== 'trunk') continue;

    const id = allocSolidId();
    if (id === null) break;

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
    allPlacedTrunks.push({ x, z, r });
    placedUpper++;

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

  // --- 3. LOWER SWITCHBACK BENDS & SLOPES BETWEEN BENDS (groups & gaps, reachable trunks solid) ---
  const LO = W.lower;
  const lowerSpots: P2[] = [];
  for (let x = LO.area.x0; x <= LO.area.x1; x += 1.0) {
    for (let z = LO.area.z0; z <= LO.area.z1; z += 1.0) {
      const jx = x + (rng.next() - 0.5) * 0.9;
      const jz = z + (rng.next() - 0.5) * 0.9;
      // Bias into organic clusters with sunny gaps between them
      const inCluster = LO.clusters.some((c) => Math.hypot(c.x - jx, c.z - jz) <= c.r);
      if (!inCluster && rng.next() > 0.15) continue;
      if (linesD(LO.lines, jx, jz) >= LO.roadClear && lineD(R.line, jx, jz) >= LO.roadClear) {
        lowerSpots.push({ x: jx, z: jz });
      }
    }
  }
  for (let i = lowerSpots.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [lowerSpots[i], lowerSpots[j]] = [lowerSpots[j], lowerSpots[i]];
  }

  let lowerSolids = 0, lowerSlope = 0;
  const hiding = new Set<number>();
  for (const pt of lowerSpots) {
    if (lowerSolids >= LO.mostSolids && lowerSlope >= LO.mostSlope) break;
    const { x, z } = pt;
    if (inRect(LO.k3KeepOut, x, z) || inWaystationSun(x, z)) continue;
    const y = hf.height(x, z);
    const slope = hf.slopeDeg(x, z);
    if (y < LO.minY || y > LO.maxY || slope > LO.maxSlope) continue;
    if (shrines.some((s) => Math.hypot(s.x - x, s.z - z) < LO.shrine)) continue;
    if (posts.some((p) => Math.hypot(p.x - x, p.z - z) < LO.post)) continue;
    if (W.lanterns.some((l) => Math.hypot(l.x - x, l.z - z) < 1.8)) continue;

    const rawSeed = Math.floor(rng.next() * 1_000_000);
    const seed = mapleSeed(rawSeed);
    const [sLo, sHi] = LO.mapleScale;
    const scale = sLo + rng.next() * (sHi - sLo);
    const r = trunkBaseRadius('maple', scale, seed);
    if (r === null) continue;

    if (existingTrees.some((o) => Math.hypot(o.x - x, o.z - z) < LO.oldTree)) continue;
    if (allPlacedTrunks.some((o) => Math.hypot(o.x - x, o.z - z) < Math.max(LO.space, o.r + r + TREE.minGap))) continue;

    const hitsSolid = nonTrunkSolids.some(({ box: b }) => {
      const dx = Math.max(b.min.x - x, 0, x - b.max.x);
      const dz = Math.max(b.min.z - z, 0, z - b.max.z);
      return Math.hypot(dx, dz) < r + LO.solid;
    });
    if (hitsSolid) continue;

    const gh = ph.groundHeight(x, z, y + 0.6);
    if (gh.solid && gh.solid.tag !== 'trunk') continue;

    const reachable = slope <= LO.reachableSlope;
    if (reachable) {
      if (lowerSolids >= LO.mostSolids) continue;
      const id = allocSolidId();
      if (id === null) continue;
      level.solids.push({
        id,
        leg: W.leg,
        box: box3(x - r, y - 0.6, z - r, x + r, y + TRUNK_COLUMN_HEIGHT, z + r),
        material: 'wood',
        tag: 'trunk',
        shape: 'cylinder',
        climbable: false,
        slideTop: true,
      });
      level.decor.push({
        id,
        leg: W.leg,
        kind: 'maple',
        pos: { x, y, z },
        yaw: rng.next() * Math.PI * 2,
        scale,
        seed,
        tag: 'gates-wood',
      });
      if (inRect(LO.sentryView, x, z)) hiding.add(id);
      lowerSolids++;
    } else {
      if (lowerSlope >= LO.mostSlope) continue;
      level.decor.push({
        id: allocDecorId(),
        leg: W.leg,
        kind: 'maple',
        pos: { x, y, z },
        yaw: rng.next() * Math.PI * 2,
        scale,
        seed,
        tag: 'gates-wood',
      });
      lowerSlope++;
    }
    allPlacedTrunks.push({ x, z, r });

    // Undergrowth & fallen-leaf shrubs tucked beside lower trunks (clear of the road)
    for (let k = 0; k < 2; k++) {
      const ang = rng.next() * Math.PI * 2;
      const dist = r + 0.6 + rng.next() * 1.3;
      const ux = x + Math.cos(ang) * dist;
      const uz = z + Math.sin(ang) * dist;
      if (linesD(LO.lines, ux, uz) < 2.2 || lineD(R.line, ux, uz) < 2.2) continue;
      const uy = hf.height(ux, uz);
      if (uy < LO.minY || uy > LO.maxY || hf.slopeDeg(ux, uz) > 52) continue;
      const warm = rng.next() < 0.72;
      level.decor.push({
        id: allocDecorId(),
        leg: W.leg,
        kind: warm ? 'maple' : 'grass',
        pos: { x: ux, y: uy, z: uz },
        yaw: rng.next() * Math.PI * 2,
        scale: warm ? 0.45 + rng.next() * 0.35 : 0.75 + rng.next() * 0.4,
        seed: Math.floor(rng.next() * 1_000_000),
        tag: warm ? 'shrub' : 'sasa',
      });
    }
  }

  // (taken out only now, with every die cast: so no other tree of this wood moves for it)
  if (hiding.size) {
    level.solids = level.solids.filter((q) => !hiding.has(q.id));
    level.decor = level.decor.filter((d) => !hiding.has(d.id));
  }

  // --- 4. OLD DARK STONE LANTERNS ALONG THE SWITCHBACK APPROACH ---
  for (const l of W.lanterns) {
    const y = hf.height(l.x, l.z);
    if (y < LO.minY || y > R.maxY) continue;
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
