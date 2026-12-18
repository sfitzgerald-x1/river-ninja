// The Dragon Empress's court for the POC and the tests: a 34 × 30 m flat court, six standable crimson pillars
// (2.5–4.5 m tall, ≥ 1.2 m wide, tagged 'crimson-pillar'), a 3 m-wide ankle-deep water channel across it (a `rivers`
// entry, so physics.waterAt works and fire never lights on it), low walls round it. Pure Level data (no three).
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';

/** Court floor rectangle (x0..x1, z0..z1) at y 0, centred on the origin. */
export const COURT = { x0: -17, z0: -15, x1: 17, z1: 15 } as const;
/** The water channel: along x at z = CHANNEL.z, CHANNEL.width wide, surface 0.15 m above the carved bed. */
export const CHANNEL = { z: 2, width: 3, depth: 0.2 } as const;
export const PILLAR_TAG = 'crimson-pillar';

export interface CourtOptions {
  /** Spawn the two heavy guards (groupId 7). Default true. */
  heavies?: boolean;
  /** Empress spawn id (default 700). */
  empressId?: number;
}

/** The court as a Level, with the Empress (and her heavies) as spawns, the player entering from the south. */
export function empressCourt(o: CourtOptions = {}): Level {
  const solids: Solid[] = [];
  let id = 8000;
  const S = (b: Box3, extra: Partial<Solid> = {}) => solids.push({ id: id++, box: b, material: 'stone', ...extra });
  // walls (1 m thick, 4 m tall) with a 4 m opening in the south wall
  S(box3(COURT.x0 - 1, 0, COURT.z1, COURT.x1 + 1, 4, COURT.z1 + 1), { tag: 'wall' });
  S(box3(COURT.x0 - 1, 0, COURT.z0 - 1, -2, 4, COURT.z0), { tag: 'wall' });
  S(box3(2, 0, COURT.z0 - 1, COURT.x1 + 1, 4, COURT.z0), { tag: 'wall' });
  S(box3(COURT.x0 - 1, 0, COURT.z0, COURT.x0, 4, COURT.z1), { tag: 'wall' });
  S(box3(COURT.x1, 0, COURT.z0, COURT.x1 + 1, 4, COURT.z1), { tag: 'wall' });
  // six pillars (standable tops), 1.4 m square, 2.5–4.5 m tall
  const pillars: [number, number, number][] = [
    [-11, -8, 2.5],
    [11, -8, 3.0],
    [-12, 9, 4.5],
    [12, 9, 3.5],
    [-4, 10, 3.0],
    [5, -9, 4.0],
  ];
  for (const [x, z, h] of pillars) S(box3(x - 0.7, 0, z - 0.7, x + 0.7, h, z + 0.7), { material: 'wood', tag: PILLAR_TAG, climbable: true });
  const terrain = terrainFromFn(-30, -30, 1, 61, 61, (_x, z) => {
    const d = Math.abs(z - CHANNEL.z);
    return d < CHANNEL.width / 2 + 0.5 ? -CHANNEL.depth * Math.min(1, (CHANNEL.width / 2 + 0.5 - d) / 0.5) : 0;
  });
  const enemies: EnemySpawn[] = [{ id: o.empressId ?? 700, kind: 'shogun', boss: 'dragonEmpress', pos: { x: 0, y: 0, z: 9 }, yaw: Math.PI, groupId: 7 }];
  if (o.heavies ?? true) {
    enemies.push({ id: 701, kind: 'ninja', class: 'heavy', pos: { x: -4, y: 0, z: 6 }, yaw: Math.PI, groupId: 7 });
    enemies.push({ id: 702, kind: 'ninja', class: 'heavy', pos: { x: 4, y: 0, z: 6 }, yaw: Math.PI, groupId: 7 });
  }
  return {
    name: 'Crimson Court (Dragon Empress POC)',
    bounds: box3(-30, -10, -30, 30, 40, 30),
    terrain,
    solids,
    zones: [{ id: 8100, kind: 'fortInterior', box: box3(COURT.x0, 0, COURT.z0, COURT.x1, 12, COURT.z1), tag: 'crimson-court' }],
    rivers: [
      {
        points: [
          { x: COURT.x0 - 2, y: CHANNEL.z },
          { x: COURT.x1 + 2, y: CHANNEL.z },
        ],
        widths: [CHANNEL.width, CHANNEL.width],
        surfaceY: [-0.05, -0.05],
        flow: 0.6,
      },
    ],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: -13 }, playerYaw: 0, enemies },
    forts: [
      {
        id: 2,
        name: 'Crimson Court',
        bounds: box3(COURT.x0 - 1, 0, COURT.z0 - 1, COURT.x1 + 1, 6, COURT.z1 + 1),
        courtyard: box3(COURT.x0, 0, COURT.z0, COURT.x1, 12, COURT.z1),
        entrances: [box3(-2, 0, COURT.z0 - 1, 2, 4, COURT.z0)],
        bossSpawnId: o.empressId ?? 700,
      },
    ],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#7b5d5d', accent: '#e0602b', sunDir: { x: -0.3, y: 0.5, z: 0.8 }, fog: 0.004, seed: 2 },
  };
}
