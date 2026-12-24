// THE FOURTH HIDDEN SHURIKEN (id 704, winter — Captain 3dfdda53): a natural snow-dusted stone spur projecting from the
// west valley cliff beside the snowy brook road (x -10.5..-3.0, z 659.5..668.5), north of Forest Hunt 1 (z <= 658), south
// of the stables cart (z >= 671.1) and fortress seal (z >= 683). Visible glinting from the snowy road; climbed via two
// clean ledges and one short wall run along its +x stone face, with no jutting edges and zero fall damage. Uses its own
// negative solid IDs (-3400..-3403) so no existing solid ID moves.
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
  /** Shuriken resting spot on the overlook top (near the east lip so its glint reads clearly from forest-trail-L0-X1). */
  findXZ: [-6.2, 666.9] as readonly [number, number],
  /** Clean monolithic stone blocks: 2 ledges + 1 wall-run face (+x, slideTop) + 1 flat overlook top. Heights are over base ground. */
  blocks: [
    { tag: 'winter-find-ledge-1', x0: -5.4, z0: 659.5, x1: -3.0, z1: 661.9, h: 1.85 },
    { tag: 'winter-find-ledge-2', x0: -8.0, z0: 659.5, x1: -5.4, z1: 661.9, h: 3.65 },
    { tag: 'winter-find-wall', x0: -10.5, z0: 661.5, x1: -9.3, z1: 667.8, h: 6.45, runSide: ['+x'] as const, slideTop: true },
    { tag: 'winter-find-top', x0: -9.3, z0: 665.5, x1: -5.5, z1: 668.5, h: 5.15 },
  ],
} as const;

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export const winterFindAfterStretch: PostStretchJob = (level: Level, _parts, stretch?: StretchRecord) => {
  if (!WINTER_FIND_ON.on || !stretch) return;
  const W = WINTER_FIND;
  const hf = new Heightfield(level.terrain);
  // Base ground height across the east approach & overlook footprint so every step height is exact regardless of seed slope
  const baseY = r3(Math.max(hf.height(-3.0, 660.7), hf.height(-5.5, 667.0)));
  let minY = Infinity;
  for (const b of W.blocks) {
    for (const x of [b.x0, (b.x0 + b.x1) / 2, b.x1]) {
      for (const z of [b.z0, (b.z0 + b.z1) / 2, b.z1]) {
        const y = hf.height(x, z);
        if (y < minY) minY = y;
      }
    }
  }
  const foot = r3(minY - 0.6);
  const replaced = (stretch.replaced ??= []);
  const used = new Set(level.solids.map((s) => s.id));

  // Clear any random trunk or loose rock inside the overlook footprint + 1.4 m approach margin (staying south of the cart at z 671.1)
  const clearMinX = -11.5, clearMaxX = -1.6, clearMinZ = 658.2, clearMaxZ = 669.8;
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
