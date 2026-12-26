// OPEN CAMP PURSUIT (arena 1, user ruling: "if you leave, the King and his henchmen chase you … you can't shake the
// fight"): a coarse ground planner for a body that only WALKS (no hop, ledge or climb) — the Bandit King.
//
// The enemies' nav graph (enemies/nav.ts) treats all terrain as ONE surface and leaves ground-to-ground travel to the
// steerer; that is right for a blade, but the King, walking out of his camp after a player who ran over the river bridge
// and down the road, meets a river bank and a mountain ridge between them that no local steering rounds. This planner
// is an A* over a lazily sampled grid of GRID.cell m cells round the two ends:
//   a cell is walkable when the body (radius × GRID.bodyMul, the given height) stands free of solids on its floor — the
//   terrain, or a solid top within GRID.deckAbove of it (a bridge deck) — and not in a hazard (deep water, a kill
//   volume); two neighbouring cells connect when the rise is ≤ GRID.maxRise and the drop ≤ the body's maxDrop.
// Cells are cached per PhysicsWorld and body shape (static geometry: a gate's state at first sampling is kept) in typed
// arrays over the terrain's extent (8 bytes a cell: floor, offset, state and the probed passages to its 8 neighbours).
// Each query answers a route, PROVEN none (null: every way out of the start searched inside the window), or a LIMIT
// (Partial: the expansion cap, or the window clipped a way) with the route to the searched cell nearest the goal — only
// a proof may make a target unreachable; on a limit the caller keeps closing along the partial and asks again. A query is TIME-SLICED: every planner of a PhysicsWorld
// shares GRID.stepWork units of work per sim step (a new cell 1 — ≈ 25 µs on a hard one — a new passage probe
// GRID.edgeWork, an expansion GRID.expandWork); a query that runs out returns PENDING and keeps its search, and the same
// query next step (the same goal cell, a start within 3 m) resumes it — no route costs a frame more than the budget.
// TWO FLOORS (`floors` 2, opt-in): one floor a cell hides a deck over ground a body can walk on, and every way onto it. Such a planner keeps the
// deck as the cell's second floor and searches (i, j, floor); floor 0 is the very cell a one-floor planner has, but where a roof lies over it. Such a
// planner counts from the ground UP: of several tops over a place the LOWEST that holds the body is the floor, and a roof over it is none (`lowest`).
// WORKED OUT AHEAD (`workAhead`): the answers for a named ground, a few in every step, in a store of their own (`Ahead`). A search FETCHES from it what it
// would have worked out, and pays for it all the same: what is known, what is charged and what is found are as without it, only the work is done already.
import { BODY_SIZE, MAX_WALK_SLOPE_DEG, type Level, type Solid } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { isUnstandableTop, onCapAt } from '../shared/kinematics';
import { BERSERKER, BERSERKER_AI } from '../berserker/tuning';
import { BANDIT_KING, HEAVY, MOVE } from '../shared/tuning';
import { WANDERER, WANDERER_AI } from '../wanderer/tuning';
import { hazardFor, narrowSegments, RIVER_NEAR, riverSegmentsBuffer, riverSegmentsNear, waterAtNear, type RiverSegments } from './common';

export const GRID = {
  cell: 1.5, // m
  bodyMul: 0.95, // × the body radius a cell must hold (his straight-line check uses the same)
  maxRise: 0.9, // m between neighbouring cells (a 31° slope over 1.5 m; a riser taller than this is a wall)
  // …and for the gentle planners (the camp bandits') up to this much where a STAIR lies between them, every step of it one his feet take: a
  // 1.5 m cell may hold four or five risers, and which ones it catches hangs on where the stair stands on the grid
  stairRise: 1.6,
  deckAbove: 4.5, // m: a solid top this far above the terrain is a floor (a bridge deck, a camp platform)
  deckHigh: 8, // m: …for the planner of one who goes up to, or home from, a floor higher than that (a watchtower's roof over its platform)
  deckTwo: 12, // m: …and for a planner with two floors a place (the garden's tower has its top at 10.5 m, spring's walk at 6.6). Of all tops over a place up to here the LOWEST that holds the body is its second floor: a roof over a floor is none
  maxNodes: 30000, // A* expansions per query (a LIMIT beyond: no proof)
  margin: 25, // m the search window first extends beyond the two ends
  maxMargin: 100, // m it grows to (doubling) while ways lead out of it: exhausted there = PROVEN none
  openSlots: 3, // searches kept open at once per planner (a further request waits its turn)
  maxExcluded: 8, // route legs one planner keeps excluded at once (the oldest dropped)
  staleAfter: 1, // s: an open search or a waiting request nobody asked for this long is dropped
  stepWork: 100, // work units per sim step, shared by every planner of a PhysicsWorld
  footWork: 40, // …and for a second look at his real footing (`footing`), apart from them
  // …and the new cells a step that the GENTLE planners (the camp bandits' questions) may open, all of a world together. A new cell
  // costs ≈ 0.12 ms among a camp's solids (GitHub's machine, six awake at the sakura watchtower), so ≈ 1.8 ms: stepWork alone
  // never bound them (45 cells and 5 ms in one step)
  askCells: 15,
  // …and all the work they may do in it (stepWork's units: cells, passage probes, expansions), likewise all of a world together: with no new cell to open a question
  // spent the whole of stepWork on known ones, over a thousand expansions. Counted apart from the others' work, so that they wait for a King's search no longer than for stepWork
  askWork: 40,
  edgeWork: 0.05, // units a new passage probe costs (a new cell: 1)
  expandWork: 0.08, // units an A* expansion costs (≈ 2 µs)
};

/** A query that ran out of this step's sampling budget: call it again next step (it continues where the cache got to). */
export const PENDING = 'pending' as const;
/** The search hit a LIMIT (its expansion cap, or its window clipped a way it could not follow): no route found, but
 *  none PROVEN — `partial` leads to the searched cell nearest the goal; keep closing along it and ask again. */
export interface Partial {
  partial: Vec3[];
}
/** A route, PROVEN none (null: every way out of the start was searched inside the window), PENDING, or a Partial. */
export type PathResult = Vec3[] | null | typeof PENDING | Partial;
export const isPartial = (r: PathResult): r is Partial => !!r && typeof r === 'object' && !Array.isArray(r);

interface Cell {
  /** Where in the cell the body stands (its centre, or the first offset that fits — a narrow way off the cell line). */
  x: number;
  z: number;
  y: number;
  ok: boolean;
  /** Its floor is a SOLID's top (a deck, a platform, a step), not the terrain: a rise onto or off it is a riser. */
  top?: boolean;
  /** He has room here only from where his feet really stand (`footing`). */
  foot?: boolean;
}
/** A solid's top over a point. */
interface Top {
  y: number;
  solid: Solid;
}
/** The most solids `tops` goes down through over one point. */
const MAX_TOPS = 8;
/** Offsets (m) tried inside a cell whose centre does not hold the body, nearest first: a 2 m corridor for a 1.6 m body
 *  leaves a 0.4 m band of centres, so the 0.375 m spacing always finds one (measured: every offset routes). */
const OFFSETS: [number, number][] = (() => {
  const v = [0, -0.375, 0.375, -0.7, 0.7];
  const out: [number, number][] = [];
  for (const a of v) for (const b of v) out.push([a, b]);
  return out.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
})();

/** One body shape's cells over the terrain's extent (outside it: no way). */
class Store {
  readonly i0: number;
  readonly j0: number;
  readonly ni: number;
  readonly nj: number;
  readonly y: Float32Array;
  /** index into OFFSETS of the cell's point */
  readonly off: Uint8Array;
  /** 0 not sampled, 1 no way, 2 the body stands, 3 it stands only from where its feet really are (`footing`), NO_UPPER */
  readonly state: Uint8Array;
  /** 1: the floor is a solid's top */
  readonly top: Uint8Array;
  /** per neighbour direction (bit d): passage probed / passage clear (which entry: `edge`) */
  readonly eKnown: Uint8Array;
  readonly eOk: Uint8Array;
  /** Legs a planner has looked over for a ridge (`barredUp`), by `edge` slot: bit d = looked at, bit d + 8 = one stands there. Apart from
   *  eKnown / eOk, which every planner of the shape shares; sparse, for few legs rise or drop by more than a step. */
  readonly ridges = new Map<number, number>();
  /** …and those it has looked over for a stair (`climbs`, from the lower of the two floors to the higher): bit d = looked at, bit d + 8 = there is one. */
  readonly stairs = new Map<number, number>();
  sampled = 0;
  /** Bumped whenever a dynamic solid's state changed (a gate or seal opening or closing): its cells were re-opened. */
  gen = 0;
  /** The dynamic solids this grid was last checked against: the physics' dynamicVersion(), and each solid's id and box. */
  dynVersion = -1;
  dynSig = new Map<string, Box3>();
  /** What was worked out ahead for this shape, one for each named ground (`workAhead`); empty: every answer is worked out when it is needed. */
  readonly ahead: Ahead[] = [];
  /** Answers worked out here all the same, on a ground named for this shape (`aheadMissed`). */
  missed = 0;
  /** Cells of the grid: a cell's second floor is kept this far behind its first. */
  readonly n: number;
  constructor(
    phys: PhysicsWorld,
    readonly floors: 1 | 2,
  ) {
    const T = phys.terrain.data;
    const c = GRID.cell;
    this.i0 = Math.floor(T.originX / c) - 1;
    this.j0 = Math.floor(T.originZ / c) - 1;
    this.ni = Math.ceil((T.originX + (T.cols - 1) * T.cellSize) / c) + 2 - this.i0;
    this.nj = Math.ceil((T.originZ + (T.rows - 1) * T.cellSize) / c) + 2 - this.j0;
    this.n = this.ni * this.nj;
    const n = this.n * floors;
    this.y = new Float32Array(n);
    this.off = new Uint8Array(n);
    this.state = new Uint8Array(n);
    this.top = new Uint8Array(n);
    this.eKnown = new Uint8Array(n * floors);
    this.eOk = new Uint8Array(n * floors);
  }
  index(i: number, j: number): number {
    const a = i - this.i0;
    const b = j - this.j0;
    return a < 0 || b < 0 || a >= this.ni || b >= this.nj ? -1 : a * this.nj + b;
  }
  /** Where the passages from floor `f` of cell `n` to floor `g` of its neighbours are kept: every pair of floors has its own bits. */
  edge(n: number, f: number, g: number): number {
    return n + (f + 2 * g) * this.n;
  }
  /** Bytes held (memory report; with two floors every pair of them has its own passages). */
  bytes(): number {
    return this.n * (this.floors === 1 ? 8 : 22);
  }
}
const stores = new WeakMap<PhysicsWorld, Map<string, Store>>();
/** The name of a body shape's store. */
const shapeKey = (radius: number, height: number, maxDrop: number, maxWade: number, deck: number, footing: boolean, floors: 1 | 2): string =>
  `${radius}:${height}:${maxDrop}:${maxWade}:${deck}:${footing}${floors === 2 ? ':2' : ''}`;
/** The shared per-step sampling budget of a PhysicsWorld: time of the step, units spent, by gentle planners alone: new cells opened (`asked`) and units (`mild`). */
const budgets = new WeakMap<object, { t: number; spent: number; asked: number; mild: number }>();
const key = (i: number, j: number) => i * 1_000_003 + j;
/** Added to the key of a cell for the node of its second floor (far beyond any cell's key, so a one-floor search's keys are what they were). */
const UPPER = 2 ** 40;
const floorOfKey = (k: number): 0 | 1 => (k > UPPER / 2 ? 1 : 0);
/** `Store.state` of a second floor there cannot be, seen when the cell itself was sampled: not paid for, not counted. */
const NO_UPPER = 4;
/** m: the body-fit box starts this far above his step-up limit (MOVE.stepHeight): the physics' own 1 mm (he climbs
 *  0.401 m and stops at 0.402 m), so a riser of exactly MOVE.stepHeight is not refused by rounding. No more. */
const BODY_STEP_EPS = 0.001;
/** Rise per metre of the steepest ground a body walks (MAX_WALK_SLOPE_DEG). */
const STEEPEST = Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
/** A start on a slope (`restsOnSlope`), m. */
const SLOPE = {
  corner: BODY_SIZE.player.radius, // the footprint looked at: the player's, whoever asks
  least: 0.05, // his feet stand less than this over the ground under his middle: that is level ground (a body rests 0.01 over it)
  most: 0.9, // …and more than this: no slope holds him so high, he is over a drop or in the air
  near: 0.1, // ground, or a solid's top, this near his feet is what they rest on
  widest: 0.4, // a wider body starts from its feet as before: the Bandit King asks only about his own, and the ways a heavy would gain nobody has walked yet
};
/** Neighbour directions (di, dj) and the opposite of each. */
/** A leg between two cells: from cell `n`, floor `f`, to cell `m`, floor `g`, in direction `d` (`Store.index`; -1: outside). */
interface Leg {
  n: number;
  m: number;
  f: number;
  g: number;
  d: number;
}
const DIRS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
];
const dirOf = (di: number, dj: number) => DIRS.findIndex(([a, b]) => a === di && b === dj);
const opposite = (d: number) => d ^ 1;
/** The look for a ridge (`ridge`), m. */
const RIDGE = {
  every: 0.1, // between two places looked at: half the thickness of a rail
  above: 1.2, // over the higher floor the look begins: what stands taller is in the box of `passable`
  least: 0.05, // over the higher floor a top must be to count
} as const;

