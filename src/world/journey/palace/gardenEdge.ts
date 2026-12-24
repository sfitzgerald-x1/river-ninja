// WINTER's LOW WALL IN THE TEMPLE GARDEN: pale panels under a tiled top between the frozen lake and the sand garden, with one round gate in line with winter's door (the user,
// 2026-12-24: "Bring back winters cool wall with the circular entrace to the sand garden"). Open at both ends. Its place comes from `gardenPlan.ts` and is read
// when the garden is built, never while the modules load.
//
// It is all that is left of the edge that once ran round the battle's ground; the berserker's gatehouse that stood at the end of the avenue is gone too (the user:
// "Get ride of the gated building in the middle"), and his door stands in the outer wall like the others (`gardenDoors.ts`).
//
// Part of `buildTempleCourt`, called from there; the two files import each other, so nothing of templeCourt.ts may be read here while the module loads.
import { box3 } from '../../../core/math';
import { COPING } from './copings';
import { GARDEN_PLAN, type P2 } from './gardenPlan';
import { r3, type Site } from './templeCourt';

/** What the plan leaves to the building. */
export const EDGE_PARTS = {
  tag: 'garden-edge',
  /** the two posts of the round gate */
  postTag: 'garden-edge-gate',
  /** a post's width along the wall */
  post: 0.5,
  /** the lintel lies on both posts, this high */
  lintel: 0.4,
} as const;

export interface EdgeGate {
  /** the middle of its opening, on the wall's middle line */
  at: P2;
  /** the way through it, from the garden's middle outward */
  out: P2;
  /** its clear width and height */
  wide: number;
  high: number;
}
/** THE ROUND GATES in the wall, in the plan's order. */
export function edgeGates(): EdgeGate[] {
  const { gates, gateWide: wide, gateHigh: high } = GARDEN_PLAN.edge;
  return gates.map((at) => ({ at, out: [-1, 0], wide, high }));
}

/** The wall from z0 to z1. Its top sheds him and nobody runs along it: from up there the temple's wall, 11 m high here, would be in his reach. He gets past it through the gate,
 *  round its ends or with a leap over it. The gate is higher than the wall, so its posts and its lintel rise out of it. */
export function gardenEdge(S: Site): void {
  const { b } = S, E = GARDEN_PLAN.edge, K = EDGE_PARTS, half = E.thick / 2, a = r3(E.x - half), c = r3(E.x + half), top = r3(GARDEN_PLAN.floor + E.high), cut = r3(top - COPING.high);
  const low = (z0: number, z1: number) => {
    b.clearAround(a, z0, c, z1, 1.5, 1.5);
    b.solid(box3(a, r3(b.low(a, z0, c, z1) - 0.6), z0, c, cut, z1), 'stone', K.tag, { slideTop: true });
    b.solid(box3(a, cut, z0, c, top, z1), 'roof', K.tag, { slideTop: true });
  };
  let from: number = E.z0;
  for (const { at, wide, high } of edgeGates().sort((p, q) => p.at[1] - q.at[1])) {
    const s1 = r3(at[1] - wide / 2), s0 = r3(s1 - K.post), n0 = r3(at[1] + wide / 2), n1 = r3(n0 + K.post), head = r3(GARDEN_PLAN.floor + high);
    low(from, s0);
    for (const [p0, p1] of [[s0, s1], [n0, n1]]) b.solid(box3(a, r3(b.low(a, p0, c, p1) - 0.6), p0, c, head, p1), 'stone', K.postTag);
    b.solid(box3(a, head, s0, c, r3(head + K.lintel), n1), 'roof', K.tag, { slideTop: true });
    from = n1;
  }
  low(from, E.z1);
}
