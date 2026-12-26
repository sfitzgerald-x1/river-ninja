// I-2: THE BARRED GATES of the palace (contract: BarredGate). The six main gates (ids 1 … 6, in the order he meets them) and the
// side doors that lift with them (ids from 11). His doors' beam, gate 8, is the forecourt's (`forecourt.ts`). Data only: the one
// controller (`src/core/barredGates.ts`) makes the bars solid and lifts them.
//
// EACH BAR IS MEASURED ON THE BUILT LEVEL. The graph's link names the opening and the court that lifts it; the bar is then fitted to
// the solids: its opening is the one under the LINTEL there (the lowest solid hanging over the way), the bar stands in a slice of the
// lintel's depth, and it spans that slice from jamb face to jamb face and from the lowest floor under it to the lintel's underside.
// So a wall moved by a later stage moves its bar with it, and nothing stands open at the sides, the sill or the head.
//
// EACH COURT is its space's floor band in the graph, carried to (or ended at) the approach face of its main gate's bar, and cut 0.1 m below the lowest wall-walk deck standing in its footprint, never lower than
// under the walks' own height (the gate box's band reaches 71.0; the landing before W1's door, 1.6 m under the walk, is a part of that court).
import type { BarredGate, Level, Solid } from '../../../core/contract';
import type { Box3 } from '../../../core/math';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { DRILL_YARD } from './drillYard';
import { GARDEN } from './garden';
import { fortGraph, type FortGraph, type FortLink } from './graph';
import { hallIsFirst } from './hallIsFirst';
import { INNER_MAZE_ON } from './innerMaze';
import { gateStands, LADDER } from './kit';
import { COURT_GATE, courtStands } from './templeCourt';
import { tunnelStands } from './yardTunnel';

type Axis = 'x' | 'z';

export interface PalaceGateSpec {
  id: number;
  /** its name in the graph (`FortLink.barred.gate`) */
  gate: string;
  look: NonNullable<BarredGate['look']>;
  /** the way FORWARD through it */
  way: '+x' | '-x' | '+z' | '-z';
  /** the bar's thickness, metres, and where it stands in the opening's depth: 0 = flush with the approach's face, 1 = with the far one */
  thick: number;
  set: number;
  /** m: how far its two sides reach into the jambs, where those are round (0 = to their faces) */
  lap?: number;
}

/** The floor groups of each court (the garrison pin); never a gallery's, never his. */
export const COURT_GROUPS: Record<string, number[]> = { K0: [500], KD: [501], K3: [503], K5: [506, 507], HALL: [508, 521], K6: [510, 511] };
/** Each court's name on the line at its gates: "2 left in …" (the palace owner's; the forecourt's stands with its gate, forecourt.ts). */
export const COURT_NAMES: Record<string, string> = { K0: 'the outer court', KD: 'the drill yard', K3: 'the lane', K5: 'the garden', HALL: 'the audience hall', K6: 'the alleys' };

export const PALACE_GATES: PalaceGateSpec[] = [
  // (its jambs are the sanmon's ROUND posts, two a side: the bar stands across the front pair's middle, where they are widest; between
  // the pairs, 0.5 m of daylight would show beside it. A flat side touches a round post along a line only: it runs 0.15 m into them, 7 cm
  // or more at its two faces, all of it inside the posts)
  { id: 1, gate: 'G-SANMON', look: 'portcullis', way: '+z', thick: 0.5, set: 0.2, lap: 0.15 },
  { id: 2, gate: 'G-D', look: 'portcullis', way: '+z', thick: 0.5, set: 0 },
  // (flush with the lane's face: the lane's court runs to it and must stop short of the hall's, which begins at z 833)
  { id: 3, gate: 'G3', look: 'doors', way: '+z', thick: 0.5, set: 0 },
  // (the raised leaf: flush with the wall's OUTER face, so there is no ledge at the sill over the moat)
  { id: 4, gate: 'G5', look: 'drawbridge', way: '-x', thick: 0.5, set: 0 },
  // (across S3's mouth at the stair tower's face; it stands on the flight's treads)
  { id: 5, gate: 'G-H', look: 'barricade', way: '+z', thick: 1, set: 0 },
  { id: 6, gate: 'G6', look: 'portcullis', way: '+x', thick: 0.5, set: 0.5 },
  ...(INNER_MAZE_ON.on ? [] : [{ id: 11, gate: 'W1-DOOR', look: 'doors' as const, way: '+z' as const, thick: 0.5, set: 0.5 }]),
  { id: 13, gate: 'W2-DOOR', look: 'doors', way: '-x', thick: 0.5, set: 0.5 },
  { id: 14, gate: 'W4-DOOR', look: 'doors', way: '-x', thick: 0.5, set: 0.5 },
  // THE NW YARD's DOOR, flush with the north alley: the optional yard's heavy and blade joined the alleys' fight in 20 of 20 runs (8
  // deaths in 20 at 5 hearts), so it opens with G6, once the alleys are clear. The graph has it as a plain door: named here (`linkOf`)
  { id: 15, gate: 'NW-DOOR', look: 'doors', way: '+z', thick: 0.5, set: 0 },
];

