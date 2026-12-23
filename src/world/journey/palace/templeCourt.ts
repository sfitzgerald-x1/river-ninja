// THE TEMPLE's COURT, third build: SOLIDS AND RETURN ZONES ONLY, behind `TEMPLE_COURT_ON` (off). Stretched coordinates, seed 1. It takes the garden
// of still water out (its island, bridges and flights, the moat's steps, the slot gorge south of z 912) and puts a closed court in its place: from
// gate 3 up a covered way to a platform (73) on the court's axis, down the entrance stair into the court (68), out by the gatehouse and up the great
// stair to the forecourt (78). The pagoda is main's, closed and solid, moved whole to its own ground in the north-east, all its roofs shedding; the
// archers' stand is a building of its own in the south-west. THE GROUND IS WORLD TERRAIN's (`TEMPLE_COURT_GROUND_ON`, palaceGround.ts): both switches
// belong together.
//
// The last call of the palace's build, so no built id moves. The posts, the gate and the shrine at the end are lists only: nothing reads them yet.
//
// WHERE THE BUILT LEVEL DIFFERS FROM THE BRIEFS, the built level was followed:
//  - the audience hall's east wall runs to z 869 (not 853), then the stair tower S3 to z 876: over z 853 … 866 the west wall is that wall, raised to
//    85, from z 876 a wall of its own. The drawbridge's doorway in it (z 854 … 858) is walled up, or the court would have a hole;
//  - the west wall ends at z 903, against the last stairwell's south wall: z 903.6 … 906 is that stairwell's inside;
//  - the east wall begins at z 833, the south wall's face;
//  - World Terrain's ground takes out every drawn record on the cells it changes, the snow cherry (with its trunk) among them and perhaps the pagoda's
//    and its lantern's: what is still there is moved, its id kept; what is gone is set up again as main has it (`MAINS`).
import type { BarredGate, Decor, Level, Solid } from '../../../core/contract';
import { box3, yawOf, type Box3, type Vec3 } from '../../../core/math';
import { pagodaRoofs, SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { TRUNK_COLUMN_HEIGHT, trunkBaseRadius } from '../../trunks';
import { copeWalls, COPING, COPINGS_OF, POCKET } from './copings';
import type { GarrisonPost } from './garrison';
import { GORGE_FILL, gorgeRocks } from './gorgeFill';
import { LADDER, PALACE_BY, PalaceBuilder } from './kit';
import { WEST } from './westWing';

/** THE COURT's SWITCH (not one of `PALACE_STAGES`: two tests turn every one of those on when they restore). */
export const TEMPLE_COURT_ON = { on: false };
/** The three pieces of cover on the archers' stand: OFF until the camera looks past them and the renderer fades them (`cameraTag: 'fades'`). Standing
 *  before one, the lens jumped to his back (9.5 % of a fight up there; 0 % once it looks past them). */
export const COURT_COVER_ON = { on: false };

type Rect = { x0: number; z0: number; x1: number; z1: number };
type Span = [number, number];

/** EVERY MEASURE: a building moves by its own line here. */
export const COURT = {
  floor: LADDER.floor,
  /** a closing wall's foot is never higher */
  foot: 67.4,
  /** a shedding roof's thickness at its eave */
  eave: 0.3,
  /** A WIDE ROOF STEPS DOWN toward its eave, course by course (World Construction's tries with the real player: a level one 9 m wide put him back in half
   *  of them, a stepped one in none of 23,275; Movement: no course under 0.3 m from the next, none over 3.2 m wide in the open or 1.9 m at a wall) */
  roofStep: 0.35,

  // what goes
  /** what the garden built goes inside this rect; the south wall walk's own flight (x −21 … −18) stays */
  cleared: { x0: -28, z0: 836.5, x1: 44, z1: 897 },
  keptFlight: { x0: -21.01, z0: 836.49, x1: -17.99, z1: 840 },
  /** the slot gorge goes south of `z1`; only what stands inside this rect is leg 4's gorge */
  gorge: { x0: 50, z0: 840, x1: 62, z1: 912 },
  /** what the forecourt gives up to the great stair and its walls */
  forecourt: { x0: -10, z0: 900, x1: 10, z1: 916 },

  // the way in
  /** up from gate 3 along z 836.5 … 841, then (level, from x 20 on) over to the south wall and out along it by the `corridor`: so he comes onto the
   *  platform at its back and turns to the gate 6 m before the stair (the captain: the way itself points at the gate) */
  way: { x0: 14, z0: 836.5, x1: 36, z1: 841, wall: 0.25, stair: [20, 28] as Span, ceiling: 77, /** its roof's lowest course: it falls from the south wall to the court */ top: 77.3 },
  corridor: { x0: 4.5, z0: 833, x1: 14, z1: 837.5 },
  platform: { x0: -4.5, z0: 833, x1: 4.5, z1: 841, top: 73, /** north of it it stands on the ground, south of it on the wall walk's deck */ deckTo: 836.5 },
  entrance: { x0: -4, z0: 841, x1: 4, z1: 849 },
  stepDown: { x0: -7, z0: 833, x1: -4.5, z1: 836.5, steps: 9 },
  endWall: { x0: 20, z0: 833, x1: 20.5, z1: 836.5, top: 77.3 },

  // the way out
  gatehouse: { x0: -9, z0: 895, x1: 9, z1: 900, top: 79, open: [-5, 5] as Span, head: 76.5 },
  /** its flight to `z1`, then a level landing to `head`, the forecourt's floor */
  great: { x0: -8, z0: 900, x1: 8, z1: 912.3, top: 78, head: 916 },
  /** THE THRESHOLD: the ground under the landing climbs out of the stair's cut in its last 2 m (z 914 … 916), and on the ground's first edge behind it the
   *  motor saw that cliff and held him (20 of 20 walks up the stair, at z 915.97). So the floor runs on over that edge as a slab, between and beside the
   *  torii's piers, 2 cm over the forecourt's ground */
  threshold: { z0: 916, z1: 917.5, top: 78.02, x: [[-10, -4.2], [-3, 3], [4.2, 10]] as Span[] },
  /** on the landing: they leave 7 m open before the broken torii, so that whoever walks up passes the shrine within its reach (`COURT_HEAD_SHRINE`) */
  headScreens: { z0: 914, z1: 914.6, top: 81.5, x: [[-8, -3.5], [3.5, 8]] as Span[] },
  /** beside the great stair and the gatehouse: walls of 1 m each */
  beside: { top: 81, walls: [{ x0: -10, z0: 900, x1: -9, z1: 916 }, { x0: -9, z0: 900, x1: -8, z1: 916 }, { x0: 8, z0: 900, x1: 9, z1: 916 }, { x0: 9, z0: 900, x1: 10, z1: 916 }, { x0: -10, z0: 898, x1: -9, z1: 900 }, { x0: 9, z0: 898, x1: 10, z1: 900 }] as Rect[] },

  // the closing walls
  inner: { z0: 897, z1: 898, top: 79, west: [-28, -9] as Span, east: [9, 44] as Span },
  /** the hall's wall is raised over `raised`, its old doorway closed over `door`; a wall of its own over `own` */
  west: { top: 85, hall: [-29, -28] as Span, raised: [853, 866] as Span, door: { z0: 854, z1: 858, head: 73 }, own: { x0: -29.5, z0: 876, x1: -28, z1: 903 } },
  east: { x0: 42, z0: 833, x1: 43.5, z1: 873, top: 84 },

  // the closed blocks
  /** its door in the east face, toward the court; exactly 1 m clear of the west wall */
  barracks: { x0: -27, z0: 862, x1: -19, z1: 886, /** its ridge */ top: 73.5, door: { z0: 872, z1: 876, head: 71, deep: 0.3 } },
  /** `top`: at the east wall, from where its roof falls to the court */
  storehouse: { x0: 37.1, z0: 856, x1: 42, z1: 868, top: 73.5 },
  /** `inset`: its body stands this far inside its eave, but for the east side, flush against the east wall (x 42) */
  drum: { x0: 34, z0: 845, x1: 42, z1: 853, top: 76, inset: 1 },

  /** the pagoda's middle (its size and heights are main's own) */
  pagoda: { x: 31.4, z: 885, /** its second storey stops him this far before its drawn wall: 2 m of its lowest eave are left to him, not 2.34, from where
   *  the slide-off always finds the edge (World Construction: 0 of 10,584 put back, against 64 of 11,858) */ collar: 0.34 },
  /** the snow cherry's trunk */
  cherry: { x: 32.5, z: 872.5 },

  /** THE ARCHERS' STAND: a deck solid to the ground; `leap`: the opening in its south railing; `door`: the one in the east, at the stair's head */
  stand: {
    x0: -25.5, z0: 842, x1: -9, z1: 855, top: 72.8,
    rail: 1.3,
    leap: [-17, -15] as Span,
    door: [846.4, 848.6] as Span,
    /** outside, along the east side: up from z1 south to z0, then the landing before the door */
    stair: { x0: -9, z0: 848.6, x1: -6.5, z1: 855, steps: 17 },
    cover: { side: 1, high: 2.6, at: [[-21, 847], [-16.8, 850], [-14.4, 845.6]] as [number, number][] },
  },
  railThick: 0.2,

  /** closed ground that gives him back to the court. All but the stairwell's end below every floor beside them (78), and all half a metre or more,
   *  through the wall, from any place he can stand on this side */
  pockets: [
    // west of the great stair, between the inner wall and the last stairwell / the forecourt's south wall
    box3(-28, 55, 898, -21.3, 77, 903),
    box3(-21.3, 55, 898, -10, 77, 906),
    // east of it; and on north of that, the low ground between the forecourt's annex (x 30) and the rock, before the upper ward's edge
    box3(10, 55, 898, 44, 77, 906),
    box3(30, 55, 906, 44, 77, 916),
    // the last stairwell over its filling (78), its walls 89.2, the forecourt's 81.5 and 0.6 m thick
    box3(-32.6, 77.5, 903.6, -22.3, 81.2, 934.4),
    // the wall walk's shut stretch behind the covered way, from the end wall to gate 3's gatehouse
    box3(20.7, 69.9, 833, 28, 76, 836.2),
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

/** THE DRAWN RECORDS THAT MOVE, as main has them (`LEG4.lake.sakura`, `LEG4.pagoda` and the garden's lanterns in leg4.ts, which cannot be imported here:
 *  it imports the palace), where they stand on main. Of the garden's six lanterns this one is the pagoda's: 1.7 m off its eaves. */
export const MAINS: Record<'cherry' | 'pagoda' | 'lantern', Omit<Decor, 'id' | 'leg'>> = {
  cherry: { kind: 'blossom', pos: { x: -7, y: 69, z: 877.3 }, yaw: 0.6, scale: 1.35, seed: 11, tag: 'snow-sakura' },
  pagoda: { kind: 'pagoda', pos: { x: -17, y: 68, z: 848.5 }, yaw: 0, scale: 1.6, seed: 55034, tag: 'landmark' },
  lantern: { kind: 'stoneLantern', pos: { x: -7, y: 68, z: 850 }, yaw: 0, scale: 1, seed: 91317, tag: 'garden' },
};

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

/** one of main's drawn records to its new place, its id kept; set up again where World Terrain's ground took it out */
function moveDecor(S: Site, which: keyof typeof MAINS, to: Vec3): void {
  const M = MAINS[which], d = S.level.decor.find((q) => q.kind === M.kind && q.tag === M.tag && Math.hypot(q.pos.x - M.pos.x, q.pos.z - M.pos.z) < 0.05);
  if (!d) { S.b.addDecor({ ...M, leg: 4, pos: to }); return; }
  d.pos = to;
  const rec = STRETCH_OF.get(S.level);
  if (rec) (rec.replaced ??= []).push({ kind: 'decor', id: d.id, by: PALACE_BY });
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

/** A roof in courses side by side across its width, from its low x or z on: [how wide, how many steps over the lowest]. All stand on one level, so that no
 *  slot opens between them; two of one height side by side are one course (the fence is 1.5 m a piece). Returns that level: where the body under it ends */
type Course = [wide: number, up: number];
function stepped(S: Site, r: Rect, along: 'x' | 'z', low: number, courses: readonly Course[]): number {
  const [a, w] = along === 'x' ? [r.z0, r.z1 - r.z0] : [r.x0, r.x1 - r.x0], y0 = r3(low - COURT.eave), sum = courses.reduce((n, [c]) => n + c, 0);
  if (Math.abs(sum - w) > 1e-6) throw new Error(`the temple's court: a roof's courses are ${sum} m wide together, its building ${w}`);
  let at = a;
  for (const [c, up] of courses) {
    const s0 = r3(at), s1 = r3(at + c), top = r3(low + up * COURT.roofStep);
    S.b.solid(along === 'x' ? box3(r.x0, y0, s0, r.x1, top, s1) : box3(s0, y0, r.z0, s1, top, r.z1), 'roof', 'court-roof', { slideTop: true });
    at += c;
  }
  return y0;
}
/** the lowest course of a roof whose highest is `top`, `n` steps over it */
const eaveOf = (top: number, n: number) => r3(top - n * COURT.roofStep);

/** a flight of exactly `n` even steps, one solid mass from `y0` (the kit's own chooses its number itself) */
function flight(S: Site, r: Rect, rises: '+x' | '-z', n: number, foot: number, top: number, y0: number, material: Solid['material']): Solid[] {
  const run = (rises === '+x' ? r.x1 - r.x0 : r.z1 - r.z0) / n;
  return Array.from({ length: n }, (_, k) => {
    const y = k === n - 1 ? top : r3(foot + ((top - foot) * (k + 1)) / n);
    return S.b.solid(rises === '+x' ? box3(r3(r.x0 + run * k), y0, r.z0, r.x1, y, r.z1) : box3(r.x0, y0, r.z0, r.x1, y, r3(r.z1 - run * k)), material, 'court-stair');
  });
}

const rail = (S: Site, x0: number, z0: number, x1: number, z1: number, y: number, high: number) => S.b.solid(box3(x0, y, z0, x1, r3(y + high), z1), 'wood', 'court-rail', { slideTop: true });

// ---------------------------------------------------------------------------------------------- what goes
const GARDEN_TAGS = new Set(['bridge', 'lake-bridge', 'walk-stair', 'moat-landing', 'rock']);
const GORGE_TAGS = new Set(['temple-step', 'run-rock', GORGE_FILL.tag, 'bridge-span', 'bridge-abutment', 'broken-bridge', 'broken-bridge-post']);

/** By tag and place, never by id. */
function clearSite(S: Site): void {
  const { level, b } = S, C = COURT, G = C.gorge, F = C.forecourt;
  // THE GARDEN: its bridges, flights and rocks. (The island is ground; the snow cherry moves: `snowCherry`.)
  removeSolids(S, (s) => within(s.box, C.cleared) && GARDEN_TAGS.has(s.tag ?? '') && !(s.tag === 'walk-stair' && within(s.box, C.keptFlight)));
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
  for (const r of [C.way, C.corridor, C.platform, C.entrance, C.stand, C.stand.stair, C.gatehouse, C.barracks, C.drum, C.storehouse]) b.clearAround(r.x0, r.z0, r.x1, r.z1, 1, 1.5);
}

// ---------------------------------------------------------------------------------------------- the way in
function platform({ b }: Site): void {
  const P = COURT.platform;
  b.block(P.x0, P.deckTo, P.x1, P.z1, P.top, 'stone', 'court-platform');
  b.slab(P.x0, LADDER.deck, P.z0, P.x1, P.top, P.deckTo, 'stone', 'court-platform');
}

/** Open to the platform at its west end; along gate 3's gatehouse (x 28 … 36) that is its south side. */
function coveredWay(S: Site): void {
  const { b } = S, W = COURT.way, K = COURT.corridor, t = W.wall, in0 = W.z0 + t, in1 = W.z1 - t, top = COURT.platform.top, x = W.stair[0];
  // the level floor: the crossing (x 14 … 20) and the corridor, their south part on the wall walk's deck
  b.block(r3(W.x0 + t), W.z0, x, in1, top, 'stone', 'court-platform');
  b.block(K.x0, W.z0, r3(W.x0 + t), K.z1, top, 'stone', 'court-platform');
  b.slab(K.x0, LADDER.deck, K.z0, x, top, W.z0, 'stone', 'court-platform');
  S.stairs.push({ name: 'covered way stair', foot: COURT.floor, top, steps: b.stair('-x', W.stair[0], W.stair[1], in0, in1, top, 'court-stair', COURT.floor) });
  const w = (x0: number, z0: number, x1: number, z1: number) => b.block(x0, z0, x1, z1, W.ceiling, 'plaster', 'covered-way-wall');
  w(x, W.z0, W.stair[1], in0);
  w(W.x0, in1, W.x1, W.z1);
  w(W.x1 - t, W.z0, W.x1, in1);
  w(W.x0, K.z1, r3(W.x0 + t), in1);
  w(K.x0, K.z1, W.x0, r3(K.z1 + t));
  // (one slope everywhere, from the south wall to the court: a ridge over the way would leave a valley at the crossing)
  stepped(S, { x0: x, z0: W.z0, x1: W.x1, z1: W.z1 }, 'x', W.top, [[1.5, 2], [1.5, 1], [1.5, 0]]);
  stepped(S, { x0: W.x0, z0: K.z0, x1: x, z1: W.z1 }, 'x', W.top, [[0.95, 5], [0.95, 5], [1.22, 4], [1.22, 3], [1.22, 2], [1.22, 1], [1.22, 0]]);
  stepped(S, { x0: K.x0, z0: K.z0, x1: W.x0, z1: r3(K.z1 + t) }, 'x', W.top, [[0.95, 2], [0.95, 2], [1.425, 1], [1.425, 0]]);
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
const threshold = ({ b }: Site) => { const H = COURT.threshold; for (const [x0, x1] of H.x) b.slab(x0, 77.4, H.z0, x1, H.top, H.z1, 'stone', 'forecourt-floor'); };
const headScreens = ({ b }: Site) => { const G = COURT.great, H = COURT.headScreens; for (const [x0, x1] of H.x) b.slab(x0, G.top, H.z0, x1, H.top, H.z1, 'stone', 'forecourt-screen').slideTop = true; };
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
  const { b } = S, B = COURT.barracks, d = B.door, x = r3(B.x1 - d.deep), m = (d.z0 + d.z1) / 2, tag = 'court-barracks';
  const cut = stepped(S, B, 'z', eaveOf(B.top, 2), [[1.5, 0], [1.5, 1], [1, 2], [1, 2], [1.5, 1], [1.5, 0]]);
  b.block(B.x0, B.z0, x, B.z1, cut, 'plaster', tag);
  b.block(x, B.z0, B.x1, d.z0, cut, 'plaster', tag);
  b.block(x, d.z1, B.x1, B.z1, cut, 'plaster', tag);
  b.slab(x, d.head, d.z0, B.x1, cut, d.z1, 'plaster', tag);
  // (the double door's two shut leaves, flush with the face: no ledge)
  b.block(x, d.z0, B.x1, m, d.head, 'wood', 'court-door');
  b.block(x, m, B.x1, d.z1, d.head, 'wood', 'court-door');
}
function drumTower(S: Site): void {
  const D = COURT.drum, i = D.inset;
  S.b.block(D.x0 + i, D.z0 + i, D.x1, D.z1 - i, r3(D.top - COURT.eave), 'wood', 'court-drum-tower');
  roof(S, D, 'x');
}
function storehouse(S: Site): void {
  const r = COURT.storehouse;
  const cut = stepped(S, r, 'z', eaveOf(r.top, 2), [[1.5, 0], [1.5, 1], [0.95, 2], [0.95, 2]]);
  S.b.block(r.x0, r.z0, r.x1, r.z1, cut, 'plaster', 'court-storehouse');
}

/** THE LAST STAIRWELL, FILLED: from its landing (78.1) the forecourt's west wall is 3 m high, so shutting the gap alone would not hold. Its stairs, landings
 *  and partition go, and one block stands in their place, over the floor on the terrace's level: over the head of the opening at its foot (77.5) and flush
 *  with that wall's inside, so it seals the foot by itself, under stone up to 89.2. No higher: from the entrance the temple stands free beside it (the
 *  captain), and a wide top up there would be a new place to stand beside his hall's roof. Over it a pocket (`COURT.pockets`) gives back whoever comes over
 *  the forecourt's west wall (81.5) from behind the gate. */
const WELL = { x0: WEST.s4.x0 + WEST.s4.wall, z0: WEST.s4.z0 + 0.6, x1: WEST.s4.x1, z1: WEST.s4.z1 - 0.6 };
function stairwellFilling(S: Site): void {
  const Q = WELL, gone = new Set(['walk-stair', 'stair-landing', 'stair-partition', 'door-sill']);
  removeSolids(S, (s) => gone.has(s.tag ?? '') && s.box.min.x >= Q.x0 - 0.5 && s.box.max.x <= WEST.s4.x1 + 1.3 && s.box.min.z >= Q.z0 && s.box.max.z <= Q.z1 + 1e-6 && s.box.max.y > WEST.terrace);
  S.b.solid(box3(r3(Q.x0), WEST.terrace, r3(Q.z0), Q.x1, 78, r3(Q.z1)), 'stone', 'court-wall');
}
/** ... and its foot, where gate 6's portcullis hung (that gate goes with the court): under a lintel that is stone up to the walls' tops, so it holds alone */
function stairwellFoot(S: Site): void {
  const { x0, wall: t, g6 } = WEST.s4;
  S.b.solid(box3(x0, WEST.terrace, g6.z0, r3(x0 + t), g6.head, g6.z1), 'stone', 'court-wall');
}

/** THE LAST STAIRWELL's WAY INTO THE FORECOURT, SHUT: it came up behind the gate, and the terrace strip outside the west wall still leads to its foot
 *  through the alleys. One piece like the wall on either side of it, their height and their shedding top. */
function westGap(S: Site): void {
  const G = WEST.gap, on = S.level.solids.filter((s) => s.tag === 'temple-wall' && near(s.box.min.x, -22) && near(s.box.max.x, -21.4) && (near(s.box.max.z, G.z0) || near(s.box.min.z, G.z1)));
  if (on.length !== 2 || !near(on[0].box.max.y, on[1].box.max.y)) throw new Error(`the temple's court: ${on.length} pieces of wall beside the west gap, not two of one height`);
  const w = on[0].box, y0 = Math.min(on[0].box.min.y, on[1].box.min.y, 78);
  S.b.solid(box3(w.min.x, y0, G.z0, w.max.x, w.max.y, G.z1), on[0].material, 'temple-wall', on[0].slideTop ? { slideTop: true } : undefined);
}

// ---------------------------------------------------------------------------------------------- the pagoda, the cherry, the archers' stand
/** THE PAGODA, main's, MOVED WHOLE: its five storeys, five roofs and the finial by one offset, reshaped in place (ids, tags and heights kept), and with
 *  it its drawn record, its lantern and the archer who stands on its first roof. That roof sheds as the others do since `flagPagoda`. */
function pagoda(S: Site): void {
  const { level, b } = S, pieces = level.solids.filter((s) => s.tag === 'pagoda'), roofs = pagodaRoofs(level);
  if (roofs.length !== 6 || pieces.length !== 11) throw new Error(`the temple's court: the pagoda has ${pieces.length} pieces, ${roofs.length} of them roofs, not 11 and 6`);
  const R = roofs[0].box, at = mid(R), dx = r3(COURT.pagoda.x - at.x), dz = r3(COURT.pagoda.z - at.z);
  const to = (p: Vec3): Vec3 => ({ x: r3(p.x + dx), y: p.y, z: r3(p.z + dz) });

  // (its archer: whoever is posted on the first roof, by place)
  const rec = STRETCH_OF.get(level);
  for (const e of level.spawns.enemies) {
    if (e.pos.x < R.min.x || e.pos.x > R.max.x || e.pos.z < R.min.z || e.pos.z > R.max.z || Math.abs(e.pos.y - R.max.y) > 0.1) continue;
    e.pos = to(e.pos);
    if (e.patrol) e.patrol = e.patrol.map(to);
    if (rec) (rec.replaced ??= []).push({ kind: 'enemy', id: e.id, by: PALACE_BY });
  }

  b.clearAround(r3(R.min.x + dx), r3(R.min.z + dz), r3(R.max.x + dx), r3(R.max.z + dz), 1.5, 1.5);
  removeSolids(S, (s) => s.tag === 'pagoda-foot');
  for (const s of pieces) reshape(S, s, { min: to(s.box.min), max: to(s.box.max) });
  b.flag(roofs[0]);
  const second = pieces.filter((s) => Math.abs(s.box.min.y - roofs[0].box.max.y) < 0.002), c = COURT.pagoda.collar;
  if (second.length !== 1) throw new Error(`the temple's court: ${second.length} storeys stand on the pagoda's lowest roof`);
  const W = second[0].box;
  reshape(S, second[0], box3(r3(W.min.x - c), W.min.y, r3(W.min.z - c), r3(W.max.x + c), W.max.y, r3(W.max.z + c)));

  // (its foot stands 0.6 m under the level court; were the ground lower anywhere, stone closes it, flush under the walls)
  const F = pieces.reduce((p, q) => (q.box.min.y < p.box.min.y ? q : p)).box, low = b.low(F.min.x, F.min.z, F.max.x, F.max.z);
  if (low < F.min.y) b.solid(box3(F.min.x, r3(low - 0.6), F.min.z, F.max.x, F.min.y, F.max.z), 'stone', 'pagoda-foot');

  moveDecor(S, 'pagoda', to(MAINS.pagoda.pos));
  const l = to(MAINS.lantern.pos);
  moveDecor(S, 'lantern', { ...l, y: r3(b.ph.terrainHeight(l.x, l.z)) });
}

/** THE SNOW CHERRY: main's tree and its trunk column (leg4.ts), at a new place. */
function snowCherry(S: Site): void {
  const { level, b } = S, { x, z } = COURT.cherry, M = MAINS.cherry, r = trunkBaseRadius(M.kind, M.scale, M.seed)!, y = r3(b.ph.terrainHeight(x, z));
  const old = level.solids.find((s) => s.tag === 'trunk' && Math.hypot(mid(s.box).x - M.pos.x, mid(s.box).z - M.pos.z) < 0.05);
  const box = box3(r3(x - r), r3(y - 0.6), r3(z - r), r3(x + r), r3(y + TRUNK_COLUMN_HEIGHT), r3(z + r));
  b.clearAround(box.min.x, box.min.z, box.max.x, box.max.z, 1.5, 1.5);
  if (old) reshape(S, old, box);
  else b.solid(box, 'wood', 'trunk', { shape: 'cylinder', leg: 4 });
  moveDecor(S, 'cherry', { x, y, z });
}

/** THE ARCHERS' STAND: it touches nothing. Its railing stands inside its edges, on all four sides, open at the leap and at the stair's head. */
function archersStand(S: Site): void {
  const { b } = S, D = COURT.stand, T = D.stair, q = COURT.railThick, top = D.top, [l0, l1] = D.leap, [d0, d1] = D.door;
  const foot = Math.min(COURT.foot, r3(b.low(D.x0, D.z0, T.x1, D.z1) - 0.6));
  b.solid(box3(D.x0, foot, D.z0, D.x1, top, D.z1), 'wood', 'court-stand');
  const r = (x0: number, z0: number, x1: number, z1: number) => rail(S, x0, z0, x1, z1, top, D.rail);
  r(D.x0, D.z0, l0, r3(D.z0 + q)); // south, either side of the leap
  r(l1, D.z0, D.x1, r3(D.z0 + q));
  r(D.x0, r3(D.z1 - q), D.x1, D.z1); // north
  r(D.x0, r3(D.z0 + q), r3(D.x0 + q), r3(D.z1 - q)); // west
  r(r3(D.x1 - q), r3(D.z0 + q), D.x1, d0); // east, either side of the door
  r(r3(D.x1 - q), d1, D.x1, r3(D.z1 - q));
  // the stair, and the landing with its railing on the south and the east
  S.stairs.push({ name: 'stand stair', foot: COURT.floor, top, steps: flight(S, T, '-z', T.steps, COURT.floor, top, foot, 'wood') });
  b.solid(box3(T.x0, foot, d0, T.x1, top, T.z0), 'wood', 'court-stand');
  r(T.x0, d0, T.x1, r3(d0 + q));
  r(r3(T.x1 - q), r3(d0 + q), T.x1, T.z0);
  // the three pieces of cover
  const C = D.cover, h = C.side / 2;
  if (COURT_COVER_ON.on) for (const [x, z] of C.at) b.solid(box3(r3(x - h), top, r3(z - h), r3(x + h), r3(top + C.high), r3(z + h)), 'wood', 'court-cover', { slideTop: true });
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
  ['threshold at the torii', threshold],
  ['screens on the landing', headScreens],
  ['walls beside the great stair', besideStair],
  ['inner wall', innerWall],
  ['west wall', westWall],
  ['east wall', eastWall],
  ['west gap', westGap],
  ["the last stairwell's foot", stairwellFoot],
  ["the last stairwell's filling", stairwellFilling],
  ['barracks', barracks],
  ['drum tower', drumTower],
  ['storehouse', storehouse],
  ['pagoda', pagoda],
  ['snow cherry', snowCherry],
  ["archers' stand", archersStand],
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

  // (what was drawn on the ground where a new piece or the pagoda stands now; not the pagoda's own record, drawn from its middle, nor the cherry in its trunk)
  const stands = [...b.added, ...S.changed.filter((s) => s.tag === 'pagoda')];
  b.removeDecor((d) => d.kind !== 'pagoda' && d.tag !== MAINS.cherry.tag && stands.some((s) => d.pos.x > s.box.min.x && d.pos.x < s.box.max.x && d.pos.z > s.box.min.z && d.pos.z < s.box.max.z && d.pos.y > s.box.min.y - 0.01 && d.pos.y < s.box.max.y - 0.05));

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

/** The court's space: up to 77.3, so that whoever stands on the archers' stand (72.8) is inside it. */
export const COURT_SPACE = { x0: -28, z0: 842, x1: 42, z1: 895, y0: 67.2, y1: 77.3 };

/** THE COURT's GATE, for `placeGates` later. Number 4 is still the drawbridge's (`PALACE_GATES`, G5): that record goes when this one comes, or
 *  `gateStands` throws. */
export const COURT_GATE: BarredGate = {
  id: 4,
  look: 'portcullis',
  bar: [box3(-5, 68, 895.2, 5, 76.5, 895.7)],
  court: box3(COURT_SPACE.x0, COURT_SPACE.y0, COURT_SPACE.z0, COURT_SPACE.x1, COURT_SPACE.y1, COURT_SPACE.z1),
  groups: [530, 531, 532],
  // (THE THREE KEEPERS by name: the ronin, the berserker, the Sorceress; their people need not fall)
  keepers: true,
  only: [3080, 3081, 3084],
};

/** they face the foot of the entrance stair, where he comes in (the brief gives no facings) */
const FOOT = { x: (COURT.entrance.x0 + COURT.entrance.x1) / 2, z: COURT.entrance.z1 };
const facing = (x: number, z: number) => r3(yawOf({ x: FOOT.x - x, y: 0, z: FOOT.z - z }));
const post = (id: number, group: number, cls: GarrisonPost['class'], x: number, y: number, z: number, walk?: true): GarrisonPost => ({ id, space: 'K5', group, class: cls, at: [x, y, z], yaw: facing(x, z), ...(walk ? { walk } : {}) });

/** THE COURT's EIGHT (ids 3080 … 3087 and groups 530 … 532 are used nowhere else in `src`). */
export const COURT_POSTS: readonly GarrisonPost[] = [
  // 530 — the ronin, on the pond
  post(3080, 530, 'wanderer', 12, 67.7, 867),
  // 531 — the berserker before the barracks' door, a red either side
  post(3081, 531, 'berserker', -13, 68, 872),
  post(3082, 531, 'blade', -9, 68, 866),
  post(3083, 531, 'blade', -10, 68, 878),
  // 532 — the stand: the SORCERESS's STAND-IN (her class is not on main yet: an archer holds her place) and three archers
  post(3084, 532, 'archer', -12.9, 72.8, 848.8, true),
  post(3085, 532, 'archer', -10.8, 72.8, 852.7, true),
  post(3086, 532, 'archer', -14.4, 72.8, 853.4, true),
  post(3087, 532, 'archer', -19, 72.8, 853.4, true),
];

/** The resume point in the covered way, past the head of its stair, facing west along it to the platform. Its number is the GARDEN GATE shrine's (`shrines.ts`): it takes
 *  that one's place. */
export const ENTRANCE_SHRINE = { id: 23, x: 17, y: 73, z: 838.6, yaw: r3(yawOf({ x: -1, y: 0, z: 0 })) };

/** THE FORECOURT SHRINE's place with the court built (its number stays): on the landing at the great stair's head, before the screens' opening. Nobody walks past it. */
export const COURT_HEAD_SHRINE = { id: 25, x: 0, y: COURT.great.top, z: 913 };