/** A rectangle of ground, m. */
export interface AheadBox {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
/** What the work ahead is counted in: 1 unit = 96 parts, so that a call's count is kept in whole numbers. */
const PART = {
  unit: 96, // a new cell, or a second floor
  stair: 16, // one walk up a stair (`climbEnd`): six are 1 unit
  // one probe of a passage (`probeLeg`): twelve are 1 unit. Along the same leg a stair asks for a floor AND for room every 0.25 m, a passage for room alone, every 0.3 m: about half
  passage: 8,
  leg: 64, // the most one pair of floors can cost (`legAhead`): two walks, four probes. It is begun only while so much is left
  looks: 64, // …and the places a call may pass over for each unit, those outside the boxes or done before: they cost next to nothing, but not nothing
} as const;
/** m: a leg this near a limit of `step` is worked out as well (the search may meet either end's height rounded or not). */
const NEAR_LIMIT = 1e-3;

/**
 * One body shape's answers for one named ground, worked out before a search asks (`workAhead`). Only the window round the ground's boxes is held. The searches never
 * take a place in here for known: they pay as ever, and then copy the answer (`cellAhead`, `upperAhead`, `passageAhead`, `stairAhead`).
 * WITH ONE FLOOR A CELL'S HEIGHT IS KEPT UNROUNDED: the search that samples such a cell reckons with the height as it was found, every later one with the
 * store's, rounded to 32 bits. So a leg has two answers here, for the end it leads to as first met (`…First`) and as stored.
 * EACH DIRECTION HAS ITS OWN ANSWER: the real store keeps the one of whoever asked first for both.
 */
class Ahead {
  readonly i0: number;
  readonly j0: number;
  readonly ni: number;
  readonly nj: number;
  readonly n: number;
  readonly y: Float64Array | Float32Array;
  readonly off: Uint8Array;
  /** As `Store.state` (0: not worked out). */
  readonly state: Uint8Array;
  readonly top: Uint8Array;
  /** By `edge` slot, bit d of each: the passage is worked out / clear / clear to the end as first met. */
  readonly eKnown: Uint8Array;
  readonly eOk: Uint8Array;
  readonly eFirst: Uint8Array;
  /** …and the stair. */
  readonly sKnown: Uint8Array;
  readonly sOk: Uint8Array;
  readonly sFirst: Uint8Array;
  /** …and the legs dealt with, both ways at once: bits 0, 2, 4 and 6 only. */
  readonly looked: Uint8Array;
  /** 0: at the cells, 1: at the legs between them, 2: done; and the cell it has got to. */
  phase = 0;
  at = 0;
  /** The boxes in cells: i from, i to, j from, j to. */
  private readonly spans: Int32Array;
  /** The world these answers are about. */
  private dynVersion = -1;
  private readonly dynSig = new Map<string, Box3>();
  private solids: Level['solids'];
  private solidCount: number;
  private zones: Level['zones'];
  private zoneCount: number;
  private rivers: Level['rivers'];
  constructor(
    phys: PhysicsWorld,
    S: Store,
    boxes: readonly AheadBox[],
    /** A gentle planner has this shape: it takes stairs down, too, and higher ones. */
    readonly gentle: boolean,
  ) {
    const c = GRID.cell;
    this.spans = new Int32Array(boxes.length * 4);
    let [i0, i1, j0, j1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = 0; k < boxes.length; k++) {
      const b = boxes[k];
      const span = [Math.round(b.x0 / c), Math.round(b.x1 / c), Math.round(b.z0 / c), Math.round(b.z1 / c)];
      this.spans.set(span, k * 4);
      i0 = Math.min(i0, span[0]);
      i1 = Math.max(i1, span[1]);
      j0 = Math.min(j0, span[2]);
      j1 = Math.max(j1, span[3]);
    }
    this.i0 = Math.max(i0, S.i0);
    this.j0 = Math.max(j0, S.j0);
    this.ni = Math.max(0, Math.min(i1, S.i0 + S.ni - 1) - this.i0 + 1);
    this.nj = Math.max(0, Math.min(j1, S.j0 + S.nj - 1) - this.j0 + 1);
    this.n = this.ni * this.nj;
    const F = S.floors;
    const n = this.n * F;
    const e = n * F;
    // (with two floors `cell` gives the rounded height at once: one height, one answer)
    this.y = F === 1 ? new Float64Array(n) : new Float32Array(n);
    this.off = new Uint8Array(n);
    this.state = new Uint8Array(n);
    this.top = new Uint8Array(n);
    this.eKnown = new Uint8Array(e);
    this.eOk = new Uint8Array(e);
    this.eFirst = F === 1 ? new Uint8Array(e) : this.eOk;
    this.sKnown = new Uint8Array(e);
    this.sOk = new Uint8Array(e);
    this.sFirst = F === 1 ? new Uint8Array(e) : this.sOk;
    this.looked = new Uint8Array(e);
    const L = phys.level;
    this.solids = L.solids;
    this.solidCount = L.solids.length;
    this.zones = L.zones;
    this.zoneCount = L.zones.length;
    this.rivers = L.rivers;
  }
  index(i: number, j: number): number {
    const a = i - this.i0;
    const b = j - this.j0;
    return a < 0 || b < 0 || a >= this.ni || b >= this.nj ? -1 : a * this.nj + b;
  }
  edge(n: number, f: number, g: number): number {
    return n + (f + 2 * g) * this.n;
  }
  /** Is cell (i, j) one of the named ground's? */
  named(i: number, j: number): boolean {
    const s = this.spans;
    for (let k = 0; k < s.length; k += 4) if (i >= s[k] && i <= s[k + 1] && j >= s[k + 2] && j <= s[k + 3]) return true;
    return false;
  }
  /** Bytes held: 18 a cell with one floor, 34 with two. */
  bytes(): number {
    return this.y.byteLength + 3 * this.state.length + (this.eFirst === this.eOk ? 5 : 7) * this.eOk.length;
  }
  /** Keep a leg's answer in direction `d` of slot `e`. */
  put(known: Uint8Array, ok: Uint8Array, first: Uint8Array, e: number, d: number, yes: boolean, yesFirst: boolean): void {
    const bit = 1 << d;
    known[e] |= bit;
    ok[e] = yes ? ok[e] | bit : ok[e] & ~bit;
    first[e] = yesFirst ? first[e] | bit : first[e] & ~bit;
  }
  /** Is the world still the one these answers are about? (Asked before each is used: a planner looks at a cell between two `sync`s as well.) */
  current(phys: PhysicsWorld): boolean {
    const L = phys.level;
    return this.dynVersion === phys.dynamicVersion() && this.solidCount === L.solids.length && this.solids === L.solids && this.zones === L.zones && this.zoneCount === L.zones.length && this.rivers === L.rivers;
  }
  /**
   * `GroundPlanner.sync` for this store, with a signature of its own: the real store's must stay as it is, for when IT first looks at the gates decides which of
   * its cells are paid for twice. A solid set up for good (`addSolid`), which the real store does not notice, drops the places round it here: what
   * a search has not sampled yet it would sample with that solid in the world. Zones or rivers put in anew: everything.
   */
  sync(phys: PhysicsWorld, radius: number): void {
    if (this.current(phys)) return;
    const L = phys.level;
    if (this.solids !== L.solids || this.solidCount > L.solids.length || this.zones !== L.zones || this.zoneCount !== L.zones.length || this.rivers !== L.rivers) {
      for (const a of [this.state, this.eKnown, this.sKnown, this.looked]) a.fill(0);
      this.phase = this.at = 0;
    } else for (let k = this.solidCount; k < L.solids.length; k++) this.drop(L.solids[k].box, radius);
    this.solids = L.solids;
    this.solidCount = L.solids.length;
    this.zones = L.zones;
    this.zoneCount = L.zones.length;
    this.rivers = L.rivers;
    if (this.dynVersion === phys.dynamicVersion()) return;
    this.dynVersion = phys.dynamicVersion();
    const now = new Map<string, Box3>();
    for (const { id, box: { min, max } } of phys.dynamicSolids()) now.set(`${id}:${min.x},${min.y},${min.z},${max.x},${max.y},${max.z}`, { min: { ...min }, max: { ...max } });
    for (const [k, b] of now) if (!this.dynSig.has(k)) this.drop(b, radius);
    for (const [k, b] of this.dynSig) if (!now.has(k)) this.drop(b, radius);
    this.dynSig.clear();
    for (const [k, b] of now) this.dynSig.set(k, b);
  }
  /** Drop what `GroundPlanner.invalidate` drops for that box, and begin again (what is still there is passed over). */
  private drop(b: Box3, radius: number): void {
    const c = GRID.cell;
    const m = radius + c;
    const i0 = Math.floor((b.min.x - m) / c) - 1;
    const i1 = Math.ceil((b.max.x + m) / c) + 1;
    const j0 = Math.floor((b.min.z - m) / c) - 1;
    const j1 = Math.ceil((b.max.z + m) / c) + 1;
    // (a leg is dealt with at one of its two ends, which may be the cell just outside)
    for (let i = Math.max(i0 - 1, this.i0); i <= Math.min(i1 + 1, this.i0 + this.ni - 1); i++)
      for (let j = Math.max(j0 - 1, this.j0); j <= Math.min(j1 + 1, this.j0 + this.nj - 1); j++) {
        const n = this.index(i, j);
        const out = i < i0 || i > i1 || j < j0 || j > j1;
        if (!out) for (let u = n; u < this.state.length; u += this.n) this.state[u] = 0;
        for (let e = n; e < this.looked.length; e += this.n) {
          this.looked[e] = 0;
          if (!out) this.eKnown[e] = this.sKnown[e] = 0;
        }
        this.phase = this.at = 0;
      }
  }
}
/** Scratch of `legAhead`: the lower and the higher end of a leg, as stored and as first met. */
const newEnd = (): Cell => ({ x: 0, z: 0, y: 0, ok: true });
const ENDS = { lo: newEnd(), loFirst: newEnd(), hi: newEnd(), hiFirst: newEnd() };

/** A walking body's ground planner (one per body shape; the cell cache is shared by every planner of that shape). */
export class GroundPlanner {
  private readonly store: Store;
  /** Expansions the last query made (bench / tests). */
  lastExpanded = 0;
  /** The step the current query runs in (its shared sampling budget); null: unbudgeted (tests, the bench). */
  private now: number | null = null;
  /** Its questions can wait a few steps: they share GRID.askCells new cells and GRID.askWork units a step, within the common budget. */
  gentle = false;
  /** This query honours the excluded legs (his walking route); a reach check does not (an excluded leg is no proof that
   *  the player cannot be reached: it must never make him immune). */
  private avoid = false;
  /** Route legs (a cell and a direction, both ways) excluded from this planner's searches until a time: a leg the body
   *  could not walk although the grid said it could (the King's stall). Dropped when a dynamic solid changes. */
  private excluded: { i: number; j: number; d: number; until: number }[] = [];
  /** GROUND THAT IS NOT HIS (beyond the edge of the battle he fights in): no leg leads onto a place of which this says yes, nor over one, so the way goes round it.
   *  null: nothing is asked. Set by the one whose planner this is, anew for each query. */
  off: ((x: number, z: number, y: number) => boolean) | null = null;
  /** Exclude the leg from `a`'s cell to `b`'s (adjacent cells) until `until` (s); at most GRID.maxExcluded, the oldest
   *  dropped. Returns false when the two points are not on adjacent cells. Open searches are dropped (their graph moved).
   *  (By cell, not by floor: with two floors the leg is shut on both. Only the King excludes legs, and he has one.) */
  excludeLeg(a: Vec3, b: Vec3, until: number): boolean {
    const c = GRID.cell;
    const ai = Math.round(a.x / c);
    const aj = Math.round(a.z / c);
    const di = Math.round(b.x / c) - ai;
    const dj = Math.round(b.z / c) - aj;
    const d = dirOf(di, dj);
    if (d < 0) return false;
    this.excluded.push({ i: ai, j: aj, d, until });
    while (this.excluded.length > GRID.maxExcluded) this.excluded.shift();
    this.opens = [];
    this.waiting.clear();
    return true;
  }
  /** Is any leg excluded at `now`? (Then a "no way" of a query that honours them proves nothing.) */
  excluding(now: number): boolean {
    return this.excluded.some((e) => e.until > now);
  }
  /** Every excluded leg is open again (a reset fight). */
  clearExcluded(): void {
    if (!this.excluded.length) return;
    this.excluded = [];
    this.opens = [];
    this.waiting.clear();
  }
  private isExcluded(ai: number, aj: number, d: number): boolean {
    if (!this.avoid || !this.excluded.length) return false;
    const [di, dj] = DIRS[d];
    for (const e of this.excluded) {
      if (this.now !== null && this.now >= e.until) continue;
      if ((e.i === ai && e.j === aj && e.d === d) || (e.i === ai + di && e.j === aj + dj && e.d === opposite(d))) return true;
    }
    return false;
  }
  /** The store generation this planner's open searches were made in. */
  private seenGen = 0;

