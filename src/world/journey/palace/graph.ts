// THE PALACE FORTRESS AS A GRAPH (I-1 (G); for the enemies coder): its spaces — courts, corridors, halls, stairs and the wall-walks —
// and the links between them: the gates (each with the I-2 gate that bars it and the court whose floor squad lifts it), the doors,
// the open ways, the WALK edges (every built way up from a court onto its wall-walk: a flight or a rubble ramp, found in the level
// itself, so enemies use exactly what is built) and the two PARKOUR links (`climb`: the terrace face, the slot gorge). Stretched
// coordinates. A space's `box` is its FLOOR band (floor − 0.5 … floor + 3, cut below a wall-walk's deck where one stands over the
// footprint): the `court` box I-2's gates count members in. Walks have their deck's band (deck − 0.2 … + 2).
// THE VALLEY'S LIFT: the palace is built at its own heights and then goes up in one piece (`northLift.ts`). The graph goes up with it: during the
// build it gives the old heights, on the finished level the lifted ones.
import type { Level, Solid } from '../../../core/contract';
import type { Box3 } from '../../../core/math';
import { box3 } from '../../../core/math';
import { DRILL_YARD } from './drillYard';
import { ARROW_WALK } from './arrowWalk';
import { FORECOURT } from './forecourt';
import { GARDEN, GARDEN_COURT } from './garden';
import { HALL_FIRST, hallIsFirst } from './hallIsFirst';
import { INNER_MAZE_ON } from './innerMaze';
import { LADDER } from './kit';
import { GARDEN_PLAN } from './gardenPlan';
import { COURT_GATE, COURT_SPACE, courtStands } from './templeCourt';
import { WEST } from './westWing';
import { tunnelStands, YARD_TUNNEL } from './yardTunnel';

export type FortSpaceKind = 'court' | 'corridor' | 'hall' | 'stair' | 'walk' | 'yard';
export interface FortSpace {
  id: string;
  name: string;
  kind: FortSpaceKind;
  /** the floor's (or the deck's) band over the whole footprint */
  box: Box3;
  /** the footprint's parts where it is not one rectangle (the alleys, W1's two runs, W5's gallery and landing) */
  parts?: Box3[];
  optional?: true;
  /** the boss's own space: nothing of the palace's enters it */
  boss?: true;
}
export type FortLinkKind = 'gate' | 'door' | 'open' | 'walk' | 'climb';
export interface FortLink {
  a: string;
  b: string;
  kind: FortLinkKind;
  /** the opening, the flight or ramp, or the parkour line's span */
  at: Box3;
  /** the I-2 gate that bars it (its BarredGate record, when built) and the space whose floor squad lifts it */
  barred?: { gate: string; opensWith: string };
  /** enemies path along it (every link but the parkour) */
  enemies: boolean;
  note?: string;
}
export interface FortGraph {
  spaces: FortSpace[];
  links: FortLink[];
  ways: { main: string[]; walks: string[]; gorge: string[]; terrace: string[] };
}

const band = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number) => box3(x0, y0, z0, x1, y1, z1);
const floorBand = (x0: number, z0: number, x1: number, z1: number, floor: number, top = floor + 3) => band(x0, z0, x1, z1, floor - 0.5, top);

