// THE TEMPLE's GARDEN: ITS WALLS AND WHAT THEY CLOSE, solids and return zones only, behind `TEMPLE_COURT_ON` (off). Stretched coordinates, seed 1. It takes
// the garden of still water out (its island, bridges and flights, the moat's steps, the wall walk along its south wall, the slot gorge south of z 912), the west
// wing's south half and the audience hall's north end, and closes the ground in their place: he comes out of gate 3 onto the floor (68), over a terrace into the
// garden, and leaves by the gatehouse and up the great stair to the forecourt (78).
// EVERY PLACE AND SIZE OF THE GARDEN IS READ FROM `gardenPlan.ts`; here stand only the measures of the walls themselves.
// THE GROUND IS WORLD TERRAIN's (`TEMPLE_COURT_GROUND_ON`, palaceGround.ts): both switches belong together.
//
// The last call of the palace's build, so no built id moves. The pagoda is built in courtPagoda.ts, the battle's edge and the berserker's house in gardenEdge.ts, the
// trees and rocks in gardenLayouts.ts and gardenParts.ts; the posts, the gate and the shrines are lists in courtKeepers.ts.
//
// WITH THE WIDER AUTUMN (`AUTUMN_WIDER_ON`, autumnWider.ts) THE HALL IS GONE: `oldHall` takes its walls out, the west wall runs on south to the drill yard's north wall, and that wall closes the garden in the
// south as far as the tunnel. What follows about the hall holds with that switch off.
//
// WHAT THE WALLS FOLLOW IN THE BUILT LEVEL (the audience hall comes before the lane, `hallFirst.ts`: without that this file builds nothing and throws):
//  - the audience hall stands in the garden's south-west corner. Its own walls close it: the east wall up to z 853, whose garden side gives no hold (`westIce`, a
//    switch of its own in `COURT.ice`), and the wall across it (z 852 to 853). West of it a wall goes on along the same line;
//  - the wall walk's door into the hall (z 833.5 … 835.5) is walled up from its foot: with the walk gone its sill would be a step in the face;
//  - the west wall is the storehouses' own (`WEST.west`); only its south end is built here, to the same top;
//  - the south wall is the lane's (`ARROW_WALK.gardenWall`), whole but for gate 3; from its east end on it is built here, over the stream's shut grille;
//  - behind the openings of the four seasons' gates (`gateOpenings`) lie closed rooms, outside the garden's bounds; round autumn's the south wall steps forward into the garden, from x 7 to the way in;
//  - what still stands of the storehouses and alleys north of the inner wall is closed ground: it gives him back (`COURT.pockets`).
import type { Level, Solid } from '../../../core/contract';
import { FORECOURT } from './forecourt';
import { box3, yawOf, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { STRETCH_OF } from '../../stretchRecord';
import { ARROW_WALK } from './arrowWalk';
import { AUTUMN_WIDER, AUTUMN_WIDER_ON, NARROW_AUTUMN } from './autumnWider';
import { copeWalls, COPING, COPINGS_OF, POCKET } from './copings';
import { pagoda } from './courtPagoda';
import { mapleHall } from './mapleHall';
import { GARDEN } from './garden';
import { gardenDoors, gateOpenings } from './gardenDoors';
import { gardenEdge } from './gardenEdge';
import { gardenLayouts } from './gardenLayouts';
import { gardenBorder } from './gardenBorder';
import { gardenTower } from './gardenTower';
import { gardenWalk } from './gardenWalk';
import { gardenParts } from './gardenParts';
import { GARDEN_PLAN, type Rect } from './gardenPlan';
import { GORGE_FILL, gorgeRocks } from './gorgeFill';
import { hallIsFirst } from './hallIsFirst';
import { HILLSIDE } from './hillsideReturn';
import { LADDER, PALACE_BY, PalaceBuilder } from './kit';
import { WEST } from './westWing';

export { COURT_GATE, COURT_HEAD_SHRINE, COURT_POSTS, COURT_SPACE, ENTRANCE_SHRINE } from './courtKeepers';

/** THE COURT's SWITCH (not one of `PALACE_STAGES`: two tests turn every one of those on when they restore). */
export const TEMPLE_COURT_ON = { on: true };

type Span = [number, number];

/** the plan's ground and its gate (as plain numbers) */
const GROUND: Rect = GARDEN_PLAN.bounds;
/** the audience hall's corner: south of `z` the garden begins at `x` */
const CORNER: { x: number; z: number } = GARDEN_PLAN.hallCorner;
const GATE: { x0: number; x1: number; z: number } = GARDEN_PLAN.gate;
const TERRACE: { top: number; up: Rect; passage: Rect; floor: Rect; down: Rect; steps: number } = GARDEN_PLAN.terrace;
/** the east wall's outer face; it is as thick as the lane's garden wall, which it meets */
const EAST_OUT = GROUND.x1 + ARROW_WALK.gardenWall.z1 - ARROW_WALK.gardenWall.z0;
/** the outside of the wall across the hall, and of the two that go on from it to the west */
const STEP_OUT = CORNER.z - 1;

/** THE ROOMS BEHIND SPRING's AND WINTER's GATES reach out of the garden, their own walls with them: no closed ground may lie in them, or it would take whoever waits there. (Reckoned from the plan alone, for this is read while
 *  the module loads) */
const [SPRING_ROOM, WINTER_ROOM] = ((): [Rect, Rect] => {
  const { places, shell, stone } = GARDEN_PLAN.doors, G = GARDEN_PLAN.berserkerGate, { at: [x, z], room = 0 } = places.find((p) => p.group === 4)!, a = G.half + shell, c = stone.mouth + shell;
  return [{ x0: EAST_OUT, z0: G.z - a, x1: G.back + shell, z1: G.z + a }, { x0: x - room - shell, z0: z - c, x1: WEST.west.x0, z1: z + c }];
})();

/** the pockets behind the inner wall begin a quarter of a metre inside it: in the east the mountain rises right behind that wall, and whoever hung flush between the
 *  two never touched a zone that began at its face */
const BEHIND = GROUND.z1 + 0.75;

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
  /** THE FORECOURT's LOW WALLS (3 m) and the ones beside the great stair rise to the hall's own wall: over them he came onto closed ground and was put back (the user: "its clearly reachable within the jump skill of
   *  the ninja, but we have made it a no-go zone. Just make it not reachable physically"). `gone`: the steps in its two corners, and the basin before the doors ("idk what this does"): the shrine at the head of the stair heals */
  /** THE SOUTH WALL EAST OF THE STAIR STAYS LOW: over it, from the garden's steps, he sees the temple, the most important view there is. There the ground behind it is filled to the forecourt's floor instead, a ledge he may stand on
   *  and come back from, as far as a wall at its end. `low`: that stretch. All the others rise, the east wall too (from the steps it covers the last 1.5 m of the hall's front), and its doorway is walled up (`door`): it led to the
   *  temple walk, which lies under the mountain now. `joint`: from the ledge's north-east corner to its end wall */
  yard: { top: 87.1, west: -8, low: [10, 22] as Span, door: { x0: 21.4, z0: 917.5, x1: 22, z1: 922.5 }, joint: { x0: 22, z0: 906, x1: 25, z1: 906.6 }, gone: ['guardian-plinth', 'forecourt-basin'], gate: 8, ledge: { x0: 10, z0: GROUND.z1 + 1, x1: 24, z1: 906, top: 78 }, end: { x0: 24, z0: GROUND.z1 + 1, x1: 25, z1: 906 } },
  beside: { top: 81, walls: [{ x0: -10, z0: 900, x1: -9, z1: 916 }, { x0: -9, z0: 900, x1: -8, z1: 916 }, { x0: 8, z0: 900, x1: 9, z1: 916 }, { x0: 9, z0: 900, x1: 10, z1: 916 }, { x0: -10, z0: 898, x1: -9, z1: 900 }, { x0: 9, z0: 898, x1: 10, z1: 900 }] as Rect[] },

  // the closing walls
  inner: { z0: GROUND.z1, z1: GROUND.z1 + 1, top: 79, west: [GROUND.x0, -9] as Span, east: [9, GROUND.x1] as Span,
    /** OVER THE SPRING IT IS HIGHER: the raised path comes within 7 m of it, 4.5 m up. At 79 the Movement Audit left 0.17 m there, at 83 more than 4 m, and nobody gets round `from` to the
     *  lower part (4.88 m, 24 Dec) */
    spring: { from: 24, top: 83.4 },
    /** AND IN THE FAR WEST, by the reach table and flown (24 Dec): from the round stone's top at winter's gate, 5.45 m up, his feet can come 7.3 m higher at a built wall beside a launched enemy, and 3.6 m stay over that. At 79
     *  0.81 m were left in that corner, at 82.2 no more than 3.16 (the higher the wall, the higher he climbs in the corner). The stone stays a place to stand (the Mechanics Lead). It steps down over a second piece, for the look
     *  of it; east of that the temple is seen over the wall from the garden's steps */
    winter: [{ to: -30, top: 85 }, { to: -24, top: 82 }] },
  /** THE WEST WALL's south end: from the step's outside, so that the corner is closed, to the storehouses' own west wall, on its line and to its top */
  west: { x0: WEST.west.x0, z0: STEP_OUT, x1: WEST.west.x1, z1: WEST.west.z0, top: WEST.top },
  /** THE STEP AT THE HALL: from the west wall to the hall's west wall, in line with the wall across the hall */
  step: { x0: GROUND.x0, z0: STEP_OUT, x1: GARDEN.hall.west[0], z1: CORNER.z, top: 85 },
  east: { x0: GROUND.x1, z0: GROUND.z0, x1: EAST_OUT, z1: GROUND.z1 + 1, top: 86,
    /** BEHIND SUMMER's TOWER IT IS HIGHER, and goes down to the rest in a step: [to this z, top]. From the tower's roofs the player comes 16.5 m up at it, and 3.6 m have to be left (the Movement Audit, 24 Dec) */
    higher: [[860, 88.5], [864, 87.3]] as [number, number][] },
  /** THE SOUTH WALL from the lane's old east end on, as high as beside it. `grille`: where the stream comes in, shut, so high */
  south: { x0: ARROW_WALK.gardenWall.x1, z0: ARROW_WALK.gardenWall.z0, x1: EAST_OUT, z1: ARROW_WALK.gardenWall.z1, top: LADDER.barrierSpine,
    /** HIGHER BEHIND SUMMER's TOWER, with a step on either side: [from, to, top]. Off a launched archer he comes 19 m up at it there */
    higher: [[66, 70, 88.6], [70, 100, 91], [100, 104, 88.6]] as [number, number, number][],
    grille: { head: LADDER.floor + 1.4, tag: 'garden-water-gate' } },
  /** THE HALL's EAST WALL GIVES NO HOLD: 20 m plain toward the inner wall. The last `deep` of every piece whose face is `x` is a solid of its own that sheds
   *  him, on the same face; `pieces`: how many stand there.
   *  `on`: ITS OWN SWITCH, read when the garden is built (the Movement Audit flies it with and without). Off, the wall is whole and he can run along it */
  ice: { on: true, x: CORNER.x, deep: 0.5, z: [GROUND.z0, CORNER.z] as Span, pieces: 4, tag: 'court-ice' },
  /** THE BERSERKER's LEAVES (`gardenEdge.ts`): `door` thick. They are the only solids with `tag`: whoever opens his gate takes them out */
  berserker: { door: 0.3, tag: 'berserker-gate' },
  /** the archers' parapet and the terrace's balustrade: he looks and shoots over it, and its top sheds him */
  parapet: { high: 0.7, thick: 0.25 },
  /** a descent's two points stand this far behind and before the wall's face: up there the middle of the metre he stands up in */
  descent: 0.5,

  /** closed ground that gives him back to the garden. All but the stairwell's end below every floor beside them (78), and all lie half a metre or more, through
   *  the wall, from any place he can stand on this side */
  pockets: [
    // between the inner wall and the last stairwell / the forecourt's south wall
    box3(GROUND.x0, 55, BEHIND, -21.3, 77, WEST.s4.z0),
    box3(-21.3, 55, BEHIND, -10, 77, 906),
    // what is left of the storehouse alleys and the yard north of them, up to the stairwell's wall
    box3(GROUND.x0, 55, WEST.s4.z0, WEST.s4.x0, 77, WEST.west.z1),
    // east of the great stair, out to the east wall's outer face: the low ground behind the inner wall and what is left of the slot gorge (its floor 70), up to the upper ward's edge
    box3(25, 55, BEHIND, EAST_OUT, 77, 906),
    box3(30, 55, 906, EAST_OUT, 77, 916),
    // ... and over it where the mountain rises right behind that wall: whoever slides off its top on that side comes to rest high on the slope
    box3(62, 55, GROUND.z1 + 1, EAST_OUT, 90, 906),
    // the last stairwell over its filling (78), its walls 89.2, the forecourt's 81.5 and 0.6 m thick
    box3(-32.6, 77.5, 903.6, -22.3, 81.2, 934.4),
    // outside the west wall's south end, as beside the rest of it (`HILLSIDE`); south of here that zone's own strip lies beside the hall
    box3(HILLSIDE.x0, HILLSIDE.y0, STEP_OUT, WEST.west.x0, HILLSIDE.y1, WEST.west.z0),
    // outside the east wall, on the mountain's slope, as far as it can be climbed: behind summer's tower nobody should ever get over that wall, and whoever does would stand out there for good (the Mechanics
    // Lead, 24 Dec). It begins at the wall's outer face, and goes round the room behind spring's gate. NONE OVER A ROOM's CEILING: a battle's ground is held against these zones seen from above, at any height
    box3(EAST_OUT, 55, GROUND.z0 - 6, EAST_OUT + 22, 112, SPRING_ROOM.z0),
    box3(EAST_OUT, 55, SPRING_ROOM.z1, EAST_OUT + 22, 112, GROUND.z1 + 1),
    box3(SPRING_ROOM.x1, 55, SPRING_ROOM.z0, EAST_OUT + 22, 112, SPRING_ROOM.z1),
    // outside the storehouses' west wall, behind the room of winter's gate: what `hillside` takes from that strip
    box3(HILLSIDE.x0, HILLSIDE.y0, WEST.west.z0, WINTER_ROOM.x0, HILLSIDE.y1, WINTER_ROOM.z1),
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

import { courtStands, MAINS } from './courtData';
export { courtStands, MAINS };

export const r3 = (v: number) => Math.round(v * 1000) / 1000;
export const mid = (b: Box3) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
const within = (b: Box3, r: Rect) => { const c = mid(b); return c.x > r.x0 && c.x < r.x1 && c.z > r.z0 && c.z < r.z1; };
/** inside the garden's outer walls. In the bounds' south-west corner stood the audience hall: with the wider autumn the garden runs over it and on to the drill yard's north wall, without it the hall stays as it is */
const inGarden = (x: number, z: number) => x > GROUND.x0 && x < GROUND.x1 && z < GROUND.z1
  && (AUTUMN_WIDER_ON.on ? z > (x < AUTUMN_WIDER.x1 ? AUTUMN_WIDER.z0 : GROUND.z0) : z > GROUND.z0 && !(x < CORNER.x && z < CORNER.z));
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
/** WHAT STANDS IN THE TWO BOXES, by tag, copings beside their walls. Another number means that the palace has changed there, and somebody has to look */
const OLD: Record<'west' | 'east', { box: Rect; pieces: Record<string, number> }> = {
  // the stair tower and its flight; the storehouses G1, G3 and G5; the hall's two walls north of z 853 with the wall across the pocket beside them, the drawbridge's
  // doorway (lintel, sill) and the floor along the wall
  west: {
    box: { x0: GROUND.x0, z0: CORNER.z, x1: CORNER.x, z1: GROUND.z1 },
    pieces: { 'stair-tower': 3, 'walk-stair': Math.ceil((WEST.terrace - LADDER.floor) / LADDER.riser), granary: 3, 'court-wall': 4, lintel: 1, 'court-coping': 5, 'door-sill': 1, 'hall-edge': 1 },
  },
  // the old garden's east wall and the short one across the strip behind it
  east: { box: { x0: GARDEN.east.x0, z0: GROUND.z0, x1: GROUND.x1, z1: GROUND.z1 }, pieces: { 'court-wall': 2, 'court-coping': 2 } },
};

/** Everything in one of these boxes goes. What reaches out of it stands on from the outer walls: from the inner wall's outer face north, from the hall's corner
 *  south, from the west wall's outer face west. */
function clearBox(S: Site, side: keyof typeof OLD): void {
  const { level, b } = S, { box: R, pieces } = OLD[side], caps = COPINGS_OF.get(level);
  b.clearAround(R.x0, R.z0, R.x1, R.z1, 0.01, 0.01);
  const inIt = ({ box: { min, max } }: Solid) => max.x > R.x0 + 1e-6 && min.x < R.x1 - 1e-6 && max.z > R.z0 + 1e-6 && min.z < R.z1 - 1e-6;
  removeSolids(S, (s) => s.tag === undefined && s.material === 'rock' && inIt(s));
  b.removeDecor((d) => d.kind !== 'mist' && d.pos.x > R.x0 && d.pos.x < R.x1 && d.pos.z > R.z0 && d.pos.z < R.z1);

  const old = level.solids.filter(inIt), found: Record<string, number> = {};
  for (const s of old) { const tag = s.tag ?? s.material; found[tag] = (found[tag] ?? 0) + 1; }
  const wrong = [...new Set([...Object.keys(pieces), ...Object.keys(found)])].filter((tag) => (found[tag] ?? 0) !== (pieces[tag] ?? 0));
  if (wrong.length) throw new Error(`the temple's garden, its ${side}: ${wrong.map((tag) => `${found[tag] ?? 0} ${tag}, not ${pieces[tag] ?? 0}`).join('; ')}`);

  const north = COURT.inner.z1, west = COURT.west.x0, gone = new Set<Solid>();
  for (const s of old) {
    const { min, max } = s.box, rest: Box3[] = [];
    if (max.z > north + 1e-6) rest.push(box3(min.x, min.y, north, max.x, max.y, max.z));
    if (min.z < R.z0 - 1e-6) rest.push(box3(min.x, min.y, min.z, max.x, max.y, R.z0));
    if (min.x < west - 1e-6) rest.push(box3(min.x, min.y, min.z, west, max.y, max.z));
    if (rest.length > 1) throw new Error(`the temple's garden: solid ${s.id} (${s.tag}) reaches out of the ground on ${rest.length} sides`);
    if (rest.length) reshape(S, s, rest[0]);
    else { gone.add(s); caps?.delete(s.id); }
  }
  removeSolids(S, (s) => gone.has(s));
}

/** THE AUDIENCE HALL's WALLS, what `clearBox` left of them south of z 853: both side walls with their copings, the wall walk's door in the east one, and the strip of floor along it. (Its landing and flight are the old
 *  garden's pieces and go with those, `clearSite`) */
const HALL_TAGS = new Set(['court-wall', COPING.tag, 'lintel', 'door-sill', 'hall-edge']);
function oldHall(S: Site): void {
  if (!AUTUMN_WIDER_ON.on) return;
  const { west: [x0], east: [, x1] } = GARDEN.hall, R: Rect = { x0, z0: GROUND.z0, x1, z1: CORNER.z }, caps = COPINGS_OF.get(S.level);
  const gone = new Set(S.level.solids.filter((s) => HALL_TAGS.has(s.tag ?? '') && within(s.box, R)));
  for (const s of gone) caps?.delete(s.id);
  removeSolids(S, (s) => gone.has(s));
}

/** THE HILLSIDE's STRIP BESIDE THE HALL (`HILLSIDE`) gave him back as far as the hall reached, z 869. It ends at the garden's walls: behind them is winter now. The next one, beside the storehouses, begins north of the
 *  room behind winter's gate; what it loses behind that room is one of `COURT.pockets`. */
function hillside(S: Site): void {
  const all = S.level.zones.filter((q) => q.tag === HILLSIDE.tag);
  if (!all.length) return; // (that stage of the palace is switched off)
  const over = all.filter(({ box: q }) => q.max.x > GROUND.x0 && q.min.z < CORNER.z && q.max.z > CORNER.z);
  if (over.length !== 1) throw new Error(`the temple's garden: ${over.length} of the hillside's return zones reach over its west, not one`);
  const [q] = over, { min, max } = q.box, rec = STRETCH_OF.get(S.level);
  q.box = box3(min.x, min.y, min.z, AUTUMN_WIDER_ON.on ? AUTUMN_WIDER.west.x0 : max.x, max.y, STEP_OUT);
  if (rec) (rec.replaced ??= []).push({ kind: 'zone', id: q.id, by: PALACE_BY });
  // (the wider autumn: this strip and the lane's south of it end at the new west wall's outer face, in line with winter's, or they would lie on the court's own floor)
  if (AUTUMN_WIDER_ON.on) {
    const lane = all.filter(({ box: p }) => p.max.x > GROUND.x0 && near(p.max.z, GROUND.z0));
    if (lane.length !== 1) throw new Error(`the temple's garden: ${lane.length} of the hillside's return zones lie beside the old lane, not one`);
    const [l] = lane, { min: p, max: r } = l.box;
    l.box = box3(p.x, p.y, p.z, AUTUMN_WIDER.west.x0, r.y, r.z);
    if (rec) (rec.replaced ??= []).push({ kind: 'zone', id: l.id, by: PALACE_BY });
  }

  const beside = all.filter(({ box: p }) => near(p.max.x, WEST.west.x0) && near(p.min.z, WEST.west.z0));
  if (beside.length !== 1) throw new Error(`the temple's garden: ${beside.length} of the hillside's return zones lie behind winter's gate, not one`);
  const [w] = beside, { min: a, max: c } = w.box;
  w.box = box3(a.x, a.y, WINTER_ROOM.z1, c.x, c.y, c.z);
  if (rec) (rec.replaced ??= []).push({ kind: 'zone', id: w.id, by: PALACE_BY });
}

const GARDEN_TAGS = new Set(['bridge', 'lake-bridge', 'walk-stair', 'moat-landing', 'walk-deck', 'merlon']);
const GORGE_TAGS = new Set(['temple-step', 'run-rock', GORGE_FILL.tag, 'bridge-span', 'bridge-abutment', 'broken-bridge', 'broken-bridge-post']);

/** By tag and place, never by id. */
function clearSite(S: Site): void {
  const { level, b } = S, C = COURT, G = C.gorge, F = C.forecourt;
  // THE GARDEN OF STILL WATER: its bridges and flights, and the wall walk along its south wall with its flights and merlons. (Its island is ground)
  removeSolids(S, (s) => inGarden(mid(s.box).x, mid(s.box).z) && GARDEN_TAGS.has(s.tag ?? ''));
  // what grew and lay in it, and its lanterns: everything in the new garden stands where the plan says
  b.clearAround(GROUND.x0, CORNER.z, GROUND.x1, GROUND.z1, 0.01, 0.01);
  b.clearAround(CORNER.x, GROUND.z0, GROUND.x1, CORNER.z, 0.01, 0.01);
  b.removeDecor((d) => d.kind === MAINS.lantern.kind && d.tag === MAINS.lantern.tag && inGarden(d.pos.x, d.pos.z));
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
const besideStair = (S: Site) => { for (const r of COURT.beside.walls) wall(S, r, r.x1 <= COURT.yard.west ? COURT.yard.top : COURT.beside.top); };

// ---------------------------------------------------------------------------------------------- the closing walls
function innerWall(S: Site): void {
  const I = COURT.inner;
  for (const [x0, x1, top] of [[I.west[0], I.winter[0].to, I.winter[0].top], [I.winter[0].to, I.winter[1].to, I.winter[1].top], [I.winter[1].to, I.west[1], I.top], [I.east[0], I.spring.from, I.top], [I.spring.from, I.east[1], I.spring.top]]) wall(S, { x0, z0: I.z0, x1, z1: I.z1 }, top);
}

/** THE WEST WALL up to the storehouses' own, which stands on the garden's edge from there to the inner wall and beyond */
function westWall(S: Site): void {
  const { top, ...r } = COURT.west;
  if (!near(r.x1, GROUND.x0)) throw new Error(`the temple's garden: the storehouses' west wall ends at x ${r.x1}, the garden begins at ${GROUND.x0}`);
  if (!AUTUMN_WIDER_ON.on) return wall(S, r, top);
  // (autumn's, as far as the drill yard's north wall, whose west end is the corner)
  const A = AUTUMN_WIDER.west;
  wall(S, { ...r, z0: A.z1 }, top);
  wall(S, { x0: A.x0, z0: AUTUMN_WIDER.z0, x1: A.x1, z1: A.z1 }, A.top);
}
function stepAtHall(S: Site): void {
  if (AUTUMN_WIDER_ON.on) return;
  const { top, ...r } = COURT.step;
  wall(S, r, top);
}
function eastWall(S: Site): void {
  const { top, higher, ...r } = COURT.east;
  let from = r.z0;
  for (const [to, high] of higher) { wall(S, { ...r, z0: from, z1: to }, high); from = to; }
  wall(S, { ...r, z0: from }, top);
}

/** where the stream passes under the south wall: as wide as it is, round its first point */
export function waterGate(): Rect {
  const { line: [[x]], wide } = GARDEN_PLAN.stream, { z0, z1 } = COURT.south;
  return { x0: r3(x - wide / 2), z0, x1: r3(x + wide / 2), z1 };
}
/** (its corner behind the east wall is a piece of its own: the drawing puts its tiles on what looks into the garden) */
function southWall(S: Site): void {
  const { top, grille, higher, ...r } = COURT.south, G = waterGate();
  // (cut where its top steps and on either side of the grille, which lies under one of the pieces)
  const cuts = [...new Set([r.x0, ...higher.flatMap(([a, b]) => [a, b]), G.x0, G.x1, GROUND.x1])].sort((p, q) => p - q);
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [x0, x1] = [cuts[i], cuts[i + 1]], m = (x0 + x1) / 2, high = higher.find(([a, b]) => m > a && m < b)?.[2] ?? top;
    if (m > G.x0 && m < G.x1) wall(S, G, high, grille.head);
    else wall(S, { ...r, x0, x1 }, high);
  }
  wall(S, { ...r, x0: GROUND.x1 }, top);
}
/** THE STREAM's GRILLE, shut, as thick as the wall and flush with it. It gives no hold: its upper edge, flush under the wall, would be one */
function waterGrille(S: Site): void {
  const { b } = S, { head, tag } = COURT.south.grille, G = waterGate();
  b.clearAround(G.x0, G.z0, G.x1, G.z1);
  b.solid(box3(G.x0, Math.min(COURT.foot, r3(b.low(G.x0, G.z0, G.x1, G.z1) - 0.6)), G.z0, G.x1, head, G.z1), 'wood', tag, { slideTop: true });
}

/** THE PIERS: they break the long walls' faces toward the inner wall. As high as their wall, and shedding him as it does. */
function eastPiers(S: Site): void {
  const { deep, wide, east } = GARDEN_PLAN.buttresses, { x0: face, top, higher } = COURT.east;
  // (as high as the wall behind them)
  for (const z of east) wall(S, { x0: r3(face - deep), z0: z, x1: face, z1: r3(z + wide) }, higher.find(([to]) => z + wide <= to)?.[1] ?? top);
}
function westPiers(S: Site): void {
  const { deep, wide, west } = GARDEN_PLAN.buttresses, { x1: face, top } = COURT.west;
  for (const z of west) wall(S, { x0: face, z0: z, x1: r3(face + deep), z1: r3(z + wide) }, top);
}

// ---------------------------------------------------------------------------------------------- the terrace
/** THE WAY IN (`GARDEN_PLAN.terrace`): steps in the lane up to gate 3's passage, the passage's own floor and the landing behind it, broad steps down into the garden. The gates are placed
 *  after this, so gate 3's bar fits itself over the raised floor. */
function terrace(S: Site): void {
  const { b } = S, { top, floor: F, up: U, down: D, passage: Q, steps: n } = TERRACE, foot = COURT.floor, base = (r: Rect) => r3(b.low(r.x0, r.z0, r.x1, r.z1) - 0.6);
  S.stairs.push({ name: 'way in, up', foot, top, steps: flight(S, U, '+z', n, foot, top, base(U), 'stone') });
  for (const r of [Q, F]) b.solid(box3(r.x0, base(r), r.z0, r.x1, top, r.z1), 'stone', 'garden-terrace');
  S.stairs.push({ name: 'way in, down', foot, top, steps: flight(S, D, '-z', n, foot, top, base(D), 'stone') });
}

/** THE WALL WALK's DOOR INTO THE HALL, over its whole height, in one piece from its sill's foot: the sill goes. The opening over it is shut already
 *  (`hallFirst.ts`): that piece grows down. */
function hallDoor(S: Site): void {
  if (AUTUMN_WIDER_ON.on) return;
  const { level } = S, [x0, x1] = GARDEN.hall.east, G = GARDEN.w4Door, at = (s: Solid) => near(s.box.min.x, x0) && near(s.box.max.x, x1) && near(s.box.min.z, G.z0) && near(s.box.max.z, G.z1);
  const sill = level.solids.find((s) => s.tag === 'door-sill' && at(s)), shut = level.solids.find((s) => s.tag === 'court-wall' && at(s) && near(s.box.max.y, G.head));
  if (!sill || !shut) throw new Error(`the temple's garden: the wall walk's door into the hall has no ${sill ? 'filling' : 'sill'}`);
  reshape(S, shut, box3(x0, sill.box.min.y, G.z0, x1, G.head, G.z1));
  removeSolids(S, (s) => s === sill);
}

/** THE ICE ON THE HALL's EAST WALL (`COURT.ice`). Found by place, after `hallDoor`: the wall in its pieces and what fills its doorway. Each ends half a metre
 *  earlier, its coping with it, and the layer stands in that half metre from the same foot to the same top: no face moves, nothing is hollow behind it. */
function westIce(S: Site): void {
  if (!COURT.ice.on || AUTUMN_WIDER_ON.on) return;
  const { level, b } = S, I = COURT.ice, cut = r3(I.x - I.deep), [z0, z1] = I.z;
  const TAGS = new Set(['court-wall', 'lintel']), caps = COPINGS_OF.get(level);
  const pieces = level.solids.filter((s) => TAGS.has(s.tag ?? '') && !s.slideTop && near(s.box.max.x, I.x) && s.box.min.z > z0 - 1e-6 && s.box.max.z < z1 + 1e-6);
  if (pieces.length !== I.pieces) throw new Error(`the temple's garden: ${pieces.length} pieces stand along the hall's side between z ${z0} and ${z1}, not ${I.pieces}`);
  for (const s of pieces) {
    const { min, max } = s.box, capId = [...(caps ?? [])].find(([, w]) => w === s.id)?.[0], cap = level.solids.find((q) => q.id === capId);
    b.solid(box3(cut, min.y, min.z, I.x, cap ? cap.box.max.y : max.y, max.z), 'stone', I.tag, { slideTop: true });
    reshape(S, s, box3(min.x, min.y, min.z, cut, max.y, max.z));
    if (cap) reshape(S, cap, box3(cap.box.min.x, cap.box.min.y, cap.box.min.z, cut, cap.box.max.y, cap.box.max.z));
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

/** THE LAST STAIRWELL's WAY INTO THE FORECOURT, SHUT: it came up behind the gate, and what is left of the alleys leads to its foot. One piece like the wall on either side of it, their height and their shedding top. */
function westGap(S: Site): void {
  const G = WEST.gap, on = S.level.solids.filter((s) => s.tag === 'temple-wall' && near(s.box.min.x, -22) && near(s.box.max.x, -21.4) && (near(s.box.max.z, G.z0) || near(s.box.min.z, G.z1)));
  if (on.length !== 2 || !near(on[0].box.max.y, on[1].box.max.y)) throw new Error(`the temple's court: ${on.length} pieces of wall beside the west gap, not two of one height`);
  const w = on[0].box, y0 = Math.min(on[0].box.min.y, on[1].box.min.y, 78);
  S.b.solid(box3(w.min.x, y0, G.z0, w.max.x, w.max.y, G.z1), on[0].material, 'temple-wall', on[0].slideTop ? { slideTop: true } : undefined);
}

/** After the west gap, which is filled as high as the walls beside it. */
function closedYard(S: Site): void {
  const { top, low: keeps, door, joint, gone, gate, ledge, end } = COURT.yard, C = FORECOURT.court, level = S.level;
  removeSolids(S, (s) => gone.includes(s.tag ?? ''));
  const low = level.solids.filter(({ tag, slideTop, box: { min, max } }) => (tag === 'temple-wall' || tag === 'wall-post') && slideTop && max.y < 81.5
    && max.x > C.x0 - 0.2 && min.x < C.x1 + 0.2 && max.z > C.z0 - 0.2 && min.z < C.z1 + 0.2);
  if (!low.length) throw new Error("the temple's garden: the forecourt has no low walls");
  // (the south wall's stretch east of the stair, with nothing of the corner post at its end)
  const stays = ({ box: { min, max } }: Solid) => min.x > keeps[0] - 0.5 && max.x <= keeps[1] + 1e-6 && max.z < C.z0 + 0.7;
  for (const s of low) { const { min, max } = s.box; if (!stays(s)) reshape(S, s, box3(min.x, min.y, min.z, max.x, r3(top + (s.tag === 'wall-post' ? 0.1 : 0)), max.z)); }
  S.b.clearAround(ledge.x0, ledge.z0, end.x1, ledge.z1);
  S.b.solid(box3(ledge.x0, Math.min(COURT.foot, S.b.low(ledge.x0, ledge.z0, ledge.x1, ledge.z1) - 0.6), ledge.z0, ledge.x1, ledge.top, ledge.z1), 'stone', 'forecourt-floor');
  wall(S, end, top);
  wall(S, joint, top);
  // (of the same make as the wall on either side of it, or it stands there as a block)
  const beside = low.find((s) => s.tag === 'temple-wall' && Math.abs(s.box.min.x - door.x0) < 0.01 && Math.abs(s.box.max.z - door.z0) < 0.01);
  if (!beside) throw new Error("the temple's garden: no wall beside the forecourt's east doorway");
  S.b.solid(box3(door.x0, beside.box.min.y, door.z0, door.x1, top, door.z1), beside.material, 'temple-wall', { slideTop: true, ...(beside.group !== undefined ? { group: beside.group } : {}) });
  // THE OLD TEMPLE WALK's last pieces: what the gorge left north of the garden, its way, and the place a start begins at
  removeSolids(S, (s) => s.box.min.x > 45 && s.box.max.x < 70 && s.box.min.z > 911 && s.box.max.z < 925 && GORGE_TAGS.has(s.tag ?? ''));
  S.b.removeDecor((d) => d.pos.x > 24 && d.pos.x < 70 && d.pos.z > 898 && d.pos.z < 960);
  if (level.paths) level.paths = level.paths.filter((p) => p.id !== 'gorge-far');
  for (const p of level.paths ?? []) if (p.id === 'A4-floor') p.points = p.points.filter((v) => v.x < door.x0);
  const start = level.sections?.find((q) => q.id === 'A4-entry'), T = GARDEN_PLAN.terrace;
  if (start) { start.pos = { x: T.view[0], y: T.top, z: T.view[1] }; start.yaw = 0; }
  const doors = (level.barredGates ?? []).find((g) => g.id === gate);
  if (doors) delete doors.heal;
}

// ---------------------------------------------------------------------------------------------- the descents
/** One place where a wave comes down: where he stands up on the wall's top, where he lands on the floor before it (both the middle of his feet), and the
 *  way he faces into the garden. */
export interface GardenDescent { name: string; /** whose way down it is: spring 1, summer 2, autumn 3, winter 4 */ group: 1 | 2 | 3 | 4; top: Vec3; foot: Vec3; into: Vec3; yaw: number }
/** THE DESCENTS OF THIS LEVEL (`GARDEN_PLAN.descents`), their heights read from what is built: on the finished level the lifted ones. For the waves' builder.
 *  THE WALLS' TOPS SHED (`slideTop`): nobody can be set down there as on a floor, whoever stands up there has to be held by the wave itself. */
export function gardenDescents(level: Level): GardenDescent[] {
  const ph = new PhysicsWorld(level), d = COURT.descent;
  return GARDEN_PLAN.descents.map(({ name, group, at, into: way }) => {
    const [x, z] = (AUTUMN_WIDER_ON.on ? undefined : NARROW_AUTUMN.descents[name]) ?? at;
    const into: Vec3 = { x: way === '+x' ? 1 : 0, y: 0, z: way === '+z' ? 1 : way === '-z' ? -1 : 0 };
    const tx = x - into.x * d, tz = z - into.z * d, fx = x + into.x * d, fz = z + into.z * d;
    const top = Math.max(...level.solids.filter(({ box: q }) => tx > q.min.x && tx < q.max.x && tz > q.min.z && tz < q.max.z).map((s) => s.box.max.y));
    if (!Number.isFinite(top)) throw new Error(`the temple's garden: no wall stands at descent ${name} (${x}, ${z})`);
    return { name, group, top: { x: tx, y: top, z: tz }, foot: { x: fx, y: ph.groundHeight(fx, fz, top).y, z: fz }, into, yaw: yawOf(into) };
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

/** GATE 3's HOUSE GETS A ROOF: its flat top (86.8) lies 7.8 m over the temple's wall, 60 m from it, and somebody who had gone back out into the lane could get up there (World
 *  Construction's search, 24 Dec). Five courses along x, the middle one the highest: whoever comes down on it slides off into the lane or before the terrace. */
function wayInRoof(S: Site): void {
  const { x0, x1, z0, z1 } = ARROW_WALK.g3;
  stepped(S, { x0, z0, x1, z1 }, 'x', r3(LADDER.thickG3 + COURT.eave), [[1, 0], [1, 1], [1, 2], [1, 1], [1, 0]]);
}

// (the pieces of the other files through a function of our own: they import this one, and may not be read while it loads)
const PARTS: [string, (S: Site) => void][] = [
  ['remains in the west', (S) => clearBox(S, 'west')],
  ['remains in the east', (S) => clearBox(S, 'east')],
  ['forecourt remains', clearSite],
  ['old hall', oldHall],
  ['hillside', hillside],
  ['gatehouse', gatehouse],
  ['great stair', greatStair],
  ['head of the great stair', stairHead],
  ['threshold at the torii', threshold],
  ['screens on the landing', headScreens],
  ['walls beside the great stair', besideStair],
  ['inner wall', innerWall],
  ['west wall', westWall],
  ['step at the hall', stepAtHall],
  ['east wall', eastWall],
  ['south wall', southWall],
  ['water gate', waterGrille],
  ["roof of gate 3's house", wayInRoof],
  ['door into the hall', hallDoor],
  ['west ice', westIce],
  ['east piers', eastPiers],
  ['west piers', westPiers],
  ["gates' openings in the walls", (S) => gateOpenings(S)],
  ['terrace', terrace],
  ['west gap', westGap],
  ['closed forecourt', closedYard],
  ["the last stairwell's foot", stairwellFoot],
  ["the last stairwell's filling", stairwellFilling],
  ['edge', (S) => gardenEdge(S)],
  ['doors', (S) => gardenDoors(S)],
  ["spring's walk", (S) => gardenWalk(S)],
  ["summer's tower", (S) => gardenTower(S)],
  ['river', (S) => gardenBorder(S)],
  ['layouts', (S) => gardenLayouts(S)],
  ['pagoda', (S) => pagoda(S)],
  ['garden', (S) => gardenParts(S)],
  ['maple hall', (S) => mapleHall(S)],
];

export function buildTempleCourt(level: Level): TempleCourtBuilt {
  if (!hallIsFirst(level)) throw new Error("the temple's garden: the audience hall does not come before the lane (`hallFirst.ts`), and the garden takes the rooms behind it");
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