  constructor(
    private readonly phys: PhysicsWorld,
    private readonly radius: number,
    private readonly height: number,
    private readonly maxDrop: number,
    /** Water deeper than this over a cell's floor is no way (Infinity: any river the hazards allow). */
    private readonly maxWade: number = Infinity,
    /** m over the terrain up to which a solid's top is a floor. One floor a place: under a roof that counts the platform is none. */
    private readonly deck: number = GRID.deckAbove,
    /** ONLY ADDS PLACES: where he has no room from the ground under his middle, look again from where the physics puts his feet (`groundUnder`), on the highest ground
     *  under his footprint. On ground that falls away to one side a wide body stands well over its middle's ground, and walks there.
     *  ON FOR THE BANDIT KING ONLY, and only where he has found no way without it (king.ts, findWay). Census on the journey, seed 1 (places a body could stand that are refused for a corner alone): the King 22,474 of 144,216; a red or
     *  a bandit 1,821 of 143,507, in 634 patches, 62 of them within 25 m of a post of theirs; wanderer 3,672, berserker 4,560, who have no post there. A red or a bandit seen
     *  standing still beside ground he could walk: check that place against this first (every patch: zzFooting.test.ts, CENSUS, at 23ce08eb). */
    private readonly footing: boolean = false,
    /** 2: a cell keeps a second floor, the solid top over its first (`upper`). For a body whose maxDrop is less than its height: `step` does not
     *  look for a floor between the two ends of a drop, and a deeper one could lead through a deck. */
    private readonly floors: 1 | 2 = 1,
    /** MY ROUTES ARE WALKED FROM THEIR END TO THEIR START: asked from the player down to the enemy himself, because a "no" comes quickly from the small
     *  ground up there. A leg down is then climbed, and what stands on its lower floor is in the way though it hardly shows from the upper one (`ridge`). */
    readonly backwards: boolean = false,
  ) {
    let byShape = stores.get(phys);
    if (!byShape) stores.set(phys, (byShape = new Map()));
    const k = shapeKey(radius, height, maxDrop, maxWade, deck, footing, floors);
    let st = byShape.get(k);
    if (!st) byShape.set(k, (st = new Store(phys, floors)));
    this.store = st;
  }
  /**
   * Keep the grid valid for the solids it stands on: when the physics' DYNAMIC solids change (core bumps
   * dynamicVersion() on every setDynamicSolids — a gate or seal opening or closing, a ward), the boxes that changed (by
   * each solid's id and box in dynamicSolids()) are found; the cells and passages within them (plus the body's radius
   * and a cell) are sampled afresh, every open search is dropped, and the generation is bumped (callers drop their reach
   * verdicts and routes). Cheap per step: one number compared.
   */
  sync(): number {
    const S = this.store;
    const v = this.phys.dynamicVersion();
    if (v !== S.dynVersion) {
      S.dynVersion = v;
      const list: readonly Solid[] = this.phys.dynamicSolids();
      const now = new Map<string, Box3>();
      for (const sd of list) now.set(`${sd.id}:${sd.box.min.x},${sd.box.min.y},${sd.box.min.z},${sd.box.max.x},${sd.box.max.y},${sd.box.max.z}`, sd.box);
      const changed: Box3[] = [];
      for (const [k, b] of now) if (!S.dynSig.has(k)) changed.push(b);
      for (const [k, b] of S.dynSig) if (!now.has(k)) changed.push(b);
      S.dynSig = now;
      if (changed.length) {
        for (const b of changed) this.invalidate(b);
        S.gen++;
      }
    }
    if (this.seenGen !== S.gen) {
      this.seenGen = S.gen;
      this.opens = [];
      this.waiting.clear();
      this.excluded = []; // the geometry changed: every excluded leg is judged afresh
    }
    for (let k = 0; k < S.ahead.length; k++) S.ahead[k].sync(this.phys, this.radius);
    return S.gen;
  }
  /** Re-open the cells (and their passages) a box touches, with the body's radius and a cell of margin. */
  private invalidate(b: Box3): void {
    const S = this.store;
    const c = GRID.cell;
    const m = this.radius + c;
    const i0 = Math.floor((b.min.x - m) / c) - 1;
    const i1 = Math.ceil((b.max.x + m) / c) + 1;
    const j0 = Math.floor((b.min.z - m) / c) - 1;
    const j1 = Math.ceil((b.max.z + m) / c) + 1;
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const n = S.index(i, j);
        if (n < 0) continue;
        if (S.state[n] !== 0) S.sampled--;
        S.state[n] = 0;
        S.eKnown[n] = 0;
        S.eOk[n] = 0;
        if (S.ridges.size || S.stairs.size)
          for (let e = n; e < S.eKnown.length; e += S.n) {
            S.ridges.delete(e); // (every pair of floors)
            S.stairs.delete(e);
          }
        if (this.floors === 1) continue;
        const u = n + S.n;
        if (S.state[u] !== 0 && S.state[u] !== NO_UPPER) S.sampled--;
        S.state[u] = 0;
        for (let e = u; e < S.eKnown.length; e += S.n) S.eKnown[e] = S.eOk[e] = 0; // (the other three pairs of floors)
      }
  }
  /** Cells sampled so far and the bytes this shape's grid holds (memory report). */
  stats(): { sampled: number; bytes: number } {
    return { sampled: this.store.sampled, bytes: this.store.bytes() };
  }
  /** Spend `units` of this step's shared sampling budget; false = none left (the query returns PENDING). */
  private spend(units: number, cell = false): boolean {
    if (this.now === null) return true;
    const whose = this.footing ? this : this.phys; // (the second look pays from its own purse: nobody else's search waits for it)
    let b = budgets.get(whose);
    if (!b) budgets.set(whose, (b = { t: this.now, spent: 0, asked: 0, mild: 0 }));
    if (b.t !== this.now) {
      b.t = this.now;
      b.spent = 0;
      b.asked = 0;
      b.mild = 0;
    }
    if (b.spent >= (this.footing ? GRID.footWork : GRID.stepWork) || (this.gentle && (b.mild >= GRID.askWork || (cell && b.asked >= GRID.askCells)))) return false;
    if (cell && this.gentle) b.asked++;
    if (this.gentle) b.mild += units;
    b.spent += units;
    return true;
  }
  /** Is cell (i, j) sampled yet? */
  private known(i: number, j: number): boolean {
    const n = this.store.index(i, j);
    return n < 0 || this.store.state[n] !== 0;
  }
  /** Is it known whether cell (i, j) has a second floor, and which? (Always with one floor.) */
  private upperKnown(i: number, j: number): boolean {
    if (this.floors === 1) return true;
    const n = this.store.index(i, j);
    return n < 0 || this.store.state[n + this.store.n] !== 0;
  }
  /** The sampled floor at `slot` of the store, of cell (i, j). */
  private stored(slot: number, i: number, j: number): Cell {
    const S = this.store;
    const [ox, oz] = OFFSETS[S.off[slot]];
    const st = S.state[slot];
    return { x: i * GRID.cell + ox, z: j * GRID.cell + oz, y: S.y[slot], ok: st === 2 || st === 3, top: S.top[slot] === 1, foot: st === 3 };
  }

