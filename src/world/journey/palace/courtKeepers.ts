// THE PEOPLE OF THE TEMPLE's GARDEN, ITS GATE AND ITS TWO SHRINES: lists only, no solids. `garrison.ts`, `gates.ts`, `graph.ts` and `shrines.ts` read them through
// templeCourt.ts. Every place comes from `gardenPlan.ts`, or is measured from the pagoda's middle there: a thing that moves takes its people along. This file
// imports nothing of templeCourt.ts (that one passes these lists on). Heights are the ones the palace is built at.
import type { BarredGate } from '../../../core/contract';
import { box3, yawOf, type Box3 } from '../../../core/math';
import { GARDEN_PLAN as P } from './gardenPlan';
import type { GarrisonPost } from './garrison';

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const FLOOR: number = P.floor;
/** the floor of the pagoda's balcony, and how high the space over it counts: whoever hovers a metre over it is inside too */
const BALCONY = 72.765, OVER = 77.3;
/** a box measured from the pagoda's middle */
const byPagoda = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box3 =>
  box3(r3(P.pagoda[0] + x0), y0, r3(P.pagoda[1] + z0), r3(P.pagoda[0] + x1), y1, r3(P.pagoda[1] + z1));

/** The garden's space: the ground inside its walls. It begins half a metre under the floor, as every court does: the gates' code reads the floor from it. */
export const COURT_SPACE: Readonly<Record<'x0' | 'z0' | 'x1' | 'z1' | 'y0' | 'y1', number>> = { x0: P.bounds.x0, z0: P.bounds.z0, x1: P.bounds.x1, z1: P.bounds.z1, y0: FLOOR - 0.5, y1: OVER };

/** the grille's bar stands this far inside the gatehouse's face, and is this thick */
const BAR = { z0: r3(P.gate.z + 0.2), z1: r3(P.gate.z + 0.7) };
/** THE GARDEN's GATE. Number 4 is still the drawbridge's in `PALACE_GATES` (G5): with the court built, the grille takes that record's place. */
export const COURT_GATE: BarredGate = {
  id: 4,
  look: 'portcullis',
  bar: [box3(P.gate.x0, FLOOR, BAR.z0, P.gate.x1, 76.5, BAR.z1)],
  // (the garden's bounds, ended at the bar: whoever stands behind the shut grille is not in the garden)
  court: box3(COURT_SPACE.x0, COURT_SPACE.y0, COURT_SPACE.z0, COURT_SPACE.x1, COURT_SPACE.y1, BAR.z0),
  groups: [530],
  // (THE THREE KEEPERS by name: the ronin, the berserker, the sorceress; her archers need not fall)
  keepers: true,
  only: [3080, 3081, 3084],
};

/** they all face the way in */
const facing = (x: number, z: number) => r3(yawOf({ x: P.wayIn[0] - x, y: 0, z: P.wayIn[1] - z }));
const post = (id: number, cls: GarrisonPost['class'], x: number, y: number, z: number, walk?: true): GarrisonPost => ({ id, space: 'K5', group: 530, class: cls, at: [r3(x), r3(y), r3(z)], yaw: facing(x, z), ...(walk ? { walk } : {}) });
const onBalcony = (id: number, cls: GarrisonPost['class'], dx: number, dz: number) => post(id, cls, P.pagoda[0] + dx, BALCONY, P.pagoda[1] + dz, true);

/** THE SORCERESS's CLASS: the Mechanics Lead's stand-in until the class `sorceress` is on main. Then this one word changes. */
const SORCERESS: GarrisonPost['class'] = 'sorcerer';
/** how far before his gate the berserker stands: outside its doors' swing, and room for a body behind him */
const BEFORE_HIS_GATE = 2.5;

/** THE GARDEN's SIX, one group (ids 3080, 3081, 3084 … 3087 and group 530 are used nowhere else in `src`): three keepers in three places, so that he moves
 *  through the whole garden. */
export const COURT_POSTS: readonly GarrisonPost[] = [
  // the ronin on the bridge's crown, its middle to the whole metre
  post(3080, 'wanderer', (P.bridge.x0 + P.bridge.x1) / 2, P.floor + P.bridge.crown, Math.round((P.bridge.z0 + P.bridge.z1) / 2)),
  // the berserker before his gate in the east wall
  post(3081, 'berserker', P.berserkerGate.x - BEFORE_HIS_GATE, P.floor, P.berserkerGate.z),
  // the sorceress on the balcony's north-east corner, and her three archers
  onBalcony(3084, SORCERESS, 8.7, 7.3),
  onBalcony(3085, 'archer', 8.7, 0),
  onBalcony(3086, 'archer', 8.7, 4),
  onBalcony(3087, 'archer', 5, 7.3),
];

