// THE BATTLE's EDGE IN THE BIGGER TEMPLE GARDEN, AND THE BERSERKER's GATEHOUSE: a garden wall with four round gates round the battle's ground, and at the end of
// the avenue a house that stands free of the walls: his gate, his yard, over them the archers' walk, and the stair up to it. Every place comes from
// `gardenBig.ts` and is read when the garden is built, never while the modules load.
//
// Part of `buildTempleCourt`, to be called from there; the two files will import each other, so nothing of templeCourt.ts may be read here while the module loads.
//
// WHAT IT LEANS ON: the south wall, the inner wall and the audience hall's corner, where the edge ends. The gatehouse leans on nothing: the garden goes on
// behind it, so its yard has a back wall of its own.
import { box3 } from '../../../core/math';
import { SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { GARDEN_BIG } from './gardenBig';
import { GARDEN_PLAN, type P2, type Rect } from './gardenPlan';
import { LADDER } from './kit';
import { COURT, flight, r3, stepped, type Site } from './templeCourt';

/** What the plan leaves to the building. */
export const EDGE_PARTS = {
  tag: 'garden-edge',
  /** the two posts of a round gate */
  postTag: 'garden-edge-gate',
  /** a post's width along the wall */
  post: 0.5,
  /** the lintel lies on both posts, this high */
  lintel: 0.4,
  /** the archers' walk: air between its floor and its ceiling */
  walkRoom: 3.5,
  /** a pier in the middle of the yard's back wall, inside and outside: without them each of its faces is one plain run of 14 m or more toward the inner wall */
  pier: { deep: 0.5, wide: 1 },
} as const;

export interface EdgeGate {
  /** the middle of its opening, on the wall's middle line */
  at: P2;
  /** the way out of the battle's ground through it */
  out: P2;
  /** its clear width and height */
  wide: number;
  high: number;
}
/** THE FOUR ROUND GATES in the edge, in the plan's order. */
export function edgeGates(): EdgeGate[] {
  const { gates, gateWide: wide, gateHigh: high } = GARDEN_BIG.edge;
  return gates.map((at) => ({ at, out: at[0] === GARDEN_BIG.ground.x0 ? [-1, 0] : [1, 0], wide, high }));
}

// ---------------------------------------------------------------------------------------------- the edge
/** A piece of garden wall, its tiles from `cut` up. Neither part gives hold or footing, and nobody runs along it: a plain wall carries him from 1.5 m on, on its
 *  outer face as well. */
function wall(S: Site, r: Rect, cut: number, top: number): void {
  const { b } = S, { tag } = EDGE_PARTS;
  b.clearAround(r.x0, r.z0, r.x1, r.z1, 1.5, 1.5);
  b.solid(box3(r.x0, r3(b.low(r.x0, r.z0, r.x1, r.z1) - 0.6), r.z0, r.x1, cut, r.z1), 'stone', tag, { slideTop: true });
  b.solid(box3(r.x0, cut, r.z0, r.x1, top, r.z1), 'roof', tag, { slideTop: true });
}
/** ALL THAT IS LEFT OF IT: the piece beside the archers' stair (the user's four doors, 24 Dec: nothing stands between the garden's middle and its seasons). As high as the walk's
 *  parapet, and like it one shedding piece from under the walk's floor up: with a plain part at his feet he would vault it. */
function edge(S: Site): void {
  const { avenue: A, edge: E, gatehouse: { x: face, head, walk, stair } } = GARDEN_BIG, half = E.thick / 2;
  wall(S, { x0: stair.x0, z0: r3(A.z0 - half), x1: face, z1: r3(A.z0 + half) }, head, r3(walk.top + COURT.parapet.high));
}

// ---------------------------------------------------------------------------------------------- the gatehouse
/** Up to the gate's head the yard's walls; on them the walk, closed behind and at both ends, and behind it solid stone up to the roof, so that nothing up there
 *  is hollow. */
function gatehouse(S: Site): void {
  const { b } = S, H = GARDEN_BIG.gatehouse, F = H.front, Y = H.yard, W = H.walk, { head } = H, p = COURT.parapet, D = COURT.berserker, tag = 'berserker-yard', deck = 'archers-walk';
  const g0 = r3(H.z - H.half), g1 = r3(H.z + H.half), ceiling = r3(W.top + EDGE_PARTS.walkRoom), inner = r3(H.x + p.thick), landing = H.stair.z1;
  b.clearAround(H.x, F.z0, H.back, F.z1);
  b.removeDecor((d) => d.kind !== 'mist' && d.pos.x > H.x && d.pos.x < H.back && d.pos.z > F.z0 && d.pos.z < F.z1);
  // round the yard: the front on either side of the gate, the two sides, the pier before the outer wall
  b.block(H.x, F.z0, Y.x0, g0, head, 'stone', tag);
  b.block(H.x, g1, Y.x0, F.z1, head, 'stone', tag);
  b.block(Y.x0, F.z0, Y.x1, Y.z0, head, 'stone', tag);
  b.block(Y.x0, Y.z1, Y.x1, F.z1, head, 'stone', tag);
  const P = EDGE_PARTS.pier, m = (Y.z0 + Y.z1) / 2;
  b.block(r3(Y.x1 - P.deep), r3(m - P.wide / 2), Y.x1, r3(m + P.wide / 2), head, 'stone', tag);
  // its back wall, from the ground up to under the roof, and the pier outside. (The pier's own top would be a perch: it sheds him)
  b.block(Y.x1, F.z0, H.back, F.z1, ceiling, 'stone', tag);
  b.block(H.back, r3(m - P.wide / 2), r3(H.back + P.deep), r3(m + P.wide / 2), ceiling, 'stone', tag).slideTop = true;
  // round the walk: its two ends and its back. They are the yard's ceiling where the walk's floor is not
  b.slab(H.x, head, F.z0, W.x1, ceiling, W.z0, 'stone', tag);
  // (its north end is open: there the raised path of the spring begins, on the same height. In front the parapet runs on)
  b.slab(inner, head, W.z1, W.x1, W.top, F.z1, 'stone', deck);
  b.slab(H.x, head, W.z1, inner, r3(W.top + p.high), F.z1, 'stone', 'archers-parapet').slideTop = true;
  b.slab(W.x1, head, F.z0, Y.x1, ceiling, F.z1, 'stone', tag);
  // the walk's floor, open to the stair's landing. (The parapet is that floor's edge too, from its underside up: a floor's edge flush under a wall is a ledge
  // he hangs on)
  b.slab(H.x, head, W.z0, W.x1, W.top, landing, 'stone', deck);
  b.slab(inner, head, landing, W.x1, W.top, W.z1, 'stone', deck);
  b.slab(H.x, head, landing, inner, r3(W.top + p.high), W.z1, 'stone', 'archers-parapet').slideTop = true;
  // the shut leaves
  const back = r3(H.x + D.door);
  b.block(H.x, g0, back, H.z, head, 'wood', D.tag);
  b.block(H.x, H.z, back, g1, head, 'wood', D.tag);
  // THE ROOF, one strip to a course, down from the back to the front: whoever comes down on it slides into the avenue
  const n = Math.ceil((H.back - H.x) / SLIDE_TOP_MAX_WIDTH - 1e-9), wide = (H.back - H.x) / n;
  stepped(S, { x0: H.x, z0: F.z0, x1: H.back, z1: F.z1 }, 'z', r3(ceiling + COURT.eave), Array.from({ length: n }, (_, i): [number, number] => [wide, i]));
}

/** HIS WAY UP TO THE ARCHERS along the avenue's south wall: a flight and its landing, solid to the ground. From the landing he walks straight into the walk. */
function archersStair(S: Site): void {
  const { b } = S, { x: face, stair: R, walk: { top } } = GARDEN_BIG.gatehouse, foot = GARDEN_PLAN.floor, n = Math.ceil((top - foot) / LADDER.riser - 1e-9);
  const y0 = r3(b.low(R.x0, R.z0, face, R.z1) - 0.6);
  S.stairs.push({ name: "archers' stair", foot, top, steps: flight(S, R, '+x', n, foot, top, y0, 'stone') });
  b.solid(box3(R.x1, y0, R.z0, face, top, R.z1), 'stone', 'court-stair');
}

// ---------------------------------------------------------------------------------------------- the build
export function gardenEdge(S: Site): void {
  edge(S);
  gatehouse(S);
  archersStair(S);
}
