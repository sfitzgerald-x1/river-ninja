// THE FOURTH HIDDEN SHURIKEN (id 704, winter — Captain 3dfdda53): a natural snow-dusted stone overlook beside the snowy
// brook approach (x -18.2..-10.6, z 660..669.6), north of Forest Hunt 1 (z <= 658) and south of the stables/fortress seal
// (z >= 683). Visible glinting from the snowy brook bridge and road; climbed via two clean ledges and one short wall run
// along its +x stone face, with no jutting edges and zero fall damage. Uses its own negative solid IDs (-3400..-3403) so
// no existing solid ID moves.
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import type { StretchRecord } from '../stretch';

export const WINTER_FIND_ON = { on: true };

export const WINTER_FIND = {
  id: 704,
  group: 2610,
  firstId: -3400,
  ids: 20,
  /** Shuriken resting spot on the overlook top (east-facing so it glints cleanly toward the brook bridge & road). */
  findXZ: [-14.6, 667.6] as readonly [number, number],
  /** Clean monolithic stone blocks: 2 ledges + 1 wall-run face (+x, slideTop) + 1 flat overlook top. Heights are over base ground. */
  blocks: [
    { tag: 'winter-find-ledge-1', x0: -13.0, z0: 660.0, x1: -10.6, z1: 662.4, h: 1.85 },
    { tag: 'winter-find-ledge-2', x0: -15.6, z0: 660.0, x1: -13.0, z1: 662.4, h: 3.65 },
    { tag: 'winter-find-wall', x0: -18.2, z0: 662.0, x1: -17.0, z1: 668.4, h: 6.45, runSide: ['+x'] as const, slideTop: true },
    { tag: 'winter-find-top', x0: -17.0, z0: 666.4, x1: -13.2, z1: 669.6, h: 5.15 },
  ],
} as const;

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export const winterFindAfterStretch: PostStretchJob = (level: Level, _parts, stretch?: StretchRecord) => {
  if (!WINTER_FIND_ON.on || !stretch) return;
  const W = WINTER_FIND;
  const hf = new Heightfield(level.terrain);
  // Base ground height across the overlook footprint so every step height is exact regardless of seed slope
  let baseY = -Infinity;
  let minY = Infinity;
  for (const b of W.blocks) {
    for (const x of [b.x0, (b.x0 + b.x1) / 2, b.x1]) {
      for (const z of [b.z0, (b.z0 + b.z1) / 2, b.z1]) {
        const y = hf.height(x, z);
        if (y > baseY) baseY = y;
        if (y < minY) minY = y;
      }
    }
  }
  const foot = r3(minY - 0.6);
  const replaced = (stretch.replaced ??= []);
  const used = new Set(level.solids.map((s) => s.id));

  // Clear any random trunk or loose rock inside the overlook footprint + 1.4 m approach margin
  const clearMinX = -19.2, clearMaxX = -9.2, clearMinZ = 658.6, clearMaxZ = 670.8;
  level.solids = level.solids.filter((s) => {
    if (s.tag !== 'trunk' && !(s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) return true;
    const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2;
    if (cx < clearMinX || cx > clearMaxX || cz < clearMinZ || cz > clearMaxZ) return true;
    replaced.push({ kind: 'solid', id: s.id, by: 'winter-find', removed: true });
    return false;
  });
  level.decor = level.decor.filter((d) => {
    if (d.pos.x < clearMinX || d.pos.x > clearMaxX || d.pos.z < clearMinZ || d.pos.z > clearMaxZ) return true;
    if (!['pine', 'bamboo', 'grass', 'reeds', 'rock', 'maple', 'blossom'].includes(d.kind)) return true;
    replaced.push({ kind: 'decor', id: d.id, by: 'winter-find', removed: true });
    return false;
  });

  // Lay the 4 clean stone blocks with disjoint negative IDs (-3400..-3403)
  let topY = baseY;
  W.blocks.forEach((b, i) => {
    const id = W.firstId - i;
    if (used.has(id)) throw new Error(`winter-find: solid id ${id} is already taken`);
    const y1 = r3(baseY + b.h);
    if (b.tag === 'winter-find-top') topY = y1;
    level.solids.push({
      id,
      leg: 4,
      group: W.group,
      material: 'rock',
      tag: b.tag,
      box: box3(b.x0, foot, b.z0, b.x1, y1, b.z1),
      climbable: false,
      ...('runSide' in b ? { runSide: [...b.runSide] } : {}),
      ...('slideTop' in b ? { slideTop: b.slideTop } : {}),
    });
    replaced.push({ kind: 'solid', id, by: 'winter-find', added: true });
  });

  // Place hidden shuriken 704 on the overlook top
  const [fx, fz] = W.findXZ;
  if ((level.finds ?? []).some((f) => f.id === W.id)) throw new Error(`winter-find: find id ${W.id} is already taken`);
  level.finds = [...(level.finds ?? []), { id: W.id, kind: 'shuriken', pos: { x: fx, y: topY, z: fz } }];
};