  /** The cell at grid (i, j): its floor height and whether the body stands there. */
  cell(i: number, j: number): Cell {
    const S = this.store;
    const n = S.index(i, j);
    if (n < 0) return { x: i * GRID.cell, z: j * GRID.cell, y: this.phys.terrainHeight(i * GRID.cell, j * GRID.cell), ok: false };
    if (S.state[n] !== 0) return this.stored(n, i, j);
    const ready = this.cellAhead(n, i, j);
    if (ready) return ready;
    this.missed(i, j);
    const out = this.sampleCell(i, j);
    S.y[n] = out.y;
    S.off[n] = this.sampledOff;
    S.state[n] = out.ok ? (out.foot ? 3 : 2) : 1;
    S.top[n] = out.top ? 1 : 0;
    S.sampled++;
    if (this.floors === 1) return out;
    S.state[n + S.n] = this.roofed(out, i, j) ? 0 : NO_UPPER;
    // (as the store has it, rounded: a search that is interrupted meets the cell again, and must reckon with the same height as one that is not)
    return this.stored(n, i, j);
  }
  /** Index into OFFSETS of the place `sampleCell` found last. */
  private sampledOff = 0;
  /** Work out the first floor of cell (i, j), from the world alone: no store is read or written. */
  private sampleCell(i: number, j: number): Cell {
    let c: Cell | null = null;
    let off = 0;
    const cx = i * GRID.cell;
    const cz = j * GRID.cell;
    const r = this.radius * GRID.bodyMul;
    // (warming: the segments of the warm disc's list that can reach THIS cell's offsets, for every point sampled below)
    const near = this.near && this.cellBuf ? narrowSegments(this.phys, this.near, cx - 0.71, cz - 0.71, cx + 0.71, cz + 0.71, this.cellBuf) : undefined;
    // the floor near the terrain first (the ground, a low step), then a solid top up to deckAbove over it (a bridge deck,
    // a platform) — never a wall's top while the ground beside it holds the body
    // (with two floors only the ground here: what lies over it is counted from the ground up, below)
    pass: for (const high of this.floors === 1 ? [false, true] : [false])
      for (let o = 0; o < OFFSETS.length; o++) {
        const [ox, oz] = OFFSETS[o];
        const x = cx + ox;
        const z = cz + oz;
        const t = this.phys.terrainHeight(x, z);
        const g = this.phys.groundHeight(x, z, t + (high ? this.deck : MOVE.stepHeight + 0.05));
        const y = Number.isFinite(g.y) ? Math.max(g.y, t) : t;
        if (high && y <= t + MOVE.stepHeight + 0.05) break; // no deck over this cell
        const box: Box3 = bodyBox({ pos: { x, y: y + MOVE.stepHeight + BODY_STEP_EPS, z }, radius: r, height: this.height - MOVE.stepHeight - 0.03 });
        const w = waterAtNear(this.phys, x, z, near);
        const wet = w ? Math.max(0, w.surfaceY - y) : 0;
        // a tree trunk's (or a ward's) TOP is no floor (shared isUnstandableTop): no cell stands on one
        const top = Number.isFinite(g.y) && g.y >= t && (isUnstandableTop(g.solid) || onCapAt(this.phys, x, g.y, z, r, this.height)); // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
        const ok = !top && this.phys.isFree(box) && !hazardFor(this.phys, { x, y, z }, r, this.height) && wet <= this.maxWade;
        const solidTop = !!g.solid && Number.isFinite(g.y) && g.y > t + 0.05;
        if (!c) c = { x, z, y, ok, top: solidTop };
        if (ok && wet > 0 && this.floors === 2) {
          // (the deck over a wadeable bed, as below, but the lowest; nothing from under that deck: a boulder in the ford is no bridge)
          const over = this.tops(x, z)[0];
          const d = over && this.lowest(cx, cz, r, near, Math.max(y + MOVE.stepHeight + 0.05, over.solid.box.min.y));
          if (d) {
            c = d.cell;
            off = d.off;
            break pass;
          }
        }
        if (ok && !high && wet > 0 && this.floors === 1) {
          // a wadeable river bed with a DECK over it (a bridge): the deck is the floor — the bed under a bridge is not
          // where a route crossing the river runs (it would see the deck's ends as 3 m drops and never cross it)
          const d = this.phys.groundHeight(x, z, t + this.deck);
          if (d.solid && Number.isFinite(d.y) && d.y > y + MOVE.stepHeight + 0.05) {
            const top = bodyBox({ pos: { x, y: d.y + MOVE.stepHeight + BODY_STEP_EPS, z }, radius: r, height: this.height - MOVE.stepHeight - 0.03 });
            if (this.phys.isFree(top) && !hazardFor(this.phys, { x, y: d.y, z }, r, this.height)) {
              c = { x, z, y: d.y, ok: true, top: true };
              off = o;
              break pass;
            }
          }
        }
        if (ok) {
          c = { x, z, y, ok, top: solidTop };
          off = o;
          break pass;
        }
        if (ox === 0 && oz === 0 && this.phys.isFree(box)) break; // a hazard / deep water there, not a solid: no offset helps
      }
    // two floors, and no room on the ground: the lowest deck over it (as in the high pass, only where one lies over the cell's middle)
    if (this.floors === 2 && !c?.ok && this.tops(cx, cz).length) {
      const d = this.lowest(cx, cz, r, near, -Infinity);
      if (d) {
        c = d.cell;
        off = d.off;
      }
    }
    if (this.footing && !c?.ok) for (let o = 0; o < OFFSETS.length; o++) {
      const x = cx + OFFSETS[o][0];
      const z = cz + OFFSETS[o][1];
      const t = this.phys.terrainHeight(x, z);
      const h = this.radius * 0.9;
      const up = Math.max(t, this.phys.terrainHeight(x - h, z - h), this.phys.terrainHeight(x + h, z - h), this.phys.terrainHeight(x - h, z + h), this.phys.terrainHeight(x + h, z + h));
      // (ground too steep to walk, under his middle or up to a corner: a cliff is a wall beside him, he does not stand on it)
      if (this.phys.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG || up - t > h * Math.SQRT2 * STEEPEST) continue;
      const g = this.phys.groundHeight(x, z, up + MOVE.stepHeight + 0.05);
      if (g.solid && g.y > t + 0.05) continue; // (solids are the test above)
      const w = waterAtNear(this.phys, x, z, near);
      // (the water over the ground under his middle, and the cell's height too: as for every other cell, so that two neighbours compare alike)
      if ((w ? w.surfaceY - t : 0) > this.maxWade || hazardFor(this.phys, { x, y: up, z }, r, this.height)) continue;
      if (!this.phys.isFree(bodyBox({ pos: { x, y: up + MOVE.stepHeight + BODY_STEP_EPS, z }, radius: r, height: this.height - MOVE.stepHeight - 0.03 }))) continue;
      c = { x, z, y: t, ok: true, top: false, foot: true };
      off = o;
      break;
    }
    const out = c ?? { x: cx, z: cz, y: this.phys.terrainHeight(cx, cz), ok: false };
    this.sampledOff = out.ok ? off : 0;
    return out;
  }
  /** May cell (i, j), its first floor just sampled, have a second one? Possible only over a first one near the terrain (one found over ground without room is a
   *  deck already) and with a deck over the cell's middle: one look, so that open ground is not paid for twice. */
  private roofed(out: Cell, i: number, j: number): boolean {
    const cx = i * GRID.cell;
    const cz = j * GRID.cell;
    const low = MOVE.stepHeight + 0.05;
    const t = this.phys.terrainHeight(cx, cz);
    return out.ok && !out.foot && out.y <= this.phys.terrainHeight(out.x, out.z) + low + 0.01 && this.phys.groundHeight(cx, cz, t + this.deck).y > t + low;
  }
  /**
   * The solid tops over (x, z), from low to high: those higher than a step over the terrain and within `deck` of it. Found from above, each next
   * one from the underside of the last, so a top inside another solid may be missing (nobody stands there).
   */
  private tops(x: number, z: number): Top[] {
    const t = this.phys.terrainHeight(x, z);
    const out: Top[] = [];
    let from = t + this.deck;
    while (out.length < MAX_TOPS) {
      const g = this.phys.groundHeight(x, z, from);
      if (!g.solid || g.y <= t + MOVE.stepHeight + 0.05) break;
      out.push({ y: g.y, solid: g.solid });
      from = Math.min(g.solid.box.min.y, g.y - 0.01); // (always further down, however thin the solid)
    }
    return out.reverse();
  }
  /**
   * The lowest solid top over the cell round (cx, cz), at `least` or higher, that holds the body, and the offset it is at; null = none. (Planners with
   * two floors only.) Every offset is asked before a higher top is settled for: a post on a floor hides it at one point, and the roof over the post is
   * not the floor. Of tops within a step of each other, or joined by a stair, the earlier offset's is taken.
   */
  private lowest(cx: number, cz: number, r: number, near: RiverSegments | undefined, least: number): { cell: Cell; off: number } | null {
    let best: { cell: Cell; off: number } | null = null;
    for (let o = 0; o < OFFSETS.length; o++) {
      const x = cx + OFFSETS[o][0];
      const z = cz + OFFSETS[o][1];
      const tops = this.tops(x, z);
      let barred = false;
      for (let k = 0; k < tops.length; k++) {
        const { y, solid } = tops[k];
        if (best && y >= best.cell.y - MOVE.stepHeight) break; // no lower than what is found
        if (y < least) continue;
        // (another top within a step over this one, a plank on a slab: his feet are on that one, and the body's box, which begins a step up, would not see it)
        if (k + 1 < tops.length && tops[k + 1].y <= y + MOVE.stepHeight + BODY_STEP_EPS) continue;
        if (!this.phys.isFree(bodyBox({ pos: { x, y: y + MOVE.stepHeight + BODY_STEP_EPS, z }, radius: r, height: this.height - MOVE.stepHeight - 0.03 }))) continue;
        if (isUnstandableTop(solid) || onCapAt(this.phys, x, y, z, r, this.height)) continue;
        const w = waterAtNear(this.phys, x, z, near);
        if ((w ? w.surfaceY - y : 0) > this.maxWade || hazardFor(this.phys, { x, y, z }, r, this.height)) {
          barred = true;
          continue;
        }
        const cell: Cell = { x, z, y, ok: true, top: true };
        if (best && this.climbs(cell, best.cell)) break; // a lower step of the same stair
        best = { cell, off: o };
        // the common case: nothing under it, and too thin to hide a floor inside (as a pier would that goes up through one)
        if (o === 0 && k === 0 && y - solid.box.min.y < this.height) return best;
        break;
      }
      if (o === 0 && barred) break; // (as in `cell`: a hazard or deep water, not a solid in the way, so no offset helps)
    }
    return best;
  }
  /**
   * The second floor of cell (i, j), `ok` false where it has none: the lowest solid top over it that holds the body and lies at least the body's
   * height over the cell's first floor (`lowest`). A roof over that floor is not looked at.
   */
  private upper(i: number, j: number): Cell {
    const S = this.store;
    const n = S.index(i, j);
    if (n < 0 || this.floors === 1) return { x: i * GRID.cell, z: j * GRID.cell, y: 0, ok: false };
    const first = this.cell(i, j);
    const u = n + S.n;
    if (S.state[u] !== 0) return this.stored(u, i, j);
    const ready = this.upperAhead(u, i, j);
    if (ready) return ready;
    this.missed(i, j);
    S.state[u] = 1;
    S.sampled++;
    const d = this.sampleUpper(i, j, first.y);
    if (d) {
      S.y[u] = d.cell.y;
      S.off[u] = d.off;
      S.top[u] = 1;
      S.state[u] = 2;
    }
    return this.stored(u, i, j);
  }
  /** Work out the second floor over a first one at height `y`, from the world alone. */
  private sampleUpper(i: number, j: number, y: number): { cell: Cell; off: number } | null {
    const cx = i * GRID.cell;
    const cz = j * GRID.cell;
    const r = this.radius * GRID.bodyMul;
    const near = this.near && this.cellBuf ? narrowSegments(this.phys, this.near, cx - 0.71, cz - 0.71, cx + 0.71, cz + 0.71, this.cellBuf) : undefined;
    return this.lowest(cx, cz, r, near, y + this.height);
  }

