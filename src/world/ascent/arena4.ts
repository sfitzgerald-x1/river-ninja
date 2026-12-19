// ARENA 4 (A4) — the movement coder (loan). Built from its frame (`ArenaFrame`, arenaKit.ts); step S keeps today's absolute
// coordinates (`todayOnly`), the parallel step makes them relative to `frame.stop`.

import { box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';

import { rectXZ } from '../terrain';
import { wall } from './kit';

import { bossSpawn, fortRecord, registerArena, todayOnly, type ArenaFrame, type FortWithLeaves } from './arenaKit';

export function buildArena4(b: LevelBuilder, frame: ArenaFrame): FortWithLeaves {
  todayOnly(frame, 'A4');
  const S = frame.stop;
  const y = S.y;
  const g = 104;
  // (the sanmon, the temple cliff and its vine, and the pagoda are leg 4's APPROACH: build.ts `arenaApproach`)
  // --- the court: tile-capped walls (3 m), the stair arrives through the east side at z 227.5 … 232.5
  const C = { x0: -22, z0: 216, x1: 22, z1: 244 };
  wall(b, rectXZ(C.x0, C.z0, C.x1, C.z0 + 0.6), 3, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(C.x0, C.z0 + 0.6, C.x0 + 0.6, 245), 3, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(C.x1 - 0.6, C.z0 + 0.6, C.x1, 227.5), 3, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(C.x1 - 0.6, 232.5, C.x1, 245), 3, 'stone', { tag: 'temple-wall', group: g });
  for (const [lx, lz] of [
    [-6, 236],
    [6, 236],
    [-6, 224],
    [6, 224],
  ])
    b.decorAt('stoneLantern', lx, lz, {});
  // --- the great hall: outer x −19 … 19, z 245 … 271; walls 1 m, 8.6 m tall; doors x −5 … 5 (6 m high, lintel above)
  const H = 8.6;
  const hall = { x0: -19, z0: 245, x1: 19, z1: 271 };
  wall(b, rectXZ(hall.x0, hall.z0, -5, hall.z0 + 1), H, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(5, hall.z0, hall.x1, hall.z0 + 1), H, 'stone', { tag: 'temple-wall', group: g });
  b.solid(box3(-5, y + 6, hall.z0, 5, y + H, hall.z0 + 1), 'wood', { tag: 'beam', group: g }); // the lintel over the doors
  wall(b, rectXZ(hall.x0, hall.z1 - 1, hall.x1, hall.z1), H, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(hall.x0, hall.z0 + 1, hall.x0 + 1, hall.z1 - 1), H, 'stone', { tag: 'temple-wall', group: g });
  wall(b, rectXZ(hall.x1 - 1, hall.z0 + 1, hall.x1, hall.z1 - 1), H, 'stone', { tag: 'temple-wall', group: g });
  // the ceiling slab (the multi-tier roofs rest on it): underside at the floor + 8.6 m
  b.solid(box3(hall.x0, y + H, hall.z0, hall.x1, y + H + 0.6, hall.z1), 'roof', { tag: 'temple-hall', group: g });
  // two rows of square pillars (1.2 m: kick faces 3.8 m apart along each row) to the ceiling, and 2 m beams at 5 m along
  // each row and across (wide enough for the Shogun to stand on: no player-only perch)
  for (const xc of [-10.5, 10.5]) {
    for (const zc of [250, 255, 260, 265]) b.grounded(rectXZ(xc - 0.6, zc - 0.6, xc + 0.6, zc + 0.6), y + H, 'wood', { tag: 'temple-pillar', group: g });
    b.solid(box3(xc - 1, y + 4.5, 249.45, xc + 1, y + 5, 265.55), 'wood', { tag: 'temple-beam', group: g }); // (ends 5 cm inside the end pillars' outer faces: not coplanar)
  }
  b.solid(box3(-9.5, y + 4.5, 256.5, 9.5, y + 5, 258.5), 'wood', { tag: 'temple-beam', group: g });
  for (const [fx, fz] of [
    [-15, 251],
    [15, 251],
    [-15, 265],
    [15, 265],
  ])
    b.decorAt('campfire', fx, fz, { scale: 1, tag: 'brazier', y: y + 0.885 });
  const door = box3(-5, y, hall.z0, 5, y + 6, hall.z0 + 1);
  const court = rectXZ(-18, 246, 18, 270);
  const boss = bossSpawn(b, 'shogun', 4, 0, 263, Math.PI, y);
  registerArena({
    stop: 'A4',
    fortId: 4,
    boss: 'shogun',
    floorY: y,
    clearRadius: 8,
    chargeLanes: [],
    kickPairs: [{ lane: { x0: -11.1, z0: 250.6, x1: -9.9, z1: 254.4 }, axis: 'x' }],
    entry: [0, hall.z0],
    exit: null,
    seal: null,
    perimeter: [],
    decks: [],
    roofed: true,
  });
  return fortRecord(b, 4, "The Shogun's great hall", court, y, [door], boss.id, door, [box3(hall.x0, y - 1, hall.z0, hall.x1, y + H + 0.6, hall.z1)]);
}