/** GATE 5 WITH THE HALL BEFORE THE LANE: still the hall's own (the same number and groups, so a saved game keeps its meaning), but in the door over
 *  its landing. Flush with the hall's face: the court ends there, and nobody can stand in the doorway before the shut leaves. */
const HALL_WAY_OUT: PalaceGateSpec = { id: 5, gate: 'G-H', look: 'doors', way: '-z', thick: 0.5, set: 0 };
/** The gates of THIS level: with the hall before the lane, gate 5 stands elsewhere and W4's door (14) is walled up. */
export function palaceGates(level: Level): readonly PalaceGateSpec[] {
  // (the tunnel leads from gate 2 straight into the garden: the doors of the lane, the hall and the south walk, 3, 5 and 13, are gone)
  if (tunnelStands(level)) return PALACE_GATES.filter((q) => !['G3', 'G-H', 'W2-DOOR'].includes(q.gate)).map((q) => (q.id === COURT_GRILLE.id ? COURT_GRILLE : q));
  const list = !hallIsFirst(level) ? PALACE_GATES : PALACE_GATES.filter((q) => q.gate !== 'W4-DOOR').map((q) => (q.id === HALL_WAY_OUT.id ? HALL_WAY_OUT : q));
  // (with the temple's court, number 4 is its grille; the gates of what the court shuts off have no link in the graph and fall away by themselves)
  return courtStands(level) ? list.map((q) => (q.id === COURT_GRILLE.id ? COURT_GRILLE : q)) : list;
}
/** the temple's court's grille, measured in the finished gatehouse like every other bar */
const COURT_GRILLE: PalaceGateSpec = { id: 4, gate: 'G-COURT', look: 'portcullis', way: '+z', thick: 0.5, set: 0.04 };

/** A gate's link in the graph and the court that opens it. */
function linkOf(g: FortGraph, gate: string): { link: FortLink; opensWith: string } | undefined {
  if (gate === 'NW-DOOR') {
    const link = g.links.find((l) => l.a === 'K6' && l.b === 'NW' && l.kind === 'door');
    return link && { link, opensWith: 'K6' };
  }
  const link = g.links.find((l) => l.barred?.gate === gate);
  return link && { link, opensWith: link.barred!.opensWith };
}

const EPS = 1e-6;
const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);
const other = (a: Axis): Axis => (a === 'x' ? 'z' : 'x');

/** The bar of one opening, measured on the built solids (see the header). Null when no lintel hangs there. */
export function fitBar(level: Level, ph: PhysicsWorld, at: Box3, spec: PalaceGateSpec): Box3 | null {
  const n = spec.way[1] as Axis, w = other(n), up = spec.way[0] === '+';
  const solids = level.solids.filter((s) => overlap(s.box.min.x, s.box.max.x, at.min.x - 12, at.max.x + 12) > 0 && overlap(s.box.min.z, s.box.max.z, at.min.z - 12, at.max.z + 12) > 0);
  // THE LINTEL: the solid hanging over the way at the link's opening (a barrier carried over it), its centre the nearest to it
  const mid = { x: (at.min.x + at.max.x) / 2, z: (at.min.z + at.max.z) / 2 };
  const hanging = (s: Solid) => {
    const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2;
    return s.box.min.y > ph.groundHeight(cx, cz, s.box.min.y - 0.5).y + 2 && s.box.max.y - s.box.min.y > 3;
  };
  const near = solids
    .filter((s) => overlap(s.box.min.x, s.box.max.x, at.min.x, at.max.x) > -2.5 && overlap(s.box.min.z, s.box.max.z, at.min.z, at.max.z) > -2.5 && hanging(s))
    .sort((a, b) => dist(a.box, mid) - dist(b.box, mid));
  // (two openings can meet at one link: W2's door gives onto G-D's passage. The lintel whose depth runs the gate's way is its own)
  const lintel = near.find((s) => (spec.gate === 'W2-DOOR' ? s.box.min.x > at.min.x + 1 : true));
  if (!lintel) return null;
  const L = lintel.box;
  // THE SLICE of its depth the bar stands in
  const depth = L.max[n] - L.min[n], thick = Math.min(spec.thick, depth);
  const from = (depth - thick) * (up ? spec.set : 1 - spec.set);
  const n0 = L.min[n] + from, n1 = n0 + thick;
  const c = (L.min[w] + L.max[w]) / 2;
  // THE JAMBS: the nearest solid faces either side of the opening's middle that stand in the slice at a body's height; where they
  // are not one plane the wider reading holds
  const point = (a: number, b: number) => (n === 'x' ? { x: a, z: b } : { x: b, z: a });
  const floorAt = (a: number, b: number) => { const p = point(a, b); return ph.groundHeight(p.x, p.z, L.min.y - 0.5).y; };
  let w0 = c, w1 = c, floor = Infinity;
  const mids = [n0 + EPS, (n0 + n1) / 2, n1 - EPS];
  for (const a of mids) {
    const f = floorAt(a, c);
    for (let y = f + 0.5; y < L.min.y; y += 0.5) {
      let l = -Infinity, r = Infinity;
      for (const s of solids) {
        const B = s.box;
        if (s === lintel || a < B.min[n] || a > B.max[n] || y <= B.min.y || y >= B.max.y) continue;
        if (B.max[w] <= c) l = Math.max(l, B.max[w]);
        else if (B.min[w] >= c) r = Math.min(r, B.min[w]);
      }
      if (!Number.isFinite(l) || !Number.isFinite(r)) return null;
      w0 = Math.min(w0, l);
      w1 = Math.max(w1, r);
    }
  }
  // THE SILL: the lowest floor under it, wall to wall
  for (const a of mids) for (let b = w0 + 0.02; b <= w1 - 0.02 + EPS; b += 0.1) floor = Math.min(floor, floorAt(a, b));
  w0 -= spec.lap ?? 0;
  w1 += spec.lap ?? 0;
  return n === 'x' ? box3(n0, floor, w0, n1, L.min.y, w1) : box3(w0, floor, n0, w1, L.min.y, n1);
}