  // ---------------------------------------------------------------- what was worked out ahead (`workAhead`)
  // Each of these four gives what the search would now work out, or null: not there, or not about the very same thing; then it is worked out as ever.
  /** The first floor of cell (i, j), copied into the real store's place `n` with all that `cell` leaves behind. */
  private cellAhead(n: number, i: number, j: number): Cell | null {
    const S = this.store;
    for (let k = 0; k < S.ahead.length; k++) {
      const A = S.ahead[k];
      const a = A.index(i, j);
      if (a < 0 || A.state[a] === 0 || !A.current(this.phys)) continue;
      const y = A.y[a];
      S.y[n] = y;
      S.off[n] = A.off[a];
      S.state[n] = A.state[a];
      S.top[n] = A.top[a];
      S.sampled++;
      if (this.floors === 2) {
        // (a second floor there may be stays unknown until it is paid for, though it is worked out)
        S.state[n + S.n] = A.state[a + A.n] === NO_UPPER ? NO_UPPER : 0;
        return this.stored(n, i, j);
      }
      const [ox, oz] = OFFSETS[A.off[a]];
      return { x: i * GRID.cell + ox, z: j * GRID.cell + oz, y, ok: A.state[a] === 2, top: A.top[a] === 1 }; // (its height unrounded, as `sampleCell` gives it)
    }
    return null;
  }
  /** …the second floor, into place `u`. */
  private upperAhead(u: number, i: number, j: number): Cell | null {
    const S = this.store;
    for (let k = 0; k < S.ahead.length; k++) {
      const A = S.ahead[k];
      const a = A.index(i, j);
      if (a < 0 || !A.current(this.phys) || !this.agrees(A, u - S.n, a)) continue;
      const v = a + A.n;
      if (A.state[v] !== 1 && A.state[v] !== 2) continue;
      S.state[u] = A.state[v];
      S.sampled++;
      if (A.state[v] === 2) {
        S.y[u] = A.y[v];
        S.off[u] = A.off[v];
        S.top[u] = 1;
      }
      return this.stored(u, i, j);
    }
    return null;
  }
  /** An answer was not there and is worked out now: count it (`aheadMissed`) if cell (i, j) is of a ground named for this shape; for a leg (`d`) its neighbour must be, too. */
  private missed(i: number, j: number, d = -1): void {
    const S = this.store;
    for (let k = 0; k < S.ahead.length; k++) {
      const A = S.ahead[k];
      if (!A.named(i, j) || (d >= 0 && !A.named(i + DIRS[d][0], j + DIRS[d][1]))) continue;
      S.missed++;
      return;
    }
  }
  /** Is the floor in the real store's place `s` the one worked out ahead in place `a`? */
  private agrees(A: Ahead, s: number, a: number): boolean {
    const S = this.store;
    return S.state[s] === A.state[a] && S.off[s] === A.off[a] && S.y[s] === Math.fround(A.y[a]);
  }
  /** Is the passage in direction `d` from cell (ai, aj), its floor at height `ya` (`fa`), to its neighbour's floor at `yb` (`fb`) clear? */
  private passageAhead(ai: number, aj: number, d: number, fa: number, fb: number, ya: number, yb: number): boolean | null {
    const ahead = this.store.ahead;
    for (let k = 0; k < ahead.length; k++) {
      const A = ahead[k];
      const ok = this.legKept(A, A.eKnown, A.eOk, A.eFirst, ai, aj, d, fa, fb, ya, yb);
      if (ok !== null) return ok;
    }
    return null;
  }
  /** Is there a stair on this leg, from `low` to `high`? (Up it or down it: one of the two is the leg's beginning.) */
  private stairAhead(low: Cell, high: Cell, leg: Leg): boolean | null {
    const S = this.store;
    if (!S.ahead.length || leg.m < 0) return null;
    const up = low.y === S.y[leg.n + leg.f * S.n];
    const ai = S.i0 + Math.floor(leg.n / S.nj);
    const aj = S.j0 + (leg.n % S.nj);
    for (let k = 0; k < S.ahead.length; k++) {
      const A = S.ahead[k];
      const ok = this.legKept(A, A.sKnown, A.sOk, A.sFirst, ai, aj, leg.d, leg.f, leg.g, up ? low.y : high.y, up ? high.y : low.y);
      if (ok !== null) return ok;
    }
    return null;
  }
  /** A leg's answer out of `A`, if it is about the two floors the real store has there, and the heights the search reckons with. */
  private legKept(A: Ahead, known: Uint8Array, ok: Uint8Array, first: Uint8Array, ai: number, aj: number, d: number, fa: number, fb: number, ya: number, yb: number): boolean | null {
    const S = this.store;
    const a = A.index(ai, aj);
    const b = A.index(ai + DIRS[d][0], aj + DIRS[d][1]);
    if (a < 0 || b < 0) return null;
    const e = A.edge(a, fa, fb);
    if (!(known[e] & (1 << d)) || !A.current(this.phys)) return null;
    const sa = S.index(ai, aj) + fa * S.n;
    const sb = S.index(ai + DIRS[d][0], aj + DIRS[d][1]) + fb * S.n;
    if (ya !== S.y[sa] || !this.agrees(A, sa, a + fa * A.n) || !this.agrees(A, sb, b + fb * A.n)) return null;
    if (yb === S.y[sb]) return (ok[e] & (1 << d)) !== 0;
    return yb === A.y[b + fb * A.n] ? (first[e] & (1 << d)) !== 0 : null;
  }
  /** A second store for this shape, over the window round `boxes` (`workAhead`). */
  holdAhead(boxes: readonly AheadBox[], gentle: boolean): Ahead {
    const A = new Ahead(this.phys, this.store, boxes, gentle);
    this.store.ahead.push(A);
    return A;
  }
  /** `workAhead` for this shape: go on with `A` while the purse lasts; true when it is done. Everything comes from the world and from `A`, nothing from the real store. */
  workOn(A: Ahead, purse: { parts: number; looks: number }): boolean {
    A.sync(this.phys, this.radius);
    for (; A.phase === 0; A.at++) {
      if (A.at >= A.n) {
        A.phase = 1;
        A.at = 0;
        break;
      }
      if (purse.looks-- <= 0) return false;
      const a = A.at;
      const u = a + A.n;
      const i = A.i0 + Math.floor(a / A.nj);
      const j = A.j0 + (a % A.nj);
      if (A.state[a] === 0) {
        if (!A.named(i, j)) continue;
        if (purse.parts < PART.unit) return false;
        purse.parts -= PART.unit;
        const c = this.sampleCell(i, j);
        A.y[a] = c.y;
        A.off[a] = this.sampledOff;
        A.state[a] = c.ok ? 2 : 1;
        A.top[a] = c.top ? 1 : 0;
        if (this.floors === 2) A.state[u] = this.roofed(c, i, j) ? 0 : NO_UPPER;
      }
      if (this.floors === 1 || A.state[u] !== 0) continue;
      if (purse.parts < PART.unit) return false; // (it comes back to this cell for its second floor)
      purse.parts -= PART.unit;
      const d = this.sampleUpper(i, j, A.y[a]);
      A.state[u] = d ? 2 : 1;
      if (!d) continue;
      A.y[u] = d.cell.y;
      A.off[u] = d.off;
      A.top[u] = 1;
    }
    for (; A.phase === 1; A.at++) {
      if (A.at >= A.n) {
        A.phase = 2;
        break;
      }
      if (purse.looks-- <= 0) return false;
      const a = A.at;
      if (A.state[a] === 0) continue;
      const i = A.i0 + Math.floor(a / A.nj);
      const j = A.j0 + (a % A.nj);
      for (let d = 0; d < DIRS.length; d += 2) {
        const b = A.index(i + DIRS[d][0], j + DIRS[d][1]);
        if (b < 0) continue;
        for (let f = 0; f < this.floors; f++)
          for (let g = 0; g < this.floors; g++) {
            const e = A.edge(a, f, g);
            if (A.looked[e] & (1 << d)) continue;
            if (A.state[a + f * A.n] === 2 && A.state[b + g * A.n] === 2) {
              if (purse.parts < PART.leg) return false;
              purse.parts -= this.legAhead(A, a, b, f, g, d);
            }
            A.looked[e] |= 1 << d;
          }
      }
    }
    return A.phase === 2;
  }
  /** Both ways of the leg between floor `f` of place `a` and floor `g` of its neighbour `b` in direction `d`: the stair and the passage where `step` can
   *  let a search get to them. Returns the parts it cost, PART.leg at most. */
  private legAhead(A: Ahead, a: number, b: number, f: number, g: number, d: number): number {
    const rises = Math.fround(A.y[a + f * A.n]) <= Math.fround(A.y[b + g * A.n]);
    const { lo, loFirst, hi, hiFirst } = ENDS;
    this.end(A, rises ? a : b, rises ? f : g, lo, loFirst);
    this.end(A, rises ? b : a, rises ? g : f, hi, hiFirst);
    // (the way up, from the lower end, and the way down)
    const eUp = rises ? A.edge(a, f, g) : A.edge(b, g, f);
    const eDown = rises ? A.edge(b, g, f) : A.edge(a, f, g);
    const dUp = rises ? d : opposite(d);
    const dDown = opposite(dUp);
    const dy = hi.y - lo.y - NEAR_LIMIT; // (for "at most")
    const over = hi.y - lo.y + NEAR_LIMIT; // (for "more than")
    const solid = !!lo.top || !!hi.top;
    const flight = A.gentle && solid && dy <= GRID.stairRise; // (a stair a gentle planner takes, however much it rises between the two)
    let cost = 0;
    let climbsUp = false;
    let climbsDown = false;
    const asksUp = solid && over > MOVE.stepHeight;
    const asksDown = flight && over > Math.min(GRID.maxRise, this.maxDrop);
    if (asksUp || asksDown) {
      // (always walked from the lower to the higher, whichever way the leg leads: `step`)
      const y = this.climbEnd(lo, hi);
      cost += PART.stair;
      const ok = Math.abs(y - hi.y) <= 0.1;
      if (asksUp) {
        const first = Math.abs(y - hiFirst.y) <= 0.1;
        A.put(A.sKnown, A.sOk, A.sFirst, eUp, dUp, ok, first);
        climbsUp = ok || first;
      }
      if (asksDown) {
        let first = ok;
        if (loFirst.y !== lo.y) {
          first = this.climbs(loFirst, hi);
          cost += PART.stair;
        }
        A.put(A.sKnown, A.sOk, A.sFirst, eDown, dDown, ok, first);
        climbsDown = ok || first;
      }
    }
    if ((dy <= GRID.maxRise && (dy <= MOVE.stepHeight || !solid || climbsUp)) || (flight && climbsUp)) cost += this.passageOf(A, eUp, dUp, lo, hi, hiFirst);
    if (dy <= this.maxDrop || (flight && climbsDown)) cost += this.passageOf(A, eDown, dDown, hi, lo, loFirst);
    return cost;
  }
  /** The passage from `from` to `to`, and to `toFirst`, the same place as first met. */
  private passageOf(A: Ahead, e: number, d: number, from: Cell, to: Cell, toFirst: Cell): number {
    const ok = this.probeLeg(from, to);
    // (the probe looks at the higher of the two heights only)
    const same = Math.max(from.y, to.y) === Math.max(from.y, toFirst.y);
    A.put(A.eKnown, A.eOk, A.eFirst, e, d, ok, same ? ok : this.probeLeg(from, toFirst));
    return same ? PART.passage : 2 * PART.passage;
  }
  /** Fill in floor `f` of place `n`: as stored, and as first met. */
  private end(A: Ahead, n: number, f: number, stored: Cell, first: Cell): void {
    const slot = n + f * A.n;
    const at = OFFSETS[A.off[slot]];
    stored.x = first.x = (A.i0 + Math.floor(n / A.nj)) * GRID.cell + at[0];
    stored.z = first.z = (A.j0 + (n % A.nj)) * GRID.cell + at[1];
    stored.y = Math.fround(A.y[slot]);
    first.y = A.y[slot];
    stored.top = first.top = A.top[slot] === 1;
  }

  /**
   * Sample the cells within `radius` of `center` ahead of time, at most `budget` a call (a ring cursor: call it every
   * step while nothing needs the grid — the King does while he waits at his post, so his first chase never pays for
   * the grid in one frame). True once the disc is done.
   */
  warm(center: Vec3, radius: number, budget: number): boolean {
    const c = GRID.cell;
    const n = Math.ceil(radius / c);
    const ci = Math.round(center.x / c);
    const cj = Math.round(center.z / c);
    const side = 2 * n + 1;
    // the river segments that can reach this disc's cells (every offset inside them), rebuilt each call: each sampled
    // point then tests only those (waterAtNear's answer unchanged), not every segment of the level
    const m = (n + 1) * c + 1;
    // (both buffers sized once, on the first warm, to the level's segment count; never grown — riverSegmentsNear answers
    // null, the full query, if the rivers ever outgrow them)
    if (RIVER_NEAR.on && !this.nearBuf) {
      this.nearBuf = riverSegmentsBuffer(this.phys);
      this.cellBuf = riverSegmentsBuffer(this.phys);
    }
    this.near = RIVER_NEAR.on && this.nearBuf ? riverSegmentsNear(this.phys, ci * c - m, cj * c - m, ci * c + m, cj * c + m, this.nearBuf) : null;
    try {
      return this.warmLoop(n, ci, cj, side, budget);
    } finally {
      this.near = null;
    }
  }
  private near: RiverSegments | null = null;
  private nearBuf: RiverSegments | null = null;
  private cellBuf: RiverSegments | null = null;
  private warmLoop(n: number, ci: number, cj: number, side: number, budget: number): boolean {
    let done = 0;
    while (this.warmAt < side * side && done < budget) {
      const di = (this.warmAt % side) - n;
      const dj = Math.floor(this.warmAt / side) - n;
      this.warmAt++;
      if (di * di + dj * dj > n * n) continue;
      if (!this.known(ci + di, cj + dj)) {
        this.cell(ci + di, cj + dj);
        done++;
      }
      if (!this.upperKnown(ci + di, cj + dj)) {
        if (done >= budget) {
          this.warmAt--; // (its second floor is the next call's)
          break;
        }
        this.upper(ci + di, cj + dj);
        done++;
      }
    }
    return this.warmAt >= side * side;
  }
  private warmAt = 0;

