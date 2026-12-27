// THE PEOPLE OF THE TEMPLE's GARDEN, ITS GATE AND ITS TWO SHRINES: lists only, no solids. `garrison.ts`, `gates.ts`, `graph.ts` and `shrines.ts` read them through
// templeCourt.ts. Every place comes from `gardenPlan.ts`, or is measured from the pagoda's middle there: a thing that moves takes its people along. This file
// imports nothing of templeCourt.ts (that one passes these lists on). Heights are the ones the palace is built at.
import type { BarredGate } from '../../../core/contract';
import { box3, yawOf, type Box3 } from '../../../core/math';
import { GARDEN_PLAN as P, type P2 } from './gardenPlan';
import type { GarrisonPost } from './garrison';

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const FLOOR: number = P.floor;
/** the floor of the pagoda's balcony, and how high the space over it counts: whoever hovers a metre over it is inside too */
const BALCONY = 72.765, OVER = 77.3;
/** a box measured from the pagoda's middle */
const byPagoda = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box3 =>
  box3(r3(P.pagoda[0] + x0), y0, r3(P.pagoda[1] + z0), r3(P.pagoda[0] + x1), y1, r3(P.pagoda[1] + z1));

/** The garden's space: the battle's ground between the walls, and in the east as far as the berserker's yard: a gate's court has to cover the posts of all its keepers.
 *  It begins half a metre under the floor, as every court does: the gates' code reads the floor from it. (The ice lies lower; keepers count at any height.) */
export const COURT_SPACE: Readonly<Record<'x0' | 'z0' | 'x1' | 'z1' | 'y0' | 'y1', number>> = { x0: P.ground.x0, z0: P.ground.z0, x1: P.berserkerGate.yard.x1, z1: P.ground.z1, y0: FLOOR - 0.5, y1: OVER };

/** the grille's bar stands this far inside the gatehouse's face, and is this thick */
const BAR = { z0: r3(P.gate.z + 0.2), z1: r3(P.gate.z + 0.7) };
/** THE GARDEN's GATE. Number 4 is still the drawbridge's in `PALACE_GATES` (G5): with the court built, the grille takes that record's place. */
export const COURT_GATE: BarredGate = {
  id: 4,
  look: 'portcullis',
  bar: [box3(P.gate.x0, FLOOR, BAR.z0, P.gate.x1, 76.5, BAR.z1)],
  // (the garden's space, ended at the bar: whoever stands behind the shut grille is not in the garden)
  court: box3(COURT_SPACE.x0, COURT_SPACE.y0, COURT_SPACE.z0, COURT_SPACE.x1, COURT_SPACE.y1, BAR.z0),
  groups: [530],
  // (THE THREE KEEPERS by name: the ronin, the berserker, the sorceress; the archers need not fall)
  keepers: true,
  only: [3080, 3081, 3084],
};

/** `to`: the point he faces; without one, the way in */
const post = (id: number, cls: GarrisonPost['class'], x: number, y: number, z: number, { to = P.wayIn, walk }: { to?: P2; walk?: true } = {}): GarrisonPost =>
  ({ id, space: 'K5', group: 530, class: cls, at: [r3(x), r3(y), r3(z)], yaw: r3(yawOf({ x: to[0] - x, y: 0, z: to[1] - z })), ...(walk ? { walk } : {}) });
const onBalcony = (id: number, cls: GarrisonPost['class'], dx: number, dz: number) => post(id, cls, P.pagoda[0] + dx, BALCONY, P.pagoda[1] + dz, { walk: true });
const GATE = P.berserkerGate;
const [walkSouth, walkNorth] = GATE.walk.archers;
const onWalk = (id: number, [x, z]: P2) => post(id, 'archer', x, GATE.walk.top, z, { walk: true, to: [(P.open.x0 + P.open.x1) / 2, (P.open.z0 + P.open.z1) / 2] });

/** THE SORCERESS's CLASS: the Mechanics Lead's stand-in until the class `sorceress` is on main. Then this one word changes. */
const SORCERESS: GarrisonPost['class'] = 'sorcerer';
/** how far behind his gate the berserker stands, from the leaves' face in the wall */
const BEHIND_HIS_GATE = 3;

/** THE GARDEN's EIGHT, one group (ids 3080, 3081, 3084 … 3089 and group 530 are posted nowhere else in `src`): three keepers in three places, so that he moves
 *  through the whole garden, and five archers. */
export const COURT_POSTS: readonly GarrisonPost[] = [
  // the ronin on the ice, beside the bridge
  post(3080, 'wanderer', P.ronin[0], P.lake.ice, P.ronin[1]),
  // the berserker in his yard, behind the shut leaves and facing them
  post(3081, 'berserker', GATE.x + BEHIND_HIS_GATE, P.floor, GATE.z, { to: [GATE.x, GATE.z] }),
  // the sorceress on the balcony's north-east corner, two of her archers beside her and one on the moon-viewing platform by the lake: each where she stands as autumn opens (gardenGroups.ts)
  onBalcony(3084, SORCERESS, 8.7, 7.3),
  onBalcony(3085, 'archer', 6.4, 7.3),
  post(3086, 'archer', (P.bowStand.x0 + P.bowStand.x1) / 2, P.floor + P.bowStand.high, (P.bowStand.z0 + P.bowStand.z1) / 2 - 1.2, { walk: true }),
  onBalcony(3087, 'archer', 8.7, 3.3),
  // two archers on the walk over the berserker's gate, facing the open ground
  onWalk(3088, walkSouth),
  onWalk(3089, walkNorth),
];

