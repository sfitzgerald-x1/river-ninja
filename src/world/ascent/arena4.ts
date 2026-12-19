// ARENA 4 (A4) — the Shogun's hilltop temple (the movement coder, on loan). Built from its frame (`ArenaFrame`,
// arenaKit.ts): EVERY point is an offset from the stop's pad corner (`frame.stop.pad` x0 / z0) and its floor `stop.y`,
// so the arena stands the same round its pad on any layout (layouts only translate a leg). Arena 4 is the pad, the
// annex, the court and the hall; the sanmon, the temple cliff with its vine and the pagoda are leg 4's APPROACH
// (build.ts `arenaApproach`). Today's layout: pad x −22 … 22, z 216 … 272, y 72 — the offsets below are today's
// coordinates minus (−22, 216).
//
// THE HALL IS SEALED ON ANY GROUND: its walls' tops, the lintel, the pillars and the ceiling slab are all fixed to
// `stop.y + 8.6` (not to the terrain under them), so no gap opens under the slab and no wall rises over it however the
// pad's ground lies (the relief flattens every pad to `stop.y`; this does not rely on it).

import { box3 } from '../../core/math';
import type { LevelBuilder } from '../builder';

import { rectXZ } from '../terrain';
import { wall } from './kit';

import { bossSpawn, fortRecord, LATE_SOLIDS, registerArena, type ArenaFrame, type FortWithLeaves } from './arenaKit';

/** The hall: outer walls 1 m, 8.6 m tall (to the ceiling slab's underside). */
export const A4_HALL_H = 8.6;