  private step(a: Cell, b: Cell, leg: Leg | null = null): boolean {
    if (!b.ok) return false;
    const dy = b.y - a.y;
    // (…and DOWN one, whatever he drops at once: two cells catch two or three risers of 0.25 m, 0.75 m between them, and the blue knight, who drops 0.45 m, found every built
    // stair's way up and none down)
    if (this.gentle && (Math.abs(dy) > GRID.maxRise || -dy > this.maxDrop) && Math.abs(dy) <= GRID.stairRise && (a.top || b.top) && (dy > 0 ? this.stair(a, b, leg) : this.stair(b, a, leg))) return true;
    // a rise onto a SOLID's top is climbed step by step as his feet do it (each riser no taller than his step: a stair or
    // a rubble ramp climbs, a 0.75 m deck's edge is a wall to him — the reviewer's retry loop); a terrain slope rises up
    // to maxRise over a cell
    if (dy > MOVE.stepHeight && (a.top || b.top) && !this.stair(a, b, leg)) return false;
    // (onto and off a place he only has by his real footing: nothing he could not climb again, or it would be a way of no return; and as steep as
    // maxRise over one cell, however long the step: a place may stand aside of its cell's middle, and a diagonal is longer)
    if (a.foot || b.foot) return Math.abs(dy) <= GRID.maxRise * Math.max(1, Math.hypot(b.x - a.x, b.z - a.z) / GRID.cell);
    return dy <= GRID.maxRise && -dy <= this.maxDrop;
  }
  /** `climbs` from the lower to the higher, kept for a leg between two cells: many ask one after the other from the same place (eight bandits on the garden's walk
   *  when the player has jumped down to the lawn: up to 12,000 ground queries in one step). `leg` null: from the start's own place, nothing to keep. */
  private stair(low: Cell, high: Cell, leg: Leg | null): boolean {
    if (!leg || leg.n < 0) return this.climbs(low, high);
    const { stairs: kept } = this.store;
    const slot = this.store.edge(leg.n, leg.f, leg.g);
    const bits = kept.get(slot) ?? 0;
    if (bits & (1 << leg.d)) return (bits & (256 << leg.d)) !== 0;
    let ok = this.stairAhead(low, high, leg);
    if (ok === null) {
      const { i0, j0, nj } = this.store;
      if (leg.m >= 0) this.missed(i0 + Math.floor(leg.n / nj), j0 + (leg.n % nj), leg.d);
      ok = this.climbs(low, high);
    }
    kept.set(slot, bits | (1 << leg.d) | (ok ? 256 << leg.d : 0));
    if (leg.m >= 0) {
      // (the way back is the same stair)
      const back = this.store.edge(leg.m, leg.g, leg.f);
      const e = opposite(leg.d);
      kept.set(back, (kept.get(back) ?? 0) | (1 << e) | (ok ? 256 << e : 0));
    }
    return ok;
  }
  private readonly leg: Leg = { n: -1, m: -1, f: 0, g: 0, d: 0 };
  /** His feet climb from `a`'s floor to `b`'s along the straight line between them: every 0.25 m the floor within a
   *  step above his feet is found, and the last one is `b`'s (no riser on the way taller than his step). Each of them open
   *  above (`openAbove`): a flight built of slabs one on the other has a "floor" every 0.25 m inside its side wall too. */
  private climbs(a: Cell, b: Cell): boolean {
    return Math.abs(this.climbEnd(a, b) - b.y) <= 0.1;
  }
  /** …the height his feet get to there; NaN: they do not get so far. */
  private climbEnd(a: Cell, b: Cell): number {
    const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
    let y = a.y;
    for (let s = 1; s <= n; s++) {
      const x = a.x + ((b.x - a.x) * s) / n;
      const z = a.z + ((b.z - a.z) * s) / n;
      // (his body's own step-up limit — the motor's MOVE.stepHeight, as he passes it to moveAndCollide — with NO added
      // allowance: the planner is never more generous than his body; a refused step costs a detour, an accepted one a stall)
      const g = this.phys.groundHeight(x, z, y + MOVE.stepHeight);
      if (!Number.isFinite(g.y)) return NaN;
      y = Math.max(g.y, this.phys.terrainHeight(x, z));
      if (!this.openAbove(x, y, z)) return NaN;
    }
    return y;
  }
  /** Is that point of a floor in the open, up to his height? (a line without width: a point may lie a hair before a riser, and how wide he is, is
   *  the cells' business) */
  private openAbove(x: number, y: number, z: number): boolean {
    const { min, max } = this.column;
    min.x = max.x = x;
    min.z = max.z = z;
    min.y = y + 0.03;
    max.y = y + this.height - 0.05;
    return this.phys.isFree(this.column);
  }
  private readonly column = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  /**
   * Nothing solid stands on the straight line between two cells' points (a cell's point may sit anywhere inside it, so a
   * wall thinner than a cell can stand between two cells that both hold the body): a thin box sampled every 0.3 m along it (solids only: never below the terrain there),
   * its floor at the higher end (a lower end's step is the step rule's). Cached per cell and direction; `ai` null = an
   * uncached start point. `fa`, `fb`: the floors of the two; each pair of floors has its own answer.
   */
  /** Is the passage from cell (ai, aj) in direction d probed already (a start point's never is)? */
  private edgeKnown(ai: number | null, aj: number, d: number, fa: number, fb: number): boolean {
    if (ai === null) return false;
    const n = this.store.index(ai, aj);
    return n < 0 || (this.store.eKnown[this.store.edge(n, fa, fb)] & (1 << d)) !== 0;
  }
  private passable(a: Cell, b: Cell, ai: number | null, aj: number, d: number, fa = 0, fb = 0): boolean {
    const S = this.store;
    const na = ai === null ? -1 : S.index(ai, aj);
    const ea = S.edge(na, fa, fb); // (read only where na >= 0)
    if (na >= 0 && S.eKnown[ea] & (1 << d)) return (S.eOk[ea] & (1 << d)) !== 0;
    let ok = na >= 0 && ai !== null ? this.passageAhead(ai, aj, d, fa, fb, a.y, b.y) : null;
    if (ok === null) {
      if (na >= 0 && ai !== null) this.missed(ai, aj, d);
      ok = this.probeLeg(a, b);
    }
    if (na >= 0 && ai !== null) {
      const [di, dj] = DIRS[d];
      const nb = S.index(ai + di, aj + dj);
      S.eKnown[ea] |= 1 << d;
      if (ok) S.eOk[ea] |= 1 << d;
      if (nb >= 0) {
        const eb = S.edge(nb, fb, fa); // the way back: from b's floor to a's
        S.eKnown[eb] |= 1 << opposite(d);
        if (ok) S.eOk[eb] |= 1 << opposite(d);
      }
    }
    return ok;
  }
  /** The probe itself, from the world alone. */
  private probeLeg(a: Cell, b: Cell): boolean {
    // a thin probe (half the body's radius): it catches a wall between the two points — a palisade thinner than a cell —
    // without re-judging the squeeze itself, which each cell's own body test already did
    const r = this.radius * 0.5;
    const y = Math.max(a.y, b.y);
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / 0.3));
    let ok = true;
    for (let s = 1; s < n && ok; s++) {
      const x = a.x + ((b.x - a.x) * s) / n;
      const z = a.z + ((b.z - a.z) * s) / n;
      // solids only: the terrain between the points (a bank, a bump) is the cells' and the step rule's business
      const fy = Math.max(y, this.phys.terrainHeight(x, z));
      ok = this.phys.isFree(bodyBox({ pos: { x, y: fy + MOVE.stepHeight + BODY_STEP_EPS, z }, radius: r, height: this.height - MOVE.stepHeight - 0.03 }));
    }
    return ok;
  }
  /**
   * Is the leg a -> b barred by something that only shows from below? The box of `passable` stands at the leg's HIGHER end: from the second tread of a flight
   * it passes over a rail beside it. Only a leg that is CLIMBED by more than a step is looked at (asked `backwards`, one that leads down: he walks b -> a);
   * asked forwards, only where something built is at one of its ends: bare hills are as they were. A riser with nothing on it stays what `step` says.
   * Paid for once a leg, like a passage probe, and kept in `Store.ridges`; `ai` null = an uncached end (the start, the goal itself). null = no budget left.
   */
  private barredUp(a: Cell, b: Cell, ai: number | null, aj: number, d: number, fa: number, fb: number): boolean | null {
    const [low, high] = this.backwards ? [b, a] : [a, b];
    if (high.y - low.y <= MOVE.stepHeight || (!this.backwards && !a.top && !b.top)) return false;
    const S = this.store;
    const n = ai === null ? -1 : S.index(ai, aj);
    const slot = S.edge(n, fa, fb); // (used only where n >= 0)
    const bits = n >= 0 ? (S.ridges.get(slot) ?? 0) : 0;
    if (bits & (1 << d)) return (bits & (256 << d)) !== 0;
    if (!this.spend(GRID.edgeWork)) return null;
    const barred = this.ridge(high, low);
    if (n >= 0) S.ridges.set(slot, bits | (1 << d) | (barred ? 256 << d : 0));
    return barred;
  }
  /** Does a solid's top stand on the straight line between the two, more than a step over `b`'s floor and over `a`'s (the higher)? One that sheds
   *  (`slideTop`: the garden's rails) bars him below `a`'s floor too: nobody hops onto it, whatever tread lies behind. No roof: a solid with room for
   *  the body between `b`'s floor and its underside is passed under, and what lies below it is looked at. */
  private ridge(a: Cell, b: Cell): boolean {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / RIDGE.every);
    const step = b.y + MOVE.stepHeight;
    const g = this.ridgeOut;
    for (let s = 1; s < n; s++) {
      const x = a.x + ((b.x - a.x) * s) / n;
      const z = a.z + ((b.z - a.z) * s) / n;
      let from = a.y + RIDGE.above;
      for (;;) {
        this.phys.groundHeight(x, z, from, g);
        if (!g.solid || g.y <= step || (!g.solid.slideTop && g.y <= a.y + RIDGE.least)) break;
        if (g.solid.box.min.y < b.y + this.height) return true;
        from = Math.min(g.solid.box.min.y, g.y - 0.01); // (always further down, as in `tops`)
      }
    }
    return false;
  }
  private readonly ridgeOut: { y: number; solid: Solid | null } = { y: 0, solid: null };

  /**
   * A walking route from `from` to within one cell of `to` (feet points along cell centres, the first after `from`) —
   * ending on a floor within `goalDy` of `to`'s height (from a slope the first point may be the ground
   * under `from` itself, `restsOnSlope`) — or null (no route inside the budget / window). With `now` (the
   * sim time of the calling step) the query shares that step's sampling budget and returns PENDING when it runs out.
   */
  path(from: Vec3, to: Vec3, goalDy = Infinity, now: number | null = null, avoidExcluded = false): PathResult {
    this.sync();
    this.now = now;
    this.avoid = avoidExcluded;
    try {
      return this.search(from, to, goalDy);
    } finally {
      this.now = null;
    }
  }
  /** A cell, paying for it from the step's budget if it is not sampled yet; null = no budget left. */
  private paidCell(i: number, j: number): Cell | null {
    if (!this.known(i, j) && !this.spend(1, true)) return null;
    return this.cell(i, j);
  }
  /** …one of its two floors, the second paid for like another new cell. */
  private paidFloor(i: number, j: number, f: number): Cell | null {
    const c = this.paidCell(i, j);
    if (!c || !f) return c;
    if (!this.upperKnown(i, j) && !this.spend(1, true)) return null;
    return this.upper(i, j);
  }
  /** Which floor of the cell is nearest to height `y`; null = no budget left. (With one floor nothing is sampled for it.) */
  private floorNear(i: number, j: number, y: number): 0 | 1 | null {
    if (this.floors === 1) return 0;
    const first = this.paidFloor(i, j, 0);
    const second = first && this.paidFloor(i, j, 1);
    if (!first || !second) return null;
    return second.ok && Math.abs(second.y - y) < Math.abs(first.y - y) ? 1 : 0;
  }
  /** Does the cell beside a diagonal step (between heights `lo` and `hi`) hold the body? With two floors it must be a floor of this step, no further
   *  from it than one step can go: the lawn under a deck is no ground beside a step on the deck. null = no budget left. */
  private beside(i: number, j: number, lo: number, hi: number): boolean | null {
    for (let f = 0; f < this.floors; f++) {
      const c = this.paidFloor(i, j, f);
      if (!c) return null;
      if (c.ok && (this.floors === 1 || (c.y >= lo - GRID.stairRise && c.y <= hi + GRID.stairRise))) return true;
    }
    return false;
  }
  /** A cell for its owner to look at, paid for like a search's own (`now`: the step's time); null: none left this step.
   *  `y`: of a cell with two floors the one nearest to this height; without it the first. */
  look(i: number, j: number, now: number, y?: number): Cell | null {
    this.now = now;
    try {
      const f = y === undefined ? 0 : this.floorNear(i, j, y);
      return f === null ? null : this.paidFloor(i, j, f);
    } finally {
      this.now = null;
    }
  }
  /** No cell of the 3 × 3 round the goal is a floor the body stands on within goalDy of the goal's height (sampled;
   *  the search's own cells mostly — at most nine more, which a gentle planner pays for: null = no budget left). */
  private goalUnfit(gi: number, gj: number, to: Vec3, goalDy: number): boolean | null {
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (let f = 0; f < this.floors; f++) {
          const c = this.gentle ? this.paidFloor(gi + di, gj + dj, f) : f ? this.upper(gi + di, gj + dj) : this.cell(gi + di, gj + dj);
          if (!c) return null;
          if (c.ok && Math.abs(c.y - to.y) <= goalDy) return false;
        }
    return true;
  }
  /** The height a search's start counts as when it is asked whether the goal is reached from there: his cell's floor or his feet, the lower. With two
   *  floors a body its own height or more over that floor is on a roof the planner does not know: it has reached nothing. */
  private startY(c: Cell, from: Vec3): number {
    return this.floors === 2 && from.y - c.y >= this.height ? Infinity : Math.min(c.y, from.y);
  }
  /** The ground under his middle, when it is a slope that carries him higher by his footprint's corners; else where his feet are (on a solid, in the air). */
  private underMiddle(at: Vec3): number {
    const t = this.phys.terrainHeight(at.x, at.z);
    if (at.y < t || at.y - t > this.radius * 0.9 * Math.SQRT2 * STEEPEST + 0.05) return at.y;
    const g = this.phys.groundHeight(at.x, at.z, at.y + 0.05);
    return g.solid && g.y > t + 0.05 ? at.y : t;
  }
  /**
   * The ground under his middle, if his feet rest on bare ground that slopes; else null. A body on a slope rests on its uphill edge, up to 0.7 m over
   * the ground under its middle, where every cell's height is measured: from his feet the first step down looked deeper than any body may take.
   * Six ground queries at most (`groundHeight` answers the terrain's height where no solid's top lies higher).
   */
  private restsOnSlope(from: Vec3): number | null {
    if (this.footing || this.radius > SLOPE.widest) return null;
    const { x, y, z } = from;
    const t = this.phys.terrainHeight(x, z);
    if (y - t < SLOPE.least || y - t > SLOPE.most) return null;
    // (steeper than any body walks: the player slides off it, and while he is on it he is on a perch)
    if (this.phys.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) return null;
    const mid = this.phys.groundHeight(x, z, y + 0.05);
    if (mid.solid && mid.y >= y - SLOPE.near) return null;
    let held = false;
    for (const dx of [-SLOPE.corner, SLOPE.corner])
      for (const dz of [-SLOPE.corner, SLOPE.corner]) {
        const g = this.phys.groundHeight(x + dx, z + dz, y + 0.05);
        if (g.y < y - SLOPE.near) continue;
        if (g.solid) return null; // on the rim of a rock or a wall: something built holds him
        held = true;
      }
    return held ? mid.y : null; // (a low stone under his middle is the ground there)
  }
  /** Searches that ran out of their step's budget, kept to resume (same goal cell and goalDy, a start within 3 m) — at
   *  most GRID.openSlots at once; a further request WAITS its turn in a FIFO (answered PENDING, no work done) — never
   *  evicting a search that is making progress. A search or a waiting request nobody asked for in GRID.staleAfter s is
   *  dropped. */
  private opens: Search[] = [];
  private waiting = new Map<string, number>();
  private search(from0: Vec3, to: Vec3, goalDy: number): PathResult {
    const c = GRID.cell;
    const gi = Math.round(to.x / c);
    const gj = Math.round(to.z / c);
    const now = this.now;
    const qkey = `${gi},${gj},${goalDy},${this.avoid ? 1 : 0}`;
    if (now !== null) {
      this.opens = this.opens.filter((o) => now - o.touched <= GRID.staleAfter);
      for (const [k, t] of this.waiting) if (now - t > GRID.staleAfter) this.waiting.delete(k);
    }
    // (with two floors a goal on the other one is another goal, though its cell is the same: the cells round it were judged, and closed, for the first)
    const same = (o: Search) => o.gi === gi && o.gj === gj && o.goalDy === goalDy && o.avoid === this.avoid && (this.floors === 1 || Math.abs(o.toY - to.y) < this.height / 2);
    // (…and a start on the other floor is a start left behind)
    let oi = this.opens.findIndex((o) => same(o) && Math.hypot(o.from.x - from0.x, o.from.z - from0.z) <= 3 && (this.floors === 1 || Math.abs(o.from.y - from0.y) < this.height));
    if (oi < 0 && now !== null) {
      // a new search (an old one for this goal from a start since left behind is replaced): a free slot and its turn
      this.opens = this.opens.filter((o) => !same(o));
      this.waiting.set(qkey, now); // joins the queue's tail (a key already queued keeps its place)
      const first = this.waiting.keys().next().value;
      if (this.opens.length >= GRID.openSlots || first !== qkey) return PENDING;
    }
    const f0 = oi >= 0 ? 0 : this.floorNear(Math.round(from0.x / c), Math.round(from0.z / c), from0.y);
    if (f0 === null) return PENDING; // (its place at the head of the queue is kept)
    // two floors: a goal on none of them (a roof) is refused before the whole country is searched for it. Not where the start itself may be the arrival
    if (oi < 0 && this.floors === 2) {
      const si = Math.round(from0.x / c);
      const sj = Math.round(from0.z / c);
      const there = Math.abs(si - gi) <= 1 && Math.abs(sj - gj) <= 1 && Math.abs(this.startY(f0 ? this.upper(si, sj) : this.cell(si, sj), from0) - to.y) <= goalDy;
      const unfit = there ? false : this.goalUnfit(gi, gj, to, goalDy);
      if (unfit === null) return PENDING; // (its place in the queue is kept here too)
      if (unfit) {
        if (now !== null) this.waiting.delete(qkey);
        this.lastExpanded = 0;
        return null;
      }
    }
    if (oi < 0 && now !== null) this.waiting.delete(qkey);
    const S: Search = oi >= 0 ? this.opens[oi] : { ...newSearch(from0, gi, gj, goalDy, f0, to.y), avoid: this.avoid };
    if (oi >= 0) this.opens.splice(oi, 1);
    oi = -1;
    S.touched = now ?? 0;
    const keep = () => {
      if (now !== null) this.opens = [...this.opens.filter((o) => !same(o)), S];
    };
    const from = S.from;
    const { si, sj, start, gScore, came, pos, closed, heap } = S;
    const lo = { i: 0, j: 0 };
    const hi = { i: 0, j: 0 };
    const window = () => {
      const m = Math.ceil(S.margin / c);
      lo.i = Math.min(si, gi) - m;
      lo.j = Math.min(sj, gj) - m;
      hi.i = Math.max(si, gi) + m;
      hi.j = Math.max(sj, gj) + m;
    };
    window();
    const h = (i: number, j: number) => Math.hypot(i - gi, j - gj);
    const push = (f: number, k: number) => {
      heap.push([f, k]);
      let n = heap.length - 1;
      while (n > 0) {
        const p = (n - 1) >> 1;
        if (heap[p][0] <= heap[n][0]) break;
        [heap[p], heap[n]] = [heap[n], heap[p]];
        n = p;
      }
    };
    const pop = (): [number, number] => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let n = 0;
        for (;;) {
          const l = 2 * n + 1;
          const r = l + 1;
          let s = n;
          if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
          if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
          if (s === n) break;
          [heap[s], heap[n]] = [heap[n], heap[s]];
          n = s;
        }
      }
      return top;
    };
    // out of this step's budget mid-expansion: the node goes back on the heap (its neighbours are re-tried next step:
    // the g comparisons make that idempotent) and the search is kept to resume
    // (a gentle search is interrupted often: its node is kept apart and goes on first, or one just as good would come before it and
    // the route be another than the one found in one go)
    const suspend = (k: number, f: number): PathResult => {
      closed.delete(k);
      if (this.gentle) {
        S.again = [f, k];
        S.expanded--;
      } else push(f, k);
      keep();
      this.lastExpanded = S.expanded;
      return PENDING;
    };
    let found: number | null = null;
    for (;;) {
    while ((heap.length || S.again) && S.expanded < GRID.maxNodes) {
      if (!this.spend(GRID.expandWork)) {
        keep();
        this.lastExpanded = S.expanded;
        return PENDING;
      }
      const [f, k] = S.again ?? pop();
      S.again = null;
      if (closed.has(k)) continue;
      closed.add(k);
      S.expanded++;
      const [i, j] = pos.get(k)!;
      const fl = floorOfKey(k);
      const hk = h(i, j);
      if (hk < S.bestH) {
        S.bestH = hk;
        S.best = k;
      }
      const self = this.paidFloor(i, j, fl);
      if (!self) return suspend(k, f);
      // (the start too must stand within goalDy of the goal's height: a body beside a roof has not reached the player on it)
      // (a gentle search's last leg, or one's asked `backwards`, from this cell to the goal itself, is walked too: a gate shut between the two is no arrival)
      if (Math.abs(i - gi) <= 1 && Math.abs(j - gj) <= 1 && Math.abs((k === start ? this.startY(self, from) : self.y) - to.y) <= goalDy && ((!this.gentle && !this.backwards) || this.passable(self, { ...to, ok: true }, null, 0, 0))) {
        // (that last leg is the first he walks when asked `backwards`: barred, he is not there yet, and the search goes on.
        // From the start it is judged from where his feet are: his cell's floor may be another step of the stair)
        // (one who is neither gentle nor asked `backwards` has arrived beside his goal, as ever: he does not walk this leg)
        const barred = (this.gentle || this.backwards) && this.barredUp(k === start ? { ...from, ok: true } : self, { ...to, ok: true, top: true }, null, 0, 0, 0, 0);
        if (barred === null) return suspend(k, f);
        if (!barred) {
          found = k;
          break;
        }
      }
      // the start stands on its own cell's floor when it is that floor give or take a step (a body a little above its
      // floor — wading, settling — must not probe its first steps from up there, into a bridge deck it stands under)
      const sc = k === start ? self : null;
      // (…and where it is not, he may rest on a slope: then a first step may also be taken from the ground under his middle, where one from his feet is
      // too deep. ALSO, never instead: up the slope his feet's height is what gets him onto the next cell, and no way is lost by this. Asked once a search)
      const onFloor = !!sc && sc.ok && Math.abs(sc.y - from.y) <= MOVE.stepHeight;
      if (sc && !onFloor && S.ground === undefined) S.ground = this.restsOnSlope(from);
      const here = sc ? { x: from.x, z: from.z, y: onFloor ? sc.y : from.y, ok: true } : self;
      const slope = sc && !onFloor && typeof S.ground === 'number' ? { ...here, y: S.ground } : null;
      // …and onto or off a place he only has by his real footing, from the ground under his middle, as every cell's height is measured: on a slope his
      // feet stand well over it
      const low = sc && this.footing ? { ...here, y: this.underMiddle(from), foot: sc.foot } : null;
      for (let di = -1; di <= 1; di++)
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const ni = i + di;
          const nj = j + dj;
          if (ni < lo.i || ni > hi.i || nj < lo.j || nj > hi.j) {
            S.clipped = true; // a way leads out of the window: an exhausted search proves nothing yet
            S.frontier.add(k);
            continue;
          }
          for (let nf = 0; nf < this.floors; nf++) {
            const nk = key(ni, nj) + nf * UPPER;
            if (closed.has(nk)) continue;
            const nc = this.paidFloor(ni, nj, nf);
            if (!nc) return suspend(k, f);
            let at = low && (low.foot || nc.foot) ? low : here;
            const d = dirOf(di, dj);
            const leg = k === start ? null : this.leg;
            if (leg) {
              leg.n = this.store.index(i, j);
              leg.m = this.store.index(ni, nj);
              leg.f = fl;
              leg.g = nf;
              leg.d = d;
            }
            if (!this.step(at, nc, leg)) {
              if (!slope || !this.step(slope, nc)) continue;
              at = slope;
            }
            // an excluded leg is refused on EVERY edge, the start's first move included (apart from the geometry cache)
            if (this.isExcluded(i, j, d)) continue;
            // (its middle too: a slanting leg may cut a corner of that ground)
            if (this.off && (this.off(nc.x, nc.z, nc.y) || this.off((at.x + nc.x) / 2, (at.z + nc.z) / 2, nc.y))) continue;
            if (!this.edgeKnown(k === start ? null : i, j, d, fl, nf) && !this.spend(GRID.edgeWork)) return suspend(k, f);
            if (!this.passable(at, nc, k === start ? null : i, j, d, fl, nf)) {
              if (!slope || at === slope || !this.step(slope, nc) || !this.passable(slope, nc, null, j, d, fl, nf)) continue;
              at = slope;
            }
            // (no second try from the ground under a slope's start: a ridge more than a step over the lower floor bars him from there as well.
            // From the start not from higher than his feet: his cell's floor may be the next step of the stair. Asked forwards, from his feet)
            const barred = this.barredUp(sc && (at.y > from.y || !this.backwards) ? { ...at, y: from.y } : at, nc, k === start ? null : i, j, d, fl, nf);
            if (barred === null) return suspend(k, f);
            if (barred) continue;
            // a diagonal needs both orthogonal neighbours (no corner cutting past a post)
            if (di && dj) {
              const lo = Math.min(at.y, nc.y);
              const hi = Math.max(at.y, nc.y);
              const a1 = this.beside(i + di, j, lo, hi);
              const a2 = this.beside(i, j + dj, lo, hi);
              if (a1 === null || a2 === null) return suspend(k, f);
              if (!a1 || !a2) continue;
            }
            const g = gScore.get(k)! + (di && dj ? Math.SQRT2 : 1) + Math.abs(nc.y - at.y) * 0.5;
            if (g < (gScore.get(nk) ?? Infinity)) {
              gScore.set(nk, g);
              came.set(nk, k);
              if (at === slope) S.under.add(nk);
              else if (k === start) S.under.delete(nk);
              pos.set(nk, [ni, nj]);
              push(g + h(ni, nj), nk);
            }
          }
        }
    }
    // exhausted while ways led out of the window: grow it (up to GRID.maxMargin) and go on from where they left
    if (found === null && !heap.length && S.frontier.size && S.margin < GRID.maxMargin) {
      S.margin = Math.min(GRID.maxMargin, S.margin * 2);
      window();
      for (const k of S.frontier) {
        closed.delete(k);
        const [i, j] = pos.get(k)!;
        push(gScore.get(k)! + h(i, j), k);
      }
      S.frontier.clear();
      S.clipped = false;
      continue;
    }
    break;
    }
    this.lastExpanded = S.expanded;
    const trace = (end: number): Vec3[] => {
      const out: Vec3[] = [];
      let first = start; // (the cell stepped onto from the start)
      for (let k: number | undefined = end; k !== undefined && k !== start; k = came.get(k)) {
        const [i, j] = pos.get(k)!;
        const cl = floorOfKey(k) ? this.upper(i, j) : this.cell(i, j);
        out.push({ x: cl.x, y: cl.y, z: cl.z });
        first = k;
      }
      // (a first step taken from under his middle: that ground is a point of the route, from his feet straight to the first cell is more than one step)
      if (typeof S.ground === 'number' && S.under.has(first)) out.push({ x: from.x, y: S.ground, z: from.z });
      return out.reverse();
    };
    if (found !== null) return [...trace(found), { ...to }];
    // PROVEN none: no cell next to the goal is a floor the body stands on at the goal's height (a perch too small or too
    // high for him — wherever the search went), or every way out of the start was searched inside the window
    // exhausted inside the (fully grown) window: PROVEN none within the search radius
    if (S.expanded < GRID.maxNodes) return null;
    const unfit = this.goalUnfit(gi, gj, to, goalDy);
    if (unfit === null) {
      keep(); // (the search is at its end: the next step comes straight here again)
      return PENDING;
    }
    if (unfit) return null;
    // the expansion cap, or a window that clipped a way: a LIMIT, not a proof — toward the searched cell nearest the goal
    return { partial: S.best === start ? [] : trace(S.best) };
  }
}

