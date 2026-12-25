// THE PAGODA IN THE MIDDLE OF THE TEMPLE's GARDEN: solids only, built by `buildTempleCourt` (templeCourt.ts) as its part 'pagoda'. Helpers and the site come from there; the
// two files import each other, so nothing of templeCourt.ts may be read here while the module loads, only inside functions.
import type { Solid } from '../../../core/contract';
import { box3, type Box3, type Vec3 } from '../../../core/math';
import { pagodaRoofs } from '../../slideTop';
import { STRETCH_OF } from '../../stretchRecord';
import { GARDEN_PLAN } from './gardenPlan';
import { LADDER, PALACE_BY } from './kit';
import { MAINS, mid, moveDecor, r3, removeSolids, reshape, type Site } from './templeCourt';

/** EVERY MEASURE of the pagoda that is not main's own. Its middle is `GARDEN_PLAN.pagoda`; every x and z here is counted FROM THAT MIDDLE (`pagodaAt` gives them in
 *  the level), so that it moves by that one line. The heights of its floors and the outer faces of its rooms are read from main's pieces. */
export const PAGODA = {
  /** THE STOREY ON THE SECOND ROOF stops him this far before its drawn wall: so little of that roof is left to him that the slide-off always finds the edge
   *  (World Construction, on the lowest roof when it still shed: 0 of 10,584 put back, against 64 of 11,858). The storey on the balcony needs none */
  collar: 0.34,
  /** how thick the walls of both rooms are */
  wall: 0.3,
  balcony: { x0: -9.4, z0: -8, x1: 9.4, z1: 8 },
  /** nothing else stands this near to the balcony's outline: he fights and runs all the way round it */
  free: 3,
  /** THE WAY UP: door and stair lie in one line, from `z0` to the upper room's north wall, so that the camera behind him follows without a turn */
  stair: { x0: -3.3, x1: 3.5, z0: 1.4, steps: 17 },
  door: { head: 71.4, /** ITS TWO SHUT LEAVES, the only solids with this tag, flush with the wall's outer face and as thick as it: shut in the level as it is built, and shut in spring, summer and winter
   *  (the captain, 24 Dec: nobody of those seasons follows him in, and the battle began again while he stood in there). Whoever opens the door for autumn takes them out, and puts them back when the player is out */ tag: 'pagoda-door' },
  upperDoor: { z0: -3.6, z1: -1, head: 75.765 },
  /** along the stairwell's south edge, over the stair only: from the stair's foot to the east wall he may drop or jump through */
  wellRail: { high: 0.9, thick: 0.15 },
  /** LOW: the archers shoot over it (their bow is at 1.35; at 0.95 it cost them a tenth of the way), and the camera looks over it from his shoulder, 1.5 m over
   *  his feet: with the handrail at 1.5 to 1.65 the lens jumped to his back wherever he stood beside it */
  rail: { thick: 0.2, sill: 0.3, hand: [0.6, 0.7] as [number, number] },
  /** THE SHUTTERS ROUND THE BALCONY (the captain, 24 Dec: from outside he got up there, and its height alone is no hindrance), the only solids with this tag: one on each side close outside the railing, from the underside of
   *  its floor up to the height of the eave, and A LID of four boards from their tops in under main's eave, which ends 1.9 m short of the balcony's edge. So shut they leave no sill, and their top lies 9.4 m over the garden, where
   *  nobody gets to. They go all together with the door, and then the balcony is open to the sky over its railing as before; the Sorceress waits behind them */
  shutter: { tag: 'pagoda-shutter', thick: 0.2, under: 0.2 },
} as const;

/** `PAGODA`'s places as they stand in the level */
export function pagodaAt() {
  const [x, z] = GARDEN_PLAN.pagoda, { balcony: B, stair: T, upperDoor: D } = PAGODA;
  return {
    x, z,
    balcony: { x0: r3(x + B.x0), z0: r3(z + B.z0), x1: r3(x + B.x1), z1: r3(z + B.z1) },
    stair: { x0: r3(x + T.x0), x1: r3(x + T.x1), z0: r3(z + T.z0) },
    upperDoor: { z0: r3(z + D.z0), z1: r3(z + D.z1) },
  };
}

/** THE PAGODA, main's, MOVED BY ONE OFFSET, and with it its drawn record and the archer who stands on its first roof. Eight of its eleven pieces stay whole (ids,
 *  sizes and heights kept, all roofs shedding since `flagPagoda`); the ground storey, the lowest roof and the second storey become two rooms, a stair between
 *  them and an open balcony. The biggest piece of each of the three keeps main's id. */