/** THE GROUND THEY ALL FIGHT HIM ON, seen from above (the Mechanics Lead): the plan's `ground` with every floor on it, the ice, the spring lake, the bridge and the
 *  pagoda inside and out among them; the avenue; and the berserker's gatehouse with its walk and its yard, for a battle takes nobody whose post lies off its ground.
 *  Not in it: the terrace with its two flights, and gate 3's passage, which opens onto the upper one. So he can rest up there, and the fight's edge runs along the
 *  terrace's foot. At the garden wall round it the battle ends. The fewest boxes that do it: they touch and never overlap. */
export const GARDEN_GROUND: readonly Box3[] = (() => {
  const B = P.ground, A = P.avenue, { up, floor: T, down: D } = P.terrace, Y = GATE.yard, y0 = r3(Math.min(P.lake.ice, P.shallow.bed) - 0.5);
  const piece = (x0: number, z0: number, x1: number, z1: number) => box3(x0, y0, z0, x1, OVER, z1);
  return [
    // west and east of the terrace, from the south wall to the inner wall
    piece(B.x0, B.z0, T.x0, B.z1),
    piece(T.x1, B.z0, B.x1, B.z1),
    // behind it, on either side of the upper flight and gate 3's gatehouse
    piece(T.x0, B.z0, up.x0, T.z0),
    piece(up.x1, B.z0, T.x1, T.z0),
    // before it, on either side of the lower flight
    piece(T.x0, T.z1, D.x0, D.z1),
    piece(D.x1, T.z1, T.x1, D.z1),
    // from the steps' foot to the inner wall
    piece(T.x0, D.z1, T.x1, B.z1),
    // the avenue with the stair up to the walk
    piece(A.x0, A.z0, A.x1, A.z1),
    // the gatehouse from its face on, and the yard; the walk lies over them
    piece(A.x1, Y.z0, Y.x1, Y.z1),
  ];
})();
/** The same as a company's: all eight on one ground. */
export const COURT_GROUNDS: readonly { ids: number[]; ground: readonly Box3[] }[] = [{ ids: COURT_POSTS.map((p) => p.id), ground: GARDEN_GROUND }];

/** Here the sorceress fights once she has come down. Read by `courtBattle.ts`. */
export const SORCERESS_DUEL: Box3 = box3(P.duel.x0, FLOOR - 0.5, P.duel.z0, P.duel.x1, FLOOR + 3.5, P.duel.z1);
/** THE DOORSTEP THAT CALLS HER DOWN (the Mechanics Lead, 2026-12-23): he comes into the pagoda over it. It reaches 5 m out from the door: from the door itself
 *  he is up there in 1.63 s at the soonest, and she needs two. FROM HER DUEL SHE LOOKS THROUGH THE OPEN DOOR UP THE STAIR: no wall helps there, only her rule that she
 *  casts at nobody inside the pagoda. Read by nothing in the game yet. */
export const SORCERESS_CALLED: Box3 = byPagoda(5.9, FLOOR, 1.4, 10.9, FLOOR + 3, 3.94);
/** Where on the balcony her archers may stand (the middle of their feet): the ring between the railing and the upper room without its south-east part. FROM THERE THEY
 *  LOOK THROUGH THE UPPER DOOR DOWN THE INNER STAIR: beside the door as far north as `door`, for from z -3 to there they still see whoever stands on its highest step.
 *  Read by nothing in the game yet. */
export const ARCHERS_KEEP_TO: readonly Box3[] = (() => {
  const out = { x: 9, z: 7.6 }, room = { x: 5.6, z: 4.6 }, corner = 6, door = -1, y0 = 72.5;
  return [
    byPagoda(-out.x, y0, room.z, out.x, OVER, out.z),
    byPagoda(-out.x, y0, -out.z, corner, OVER, -room.z),
    byPagoda(room.x, y0, door, out.x, OVER, room.z),
    byPagoda(-out.x, y0, -room.z, -room.x, OVER, room.z),
  ];
})();

/** where the path comes down from the terrace: its first point at or past the lower flight's foot */
const [footX, footZ] = P.path.find(([, z]) => z >= P.terrace.down.z1)!;
/** The resume point at the entrance, on the terrace, outside the battle's ground. Its number is the GARDEN GATE shrine's (`shrines.ts`): it takes that one's
 *  place. `toward`: the way on, down the steps into the garden, which he faces when he wakes there. */
export const ENTRANCE_SHRINE = { id: 23, x: P.shrines.entrance[0] as number, y: P.terrace.top as number, z: P.shrines.entrance[1] as number, toward: [footX, footZ] as [number, number] };

/** THE FORECOURT SHRINE's place with the garden built (its number stays): on the landing at the great stair's head, before the screens' opening. Nobody walks past it. */
export const COURT_HEAD_SHRINE = { id: 25, x: P.shrines.behindTheGate[0] as number, y: 78, z: P.shrines.behindTheGate[1] as number };