const dist = (b: Box3, p: { x: number; z: number }) => Math.hypot((b.min.x + b.max.x) / 2 - p.x, (b.min.z + b.max.z) / 2 - p.z);

/** A space's floor band, cut below every wall-walk deck that stands over its footprint inside the band. */
export function courtBox(level: Level, space: Box3): Box3 {
  let top = space.max.y;
  for (const s of level.solids) {
    if (s.tag !== 'walk-deck' || s.box.max.y <= space.min.y || s.box.max.y > top) continue;
    if (overlap(s.box.min.x, s.box.max.x, space.min.x, space.max.x) > EPS && overlap(s.box.min.z, s.box.max.z, space.min.z, space.max.z) > EPS) top = Math.min(top, Math.max(s.box.max.y, LADDER.deck) - 0.1);
  }
  return box3(space.min.x, space.min.y, space.min.z, space.max.x, top, space.max.z);
}

/** The palace's barred gates into `level.barredGates` (gate 8 stays the forecourt's). Nothing where the palace is not built; an
 *  opening that is not built (a stage switched off) gets no gate. Safe to call twice; a number another gate has is an error. */
export function placeGates(level: Level): void {
  const g = fortGraph(level);
  if (!g.spaces.length) return;
  const ph = new PhysicsWorld(level);
  const gates = (level.barredGates ??= []), specs = palaceGates(level);
  for (const spec of specs) {
    const found = linkOf(g, spec.gate), link = found?.link;
    const court = found && g.spaces.find((s) => s.id === found.opensWith);
    const own = court?.id === 'K5' && courtStands(level) ? COURT_GATE : undefined;
    const groups = own ? own.groups : court && COURT_GROUPS[court.id];
    // (the grille's opening is 8.5 m high under a lintel of 2.2 m, no lintel `fitBar` knows: its bar comes with the court, whose test holds it to the opening)
    const bar = link && (own ? box3(own.bar[0].min.x, own.bar[0].min.y, own.bar[0].min.z, own.bar[0].max.x, own.bar[0].max.y, own.bar[0].max.z) : fitBar(level, ph, link.at, spec));
    if (!court || !groups || !bar || gateStands(level, spec.gate, spec.id, groups, bar)) continue;
    // THE COURT RUNS EXACTLY TO ITS MAIN GATE's BAR: no further (the hall's band ran 3 m on, up S3's flight behind the barricade) and
    // no less (the garden's stopped at the moat's bank, 6 m short of the drawbridge: whoever stood at the shut leaf was outside it)
    const box = courtBox(level, court.box);
    const main = specs.find((q) => q.id < 10 && g.links.some((l) => l.barred?.gate === q.gate && l.barred.opensWith === court.id));
    const mainLink = main && g.links.find((l) => l.barred?.gate === main.gate);
    // (the temple's court ends at its grille, whose bar `fitBar` cannot find: see above)
    const mainBar = own && main?.id === own.id ? own.bar[0] : main && mainLink && fitBar(level, ph, mainLink.at, main);
    if (main && mainBar) {
      const n = main.way[1] as Axis;
      if (main.way[0] === '+') box.max[n] = mainBar.min[n];
      else box.min[n] = mainBar.max[n];
    }
    // ... AND TAKES IN THE GROUND UNDER ITS OWN SOUTH WALK (the footprint only: the box's top stays 0.1 m below the decks, so nobody up
    // there is counted): the whites' leash has the same footprint, so they rise while he stands on W1 or W4.
    if (court.id === 'KD') box.min.z = DRILL_YARD.w1.z0;
    if (court.id === 'K5' && !own) box.min.z = GARDEN.w4.z0;
    // (the court's grille waits for its three keepers by name; their people need not fall, and a gate with keepers names no court)
    gates.push({ id: spec.id, bar: [bar], court: box, groups: [...groups], look: spec.look, ...(own ? { keepers: own.keepers, only: [...own.only!] } : { courtName: COURT_NAMES[court.id] }) });
  }
}
