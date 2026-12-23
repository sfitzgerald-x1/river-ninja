// THE PAGODA OF THE TEMPLE's COURT: solids only, built by `buildTempleCourt` (templeCourt.ts) as its part 'pagoda'. Helpers and the site come from there; the
// two files import each other, so nothing of templeCourt.ts may be read here while the module loads, only inside functions.
import { box3, type Vec3 } from '../../../core/math';
import { pagodaRoofs } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { PALACE_BY } from './kit';
import { COURT, MAINS, mid, moveDecor, r3, removeSolids, reshape, type Site } from './templeCourt';

/** THE PAGODA, main's, MOVED WHOLE: its five storeys, five roofs and the finial by one offset, reshaped in place (ids, tags and heights kept), and with
 *  it its drawn record, its lantern and the archer who stands on its first roof. That roof sheds as the others do since `flagPagoda`. */
export function pagoda(S: Site): void {
  const { level, b } = S, pieces = level.solids.filter((s) => s.tag === 'pagoda'), roofs = pagodaRoofs(level);
  if (roofs.length !== 6 || pieces.length !== 11) throw new Error(`the temple's court: the pagoda has ${pieces.length} pieces, ${roofs.length} of them roofs, not 11 and 6`);
  const R = roofs[0].box, at = mid(R), dx = r3(COURT.pagoda.x - at.x), dz = r3(COURT.pagoda.z - at.z);
  const to = (p: Vec3): Vec3 => ({ x: r3(p.x + dx), y: p.y, z: r3(p.z + dz) });

  // (its archer: whoever is posted on the first roof, by place)
  const rec = STRETCH_OF.get(level);
  for (const e of level.spawns.enemies) {
    if (e.pos.x < R.min.x || e.pos.x > R.max.x || e.pos.z < R.min.z || e.pos.z > R.max.z || Math.abs(e.pos.y - R.max.y) > 0.1) continue;
    e.pos = to(e.pos);
    if (e.patrol) e.patrol = e.patrol.map(to);
    if (rec) (rec.replaced ??= []).push({ kind: 'enemy', id: e.id, by: PALACE_BY });
  }

  b.clearAround(r3(R.min.x + dx), r3(R.min.z + dz), r3(R.max.x + dx), r3(R.max.z + dz), 1.5, 1.5);
  removeSolids(S, (s) => s.tag === 'pagoda-foot');
  for (const s of pieces) reshape(S, s, { min: to(s.box.min), max: to(s.box.max) });
  b.flag(roofs[0]);
  const second = pieces.filter((s) => Math.abs(s.box.min.y - roofs[0].box.max.y) < 0.002), c = COURT.pagoda.collar;
  if (second.length !== 1) throw new Error(`the temple's court: ${second.length} storeys stand on the pagoda's lowest roof`);
  const W = second[0].box;
  reshape(S, second[0], box3(r3(W.min.x - c), W.min.y, r3(W.min.z - c), r3(W.max.x + c), W.max.y, r3(W.max.z + c)));

  // (its foot stands 0.6 m under the level court; were the ground lower anywhere, stone closes it, flush under the walls)
  const F = pieces.reduce((p, q) => (q.box.min.y < p.box.min.y ? q : p)).box, low = b.low(F.min.x, F.min.z, F.max.x, F.max.z);
  if (low < F.min.y) b.solid(box3(F.min.x, r3(low - 0.6), F.min.z, F.max.x, F.min.y, F.max.z), 'stone', 'pagoda-foot');

  moveDecor(S, 'pagoda', to(MAINS.pagoda.pos));
  const l = to(MAINS.lantern.pos);
  moveDecor(S, 'lantern', { ...l, y: r3(b.ph.terrainHeight(l.x, l.z)) });
}