export function buildArena4(b: LevelBuilder, frame: ArenaFrame): FortWithLeaves {
  const S = frame.stop;
  if (!S.pad) throw new Error('A4: its stop has no pad');
  const y = S.y;
  const ox = S.pad.x0;
  const oz = S.pad.z0;
  /** A rect / box at pad offsets (x from the pad's west… x0 edge, z from its z0 edge). */
  const R = (x0: number, z0: number, x1: number, z1: number) => rectXZ(ox + x0, oz + z0, ox + x1, oz + z1);
  const B = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => box3(ox + x0, y0, oz + z0, ox + x1, y1, oz + z1);
  const g = 104;
  // --- the court: tile-capped walls (3 m above the ground), the stair arrives through the +x side at z 11.5 … 16.5
  const C = { x0: 0, z0: 0, x1: 44, z1: 28 };
  wall(b, R(C.x0, C.z0, C.x1, C.z0 + 0.6), 3, 'stone', { tag: 'temple-wall', group: g });
  wall(b, R(C.x0, C.z0 + 0.6, C.x0 + 0.6, 29), 3, 'stone', { tag: 'temple-wall', group: g });
  wall(b, R(C.x1 - 0.6, C.z0 + 0.6, C.x1, 11.5), 3, 'stone', { tag: 'temple-wall', group: g });
  wall(b, R(C.x1 - 0.6, 16.5, C.x1, 29), 3, 'stone', { tag: 'temple-wall', group: g });
  for (const [lx, lz] of [
    [16, 20],
    [28, 20],
    [16, 8],
    [28, 8],
  ])
    b.decorAt('stoneLantern', ox + lx, oz + lz, {});
  // --- the great hall: outer x 3 … 41, z 29 … 55; walls 1 m to the ceiling; doors x 17 … 27 (6 m high, lintel above)
  const H = A4_HALL_H;
  const hall = { x0: 3, z0: 29, x1: 41, z1: 55 };
  // (the hall's walls are grounded to a FIXED top, stop.y + H: sealed against the slab on any ground)
  const hallWall = (x0: number, z0: number, x1: number, z1: number) => b.grounded(R(x0, z0, x1, z1), y + H, 'stone', { tag: 'temple-wall', group: g });
  hallWall(hall.x0, hall.z0, 17, hall.z0 + 1);
  hallWall(27, hall.z0, hall.x1, hall.z0 + 1);
  b.solid(B(17, y + 6, hall.z0, 27, y + H, hall.z0 + 1), 'wood', { tag: 'beam', group: g }); // the lintel over the doors
  hallWall(hall.x0, hall.z1 - 1, hall.x1, hall.z1);
  hallWall(hall.x0, hall.z0 + 1, hall.x0 + 1, hall.z1 - 1);
  hallWall(hall.x1 - 1, hall.z0 + 1, hall.x1, hall.z1 - 1);
  // the ceiling slab (the multi-tier roofs rest on it): underside at the floor + 8.6 m
  b.solid(B(hall.x0, y + H, hall.z0, hall.x1, y + H + 0.6, hall.z1), 'roof', { tag: 'temple-hall', group: g });
  // two rows of square pillars (1.2 m: kick faces 3.8 m apart along each row) to the ceiling, and 2 m beams along each row
  // and across, SET 5 cm INTO THE CEILING SLAB (top floor + H + 0.05): no standing room on any beam (the perch ruling,
  // 2026-12-19), no gap under the slab for a body to wedge in, and no face on the pillar tops' plane (floor + H), which a
  // flush beam z-fought
  for (const xc of [11.5, 32.5]) {
    for (const zc of [34, 39, 44, 49]) b.grounded(R(xc - 0.6, zc - 0.6, xc + 0.6, zc + 0.6), y + H, 'wood', { tag: 'temple-pillar', group: g });
    b.solid(B(xc - 1, y + H - 0.45, 33.45, xc + 1, y + H + 0.05, 49.55), 'wood', { tag: 'temple-beam', group: g }); // (ends 5 cm inside the end pillars' outer faces: not coplanar)
  }
  b.solid(B(12.5, y + H - 0.45, 40.5, 31.5, y + H + 0.05, 42.5), 'wood', { tag: 'temple-beam', group: g });
  // FOUR SOLID BRAZIERS (the user's ruling, 2026-12-19): 0.8 × 0.8 m stone, 1.0 m above the floor, in the hall's corners —
  // 3 m from the side walls' inner faces (x 4 / 40), 2 m from the door wall's (z 30), 4 m from the back wall's (z 54): where
  // the Shogun's bench measured them (from his spawn at pad 22 / 47: ±15 m across, −15 m and +3 m along). Clear of the
  // pillar rows (x 11.5 / 32.5) and the doors (x 17–27); the decor (World Art dresses it as lit iron braziers) on top.
  for (const [fx, fz] of [
    [7, 32],
    [37, 32],
    [7, 50],
    [37, 50],
  ]) {
    // (appended AFTER every other solid of the level, so no existing solid's id moves: `LATE_SOLIDS`; the box as `grounded`)
    const rc = R(fx - 0.4, fz - 0.4, fx + 0.4, fz + 0.4);
    LATE_SOLIDS.push({ box: box3(rc.x0, Math.min(b.terrainRange(rc).min, y + 1.0) - 0.6, rc.z0, rc.x1, y + 1.0, rc.z1), material: 'stone', tag: 'brazier', group: g });
    b.decorAt('campfire', ox + fx, oz + fz, { scale: 1, tag: 'brazier', y: y + 0.885 });
  }
  const door = B(17, y, hall.z0, 27, y + 6, hall.z0 + 1);
  const court = R(4, 30, 40, 54);
  const boss = bossSpawn(b, 'shogun', 4, ox + 22, oz + 47, Math.PI, y);
  registerArena({
    stop: 'A4',
    fortId: 4,
    boss: 'shogun',
    floorY: y,
    clearRadius: 8,
    chargeLanes: [],
    kickPairs: [{ lane: R(10.9, 34.6, 12.1, 38.4), axis: 'x' }],
    entry: [ox + 22, oz + hall.z0],
    exit: null,
    seal: null,
    perimeter: [],
    decks: [],
    roofed: true,
  });
  return fortRecord(b, 4, "The Shogun's great hall", court, y, [door], boss.id, door, [B(hall.x0, y - 1, hall.z0, hall.x1, y + H + 0.6, hall.z1)]);
}
