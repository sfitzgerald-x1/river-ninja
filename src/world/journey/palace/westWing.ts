// I-1 (iv): THE WEST WING — S3's stair tower (hall → terrace), the storehouse quarter K6 (granary towers and alleys), the NW yard,
// S4's stairwell with G6 at its foot, and the west gap (inner gate 2) into his court. Fortress v2, stretched coordinates, every gate
// OPEN. Every barrier here stands at 89.2 (the barrier network's (b): within the shared table's reach of his court's walls, 81,
// which are standing places on main): 8.2 m over his walls, 16.7 over the terrace (72.5).
//
// The terrace (72.5) runs x −57 … −27, z 870 … 932 (the terrain coder's NW yard and the natural terrace). K6, the alleys, snake
// twice round four storehouses as the sheet drew them (see WEST.k6): squad 510 in the west alley, 511 in the north alley, so no
// floor cell sees both (tested). Storehouse G5 closes the alleys from the terrace's east strip (S3's exit, the TERRACE shrine, the
// terrace face's landing), so K6 is entered only by the south alley. The NW yard (optional; x −57 … −33.4, z 919.8 … 932): off the
// north alley by a door in K6's north wall. S4's stairwell carries the sheet's switchback (see WEST.s4).
import type { Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { LADDER, PalaceBuilder } from './kit';

export const WEST = {
  top: LADDER.barrierCourt,
  terrace: 72.5,
  /** S3, the roofed stair tower over the hall's north end: its passage x −37 … −32 (5 m), the flight z 864 … 870 (68 → 72.5: its top tread meets the terrace's edge; it starts 2 m into the hall, beside W5), the
   *  roof's underside 77.5 (5 m over the top tread), the blocks either side and the roof to 89.2 */
  s3: { x0: -42, x1: -28, z0: 866, z1: 876, pass: [-37, -32] as [number, number], flight: [864, 870] as [number, number], ceiling: 77.5 },
  /** K6, THE STOREHOUSE ALLEYS (the sheet's two snakes, the lead's ruling): the SOUTH ALLEY z 876 … 881 (S3's exit) → the WEST
   *  ALLEY x −57 … −51 (squad 510; its dead end z 894 … 898 is the reward nook) → the CROSS ALLEY z 890 … 894 → the EAST ALLEY
   *  x −39.5 … −35.5 → the RETURN ALLEY z 910 … 914, west → the CONNECTOR x −57 … −53 → the NORTH ALLEY z 914.8 … 918.8, east
   *  (squad 511) → G6. Storehouses G1, G2, G3 and G5 and the divider between the return and north alleys stand between them. */
  k6: { x0: -57, x1: -33.4, z0: 870, z1: 918.8 },
  g1: { x0: -51, x1: -33.4, z0: 881, z1: 890 },
  g2: { x0: -57, x1: -51, z0: 898, z1: 910 },
  g3: { x0: -51, x1: -39.5, z0: 894, z1: 910 },
  g5: { x0: -35.5, x1: -33.4, z0: 890, z1: 914.8 },
  divider: { x0: -53, x1: -35.5, z0: 914, z1: 914.8 },
  west: { x0: -58, x1: -57, z0: 869, z1: 935 },
  north: { z0: 918.8, z1: 919.8, door: [-50, -47] as [number, number] },
  /** S4's stairwell: its walls x −33.4 … −22 (west wall x −33.4 … −32.6 with G6 opening onto the north alley, z 914.8 … 918.8,
   *  head 77.5), z 903 … 935; its floor filled to the terrace (72.5). THE SWITCHBACK (as drawn): flight 1 '+z' x −32.6 … −27.6,
   *  z 919 … 924 (72.5 → 75.25), the landing x −32.6 … −22, z 924 … 928, flight 2 '−z' x −27.6 … −22, z 924 … 919 (75.25 → 78),
   *  the top landing x −27.6 … −22, z 909 … 919 at 78.1 to the gap */
  s4: { x0: -33.4, x1: -22, z0: 903, z1: 935, wall: 0.8, g6: { z0: 914.8, z1: 918.8, head: 77.5 }, f1: { x0: -32.6, x1: -27.6, z0: 919, z1: 924 }, landing: { z0: 924, z1: 928, y: 75.25 }, f2: { x0: -27.6, x1: -22, z0: 919, z1: 924 }, top: { z0: 909, z1: 919 } },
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
  // K6: its west wall (the trough beyond), its storehouses and the divider, its north wall with the NW yard's door
  b.block(W.west.x0, W.west.z0, W.west.x1, W.west.z1, T, 'stone', 'court-wall');
  for (const g of [W.g1, W.g2, W.g3, W.g5]) b.block(g.x0, g.z0, g.x1, g.z1, T, 'stone', 'granary');
  b.block(W.divider.x0, W.divider.z0, W.divider.x1, W.divider.z1, T, 'stone', 'court-wall');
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
  // THE SWITCHBACK: flight 1 north to the landing, flight 2 south from it to the top landing; the gap's sill. The top landing and
  // the sill stand at 78.1: between his wall's faces the terrain falls from his court's 78 to the gutter's 69, and its steep flank
  // stops a body walking in at exactly 78 (a wall just under the feet, uphill only)
  const F1 = S4.f1, F2 = S4.f2, Ld = S4.landing;
  b.stair('+z', F1.z0, F1.z1, F1.x0, F1.x1, Ld.y, 'walk-stair', W.terrace);
  // (the landing runs on north to the stairwell's wall: room to step back from its heavy, and no pit behind him to be swept into)
  b.block(F1.x0, Ld.z0, S4.x1, S4.z1 - 0.6, Ld.y, 'stone', 'stair-landing');
  b.stair('-z', F2.z0, F2.z1, F2.x0, F2.x1, 78, 'walk-stair', Ld.y);
  b.block(F2.x0, S4.top.z0, S4.x1, S4.top.z1, 78.1, 'stone', 'stair-landing');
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

/** THE LAST STAIR's PARTITION: a thin wall outside the top landing's west and south edges and flight 2's west side, up to the middle
 *  landing. Those faces stood 5.6 m over the well's floor: one jump and a pull-up took him past the stair's whole fight (closed: the
 *  captain's request and the lead's ruling 6007cd9f). No hold (`slideTop`). Its height is the real player's
 *  (the walk test: 500 tries from each start): from flight 1 he cleared 79.6 and 81 with an attack in the air (the
 *  spin's old lift), and without one his feet came within 6 cm of 81; nothing cleared 82.3. Built last (`palace.ts`), so no other piece's id moves. */
export const STAIR_PARTITION = { thick: 0.3, top: 82.3 };
export function partitionStair(level: Level): void {
  const b = new PalaceBuilder(level), S4 = WEST.s4, x = S4.f2.x0, z = S4.top.z0, P = STAIR_PARTITION;
  Object.assign(b.block(x - P.thick, z - P.thick, x, S4.f2.z1, P.top, 'stone', 'stair-partition'), { slideTop: true, runSide: true });
  Object.assign(b.block(x, z - P.thick, S4.x1, z, P.top, 'stone', 'stair-partition'), { slideTop: true, runSide: true });
}
