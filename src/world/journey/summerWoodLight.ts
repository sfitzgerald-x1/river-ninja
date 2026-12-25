// THE OLDER PLANTING INSIDE THE SUMMER WOOD, made lighter to draw (the map weight audit, leg 2, items 1 and 3; the captain's two visible
// items). The wood (summerWood.ts) was planted over the relief's own forest without clearing it, so its ground carries two of everything.
//
// THE OLD MAPLES STAY, every one, and so does every trunk: only the decor's tag changes, to the wood's own (`summer summer-wood`), which World
// Art draws with its two light crowns. Id, place, scale and seed are kept, so the drawn bole still fits its trunk's solid.
// THE OLD UNDERGROWTH goes, but only where the wood's own already covers the spot (`under` m): no bare ground opens. It is drawn only.
//
// Nothing else is touched: no solid, no zone, no cherry, no reed, no stone; nothing outside the wood on both banks. Removed ids stay unused.
// Run it after every job that numbers or plants decor (leg4.ts).
import type { Decor } from '../../core/contract';
import type { PostStretchJob } from '../ascent/journey';
import { farWoodAt, woodAt } from './summerWood';

export const SUMMER_WOOD_LIGHT = {
  on: true as boolean,
  /** the tag an old maple has, and the one it gets */
  old: 'summer',
  light: 'summer summer-wood',
  /** an old maple is inside the wood when one of the wood's own stands this near (m): both banks' plans run on over the river and the village */
  tree: 5,
  /** an old plant is covered when one of the wood's own bushes or ferns stands this near (m) */
  under: 1.1,
};

type XZ = { x: number; z: number };

/** Is one of `spots` within `r` m? (hashed in cells of `r`, so only the nine round the place are read) */
function nearAny(spots: readonly XZ[], r: number): (p: XZ) => boolean {
  const cells = new Map<string, XZ[]>();
  const cell = (v: number) => Math.floor(v / r);
  for (const s of spots) {
    const key = `${cell(s.x)},${cell(s.z)}`;
    const list = cells.get(key);
    if (list) list.push(s);
    else cells.set(key, [s]);
  }
  return ({ x, z }) => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        if (cells.get(`${cell(x) + i},${cell(z) + j}`)?.some((s) => Math.hypot(s.x - x, s.z - z) <= r)) return true;
    return false;
  };
}

/** the relief's low plants: ferns, shrubs and plain grass (never the `tall` tufts, which show where he can hide) */
const isOldPlant = (d: Decor): boolean => d.kind === 'grass' && (d.tag === undefined || d.tag === 'fern' || d.tag === 'shrub');

export const summerWoodLightAfterStretch: PostStretchJob = (level, { legs }) => {
  if (!SUMMER_WOOD_LIGHT.on) return;
  const wood = legs.flatMap((s) => s.late ?? []).map((a) => a.structures).find((s) => s.zones.some((z) => z.tag === 'summer-wood'));
  // (leg 2 is the first applied: what has a lower number stood on the ground before any structure)
  const first = legs.find((s) => s.leg === 2)?.applied?.decor[0];
  if (!wood?.applied || first === undefined) return;
  const [from, to] = wood.applied.decor;
  const own = level.decor.filter((d) => d.id >= from && d.id < to);
  const byMaple = nearAny(own.filter((d) => d.kind === 'maple').map((d) => d.pos), SUMMER_WOOD_LIGHT.tree);
  const covered = nearAny(own.filter((d) => d.kind === 'grass').map((d) => d.pos), SUMMER_WOOD_LIGHT.under);
  const grass = level.zones.filter((z) => z.kind === 'grass');
  const hides = ({ x, z }: XZ) => grass.some(({ box: { min, max } }) => x >= min.x && x <= max.x && z >= min.z && z <= max.z);
  const old = (d: Decor) => d.id < first && (woodAt(d.pos.x, d.pos.z) || farWoodAt(d.pos.x, d.pos.z));

  for (const d of level.decor) if (d.kind === 'maple' && d.tag === SUMMER_WOOD_LIGHT.old && old(d) && byMaple(d.pos)) d.tag = SUMMER_WOOD_LIGHT.light;
  level.decor = level.decor.filter((d) => !(isOldPlant(d) && old(d) && covered(d.pos) && !hides(d.pos)));
};
