// THE TEMPLE's GARDEN: ITS WALLS AND WHAT THEY CLOSE, solids and return zones only, behind `TEMPLE_COURT_ON` (off). Stretched coordinates, seed 1. It takes
// the garden of still water out (its island, bridges and flights, the moat's steps, the wall walk along its south wall, the slot gorge south of z 912) and
// closes the ground in its place: he comes out of gate 3 onto the floor (68), over a terrace into the garden, and leaves by the gatehouse and up the great stair to the forecourt (78).
// Along the west side he finds no hold: its outer half metre is ice (`westIce`, a switch of its own in `COURT.ice`).
// EVERY PLACE AND SIZE OF THE GARDEN IS READ FROM `gardenPlan.ts`; here stand only the measures of the walls themselves.
// THE GROUND IS WORLD TERRAIN's (`TEMPLE_COURT_GROUND_ON`, palaceGround.ts): both switches belong together.
//
// The last call of the palace's build, so no built id moves. The pagoda is built in courtPagoda.ts; the posts, the gate and the shrines are lists in courtKeepers.ts.
//
// WHAT THE WALLS FOLLOW IN THE BUILT LEVEL:
//  - the south wall is the lane's (`ARROW_WALK.gardenWall`): it already runs from the hall to the east wall, whole but for gate 3, so nothing is added to it;
//  - the audience hall's east wall runs to z 869, then the stair tower S3 to z 876: over z 853 … 866 the west wall is that wall, raised to
//    85, from z 876 a wall of its own. The drawbridge's doorway in it (z 854 … 858) is walled up, or the garden would have a hole;
//  - the wall walk's door into the hall (z 833.5 … 835.5) is walled up from its foot: with the walk gone its sill would be a step in the face;
//  - the west wall ends at z 903, against the last stairwell's south wall: z 903.6 … 906 is that stairwell's inside;
//  - the east wall's first 9 m are the palace's own (`GARDEN.east`, top 86.2): the garden's goes on from its end, on the same face. The berserker's yard lies
//    behind it in the rock, and over his gate the archers' walk is let into its face.
import type { Decor, Level, Solid } from '../../../core/contract';
import { box3, yawOf, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { STRETCH_OF } from '../../stretch';
import { copeWalls, COPING, COPINGS_OF, POCKET } from './copings';
import { pagoda } from './courtPagoda';
import { GARDEN } from './garden';
import { gardenParts } from './gardenParts';
import { GARDEN_PLAN, type Rect } from './gardenPlan';
import { GORGE_FILL, gorgeRocks } from './gorgeFill';
import { LADDER, PALACE_BY, PalaceBuilder } from './kit';
import { WEST } from './westWing';

export { COURT_GATE, COURT_HEAD_SHRINE, COURT_POSTS, COURT_SPACE, ENTRANCE_SHRINE } from './courtKeepers';

/** THE COURT's SWITCH (not one of `PALACE_STAGES`: two tests turn every one of those on when they restore). */
export const TEMPLE_COURT_ON = { on: false };

type Span = [number, number];

/** the plan's ground, its gate and the berserker's (as plain numbers) */
const GROUND: Rect = GARDEN_PLAN.bounds;
const GATE: { x0: number; x1: number; z: number } = GARDEN_PLAN.gate;
const BERSERKER: { z: number; half: number; head: number; yard: { x1: number; z0: number; z1: number }; walk: { top: number; x1: number; z0: number; z1: number }; stair: { x0: number; z0: number; z1: number; landing: number } } = GARDEN_PLAN.berserkerGate;
const TERRACE: { top: number; up: Rect; floor: Rect; down: Rect; steps: number } = GARDEN_PLAN.terrace;
/** the garden's own east wall: its outer face and its top */
const EAST = { out: GROUND.x1 + 1.5, top: 86 };
/** the stone round the berserker's yard and round the archers' walk: how thick it is, and the heights of the two ceilings */
const HOUSING = { wall: 1, yard: 74, walk: BERSERKER.walk.top + 3.5 };

/** EVERY MEASURE of the walls. What the plan holds is read from it. */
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
  /** the slot gorge goes south of `z1`; only what stands inside this rect is leg 4's gorge */
  gorge: { x0: 50, z0: 840, x1: 62, z1: 912 },
  /** what the forecourt gives up to the great stair and its walls */
  forecourt: { x0: -10, z0: 900, x1: 10, z1: 916 },

  // the way out
  gatehouse: { x0: -9, z0: GATE.z, x1: 9, z1: 900, top: 79, open: [GATE.x0, GATE.x1] as Span, head: 76.5 },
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
  inner: { z0: GROUND.z1, z1: GROUND.z1 + 1, top: 79, west: [GROUND.x0, -9] as Span, east: [9, GROUND.x1] as Span },
  /** the hall's wall is raised over `raised`, its old doorway closed over `door`; a wall of its own over `own` */
  west: { top: 85, hall: GARDEN.hall.east as Span, raised: [853, 866] as Span, door: { z0: 854, z1: 858, head: 73 }, own: { x0: GROUND.x0 - 1.5, z0: 876, x1: GROUND.x0, z1: 903 } },
  /** THE WEST SIDE GIVES NO HOLD: along it he ran to the top of the inner wall. The last `deep` of every piece whose face is `x`, from the south wall to the
   *  inner wall, is a solid of its own that sheds him, on the same face; `pieces`: how many stand there. The stair tower's south edge likewise.
   *  `on`: ITS OWN SWITCH, read when the garden is built (the Movement Audit flies it with and without). Off, the wall is whole and he can run along it */
  ice: { on: true, x: GROUND.x0, deep: 0.5, z: [GROUND.z0, GROUND.z1] as Span, pieces: 10, tag: 'court-ice' },
  /** on the face of the palace's own wall (`GARDEN.east`), from its end to the inner wall's outer face */
  east: { x0: GROUND.x1, z0: GARDEN.east.z1, x1: EAST.out, z1: GROUND.z1 + 1, top: EAST.top },
  /** THE BERSERKER's GATE in it: two shut leaves flush with the wall's face, `door` thick; behind them his yard, a closed room as wide as the walk over it, its
   *  ceiling at `ceiling` (under the walk at the gate's head). The leaves are the only solids with `tag`: whoever opens it takes them out */
  berserker: { z0: BERSERKER.z - BERSERKER.half, z1: BERSERKER.z + BERSERKER.half, head: BERSERKER.head, door: 0.3, yard: BERSERKER.yard, ceiling: HOUSING.yard, wall: HOUSING.wall, tag: 'berserker-gate' },
  /** THE ARCHERS' WALK over it: its floor at `top`, its ceiling at `roof`. The way in is open from its south end to the stair's `landing`, the parapet runs on from there */
  walk: { top: BERSERKER.walk.top, x1: BERSERKER.walk.x1, z0: BERSERKER.walk.z0, z1: BERSERKER.walk.z1, roof: HOUSING.walk, landing: BERSERKER.stair.landing },
  /** the walk's parapet and the terrace's balustrade: he looks and shoots over it, and its top sheds him */
  parapet: { high: 0.7, thick: 0.25 },
  /** a descent's two points stand this far behind and before the wall's face: up there the middle of the metre he stands up in */
  descent: 0.5,

  /** closed ground that gives him back to the court. All but the stairwell's and the two roofs' end below every floor beside them (78), and all lie half a metre
   *  or more, through the wall, from any place he can stand on this side */
  pockets: [
    // west of the great stair, between the inner wall and the last stairwell / the forecourt's south wall
    box3(GROUND.x0, 55, GROUND.z1 + 1, -21.3, 77, 903),
    box3(-21.3, 55, GROUND.z1 + 1, -10, 77, 906),
    // east of it, out to the east wall's face: the low ground behind the inner wall and what is left of the slot gorge (its floor 70), up to the upper ward's edge
    box3(10, 55, GROUND.z1 + 1, GROUND.x1, 77, 906),
    box3(30, 55, 906, GROUND.x1, 77, 916),
    // the last stairwell over its filling (78), its walls 89.2, the forecourt's 81.5 and 0.6 m thick
    box3(-32.6, 77.5, 903.6, -22.3, 81.2, 934.4),
    // on the roofs of the archers' walk and of the berserker's yard: a pit between the rock and the east wall, whose top (86) nobody up there touches it from
    box3(EAST.out, HOUSING.walk + HOUSING.wall, BERSERKER.walk.z0 - HOUSING.wall, BERSERKER.walk.x1 + HOUSING.wall, EAST.top - 1, BERSERKER.walk.z1 + HOUSING.wall),
    box3(BERSERKER.walk.x1 + HOUSING.wall, HOUSING.yard + HOUSING.wall, BERSERKER.yard.z0 - HOUSING.wall, BERSERKER.yard.x1 + HOUSING.wall, EAST.top - 1, BERSERKER.yard.z1 + HOUSING.wall),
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
 *  it imports the palace), where they stand on main. Of the garden's six lanterns this is the one beside the pagoda. */
export const MAINS: Record<'cherry' | 'pagoda' | 'lantern', Omit<Decor, 'id' | 'leg'>> = {
  cherry: { kind: 'blossom', pos: { x: -7, y: 69, z: 877.3 }, yaw: 0.6, scale: 1.35, seed: 11, tag: 'snow-sakura' },
  pagoda: { kind: 'pagoda', pos: { x: -17, y: 68, z: 848.5 }, yaw: 0, scale: 1.6, seed: 55034, tag: 'landmark' },
  lantern: { kind: 'stoneLantern', pos: { x: -7, y: 68, z: 850 }, yaw: 0, scale: 1, seed: 91317, tag: 'garden' },
};

export const r3 = (v: number) => Math.round(v * 1000) / 1000;
export const mid = (b: Box3) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
const within = (b: Box3, r: Rect) => { const c = mid(b); return c.x > r.x0 && c.x < r.x1 && c.z > r.z0 && c.z < r.z1; };
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** What every building function works on. */
export interface Site {
  level: Level;
  b: PalaceBuilder;
  changed: Solid[];
  removed: number[];
  stairs: CourtStair[];
  /** the walls over `COPING.over`: `copeWalls` gives them their coping, last of all */
  coped: Set<number>;
}
export const reshape = (S: Site, s: Solid, box: Box3): void => { S.b.reshape(s, box); if (!S.changed.includes(s)) S.changed.push(s); };

/** every solid matching `pred` goes (ids left unused), recorded as the kit records its own */
export function removeSolids(S: Site, pred: (s: Solid) => boolean): void {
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
export function moveDecor(S: Site, which: keyof typeof MAINS, to: Vec3): void {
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

/** A roof in courses side by side across its width, from its low x or z on: [how wide, how many steps over the lowest]. All stand on one level, so that no
 *  slot opens between them; two of one height side by side are one course (the fence is 1.5 m a piece). Returns that level: where the body under it ends */
type Course = [wide: number, up: number];
export function stepped(S: Site, r: Rect, along: 'x' | 'z', low: number, courses: readonly Course[]): number {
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

/** a flight of exactly `n` even steps, one solid mass from `y0` (the kit's own chooses its number itself) */
export function flight(S: Site, r: Rect, rises: '+x' | '+z' | '-z', n: number, foot: number, top: number, y0: number, material: Solid['material']): Solid[] {
  const run = (rises === '+x' ? r.x1 - r.x0 : r.z1 - r.z0) / n;
  return Array.from({ length: n }, (_, k) => {
    const y = k === n - 1 ? top : r3(foot + ((top - foot) * (k + 1)) / n);
    const box = rises === '+x' ? box3(r3(r.x0 + run * k), y0, r.z0, r.x1, y, r.z1) : rises === '+z' ? box3(r.x0, y0, r3(r.z0 + run * k), r.x1, y, r.z1) : box3(r.x0, y0, r.z0, r.x1, y, r3(r.z1 - run * k));
    return S.b.solid(box, material, 'court-stair');
  });
}

export const rail = (S: Site, x0: number, z0: number, x1: number, z1: number, y: number, high: number) => S.b.solid(box3(x0, y, z0, x1, r3(y + high), z1), 'wood', 'court-rail', { slideTop: true });

// ---------------------------------------------------------------------------------------------- what goes
const GARDEN_TAGS = new Set(['bridge', 'lake-bridge', 'walk-stair', 'moat-landing', 'walk-deck', 'merlon']);
const GORGE_TAGS = new Set(['temple-step', 'run-rock', GORGE_FILL.tag, 'bridge-span', 'bridge-abutment', 'broken-bridge', 'broken-bridge-post']);

/** By tag and place, never by id. */
function clearSite(S: Site): void {
  const { level, b } = S, C = COURT, G = C.gorge, F = C.forecourt;
  // THE GARDEN OF STILL WATER: its bridges and flights, and the wall walk along its south wall with its flights and merlons. (Its island is ground)
  removeSolids(S, (s) => within(s.box, GROUND) && GARDEN_TAGS.has(s.tag ?? ''));
  // what grew and lay in it, and its lanterns: everything in the new garden stands where the plan says
  b.clearAround(GROUND.x0, GROUND.z0, GROUND.x1, GROUND.z1, 0.01, 0.01);
  b.removeDecor((d) => d.kind === MAINS.lantern.kind && d.tag === MAINS.lantern.tag && d.pos.x > GROUND.x0 && d.pos.x < GROUND.x1 && d.pos.z > GROUND.z0 && d.pos.z < GROUND.z1);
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
  b.clearAround(C.gatehouse.x0, C.gatehouse.z0, C.gatehouse.x1, C.gatehouse.z1, 1, 1.5);
}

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

/** THE EAST WALL, in three pieces on one face: either side of the archers' walk, and over it. What closes it under the walk is the gate's (`berserkerGate`). */
function eastWall(S: Site): void {
  const { top, ...r } = COURT.east, W = COURT.walk;
  wall(S, { ...r, z1: W.z0 }, top);
  wall(S, { ...r, z0: W.z0, z1: W.z1 }, top, W.roof);
  wall(S, { ...r, z0: W.z1 }, top);
}

/** THE BERSERKER's GATE, HIS YARD AND THE ARCHERS' WALK OVER THEM (`COURT.berserker`, `COURT.walk`): one house of stone behind the wall's face. The yard has no way in
 *  but the leaves; the walk has none but its open front. The walk's floor carries a tag of its own: from the highest `walk-deck` the palace reads how far the
 *  valley has lifted it (`palaceLift`). */
function berserkerGate(S: Site): void {
  const { b } = S, E = COURT.east, D = COURT.berserker, Y = D.yard, W = COURT.walk, p = COURT.parapet, t = D.wall, tag = 'berserker-yard', deck = 'archers-walk';
  if (W.z0 !== Y.z0 || W.z1 !== Y.z1) throw new Error("the temple's garden: the archers' walk and the berserker's yard under it are not equally wide");
  const back = r3(W.x1 + t), end = r3(Y.x1 + t), z0 = r3(Y.z0 - t), z1 = r3(Y.z1 + t), m = (D.z0 + D.z1) / 2, face = r3(E.x0 + D.door), inner = r3(E.x0 + p.thick);
  b.clearAround(E.x0, z0, end, z1);
  b.removeDecor((d) => d.kind !== 'mist' && d.pos.x > E.x1 && d.pos.x < end && d.pos.z > z0 && d.pos.z < z1);
  // the wall itself on either side of the opening
  b.block(E.x0, W.z0, E.x1, D.z0, D.head, 'stone', 'court-wall');
  b.block(E.x0, D.z1, E.x1, W.z1, D.head, 'stone', 'court-wall');
  // round the walk: its two ends from the ground up, its back from the yard's ceiling up, its roof
  b.block(E.x1, z0, back, W.z0, W.roof, 'stone', tag);
  b.block(E.x1, W.z1, back, z1, W.roof, 'stone', tag);
  b.slab(W.x1, D.head, W.z0, back, W.roof, W.z1, 'stone', tag);
  b.slab(E.x1, W.roof, z0, back, r3(W.roof + t), z1, 'stone', tag);
  // round the rest of the yard, and its roof
  b.block(back, z0, end, Y.z0, D.ceiling, 'stone', tag);
  b.block(back, Y.z1, end, z1, D.ceiling, 'stone', tag);
  b.block(Y.x1, Y.z0, end, Y.z1, D.ceiling, 'stone', tag);
  b.slab(back, D.ceiling, z0, end, r3(D.ceiling + t), z1, 'stone', tag);
  // the walk's floor. (The parapet is that floor's edge too, from its underside up: a floor's edge flush under a wall is a ledge he hangs on)
  b.slab(E.x0, D.head, W.z0, W.x1, W.top, W.landing, 'stone', deck);
  b.slab(inner, D.head, W.landing, W.x1, W.top, W.z1, 'stone', deck);
  b.slab(E.x0, D.head, W.landing, inner, r3(W.top + p.high), W.z1, 'stone', 'archers-parapet').slideTop = true;
  // the shut leaves
  b.block(E.x0, D.z0, face, m, D.head, 'wood', D.tag);
  b.block(E.x0, m, face, D.z1, D.head, 'wood', D.tag);
}

/** HIS WAY UP TO THE ARCHERS, along the wall's face: a flight and its landing, solid to the ground. From the landing he turns into the walk. */
function archersStair(S: Site): void {
  const { b } = S, G = BERSERKER.stair, x1 = COURT.east.x0, { top } = COURT.walk, n = Math.ceil((top - COURT.floor) / LADDER.riser - 1e-9);
  const y0 = r3(b.low(G.x0, G.z0, x1, G.landing) - 0.6);
  S.stairs.push({ name: "archers' stair", foot: COURT.floor, top, steps: flight(S, { x0: G.x0, z0: G.z0, x1, z1: G.z1 }, '+z', n, COURT.floor, top, y0, 'stone') });
  b.solid(box3(G.x0, y0, G.z1, x1, top, G.landing), 'stone', 'court-stair');
}

/** THE BUTTRESSES: they break the wall's face toward the inner wall. As high as the wall, and shedding him as it does. */
function buttresses(S: Site): void {
  const { deep, wide, z: at } = GARDEN_PLAN.buttresses, E = COURT.east;
  for (const z of at) wall(S, { x0: r3(E.x0 - deep), z0: r3(z - wide / 2), x1: E.x0, z1: r3(z + wide / 2) }, E.top);
}

// ---------------------------------------------------------------------------------------------- the terrace
/** THE TERRACE he comes in over: one mass of stone with a flight on either side, a balustrade along every edge that has none. On both sides of the way up the
 *  ground between it and the south wall stays open: 7 m deep, as wide as the terrace reaches past the gatehouse, and open to the garden. */
function terrace(S: Site): void {
  const { b } = S, { top, floor: F, up: U, down: D, steps: n } = TERRACE, p = COURT.parapet, foot = COURT.floor;
  const base = (r: Rect) => r3(b.low(r.x0, r.z0, r.x1, r.z1) - 0.6);
  S.stairs.push({ name: 'terrace, the way up', foot, top, steps: flight(S, U, '+z', n, foot, top, base(U), 'stone') });
  S.stairs.push({ name: 'terrace, the way down', foot, top, steps: flight(S, D, '-z', n, foot, top, base(D), 'stone') });
  b.solid(box3(F.x0, base(F), F.z0, F.x1, top, F.z1), 'stone', 'garden-terrace');
  const south = r3(F.z0 + p.thick), north = r3(F.z1 - p.thick), west = r3(F.x0 + p.thick), east = r3(F.x1 - p.thick);
  const rails: Rect[] = [
    { x0: F.x0, z0: F.z0, x1: U.x0, z1: south }, { x0: U.x1, z0: F.z0, x1: F.x1, z1: south },
    { x0: F.x0, z0: north, x1: D.x0, z1: F.z1 }, { x0: D.x1, z0: north, x1: F.x1, z1: F.z1 },
    { x0: F.x0, z0: south, x1: west, z1: north }, { x0: east, z0: south, x1: F.x1, z1: north },
  ];
  for (const r of rails) b.solid(box3(r.x0, top, r.z0, r.x1, r3(top + p.high), r.z1), 'stone', 'garden-balustrade', { slideTop: true });
}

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
  // THE WALL WALK's DOOR INTO THE HALL, over its whole height, in one piece from its sill's foot: the sill goes. (Where the hall comes first the opening over
  // the sill is shut already: that piece grows down)
  const G = GARDEN.w4Door, at = (s: Solid) => near(s.box.min.x, x0) && near(s.box.max.x, x1) && near(s.box.min.z, G.z0) && near(s.box.max.z, G.z1);
  const sill = level.solids.find((s) => s.tag === 'door-sill' && at(s)), shut = level.solids.find((s) => s.tag === 'court-wall' && at(s) && near(s.box.max.y, G.head));
  if (!sill) throw new Error("the temple's garden: the wall walk's door into the hall has no sill");
  const foot = sill.box.min.y;
  removeSolids(S, (s) => s === sill);
  if (shut) reshape(S, shut, box3(x0, foot, G.z0, x1, G.head, G.z1));
  else b.slab(x0, foot, G.z0, x1, G.head, G.z1, 'stone', 'court-wall');
  // (in two at the inner wall's face: ice only as far as the garden reaches)
  const end = COURT.ice.z[1];
  wall(S, { ...W.own, z1: end }, W.top);
  wall(S, { ...W.own, z0: end }, W.top);
}

/** THE ICE ON THE WEST SIDE (`COURT.ice`). Found by place, after `westWall`: the hall's wall in its pieces, what fills its two doorways, the stair tower's east
 *  block, the court's own wall. Each ends half a metre earlier, its coping with it, and the layer stands in that half metre from the same foot to the same top:
 *  no face moves, nothing is hollow behind it. */
function westIce(S: Site): void {
  if (!COURT.ice.on) return;
  const { level, b } = S, I = COURT.ice, cut = r3(I.x - I.deep), [z0, z1] = I.z, T = WEST.s3;
  // (a piece the court built itself is no changed one)
  const resize = (s: Solid, box: Box3): void => { if (b.added.includes(s)) s.box = box; else reshape(S, s, box); };
  const layer = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => b.solid(box3(x0, y0, z0, x1, y1, z1), 'stone', I.tag, { slideTop: true });
  const TAGS = new Set(['court-wall', 'lintel', 'stair-tower']), caps = COPINGS_OF.get(level);
  const pieces = level.solids.filter((s) => TAGS.has(s.tag ?? '') && !s.slideTop && near(s.box.max.x, I.x) && s.box.min.z > z0 - 1e-6 && s.box.max.z < z1 + 1e-6);
  if (pieces.length !== I.pieces) throw new Error(`the temple's court: ${pieces.length} pieces stand along its west side between z ${z0} and ${z1}, not ${I.pieces}`);
  for (const s of pieces) {
    const { min, max } = s.box, capId = [...(caps ?? [])].find(([, w]) => w === s.id)?.[0], cap = level.solids.find((q) => q.id === capId);
    // (a wall raised by the court has no coping yet: `copeWalls` cuts it from the narrowed piece, whose top is the layer's)
    layer(cut, min.y, min.z, I.x, cap ? cap.box.max.y : max.y, max.z);
    resize(s, box3(min.x, min.y, min.z, cut, max.y, max.z));
    if (cap) resize(cap, box3(cap.box.min.x, cap.box.min.y, cap.box.min.z, cut, cap.box.max.y, cap.box.max.z));
  }
  // THE STAIR TOWER's SOUTH EDGE, over its whole width; its passage stays open under the roof's underside
  const tower = level.solids.filter((s) => s.tag === 'stair-tower' && near(s.box.min.z, T.z0));
  if (tower.length !== 3) throw new Error(`the temple's court: the stair tower has ${tower.length} pieces along z ${T.z0}, not 3`);
  for (const s of tower) {
    const { min, max } = s.box, back = r3(T.z0 + I.deep);
    layer(min.x, min.y, T.z0, max.x, max.y, back);
    resize(s, box3(min.x, min.y, back, max.x, max.y, max.z));
  }
}

// ---------------------------------------------------------------------------------------------- behind the gate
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

// ---------------------------------------------------------------------------------------------- the descents
/** One place where a wave comes down: where he stands up on the wall's top, where he lands on the floor before it (both the middle of his feet), and the
 *  way he faces into the garden. */
export interface GardenDescent { name: string; top: Vec3; foot: Vec3; into: Vec3; yaw: number }
/** THE DESCENTS OF THIS LEVEL (`GARDEN_PLAN.descents`), their heights read from what is built: on the finished level the lifted ones. For the waves' builder.
 *  THE WALLS' TOPS SHED (`slideTop`): nobody can be set down there as on a floor, whoever stands up there has to be held by the wave itself. */
export function gardenDescents(level: Level): GardenDescent[] {
  const ph = new PhysicsWorld(level), d = COURT.descent;
  return GARDEN_PLAN.descents.map(({ name, at: [x, z], into: way }) => {
    const into: Vec3 = way === '-x' ? { x: -1, y: 0, z: 0 } : { x: 0, y: 0, z: -1 };
    const tx = x - into.x * d, tz = z - into.z * d, fx = x + into.x * d, fz = z + into.z * d;
    const top = Math.max(...level.solids.filter(({ box: q }) => tx > q.min.x && tx < q.max.x && tz > q.min.z && tz < q.max.z).map((s) => s.box.max.y));
    if (!Number.isFinite(top)) throw new Error(`the temple's garden: no wall stands at descent ${name} (${x}, ${z})`);
    return { name, top: { x: tx, y: top, z: tz }, foot: { x: fx, y: ph.groundHeight(fx, fz, top).y, z: fz }, into, yaw: yawOf(into) };
  });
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
  ['gatehouse', gatehouse],
  ['great stair', greatStair],
  ['head of the great stair', stairHead],
  ['threshold at the torii', threshold],
  ['screens on the landing', headScreens],
  ['walls beside the great stair', besideStair],
  ['inner wall', innerWall],
  ['west wall', westWall],
  ['west ice', westIce],
  ['east wall', eastWall],
  ["berserker's gate", berserkerGate],
  ["archers' stair", archersStair],
  ['buttresses', buttresses],
  ['terrace', terrace],
  ['west gap', westGap],
  ["the last stairwell's foot", stairwellFoot],
  ["the last stairwell's filling", stairwellFilling],
  ['pagoda', (S) => pagoda(S)],
  ['garden', (S) => gardenParts(S)],
];

export function buildTempleCourt(level: Level): TempleCourtBuilt {
  // (the builder is made before anything goes: its fresh ids start past every id there was)
  const b = new PalaceBuilder(level);
  const S: Site = { level, b, changed: [], removed: [], stairs: [], coped: new Set() };
  const partOf = new Map<number, string>(), lay = new Map(level.decor.map((d) => [d.id, d.pos]));
  for (const [name, make] of PARTS) {
    const n = b.added.length;
    make(S);
    for (const s of b.added.slice(n)) partOf.set(s.id, name);
  }
  for (const f of S.stairs) for (const s of f.steps) partOf.set(s.id, f.name);
  for (const id of S.coped) if (!partOf.has(id)) partOf.set(id, 'west wall'); // (the hall's own pieces, raised)
  for (const s of S.changed) if (s.tag?.startsWith('pagoda') && !partOf.has(s.id)) partOf.set(s.id, 'pagoda'); // (main's pieces, moved or turned into rooms)

  // (what was drawn on the ground where a new piece or the pagoda stands now. Only what lay there before: a record this build moved or set up has its place)
  const stands = [...b.added, ...S.changed.filter((s) => s.tag === 'pagoda')];
  b.removeDecor((d) => lay.get(d.id) === d.pos && stands.some((s) => d.pos.x > s.box.min.x && d.pos.x < s.box.max.x && d.pos.z > s.box.min.z && d.pos.z < s.box.max.z && d.pos.y > s.box.min.y - 0.01 && d.pos.y < s.box.max.y - 0.05));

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

/** Is the court built in this level? By the gatehouse's own tag. */
export const courtStands = (level: Level): boolean => level.solids.some((s) => s.tag === 'temple-gatehouse');