/** The palace's spaces, as built (the sheet's table; its `court` boxes as the built pieces moved them). `first`: the hall before the lane. */
function spaces(first: boolean): FortSpace[] {
  const D = DRILL_YARD, A = ARROW_WALK, G = GARDEN, W = WEST, F = FORECOURT, fl = LADDER.floor, deck = LADDER.deck;
  const deckBand = (x0: number, z0: number, x1: number, z1: number) => band(x0, z0, x1, z1, deck - 0.2, deck + 2);
  const below = deck - 0.1; // a floor band under a wall-walk standing over its footprint
  const w1a = deckBand(D.w1.west[0], D.w1.z0, D.w1.west[1], D.w1.z1), w1b = deckBand(D.w1.east[0], D.w1.z0, D.w1.east[1], D.w1.z1);
  const w5a = deckBand(G.w5.x0, G.w5.north[0], G.w5.x1, G.w5.north[1]), w5b = deckBand(G.w5.landing.x0, G.w5.landing.z0, G.w5.landing.x1, G.w5.landing.z1);
  const k6 = W.k6;
  const alleys = [
    floorBand(k6.x0, 876, k6.x1, W.g1.z0, W.terrace), // the south alley (S3's exit)
    floorBand(k6.x0, W.g1.z0, W.g1.x0, W.g2.z0, W.terrace), // the west alley (squad 510; the reward nook at its dead end)
    floorBand(W.g3.x0, W.g1.z1, W.g5.x0, W.g3.z0, W.terrace), // the cross alley
    floorBand(W.g3.x1, W.g3.z0, W.g5.x0, W.g3.z1, W.terrace), // the east alley
    floorBand(k6.x0, W.g3.z1, W.g5.x0, W.divider.z0, W.terrace), // the return alley
    floorBand(k6.x0, W.divider.z0, W.divider.x0, W.divider.z1, W.terrace), // the connector
    floorBand(k6.x0, W.divider.z1, k6.x1, k6.z1, W.terrace), // the north alley (squad 511) to G6
  ];
  const S4 = W.s4, H = HALL_FIRST;
  const laneX = first ? H.laneFrom : A.lane.x0;
  const lane = [floorBand(laneX, A.lane.z0, A.lane.x1, A.lane.z1, fl, below), floorBand(A.w3.x1, A.lane.z1, A.lane.x1, A.w3.z1, fl, below)];
  // (the flight from the hall's way out stands in the lane)
  if (first) lane.push(floorBand(H.flight.x[0], A.lane.z1, H.flight.x[1], A.w3.z1, fl, below));
  const [hx0, hz0, hx1, hz1] = H.hall, [fx0, fz0, fx1, fz1] = H.forecourt, [sx0, sz0, sx1, sz1] = H.stairHall;
  const hall: FortSpace[] = first
    ? [
      // (its box spans both parts; the court ends at gate 5's bar, `placeGates`, so the forecourt is not in it)
      { id: 'HALL', name: 'the audience hall', kind: 'hall', box: floorBand(hx0, fz0, hx1, hz1, fl, below), parts: [floorBand(hx0, hz0, hx1, hz1, fl, below), floorBand(fx0, fz0, fx1, fz1, fl, below)] },
      { id: 'STAIRHALL', name: 'the room before the stair', kind: 'hall', box: floorBand(sx0, sz0, sx1, sz1, fl) },
      { id: 'W5', name: "the hall's landing (W5)", kind: 'walk', box: w5b },
    ]
    : [
      { id: 'HALL', name: 'the audience hall', kind: 'hall', box: floorBand(G.hall.x0, G.hall.z0, G.hall.x1, G.hall.z1, fl, below) },
      { id: 'W5', name: "the hall's gallery (W5)", kind: 'walk', box: deckBand(G.w5.x0, G.w5.landing.z0, G.w5.x1, G.w5.north[1]), parts: [w5a, w5b] },
    ];
  return [
    { id: 'K0', name: 'the gate box', kind: 'court', box: band(14.6, 752, 37.4, 788, 62.5, 71.0) },
    { id: 'K1', name: 'the stable yard', kind: 'court', box: band(-41, 752, 13.5, 787.8, 62.5, 71.0), optional: true },
    { id: 'K2', name: 'the water yard', kind: 'court', box: band(38.5, 752, 61.5, 787.8, 62.5, 71.0), optional: true },
    { id: 'KD', name: 'the drill yard', kind: 'court', box: floorBand(D.floor.x0, D.floor.z0, D.floor.x1, D.floor.z1, fl, below) },
    { id: 'W1', name: 'the gate gallery (W1)', kind: 'walk', box: deckBand(D.w1.west[0], D.w1.z0, D.w1.east[1], D.w1.z1), parts: [w1a, w1b] },
    { id: 'W2', name: 'the drill rampart (W2)', kind: 'walk', box: deckBand(D.w2.x0, D.w2.z0, D.w2.x1, D.w2.z1) },
    // (the lane, and its floor east of W3 up to G3's passage: x 28 … 40, z 828 … 831.5)
    { id: 'K3', name: 'the Arrow Walk', kind: 'corridor', box: floorBand(laneX, A.lane.z0, A.lane.x1, A.w3.z1, fl, below), parts: lane },
    { id: 'W3', name: "the archers' gallery (W3)", kind: 'walk', box: deckBand(first ? H.galleryFrom : A.w3.x0, A.w3.z0, A.w3.x1, A.w3.z1) },
    { id: 'W4', name: "the garden's rampart (W4)", kind: 'walk', box: deckBand(G.w4.x0, G.w4.z0, G.w4.x1, G.w4.z1) },
    { id: 'K5', name: 'the garden of still water', kind: 'court', box: floorBand(GARDEN_COURT.x0, GARDEN_COURT.z0, GARDEN_COURT.x1, GARDEN_COURT.z1, 67.7, below) },
    ...hall,
    { id: 'S3', name: 'the hall stair', kind: 'stair', box: band(W.s3.pass[0], W.s3.flight[0], W.s3.pass[1], W.s3.z1, fl - 0.5, W.terrace + 3) },
    { id: 'TERRACE', name: "the terrace's east strip", kind: 'yard', box: floorBand(k6.x1, 870, -27, S4.z0, W.terrace) },
    { id: 'K6', name: 'the storehouse alleys', kind: 'court', box: floorBand(k6.x0, 876, k6.x1, k6.z1, W.terrace), parts: alleys },
    { id: 'NW', name: 'the NW yard', kind: 'court', box: floorBand(k6.x0, W.north.z1, k6.x1, 932, W.terrace), optional: true },
    { id: 'K7', name: "S4's stairwell", kind: 'stair', box: band(S4.x0 + S4.wall, S4.z0 + 0.6, S4.x1, S4.z1 - 0.6, W.terrace - 0.5, 81) },
    { id: 'K8', name: 'his court', kind: 'court', box: floorBand(F.court.x0 + 0.6, F.court.z0, F.court.x1 - 0.6, F.court.z1 - 0.5, F.floor) },
    { id: 'K9', name: 'the upper ward', kind: 'court', box: floorBand(22, 916, 60, 954, 78) },
    // (the sheet's outline of the shell's east ward, 50 × 148 beyond the x 62 wall: its floor 60 … 68)
    { id: 'EW', name: 'the east ward', kind: 'court', box: band(62.5, 752, 112.5, 900, 59.5, 71.0), optional: true },
    { id: 'BOSS', name: "his hall (the Shogun's courtyard)", kind: 'hall', box: band(-18, 936, 18, 960, 77.5, 86), boss: true },
  ];
}

