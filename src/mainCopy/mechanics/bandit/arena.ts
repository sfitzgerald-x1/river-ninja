// The toll camp: a self-contained 30 × 30 m palisaded bandit camp level (POC page + tests). Pure Level data.
//   courtyard x/z −14.7 … 14.7 (palisade 0.6 m thick, 3.2 m tall, wood, climbable), the gate in the south wall
//   (x −2.5 … 2.5, Fort.gate), crate stacks off two clear 16 m lanes that end in the palisade:
//     LANE E: z = 2, from x = −2 east to the east palisade (x 14.7)      — bait a charge into the wall
//     LANE N: x = −6, from z = −2 north to the north palisade (z 14.7)
//   a cook fire at (−2, −6) with four sitting bandits around it (scene 1), a watch platform (a 3 m stack mid-yard, ≥ 12 m from the wall),
//   Fort.entrances: the gate + three wall-top stretches (W, E, N) where henchmen vault in.
import type { Decor, EnemySpawn, Fort, Level, Solid, Zone } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';

export const CAMP = {
  half: 15, // outer half-size of the palisade
  wall: 0.6,
  wallH: 3.2,
  inner: 14.4, // courtyard half-size (inside the walls)
  gateHalf: 2.5,
  fire: { x: -2, y: 0, z: -6 } as Vec3,
  kingPos: { x: 4, y: 0, z: 6 } as Vec3,
  kingYaw: Math.PI,
  playerStart: { x: 0, y: 0, z: -24 } as Vec3,
  laneE: { from: { x: -2, y: 0, z: 2 } as Vec3, to: { x: 14.4, y: 0, z: 2 } as Vec3 },
  laneN: { from: { x: -6, y: 0, z: -2 } as Vec3, to: { x: -6, y: 0, z: 14.4 } as Vec3 },
  fortId: 31,
  kingId: 900,
  groupId: 31,
} as const;

/** The camp's solids (palisade + crate stacks + watch platform). Ids are allocated per call: identical calls, identical ids. */
/**
 * The watch platform (a perch: 3 m deck, 2.4 × 2.4 m — room for the King to leap onto it). Every point of it is ≥ 12 m
 * inside the palisade's inner face.
 */
export const PLATFORM = { min: { x: 0, z: -2.4 }, max: { x: 2.4, z: 0 }, top: 3.0 } as const;

export function campSolids(): Solid[] {
  let ids = 31_000;
  const S = (b: Box3, material: Solid['material'], tag: string, extra: Partial<Solid> = {}): Solid => ({ id: ids++, box: b, material, tag, group: CAMP.fortId, ...extra });
  const { half: h, wall: t, wallH: wh, gateHalf: g } = CAMP;
  const out: Solid[] = [
    // palisade: south (split by the gate), north, west, east
    S(box3(-h, 0, -h, -g, wh, -h + t), 'wood', 'palisade', { climbable: true }),
    S(box3(g, 0, -h, h, wh, -h + t), 'wood', 'palisade', { climbable: true }),
    S(box3(-h, 0, h - t, h, wh, h), 'wood', 'palisade', { climbable: true }),
    S(box3(-h, 0, -h, -h + t, wh, h), 'wood', 'palisade', { climbable: true }),
    S(box3(h - t, 0, -h, h, wh, h), 'wood', 'palisade', { climbable: true }),
    // gate posts' lintel (the gate opening is 4 m tall under it)
    S(box3(-g, 4, -h, g, 4.6, -h + t), 'wood', 'gate'),
    // crate stacks (kept off both lanes: lane E band z 0.2 … 3.8, lane N band x −7.8 … −4.2)
    S(box3(-12, 0, -11, -10, 2.2, -9), 'wood', 'crate'),
    S(box3(-11.5, 2.2, -10.5, -10.5, 3.2, -9.5), 'wood', 'crate'),
    S(box3(6, 0, -9, 8.5, 1.6, -7), 'wood', 'crate'),
    S(box3(2, 0, 9, 3.6, 1.2, 10.6), 'wood', 'crate'),
    S(box3(-14.4, 0, 6, -12, 2.0, 8), 'wood', 'crate'), // flush with the west palisade (no nook)
    S(box3(8.5, 0, -2.5, 10.5, 1.8, -0.8), 'wood', 'crate'), // beside lane E (south side)
    // watch platform: a 3 m climbable stack — a perch — in the MIDDLE of the yard, its deck set back ≥ 12 m from the
    // palisade's inner face on every side (so no jump, wall run or blow launched from the deck reaches the camp wall —
    // measured by the deck-launch search in review5.test.ts); south of lane E, east of the gate path. (The fixture's
    // 3.2 m palisade itself stays climbable from the yard: forts are scalable.)
    S(box3(PLATFORM.min.x, 0, PLATFORM.min.z, PLATFORM.max.x, PLATFORM.top, PLATFORM.max.z), 'wood', 'platform', { climbable: true }),
  ];
  return out;
}

