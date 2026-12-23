// THE TEMPLE's COURT, second build: SOLIDS AND RETURN ZONES ONLY, behind `TEMPLE_COURT_ON` (off). Stretched coordinates, seed 1. It takes the garden
// of still water out (its island, bridges and flights, the moat's steps, the slot gorge south of z 912) and puts a closed court in its place: from
// gate 3 up a covered way to a platform (73), down the entrance stair into the court (68), out by the gatehouse and up the great stair to the
// forecourt (78). The pagoda keeps its shape: its two lowest storeys become rooms with a stair, and its first roof, the ring, runs on level into an
// open terrace in the east, where the fight is. THE GROUND IS WORLD TERRAIN's (`TEMPLE_COURT_GROUND_ON`, palaceGround.ts): both switches belong together.
//
// The last call of the palace's build, so no built id moves. The posts, the gate and the shrine at the end are lists only: nothing reads them yet.
//
// WHERE THE BUILT LEVEL DIFFERS FROM THE BRIEFS, the built level was followed:
//  - the audience hall's east wall runs to z 869 (not 853), then the stair tower S3 to z 876: over z 853 … 866 the west wall is that wall, raised to
//    85, from z 876 a wall of its own. The drawbridge's doorway in it (z 854 … 858) is walled up, or the court would have a hole;
//  - the west wall ends at z 903, against the last stairwell's south wall: z 903.6 … 906 is that stairwell's inside;
//  - the east wall begins at z 833, the south wall's face;
//  - the ring's top is 72.765 (72.77 rounded): the terrace takes it from the ring itself, so that the two are level.
import type { BarredGate, Level, Solid } from '../../../core/contract';
import { box3, yawOf, type Box3 } from '../../../core/math';
import { pagodaRoofs, SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { copeWalls, COPING, COPINGS_OF, POCKET } from './copings';
import type { GarrisonPost } from './garrison';
import { GORGE_FILL, gorgeRocks } from './gorgeFill';
import { LADDER, PALACE_BY, PalaceBuilder } from './kit';

/** THE COURT's SWITCH (not one of `PALACE_STAGES`: two tests turn every one of those on when they restore). */
export const TEMPLE_COURT_ON = { on: false };

type Rect = { x0: number; z0: number; x1: number; z1: number };
type Span = [number, number];

/** EVERY MEASURE: a building moves by its own line here. */
export const COURT = {
  floor: LADDER.floor,
  /** a closing wall's foot is never higher */
  foot: 67.4,
  /** a shedding roof's thickness */
  eave: 0.3,

  // what goes
  /** what the garden built goes inside this rect; the south wall walk's own flight (x −21 … −18) stays */
  cleared: { x0: -28, z0: 836.5, x1: 44, z1: 897 },
  keptFlight: { x0: -21.01, z0: 836.49, x1: -17.99, z1: 840 },
  /** the slot gorge goes south of `z1`; only what stands inside this rect is leg 4's gorge */
  gorge: { x0: 50, z0: 840, x1: 62, z1: 912 },
  /** what the forecourt gives up to the great stair and its walls */
  forecourt: { x0: -10, z0: 900, x1: 10, z1: 916 },

  // the way in
  way: { x0: 16.5, z0: 836.5, x1: 36, z1: 841, wall: 0.25, stair: [20, 28] as Span, ceiling: 77, top: 77.3 },
  platform: { x0: 7.5, z0: 833, x1: 16.5, z1: 841, top: 73, /** north of it it stands on the ground, south of it on the wall walk's deck */ deckTo: 836.5 },
  entrance: { x0: 8, z0: 841, x1: 16, z1: 849 },
  stepDown: { x0: 5, z0: 833, x1: 7.5, z1: 836.5, steps: 9 },
  endWall: { x0: 16.5, z0: 833, x1: 17, z1: 836.5, top: 77.3 },

  // the way out
  gatehouse: { x0: -9, z0: 895, x1: 9, z1: 900, top: 79, open: [-5, 5] as Span, head: 76.5 },
  great: { x0: -8, z0: 900, x1: 8, z1: 915, top: 78, head: 916 },
  /** beside the great stair and the gatehouse: walls of 1 m each */
  beside: { top: 81, walls: [{ x0: -10, z0: 900, x1: -9, z1: 916 }, { x0: -9, z0: 900, x1: -8, z1: 916 }, { x0: 8, z0: 900, x1: 9, z1: 916 }, { x0: 9, z0: 900, x1: 10, z1: 916 }, { x0: -10, z0: 898, x1: -9, z1: 900 }, { x0: 9, z0: 898, x1: 10, z1: 900 }] as Rect[] },

  // the closing walls
  inner: { z0: 897, z1: 898, top: 79, west: [-28, -9] as Span, east: [9, 44] as Span },
  /** the hall's wall is raised over `raised`, its old doorway closed over `door`; a wall of its own over `own` */
  west: { top: 85, hall: [-29, -28] as Span, raised: [853, 866] as Span, door: { z0: 854, z1: 858, head: 73 }, own: { x0: -29.5, z0: 876, x1: -28, z1: 903 } },
  east: { x0: 42, z0: 833, x1: 43.5, z1: 873, top: 84 },

  // the closed blocks
  barracks: { x0: 27, z0: 856, x1: 42, z1: 880, top: 73.5, door: { z0: 866, z1: 870, head: 71, deep: 0.3 } },
  storehouse: { x0: 27, z0: 882, x1: 32, z1: 893, top: 73.5 },
  /** `inset`: its body stands this far inside its eave, but for the east side, flush against the rock's foot (x 42) */
  drum: { x0: 34, z0: 882, x1: 42, z1: 890, top: 76, inset: 1 },
  stable: { x0: -27, z0: 868, x1: -22, z1: 892, top: 73.5 },

  // the pagoda and its terrace (their heights and outlines are read from the pagoda)
  pagoda: {
    wall: 0.3,
    /** the ground storey's walls are stone up to here */
    stone: 68.9,
    /** in the north wall */
    door: { x0: -18, x1: -15.4, head: 71 },
    stair: { x0: -19.4, z0: 844.6, x1: -13, z1: 847.1, steps: 17 },
    opening: { x0: -19.4, z0: 844.6, x1: -13.4, z1: 847.1 },
    /** in the second storey's east wall, onto the terrace */
    upperDoor: { z0: 848.2, z1: 851, head: 75.8 },
    rail: 1.1,
  },
  terrace: { x0: -8.74, z0: 842, x1: 3.3, z1: 855, rail: 1.3, gap: [-4, -2] as Span },
  railThick: 0.2,

  /** closed ground that gives him back to the court. All end below every floor beside them (78), and half a metre or more, through the wall, from
   *  any place he can stand on this side */
  pockets: [
    // west of the great stair, between the inner wall and the last stairwell / the forecourt's south wall
    box3(-28, 55, 898, -21.3, 77, 903),
    box3(-21.3, 55, 898, -10, 77, 906),
    // east of it; and on north of that, the low ground between the forecourt's annex (x 30) and the rock, before the upper ward's edge
    box3(10, 55, 898, 44, 77, 906),
    box3(30, 55, 906, 44, 77, 916),
    // the wall walk's shut stretch behind the covered way
    box3(17.2, 69.9, 833, 28, 76, 836.2),
  ],
};

/** a flight as built, for the tests: from `foot` to `top` */
export interface CourtStair { name: string; foot: number; top: number; steps: Solid[] }
export interface TempleCourtBuilt {
  added: Solid[];
  /** pieces that stood before and were changed in place */
  changed: Solid[];
  /** ids of the solids taken out */
  removed: number[];
  stairs: CourtStair[];
  /** a solid's id → the wall, stair or building it belongs to */
  partOf: Map<number, string>;
}
export const TEMPLE_COURT_OF = new WeakMap<Level, TempleCourtBuilt>();

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const mid = (b: Box3) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
const within = (b: Box3, r: Rect) => { const c = mid(b); return c.x > r.x0 && c.x < r.x1 && c.z > r.z0 && c.z < r.z1; };
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** What every building function works on. */
interface Site {
  level: Level;
  b: PalaceBuilder;
  changed: Solid[];
  removed: number[];
  stairs: CourtStair[];
  /** the walls over `COPING.over`: `copeWalls` gives them their coping, last of all */
  coped: Set<number>;
}
const reshape = (S: Site, s: Solid, box: Box3): void => { S.b.reshape(s, box); if (!S.changed.includes(s)) S.changed.push(s); };

/** every solid matching `pred` goes (ids left unused), recorded as the kit records its own */
function removeSolids(S: Site, pred: (s: Solid) => boolean): void {
  const L = S.level, rec = STRETCH_OF.get(L);
  for (let i = L.solids.length - 1; i >= 0; i--) {
    const s = L.solids[i];
    if (!pred(s)) continue;
    L.solids.splice(i, 1);
    S.removed.push(s.id);
    if (rec) (rec.replaced ??= []).push({ kind: 'solid', id: s.id, by: PALACE_BY, removed: true });
  }
}

// ---------------------------------------------------------------------------------------------- the pieces
/** a closing wall: its body plain (he runs along it, kicks off it), its last 0.3 m a slide-off coping (no hold, no footing) */
function wall(S: Site, r: Rect, top: number, from?: number): void {
  const b = S.b;
  if (from === undefined) b.clearAround(r.x0, r.z0, r.x1, r.z1);
  const y0 = from ?? Math.min(COURT.foot, b.low(r.x0, r.z0, r.x1, r.z1) - 0.6);
  if (top > COPING.over) {
    S.coped.add(b.solid(box3(r.x0, y0, r.z0, r.x1, top, r.z1), 'stone', 'court-wall').id);
    return;
  }
  const cut = r3(top - COPING.high);
  b.solid(box3(r.x0, y0, r.z0, r.x1, cut, r.z1), 'stone', 'court-wall');
  b.solid(box3(r.x0, cut, r.z0, r.x1, top, r.z1), 'stone', COPING.tag, { slideTop: true });
}

/** a top that sheds: strips of at most the slide-off fence's width, side by side at one height, each its whole length */
function strips(S: Site, r: Rect, y0: number, top: number, along: 'x' | 'z', material: Solid['material'], tag: string): void {
  const [a, w] = along === 'x' ? [r.z0, r.z1 - r.z0] : [r.x0, r.x1 - r.x0];
  const n = Math.ceil(w / SLIDE_TOP_MAX_WIDTH - 1e-9);
  for (let i = 0; i < n; i++) {
    const s0 = r3(a + (w * i) / n), s1 = r3(a + (w * (i + 1)) / n);
    S.b.solid(along === 'x' ? box3(r.x0, y0, s0, r.x1, top, s1) : box3(s0, y0, r.z0, s1, top, r.z1), material, tag, { slideTop: true });
  }
}
const roof = (S: Site, r: Rect & { top: number }, along: 'x' | 'z') => strips(S, r, r3(r.top - COURT.eave), r.top, along, 'roof', 'court-roof');

/** a flight of exactly `n` even steps along x, one solid mass from `y0` (the kit's own chooses its number itself) */
function flight(S: Site, r: Rect, rises: '+x' | '-x', n: number, foot: number, top: number, y0: number, material: Solid['material']): Solid[] {
  const run = (r.x1 - r.x0) / n;
  return Array.from({ length: n }, (_, k) => {
    const y = k === n - 1 ? top : r3(foot + ((top - foot) * (k + 1)) / n);
    return S.b.solid(rises === '+x' ? box3(r3(r.x0 + run * k), y0, r.z0, r.x1, y, r.z1) : box3(r.x0, y0, r.z0, r3(r.x1 - run * k), y, r.z1), material, 'court-stair');
  });
}

const rail = (S: Site, x0: number, z0: number, x1: number, z1: number, y: number, high: number) => S.b.solid(box3(x0, y, z0, x1, r3(y + high), z1), 'wood', 'court-rail', { slideTop: true });

// ---------------------------------------------------------------------------------------------- what goes
const GARDEN_TAGS = new Set(['bridge', 'lake-bridge', 'walk-stair', 'moat-landing', 'rock']);
const GORGE_TAGS = new Set(['temple-step', 'run-rock', GORGE_FILL.tag, 'bridge-span', 'bridge-abutment', 'broken-bridge', 'broken-bridge-post']);

/** By tag and place, never by id. */
function clearSite(S: Site): void {
  const { level, b } = S, C = COURT, G = C.gorge, F = C.forecourt;
  // THE GARDEN: its bridges, flights and rocks, the snow cherry with its trunk. (The island is ground.)
  const cherry = level.decor.find((d) => d.tag === 'snow-sakura');
  removeSolids(S, (s) => {
    if (!within(s.box, C.cleared)) return false;
    if (s.tag === 'trunk') { const c = mid(s.box); return !!cherry && Math.hypot(c.x - cherry.pos.x, c.z - cherry.pos.z) < 0.05; }
    return GARDEN_TAGS.has(s.tag ?? '') && !(s.tag === 'walk-stair' && within(s.box, C.keptFlight));
  });
  b.removeDecor((d) => d === cherry);
  // THE WALL WALK's PARAPET: the merlons under the platform, the steps down from it and the end wall
  removeSolids(S, (s) => s.tag === 'merlon' && s.box.max.z > C.stepDown.z0 && s.box.min.z < C.stepDown.z1 && s.box.max.x > C.stepDown.x0 && s.box.min.x < C.endWall.x1);
  // THE SLOT GORGE south of z 912: its stair, its run-walls and their fill, the entry deck's planks; what runs on north of it is cut there
  const rocks: readonly Solid[] = gorgeRocks(level) ?? [];
  for (const s of level.solids)
    if ((rocks.includes(s) || s.tag === GORGE_FILL.tag) && s.box.min.z < G.z1 && s.box.max.z > G.z1)
      reshape(S, s, box3(s.box.min.x, s.box.min.y, G.z1, s.box.max.x, s.box.max.y, s.box.max.z));
  removeSolids(S, (s) => GORGE_TAGS.has(s.tag ?? '') && s.box.max.z <= G.z1 && within(s.box, G));
  // (the kick cues hung on the run-walls)
  b.removeDecor((d) => d.kind === 'routeMarker' && d.pos.x > G.x0 && d.pos.x < G.x1 && d.pos.z > G.z0 && d.pos.z < G.z1);
  // THE FORECOURT: the dry garden's stones and kerbs and the fallen lintel; its south wall between x −10 and 10; the west screen's end, which stood
  // where the stair's wall comes
  removeSolids(S, (s) => (s.tag === 'garden-stone' || s.tag === 'garden-kerb' || s.tag === 'forecourt-lintel') && within(s.box, F));
  for (const s of level.solids.filter((q) => q.tag === 'temple-wall' && q.box.min.x < F.x0 && q.box.max.x > F.x1 && q.box.min.z >= F.z0 && q.box.max.z <= F.z1)) {
    const B = s.box;
    b.solid(box3(F.x1, B.min.y, B.min.z, B.max.x, B.max.y, B.max.z), s.material, 'temple-wall', { ...(s.slideTop ? { slideTop: true } : {}), ...(s.group !== undefined ? { group: s.group } : {}), ...(s.leg !== undefined ? { leg: s.leg } : {}) });
    reshape(S, s, box3(B.min.x, B.min.y, B.min.z, F.x0, B.max.y, B.max.z));
  }
  for (const s of level.solids)
    if (s.tag === 'forecourt-screen' && s.box.min.x < F.x0 && s.box.max.x > F.x0 && s.box.max.z <= F.z1)
      reshape(S, s, box3(s.box.min.x, s.box.min.y, s.box.min.z, F.x0, s.box.max.y, s.box.max.z));
  // (nothing natural against the new buildings; the closing walls clear their own ground, as every palace wall does)
  for (const r of [C.way, C.platform, C.entrance, C.terrace, C.gatehouse, C.barracks, C.drum, C.storehouse, C.stable]) b.clearAround(r.x0, r.z0, r.x1, r.z1, 1, 1.5);
}

// ---------------------------------------------------------------------------------------------- the way in
function platform({ b }: Site): void {
  const P = COURT.platform;
  b.block(P.x0, P.deckTo, P.x1, P.z1, P.top, 'stone', 'court-platform');
  b.slab(P.x0, LADDER.deck, P.z0, P.x1, P.top, P.deckTo, 'stone', 'court-platform');
}

/** Open to the platform at its west end; along gate 3's gatehouse (x 28 … 36) that is its south side. */
function coveredWay(S: Site): void {
  const { b } = S, W = COURT.way, t = W.wall, in0 = W.z0 + t, in1 = W.z1 - t, top = COURT.platform.top;
  b.block(W.x0, in0, W.stair[0], in1, top, 'stone', 'court-platform');
  S.stairs.push({ name: 'covered way stair', foot: COURT.floor, top, steps: b.stair('-x', W.stair[0], W.stair[1], in0, in1, top, 'court-stair', COURT.floor) });
  const w = (x0: number, z0: number, x1: number, z1: number) => b.block(x0, z0, x1, z1, W.ceiling, 'plaster', 'covered-way-wall');
  w(W.x0, W.z0, W.stair[1], in0);
  w(W.x0, in1, W.x1, W.z1);
  w(W.x1 - t, W.z0, W.x1, in1);
  roof(S, W, 'x');
}

function entranceStair(S: Site): void {
  const E = COURT.entrance, top = COURT.platform.top;
  S.stairs.push({ name: 'entrance stair', foot: COURT.floor, top, steps: S.b.stair('-z', E.z0, E.z1, E.x0, E.x1, top, 'court-stair', COURT.floor) });
}

/** They stand on the wall walk's deck, across its whole depth: he leaves them straight on, west along it. */
function stepDown(S: Site): void {
  const D = COURT.stepDown, foot = LADDER.deck, top = COURT.platform.top;
  S.stairs.push({ name: 'step down', foot, top, steps: flight(S, D, '+x', D.steps, foot, top, foot, 'stone') });
}

const endWall = (S: Site) => wall(S, COURT.endWall, COURT.endWall.top, LADDER.deck);

// ---------------------------------------------------------------------------------------------- the way out
/** Its passage's floor is the ground (level at 68 up to z 900). */
function gatehouse(S: Site): void {
  const { b } = S, G = COURT.gatehouse, cut = r3(G.top - COPING.high), tag = 'temple-gatehouse';
  b.block(G.x0, G.z0, G.open[0], G.z1, cut, 'stone', tag);
  b.block(G.open[1], G.z0, G.x1, G.z1, cut, 'stone', tag);
  b.slab(G.open[0], G.head, G.z0, G.open[1], cut, G.z1, 'stone', tag);
  strips(S, G, cut, G.top, 'x', 'stone', COPING.tag);
}

function greatStair(S: Site): void {
  const { b } = S, G = COURT.great;
  S.stairs.push({ name: 'great stair', foot: COURT.floor, top: G.top, steps: b.stair('+z', G.z0, G.z1, G.x0, G.x1, G.top, 'court-stair', COURT.floor) });
}
/** level with the forecourt's ground, which begins at z 916 */
const stairHead = ({ b }: Site) => { const G = COURT.great; b.block(G.x0, G.z1, G.x1, G.head, G.top, 'stone', 'forecourt-floor'); };
const besideStair = (S: Site) => { for (const r of COURT.beside.walls) wall(S, r, COURT.beside.top); };

// ---------------------------------------------------------------------------------------------- the closing walls
function innerWall(S: Site): void {
  const I = COURT.inner;
  for (const [x0, x1] of [I.west, I.east]) wall(S, { x0, z0: I.z0, x1, z1: I.z1 }, I.top);
}
const eastWall = (S: Site) => wall(S, COURT.east, COURT.east.top);

/** THE WEST WALL: the hall's own over z 853 … 866, raised whole (its old coping goes, so that no slide-off strip lies across the new face); then the
 *  stair tower S3 stands there; then a wall of its own to the last stairwell. */
function westWall(S: Site): void {
  const { level, b } = S, W = COURT.west, [x0, x1] = W.hall, [z0, z1] = W.raised, D = W.door;
  const pieces = level.solids.filter((s) => (s.tag === 'court-wall' || s.tag === 'lintel') && !s.slideTop && near(s.box.min.x, x0) && near(s.box.max.x, x1) && s.box.min.z < z1 && s.box.max.z > z0 && s.box.max.y > COPING.over);
  if (pieces.length !== 3) throw new Error(`the temple's court: the audience hall's east wall has ${pieces.length} pieces between z ${z0} and ${z1}, not 3`);
  const caps = COPINGS_OF.get(level);
  for (const s of pieces) {
    const { min, max } = s.box, capId = [...(caps ?? [])].find(([, w]) => w === s.id)?.[0], cap = level.solids.find((q) => q.id === capId);
    if (min.z < z0) {
      // (the piece that begins south of the court keeps its height and its coping there)
      reshape(S, s, box3(min.x, min.y, min.z, max.x, max.y, z0));
      if (cap) reshape(S, cap, box3(min.x, cap.box.min.y, min.z, max.x, cap.box.max.y, z0));
      wall(S, { x0, z0, x1, z1: max.z }, W.top);
      continue;
    }
    // (its north end stood inside the stair tower: it ends at the tower's face)
    reshape(S, s, box3(min.x, min.y, min.z, max.x, W.top, Math.min(max.z, z1)));
    S.coped.add(s.id);
    if (cap) { removeSolids(S, (q) => q === cap); caps!.delete(cap.id); }
  }
  b.slab(x0, COURT.floor, D.z0, x1, D.head, D.z1, 'stone', 'court-wall');
  wall(S, W.own, W.top);
}

// ---------------------------------------------------------------------------------------------- the closed blocks
function barracks(S: Site): void {
  const { b } = S, B = COURT.barracks, d = B.door, cut = r3(B.top - COURT.eave), x = B.x0 + d.deep, m = (d.z0 + d.z1) / 2, tag = 'court-barracks';
  b.block(x, B.z0, B.x1, B.z1, cut, 'plaster', tag);
  b.block(B.x0, B.z0, x, d.z0, cut, 'plaster', tag);
  b.block(B.x0, d.z1, x, B.z1, cut, 'plaster', tag);
  b.slab(B.x0, d.head, d.z0, x, cut, d.z1, 'plaster', tag);
  // (the double door's two shut leaves, flush with the face: no ledge)
  b.block(B.x0, d.z0, x, m, d.head, 'wood', 'court-door');
  b.block(B.x0, m, x, d.z1, d.head, 'wood', 'court-door');
  roof(S, B, 'z');
}
function drumTower(S: Site): void {
  const D = COURT.drum, i = D.inset;
  S.b.block(D.x0 + i, D.z0 + i, D.x1, D.z1 - i, r3(D.top - COURT.eave), 'wood', 'court-drum-tower');
  roof(S, D, 'x');
}
function closedBlock(S: Site, r: Rect & { top: number }, tag: string): void {
  S.b.block(r.x0, r.z0, r.x1, r.z1, r3(r.top - COURT.eave), 'plaster', tag);
  roof(S, r, 'z');
}
const storehouse = (S: Site) => closedBlock(S, COURT.storehouse, 'court-storehouse');
const stable = (S: Site) => closedBlock(S, COURT.stable, 'court-stable');

// ---------------------------------------------------------------------------------------------- the pagoda and its terrace
/** THE PAGODA: its two lowest storeys, solid blocks, become closed rooms in the same outline; its first roof, the ring, stays, open over the stair.
 *  Everything above is untouched. Tag `pagoda` stays with the five roofs, the finial and the untouched storeys (the renderer draws every such solid
 *  as a storey or a roof of its own size). `pagodaRoofs` must go on counting six: so of the ring's four pieces one, the largest, keeps id and tag. */
function pagoda(S: Site): void {
  const { level, b } = S, P = COURT.pagoda, t = P.wall, tag = 'court-room';
  const roofs = pagodaRoofs(level), storeys = level.solids.filter((s) => s.tag === 'pagoda' && s.material === 'wood').sort((p, q) => p.box.min.y - q.box.min.y);
  if (roofs.length !== 6 || storeys.length !== 5) throw new Error(`the temple's court: the pagoda has ${storeys.length} storeys and ${roofs.length} roofs, not 5 and 6`);
  const ring = roofs[0], R = ring.box, top = R.max.y, under = R.min.y;
  const [low, up] = [storeys[0].box, storeys[1].box];
  removeSolids(S, (s) => s === storeys[0] || s === storeys[1]);

  // THE GROUND STOREY: stone up to 68.9, wood above it in the same faces; the door in the north
  {
    const a = low.min, c = low.max, x0 = r3(a.x + t), x1 = r3(c.x - t), z0 = r3(a.z + t), z1 = r3(c.z - t), d = P.door;
    const w = (wx0: number, wz0: number, wx1: number, wz1: number) => {
      b.solid(box3(wx0, a.y, wz0, wx1, P.stone, wz1), 'stone', tag);
      b.solid(box3(wx0, P.stone, wz0, wx1, c.y, wz1), 'wood', tag);
    };
    w(a.x, a.z, x0, c.z);
    w(x1, a.z, c.x, c.z);
    w(x0, a.z, x1, z0);
    w(x0, z1, d.x0, c.z);
    w(d.x1, z1, x1, c.z);
    b.solid(box3(d.x0, d.head, z1, d.x1, c.y, c.z), 'wood', tag);
    // the stair up into the second storey, and the solid strip between it and the south wall
    const T = P.stair;
    b.solid(box3(T.x0, a.y, z0, T.x1, under, T.z0), 'wood', tag);
    S.stairs.push({ name: 'pagoda stair', foot: COURT.floor, top, steps: flight(S, T, '-x', T.steps, COURT.floor, top, a.y, 'wood') });
  }
  // THE RING, open over the stair
  {
    const O = P.opening, r = { x0: R.min.x, z0: R.min.z, x1: R.max.x, z1: R.max.z };
    const piece = (x0: number, z0: number, x1: number, z1: number) => b.solid(box3(x0, under, z0, x1, top, z1), 'roof', 'court-ring');
    reshape(S, ring, box3(r.x0, under, O.z1, r.x1, top, r.z1));
    piece(r.x0, r.z0, r.x1, O.z0);
    piece(r.x0, O.z0, O.x0, O.z1);
    piece(O.x1, O.z0, r.x1, O.z1);
  }
  // THE SECOND STOREY: a closed room, its door in the east onto the terrace; a railing round the stair's opening, open where he arrives (west)
  {
    const a = up.min, c = up.max, x0 = r3(a.x + t), x1 = r3(c.x - t), z0 = r3(a.z + t), z1 = r3(c.z - t), d = P.upperDoor, O = P.opening, q = COURT.railThick;
    const w = (wx0: number, y0: number, wz0: number, wx1: number, wz1: number) => b.solid(box3(wx0, y0, wz0, wx1, c.y, wz1), 'wood', tag);
    w(a.x, top, a.z, x0, c.z);
    w(x0, top, a.z, x1, z0);
    w(x0, top, z1, x1, c.z);
    w(x1, top, a.z, c.x, d.z0);
    w(x1, top, d.z1, c.x, c.z);
    w(x1, d.head, d.z0, c.x, d.z1);
    rail(S, O.x0, O.z1, O.x1, r3(O.z1 + q), top, P.rail);
    rail(S, O.x1, z0, r3(O.x1 + q), r3(O.z1 + q), top, P.rail);
  }
}

/** THE TERRACE, level with the ring and against it, solid to the ground; so is the hollow under the ring's east side. No railing toward the ring. */
function terrace(S: Site): void {
  const { level, b } = S, T = COURT.terrace, q = COURT.railThick, [g0, g1] = T.gap;
  const R = pagodaRoofs(level)[0].box, top = R.max.y, x0 = R.max.x, wallX = level.solids.filter((s) => s.tag === 'court-room' && s.box.max.y <= R.min.y + 1e-6).reduce((m, s) => Math.max(m, s.box.max.x), -Infinity);
  const foot = Math.min(COURT.foot, b.low(wallX, T.z0, T.x1, T.z1) - 0.6);
  b.solid(box3(x0, foot, T.z0, T.x1, top, T.z1), 'wood', 'court-terrace');
  b.solid(box3(wallX, foot, T.z0, x0, R.min.y, T.z1), 'wood', 'court-terrace');
  rail(S, x0, r3(T.z1 - q), T.x1, T.z1, top, T.rail);
  rail(S, r3(T.x1 - q), r3(T.z0 + q), T.x1, r3(T.z1 - q), top, T.rail);
  rail(S, x0, T.z0, g0, r3(T.z0 + q), top, T.rail);
  rail(S, g1, T.z0, T.x1, r3(T.z0 + q), top, T.rail);
}

// ---------------------------------------------------------------------------------------------- the build
/** CLOSED GROUND GIVES HIM BACK, as `returnFromPocket` does (`copings.ts`); `returnOnly`, as behind the west walls: the court's fights are a wall's
 *  thickness away, and whoever looks ahead there passes over it. */
function returnFromPockets(level: Level): void {
  const rec = STRETCH_OF.get(level);
  for (const q of COURT.pockets) {
    const id = Math.max(0, ...level.zones.map((z) => z.id)) + 1;
    level.zones.push({ id, kind: 'deepWater', box: box3(q.min.x, q.min.y, q.min.z, q.max.x, q.max.y, q.max.z), tag: POCKET.tag, returnOnly: true });
    if (rec) (rec.replaced ??= []).push({ kind: 'zone', id, by: PALACE_BY, added: true });
  }
}

const PARTS: [string, (S: Site) => void][] = [
  ['forecourt remains', clearSite],
  ['platform', platform],
  ['covered way', coveredWay],
  ['entrance stair', entranceStair],
  ['step down', stepDown],
  ['end wall', endWall],
  ['gatehouse', gatehouse],
  ['great stair', greatStair],
  ['head of the great stair', stairHead],
  ['walls beside the great stair', besideStair],
  ['inner wall', innerWall],
  ['west wall', westWall],
  ['east wall', eastWall],
  ['barracks', barracks],
  ['drum tower', drumTower],
  ['storehouse', storehouse],
  ['stable', stable],
  ['pagoda', pagoda],
  ['terrace', terrace],
];

export function buildTempleCourt(level: Level): TempleCourtBuilt {
  // (the builder is made before anything goes: its fresh ids start past every id there was)
  const b = new PalaceBuilder(level);
  const S: Site = { level, b, changed: [], removed: [], stairs: [], coped: new Set() };
  const partOf = new Map<number, string>();
  for (const [name, make] of PARTS) {
    const n = b.added.length;
    make(S);
    for (const s of b.added.slice(n)) partOf.set(s.id, name);
  }
  for (const f of S.stairs) for (const s of f.steps) partOf.set(s.id, f.name);
  for (const id of S.coped) if (!partOf.has(id)) partOf.set(id, 'west wall'); // (the hall's own pieces, raised)

  // (what was drawn on the ground where a new piece stands now, two of the garden's lanterns among it; the pagoda is drawn from its own middle)
  b.removeDecor((d) => d.kind !== 'pagoda' && b.added.some((s) => d.pos.x > s.box.min.x && d.pos.x < s.box.max.x && d.pos.z > s.box.min.z && d.pos.z < s.box.max.z && d.pos.y > s.box.min.y - 0.01 && d.pos.y < s.box.max.y - 0.05));

  // THE COPINGS of the walls over 79.5, by the palace's own function: the last solids of all (it counts its ids by itself, so `b` adds nothing after it)
  const before = new Set(level.solids);
  copeWalls(level, (s) => S.coped.has(s.id));
  const copings = level.solids.filter((s) => !before.has(s)), of = COPINGS_OF.get(level);
  for (const s of copings) partOf.set(s.id, partOf.get(of!.get(s.id)!)!);
  returnFromPockets(level);

  const gone = new Set(S.removed);
  const built: TempleCourtBuilt = { added: [...b.added, ...copings], changed: S.changed.filter((s) => !gone.has(s.id)), removed: S.removed, stairs: S.stairs, partOf };
  TEMPLE_COURT_OF.set(level, built);
  return built;
}

// ---------------------------------------------------------------------------------------------- LISTS ONLY: nothing reads them yet
/** Is the court built in this level? By the gatehouse's own tag. */
export const courtStands = (level: Level): boolean => level.solids.some((s) => s.tag === 'temple-gatehouse');

/** The court's space: up to 77.3, so that whoever stands on the terrace (72.77) is inside it. */
export const COURT_SPACE = { x0: -28, z0: 842, x1: 42, z1: 895, y0: 67.2, y1: 77.3 };

/** THE COURT's GATE, for `placeGates` later. Number 4 is still the drawbridge's (`PALACE_GATES`, G5): that record goes when this one comes, or
 *  `gateStands` throws. */
export const COURT_GATE: BarredGate = {
  id: 4,
  look: 'portcullis',
  bar: [box3(-5, 68, 895.2, 5, 76.5, 895.7)],
  court: box3(COURT_SPACE.x0, COURT_SPACE.y0, COURT_SPACE.z0, COURT_SPACE.x1, COURT_SPACE.y1, COURT_SPACE.z1),
  groups: [530, 531, 532],
};

/** they face the foot of the entrance stair, where he comes in (the brief gives no facings) */
const FOOT = { x: (COURT.entrance.x0 + COURT.entrance.x1) / 2, z: COURT.entrance.z1 };
const facing = (x: number, z: number) => r3(yawOf({ x: FOOT.x - x, y: 0, z: FOOT.z - z }));
const post = (id: number, group: number, cls: GarrisonPost['class'], x: number, y: number, z: number, walk?: true): GarrisonPost => ({ id, space: 'K5', group, class: cls, at: [x, y, z], yaw: facing(x, z), ...(walk ? { walk } : {}) });

/** THE COURT's EIGHT (ids 3080 … 3087 and groups 530 … 532 are used nowhere else in `src`). */
export const COURT_POSTS: readonly GarrisonPost[] = [
  // 530 — the ronin, on the pond
  post(3080, 530, 'wanderer', -5.5, 67.7, 883),
  // 531 — the berserker before the barracks' door, a red either side
  post(3081, 531, 'berserker', 24.4, 68, 868),
  post(3082, 531, 'blade', 22, 68, 862.6),
  post(3083, 531, 'blade', 22, 68, 873.4),
  // 532 — the terrace: the BLUE KNIGHT's STAND-IN (his class is not on main yet: a heavy holds his place) and three archers
  post(3084, 532, 'heavy', 0, 72.77, 848.5, true),
  post(3085, 532, 'archer', -6.4, 72.77, 853.3, true),
  post(3086, 532, 'archer', -1, 72.77, 853.4, true),
  post(3087, 532, 'archer', 2.2, 72.77, 852.5, true),
];

/** The resume point at the head of the covered way's stair, facing the platform (west). Its number is the GARDEN GATE shrine's (`shrines.ts`): it takes
 *  that one's place. */
export const ENTRANCE_SHRINE = { id: 23, x: 19, y: 73, z: 838.8, yaw: r3(yawOf({ x: -1, y: 0, z: 0 })) };