/** The fixed links: gates, doors, open ways and the parkour. */
function fixedLinks(first: boolean, tunnel: boolean): FortLink[] {
  const D = DRILL_YARD, A = ARROW_WALK, G = GARDEN, W = WEST, F = FORECOURT, fl = LADDER.floor, deck = LADDER.deck;
  const S4 = W.s4, bar = F.gate.bar;
  const L = (a: string, b: string, kind: FortLinkKind, at: Box3, extra: Partial<FortLink> = {}): FortLink => ({ a, b, kind, at, enemies: kind !== 'climb', ...extra });
  const gate = (gateId: string, opensWith: string) => ({ barred: { gate: gateId, opensWith } });
  // (with the hall before the lane, G-D's passage leads to the hall's door and the drawbridge into the room before the stair)
  const afterGD = first ? 'HALL' : 'K3', overBridge = first ? 'STAIRHALL' : 'HALL', out = HALL_FIRST.wayOut;
  const stairMouth = band(W.s3.pass[0], W.s3.flight[0] - 0.5, W.s3.pass[1], W.s3.flight[0] + 0.5, fl - 0.5, W.s3.ceiling);
  const links: FortLink[] = [
    L('K0', 'K1', 'door', band(13.5, 768.5, 14.6, 771.5, 62.5, 66.5), { note: "W0's west gate (optional yard)" }),
    L('K0', 'K2', 'door', band(37.4, 768.5, 38.5, 771.5, 62.5, 66.5), { note: "W0's east gate (optional yard)" }),
    L('K0', 'KD', 'gate', band(24.98, 787.8, 31.02, 790.6, 67.5, D.sanmon.lintel), { ...gate('G-SANMON', 'K0'), note: 'the sanmon: a portcullis' }),
    ...(INNER_MAZE_ON.on ? [] : [L('K0', 'W1', 'door', band(D.w1Door.x0, 785.8, D.w1Door.x1, 788.6, D.w1Door.landing - 0.2, D.w1Door.head), { ...gate('W1-DOOR', 'K0'), note: "W1's tower door, up the stair in K0 (x 17 … 22) to its landing; lifts with G-SANMON" })]),
    // POSTERN (gate 12) removed on the user's word: east wall is flush plain stone.
    L('KD', afterGD, 'gate', band(D.gd.passage[0], D.gd.z0, D.gd.passage[1], D.gd.z1, 67.5, D.gd.head), { ...gate('G-D', 'KD'), note: "G-D, the drill gatehouse's portcullis" }),
    L('W2', afterGD, 'door', band(D.gd.passage[0], D.gd.w2Door[0], D.gd.x1, D.gd.z1, fl - 0.5, D.gd.doorHead), { ...gate('W2-DOOR', 'KD'), note: "W2's door through G-D's east jamb (x −32 … −31, z 819 … 821, at the deck) onto its passage, and the passage north to the lane; lifts with G-D" }),
    L('K3', 'K5', 'gate', band(A.g3.passage[0], A.g3.z0, A.g3.passage[1], A.g3.z1, 67.5, A.g3.head), { ...gate('G3', 'K3'), note: "G3's barred doors" }),
    ...(first ? [] : [L('W4', 'W5', 'door', band(G.hall.east[0], G.w4Door.z0, G.hall.east[1], G.w4Door.z1, deck - 0.2, G.w4Door.head), { ...gate('W4-DOOR', 'K5'), note: "W4's door into the hall onto W5's landing; lifts with G5" })]),
    L('K5', overBridge, 'gate', band(G.hall.east[0], G.hall.door.z0, G.moat.x1 + 2, G.hall.door.z1, fl - 0.5, G.hall.door.head), { ...gate('G5', 'K5'), note: 'the drawbridge over the dry moat' }),
    ...(first
      ? [
        L('HALL', 'K3', 'gate', band(out.x[0], out.z[0], out.x[1], out.z[1], out.y[0], out.y[1]), { ...gate('G-H', 'HALL'), note: "the hall's way out: from its landing down a flight into the lane" }),
        L('STAIRHALL', 'S3', 'open', stairMouth, { note: "the hall stair's mouth" }),
      ]
      : [L('HALL', 'S3', 'gate', stairMouth, { ...gate('G-H', 'HALL'), note: "the burning barricade at the hall stair's mouth" })]),
    L('S3', 'K6', 'open', band(W.s3.pass[0], W.s3.z1 - 0.5, W.k6.x1, W.s3.z1 + 0.5, W.terrace - 0.5, W.terrace + 3), { note: "S3's exit into K6's south alley" }),
    L('S3', 'TERRACE', 'open', band(W.k6.x1, W.s3.z1 - 0.5, W.s3.pass[1], W.s3.z1 + 0.5, W.terrace - 0.5, W.terrace + 3), { note: "S3's exit onto the terrace's east strip" }),
    L('K6', 'TERRACE', 'open', band(W.k6.x1 - 0.5, 876, W.k6.x1 + 0.5, W.g1.z0, W.terrace - 0.5, W.terrace + 3), { note: "the south alley's east end (the TERRACE shrine's side)" }),
    L('K6', 'NW', 'door', band(W.north.door[0], W.north.z0, W.north.door[1], W.north.z1, W.terrace - 0.5, W.terrace + 3), { note: "the NW yard's door in K6's north wall (optional)" }),
    L('K6', 'K7', 'gate', band(S4.x0, S4.g6.z0, S4.x0 + S4.wall, S4.g6.z1, W.terrace, S4.g6.head), { ...gate('G6', 'K6'), note: "G6's portcullis at S4's foot" }),
    L('K7', 'K8', 'open', band(-22, W.gap.z0, -21.4, W.gap.z1, 77.5, 81), { note: 'the west gap (inner gate 2)' }),
    L('K9', 'K8', 'open', band(21.4, 917.5, 22, 922.5, 77.5, 81), { note: 'the east doorway (the gorge way)' }),
    L('K8', 'BOSS', 'gate', band(bar.x0, bar.z0, bar.x1, bar.z1, bar.y0, bar.y1), { ...gate('G8', 'K8'), note: "his doors' beam (the eighth gate)" }),
    // THE PARKOUR (`climb`; enemies do not path along them)
    L('K5', 'TERRACE', 'climb', band(-28, 880, -22, 892, fl - 0.5, W.terrace + 2), { note: 'the terrace face (4.5 m), its landing by the TERRACE shrine' }),
    L('K5', 'K9', 'climb', band(38, 836.5, 62, 918.4, fl - 0.5, 90), { note: "the slot gorge: the gorge stair from (50, 842), the spine and the run-rocks, K9's broken bridge at (55, 916)" }),
  ];
  if (!tunnel) return links;
  // THE TUNNEL (`yardTunnel.ts`): gate 2 leads straight into the garden; the doors of the lane, the hall and the south walk are gone
  const Y = YARD_TUNNEL, gone = ['G-D', 'G3', 'G-H', 'W2-DOOR'];
  return [
    ...links.filter((l) => !gone.includes(l.barred?.gate ?? '')),
    L('KD', 'K5', 'gate', band(Y.x0, Y.gateZ0, Y.x1, Y.gateZ1, Y.floor - 0.5, Y.head), { ...gate('G-D', 'KD'), note: "G-D, the drill yard's direct tunnel portcullis to the garden" }),
  ];
}