export function campFort(): Fort {
  const { half: h, wall: t, wallH: wh, gateHalf: g, inner: i } = CAMP;
  return {
    id: CAMP.fortId,
    name: 'The Toll Camp',
    bounds: box3(-h, 0, -h, h, wh + 2, h),
    courtyard: box3(-i, 0, -i, i, wh + 6, i),
    entrances: [
      box3(-g, 0, -h, g, 4, -h + t), // the gate
      box3(-h, wh, -4, -h + t, wh + 2, 4), // west wall top
      box3(h - t, wh, -8, h, wh + 2, -4), // east wall top (south of lane E)
      box3(2, wh, h - t, 8, wh + 2, h), // north wall top
    ],
    bossSpawnId: CAMP.kingId,
    gate: box3(-g, 0, -h, g, 4, -h + t),
    shrine: { x: 0, y: 0, z: 10 },
  };
}

export interface CampOptions {
  /** Ground outside the palisade too (default flat everywhere). */
  height?: (x: number, z: number) => number;
  extraSolids?: Solid[];
  zones?: Zone[];
  enemies?: EnemySpawn[];
}

/** Four bandits sitting round the cook fire, facing it. */
export function campfireBandits(groupId = 32, firstId = 600): EnemySpawn[] {
  const f = CAMP.fire;
  const out: EnemySpawn[] = [];
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4;
    const pos = { x: f.x + Math.sin(a) * 1.9, y: 0, z: f.z + Math.cos(a) * 1.9 };
    out.push({ id: firstId + k, kind: 'ninja', class: 'bandit', pos, yaw: a + Math.PI, groupId, rest: 'sit' });
  }
  return out;
}

export const kingSpawn = (): EnemySpawn => ({ id: CAMP.kingId, kind: 'shogun', boss: 'banditKing', pos: { ...CAMP.kingPos }, yaw: CAMP.kingYaw, groupId: CAMP.groupId, fortId: CAMP.fortId });

/** The camp level (x/z −60 … 60). */
export function campLevel(opts: CampOptions = {}): Level {
  const decor: Decor[] = [
    { id: 1, kind: 'campfire', pos: { ...CAMP.fire }, yaw: 0, scale: 1, seed: 3 },
    { id: 2, kind: 'banner', pos: { x: CAMP.gateHalf + 0.6, y: 0, z: -CAMP.half - 0.5 }, yaw: 0, scale: 1, seed: 4 },
    { id: 3, kind: 'banner', pos: { x: -CAMP.gateHalf - 0.6, y: 0, z: -CAMP.half - 0.5 }, yaw: 0, scale: 1, seed: 5 },
    { id: 4, kind: 'lantern', pos: { x: 6, y: 0, z: 12 }, yaw: 0, scale: 1, seed: 6 },
    { id: 5, kind: 'pine', pos: { x: -24, y: 0, z: -20 }, yaw: 0, scale: 1.2, seed: 7 },
    { id: 6, kind: 'pine', pos: { x: 22, y: 0, z: -26 }, yaw: 0, scale: 1.1, seed: 8 },
    { id: 7, kind: 'rock', pos: { x: -18, y: 0, z: 22 }, yaw: 0, scale: 1.4, seed: 9 },
  ];
  const fort = campFort();
  return {
    name: 'the toll camp',
    bounds: box3(-60, -30, -60, 60, 60, 60),
    terrain: terrainFromFn(-60, -60, 1, 121, 121, opts.height ?? (() => 0)),
    solids: [...campSolids(), ...(opts.extraSolids ?? [])],
    zones: [{ id: 1, kind: 'fortInterior', box: fort.courtyard, tag: 'camp' }, ...(opts.zones ?? [])],
    rivers: [],
    decor,
    spawns: { player: { ...CAMP.playerStart }, playerYaw: 0, enemies: opts.enemies ?? [] },
    forts: [fort],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0.4, y: 0.8, z: 0.3 }, fog: 0.006, seed: 31 },
  };
}