/** An A* search's state (kept across steps when the budget runs out). */
interface Search {
  from: Vec3;
  /** The node a gentle search was interrupted in: first in turn when it goes on. */
  again?: [number, number] | null;
  si: number;
  sj: number;
  gi: number;
  gj: number;
  goalDy: number;
  /** The goal's height when it began (with two floors: which of them it is for). */
  toY: number;
  /** Searched honouring the planner's excluded legs. */
  avoid?: boolean;
  start: number;
  /** The ground under his middle, where he rests on a slope (`restsOnSlope`); null: he does not; undefined: not asked. */
  ground?: number | null;
  /** The cells next to the start that are stepped onto from that ground, not from his feet. */
  under: Set<number>;
  gScore: Map<number, number>;
  came: Map<number, number>;
  pos: Map<number, [number, number]>;
  closed: Set<number>;
  heap: [number, number][];
  expanded: number;
  /** the searched cell nearest the goal (the partial route's end) and its heuristic */
  best: number;
  bestH: number;
  /** a neighbour fell outside the window (an exhausted search is then no proof) */
  clipped: boolean;
  /** the window's margin now (m) and the searched cells with a way out of it (re-opened when it grows) */
  margin: number;
  frontier: Set<number>;
  /** when its caller last asked (sim time) */
  touched: number;
}
function newSearch(from: Vec3, gi: number, gj: number, goalDy: number, floor: 0 | 1, toY: number): Search {
  const c = GRID.cell;
  const si = Math.round(from.x / c);
  const sj = Math.round(from.z / c);
  const start = key(si, sj) + floor * UPPER;
  return {
    from: { ...from },
    si,
    sj,
    gi,
    gj,
    goalDy,
    toY,
    start,
    gScore: new Map([[start, 0]]),
    came: new Map(),
    pos: new Map([[start, [si, sj]]]),
    closed: new Set(),
    under: new Set(),
    heap: [[Math.hypot(si - gi, sj - gj), start]],
    expanded: 0,
    best: start,
    bestH: Math.hypot(si - gi, sj - gj),
    clipped: false,
    margin: GRID.margin,
    frontier: new Set(),
    touched: 0,
  };
}