const WAY_TAGS = new Set(['walk-stair', 'rubble']);

/** Every built way up onto a wall-walk: the clusters of steps (`walk-stair`, `rubble`) that touch a deck in plan at its height and
 *  descend from it, each linked to the space its lowest step stands in. `fixed`: a flight whose foot is a barred door's own sill is that door's way, not
 *  one of its own that would lead past the bar (the bowl of steps behind W1's door). So is, with the hall before the lane (`first`), the flight whose HEAD is the sill of
 *  the hall's way out: it ends beside the gallery's deck, but a merlon and a cheek wall shut it off from there. */
function walkLinks(level: Level, all: FortSpace[], fixed: FortLink[], first: boolean, lift: number): FortLink[] {
  const deck = LADDER.deck + lift, out: FortLink[] = [];
  // (a step reaches the deck at most; a broad rubble mass is a fill, not a step: the drill yard's pocket fill, 3 × 5 m at the deck)
  const area = (b: Box3) => (b.max.x - b.min.x) * (b.max.z - b.min.z);
  const steps = level.solids.filter((s) => WAY_TAGS.has(s.tag ?? '') && s.box.max.y <= deck + 1e-6 && !(s.tag === 'rubble' && s.box.max.y >= deck - 0.01 && area(s.box) > 6));
  const touch = (a: Box3, b: Box3, g: number) => a.min.x <= b.max.x + g && b.min.x <= a.max.x + g && a.min.z <= b.max.z + g && b.min.z <= a.max.z + g;
  // cluster the steps by plan contact
  const seen = new Set<Solid>(), clusters: Solid[][] = [];
  for (const s of steps) {
    if (seen.has(s)) continue;
    const c = [s];
    seen.add(s);
    for (let i = 0; i < c.length; i++) for (const t of steps) if (!seen.has(t) && touch(c[i].box, t.box, 0.05)) { seen.add(t); c.push(t); }
    clusters.push(c);
  }
  const inside = (b: Box3, x: number, y: number, z: number) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z && y >= b.min.y && y <= b.max.y;
  for (const c of clusters) {
    const tops = c.map((s) => s.box.max.y);
    if (c.length < 3 || Math.min(...tops) > deck - 0.3) continue; // (a fill at the deck's height, not a way up)
    const hi = c.reduce((m, s) => (s.box.max.y > m.box.max.y ? s : m)), lo = c.reduce((m, s) => (s.box.max.y < m.box.max.y ? s : m));
    if (hi.box.max.y < deck - 0.35) continue;
    if (first && fixed.some((l) => l.barred?.gate === 'G-H' && touch(l.at, hi.box, 0.05))) continue;
    const walk = all.find((w) => w.kind === 'walk' && (w.parts ?? [w.box]).some((p) => touch(p, hi.box, 0.3)));
    if (!walk) continue;
    // the space at the flight's foot: a step's length beyond its lowest step, away from the top
    const fx = (lo.box.min.x + lo.box.max.x) / 2, fz = (lo.box.min.z + lo.box.max.z) / 2;
    const hx = (hi.box.min.x + hi.box.max.x) / 2, hz = (hi.box.min.z + hi.box.max.z) / 2;
    const d = Math.hypot(fx - hx, fz - hz) || 1, px = fx + ((fx - hx) / d) * 1.0, pz = fz + ((fz - hz) / d) * 1.0;
    if (fixed.some((l) => l.barred && inside(l.at, px, lo.box.max.y, pz))) continue;
    const foot = all.find((s) => s.kind !== 'walk' && inside(s.box, px, lo.box.min.y + 0.7, pz)) ?? all.find((s) => s.kind !== 'walk' && inside(s.box, fx, lo.box.max.y, fz));
    if (!foot) continue;
    const at = band(Math.min(...c.map((s) => s.box.min.x)), Math.min(...c.map((s) => s.box.min.z)), Math.max(...c.map((s) => s.box.max.x)), Math.max(...c.map((s) => s.box.max.z)), Math.min(...c.map((s) => s.box.min.y)), deck);
    out.push({ a: foot.id, b: walk.id, kind: 'walk', at, enemies: true, note: `${c.length} steps (${hi.tag}) up to ${walk.id}` });
  }
  return out;
}

