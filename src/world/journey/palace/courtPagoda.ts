// THE PAGODA OF THE TEMPLE's COURT: solids only, built by `buildTempleCourt` (templeCourt.ts) as its part 'pagoda'. Helpers and the site come from there; the
// two files import each other, so nothing of templeCourt.ts may be read here while the module loads, only inside functions.
import type { Solid } from '../../../core/contract';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { pagodaRoofs } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { LADDER, PALACE_BY } from './kit';
import { MAINS, mid, moveDecor, r3, removeSolids, reshape, type Site } from './templeCourt';

/** EVERY MEASURE of the pagoda that is not main's own. The heights of its floors and the outer faces of its rooms are read from main's pieces. */
export const PAGODA = {
  /** its middle */
  x: -16.5,
  z: 850,
  /** THE STOREY ON THE SECOND ROOF stops him this far before its drawn wall: so little of that roof is left to him that the slide-off always finds the edge
   *  (World Construction, on the lowest roof when it still shed: 0 of 10,584 put back, against 64 of 11,858). The storey on the balcony needs none */
  collar: 0.34,
  /** how thick the walls of both rooms are */
  wall: 0.3,
  balcony: { x0: -25.9, z0: 842, x1: -7.1, z1: 858 },
  /** THE WAY UP: door and stair lie in one line, from `z0` to the upper room's north wall, so that the camera behind him follows without a turn */
  stair: { x0: -19.8, x1: -13, z0: 851.4, steps: 17 },
  door: { head: 71.4 },
  upperDoor: { z0: 846.4, z1: 849, head: 75.765 },
  /** along the stairwell's south edge, over the stair only: from the stair's foot to the east wall he may drop or jump through */
  wellRail: { high: 0.9, thick: 0.15 },
  /** LOW: the archers shoot over it (their bow is at 1.35; at 0.95 it cost them a tenth of the way), and the camera looks over it from his shoulder, 1.5 m over
   *  his feet: with the handrail at 1.5 to 1.65 the lens jumped to his back wherever he stood beside it. `gap`: for the leap from the wall walk */
  rail: { thick: 0.2, sill: 0.3, hand: [0.6, 0.7] as [number, number], gap: [-17.5, -15.5] as [number, number] },
} as const;

/** THE PAGODA, main's, MOVED BY ONE OFFSET, and with it its drawn record and the archer who stands on its first roof. Eight of its eleven pieces stay whole (ids,
 *  sizes and heights kept, all roofs shedding since `flagPagoda`); the ground storey, the lowest roof and the second storey become two rooms, a stair between
 *  them and an open balcony. The biggest piece of each of the three keeps main's id. */
export function pagoda(S: Site): void {
  const { level, b } = S, pieces = level.solids.filter((s) => s.tag === 'pagoda').sort((p, q) => p.box.min.y - q.box.min.y), roofs = pagodaRoofs(level);
  if (roofs.length !== 6 || pieces.length !== 11) throw new Error(`the temple's court: the pagoda has ${pieces.length} pieces, ${roofs.length} of them roofs, not 11 and 6`);
  const R = roofs[0].box, at = mid(R), dx = r3(PAGODA.x - at.x), dz = r3(PAGODA.z - at.z);
  const to = (p: Vec3): Vec3 => ({ x: r3(p.x + dx), y: p.y, z: r3(p.z + dz) });

  // (its archer: whoever is posted on the first roof, by place)
  const rec = STRETCH_OF.get(level);
  for (const e of level.spawns.enemies) {
    if (e.pos.x < R.min.x || e.pos.x > R.max.x || e.pos.z < R.min.z || e.pos.z > R.max.z || Math.abs(e.pos.y - R.max.y) > 0.1) continue;
    e.pos = to(e.pos);
    if (e.patrol) e.patrol = e.patrol.map(to);
    if (rec) (rec.replaced ??= []).push({ kind: 'enemy', id: e.id, by: PALACE_BY });
  }

  const B = PAGODA.balcony;
  b.clearAround(B.x0, B.z0, B.x1, B.z1, 1.5, 1.5);
  removeSolids(S, (s) => s.tag === 'pagoda-foot');
  for (const s of pieces) reshape(S, s, { min: to(s.box.min), max: to(s.box.max) });

  const [ground, ring, upper] = pieces, second = roofs[1];
  const above = pieces.filter((s) => Math.abs(s.box.min.y - second.box.max.y) < 0.002), c = PAGODA.collar;
  if (ring !== roofs[0] || above.length !== 1) throw new Error(`the temple's court: the pagoda's pieces do not lie storey, roof, storey, or ${above.length} storeys stand on its second roof`);
  const W = above[0].box;
  reshape(S, above[0], box3(r3(W.min.x - c), W.min.y, r3(W.min.z - c), r3(W.max.x + c), W.max.y, r3(W.max.z + c)));

  rooms(S, ground, ring, upper);
  railing(S, ring.box.max.y);
  moveDecor(S, 'pagoda', to(MAINS.pagoda.pos));
}