export function pagoda(S: Site): void {
  const { level, b } = S, pieces = level.solids.filter((s) => s.tag === 'pagoda').sort((p, q) => p.box.min.y - q.box.min.y), roofs = pagodaRoofs(level);
  if (roofs.length !== 6 || pieces.length !== 11) throw new Error(`the temple's garden: the pagoda has ${pieces.length} pieces, ${roofs.length} of them roofs, not 11 and 6`);
  const A = pagodaAt(), R = roofs[0].box, at = mid(R), dx = r3(A.x - at.x), dz = r3(A.z - at.z);
  const to = (p: Vec3): Vec3 => ({ x: r3(p.x + dx), y: p.y, z: r3(p.z + dz) });

  // (its archer: whoever is posted on the first roof, by place)
  const rec = STRETCH_OF.get(level);
  for (const e of level.spawns.enemies) {
    if (e.pos.x < R.min.x || e.pos.x > R.max.x || e.pos.z < R.min.z || e.pos.z > R.max.z || Math.abs(e.pos.y - R.max.y) > 0.1) continue;
    e.pos = to(e.pos);
    if (e.patrol) e.patrol = e.patrol.map(to);
    if (rec) (rec.replaced ??= []).push({ kind: 'enemy', id: e.id, by: PALACE_BY });
  }

  const B = A.balcony, f = PAGODA.free;
  b.clearAround(B.x0, B.z0, B.x1, B.z1, f, f);
  // (what is only drawn too, under the balcony and round it: main's garden lantern stood here)
  b.removeDecor((d) => d.kind !== 'pagoda' && d.kind !== 'mist' && d.pos.x > B.x0 - f && d.pos.x < B.x1 + f && d.pos.z > B.z0 - f && d.pos.z < B.z1 + f && d.pos.y < R.min.y);
  removeSolids(S, (s) => s.tag === 'pagoda-foot');
  for (const s of pieces) reshape(S, s, { min: to(s.box.min), max: to(s.box.max) });

  const [ground, ring, upper] = pieces, second = roofs[1];
  const above = pieces.filter((s) => Math.abs(s.box.min.y - second.box.max.y) < 0.002), c = PAGODA.collar;
  if (ring !== roofs[0] || above.length !== 1) throw new Error(`the temple's garden: the pagoda's pieces do not lie storey, roof, storey, or ${above.length} storeys stand on its second roof`);
  const W = above[0].box;
  reshape(S, above[0], box3(r3(W.min.x - c), W.min.y, r3(W.min.z - c), r3(W.max.x + c), W.max.y, r3(W.max.z + c)));

  const y0 = r3(ring.box.min.y);
  rooms(S, ground, ring, upper);
  railing(S, ring.box.max.y);
  const { thick: q, under: u } = PAGODA.shutter, e = second.box, y1 = e.min.y, board = (x0: number, a: number, z0: number, x1: number, z1: number) => wood(S, x0, a, z0, x1, y1, z1, PAGODA.shutter.tag);
  for (const [x0, z0, x1, z1] of [[B.x0 - q, B.z0 - q, B.x0, B.z1 + q], [B.x1, B.z0 - q, B.x1 + q, B.z1 + q], [B.x0, B.z0 - q, B.x1, B.z0], [B.x0, B.z1, B.x1, B.z1 + q]]) board(x0, y0, z0, x1, z1);
  // (the lid, `u` m in under the eave)
  const lid = { x0: e.min.x + u, z0: e.min.z + u, x1: e.max.x - u, z1: e.max.z - u };
  for (const [x0, z0, x1, z1] of [[B.x0, B.z0, lid.x0, B.z1], [lid.x1, B.z0, B.x1, B.z1], [lid.x0, B.z0, lid.x1, lid.z0], [lid.x0, lid.z1, lid.x1, B.z1]]) board(x0, y1 - q, z0, x1, z1);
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
  const { b } = S, G = ground.box, U = upper.box, P = PAGODA, A = pagodaAt(), T = A.stair, t = P.wall, D = A.upperDoor, B = A.balcony;
  const floor = LADDER.floor, under = r3(ring.box.min.y), top = r3(ring.box.max.y), head = r3(U.max.y);
  // (inner faces: the lower room's and the upper room's)
  const g = { x0: r3(G.min.x + t), z0: r3(G.min.z + t), x1: r3(G.max.x - t), z1: r3(G.max.z - t) };
  const u = { x0: r3(U.min.x + t), z0: r3(U.min.z + t), x1: r3(U.max.x - t), z1: r3(U.max.z - t) };
  // THE STAIR's NORTH SIDE is exactly the upper room's north wall: a floor that stood out by millimetres under that wall would carry him along it over the stairwell
  const north = u.z1;
  // (main's foot stands 0.6 m under the level court; were the ground lower anywhere, everything here would go down to it)
  const low = b.low(G.min.x, G.min.z, G.max.x, G.max.z), foot = r3(low < G.min.y ? low - 0.6 : G.min.y);

  // THE LOWER ROOM: its floor is the garden's own ground. South wall, north wall, west wall, and the east wall round its door
  const gx0 = G.min.x, gx1 = G.max.x, gz0 = G.min.z, gz1 = G.max.z;
  becomes(S, ground, box3(gx0, foot, gz0, gx1, under, g.z0), 'pagoda-wall');
  wood(S, gx0, foot, g.z1, gx1, under, gz1, 'pagoda-wall');
  wood(S, gx0, foot, g.z0, g.x0, under, g.z1, 'pagoda-wall');
  wood(S, g.x1, foot, g.z0, gx1, under, T.z0, 'pagoda-wall');
  wood(S, g.x1, foot, north, gx1, under, g.z1, 'pagoda-wall');
  wood(S, g.x1, P.door.head, T.z0, gx1, under, north, 'pagoda-wall');
  const seam = r3((T.z0 + north) / 2);
  wood(S, g.x1, foot, T.z0, gx1, P.door.head, seam, P.door.tag);
  wood(S, g.x1, foot, seam, gx1, P.door.head, north, P.door.tag);
  // (solid behind the stair's head, and between the stair and the north wall, where a slot of 0.6 m would stay)
  wood(S, g.x0, foot, T.z0, T.x0, under, north, 'pagoda-wall');
  // THE WALL NORTH OF THE STAIR runs from the foot to the upper room's top in ONE piece, and the one east of the stairwell from under the floor: a floor's edge
  // flush under a wall is a ledge to him, and he hung there (92 of 486 drops round the stairwell, with nowhere to climb to)
  wood(S, U.min.x, foot, north, U.max.x, head, U.max.z, 'pagoda-wall');
  wood(S, g.x0, foot, U.max.z, g.x1, under, g.z1, 'pagoda-wall');
  wood(S, g.x0, foot, north, U.min.x, under, U.max.z, 'pagoda-wall');
  wood(S, U.max.x, foot, north, g.x1, under, U.max.z, 'pagoda-wall');

  // THE STAIR: even steps, one solid mass, each running on to the stair's head (`flight` would give them the great stair's tag)
  const n = P.stair.steps, run = (T.x1 - T.x0) / n, rise = (top - floor) / n;
  S.stairs.push({ name: 'pagoda stair', foot: floor, top, steps: Array.from({ length: n }, (_, k) => wood(S, T.x0, foot, T.z0, T.x1 - run * k, k === n - 1 ? top : floor + rise * (k + 1), north, 'pagoda-stair')) });

  // THE BALCONY's AND THE UPPER ROOM's FLOOR, one level, in the pieces the stairwell, its rail and the two walls that run through leave. It never sheds, out to its
  // outline on all four sides: no closing wall is near enough for a hold on its edge to help him
  const edge = r3(T.z0 - P.wellRail.thick), out = r3(U.max.z);
  becomes(S, ring, box3(B.x0, under, B.z0, B.x1, top, edge), 'pagoda-floor');
  wood(S, B.x0, under, out, B.x1, top, B.z1, 'pagoda-floor');
  wood(S, B.x0, under, edge, T.x0, top, north, 'pagoda-floor');
  wood(S, B.x0, under, north, U.min.x, top, out, 'pagoda-floor');
  wood(S, T.x1, under, edge, B.x1, top, T.z0, 'pagoda-floor');
  wood(S, U.max.x, under, T.z0, B.x1, top, out, 'pagoda-floor');

  // THE UPPER ROOM
  const ux0 = U.min.x, ux1 = U.max.x, uz0 = U.min.z;
  becomes(S, upper, box3(ux0, top, uz0, ux1, head, u.z0), 'pagoda-wall');
  wood(S, ux0, top, u.z0, u.x0, head, u.z1, 'pagoda-wall');
  wood(S, u.x1, top, u.z0, ux1, head, D.z0, 'pagoda-wall');
  wood(S, u.x1, top, D.z1, ux1, head, T.z0, 'pagoda-wall');
  wood(S, u.x1, under, T.z0, ux1, head, north, 'pagoda-wall');
  wood(S, u.x1, P.upperDoor.head, D.z0, ux1, head, D.z1, 'pagoda-wall');
  // (the rail is the floor's edge too, from its underside up: no ledge under it either)
  wood(S, T.x0, under, edge, T.x1, top + P.wellRail.high, T.z0, 'pagoda-rail', true);
}

/** THE BALCONY's RAILING, inside its edge and closed all the way round: a sill, a handrail, and a post at each corner. The thin uprights are drawn, not built. */
function railing(S: Site, floor: number): void {
  const { x0, z0, x1, z1 } = pagodaAt().balcony, { thick: q, sill, hand } = PAGODA.rail;
  const post = (x: number, z: number) => wood(S, x, floor, z, x + q, floor + hand[1], z + q, 'pagoda-rail', true);
  const stretch = (ax: number, az: number, bx: number, bz: number) => {
    wood(S, ax, floor, az, bx, floor + sill, bz, 'pagoda-rail', true);
    wood(S, ax, floor + hand[0], az, bx, floor + hand[1], bz, 'pagoda-rail', true);
  };
  for (const x of [x0, x1 - q]) for (const z of [z0, z1 - q]) post(x, z);
  stretch(x0 + q, z0, x1 - q, z0 + q);
  stretch(x0 + q, z1 - q, x1 - q, z1);
  stretch(x0, z0 + q, x0 + q, z1 - q);
  stretch(x1 - q, z0 + q, x1, z1 - q);
}
