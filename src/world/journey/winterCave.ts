import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import type { StretchRecord } from '../stretch';

// D5, beyond the footprints. Distances in plan run WEST from the centre of the
// entrance and north from the toe of the original slope. The shelf starts at 658.
export const WINTER_CAVE = {
  x: -37,
  z: 656,
  floor: 66.5,
  group: 2611,
  guard: 2438,
  stone: { x: -55.1, y: 67.39, z: 671.2 },
  niche: { x: -50, y: 66.5, z: 674.2 },
} as const;

/** Cross section: one continuous rock mass from the floor or soffit to the
 * old lip. No foothold at the lintel, and no slit leading onto the upper road.
 * In particular the western ridge is ~17 m higher again than the shelf. */
export function cutWinterCave(level: Level, stretch: StretchRecord) {
  const { x, z, floor, group } = WINTER_CAVE;
  const t = level.terrain;
  // Cut just the inhabited cells and one interpolation ring. Cutting the
  // whole bounding box also opens walkable snow by the *closed* west edge.
  for (let j = Math.ceil((658 - t.originZ) / t.cellSize); j <= (678 - t.originZ) / t.cellSize; j++) {
    const north = t.originZ + j * t.cellSize;
    const west = north < 660 ? -40 : -58;
    for (let i = Math.ceil((west - t.originX) / t.cellSize); i <= (-32 - t.originX) / t.cellSize; i++) {
      t.heights[j * t.cols + i] = floor;
    }
  }
  const replaced = (stretch.replaced ??= []);
  // No new object may take an id from the normal allocator, even after a load
  // in which the player already owns the fourth shuriken.
  let id = -3460;
  const used = new Set(level.solids.map((s) => s.id));
  function block(a: number, b: number, c: number, d: number, bottom = -0.3, top = 12, part = 'wall') {
    if (used.has(id)) throw new Error(`winter-cave: solid id ${id} already in use`);
    level.solids.push({
      id,
      leg: 4,
      group,
      material: 'rock',
      tag: `winter-cave-${part}`,
      box: box3(x - c, floor + bottom, z + b, x - a, floor + top, z + d),
      climbable: false,
    });
    replaced.push({ kind: 'solid', id, by: 'winter-cave', added: true });
    id--;
  }
  // Return the rim all the way to the uncut samples: no trench on the far side.
  block(-7, 2, -2.15, 5);
  block(2.15, 2, 25, 5);
  block(-7, 5, -3, 13);
  block(3, 5, 8, 7);
  block(-7, 13, 8, 24);
  block(20, 5, 25, 24);
  block(8, 17, 11, 24);
  block(15, 17, 20, 24);
  block(11, 19.5, 15, 24);
  block(-2.15, 2, 2.15, 5, 3.8, 12, 'roof');
  block(-3, 5, 3, 13, 4.65, 12, 'roof');
  block(3, 7, 8, 13, 4.65, 12, 'roof');
  block(8, 5, 20, 17, 6.2, 12, 'roof');
  block(11, 17, 15, 19.5, 4.5, 12, 'roof');
  block(13, 4, 25, 24, 12, 28.28, 'ridge');
  // The unbroken 10 x 10 floor is east of the stone. The near edge is
  // within a step of 704 (pickup radius 1 minus the player's 35 cm).
  block(17.65, 14.34, 19.42, 16.06, -0.2, 0.89, 'stone');
  block(18.4, 12.1, 19.4, 13.1, -0.2, 2.27, 'lamp');
  level.decor = level.decor.filter((d) => {
    if (d.pos.x < -62 || d.pos.x > -30 || d.pos.z < 656 || d.pos.z > 680 || !['bamboo', 'grass', 'rock'].includes(d.kind)) return true;
    replaced.push({ kind: 'decor', id: d.id, by: 'winter-cave', removed: true });
    return false;
  });
  // The turn into the chamber gives a clear view of the guard before he advances.
  // His alarm starts in the passage, not on the bamboo path outside the rock.
  level.spawns.enemies.push({
    leg: 4, id: WINTER_CAVE.guard, kind: 'ninja', class: 'heavy', groupId: group,
    pos: { x: -50, y: floor, z: 667 }, yaw: Math.PI / 2,
    ambush: { at: { x: -44, y: floor, z: 666 }, radius: 5.5 },
    guardBox: box3(-57, floor - 1, z - 1, -34, floor + 6.2, 675.5),
  });
  replaced.push({ kind: 'enemy', id: WINTER_CAVE.guard, by: 'winter-cave', added: true });
  // A quiet place (not a truce): hunters retire instead of taking places
  // round the exit. Cover both legs too, so the grace clock starts on exit.
  for (const h of level.hunts ?? [])
    if (h.id === 1) {
      h.quiet = [
        ...(h.quiet ?? []),
        { pos: { x, y: floor, z }, radius: 5 },
        { pos: { x, y: floor, z: 666 }, radius: 7 },
        { pos: { x: -51, y: floor, z: 667 }, radius: 9.5 },
      ];
    }
}