/** one of main's three pieces takes the place of the biggest of those that replace it: its id kept, plain wood, and it sheds nobody */
function becomes(S: Site, s: Solid, box: Box3, tag: string): void {
  reshape(S, s, box);
  s.tag = tag;
  s.material = 'wood';
  delete s.slideTop;
}
const wood = (S: Site, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tag: string, sheds = false): Solid =>
  S.b.solid(box3(r3(x0), r3(y0), r3(z0), r3(x1), r3(y1), r3(z1)), 'wood', tag, sheds ? { slideTop: true } : {});

/** THE TWO ROOMS, the floor between them and the stair. Nothing else stands in either of them. */
function rooms(S: Site, ground: Solid, ring: Solid, upper: Solid): void {
  const { b } = S, G = ground.box, U = upper.box, P = PAGODA, T = P.stair, t = P.wall, D = P.upperDoor, B = P.balcony;
  const floor = LADDER.floor, under = r3(ring.box.min.y), top = r3(ring.box.max.y), head = r3(U.max.y);
  // (inner faces: the lower room's and the upper room's)
  const g = { x0: r3(G.min.x + t), z0: r3(G.min.z + t), x1: r3(G.max.x - t), z1: r3(G.max.z - t) };
  const u = { x0: r3(U.min.x + t), z0: r3(U.min.z + t), x1: r3(U.max.x - t), z1: r3(U.max.z - t) };
  // THE STAIR's NORTH SIDE is exactly the upper room's north wall: a floor that stood out by millimetres under that wall would carry him along it over the stairwell
  const north = u.z1;
  // (main's foot stands 0.6 m under the level court; were the ground lower anywhere, everything here would go down to it)
  const low = b.low(G.min.x, G.min.z, G.max.x, G.max.z), foot = r3(low < G.min.y ? low - 0.6 : G.min.y);
  // (what grew or lay where the lower room is: it stands in the open doorway's view now)
  b.removeDecor((d) => d.kind !== 'pagoda' && d.pos.x > G.min.x && d.pos.x < G.max.x && d.pos.z > G.min.z && d.pos.z < G.max.z && d.pos.y > foot && d.pos.y < under);

  // THE LOWER ROOM: its floor is the court's own ground. South wall, north wall, west wall, and the east wall round its door
  const gx0 = G.min.x, gx1 = G.max.x, gz0 = G.min.z, gz1 = G.max.z;
  becomes(S, ground, box3(gx0, foot, gz0, gx1, under, g.z0), 'pagoda-wall');
  wood(S, gx0, foot, g.z1, gx1, under, gz1, 'pagoda-wall');
  wood(S, gx0, foot, g.z0, g.x0, under, g.z1, 'pagoda-wall');
  wood(S, g.x1, foot, g.z0, gx1, under, T.z0, 'pagoda-wall');
  wood(S, g.x1, foot, north, gx1, under, g.z1, 'pagoda-wall');
  wood(S, g.x1, P.door.head, T.z0, gx1, under, north, 'pagoda-wall');
  // (solid behind the stair's head, and between the stair and the north wall, where a slot of 0.6 m would stay)
  wood(S, g.x0, foot, T.z0, T.x0, under, north, 'pagoda-wall');
  // THE WALL NORTH OF THE STAIR runs from the foot to the upper room's top in ONE piece, and the one east of the stairwell from under the floor: a floor's edge
  // flush under a wall is a ledge to him, and he hung there (92 of 486 drops round the stairwell, with nowhere to climb to)
  wood(S, U.min.x, foot, north, U.max.x, head, U.max.z, 'pagoda-wall');
  wood(S, g.x0, foot, U.max.z, g.x1, under, g.z1, 'pagoda-wall');
  wood(S, g.x0, foot, north, U.min.x, under, U.max.z, 'pagoda-wall');
  wood(S, U.max.x, foot, north, g.x1, under, U.max.z, 'pagoda-wall');

  // THE STAIR: even steps, one solid mass, each running on to the stair's head (`flight` would give them the great stair's tag)
  const run = (T.x1 - T.x0) / T.steps, rise = (top - floor) / T.steps;
  S.stairs.push({ name: 'pagoda stair', foot: floor, top, steps: Array.from({ length: T.steps }, (_, k) => wood(S, T.x0, foot, T.z0, T.x1 - run * k, k === T.steps - 1 ? top : floor + rise * (k + 1), north, 'pagoda-stair')) });

  // THE BALCONY's AND THE UPPER ROOM's FLOOR, one level, in the pieces the stairwell, its rail and the two walls that run through leave; it never sheds
  // (in the west and the east its last 0.2 m, under the railing's sill, where nobody stands, are strips that shed him: 16 m of edge that runs toward the inner
  // wall gives no hold either)
  const e0 = r3(B.x0 + P.rail.thick), e1 = r3(B.x1 - P.rail.thick);
  for (const [x0, x1] of [[B.x0, e0], [e1, B.x1]]) wood(S, x0, under, B.z0, x1, top, B.z1, 'pagoda-edge', true);
  const edge = r3(T.z0 - P.wellRail.thick), out = r3(U.max.z);
  becomes(S, ring, box3(e0, under, B.z0, e1, top, edge), 'pagoda-floor');
  wood(S, e0, under, out, e1, top, B.z1, 'pagoda-floor');
  wood(S, e0, under, edge, T.x0, top, north, 'pagoda-floor');
  wood(S, e0, under, north, U.min.x, top, out, 'pagoda-floor');
  wood(S, T.x1, under, edge, e1, top, T.z0, 'pagoda-floor');
  wood(S, U.max.x, under, T.z0, e1, top, out, 'pagoda-floor');

  // THE UPPER ROOM
  const ux0 = U.min.x, ux1 = U.max.x, uz0 = U.min.z;
  becomes(S, upper, box3(ux0, top, uz0, ux1, head, u.z0), 'pagoda-wall');
  wood(S, ux0, top, u.z0, u.x0, head, u.z1, 'pagoda-wall');
  wood(S, u.x1, top, u.z0, ux1, head, D.z0, 'pagoda-wall');
  wood(S, u.x1, top, D.z1, ux1, head, T.z0, 'pagoda-wall');
  wood(S, u.x1, under, T.z0, ux1, head, north, 'pagoda-wall');
  wood(S, u.x1, D.head, D.z0, ux1, head, D.z1, 'pagoda-wall');
  // (the rail is the floor's edge too, from its underside up: no ledge under it either)
  wood(S, T.x0, under, edge, T.x1, top + P.wellRail.high, T.z0, 'pagoda-rail', true);
}

/** THE BALCONY's RAILING, inside its edge: a sill, a handrail, and posts only where one of the two ends. The thin uprights are drawn, not built. */
function railing(S: Site, floor: number): void {
  const { x0, z0, x1, z1 } = PAGODA.balcony, { thick: q, sill, hand, gap } = PAGODA.rail;
  const post = (x: number, z: number) => wood(S, x, floor, z, x + q, floor + hand[1], z + q, 'pagoda-rail', true);
  const stretch = (ax: number, az: number, bx: number, bz: number) => {
    wood(S, ax, floor, az, bx, floor + sill, bz, 'pagoda-rail', true);
    wood(S, ax, floor + hand[0], az, bx, floor + hand[1], bz, 'pagoda-rail', true);
  };
  for (const x of [x0, x1 - q]) for (const z of [z0, z1 - q]) post(x, z);
  post(gap[0] - q, z0);
  post(gap[1], z0);
  stretch(x0 + q, z0, gap[0] - q, z0 + q);
  stretch(gap[1] + q, z0, x1 - q, z0 + q);
  stretch(x0 + q, z1 - q, x1 - q, z1);
  stretch(x0, z0 + q, x0 + q, z1 - q);
  stretch(x1 - q, z0 + q, x1, z1 - q);
}
