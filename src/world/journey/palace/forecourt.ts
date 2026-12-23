// I-1 (v): THE FORECOURT — the last watch before his doors (the lead's sheet `last-watch.md`, DRAFT 2, approved by the user:
// "Build it as shown", and "add two snow covered trees on the outer corners of the patio region"). Stretched coordinates; his
// court K8 is x −22 … 22, z 906 … 935, floor 78; his doors x −5 … 5 at z 935. Nothing here enters his hall.
//  - THE PATIO: a `paving` drawn record, flush with the floor (no solid, no step), x −12 … 12, z 921 … 935.
//  - Every TALL piece (the two screens, the ruined gate's piers, the bell's dome, the lantern posts) is solid to its full height
//    with the slide-off flag; every LOW piece (the fallen lintel half, the basin, the dry garden's stones and kerb, the guardian
//    plinths) stands ≤ 1.0 m over the floor. K8's own walls and posts take the flag in place (ids kept).
//  - THE TWO TREES just outside the patio's front corners, at (±13.5, 922.5): the lead's (±13.5, 919.5) put the west tree in the
//    bell (its dome reaches x −13.8) and the east one 1.86 m from the east screen (the combat coder's slot band, 1 … 3 m).
//  - THE EIGHTH BARRED GATE: its bar in his doorway, its court the forecourt's floor, its groups the patio's five, look 'doors';
//    `FORECOURT.heal` is its heal box (the contract's field is on its way: I-2 sets it).
import type { BarredGate, Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { trunkHalfWidth, trunkRise } from '../../metrics';
import { gateStands, PalaceBuilder } from './kit';

export const FORECOURT = {
  floor: 78,
  court: { x0: -22, x1: 22, z0: 906, z1: 935 },
  patio: { x0: -12, x1: 12, z0: 921, z1: 935 },
  screens: [
    { x0: -18.4, x1: -9.5, z0: 913.2, z1: 913.8, top: 81.5, tag: 'forecourt-screen' }, // (3 m clear of the west wall; its east end carried to x −9.5 and the screen 0.5 m south (the lead's ruling) so it hides the FORECOURT shrine from the east red by ≥ 0.5 m, leaving 5.3 m to the gate's west pier)
    { x0: 15.7, x1: 16.3, z0: 915, z1: 921, top: 81.5, tag: 'forecourt-screen' },
  ],
  piers: [
    { x0: -4.2, x1: -3, z0: 916, z1: 917.5, top: 84, tag: 'forecourt-gate-pier' },
    { x0: 3, x1: 4.2, z0: 916, z1: 917.5, top: 84, tag: 'forecourt-gate-pier' },
  ],
  /** THE BROKEN TORII AS IT IS DRAWN (the captain's choice: the user approved the picture, so the solids follow it; the numbers are
   *  `render/world/forecourt.ts`, `torii`, over its foot, the floor). The west post snapped at `post`; the crossbeam and what is left of
   *  the cap hang from the east post. The cap's line curves up to the east: six pieces, [x0, x1, underside, top], within 0.1 m of it.
   *  `half`: half its depth, the slide-off fence's widest (drawn 0.6 at the underside, 0.85 at the snow) */
  torii: {
    z: 916.75,
    post: 82.78, // (the shaft ends here)
    // the splinters on it, fitted to their drawing on all four sides: 0.29 m behind the shaft's box in front (their tips, to 83.75, are air,
    // and so are the outermost 2 cm in front and 9 cm behind: they thin out upward, and a box round all of it would stop him in the air)
    splinters: { x0: -4.13, x1: -3.05, z0: 916.29, z1: 917.15, top: 83.4 },
    beam: { x0: -1.155, x1: 5.435, half: 0.42, y0: 82.165, y1: 82.68 },
    cap: { half: 0.75, pieces: [[-1.235, 0.73, 84, 84.98], [0.73, 2.3, 84.05, 85.06], [2.3, 3.48, 84.11, 85.15], [3.48, 4.265, 84.24, 85.28], [4.265, 5.05, 84.4, 85.45], [5.05, 5.445, 84.67, 85.64]] as [number, number, number, number][] },
  },
  // (the fallen lintel where the sheet drew it — the lead's ruling: at z 915 … 916 it lay at the east red's feet and changed the
  // fight; the pinch it made against the garden's stones, 3.7 m, is fixed on the garden's side: three stones moved south)
  lintel: { x0: 4.5, x1: 9.5, z0: 913.5, z1: 914.5, top: 78.9 },
  bell: { x: -15, z: 919, r: 1.2, top: 80.2 },
  garden: { x0: -10, x1: 10, z0: 907, z1: 911, kerb: 0.3, stones: [[-7, 908, 0.9], [-3.5, 908.4, 0.6], [0.5, 908.6, 0.8], [4, 907.6, 0.7], [7.5, 907.6, 0.9]] as [number, number, number][] },
  basin: { x0: -10.8, x1: -9.2, z0: 930.5, z1: 931.5, top: 78.9 },
  // (the border posts just off the paving, x ±12.3; one gate-side post a side at z 920: two would leave slots of 0.5 … 1.4 m)
  lanterns: [[-12.3, 926], [-12.3, 930], [12.3, 926], [12.3, 930], [-3.5, 920], [3.5, 920]] as [number, number][],
  lanternTop: 80,
  plinths: [{ x0: -21.4, x1: -20.2, z0: 906.6, z1: 907.8 }, { x0: 20.2, x1: 21.4, z0: 906.6, z1: 907.8 }],
  trees: [{ x: 13.5, z: 922.5, seed: 502, yaw: 0.6 }, { x: -13.5, z: 922.5, seed: 529, yaw: -0.9 }],
  /** the FORECOURT shrine's resume point, in the south-west corner, off the straight way in: ≥ 5 m from the last stairwell's floor behind
   *  his west wall and from the garden's under his south wall (`shrineBarriers.ts`: a shrine is never near the far side of a wall), 1.9 m
   *  clear of every solid, and hidden from all five with 0.5 m to spare. Every post is ≥ 16 m off but the west red's, 15.6 m, accepted by
   *  id (the lead): the two 5 m and his 16 m miss each other by 20 cm here, and he stays where his fights were measured */
  shrine: { x: -18.4, z: 908.5 },
  /** THE NORTH CORNERS (the lead's ruling: a barred court has exactly its two entries). Between the hall's corner posts (x ±19.06)
   *  and the court's (x ±21.34) the floor ran out at z 935: east onto K9's floor beside the hall, west onto a strip beside the hall
   *  above a sealed pocket (a 4.5 m step to 73.5, the gutter at 69; the rim, the hall's wall and S4's north wall round it; no way
   *  back). EAST: a wall to the court walls' height, flagged like them (a body shed north lands on K9's floor and walks back by the
   *  east doorway). WEST: the strip filled to the hall's wall height (86.6) from the corner to the rim, so nothing standable borders
   *  the pocket and nothing reaches it (at 81, a body shed north off the corner would land in it). */
  corners: { east: { x0: 19.06, x1: 21.34, z0: 934.4, z1: 935.06, top: 81 }, west: { x0: -22, x1: -19, z0: 934.4, z1: 966, top: 86.6 } },
  /** the five's posts (the enemies coder's pin): the reds at the ruined gate (the lead's ruling), the whites at the doors */
  posts: [[-6, 918, 513, 'blade'], [6, 918, 513, 'blade'], [-4, 932, 514, 'phantom'], [0, 931, 514, 'phantom'], [4, 932, 514, 'phantom']] as [number, number, number, string][],
  /** the eighth barred gate (I-2's records carry ids 1 … 7) */
  gate: { id: 8, bar: { x0: -5, x1: 5, z0: 934, z1: 935, y0: 78, y1: 84 }, court: { x0: -22, x1: 22, z0: 906, z1: 934.7, y0: 77.5, y1: 81 }, groups: [513, 514] },
  /** the full heal at the doors once the five are down (the gate's `heal`, when the contract carries it) */
  heal: { x0: -12, x1: 12, z0: 929, z1: 934.5, y0: 77.5, y1: 81 }, // (the patio's width: a player at the basin, from any side, is in it)
};

/** The tag of the torii's hanging pieces: solid, slide-off, and drawn by the torii itself (the renderer skips them). */
export const TORII_TAG = 'forecourt-gate-beam';

/** The torii's solids as drawn, after everything else of the palace, so no id moves: the west post cut down in place, the crossbeam and
 *  the cap's pieces new. All of it slides off: nobody stands on it, and no edge of it gives a hold. The EAST post keeps its full height
 *  (the picture is measured from its top). Nothing hangs lower than 4.1 m over
 *  the floor, and the post's foot is where it was, so the floor he and the five fight on is unchanged. */
export function breakTorii(level: Level): Solid[] {
  const T = FORECOURT.torii, w = FORECOURT.piers[0];
  const post = level.solids.find((s) => s.tag === w.tag && Math.abs(s.box.min.x - w.x0) < 1e-6 && Math.abs(s.box.min.z - w.z0) < 1e-6);
  if (!post) return [];
  const b = new PalaceBuilder(level), B = post.box;
  b.reshape(post, box3(B.min.x, B.min.y, B.min.z, B.max.x, T.post, B.max.z));
  const hang = (x0: number, x1: number, y0: number, y1: number, half: number) => b.solid(box3(x0, y0, T.z - half, x1, y1, T.z + half), 'wood', TORII_TAG, { slideTop: true });
  return [hang(T.beam.x0, T.beam.x1, T.beam.y0, T.beam.y1, T.beam.half), ...T.cap.pieces.map(([x0, x1, y0, y1]) => hang(x0, x1, y0, y1, T.cap.half))];
}

/** The solids without the torii's splinters: they are built after the copings and the hall's roof, so with one of those stages off they
 *  only carry another id (tests that compare such builds leave them out). */
export const withoutSplinters = (level: Level): Solid[] => level.solids.filter((s) => !(s.tag === TORII_TAG && s.box.min.y === FORECOURT.torii.post));
/** The splinters on the snapped west post, built after the pieces there were before them, so none of those ids moves. */
export function splinterTorii(level: Level): Solid | null {
  const T = FORECOURT.torii, S = T.splinters;
  if (!level.solids.some((s) => s.tag === TORII_TAG)) return null;
  return new PalaceBuilder(level).solid(box3(S.x0, T.post, S.z0, S.x1, S.top, S.z1), 'wood', TORII_TAG, { slideTop: true });
}

const BELL_TAG = 'forecourt-bell-dome';
/** the bell's dome, by its authored identity (the validator's allowlist entry): the palace's bell record at its own spot */
export const isForecourtBell = (s: Solid): boolean => {
  const B = FORECOURT.bell;
  return s.tag === BELL_TAG && s.shape === 'cylinder' && Math.abs((s.box.min.x + s.box.max.x) / 2 - B.x) < 1e-6 && Math.abs((s.box.min.z + s.box.max.z) / 2 - B.z) < 1e-6;
};

export function buildForecourt(level: Level): Solid[] {
  const F = FORECOURT;
  const b = new PalaceBuilder(level);
  const y0 = F.floor - 0.6;
  const tall = (x0: number, z0: number, x1: number, z1: number, top: number, tag: string, extra: Partial<Solid> = {}) => b.solid(box3(x0, y0, z0, x1, top, z1), 'stone', tag, { slideTop: true, ...extra });
  const low = (x0: number, z0: number, x1: number, z1: number, top: number, tag: string) => b.solid(box3(x0, y0, z0, x1, top, z1), 'stone', tag);
  // West screen and gate piers allow wall-running; east screen (#4356) stays closed so a wall-run + kick + DJ cannot clear the 3.0 m east forecourt perimeter wall
  for (const s of F.screens) Object.assign(tall(s.x0, s.z0, s.x1, s.z1, s.top, s.tag), s.x1 < 0 ? { runSide: true } : {});
  for (const p of F.piers) Object.assign(tall(p.x0, p.z0, p.x1, p.z1, p.top, p.tag), { runSide: true });
  low(F.lintel.x0, F.lintel.z0, F.lintel.x1, F.lintel.z1, F.lintel.top, 'forecourt-lintel');
  const B = F.bell;
  b.solid(box3(B.x - B.r, y0, B.z - B.r, B.x + B.r, B.top, B.z + B.r), 'wood', BELL_TAG, { shape: 'cylinder', slideTop: true });
  // the dry garden: its kerb (0.3 m) round the gravel and five stones (≤ 0.9 m)
  const G = F.garden, k = 0.2, kt = F.floor + G.kerb;
  low(G.x0, G.z0, G.x1, G.z0 + k, kt, 'garden-kerb');
  low(G.x0, G.z1 - k, G.x1, G.z1, kt, 'garden-kerb');
  low(G.x0, G.z0 + k, G.x0 + k, G.z1 - k, kt, 'garden-kerb');
  low(G.x1 - k, G.z0 + k, G.x1, G.z1 - k, kt, 'garden-kerb');
  for (const [x, z, h] of G.stones) low(x - 0.5, z - 0.4, x + 0.5, z + 0.4, F.floor + h, 'garden-stone');
  low(F.basin.x0, F.basin.z0, F.basin.x1, F.basin.z1, F.basin.top, 'forecourt-basin');
  for (const [x, z] of F.lanterns) tall(x - 0.15, z - 0.15, x + 0.15, z + 0.15, F.lanternTop, 'lantern-post');
  for (const p of F.plinths) low(p.x0, p.z0, p.x1, p.z1, F.floor + 1, 'guardian-plinth');
  // the two trees: an ordinary pine and its trunk (never climbed: the motor refuses a trunk; its top slides off)
  for (const t of F.trees) {
    const hw = trunkHalfWidth('pine', 1), rise = trunkRise('pine', 1);
    b.solid(box3(t.x - hw, y0, t.z - hw, t.x + hw, F.floor + rise, t.z + hw), 'wood', 'trunk', { shape: 'cylinder', climbable: false });
    b.addDecor({ kind: 'pine', pos: { x: t.x, y: F.floor, z: t.z }, yaw: t.yaw, scale: 1, seed: t.seed, tag: 'forecourt-tree' });
  }
  // THE NORTH CORNERS: the east wall (flagged by the loop below, with K8's walls), the west fill to the hall's wall height
  const ce = F.corners.east, cw = F.corners.west;
  b.solid(box3(ce.x0, 77.4, ce.z0, ce.x1, ce.top, ce.z1), 'stone', 'temple-wall');
  b.solid(box3(cw.x0, 77.4, cw.z0, cw.x1, cw.top, cw.z1), 'stone', 'temple-wall');
  // K8's walls and posts take the flag in place (#370 … #373, the west wall's south piece, #449 … #454 on seed 1)
  const C = F.court;
  for (const s of level.solids)
    if ((s.tag === 'temple-wall' || s.tag === 'wall-post') && s.box.max.y < 81.5 && s.box.max.x > C.x0 - 0.2 && s.box.min.x < C.x1 + 0.2 && s.box.max.z > C.z0 - 0.2 && s.box.min.z < C.z1 + 0.2) b.flag(s);
  // the stairwell's closer beside his south-west corner post (0.7 m wide, 89.2 high): no place to stand, and no far side of a wall for
  // the shrine's 5 m rule
  for (const s of level.solids)
    if (s.tag === 'court-wall' && Math.abs(s.box.min.x + 22) < 1e-6 && Math.abs(s.box.max.x + 21.3) < 1e-6 && Math.abs(s.box.max.z - C.z0) < 1e-6) b.flag(s);
  // the forecourt's own pieces replace what was drawn in his court (stone lanterns, rocks: World Art found the old pair at (±6, 914)
  // standing in the fallen lintel); the lantern posts are the court's lanterns now
  const P = F.patio;
  b.removeDecor((d) => (d.kind === 'stoneLantern' || d.kind === 'rock') && d.pos.x > C.x0 && d.pos.x < C.x1 && d.pos.z > C.z0 && d.pos.z < C.z1);
  // THE PATIO (paving) — the drawn record
  const drawn = (level.drawn ??= []);
  drawn.push({ id: Math.max(0, ...drawn.map((d) => d.id)) + 1, kind: 'paving', box: box3(P.x0, F.floor - 0.02, P.z0, P.x1, F.floor + 0.02, P.z1), tag: 'forecourt-patio' });
  // THE EIGHTH BARRED GATE (his doors' beam)
  const g = F.gate;
  // (a beam against the FACE of his hall's wall, z 935, as large as the doorway behind it: 8 cm more to each side and on top, so that it lies
  // before the walls and the lintel and into the two wall posts instead of meeting them at an edge only; never nearer to his own doors)
  const lap = 0.08;
  const gate: BarredGate = { id: g.id, bar: [box3(g.bar.x0 - lap, g.bar.y0, g.bar.z0, g.bar.x1 + lap, g.bar.y1 + lap, g.bar.z1)], court: box3(g.court.x0, g.court.y0, g.court.z0, g.court.x1, g.court.y1, g.court.z1), groups: [...g.groups], courtName: 'the forecourt', look: 'doors', heal: box3(F.heal.x0, F.heal.y0, F.heal.z0, F.heal.x1, F.heal.y1, F.heal.z1) };
  if (!gateStands(level, "G8, his doors' beam,", g.id, g.groups, gate.bar[0])) (level.barredGates ??= []).push(gate);
  return b.added;
}

/** THE FORECOURT AS BUILT, for the combat coder's last-watch fixture (the lead: measure its rows on what is built, not on typed
 *  coordinates): every solid standing in his court or on its walls (box, tag, the slide-off flag, its shape), the eighth gate's bar,
 *  the patio and the heal box, the two entries, and the five's posts (the enemies coder's garrison pin: the reds of group 513 at the
 *  ruined gate, the whites of group 514 at the doors; placed at I-3). Stretched coordinates. */
export function forecourtData(level: Level) {
  const F = FORECOURT, C = F.court;
  const solids = level.solids
    .filter((s) => s.box.max.x > C.x0 - 0.8 && s.box.min.x < C.x1 + 0.8 && s.box.max.z > C.z0 - 0.8 && s.box.min.z < C.z1 + 1.2 && s.box.max.y > F.floor - 0.5)
    .map((s) => ({ id: s.id, tag: s.tag ?? '', box: s.box, ...(s.slideTop ? { slideTop: true } : {}), ...(s.shape ? { shape: s.shape } : {}) }));
  const gate = (level.barredGates ?? []).find((g) => g.id === F.gate.id);
  return {
    floor: F.floor,
    court: C,
    patio: F.patio,
    heal: F.heal,
    bar: gate?.bar ?? [],
    entries: { westGap: { x: -21.4, z0: 909, z1: 912 }, eastDoorway: { x: 21.4, z0: 917.5, z1: 922.5 } },
    posts: F.posts.map(([x, z, group, cls]) => ({ group, class: cls, x, z })),
    shrine: F.shrine,
    solids,
  };
}