/** nobody fights this near to the entrance shrine */
const SHRINE_CLEAR = 15;
/** how deep the strips along the shrine's circle are: at half a metre they leave out at most 0.4 m of ground beyond it */
const STRIP = 0.5;
/** THE GROUND THEY ALL FIGHT HIM ON: the whole garden, its water, bridge and balcony too, but for the circle round the entrance shrine. Beside the circle it lies in
 *  strips along x, each cut where the circle is widest in it, so that no corner reaches in. The boxes touch and never overlap. */
export const GARDEN_GROUND: readonly Box3[] = (() => {
  const B = P.bounds, [sx, sz] = P.shrines.entrance, end = sz + SHRINE_CLEAR, out: Box3[] = [];
  const piece = (x0: number, z0: number, x1: number, z1: number) => { if (x1 > x0 && z1 > z0) out.push(box3(x0, r3(P.lake.bed - 0.5), z0, x1, OVER, z1)); };
  for (let z0: number = B.z0; z0 < end; z0 += STRIP) {
    const z1 = Math.min(z0 + STRIP, end), off = Math.max(z0 - sz, sz - z1, 0), half = off < SHRINE_CLEAR ? Math.sqrt(SHRINE_CLEAR * SHRINE_CLEAR - off * off) : 0;
    piece(B.x0, z0, r3(sx - half), z1);
    piece(r3(sx + half), z0, B.x1, z1);
  }
  piece(B.x0, end, B.x1, B.z1);
  return out;
})();
/** The same, in the form `courtBattle.ts` reads: all six are one company on one ground. */
export const COURT_GROUNDS: readonly { ids: number[]; ground: readonly Box3[] }[] = [{ ids: COURT_POSTS.map((p) => p.id), ground: GARDEN_GROUND }];

/** Here the sorceress fights once she has come down. Read by `courtBattle.ts`. */
export const SORCERESS_DUEL: Box3 = box3(P.duel.x0, FLOOR - 0.5, P.duel.z0, P.duel.x1, FLOOR + 3.5, P.duel.z1);
/** THE DOORSTEP THAT CALLS HER DOWN (the Mechanics Lead, 2026-12-23): he comes into the pagoda over it. It reaches 5 m out from the door: from the door itself
 *  he is up there in 1.63 s at the soonest, and she needs two. FROM HER DUEL SHE LOOKS THROUGH THE OPEN DOOR UP THE STAIR: no wall helps there, only her rule that she
 *  casts at nobody inside the pagoda. Read by nothing in the game yet. */
export const SORCERESS_CALLED: Box3 = byPagoda(5.9, FLOOR, 1.4, 10.9, FLOOR + 3, 3.94);
/** Where on the balcony her archers may stand (the middle of their feet): all of it, as a ring of four strips between the railing and the upper room. Read by
 *  nothing in the game yet. */
export const ARCHERS_KEEP_TO: readonly Box3[] = (() => {
  const out = { x: 9, z: 7.6 }, room = { x: 5.6, z: 4.6 }, y0 = 72.5;
  return [
    byPagoda(-out.x, y0, room.z, out.x, OVER, out.z),
    byPagoda(-out.x, y0, -out.z, out.x, OVER, -room.z),
    byPagoda(room.x, y0, -room.z, out.x, OVER, room.z),
    byPagoda(-out.x, y0, -room.z, -room.x, OVER, room.z),
  ];
})();

/** The resume point at the entrance, on the floor beside the way in. Its number is the GARDEN GATE shrine's (`shrines.ts`): it takes that one's place.
 *  `toward`: the way on, which he faces when he wakes there. */
export const ENTRANCE_SHRINE = { id: 23, x: P.shrines.entrance[0] as number, y: FLOOR, z: P.shrines.entrance[1] as number, toward: [P.path[2][0], P.path[2][1]] as [number, number] };

/** THE FORECOURT SHRINE's place with the garden built (its number stays): on the landing at the great stair's head, before the screens' opening. Nobody walks past it. */
export const COURT_HEAD_SHRINE = { id: 25, x: P.shrines.behindTheGate[0] as number, y: 78, z: P.shrines.behindTheGate[1] as number };
