// I-1 (iii): THE GARDEN's WALLS AND WALKS, THE MOAT's WAYS OUT, AND THE HALL with W5 — fortress v2, stretched coordinates, every
// gate OPEN. The garden (K5, floor 68) is closed south by its wall ((ii)), west by the hall's east wall over the moat, east by the
// x 62 wall to the gorge's rock (86.2); W4 (70.5) is its south rampart from the hall's east wall to G3, up from the garden floor by
// two flights, with a door into the hall onto W5. The moat (the terrain coder's dry cut, floor 65, x −28 … −24, z 836 … 868) gets
// a flight out at each end and two flights up its garden bank. The hall (x −40 … −29, floor 68) stands between its west wall
// (sealing the pocket beyond, whose north side gets its own wall) and its east wall (81) with the drawbridge's doorway (open, the
// bridge down) at z 849 … 853; W5 (70.5) runs along its east wall either side of the doorway. Its half roof waits for the
// `slideTop` flag (a broad roof within a walk's reach is otherwise a standing place 6–7 m under the 81 walls); its north end is
// S3's ((iv)).
import type { Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { LADDER, PalaceBuilder } from './kit';

export const GARDEN = {
  w4: { x0: -28, x1: 28, z0: 833, z1: 836.5, flights: [-19.5, 25] },
  w4Door: { z0: 833.5, z1: 835.5, head: 73.5 },
  moat: { x0: -28, x1: -24, z0: 836, z1: 868, floor: 65, bank: [841, 862.75], bankX: [-25.3, -22] as [number, number] },
  east: { x0: 61.5, x1: 62.5, z0: 833, z1: 842 },
  /** a short wall across the strip between the x 62 wall's north end and the ridge east of it (68 → 89 over x 64 … 68): the east ward
   *  ends here, and the gorge pit's way back (the ramp, x 61 … 65, its foot at z 844) still comes out into the garden */
  strip: { x0: 62.5, x1: 68, z0: 841, z1: 842 },
  // (the lead's ruling: a 12 × 12 clear square, x −41 … −29 by z 836.5 … 849, for the heavy's set-piece; the drawbridge's doorway
  // north of it at z 854 … 858, where the garden's floor north of the pagoda (z > 852.75) meets the bridge's east end)
  hall: { x0: -41, x1: -29, z0: 833, z1: 869, west: [-42, -41] as [number, number], east: [-29, -28] as [number, number], over: 1, door: { z0: 854, z1: 858, head: 73 } },
  pocketNorth: { z0: 869, z1: 870 },
  /** W5: the hall's NORTH gallery only (the lead's ruling), with its flight; W4's door opens onto a 3 × 3.5 m LANDING at the
   *  hall's south-east corner (filled to the floor) with ONE 3.5 m flight west along the south wall */
  w5: { x0: -32, x1: -29, north: [858, 866] as [number, number], flight: 859.5, landing: { x0: -32, x1: -29, z0: 833, z1: 836.5 }, landingFlight: [-35.3, -32] as [number, number] },
};

/** THE HALL's ROOF (the lead's ruling): NOT A SOLID — drawn resting on the 13 m walls over the hall's south half (World Art, I-4).
 *  Its lowest point stands ≥ the hall's highest standable top (71.9: S3's lowest treads, inside the hall) + the shared table's
 *  Phase lip rise (6.69) + the body's height (1.7) = 80.29; it rests on the 81 walls. */
/** THE FROZEN LAKE's CROSSINGS (I-1 (iii-b)): one `lake-bridge` per crossing, a flush causeway at the shore's height (68.0, 0.3 m
 *  over the ice), filled down to it, landing on the island's side where that reaches 68.0 (the island: flat x −12 … −2, z 868 … 878
 *  at 69.0, its sides two 2 m cells down to the ice — the journey coder's record, the terrain coder's basin) */
export const LAKE_BRIDGES = [
  { name: 'east', x0: 1.1, x1: 5, z0: 872, z1: 876, top: 68 },
  { name: 'west', x0: -20.5, x1: -15.1, z0: 872, z1: 876, top: 68 },
];
/** the island's flat top (its fight ground: the three blades and the two whites, posted by the enemies coder) */
export const ISLAND_TOP = { x0: -12, x1: -2, z0: 868, z1: 878, y: 69.0 };

/** THE GARDEN's COURT (I-2's `court` and the whites' `leash`): its floor from the moat's bank to the foot of the east rise */
export const GARDEN_COURT = { x0: -22, z0: 836.5, x1: 38, z1: 900 };
export const HALL_ROOF = { x0: -41, x1: -28, z0: 833, z1: 851, y: 80.4 };
const ends = (b: PalaceBuilder, x: number, z0: number, z1: number, top: number) => b.low(x, z0, x + 1, z1) >= top - 0.5;

export function buildGarden(level: Level): Solid[] {
  const G = GARDEN;
  const b = new PalaceBuilder(level);
  const P = LADDER.barrierPagoda, S = LADDER.barrierSpine, deck = LADDER.deck;
  const H = G.hall;
  // THE HALL's WEST WALL (sealing the pocket), THE POCKET's NORTH WALL (from the hall's west wall to the rim), THE x 62 WALL north
  b.block(H.west[0], H.z0, H.west[1], H.z1, P, 'stone', 'court-wall');
  let wx = H.west[0];
  while (wx > -66 && !ends(b, wx - 1, G.pocketNorth.z0, G.pocketNorth.z1, P)) wx -= 1;
  b.block(wx, G.pocketNorth.z0, H.west[1], G.pocketNorth.z1, P, 'stone', 'court-wall');
  b.block(G.east.x0, G.east.z0, G.east.x1, G.east.z1, S, 'stone', 'court-wall');
  b.block(G.strip.x0, G.strip.z0, G.strip.x1, G.strip.z1, S, 'stone', 'court-wall');
  // THE HALL's EAST WALL (over the moat's hall-side face, down to the moat's floor) with the drawbridge's doorway (sill 68) and
  // W4's door at its south-east corner (at the deck's height)
  // (1 m higher than its neighbours: archer 3014 patrols the pagoda's ring, 11 m from it, and the garden's whites can be drawn there; thrown
  // up, one of them lifted the real player's feet to 79.6 m at this wall, the only thing between the garden and the hall while gate 4 is shut; the
  // Mechanics Lead, 2026-12-22. Whole, so that no step in it is a hold)
  const [e0, e1] = H.east, D = H.door, w = G.w4Door, E = P + G.hall.over;
  b.block(e0, H.z0, e1, w.z0, E, 'stone', 'court-wall');
  b.block(e0, w.z0, e1, w.z1, deck, 'stone', 'door-sill');
  b.slab(e0, w.head, w.z0, e1, E, w.z1, 'stone', 'lintel');
  b.block(e0, w.z1, e1, D.z0, E, 'stone', 'court-wall');
  b.block(e0, D.z0, e1, D.z1, LADDER.floor, 'stone', 'door-sill');
  b.slab(e0, D.head, D.z0, e1, E, D.z1, 'stone', 'lintel');
  b.block(e0, D.z1, e1, H.z1, E, 'stone', 'court-wall');
  // THE BRIDGE (G5 lowered: the drawbridge's leaf is I-2's): a deck at 68 over the moat and its garden bank
  b.slab(e1, LADDER.floor - 0.6, D.z0, G.moat.x1 + 2, LADDER.floor, D.z1, 'wood', 'bridge');
  // W5 (70.5): the NORTH gallery along the east wall (doorway → S3's tower), up from the hall's floor by a 3.5 m flight off its west side
  const w5 = G.w5;
  b.block(w5.x0, w5.north[0], w5.x1, w5.north[1], deck, 'stone', 'walk-deck');
  b.stair('+x', w5.x0 - 3.3, w5.x0, w5.flight, w5.flight + 3.5, deck, 'walk-stair');
  b.merlons(false, w5.north[0], w5.north[1], w5.x0, w5.x0 + 0.4, deck, [[w5.flight, w5.flight + 3.5]]);
  // W4's door's LANDING (3 × 3.5 m at 70.5, a solid mass to the floor: no hollow under it) and its ONE flight west along the
  // south wall; a broken parapet on the landing's open north side
  const Ld = w5.landing;
  b.block(Ld.x0, Ld.z0, Ld.x1, Ld.z1, deck, 'stone', 'walk-deck');
  b.stair('+x', w5.landingFlight[0], w5.landingFlight[1], Ld.z0, Ld.z1, deck, 'walk-stair');
  b.merlons(true, Ld.x0, Ld.x1, Ld.z1 - 0.4, Ld.z1, deck, [], 1.2, 0.6);

  // W4, THE GARDEN's SOUTH RAMPART (70.5): from the hall's east wall to G3; two flights up from the garden's floor
  // THE GARDEN's COURT ends at the foot of the gorge stair's rise (the lead's ruling: x 38); a rock inside it more than 2 m over
  // the floor goes (the K9 mechanism: out of the white assassins' reach)
  b.clearRocks(GARDEN_COURT.x0, GARDEN_COURT.z0, GARDEN_COURT.x1, GARDEN_COURT.z1, LADDER.floor, 2);
  // THE HALL's ROOF, drawn only (`Level.drawn`, #473): between the walls' inner faces, from its lowest point up to the walls' tops
  const R = HALL_ROOF, drawn = (level.drawn ??= []);
  drawn.push({ id: Math.max(0, ...drawn.map((d) => d.id)) + 1, kind: 'roof', box: box3(R.x0, R.y, R.z0, R.x1 - 1, LADDER.barrierPagoda + 1.5, R.z1), tag: 'palace-hall-roof' });
  // THE FROZEN LAKE's TWO CROSSINGS
  for (const B of LAKE_BRIDGES) b.block(B.x0, B.z0, B.x1, B.z1, B.top, 'wood', 'lake-bridge');
  const W4 = G.w4;
  b.block(W4.x0, W4.z0, W4.x1, W4.z1, deck, 'stone', 'walk-deck');
  const heads: [number, number][] = [];
  for (const fx of W4.flights) {
    b.stair('-z', W4.z1, W4.z1 + 3.3, fx - 1.5, fx + 1.5, deck, 'walk-stair');
    heads.push([fx - 1.5, fx + 1.5]);
  }
  b.merlons(true, W4.x0 + 4.5, W4.x1, W4.z1 - 0.4, W4.z1, deck, heads);
  // THE MOAT's WAYS OUT: a flight at its north end (4 m wide, to the garden's floor; its south end meets W4's face) and two flights
  // up its garden bank
  const M = G.moat;
  b.stair('+z', M.z1 - 4, M.z1, M.x0, M.x1, LADDER.floor, 'walk-stair');
  for (const bz of M.bank) {
    const flight = b.stair('+x', M.bankX[0], M.bankX[1], bz - 1.25, bz + 1.25, LADDER.floor, 'walk-stair');
    // (the head tread 1 cm under the lowest ground beside it: the garden falls 2–11 cm away from the bank's edge, so a tread at the
    // floor's own height stood proud of that ground, and a body set down there — a white assassin's arrival — was pushed half a
    // metre aside. `lips.test.ts` holds every piece of the palace to it)
    if (!flight.length) continue; // (the ground edit switched off, as stretch.test does: no moat, no flight)
    const head = flight.reduce((q, t) => (t.box.max.y > q.box.max.y ? t : q));
    const top = Math.min(LADDER.floor, b.low(M.bankX[1], bz - 1.65, M.bankX[1] + 0.4, bz + 1.65)) - 0.01;
    head.box = box3(head.box.min.x, head.box.min.y, head.box.min.z, head.box.max.x, top, head.box.max.z);
  }
  return b.added;
}

/** THE LANDING AT THE MOAT's NORTH STAIR: the moat is cut to z 869 and its stair ends at z 868, so behind the top tread stood a slot 1 m long
 *  and up to 3 m deep that held whoever fell into it (the world coder's trace, 2026-12-22). A plain landing from the hall's wall to the garden, 6 cm
 *  under its floor: under the ground wherever that is whole, so no lip. Built last of all (`palace.ts`): no built id moves. Its own tag: it is
 *  no wall-walk (`walk-deck` is one, for the graph and the courts). */
export function landMoatStair(level: Level): number {
  const M = GARDEN.moat;
  return new PalaceBuilder(level).block(M.x0, M.z1, -22, 870, LADDER.floor - 0.06, 'stone', 'moat-landing').id;
}

/** THE FLOOR ALONG THE AUDIENCE HALL's EAST WALL: the ground is known every 2 m, 68 at x -30 and 65 at x -28, where the moat behind the wall begins; so the
 *  last metre before the wall sloped down to 66.5, in the drawbridge's doorway too, and held whoever crept along there and did not jump (the palace bench, 2026-12-23).
 *  A plain strip to the wall, 6 cm under the floor like the moat's landing: no lip. Along the whole wall, under the gallery too, which goes when the hall moves
 *  (`hallFirst.ts`). Built with the late pieces (`palace.ts`). */
export const HALL_EDGE = { tag: 'hall-edge', x0: -30, z0: GARDEN.w5.landing.z1, top: LADDER.floor - 0.06 };
export function levelHallEdge(level: Level): void {
  const H = GARDEN.hall, E = HALL_EDGE;
  new PalaceBuilder(level).block(E.x0, E.z0, H.x1, H.z1, E.top, 'stone', E.tag);
}