const raised = (b: Box3, dy: number): Box3 => box3(b.min.x, b.min.y + dy, b.min.z, b.max.x, b.max.y + dy, b.max.z);
/** How far the level stands over the heights the palace was built at: 0 without the new valley and during the build. Read from what is built (every
 *  wall-walk's deck is built at `LADDER.deck`, the landing before gate 11's door lower: so the highest of them), not from the lift's own record: a
 *  copied level has lost that record, and every height would be the old one without anybody noticing. */
import { palaceLift } from './courtData';
export { palaceLift };

/** The palace as a graph, on the stretched journey. Empty where the palace is not built (today's layout). */
export function fortGraph(level: Level): FortGraph {
  const g = palaceGraph(level);
  return g.spaces.length && courtStands(level) ? withCourt(g, hallIsFirst(level), palaceLift(level), tunnelStands(level)) : g;
}

/** WITH THE TEMPLE's COURT BUILT (`templeCourt.ts`; read from the level itself): K5 is the court, its grille leads straight into his court, and what
 *  the court shuts off is no space any more: nobody gets in there, so nothing may look for a way in. The audience hall stays where it comes
 *  before the lane; the room before the stair, S3 and the alleys come back when their doorway from the court is opened. */
const SHUT_BY_COURT = ['STAIRHALL', 'S3', 'TERRACE', 'K6', 'NW', 'K7', 'K9', 'W4'];
/** ... and what is solid stone round the tunnel (`yardTunnel.ts`) */
const SHUT_BY_TUNNEL = ['K3', 'W3', 'HALL', 'W5'];
function withCourt(g: FortGraph, hallFirst: boolean, lift: number, tunnel: boolean): FortGraph {
  const C = COURT_SPACE, B = GARDEN_PLAN.berserkerGate, bar = COURT_GATE.bar[0], shut = new Set([...SHUT_BY_COURT, ...(hallFirst ? [] : ['HALL', 'W5']), ...(tunnel ? SHUT_BY_TUNNEL : [])]);
  const up = (b: Box3) => (lift ? raised(b, lift) : b);
  const court: FortSpace = {
    id: 'K5', name: "the temple's court", kind: 'court',
    box: up(box3(C.x0, C.y0, C.z0, C.x1, C.y1, C.z1)),
    parts: [up(box3(C.x0, C.y0, C.z0, B.x, C.y1, C.z1)), up(box3(B.x, C.y0, B.yard.z0, B.yard.x1, C.y1, B.yard.z1))],
  };
  const open = (id: string) => !shut.has(id), way = (ids: string[]) => ids.filter(open);
  return {
    spaces: g.spaces.filter((s) => open(s.id)).map((s) => (s.id === 'K5' ? court : s.id === 'EW' ? { ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, Math.min(s.box.max.z, C.z0)) } : s)),
    links: [
      ...g.links.filter((l) => open(l.a) && open(l.b)),
      { a: 'K5', b: 'K8', kind: 'gate', at: up(box3(bar.min.x, bar.min.y, bar.min.z, bar.max.x, bar.max.y, FORECOURT.court.z0)), enemies: true, barred: { gate: 'G-COURT', opensWith: 'K5' }, note: "the grille before the great stair: up when the court's three keepers are down" },
    ],
    ways: { main: way(g.ways.main), walks: way(g.ways.walks), gorge: [], terrace: [] },
  };
}