/** A planner for questions that can wait a few steps for their answer (a camp bandit's way up, or home).
 *  `floors` 2: it also knows a deck over ground that can be walked on (a tower's floor, a raised path).
 *  `backwards`: its routes are walked from their end to their start (asked from the player to the enemy himself). */
export function gentlePlanner(phys: PhysicsWorld, radius: number, height: number, maxDrop: number, high = false, floors: 1 | 2 = 1, backwards = false): GroundPlanner {
  const p = new GroundPlanner(phys, radius, height, maxDrop, Infinity, floors === 2 ? GRID.deckTwo : high ? GRID.deckHigh : GRID.deckAbove, false, floors, backwards);
  p.gentle = true;
  return p;
}

/** A body shape with a planner in the game: what a `GroundPlanner` is made with. */
export interface AheadShape {
  readonly radius: number;
  readonly height: number;
  readonly maxDrop: number;
  readonly maxWade: number;
  readonly deck: number;
  readonly floors: 1 | 2;
  /** A gentle planner has it (it takes stairs a plain one does not ask about). */
  readonly gentle: boolean;
}
const shape = (radius: number, height: number, maxDrop: number, deck: number, floors: 1 | 2 = 1, maxWade = Infinity, gentle = true): AheadShape => ({ radius, height, maxDrop, maxWade, deck, floors, gentle });
const NINJA = BODY_SIZE.ninja;
/** What cannot be imported here, for those files import this one: LIEUTENANT.height, BANDIT_AI.maxDrop and the reds' WAY.wade. groundPathAhead.test.ts holds them together. */
const THEIRS = { lieutenant: 1.9, banditDrop: 1.5, redWade: 0.9 } as const;
const STEP_DOWN = Math.max(MOVE.stepHeight, MOVE.snapDown) + 0.05; // (heavy.ts)
/**
 * EVERY SHAPE THE GAME'S ENEMIES PLAN WITH (each `new GroundPlanner(` and `gentlePlanner(` in src/mechanics outside the tests and the test players of bots.ts), for the
 * `shapes` of an `AheadGround`: only those of who fights there. A shape that is missing here, or gets other numbers, is not wrong: its searches work everything out as before.
 * Not among them: the King's second look (`footing`), which has a purse of its own.
 */
export const AHEAD_SHAPES = {
  /** A bandit's way to the player: he near the ground, high over it, and on a deck over ground that can be walked on. */
  banditWay: shape(NINJA.radius, NINJA.height, GRID.maxRise, GRID.deckAbove),
  banditHigh: shape(NINJA.radius, NINJA.height, GRID.maxRise, GRID.deckHigh),
  banditTwo: shape(NINJA.radius, NINJA.height, GRID.maxRise, GRID.deckTwo, 2),
  /** …his way home, by the same three; the first is also the one he follows the player by, and the King's for his men. */
  banditHome: shape(NINJA.radius, NINJA.height, THEIRS.banditDrop, GRID.deckAbove),
  banditHomeHigh: shape(NINJA.radius, NINJA.height, THEIRS.banditDrop, GRID.deckHigh),
  banditHomeTwo: shape(NINJA.radius, NINJA.height, THEIRS.banditDrop, GRID.deckTwo, 2),
  /** The lieutenant: a bandit, taller. (The first is also his `wayUp`.) */
  lieutenantWay: shape(NINJA.radius, THEIRS.lieutenant, GRID.maxRise, GRID.deckAbove),
  lieutenantHigh: shape(NINJA.radius, THEIRS.lieutenant, GRID.maxRise, GRID.deckHigh),
  lieutenantTwo: shape(NINJA.radius, THEIRS.lieutenant, GRID.maxRise, GRID.deckTwo, 2),
  lieutenantHome: shape(NINJA.radius, THEIRS.lieutenant, THEIRS.banditDrop, GRID.deckAbove),
  lieutenantHomeHigh: shape(NINJA.radius, THEIRS.lieutenant, THEIRS.banditDrop, GRID.deckHigh),
  lieutenantHomeTwo: shape(NINJA.radius, THEIRS.lieutenant, THEIRS.banditDrop, GRID.deckTwo, 2),
  king: shape(BANDIT_KING.radius, BANDIT_KING.height, BANDIT_KING.walkMaxDrop, GRID.deckAbove, 1, BANDIT_KING.pursuit.wadeDepth, false),
  berserkerRoute: shape(BERSERKER.radius, BERSERKER.height, BERSERKER_AI.maxDrop, GRID.deckAbove, 1, BERSERKER_AI.wade, false),
  berserkerTwo: shape(BERSERKER.radius, BERSERKER.height, BERSERKER_AI.maxDrop, GRID.deckTwo, 2),
  wanderer: shape(WANDERER.radius, WANDERER.height, WANDERER_AI.maxDrop, GRID.deckAbove, 1, WANDERER_AI.wade, false),
  heavyHigh: shape(HEAVY.radius, HEAVY.height, STEP_DOWN, GRID.deckHigh),
  heavyTwo: shape(HEAVY.radius, HEAVY.height, STEP_DOWN, GRID.deckTwo, 2),
  /** The reds: indoors, and on the way home. */
  redIndoors: shape(NINJA.radius, NINJA.height, GRID.maxRise, GRID.deckTwo, 2, THEIRS.redWade),
  redHome: shape(NINJA.radius, NINJA.height, GRID.maxRise, GRID.deckAbove, 1, THEIRS.redWade),
} as const satisfies Record<string, AheadShape>;

/** A ground to work the planners' answers out for. */
export interface AheadGround {
  /** It is known by this: the same name in the same PhysicsWorld is the same ground, with the boxes and shapes it was first given. */
  readonly name: string;
  readonly boxes: readonly AheadBox[];
  readonly shapes: readonly AheadShape[];
}
interface AheadJob {
  todo: AheadShape[];
  work: { planner: GroundPlanner; ahead: Ahead }[];
  /** The world it was all done in: `dynamicVersion()` and the number of solids; -1: it is not. */
  doneAt: number;
  solids: number;
}
const jobs = new WeakMap<PhysicsWorld, Map<string, AheadJob>>();
const PURSE = { parts: 0, looks: 0 };
/**
 * WORK THE PLANNERS' ANSWERS OUT AHEAD for `ground`, `count` units at most: a new cell or a second floor is 1, six stairs, twelve passage probes (PART). True when all is
 * done; then a call costs next to nothing, until a gate moves: what it touched is dropped, and worked out again by the calls that follow. What is done stays as
 * long as the PhysicsWorld. `now`: the sim time of the calling step; nothing is done in, or right after, a step whose budget the planners have used up. Never the clock: a fight is the
 * same on every machine. `count` Infinity: all of it, now (while loading). Less than 1: nothing.
 * One shape after the other, in the order given: put the one the fight needs first in front. A new one is begun in a call at most (its grid is made then).
 */
export function workAhead(phys: PhysicsWorld, ground: AheadGround, now: number, count: number): boolean {
  let named = jobs.get(phys);
  let job = named?.get(ground.name);
  if (job && job.doneAt === phys.dynamicVersion() && job.solids === phys.level.solids.length) return true;
  const spent = budgets.get(phys);
  // (the battles' runner calls it after the enemies' step, when the time has moved on by one: the budget of either step counts)
  if (spent && Math.abs(now - spent.t) < 0.02 && spent.spent >= GRID.stepWork) return false;
  if (!(count >= 1)) return false;
  if (!named) jobs.set(phys, (named = new Map()));
  if (!job) {
    const byKey = new Map<string, AheadShape>();
    for (const s of ground.shapes) {
      const k = shapeKey(s.radius, s.height, s.maxDrop, s.maxWade, s.deck, false, s.floors);
      byKey.set(k, { ...s, gentle: s.gentle || !!byKey.get(k)?.gentle });
    }
    named.set(ground.name, (job = { todo: [...byKey.values()], work: [], doneAt: -1, solids: 0 }));
  }
  PURSE.parts = count * PART.unit;
  PURSE.looks = count * PART.looks;
  let begun = false;
  for (let k = 0; k < job.todo.length; k++) {
    if (k === job.work.length) {
      if (begun && count !== Infinity) return false;
      begun = true;
      const s = job.todo[k];
      const planner = new GroundPlanner(phys, s.radius, s.height, s.maxDrop, s.maxWade, s.deck, false, s.floors);
      job.work.push({ planner, ahead: planner.holdAhead(ground.boxes, s.gentle) });
    }
    if (!job.work[k].planner.workOn(job.work[k].ahead, PURSE)) return false;
  }
  job.doneAt = phys.dynamicVersion();
  job.solids = phys.level.solids.length;
  return true;
}
/** Bytes held for what was worked out ahead of that ground, all its shapes begun so far (memory report). */
export function aheadBytes(phys: PhysicsWorld, name: string): number {
  let sum = 0;
  for (const w of jobs.get(phys)?.get(name)?.work ?? []) sum += w.ahead.bytes();
  return sum;
}
/**
 * HOW MANY ANSWERS THE SEARCHES OF THIS WORLD WORKED OUT THEMSELVES although their ground was named in `workAhead` for their shape: cells, second floors, stairs and
 * passages, 1 each, from the call that first named it on. 0: all they needed there was ready. (Whoever asks a planner counts: a search, `look`, the King's `warm`.)
 * NOT counted: the work ahead itself; what lies outside the boxes, and a leg with one end outside them; a shape the ground was not named with; what no work ahead can
 * have ready (the legs from the very place a body starts at, the last one to the goal itself, the look for a ridge); an answer the searches have in their store already.
 */
export function aheadMissed(phys: PhysicsWorld): number {
  let sum = 0;
  for (const S of stores.get(phys)?.values() ?? []) sum += S.missed;
  return sum;
}

let warmedUp = false;
/**
 * COLD CODE: the first search of a visit runs four times slower than the next (15.6 ms measured), and it came the moment the player
 * jumped onto something. A few searches in a little world of their own, once, while the game loads. Nothing of the level is
 * touched, no random number drawn, nobody told anything.
 */
export function warmUpSearch(): void {
  if (warmedUp) return;
  warmedUp = true;
  const solids: Solid[] = [];
  for (let k = 0; k < 24; k++) {
    const x = ((k * 7) % 30) - 15;
    const z = ((k * 11) % 30) - 15;
    solids.push({ id: k + 1, box: box3(x, -1, z, x + 2, 0.4 + (k % 4) * 0.5, z + 1.5), material: 'wood' });
  }
  const level = { terrain: terrainFromFn(-30, -30, 1.5, 41, 41, (x, z) => 0.5 * Math.sin(x * 0.4) * Math.sin(z * 0.3)), solids, zones: [], rivers: [] } as unknown as Level;
  for (let n = 0; n < 4; n++) {
    const phys = new PhysicsWorld(level);
    for (const drop of [GRID.maxRise, 1.5]) gentlePlanner(phys, 0.45, 1.75, drop).path({ x: -18, y: 0, z: -18 }, { x: 18, y: 0, z: 18 }, 1);
  }
}
