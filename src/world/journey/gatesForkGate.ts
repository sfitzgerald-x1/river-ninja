// THE KEEPERS' GATE (leg 3's late structure; the user, 2026-12-22: "a progression gate in front of the parkour challenge ... that
// requires clearning the ronin on the left path AND a blue armored knight on the right path to open"). It bars the top switchback where
// both paths of the fork (gatesFork.ts) have met, before the slot gorge.
//
// The road runs through its middle, so he sees it from the front as he comes along. North, its post stands against the flank of the
// gorge's west rock; south, the bank down to the middle switchback is only 3.3 m high, so a rock wall runs along its edge and into the
// cliff: his two drops back to the knight lie before the gate. Nothing here can be climbed or rested on, and every top is at least 8.2 m
// over the road (the Mechanics Lead's wall rule; the highest foothold is measured on the built level, gatesForkGate.test.ts).
import { box3, type Box3 } from '../../core/math';
import { Parts } from './kit';
import type { JourneyCtx, LegStructures } from './types';

export const KEEPERS_GATE_ON = { on: true };

export const KEEPERS_GATE = {
  id: 9,
  /** the gate's plane, its opening along z (the road's middle there: z 426.8), and how high the opening is */
  x: [18.2, 19.6] as const,
  opening: { z0: 424.7, z1: 428.9, high: 5 },
  /** the leaves: thinner than the frame, `lap` m into it on every side */
  leaf: { x0: 18.7, x1: 19.1, lap: 0.05 },
  /** the north post, against the gorge's west rock (its flank at x 18.3, from z 428); the south post; how high the frame stands over the road */
  north: 430.1,
  south: 421.2,
  top: 8.6,
  /** the rock wall along the bank's edge: from the south post to the cliff, and its end built into it */
  wall: { z0: 421.2, z1: 422.4, x0: -0.6, end: { x1: 0.6, z1: 426 } },
  /** the ground both keepers stand on, for the line on the screen: the whole fork, from the split to this gate */
  court: { x0: 0, z0: 262, x1: 126, z1: 432 },
} as const;

export function journeyKeepersGate(ctx: JourneyCtx): { structures: LegStructures; bar: Box3[]; court: Box3 } {
  const G = KEEPERS_GATE;
  const P = new Parts(ctx.terrain, 3, 0);
  const road = P.hf.height((G.x[0] + G.x[1]) / 2, (G.opening.z0 + G.opening.z1) / 2);
  const top = Math.round((road + G.top) * 100) / 100;
  /** a piece of the lock from under the ground (or `from`) to the frame's top: never climbed, never rested on */
  const piece = (x0: number, z0: number, x1: number, z1: number, material: 'rock' | 'stone', tag: string, key: string, from?: number) =>
    Object.assign(P.solid(box3(x0, from ?? P.range(x0, z0, x1, z1).min - 0.6, z0, x1, top, z1), material, { tag, key }), { climbable: false, slideTop: true });
  piece(G.x[0], G.opening.z1, G.x[1], G.north, 'stone', 'keepers-gate', 'keepers-north');
  piece(G.x[0], G.south, G.x[1], G.opening.z0, 'stone', 'keepers-gate', 'keepers-south');
  piece(G.x[0], G.opening.z0, G.x[1], G.opening.z1, 'stone', 'keepers-gate', 'keepers-lintel', road + G.opening.high);
  piece(G.wall.x0, G.wall.z0, G.x[0], G.wall.z1, 'rock', 'cliff', 'keepers-wall');
  piece(G.wall.x0, G.wall.z1, G.wall.end.x1, G.wall.end.z1, 'rock', 'cliff', 'keepers-wall-end');
  P.clear(G.wall.x0 - 1, G.wall.z0 - 1, G.x[1] + 2, G.north + 1, { trees: true, undergrowth: true, zones: false });
  // (two leaves, meeting in the middle; each laps into the frame, so no crack is left when it is shut)
  const mid = (G.opening.z0 + G.opening.z1) / 2;
  const y0 = road - 0.3;
  const y1 = road + G.opening.high + G.leaf.lap;
  const bar = [box3(G.leaf.x0, y0, G.opening.z0 - G.leaf.lap, G.leaf.x1, y1, mid), box3(G.leaf.x0, y0, mid, G.leaf.x1, y1, G.opening.z1 + G.leaf.lap)];
  // (its floor band: from the lowest ground a keeper stands on to the road before the gate)
  const court = box3(G.court.x0, 40.5, G.court.z0, G.court.x1, road + 3, G.court.z1);
  return { structures: P.out, bar, court };
}