/** The palace without the temple's court. */
function palaceGraph(level: Level): FortGraph {
  if (!level.solids.some((s) => s.tag === 'walk-deck')) return { spaces: [], links: [], ways: { main: [], walks: [], gorge: [], terrace: [] } };
  const first = hallIsFirst(level), lift = palaceLift(level), low = spaces(first), under = fixedLinks(first, tunnelStands(level));
  const all = lift ? low.map((s) => ({ ...s, box: raised(s.box, lift), ...(s.parts ? { parts: s.parts.map((b) => raised(b, lift)) } : {}) })) : low;
  const fixed = lift ? under.map((l) => ({ ...l, at: raised(l.at, lift) })) : under;
  return {
    spaces: all,
    links: [...fixed, ...walkLinks(level, all, fixed, first, lift)],
    ways: {
      main: first ? ['K0', 'KD', 'HALL', 'K3', 'K5', 'STAIRHALL', 'S3', 'K6', 'K7', 'K8'] : ['K0', 'KD', 'K3', 'K5', 'HALL', 'S3', 'K6', 'K7', 'K8'],
      walks: ['W1', 'W2', 'W3', 'W4', 'W5'],
      gorge: first ? ['K0', 'KD', 'HALL', 'K3', 'K5', 'K9', 'K8'] : ['K0', 'KD', 'K3', 'K5', 'K9', 'K8'],
      terrace: ['K5', 'TERRACE', 'K6'],
    },
  };
}
