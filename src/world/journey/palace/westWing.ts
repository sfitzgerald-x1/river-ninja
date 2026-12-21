// I-1 (iv): THE WEST WING — S3's stair tower (hall → terrace), the storehouse quarter K6 (granary towers and alleys), the NW yard,
// S4's stairwell with G6 at its foot, and the west gap (inner gate 2) into his court. Fortress v2, stretched coordinates, every gate
// OPEN. Every barrier here stands at 89.2 (the barrier network's (b): within the shared table's reach of his court's walls, 81,
// which are standing places on main): 8.2 m over his walls, 16.7 over the terrace (72.5).
//
// The terrace (72.5) runs x −57 … −27, z 870 … 932 (the terrain coder's NW yard and the natural terrace). K6, the alleys:
//   the SOUTH ALLEY z 876 … 881 (S3's exit at its east end) → the WEST ALLEY x −57 … −51 (squad 510) → the NORTH ALLEY z 913 … 917
//   → the YARD x −45 … −34.4 (squad 511) → G6 in the stairwell's west wall. Granary G1 (x −51 … −33.4, z 881 … 893) and G3 (x −51 …
//   −45, z 893 … 913.5, with a collapsed nook off the west alley: the reward) stand between the two squads, so no floor cell sees both
//   (the enemies coder's rule; tested); the yard's east side is closed by a wall (x −34.4 … −33.4, z 893 … 903) so the terrace's
//   east strip (S3's exit, the TERRACE shrine, the terrace face's landing) reaches K6 only by the south alley.
// The NW yard (optional; x −57 … −33.4, z 918 … 932): off the north alley by a door in K6's north wall.
import type { Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { LADDER, PalaceBuilder } from './kit';

export const WEST = {
  top: LADDER.barrierCourt,
  terrace: 72.5,
  /** S3, the roofed stair tower over the hall's north end: its passage x −37 … −32 (5 m), the flight z 864 … 870 (68 → 72.5: its top tread meets the terrace's edge; it starts 2 m into the hall, beside W5), the
   *  roof's underside 77.5 (5 m over the top tread), the blocks either side and the roof to 89.2 */
  s3: { x0: -42, x1: -28, z0: 866, z1: 876, pass: [-37, -32] as [number, number], flight: [864, 870] as [number, number], ceiling: 77.5 },
  k6: { x0: -57, x1: -33.4, z0: 870, z1: 917.5 },
  g1: { x0: -51, x1: -33.4, z0: 881, z1: 893 },
  g3: { x0: -51, x1: -45, z0: 893, z1: 913.5, nook: { x0: -51, x1: -48, z0: 901, z1: 905 } },
  yardEast: { x0: -34.4, x1: -33.4, z0: 893, z1: 903 },
  west: { x0: -58, x1: -57, z0: 869, z1: 935 },
  north: { z0: 917.5, z1: 918.5, door: [-55, -52] as [number, number] },
  /** S4's stairwell: its walls x −33.4 … −22 (west wall x −33.4 … −32.6 with G6, z 911 … 915, head 77.5), z 903 … 935; its floor
   *  filled to the terrace (72.5); the flight '+x' x −30 … −23, z 908.5 … 913.5 (72.5 → 78), its top landing to the gap */
  s4: { x0: -33.4, x1: -22, z0: 903, z1: 935, wall: 0.8, g6: { z0: 911, z1: 915, head: 77.5 }, flight: { x0: -30, x1: -23, z0: 908.5, z1: 913.5 } },
  /** the west gap in his court's west wall (inner gate 2: old 809 … 812 + 100) */
  gap: { z0: 909, z1: 912 },
};

export function buildWestWing(level: Level): Solid[] {
  const W = WEST;
  const b = new PalaceBuilder(level);
  const T = W.top;
  // S3: two blocks either side of the passage, the flight, the roof
  const S3 = W.s3;
  b.block(S3.x0, S3.z0, S3.pass[0], S3.z1, T, 'stone', 'stair-tower');
  b.block(S3.pass[1], S3.z0, S3.x1, S3.z1, T, 'stone', 'stair-tower');
  b.stair('+z', S3.flight[0], S3.flight[1], S3.pass[0], S3.pass[1], W.terrace, 'walk-stair', LADDER.floor);
  b.slab(S3.pass[0], S3.ceiling, S3.z0, S3.pass[1], T, S3.z1, 'stone', 'stair-tower');
  // K6: its west wall (the trough beyond), its granaries, the yard's east wall, its north wall with the NW yard's door
  b.block(W.west.x0, W.west.z0, W.west.x1, W.west.z1, T, 'stone', 'court-wall');
  b.block(W.g1.x0, W.g1.z0, W.g1.x1, W.g1.z1, T, 'stone', 'granary');
  const G3 = W.g3, N = G3.nook;
  b.block(G3.x0, G3.z0, G3.x1, N.z0, T, 'stone', 'granary');
  b.block(N.x1, N.z0, G3.x1, N.z1, T, 'stone', 'granary');
  b.block(G3.x0, N.z1, G3.x1, G3.z1, T, 'stone', 'granary');
  b.block(W.yardEast.x0, W.yardEast.z0, W.yardEast.x1, W.yardEast.z1, T, 'stone', 'court-wall');
  b.block(W.west.x1, W.north.z0, W.north.door[0], W.north.z1, T, 'stone', 'court-wall');
  b.block(W.north.door[1], W.north.z0, W.s4.x0, W.north.z1, T, 'stone', 'court-wall');
  b.slab(W.north.door[0], W.terrace + 3.5, W.north.z0, W.north.door[1], T, W.north.z1, 'stone', 'lintel');
  // S4's stairwell: west wall with G6 (open), south wall (to his court's corner post) and its east closer, north wall; the floor
  const S4 = W.s4, g6 = S4.g6, wx1 = S4.x0 + S4.wall;
  b.block(S4.x0, S4.z0, wx1, g6.z0, T, 'stone', 'court-wall');
  b.block(S4.x0, g6.z1, wx1, S4.z1, T, 'stone', 'court-wall');
  b.slab(S4.x0, g6.head, g6.z0, wx1, T, g6.z1, 'stone', 'gatehouse');
  b.block(S4.x0, S4.z0, -21.3, S4.z0 + 0.6, T, 'stone', 'court-wall');
  b.block(-22, S4.z0 + 0.6, -21.3, 906, T, 'stone', 'court-wall');
  b.block(wx1, S4.z1 - 0.6, S4.x1, S4.z1, T, 'stone', 'court-wall');
  b.block(wx1, S4.z0 + 0.6, S4.x1, S4.z1 - 0.6, W.terrace, 'stone', 'stairwell-floor');
  const F = S4.flight;
  b.stair('+x', F.x0, F.x1, F.z0, F.z1, 78, 'walk-stair', W.terrace);
  // the top landing and the gap's sill at 78.1: between his wall's faces the terrain falls from his court's 78 to the gutter's 69,
  // and its steep flank stops a body walking in at exactly 78 (a wall just under the feet, uphill only); 0.1 m over it he walks
  // in and steps down onto his floor
  b.block(F.x1, F.z0, S4.x1, F.z1, 78.1, 'stone', 'stair-landing');
  b.block(S4.x1, W.gap.z0, -20.8, W.gap.z1, 78.1, 'stone', 'door-sill');
  // THE WEST GAP: his court's west wall (#371 on seed 1) shortened IN PLACE to the gap's north side; its south piece a new solid
  const w = level.solids.find((q) => q.tag === 'temple-wall' && Math.abs(q.box.min.x - -22) < 1e-6 && Math.abs(q.box.max.x - -21.4) < 1e-6 && q.box.min.z < W.gap.z0 && q.box.max.z > W.gap.z1);
  if (w) {
    const B = w.box;
    b.solid(box3(B.min.x, B.min.y, B.min.z, B.max.x, B.max.y, W.gap.z0), w.material, w.tag ?? 'temple-wall').group = w.group;
    b.reshape(w, box3(B.min.x, B.min.y, W.gap.z1, B.max.x, B.max.y, B.max.z));
  }
  return b.added;
}
