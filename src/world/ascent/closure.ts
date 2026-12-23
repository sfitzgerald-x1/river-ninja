// THE REACH CLOSURE (stage 1.1b, plan §11.2a): every surface the real motor can stand on, from an arena's floor and its
// approach, relaying through every surface reached. A surface is reached from a stood one when it is ≤ REACH.up higher
// and within the motor's measured air reach (MOTOR_REACH.air: run-up, rise, solid / terrain) along an arc that clears everything in
// between (no obstacle top on the straight x/z line above the stood surface + REACH.up), or round the end of ONE wall that
// stands in that line, the way round counted at its whole length (`wayRound`). Deep-water HAZARD cells are
// no way on (the player is returned); calm water is swum / run on. Checks (ascent/validate.ts): nothing beyond the HARD
// line (the way on past the seal) is ever reached with the seals closed, and every reached top on or near the arena pad
// is cover (≤ 0.6 m), a boss-usable deck (≤ 4.5 m) or a soft perimeter wall top (≤ 4 m).
import { CROUCH_HEIGHT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import type { Level, Solid } from '../../core/contract';
import { box3, boxesOverlap, type Box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { AIR_REACH_MAX, airReach, airReachContain } from '../airReach';
import { flatHops, realEarthRise, realReach } from '../realHops';
import { WALL_RUN_MEASURED as WR } from '../wallReach';
import { ASCENT, type AscentLayout } from './layout';

/** The motor's reach (cut 1A-2b, the movement coder's measured air table — src/world/airReach.ts mirrors shared
 *  MOTOR_REACH.air):
 *  - an AIR edge (a jump onto a surface ≤ 4 m up, or any drop): ≤ airReach(runUp, rise, onto, 'max') × 1.05, where
 *    runUp is the straight walkable ground behind the launch along the launch direction and onto = 'solid' for a
 *    solid's top (ledge grab counts), 'terrain' otherwise; onto terrain more than 4 m up: never;
 *  - higher onto a SOLID's edge (the vertical budget): ≤ grab 5.98 m up within the rise-4 air reach; over that, up to the 6.70 m he
 *    can grab, from a run-up as far as he lands 5.5 m up (`highGrab`: the lead; the measured rows above it are under-searched), or a
 *    kick ladder from ≤ 4 m (beside the face); nothing higher;
 *  - no hazard cap (air does not care what is below); thin stems (under 1.2 m BOTH ways, or round and under 1.2 m across) are only landed
 *    on (≤ 4 m up). The edge of a long wall is grabbed however thin the wall is (from the ground he tops one of 5.98 m: `wallTopped`). */
export const REACH = { up: 6.7, upPhase: 6.7, airRise: 4, grab: 5.98, wallAcross: 4, stem: 1.2, slack: 1.05, runMin: 0.5 } as const;

/** THE MARGIN on a measured hop (the lead): × the slack without Phase; WITH Phase the distance + 4.5 m, because movement's two searches
 *  differed by as much. It stays until two searches running agree within 1 m at every height. A way found only inside that extra margin
 *  is a candidate for the real player, not a finding. */
export const PHASE_MARGIN = 4.5;
/** … and without Phase onto a BUILT EDGE at his own height or lower at least the distance + 2.5 m: two long searches differed by that much (the lead, a7995d7e) */
export const EDGE_MARGIN = 2.5;
export function realLimit(rise: number, onto: 'solid' | 'terrain', phase: boolean): number {
  const d = realReach(rise, onto, phase);
  if (d <= 0) return 0;
  if (phase) return d + PHASE_MARGIN;
  // (a drop onto bare earth goes by the built-edge rows: their margin. A row for a RAISED edge carries its own: `realReach` adds 2 m where it was searched once)
  return Math.max(d * REACH.slack, (onto === 'solid' ? rise <= 0 : rise < 0) ? d + EDGE_MARGIN : 0);
}
/** `realLimit` (over src/world/realHops.ts, whose rules these are) as steps, built once: the search asks it hundreds of millions of times.
 *  Per landing and Phase: [rise, the limit from that rise up to the next one], lowest first — between two measured heights the
 *  LOWER landing's longer distance (the lead: the model is an upper bound on the player). Over the last one: nothing on bare earth. */
const REAL_STEPS = (() => {
  const rises = [...new Set([...flatHops().map((h) => h.rise), 0, REACH.airRise, realEarthRise()])].sort((a, b) => a - b);
  const of = (onto: 'solid' | 'terrain', phase: boolean) => rises.map((r) => [r, realLimit(r, onto, phase)] as const); // (a 0 is a step too: no flight from there up)
  return { solid: [of('solid', false), of('solid', true)], terrain: [of('terrain', false), of('terrain', true)] };
})();
/** How far he crosses to an edge over `REACH.grab`: the +5.5 m row's distance; without Phase 18.5 m, long searched, and movement's 3 m (his farthest flight at
 *  that height was 20.9 m, with no edge caught). */
const HIGH = [Math.max(21.5, realLimit(5.5, 'solid', false)), realLimit(5.5, 'solid', true)];
/** A CLIMB FROM THE FOOT (the lead): from ground that runs up to a face of bare earth he gets on top of any face up to 5.30 m (`realEarthRise`: 5.05 m at 85°
 *  measured, never from 5.1 m up, and 5 %), whatever the rows for a flight across a gap say. `EARTH_FOOT`: as wide as a face that high
 *  is where it is just too steep to walk (50°), edge to edge. */
export const EARTH_FOOT = 4.6;
export const highGrab = (run: number, phase: boolean): number => (run >= REACH.runMin ? HIGH[phase ? 1 : 0] : 0);
function realSteps(rise: number, onto: 'solid' | 'terrain', phase: boolean): number {
  const T = REAL_STEPS[onto][phase ? 1 : 0];
  if (!T.length || (onto === 'terrain' && rise > T[T.length - 1][0] + 1e-9)) return 0;
  let d = T[0][1];
  for (const [h, q] of T) if (h <= rise + 1e-9) d = q; else break;
  return d;
}

/** The closure's across-distance for an air edge (m): MOTOR_REACH.air 'max' × 1.05. `run` ≥ 0.5 m counts as the full
 *  run-up (the table's rows from 2 m on differ by ≤ 0.1 m; the 14 m row is the largest). */
export function airAcross(run: number, rise: number, onto: 'solid' | 'terrain', phase = false): number {
  const ru = run >= REACH.runMin ? 14 : 0;
  const r = Math.min(rise, REACH.airRise);
  // the shared table × the slack, or (ruling (a)) the fixture's NEVER distance where it is larger — and WITH PHASE the
  // shared Phase rows: `airReachContain` (src/world/airReach.ts)
  // … and NEVER LESS THAN THE REAL PLAYER HAS DONE from a run-up, × the slack (src/world/realHops.ts: every measured hop, a single
  // success too, for one is a way past; its own rise, uncapped, for bare earth)
  const real = ru ? realSteps(onto === 'terrain' ? rise : r, onto, phase) : 0;
  if (!phase) return Math.max(airReach(ru, r, onto, 'max') * REACH.slack, airReachContain(ru, r, onto, false), real);
  return Math.max(Math.max(airReach(ru, r, onto, 'max'), airReachContain(ru, r, onto, true)) * REACH.slack, real);
}

/** The search radius (m): the longest air edge the domain's drops allow (to 12 m down, or to the deepest hop on file); with Phase its own. */
const DEEPEST = Math.min(-12, ...flatHops().map((h) => h.rise));
/** (the limits are edge to edge, the search compares cell centres, about 1 m further apart: without this the last metre of the longest
 *  hops is never tried — the Arena Audit; realHops.test.ts holds it) */
const CENTRES = 1.5;
const SEARCH = airAcross(14, DEEPEST, 'solid') + CENTRES;
const SEARCH_PHASE = airAcross(14, DEEPEST, 'solid', true) + CENTRES;

/** WHERE THE PLAYER HAS PHASE (the shared table's rule): from the Hollow Ronin's bell (fort 3's `shrine`: ringing it
 *  unlocks Phase) on both layouts — on today's layout z 144.5, inside his fort; without a bell, his fort's north edge. The
 *  z past which a launch uses the Phase rows (Infinity: no fort 3, or `CLOSURE_OPTS.phase` 'never'). */
export function phaseZ(level: Level): number {
  if (CLOSURE_OPTS.phase === 'never') return Infinity;
  if (CLOSURE_OPTS.phase === 'always') return -Infinity;
  const f = level.forts.find((q) => q.id === 3);
  if (!f) return Infinity;
  return f.shrine ? f.shrine.z : f.bounds.max.z;
}
export { AIR_REACH_MAX };
const C = 1; // cell size (m)

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
export interface CNode {
  x: number;
  z: number;
  y: number;
  solid: Solid | null;
}
export interface Closure {
  /** Launches north of this z use the Phase rows (`phaseZ`). */
  phaseZ: number;
  nodes: CNode[];
  reached: Uint8Array;
  /** 1 where he touches a slide-off top in flight and may go on from it (`slideTops` 'touch'); he never stands there: such a node is never `reached`. */
  touched: Uint8Array;
  /** 1 where the node is such a top (mode 'touch' only): no standing place, no step of a walk, no landing. */
  cap: Uint8Array;
  /** For each reached node, the node it was reached from (−1 for a start); for a touched one, the node it was FIRST touched from. */
  parent: Int32Array;
  /** For each node reached by a WALL-RUN bridge from its parent: 1 + the run line's index (0 = not). */
  wall: Int32Array;
  /** The runnable face lines (merged coplanar box faces ≥ the table's face width; plan coordinates). */
  runLines: { axis: 'x' | 'z'; n: 1 | -1; p: number; a0: number; a1: number; top: number; ids: number[] }[];
  /** The relay chain that reached node i (start first): "(x, y, z) tag" strings. */
  chain(i: number): string[];
  /** The same way, whole, as nodes: from its start to node i. */
  route(i: number): CNode[];
  /** DIAGNOSTIC: the places the search's own tree first leaves the `near` side from. Each landing is credited to the one place
   *  that was found to reach it first, so this list depends on the order of discovery: other places with a hop to the same
   *  landing are not in it. For all of them: `hopsOver`. */
  takeOffs(near: (n: CNode) => boolean): CNode[];
  /** The reached places — and the touched slide-off tops, with what is left of the flight there — on the `near` side with a legal hop — by
   *  air, or off a wall run, straight or round the end of one wall — to a place (or such a top) that is not on it (by index, ascending), read off the FINISHED search: each reached place is judged for itself, however it was reached (also by
   *  crossing and coming back) and whatever else reaches the same landing. It is as complete as the reached set it reads: with
   *  `exact` that set does not depend on the order of discovery either; without, a wall run may have been skipped. */
  hopsOver(near: (n: CNode) => boolean): number[];
  /** Reached nodes within a rect (x/z). */
  reachedIn(r: Rect): CNode[];
  /** Nodes (reached or not) within r m of (x, z), by index. */
  near(x: number, z: number, r: number): number[];
  /** The nodes a WALK reaches from the nodes nearest `from` (steps ≤ 1.5 m apart, ≤ 0.45 m up or 1.2 m down): the far
   *  side of a line (the way on), by index. */
  walkFrom(from: { x: number; z: number; y: number }[]): number[];
  /** The run-up (m, to 2) at node i for a launch toward (dx, dz): direction-free — the longest in any direction. */
  runUpAt(i: number, dx: number, dz: number): number;
  /** The arc from node i to node j clears every obstacle ON THE STRAIGHT LINE (the closure's own test). A way round a wall's end is not in it: its
   *  length would have to be known too (`hopsOver` and `reached` have it). */
  arcClear(i: number, j: number): boolean;
}

/** A BOUNCE OFF AN ENEMY: how much higher his jump rises near one (m). The edge he can grab stays 6.70 m over his last ground. */
export const ENEMY_RISE = (e: { kind?: string; class?: string; boss?: string }): number => (e.boss || e.kind === 'shogun' ? 0.6 : e.class === 'heavy' ? 0.5 : 0.9);
export const ENEMY_FOLLOWS = 30, ARCHER_HOLDS = 3;
const lifted = (dy: number, near: number): number => (dy > 0 ? Math.max(0, dy - near) : dy);
/** The air edge's slack for a launch from S toward a landing T (m; ≤ 0 = within the motor's reach): horizontal
 *  (distance minus the air reach for S's run-up, the rise and T's surface) and rise (the rise minus what the kit gains
 *  onto T: 4 m onto terrain, 6.61 m onto a solid). A crossing needs both ≤ 0. */
export function edgeSlack(cl: Closure, si: number, ti: number): { h: number; rise: number } {
  const S = cl.nodes[si];
  const T = cl.nodes[ti];
  const d = gapEdge(S, T);
  const rise = T.y - S.y;
  const onto = T.solid ? 'solid' : 'terrain';
  const ph = S.z > cl.phaseZ;
  const budget = T.solid ? (ph ? REACH.upPhase : REACH.up) : Math.max(REACH.airRise, realEarthRise());
  const run = cl.runUpAt(si, (T.x - S.x) / (d || 1), (T.z - S.z) / (d || 1));
  const across = rise > REACH.airRise && T.solid ? Math.max(rise <= REACH.grab ? airAcross(run, REACH.airRise, 'solid', ph) : highGrab(run, ph), REACH.wallAcross) : airAcross(run, rise, onto, ph);
  return { h: d - across, rise: rise - budget };
}

/** The air gap from S to T measured EDGE TO EDGE (the Opus containment review, S2): from the launch cell's far edge (S − 0.5 m
 *  toward T) to a solid T's nearest box point, or to a terrain T's cell's near edge (T − 0.5 m) — never centre to centre,
 *  which understated reach by up to ≈ 1.4 m on a diagonal. */
export function gapEdge(S: { x: number; z: number }, T: { x: number; z: number; solid: Solid | null }): number {
  if (T.solid) {
    const b = T.solid.box;
    const tx = Math.max(b.min.x, Math.min(b.max.x, S.x));
    const tz = Math.max(b.min.z, Math.min(b.max.z, S.z));
    return Math.max(0, Math.hypot(tx - S.x, tz - S.z) - 0.5);
  }
  return Math.max(0, Math.hypot(T.x - S.x, T.z - S.z) - 1);
}

/** The last part of a way round a wall: from the point S in the air to T's edge, T's side measured as in `gapEdge`. (`gapEdge` also takes off the
 *  half metre of the launch cell; whoever adds up a way does that once, for the whole of it.) */
const lastPart = (S: { x: number; z: number }, T: CNode): number => {
  if (!T.solid) return Math.max(0, Math.hypot(T.x - S.x, T.z - S.z) - 0.5);
  const { min, max } = T.solid.box;
  return Math.hypot(Math.max(min.x - S.x, 0, S.x - max.x), Math.max(min.z - S.z, 0, S.z - max.z));
};

/** WHAT A FLIGHT MEETS OF A SOLID: its box, and of a round piece the square that fits inside its circle (the lead, 02aa458b). The
 *  physics collides with the circle INSCRIBED in the stated box (`core/physics.ts`); tested against the box itself, a round post stated as a
 *  long block shut an opening he fits through (the palace's gate 1). The square is never larger than what he meets: it can only find too much. */
const SQUARE = new WeakMap<Solid, Box3>();
export function flightBox(s: Solid): Box3 {
  if (s.shape !== 'cylinder') return s.box;
  let q = SQUARE.get(s);
  if (!q) {
    const { min, max } = s.box, h = Math.min(max.x - min.x, max.z - min.z) / 2 / Math.SQRT2, cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2;
    SQUARE.set(s, (q = box3(cx - h, min.y, cz - h, cx + h, max.y, cz + h)));
  }
  return q;
}
/** does it stand in a flight's way at (x, z)? */
const inFlight = (s: Solid, x: number, z: number): boolean => { const { min, max } = flightBox(s); return x >= min.x && x <= max.x && z >= min.z && z <= max.z; };

/**
 * The closure over `dom` from the surfaces nearest each start (x, z, y), with `extra` boxes (closed seals / gates) as
 * solids.
 */
/** Model switches. `trunkTopsStandable`: count tree trunk tops (1.8 m stumps) as standing places — the worst case,
 *  kept as a regression until the motor's no-stand 'trunk' pick is on main. */
/** `crouch` (Sol's #451 re-reads): THE BODY'S HEIGHTS, one rule for the whole closure — wherever the body is ON THE GROUND
 *  (a ground or top node, a walk, a hazard test) it may be CROUCHED, CROUCH_HEIGHT (1.05 m) tall; wherever it is in the AIR (a
 *  flight's ceilings and its free band) it stands, 1.7 m; a run-up or a wall run is a standing action (1.6 m, the parent's,
 *  0.1 m generous: it never under-reaches). Off: the parent's heights everywhere (the first three stretches' pin). */
/** `slideTops`: WHAT A TOP THAT SHEDS HIM (`Solid.slideTop`) IS TO THE SEARCH. 'touch', the search's own answer: he never stands on it and it gives
 *  no air move back, but he may touch it in flight and go on with what he has not spent: all he flies from the ground he took off from to the next
 *  ground, over however many such tops, must fit into ONE flight the search allows from that take-off, in distance and in height (after a wall run: from
 *  where he left the wall). 'stand', the upper
 *  bound: a standing place like any other (the game does not allow it; but on a top too narrow for a run-up he would stop there and go on from
 *  standing, where 'touch' lets him keep the run-up he came with). 'none', the lower: no place at all (too strict: it leaves out the
 *  touch-and-go flights). */
export const CLOSURE_OPTS: { trunkTopsStandable: boolean; slideTops: 'stand' | 'none' | 'touch'; phase: 'auto' | 'never' | 'always'; crouch: boolean; enemies: boolean } = { trunkTopsStandable: false, slideTops: 'touch', phase: 'auto', enemies: false, crouch: true };
/** the body's height ON THE GROUND (m over the feet): crouched, or the parent's standing allowance with `crouch` off */
const groundBody = (standing: number) => (CLOSURE_OPTS.crouch ? CROUCH_HEIGHT : standing);
/** `mode.exact` (the order check): only launches that are truly the same share one wall run. Without it launches within 0.5 m of
 *  height and 1 m along the face share the first one's run (fast, and what the reach pins were taken with), so whether a place at
 *  the very end of a run's reach is found can depend on which launch came first (Sol on #481 @ d74a6d65). */
export function reachClosure(level: Level, dom: Rect, starts: { x: number; z: number; y: number }[], extra: Box3[] = [], mode: { exact?: boolean } = {}): Closure {
  const solids: Solid[] = [...level.solids, ...extra.map((b, i) => ({ id: 96000 + i, box: b, material: 'wood' as const, tag: 'door', slideTop: true }))];
  const phys = new PhysicsWorld({ ...level, solids });
  const nx = Math.ceil((dom.x1 - dom.x0) / C);
  const nz = Math.ceil((dom.z1 - dom.z0) / C);
  const hazards = level.zones.filter((z) => z.kind === 'deepWater' || z.kind === 'killVolume');
  const nodes: CNode[] = [];
  const cell: number[][] = Array.from({ length: nx * nz }, () => []);
  // the solids over each cell (an arc must pass above every solid on its line except the take-off and landing ones)
  const cellSolids: Solid[][] = Array.from({ length: nx * nz }, () => []);
  const idx = (x: number, z: number) => {
    const c = Math.floor((x - dom.x0) / C);
    const r = Math.floor((z - dom.z0) / C);
    return c < 0 || r < 0 || c >= nx || r >= nz ? -1 : r * nx + c;
  };
  /** a top he only touches in flight (mode 'touch'): a CAP */
  const sheds = (n: CNode): boolean => CLOSURE_OPTS.slideTops === 'touch' && !!n.solid?.slideTop;
  const add = (n: CNode) => {
    const k = idx(n.x, n.z);
    if (k < 0) return;
    // (a cap never takes the room of a place he can stand on: found first, it would hide it, and 'touch' would reach less than 'none')
    if (cell[k].some((i) => Math.abs(nodes[i].y - n.y) < 0.1 && (sheds(n) || !sheds(nodes[i])))) return;
    cell[k].push(nodes.length);
    nodes.push(n);
  };
  const hb = groundBody(1.6); // (a hazard touches the body where it stands: crouched it is 1.05 m tall)
  const inHazard = (x: number, z: number, y: number) => hazards.some((h) => boxesOverlap(h.box, box3(x - 0.3, y - 0.05, z - 0.3, x + 0.3, y + hb, z + 0.3)));
  for (let r = 0; r < nz; r++)
    for (let c = 0; c < nx; c++) {
      const x = dom.x0 + (c + 0.5) * C;
      const z = dom.z0 + (r + 0.5) * C;
      cellSolids[r * nx + c] = phys.querySolids(box3(x - C / 2, -1e4, z - C / 2, x + C / 2, 1e4, z + C / 2));
      // the MOTOR's ground test (physics: grounded where the terrain's normal is within MAX_WALK_SLOPE_DEG), sampled at
      // the cell's centre and four points ± 0.35 m: a body finds footing anywhere in the cell where the ground is
      // walkable, so the cell's node stands at the highest walkable sample (a cell-centre slope alone understated it)
      let best: { x: number; z: number; y: number } | null = null;
      for (const [dx, dz] of [[0, 0], [0.35, 0.35], [-0.35, 0.35], [0.35, -0.35], [-0.35, -0.35]]) {
        const sx = x + dx;
        const sz = z + dz;
        if (phys.terrain.slopeDeg(sx, sz) > MAX_WALK_SLOPE_DEG) continue;
        // (the body's feet rest on the HIGHEST ground under its footprint — the motor's rule — not the sample's own)
        let t = -Infinity;
        for (const [ex, ez] of [[0, 0], [0.35, 0.35], [-0.35, 0.35], [0.35, -0.35], [-0.35, -0.35]]) t = Math.max(t, phys.terrain.height(sx + ex, sz + ez));
        const w = phys.waterAt(sx, sz);
        const y = w && w.surfaceY > t ? w.surfaceY : t;
        if (!best || y > best.y) best = { x: sx, z: sz, y };
      }
      // (the body's box clears the slope by the step height: on a 49° face its uphill corner is ~0.3 m into the ground)
      // (the node stands where the body was found to fit: the cell's centre if it fits there too, else the sample — a cell
      // half under a ward strip had its node at the centre, inside the strip)
      // (Sol: a ground node exists wherever the CROUCHED body fits — 1.05 m; the parent asked 1.95 m, and threw away a reachable
      // floor under a 1.65 m roof before any crossing was tested)
      const fits = (px: number, pz: number, py: number) => phys.isFree(box3(px - 0.25, py + 0.4, pz - 0.25, px + 0.25, py + groundBody(1.95), pz + 0.25));
      if (best && !inHazard(best.x, best.z, best.y) && fits(best.x, best.z, best.y)) add(fits(x, z, best.y) ? { x, z, y: best.y, solid: null } : { x: best.x, z: best.z, y: best.y, solid: null });;
    }
  // every standable solid top: nodes over the cells it covers and at its centre
  for (const s of phys.querySolids(box3(dom.x0, -1e4, dom.z0, dom.x1, 1e4, dom.z1))) {
    if (s.tag === 'trunk' && !CLOSURE_OPTS.trunkTopsStandable) continue; // a tree's top is no standing place (the motor's 'trunk' stem)
    const w = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z);
    if (w < 0.12) continue;
    if ((s as Solid & { slideTop?: boolean }).slideTop && CLOSURE_OPTS.slideTops === 'none') continue; // (he slides off it: no place to take off from)
    const y = s.box.max.y;
    const pts: [number, number][] = [[(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2]];
    for (let x = Math.ceil(s.box.min.x - 0.5) + 0.5; x < s.box.max.x; x += C) for (let z = Math.ceil(s.box.min.z - 0.5) + 0.5; z < s.box.max.z; z += C) pts.push([x, z]);
    for (const [x, z] of pts) {
      const hw = Math.min(0.2, w / 2 - 1e-3);
      if (!phys.isFree(box3(x - hw, y + 0.02, z - hw, x + hw, y + groundBody(1.6), z + hw))) continue; // (a top a crouched body fits on)
      if (inHazard(x, z, y)) continue;
      add({ x, z, y, solid: s });
    }
  }
  const cap = Uint8Array.from(nodes, (n) => (sheds(n) ? 1 : 0));
  /** of the places in cell k he can STAND on, the one nearest height y (−1: none; never a cap) */
  const standAt = (k: number, y: number): number => cell[k].reduce((b, j) => (!cap[j] && (b < 0 || Math.abs(nodes[j].y - y) < Math.abs(nodes[b].y - y)) ? j : b), -1);
  // (`CLOSURE_OPTS.enemies`: on for a verdict (the order check), off for the reach counts)
  // THE GROUND EACH ENEMY CAN FOLLOW HIM TO: on foot from its post and its patrol's points (a step up 0.45 m, down 1.2; a shut bar stops it), within
  // its guard box or its ambush's leash where it has one, else within ENEMY_FOLLOWS of where it stands
  const nearEnemy = new Float32Array(nodes.length);
  for (const e of CLOSURE_OPTS.enemies ? (level.spawns?.enemies ?? []) : []) {
    const up = ENEMY_RISE(e), home = (e as { guardBox?: Box3 }).guardBox ?? e.ambush?.leash, far = e.class === 'archer' ? ARCHER_HOLDS : ENEMY_FOLLOWS;
    const followed = new Set<number>(), q: number[] = [], posts = [e.pos, ...(e.patrol ?? [])];
    const inside = (n: CNode) => (home ? n.x >= home.min.x && n.x <= home.max.x && n.z >= home.min.z && n.z <= home.max.z : posts.some((v) => Math.hypot(v.x - n.x, v.z - n.z) <= far));
    for (const v of posts) {
      const k = idx(v.x, v.z);
      const i = k < 0 ? -1 : standAt(k, v.y);
      if (i < 0) continue;
      if (!followed.has(i)) followed.add(i), q.push(i);
    }
    while (q.length) {
      const u = nodes[q.pop()!], cu = Math.floor((u.x - dom.x0) / C), ru = Math.floor((u.z - dom.z0) / C);
      for (let rr = Math.max(0, ru - 1); rr <= Math.min(nz - 1, ru + 1); rr++) for (let cc = Math.max(0, cu - 1); cc <= Math.min(nx - 1, cu + 1); cc++) for (const j of cell[rr * nx + cc]) {
        const dy = nodes[j].y - u.y;
        if (cap[j] || followed.has(j) || dy > 0.45 || dy < -1.2 || !inside(nodes[j])) continue;
        followed.add(j);
        q.push(j);
      }
    }
    for (const i of followed) if (up > nearEnemy[i]) nearEnemy[i] = up;
  }
  const reached = new Uint8Array(nodes.length);
  /** WHAT A CAP REMEMBERS OF A FLIGHT THAT TOUCHED IT: the length flown since the take-off (edge to edge), and the take-off's height, run-up (0 or
   *  `REACH.runMin`: the limits ask no more), Phase and near enemy. `flown`: he has been flown on from it already, in straight lines; `bent`: round
   *  walls too. After a wall run the flight counts from where he left the wall, `y0` is his feet's height there, and `offWall` says how he left it:
   *  1 off the run's end, 2 by a kick, 3 either (labels merged), 0 a flight from the ground. */
  interface Label { d: number; y0: number; run: number; ph: boolean; foe: number; offWall: number; flown: boolean; bent: boolean }
  /** for each cap its labels, none as good as another in every field (undefined: never touched) */
  const spent: (Label[] | undefined)[] = new Array(nodes.length);
  const anyCap = cap.includes(1);
  const parent = new Int32Array(nodes.length).fill(-1);
  const queue: number[] = [];
  /** (caps wait until no ground is left to search from, the first one first: by then most of a cap's labels are there, and it is searched from fewer times) */
  const capQueue: number[] = [];
  for (const st of starts) {
    const k = idx(st.x, st.z);
    const i = k < 0 ? -1 : standAt(k, st.y); // (no start on a cap)
    if (i < 0) continue;
    if (!reached[i]) {
      reached[i] = 1;
      queue.push(i);
    }
  }
  const R0 = Math.ceil(SEARCH / C);
  const RP = Math.ceil(SEARCH_PHASE / C);
  const pz = phaseZ(level);
  /** A WALL AS HIGH AS THE JUMP, tested EXACTLY along the hop's line (the palace owner, 2026-12-22: the samples below stand 0.25 m apart, and a line clipping
   *  the corner where two walls meet passed between two of them: 0.04 to 0.16 m inside). From under both ends' feet to over his highest: every
   *  cell the line touches, those it only clips at a corner too. HIS WIDTH: two such walls less than 0.66 m apart (he is 0.7 wide) are one wall, the
   *  gap between them filled, however he steers; a gap he fits through stays open, wherever in it the line runs. */
  const NARROW = 0.66;
  /** the filled gap, and the two walls it lies between */
  interface Shut { box: Box3; of: [Box3, Box3] }
  const gapsOf: (Shut[] | undefined)[] = new Array(nx * nz);
  const tooNarrow = (c: number, r: number): Shut[] => {
    const k = r * nx + c, had = gapsOf[k];
    if (had) return had;
    const near = new Set<Solid>(), out: Shut[] = [], x0 = dom.x0 + c * C, z0 = dom.z0 + r * C;
    for (let rr = Math.max(0, r - 1); rr <= Math.min(nz - 1, r + 1); rr++) for (let cc = Math.max(0, c - 1); cc <= Math.min(nx - 1, c + 1); cc++) for (const s of cellSolids[rr * nx + cc]) if (flightBox(s).max.y - flightBox(s).min.y > 1.5) near.add(s);
    const all = [...near];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = flightBox(all[i]), b = flightBox(all[j]);
      const gx = Math.max(a.min.x, b.min.x) - Math.min(a.max.x, b.max.x), gz = Math.max(a.min.z, b.min.z) - Math.min(a.max.z, b.max.z);
      if (Math.hypot(Math.max(0, gx), Math.max(0, gz)) >= NARROW) continue;
      const y0 = Math.max(a.min.y, b.min.y), y1 = Math.min(a.max.y, b.max.y);
      if (y1 - y0 < 1.5) continue;
      // (between them: the gap on an axis they stand apart on, the stretch they share on the other)
      const X = [Math.min(Math.max(a.min.x, b.min.x), Math.min(a.max.x, b.max.x)), Math.max(Math.max(a.min.x, b.min.x), Math.min(a.max.x, b.max.x))];
      const Z = [Math.min(Math.max(a.min.z, b.min.z), Math.min(a.max.z, b.max.z)), Math.max(Math.max(a.min.z, b.min.z), Math.min(a.max.z, b.max.z))];
      if (X[1] < x0 - 0.05 || X[0] > x0 + C + 0.05 || Z[1] < z0 - 0.05 || Z[0] > z0 + C + 0.05) continue;
      out.push({ box: box3(X[0], y0, Z[0], X[1], y1, Z[1]), of: [a, b] });
    }
    return (gapsOf[k] = out);
  };
  /** (a cell outside the searched domain: a wall run may end there, and its walls stand all the same) */
  const outside: Map<string, Solid[]> = new Map();
  const solidsAt = (c: number, r: number): Solid[] => {
    if (c >= 0 && r >= 0 && c < nx && r < nz) return cellSolids[r * nx + c];
    const key = `${c},${r}`, had = outside.get(key), x = dom.x0 + (c + 0.5) * C, z = dom.z0 + (r + 0.5) * C;
    if (had) return had;
    const q = phys.querySolids(box3(x - C / 2, -1e4, z - C / 2, x + C / 2, 1e4, z + C / 2));
    outside.set(key, q);
    return q;
  };
  /** (with `found` it does not stop at the first wall: it puts every wall in the line there, for a closed gap the two walls beside it) */
  const wallBetween = (u: CNode, v: CNode, top: number, found?: Set<Box3>): boolean => {
    const low = Math.min(u.y, v.y) + 0.5, dx = v.x - u.x, dz = v.z - u.z, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.25));
    let pc = NaN, pr = NaN;
    // (a wall whose foot is HIGHER than the take-off, on ground that rises to it: it is closed below as well when less than a crouched body's height
    //  is left between its foot and the ground there, or what stands on that ground)
    const standsOn = (foot: number, k: Solid[], t0: number, t1: number): boolean => {
      let least = Infinity;
      for (const t of [t0, (t0 + t1) / 2, t1]) {
        const x = u.x + dx * t, z = u.z + dz * t;
        let g = phys.terrain.height(x, z);
        const here = k.filter((w) => x >= flightBox(w).min.x - 0.02 && x <= flightBox(w).max.x + 0.02 && z >= flightBox(w).min.z - 0.02 && z <= flightBox(w).max.z + 0.02).sort((a, b) => a.box.min.y - b.box.min.y);
        for (const w of here) if (flightBox(w).min.y < g + 1 && flightBox(w).max.y > g) g = flightBox(w).max.y;
        least = Math.min(least, g);
      }
      return foot < least + 1;
    };
    const inLine = (q: Box3, k0: Solid[]): boolean => {
      if (q.max.y <= top) return false;
      const E = 0.02;
      let t0 = 0, t1 = 1;
      for (const [p, d, lo, hi] of [[u.x, dx, q.min.x - E, q.max.x + E], [u.z, dz, q.min.z - E, q.max.z + E]] as const) {
        if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) t1 = -1; continue; }
        const a = (lo - p) / d, e = (hi - p) / d;
        t0 = Math.max(t0, Math.min(a, e));
        t1 = Math.min(t1, Math.max(a, e));
      }
      // (an end that itself stands within the skin of a wall is at its face, not in it)
      return t0 <= t1 && t1 > 1e-3 && t0 < 1 - 1e-3 && (q.min.y < low || standsOn(q.min.y, k0, t0, t1));
    };
    const hits = (c: number, r: number): boolean => {
      const k0 = solidsAt(c, r);
      for (const w of k0) if (w !== u.solid && w !== v.solid && inLine(flightBox(w), k0)) {
        if (!found) return true;
        found.add(flightBox(w));
      }
      if (c >= 0 && r >= 0 && c < nx && r < nz) for (const g of tooNarrow(c, r)) if (inLine(g.box, k0)) {
        if (!found) return true;
        found.add(g.of[0]).add(g.of[1]);
      }
      return false;
    };
    for (let i = 0; i <= n; i++) {
      const c = Math.floor((u.x + (dx * i) / n - dom.x0) / C), r = Math.floor((u.z + (dz * i) / n - dom.z0) / C);
      if (c === pc && r === pr) continue;
      if (hits(c, r) || (c !== pc && r !== pr && pc === pc && (hits(pc, r) || hits(c, pr)))) return true;
      pc = c;
      pr = r;
    }
    return false;
  };
  /** COMING IN UNDER A ROOF over the landing: at the roof's edge his feet have ONE height, and the body must be free at it just outside and just inside.
   *  (The samples below are judged each for itself: over a bar's top outside, under the lintel 0.25 m on.) WITH HIS WIDTH (0.6 of his 0.7 m): a line
   *  through the one point where a bar's end meets the doorway's wall is no way in. He may steer up to 0.7 m along the edge, so a way he has stays.
   *  (With `found`: what stood in his way there, if there was no way in.) */
  const underTheEdge = (u: CNode, v: CNode, roof: Solid, top: number, found?: Set<Box3>): boolean => {
    const b = flightBox(roof), dx = v.x - u.x, dz = v.z - u.z, d = Math.hypot(dx, dz), H = 0.3;
    let t0 = 0, alongX = true;
    for (const [p, q, lo, hi, isX] of [[u.x, dx, b.min.x, b.max.x, true], [u.z, dz, b.min.z, b.max.z, false]] as const) if (Math.abs(q) > 1e-9) {
      const t = Math.min((lo - p) / q, (hi - p) / q);
      if (t > t0) { t0 = t; alongX = !isX; } // (he crosses the edge that lies across this axis)
    }
    if (t0 <= 0 || d < 0.2) return true; // (he starts under it)
    const stood = new Set<Box3>();
    for (const off of [0, 0.35, -0.35, 0.7, -0.7]) {
      let floor = -Infinity;
      const bans: [number, number, number][] = [[b.min.y - 1.7, Infinity, b.min.y - CROUCH_HEIGHT]];
      for (const t of [t0 - 0.05 / d, t0 + 0.05 / d]) {
        const x = u.x + dx * t + (alongX ? off : 0), z = u.z + dz * t + (alongX ? 0 : off);
        floor = Math.max(floor, phys.terrain.height(x, z));
        const near = new Set<Solid>();
        for (const cx of [x - H, x + H]) for (const cz of [z - H, z + H]) for (const s of solidsAt(Math.floor((cx - dom.x0) / C), Math.floor((cz - dom.z0) / C))) near.add(s);
        for (const s of near) if (s !== roof && x + H > flightBox(s).min.x && x - H < flightBox(s).max.x && z + H > flightBox(s).min.z && z - H < flightBox(s).max.z) {
          bans.push([flightBox(s).min.y - 1.7, flightBox(s).max.y, flightBox(s).min.y - CROUCH_HEIGHT]);
          if (found) stood.add(flightBox(s));
        }
      }
      const free = (f: number, crouched: boolean) => f >= floor - 1e-6 && f <= top + 1e-6 && bans.every(([lo, hi, low]) => f <= (crouched ? low : lo) + 1e-3 || f >= hi - 1e-3);
      if ([floor, ...bans.flatMap(([lo, hi]) => [lo, hi])].some((f) => Number.isFinite(f) && free(f, false)) || free(floor, true) || bans.some(([, hi]) => Number.isFinite(hi) && free(hi, true))) return true;
    }
    if (found) for (const b of stood) found.add(b);
    return false;
  };

  // THE TESTS OF ONE LINE, in parts, so that a way round a wall is judged by the same rules as a straight one. In all of them `a` and `b` are the solids left
  // out: the one he stands on where the line begins, and the one he comes to where it ends. IN PLAN A SOLID IS WHAT HE MEETS (`inFlight`: of a round
  // piece the square inside its circle); its heights are the box's.
  /** CEILINGS: under an overhead solid (its underside above both ends, within the arc's reach + the body's height) the
   *  body cannot rise past that underside − 1.7 m — a hall's ceiling slab caps a jump from its beams (the ARENA-LOCK
   *  survey's false way out of the Shogun's hall). `lo`: the flight's higher end + 0.3. Back: the highest feet height that is left of `ceil` */
  const lowered = (p: CNode, q: CNode, a: Solid | null, b: Solid | null, lo: number, ceil: number): number => {
    const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.25));
    for (let i = 0; i <= n; i++) {
      const x = p.x + ((q.x - p.x) * i) / n;
      const z = p.z + ((q.z - p.z) * i) / n;
      const k = idx(x, z);
      if (k < 0) continue;
      for (const s of cellSolids[k]) {
        if (s === a || s === b || !inFlight(s, x, z)) continue;
        if (s.box.min.y > lo + 1.7 && s.box.min.y < ceil + 1.7) ceil = Math.min(ceil, s.box.min.y - 1.7);
      }
    }
    return ceil;
  };
  /** A ROOF OVER THE LANDING (its underside from the crouched body's height — 1.05 m; the parent's 1.5 with `crouch` off — to 15 m over v): the arc comes down UNDER it, so wherever the line is
   *  inside that roof's footprint the body stays below its underside − 1.7 m — a hall walled to its roof is not entered
   *  by a flight over its wall (the reach table's Phase rows, ruling (a), found the gap: a 41.9 m drop from the upper
   *  gorge's run-rock (86.5) "into" the Shogun's hall under its roof, over its 86.6 east wall) */
  const roofsOver = (u: CNode, v: CNode): Solid[] => {
    const kv = idx(v.x, v.z);
    return kv < 0 ? [] : cellSolids[kv].filter((s) => s !== u.solid && s !== v.solid && inFlight(s, v.x, v.z) && s.box.min.y > v.y + groundBody(1.5) - 1e-6 && s.box.min.y < v.y + 15);
  };
  /** CROUCHED AT THE GROUND at (x, z): the ground is the edge's own level (`groundLo`, its lower end − 0.5: a walk or a step, not a pit's
   *  floor under a flight) and no solid in the cell occupies the crouched body (ground … + CROUCH_HEIGHT) */
  const crouchAt = (x: number, z: number, tH: number, k: number, a: Solid | null, b: Solid | null, groundLo: number): boolean => {
    if (tH < groundLo) return false;
    for (const s of cellSolids[k]) {
      if (s === a || s === b || !inFlight(s, x, z)) continue;
      if (s.box.max.y > tH + 1e-3 && s.box.min.y < tH + CROUCH_HEIGHT - 1e-3) return false;
    }
    return true;
  };
  /** THE BODY AT ONE POINT (x, z) OF A FLIGHT, its feet at `ceil` or lower: 0 it passes, 1 a wall stops it, 2 the ground does (with a wall there or without).
   *  `found`: the walls that stopped it */
  const stopsAt = (x: number, z: number, a: Solid | null, b: Solid | null, ceil: number, groundLo: number, roofs: Solid[], found?: Set<Box3>): 0 | 1 | 2 => {
    let cl = ceil;
    let roofed = false;
    let roofUnder = Infinity; // (the lowest roof underside over this sample: a crouched body fits up to it − CROUCH_HEIGHT)
    for (const r of roofs) if (inFlight(r, x, z)) { cl = Math.min(cl, r.box.min.y - 1.7); roofUnder = Math.min(roofUnder, r.box.min.y); roofed = true; }
    const tH = phys.terrain.height(x, z);
    if (!roofed && tH > cl) return 2;
    const k = idx(x, z);
    if (k < 0) return roofed && tH > Math.min(ceil, roofUnder - (CLOSURE_OPTS.crouch ? CROUCH_HEIGHT : 1.7)) ? 2 : 0;
    if (!roofed) {
      // (the parent's rule, unchanged: the body at the highest feet height the ceilings allow)
      // (a solid whose underside clears the body capped at `ceil` — the same 1.7 m as the ceiling rule above — is passed
      // UNDER, not over: a doorway's lintel; it was 2 m here, so a body that fit under a lintel by the ceiling rule was
      // still stopped by it — the Shogun's open doors were never walked through, only climbed over the roof)
      const stops = (s: Solid): boolean => s !== a && s !== b && s.box.max.y > cl && s.box.min.y < cl + 1.7 - 1e-3 && inFlight(s, x, z);
      // (or CROUCHED AT THE GROUND, as under a roof: a doorway 1.05 … 1.7 m high is passed crouched — at the ground's own height,
      // and only where that ground is the edge's own level (within a step down of its lower end), not a pit's floor under a flight)
      if (!cellSolids[k].some(stops) || (CLOSURE_OPTS.crouch && crouchAt(x, z, tH, k, a, b, groundLo))) return 0;
      if (found) for (const s of cellSolids[k]) if (stops(s)) found.add(flightBox(s));
      return 1;
    }
    // UNDER A ROOF OVER THE LANDING the roof caps the feet at its underside − 1.7, but that cap is a CEILING, not a height
    // the body must fly at (Sol's #451 review): the body passes at ANY feet height from the ground up to the cap that no
    // solid occupies — so a hanging beam is passed BELOW, as the real player does (an open-sided roof over a pit), while a
    // hall walled to its roof still stops the flight (its wall fills every feet height from the ground to the cap).
    // AND ON THE GROUND HE CROUCHES (Sol's re-read): at the ground's own height the body is CROUCH_HEIGHT tall, so a roof
    // whose entrance leaves 1.05 … 1.7 m over the ground is passed crouched (he stands again where it is higher) — the
    // same bans, with the crouched height, at the ground only
    const bans: [number, number, number][] = [];
    const stood: Solid[] = [];
    for (const s of cellSolids[k]) {
      if (s === a || s === b || !inFlight(s, x, z)) continue;
      if (roofs.includes(s)) continue; // (the roof itself is passed under)
      bans.push([s.box.min.y - 1.7, s.box.max.y, s.box.min.y - CROUCH_HEIGHT]);
      stood.push(s);
    }
    const free = (f: number) => bans.every(([p, q]) => !(f > p + 1e-3 && f < q - 1e-3));
    const fits = (f: number) => f >= tH - 1e-9 && f <= cl + 1e-9 && free(f);
    const low = CLOSURE_OPTS.crouch && tH <= Math.min(ceil, roofUnder - CROUCH_HEIGHT) + 1e-9;
    if ((low && bans.every(([, q, c]) => !(tH > c + 1e-3 && tH < q - 1e-3))) || fits(tH) || fits(cl) || bans.some(([p, q]) => fits(q) || fits(p))) return 0;
    if (!low && tH > cl + 1e-9) return 2;
    if (found) for (const s of stood) found.add(flightBox(s));
    return 1;
  };
  /** no way at all from u to v, whatever stands between them */
  const throughATop = (u: CNode, v: CNode): boolean => {
    // a top is not landed on from BELOW it: a launch inside a solid's footprint, under its underside, cannot reach its
    // top (the survey's other false way out: a jump from the hall's beams onto its own roof slab, through the ceiling)
    if (v.solid && u.y + 0.1 < v.solid.box.min.y && u.x > v.solid.box.min.x - 0.3 && u.x < v.solid.box.max.x + 0.3 && u.z > v.solid.box.min.z - 0.3 && u.z < v.solid.box.max.z + 0.3) return true;
    // nor is a point UNDER the solid stood on reached by dropping through it (its mirror: the arc test skips the take-off
    // solid, so a jump off a hall's roof slab came down on its floor, through the slab — the HEAD 3 closure's false way in)
    return !!u.solid && v.y + 0.1 < u.solid.box.min.y && v.x > u.solid.box.min.x + 0.3 && v.x < u.solid.box.max.x - 0.3 && v.z > u.solid.box.min.z + 0.3 && v.z < u.solid.box.max.z - 0.3;
  };
  /** did a WALL stop the last hop that was tested (`clear`, `airHop`, `flies`)? Only such a hop may have a way round */
  let byWall = false;
  /**
   * The arc from u to v clears every obstacle on the straight x/z line between them (samples every 0.25 m, and the walls exactly): the terrain
   * and every solid there except u's and v's own, their tops ≤ u.y + `maxUp` (lowered by what hangs over the line).
   */
  const clear = (u: CNode, v: CNode, maxUp: number): boolean => {
    byWall = false;
    if (throughATop(u, v)) return false;
    const n = Math.max(1, Math.ceil(Math.hypot(v.x - u.x, v.z - u.z) / 0.25));
    const ceil = lowered(u, v, u.solid, v.solid, Math.max(u.y, v.y) + 0.3, u.y + maxUp);
    byWall = wallBetween(u, v, ceil);
    if (byWall) return false;
    const roofs = roofsOver(u, v);
    byWall = roofs.some((r) => !underTheEdge(u, v, r, ceil));
    if (byWall) return false;
    for (let i = 1; i < n; i++) {
      const stop = stopsAt(u.x + ((v.x - u.x) * i) / n, u.z + ((v.z - u.z) * i) / n, u.solid, v.solid, ceil, Math.min(u.y, v.y) - 0.5, roofs);
      if (stop) {
        byWall = stop === 1;
        return false;
      }
    }
    return true;
  };

  // ROUND THE END OF A WALL. He steers in the air: a wall that stands in the straight line is passed over a point just outside one of its upright edges, or
  // over two such points at the two edges of one end face (a thick wall has two corners to pass). The points lie OUT m from the edge in x and in z.
  //  - Every part of such a way is tested by the rules of `clear` against all solids, under ONE highest feet height: the whole flight's, lowered by what
  //    hangs over the way he takes.
  //  - Its whole length counts, against the same limits as a straight flight's.
  //  - Ground in the straight line is not flown round. ONE wall is: a flight that needs more than one gone round is refused, and so is one round a
  //    wall put together from several solids where the edges of the piece that was hit lie inside its neighbours. (Of several walls in the line each is
  //    tried for itself: the way round one may miss the others.)
  //  - A point outside the searched area, or inside another solid, is no point to fly over. The ENDS of a flight may stand as close to a wall as they like.
  const OUT = 0.45;
  interface Corner { id: number; x: number; z: number; /** as low as can be: for the tests that ask only what no height would help */ low: CNode }
  /** a way over one point or over two that are neighbours, and the length between the two (one point: 0) */
  interface Way { id: number; by: Corner[]; mid: number }
  interface Wall { box: Box3; ways: Way[] }
  let wallList: Wall[] | undefined;
  /** every solid with a point to fly over, and the ways over its points: the four outside its edges, in order round it, but those outside the searched
   *  area. (Asked 2 m past that area: a wall just outside it may have a point inside.) */
  const allWalls = (): Wall[] => {
    if (wallList) return wallList;
    wallList = [];
    let cornerIds = 0, wayIds = 0;
    for (const b of new Set(phys.querySolids(box3(dom.x0 - 2, -1e4, dom.z0 - 2, dom.x1 + 2, 1e4, dom.z1 + 2)).map(flightBox))) {
      const x0 = b.min.x - OUT, x1 = b.max.x + OUT, z0 = b.min.z - OUT, z1 = b.max.z + OUT;
      const P = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]): Corner | null => (idx(x, z) < 0 ? null : { id: cornerIds++, x, z, low: { x, z, y: -1e9, solid: null } }));
      const ways: Way[] = [];
      P.forEach((c, i) => {
        if (!c) return;
        ways.push({ id: wayIds++, by: [c], mid: 0 });
        for (const e of [P[(i + 1) % 4], P[(i + 3) % 4]]) if (e) ways.push({ id: wayIds++, by: [c, e], mid: Math.hypot(e.x - c.x, e.z - c.z) });
      });
      if (ways.length) wallList.push({ box: b, ways });
    }
    return wallList;
  };
  /** How far from the straight line (m, in x and in z) a wall that `onlyWalls` finds can stand, and more: a wall in the line 0.02; one beside a closed gap
   *  NARROW + 0.02; what stands at a roof's edge 0.7 + 0.3, from a point up to 0.05 past the line's end. */
  const BESIDE = 1.25;
  const besideLine = ({ min, max }: Box3, x: number, z: number, dx: number, dz: number): boolean => {
    let t0 = 0, t1 = 1;
    if (Math.abs(dx) < 1e-9) { if (x < min.x - BESIDE || x > max.x + BESIDE) return false; }
    else {
      const a = (min.x - BESIDE - x) / dx, e = (max.x + BESIDE - x) / dx;
      t0 = Math.max(t0, Math.min(a, e));
      t1 = Math.min(t1, Math.max(a, e));
    }
    if (Math.abs(dz) < 1e-9) { if (z < min.z - BESIDE || z > max.z + BESIDE) return false; }
    else {
      const a = (min.z - BESIDE - z) / dz, e = (max.z + BESIDE - z) / dz;
      t0 = Math.max(t0, Math.min(a, e));
      t1 = Math.min(t1, Math.max(a, e));
    }
    return t0 <= t1;
  };
  /** every wall that stops the straight flight from u to v (into `found`); false: something else stops it too, and no way round a wall will help.
   *  (`throughATop` is asked before.) */
  const onlyWalls = (u: CNode, v: CNode, top: number, found: Set<Box3>): boolean => {
    const n = Math.max(1, Math.ceil(Math.hypot(v.x - u.x, v.z - u.z) / 0.25));
    const ceil = lowered(u, v, u.solid, v.solid, Math.max(u.y, v.y) + 0.3, top);
    const roofs = roofsOver(u, v);
    for (let i = 1; i < n; i++) if (stopsAt(u.x + ((v.x - u.x) * i) / n, u.z + ((v.z - u.z) * i) / n, u.solid, v.solid, ceil, Math.min(u.y, v.y) - 0.5, roofs, found) === 2) return false;
    wallBetween(u, v, ceil, found);
    for (const r of roofs) underTheEdge(u, v, r, ceil, found);
    return true;
  };
  /** the flight from u over these points to v, `top` its highest feet height: every part of it is clear, and so is every point */
  const flownOver = (u: CNode, by: readonly Corner[], v: CNode, top: number): boolean => {
    // (each point has the LOWER end's height, so that every part is judged between the same heights as the whole flight; only the first part leaves out
    //  the solid he takes off from, only the last the one he lands on)
    const low = Math.min(u.y, v.y), way: CNode[] = [u, ...by.map((c) => ({ x: c.x, z: c.z, y: low, solid: null })), v];
    let ceil = top;
    for (let k = 1; k < way.length; k++) ceil = lowered(way[k - 1], way[k], way[k - 1].solid, way[k].solid, Math.max(u.y, v.y) + 0.3, ceil);
    const roofs = roofsOver(u, v);
    // (the points first: `wallBetween` from a point to itself asks whether it stands in a wall, or in a gap too narrow for him)
    for (const p of way.slice(1, -1)) if (wallBetween(p, p, ceil) || stopsAt(p.x, p.z, null, null, ceil, low - 0.5, roofs)) return false;
    for (let k = 1; k < way.length; k++) {
      const p = way[k - 1], q = way[k], n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.25));
      if (wallBetween(p, q, ceil)) return false;
      for (const r of roofs) if (inFlight(r, q.x, q.z) && !underTheEdge(p, q, r, ceil)) return false; // (the part that comes in under it)
      for (let i = 1; i < n; i++) if (stopsAt(p.x + ((q.x - p.x) * i) / n, p.z + ((q.z - p.z) * i) / n, p.solid, q.solid, ceil, low - 0.5, roofs)) return false;
    }
    return true;
  };
  // WHAT A WAY MUST PASS BEFORE IT IS WORTH FLYING. Each of these asks one part of `flownOver` with everything in his favour: his highest feet height rounded
  // UP, the parts' lower end rounded DOWN, only those ceilings that count for every flight the answer is kept for. `wallBetween` and `underTheEdge` never
  // refuse at a greater height what they let pass at a smaller one, so a no here is a no of `flownOver`; a yes is only worth a closer look. (`stopsAt` is NOT
  // like that: higher feet may meet a beam that lower ones pass under. It is left to `flownOver`.) HAIR: a ceiling worked out in another order may differ
  // in its last digit.
  const HAIR = 1e-9;
  /** the highest feet height of a flight from height `y` to height `to`, before any ceiling: at least 4.5 m over `y` and 1 m over `to` */
  const topOf = (y: number, to: number): number => y + (Math.max(3.5, to - y) + 1);
  /** WHAT IS KNOWN OF THE WAYS FROM ONE PLACE, kept by the caller for as long as he asks from it. `open`: which points can be seen from it at all; `first`:
   *  … by a flight to a landing of this height (in steps of 1 m); `under`: … and in under this roof; `near`: the walls up to `far` m from it */
  interface Look { u: CNode; open: Map<number, boolean>; first: Map<number, boolean>; under: Map<Solid, Map<number, boolean>>; far: number; near: Wall[] }
  const lookFrom = (u: CNode): Look => ({ u, open: new Map(), first: new Map(), under: new Map(), far: -1, near: [] });
  const firstKey = (c: Corner, h: number): number => c.id * 8192 + h + 4096;
  const stepKey = (id: number, step: number): number => id * 1024 + step + 512;
  /** THE FIRST PART: from the take-off to point c, on the way to a landing over h − 1 and up to h m high */
  const canLeave = (L: Look, c: Corner, h: number): boolean => {
    const u = L.u, key = firstKey(c, h);
    let open = L.open.get(c.id);
    if (open === undefined) L.open.set(c.id, (open = !wallBetween(u, c.low, u.y + REACH.up + 1))); // (no flight from u has its feet higher)
    if (!open) return false;
    let q = L.first.get(key);
    if (q === undefined) {
      const p: CNode = { x: c.x, z: c.z, y: Math.min(u.y, h - 1), solid: null };
      const ceil = lowered(u, p, u.solid, null, Math.max(u.y, h) + 0.3, topOf(u.y, h)) + HAIR;
      L.first.set(key, (q = !wallBetween(p, p, ceil) && !wallBetween(u, p, ceil)));
    }
    return q;
  };
  /** THE PART BETWEEN TWO POINTS, feet at 4 × `step` m or lower. (Kept for good: at most one answer for each way and step, 12 ways to a wall) */
  const between = new Map<number, boolean>();
  const canPass = (w: Way, step: number): boolean => {
    if (w.by.length < 2) return true;
    const key = stepKey(w.id, step);
    let q = between.get(key);
    if (q === undefined) between.set(key, (q = !wallBetween(w.by[0].low, w.by[1].low, step * 4)));
    return q;
  };
  /** THE LAST PART: can point c see place vi, and come in under every roof over it, feet at `top` or lower? Asked for the next 4 m step over `top`. 0: no; 1: it
   *  sees it, but a roof's edge stops him; 2: yes. (The take-off stands at most at `top` − 4.5: what hangs over the line and over both that and vi
   *  is a ceiling for all.) The answers are kept (not all: on a large level there are too many). */
  const sights = new Map<number, 0 | 1 | 2>();
  const inSight = (c: Corner, vi: number, step: number): 0 | 1 | 2 => {
    const key = stepKey(c.id, step) * nodes.length + vi;
    let q = sights.get(key);
    if (q === undefined) {
      const v = nodes[vi], top = step * 4;
      const ceil = lowered(c.low, v, null, v.solid, Math.max(top - 4.5, v.y) + 0.3 + 1e-6, top) + HAIR;
      q = wallBetween(c.low, v, ceil) ? 0 : roofsOver(c.low, v).every((r) => underTheEdge(c.low, v, r, ceil)) ? 2 : 1;
      if (sights.size > 2e6) sights.clear();
      sights.set(key, q);
    }
    return q;
  };
  /** `underTheEdge` from p to q, the answer kept under this roof and key */
  const comesUnder = (kept: Map<Solid, Map<number, boolean>>, r: Solid, key: number, p: CNode, q: CNode, top: number): boolean => {
    let of = kept.get(r);
    if (!of) kept.set(r, (of = new Map()));
    let ok = of.get(key);
    if (ok === undefined) of.set(key, (ok = underTheEdge(p, q, r, top)));
    return ok;
  };
  /** (for the part between two points: at most one answer for each roof, each way whose second point lies under it, and step) */
  const underBetween = new Map<Solid, Map<number, boolean>>();
  /** THE SHORTEST WAY ROUND THE END OF A WALL from L's place to place vi whose length `fits`: that length, from the place itself to vi's edge (`lastPart`);
   *  −1: none. `fits` must take every shorter length than one it takes. The whole straight line is walked (`onlyWalls`) only where some wall beside it has a
   *  way that could be flown. */
  const wayRound = (L: Look, vi: number, fits: (len: number) => boolean): number => {
    const u = L.u, v = nodes[vi];
    if (throughATop(u, v)) return -1;
    const dx = v.x - u.x, dz = v.z - u.z, h = Math.ceil(v.y), top = topOf(u.y, v.y), step = Math.ceil(top / 4);
    const far = Math.hypot(dx, dz) + 2; // (no wall beside the line stands farther from u: BESIDE × √2 < 2)
    if (far > L.far) {
      L.far = Math.max(far, SEARCH_PHASE) + 8;
      L.near = allWalls().filter(({ box: { min, max } }) => Math.hypot(Math.max(min.x - u.x, 0, u.x - max.x), Math.max(min.z - u.z, 0, u.z - max.z)) <= L.far);
    }
    let roofs: Solid[] | undefined;
    const ways: { len: number; box: Box3; by: Corner[] }[] = [];
    for (const w of L.near) {
      if (!besideLine(w.box, u.x, u.z, dx, dz)) continue;
      for (const way of w.ways) {
        const c = way.by[0], e = way.by[way.by.length - 1];
        const len = Math.hypot(c.x - u.x, c.z - u.z) + way.mid + lastPart(e, v);
        if (!fits(len) || !canLeave(L, c, h) || !canPass(way, step)) continue;
        const sight = inSight(e, vi, step);
        if (!sight) continue;
        roofs ??= roofsOver(u, v);
        // (the solid he takes off from is no roof to him, but `inSight` counted it)
        if (sight === 1 && !(u.solid && roofsOver(c.low, v).includes(u.solid))) continue;
        if (roofs.some((r) => (inFlight(r, c.x, c.z) && !comesUnder(L.under, r, firstKey(c, h), u, c.low, topOf(u.y, h)))
          || (e !== c && inFlight(r, e.x, e.z) && !comesUnder(underBetween, r, stepKey(way.id, step), c.low, e.low, step * 4)))) continue;
        ways.push({ len, box: w.box, by: way.by });
      }
    }
    if (!ways.length) return -1;
    const found = new Set<Box3>();
    if (!onlyWalls(u, v, top, found)) return -1;
    ways.sort((p, q) => p.len - q.len);
    for (const { len, box, by } of ways) if (found.has(box) && flownOver(u, by, v, top)) return len;
    return -1;
  };
  /** WHAT A WALL REFUSED THE SEARCH IN STRAIGHT LINES: the places it wanted to leave, those it wanted to come to, and the wall runs (each as the scan that
   *  looks for its ways round). Only these are looked at again. */
  const barredFrom = new Uint8Array(nodes.length);
  const barredTo = new Uint8Array(nodes.length);
  const barredRuns: (() => void)[] = [];
  /** Run-up behind node u along the launch direction (dx, dz) (unit): straight walkable ground (or u's own top) at
   *  u's height, measured to 2 m (only none vs some matters to the 'max' table); cached per node × 16 directions. The
   *  motor keeps sprint speed through a turn (the containment re-review: a 90° turn at a wall top's end, then 26.3 m),
   *  so the closure uses `anyRun`: the longest run-up in ANY direction. */
  const runCache = new Map<number, number>();
  const runUp = (ui: number, dx: number, dz: number): number => {
    const b = (Math.round((Math.atan2(dx, dz) / (Math.PI * 2)) * 16) + 16) % 16;
    const key = ui * 16 + b;
    const hit = runCache.get(key);
    if (hit !== undefined) return hit;
    const a = (b / 16) * Math.PI * 2;
    const ux = Math.sin(a);
    const uz = Math.cos(a);
    const u = nodes[ui];
    let run = 0;
    let py = u.y;
    for (let t = 0.5; t <= 2 + 1e-6; t += 0.5) {
      const x = u.x - ux * t;
      const z = u.z - uz * t;
      let y: number;
      if (u.solid) {
        const bx = u.solid.box;
        if (x < bx.min.x || x > bx.max.x || z < bx.min.z || z > bx.max.z) break;
        y = bx.max.y;
      } else {
        const g = phys.groundHeight(x, z, py + 0.5);
        y = g.y;
        if (Math.abs(y - py) > 0.45 || phys.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) break;
      }
      if (inHazard(x, z, y) || !phys.isFree(box3(x - 0.3, y + 0.35, z - 0.3, x + 0.3, y + 1.6, z + 0.3))) break;
      run = t;
      py = y;
    }
    runCache.set(key, run);
    return run;
  };
  const anyCache = new Map<number, number>();
  /** The longest run-up behind node u in any of 16 directions (direction-free: the motor turns at speed). */
  const anyRun = (ui: number): number => {
    const hit = anyCache.get(ui);
    if (hit !== undefined) return hit;
    let best = 0;
    for (let k = 0; k < 16 && best < REACH.runMin; k++) {
      const a = (k / 16) * Math.PI * 2;
      best = Math.max(best, runUp(ui, Math.sin(a), Math.cos(a)));
    }
    anyCache.set(ui, best);
    return best;
  };
  // WALL-RUN BRIDGES (the mechanics lead 0eec3cc9; movement's measured table, src/world/wallReach.ts). A runnable face —
  // any BOX solid's vertical face (not a cylinder, trunk or vine; never terrain), ≥ the face width, coplanar touching
  // faces merged into one run line (pilasters and inside corners ignored: a longer run over-admits, safe for containment)
  // — is a BRIDGE: from a launch stood within 2 m of it on its open side (its top ≥ 2.5 m over the feet, its foot ≤ 1.5 m)
  // he runs along it ≤ 13.75 m (cut where the body column is blocked), then jumps off its end (+ double jump + dash:
  // 15.29 m 1 m up / 16.53 m level / 18.01 m 2 m down, linear beyond) or kicks straight out from any point of the run
  // (14.4 / 16.23 / 17.89 m level / 2 / 4 m down), all × 1.05, edge to edge, the arc clear; feet at the run's end
  // = launch + 1.41 m (a jump entry); terrain ≤ 1 m above those feet, solids ≤ REACH.up above the launch. The run is walked in
  // steps of half a metre and ends where the face itself does (or at the longest run); the jump and the kick may go round one wall's end.
  interface Piece {
    a0: number;
    a1: number;
    y0: number;
    y1: number;
    s: Solid;
  }
  interface RunLine {
    axis: 'x' | 'z'; // the run's direction
    n: 1 | -1; // the open side (the face's outward normal, along the other axis)
    p: number; // the face plane's coordinate on that axis
    pieces: Piece[];
  }
  const lines: RunLine[] = [];
  {
    const map = new Map<string, RunLine>();
    for (const s of phys.querySolids(box3(dom.x0 - 2, -1e4, dom.z0 - 2, dom.x1 + 2, 1e4, dom.z1 + 2))) {
      if (s.shape === 'cylinder' || s.tag === 'trunk' || s.tag === 'vine') continue;
      if (s.slideTop && CLOSURE_OPTS.slideTops !== 'stand') continue; // (the motor's `noParkour`: no run and no kick on a solid that sheds him)
      const b = s.box;
      if (b.max.y - b.min.y < WR.face.minTopGround) continue;
      for (const axis of ['x', 'z'] as const) {
        const a0 = axis === 'x' ? b.min.x : b.min.z;
        const a1 = axis === 'x' ? b.max.x : b.max.z;
        if (a1 - a0 < WR.face.minWidth) continue;
        for (const n of [-1, 1] as const) {
          const p = axis === 'x' ? (n < 0 ? b.min.z : b.max.z) : n < 0 ? b.min.x : b.max.x;
          const key = `${axis}${n}${Math.round(p * 20)}`;
          let L = map.get(key);
          if (!L) map.set(key, (L = { axis, n, p, pieces: [] }));
          L.pieces.push({ a0, a1, y0: b.min.y, y1: b.max.y, s });
        }
      }
    }
    lines.push(...map.values());
  }
  // the launch band of each line: cells within 2 m of its face on the open side, 2 m past either end
  const cellLines: (number[] | undefined)[] = new Array(nx * nz);
  lines.forEach((L, li) => {
    const seen = new Set<number>();
    for (const q of L.pieces)
      for (let a = q.a0 - 2; a <= q.a1 + 2 + 1e-6; a += 0.5)
        for (let o = 0.25; o <= 2.3; o += 0.5) {
          const x = L.axis === 'x' ? a : L.p + L.n * o;
          const z = L.axis === 'x' ? L.p + L.n * o : a;
          const k = idx(x, z);
          if (k < 0 || seen.has(k)) continue;
          seen.add(k);
          (cellLines[k] ??= []).push(li);
        }
  });
  const wall = new Int32Array(nodes.length);
  const wallSeen = new Set<string>();
  const JO = WR.jumpOff.full;
  const KA = WR.kickAway.full;
  const jumpOffReach = (drop: number, solid: boolean) =>
    (drop >= 0 ? JO.same.max + ((JO.down2.max - JO.same.max) / 2) * drop : drop >= -1 ? JO.same.max + (JO.same.max - JO.up1.max) * drop : solid ? JO.up1.max : 0) * REACH.slack;
  const kickReach = (drop: number, solid: boolean) =>
    (drop >= 2
      ? KA.down2.max + ((KA.down4.max - KA.down2.max) / 2) * (drop - 2)
      : drop >= 0
        ? KA.same.max + ((KA.down2.max - KA.same.max) / 2) * drop
        : solid || drop >= -1
          ? KA.same.max
          : 0) * REACH.slack;
  /** THE LONGEST FLIGHT OFF A WALL onto v, left as `how` says (`Label.offWall`), his feet at y0 then: `scanRun`'s own limits. No higher than `REACH.up` over the
   *  ground the run was started from, which lies at least `endFeet` under y0. */
  const offWallReach = (how: number, y0: number, v: CNode): number => {
    const drop = y0 - v.y;
    if (-drop > REACH.up - WR.run.jump.endFeet + 1e-9) return 0;
    return Math.max(how & 1 ? jumpOffReach(drop, !!v.solid) : 0, how & 2 ? kickReach(drop, !!v.solid) : 0);
  };
  const WRAD = 30; // the scan radius past a run (the reach at a ≈ 9 m drop)
  interface Run { L: RunLine; u: CNode; seg: [number, number]; start: number; feet: number; at: (a: number, off: number) => { x: number; z: number } }
  /** the run node `ui` starts along line `li`, or null */
  const runAt = (ui: number, li: number): Run | null => {
    const L = lines[li];
    const u = nodes[ui];
    const ua = L.axis === 'x' ? u.x : u.z;
    const o = ((L.axis === 'x' ? u.z : u.x) - L.p) * L.n;
    if (o <= 0 || o > 2.3) return null;
    // the face's usable stretch at this launch height: pieces tall enough over the feet, merged where they touch
    const iv = L.pieces
      .filter((q) => q.y1 >= u.y + WR.face.minTopGround && q.y0 <= u.y + 1.5)
      .map((q) => [q.a0, q.a1] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    let seg: [number, number] | null = null;
    for (const [a0, a1] of iv) {
      if (seg && a0 <= seg[1] + 0.15) seg[1] = Math.max(seg[1], a1);
      else {
        if (seg && ua >= seg[0] - 2 && ua <= seg[1] + 2) break;
        seg = [a0, a1];
      }
    }
    if (!seg || ua < seg[0] - 2 || ua > seg[1] + 2 || seg[1] - seg[0] < WR.face.minLength) return null;
    const start = Math.max(seg[0], Math.min(seg[1], ua));
    const feet = u.y + WR.run.jump.endFeet + nearEnemy[ui];
    const at = (a: number, off: number) => (L.axis === 'x' ? { x: a, z: L.p + L.n * off } : { x: L.p + L.n * off, z: a });
    // the run STARTS where the body stands beside the face, reached from u without passing through anything: the launch
    // band reaches 2.3 m out from the face, so a node on the far side of a thin solid standing in that band (a 0.4 m ward
    // slab outside a court's wall) was put on the court's side of the slab — the HEAD 2 closure's false way into the
    // Ronin's court (a run "along" his wall's outer face from outside his barrier)
    const P0 = at(start, 0.5);
    if (!phys.isFree(box3(P0.x - 0.25, u.y + 0.1, P0.z - 0.25, P0.x + 0.25, u.y + 1.6, P0.z + 0.25))) return null;
    if (!clear(u, { x: P0.x, z: P0.z, y: u.y, solid: null } as CNode, 1.5)) return null;
    return { L, u, seg, start, feet, at };
  };
  // (all a run's scan reads: its line, its stretch, its launch height and its start)
  const runKey = (li: number, q: Run, exact: boolean) => (exact ? `${li}|${q.u.y}|${q.start}|${q.seg[0]}` : `${li}|${Math.round(q.u.y * 2)}|${Math.round(q.start)}`);
  /** did a wall refuse any place the last `scanRun` looked at in straight lines? */
  let runBarred = false;
  /** every place a jump off this run lands on, but those `skip` leaves out; `take` returns true to stop. `round`: only by a way round a wall's end. The
   *  length of such a way counts from the run's end, or from the kick's point (the half metre from the face to it is not counted: the generous side).
   *  `take` is told how far he flew from the wall and how he left it (1 off the end, 2 a kick: `Label.offWall`). A CAP is tried both ways, and `skip` is asked
   *  about it once more for each, with the length: what it leaves out at one length it must leave out at every longer one. */
  const scanRun = ({ L, u, seg, start, feet, at }: Run, skip: (vi: number, len?: number, how?: number) => boolean, take: (vi: number, len: number, how: number) => boolean, round = false): boolean => {
    runBarred = false;
    /** (the run's points by their place along the face: many landings are kicked to from one point) */
    const looks = new Map<number, Look>();
    /** from the run's point at `a` to vi within `most` metres, the straight line (`len`) having passed its own test of length: how far he flies, −1: he
     *  does not get there */
    const gets = (a: number, vi: number, most: number, len: number, how: number): number => {
      const had = looks.get(a), P: CNode = had?.u ?? { ...at(a, 0.5), y: feet, solid: null };
      if (round) {
        const look = had ?? lookFrom(P);
        if (!had) looks.set(a, look);
        return wayRound(look, vi, (q) => q <= most && !(cap[vi] && skip(vi, q, how)));
      }
      // (half a metre less: a way round a wall from a kick's point may count that much less than the straight kick)
      if (cap[vi] && skip(vi, Math.max(0, len - 0.5), how)) return -1;
      if (clear(P, nodes[vi], Math.max(3.5, nodes[vi].y - feet) + 1)) return len;
      if (byWall) {
        barredTo[vi] = 1;
        runBarred = true;
      }
      return -1;
    };
    // (the arc from the run is tested against EVERY solid, the face's own included: a jump off a door's end must not pass
    // through the door)
    for (const dir of [-1, 1] as const) {
      const lim = Math.min(dir > 0 ? seg[1] - start : start - seg[0], WR.run.sprint.length.max);
      let end = start;
      // (the last step is the face's own end, or the longest run where that comes first: the body still stands beside the face there)
      for (let k = 1; k <= Math.ceil(lim / 0.5 - 1e-6); k++) {
        const a = start + dir * Math.min(k * 0.5, lim);
        const p = at(a, 0.5);
        if (phys.terrain.height(p.x, p.z) > u.y + 2) break;
        if (!phys.isFree(box3(p.x - 0.25, feet + 0.1, p.z - 0.25, p.x + 0.25, feet + 1.6, p.z + 0.25))) break;
        end = a;
      }
      const lo = Math.min(start, end);
      const hi = Math.max(start, end);
      const P1: CNode = { ...at(end, 0.5), y: feet, solid: null };
      // scan the cells round the run and out from its open side
      const box = (() => {
        const A = at(lo - WRAD, 0);
        const B = at(hi + WRAD, WRAD * L.n);
        const C2 = at(lo - WRAD, -WRAD * L.n);
        return { x0: Math.min(A.x, B.x, C2.x), x1: Math.max(A.x, B.x, C2.x), z0: Math.min(A.z, B.z, C2.z), z1: Math.max(A.z, B.z, C2.z) };
      })();
      const c0 = Math.max(0, Math.floor((box.x0 - dom.x0) / C));
      const c1 = Math.min(nx - 1, Math.floor((box.x1 - dom.x0) / C));
      const r0 = Math.max(0, Math.floor((box.z0 - dom.z0) / C));
      const r1 = Math.min(nz - 1, Math.floor((box.z1 - dom.z0) / C));
      for (let rr = r0; rr <= r1; rr++)
        for (let cc = c0; cc <= c1; cc++)
          for (const vi of cell[rr * nx + cc]) {
            if (skip(vi)) continue;
            const v = nodes[vi];
            if (v.y - u.y > REACH.up) continue;
            if (!v.solid && v.y > feet + 1) continue;
            const drop = feet - v.y;
            // (1) jump off the run's end (+ double jump + dash), edge to edge from the run's end
            const dj = gapEdge(P1, v) + 0.5; // (from the run's end itself, not a cell edge)
            const far1 = jumpOffReach(drop, !!v.solid);
            if (dj <= far1) {
              const len = gets(end, vi, far1, lastPart(P1, v), 1); // (`dj`, but not held at half a metre where the landing is nearer still)
              if (len >= 0) {
                if (take(vi, len, 1)) return true;
                if (!cap[vi]) continue; // (he stands there: how he came does not matter. On a cap the kick may leave him more)
              }
            }
            // (2) kick straight out from a point of the run (+ double jump + dash)
            const va = L.axis === 'x' ? v.x : v.z;
            const vb = v.solid ? (L.axis === 'x' ? [v.solid.box.min.x, v.solid.box.max.x] : [v.solid.box.min.z, v.solid.box.max.z]) : [va - 0.5, va + 0.5];
            if (vb[1] < lo - 0.5 || vb[0] > hi + 0.5) continue;
            const nb = v.solid ? (L.axis === 'x' ? [v.solid.box.min.z, v.solid.box.max.z] : [v.solid.box.min.x, v.solid.box.max.x]) : [(L.axis === 'x' ? v.z : v.x) - 0.5, (L.axis === 'x' ? v.z : v.x) + 0.5];
            const near = L.n > 0 ? nb[0] : nb[1];
            const out = Math.max(0, (near - L.p) * L.n);
            const far = (L.n > 0 ? nb[1] : nb[0]) - L.p;
            const most = kickReach(drop, !!v.solid);
            if (far * L.n <= 0 || out > most) continue;
            const len = gets(Math.max(lo, Math.min(hi, va)), vi, most, out, 2);
            if (len >= 0 && take(vi, len, 2)) return true;
          }
    }
    return false;
  };
  // SO THAT THE LABELS COME TO AN END: `d` is kept rounded DOWN and `y0` rounded UP to half a metre, and a cap keeps at most MAX_LABELS. Both only ever
  // help him: the search may find too much, never too little. (Which labels are merged depends on the order they come in, with `exact` too.)
  const MAX_LABELS = 12;
  const halfDown = (q: number): number => Math.floor(q * 2) / 2;
  const halfUp = (q: number): number => Math.ceil(q * 2) / 2;
  /** is label a at least as good for him as b in every field? */
  const covers = (a: Label, b: Label): boolean => a.d <= b.d && a.y0 >= b.y0 && a.run >= b.run && (a.ph || !b.ph) && a.foe >= b.foe && (a.offWall & b.offWall) === b.offWall;
  /** is this label any news at cap vi? */
  const news = (vi: number, L: Label): boolean => !spent[vi]?.some((q) => covers(q, L));
  /** cap vi keeps this label, and drops those it covers; one too many is merged with the one nearest to it, into the better value of each field */
  const keep = (vi: number, L: Label) => {
    let best = L;
    let left = (spent[vi] ?? []).filter((q) => !covers(L, q));
    if (left.length >= MAX_LABELS) {
      const off = (q: Label) => Math.abs(q.d - L.d) + Math.abs(q.y0 - L.y0) + (q.run === L.run ? 0 : 20) + (q.ph === L.ph ? 0 : 20) + 20 * Math.abs(q.foe - L.foe) + (q.offWall === L.offWall ? 0 : 20);
      const q = left.reduce((a, b) => (off(b) < off(a) ? b : a));
      best = { d: Math.min(q.d, L.d), y0: Math.max(q.y0, L.y0), run: Math.max(q.run, L.run), ph: q.ph || L.ph, foe: Math.max(q.foe, L.foe), offWall: q.offWall | L.offWall, flown: false, bent: false };
      left = left.filter((p) => !covers(best, p));
    }
    spent[vi] = [...left, best];
  };
  /** He comes to v from u (`run`: 1 + the wall run's line, 0 by air); to a cap with the label L. A CAP's PARENT IS SET THE FIRST TIME IT IS TOUCHED AND
   *  NEVER OVERWRITTEN: touched again with a new label, from ground that was itself reached over this cap, it would close a circle (ground → cap →
   *  ground), and `route` and `chain` would never end. (So the way shown to a place past a cap is one that was found, not always the one that
   *  spends least.) */
  const arrive = (ui: number, vi: number, run: number, L?: Label) => {
    if (!cap[vi] || !spent[vi]) {
      parent[vi] = ui;
      wall[vi] = run;
    }
    if (L) {
      keep(vi, L);
      capQueue.push(vi);
    } else {
      reached[vi] = 1;
      queue.push(vi);
    }
  };
  /** the run-up at node i as a label keeps it */
  const runOf = (i: number): number => (anyRun(i) >= REACH.runMin ? REACH.runMin : 0);
  const wallFrom = (ui: number, li: number) => {
    const q = runAt(ui, li);
    if (!q) return;
    // (the labels it leaves on caps carry this launch's run-up, Phase and near enemy: with `exact` only launches alike in these too share a run)
    const key = runKey(li, q, !!mode.exact) + (anyCap && mode.exact ? `|${runOf(ui)}|${nodes[ui].z > pz}|${nearEnemy[ui]}` : '');
    if (wallSeen.has(key)) return;
    wallSeen.add(key);
    // A CAP A WALL RUN BRINGS HIM TO GIVES NO NEW FLIGHT: its label carries on the one that began when he left the wall. `y0` is his feet's height at the run,
    // `d` what he flew from the run's end or the kick's point to the cap (`scanRun`'s own measure; round a wall the whole way), `offWall` how he left the
    // wall; the run-up and near enemy are those of the place the run started from, and Phase counts if either place has it. `fitsOne` decides what is left.
    // Where a flight off the wall is longer than one from the ground (`offWallReach`: from standing, or onto what is too high or too thin to grab), the
    // longer limit holds, so that nothing he can really fly is lost.
    // STILL GENEROUS: a run that STARTS from a cap. There he runs as off the ground, whatever he has spent, and has a new flight when he leaves the wall. That
    // finds too much, never too little; to count it, a run would have to be scanned for each label of the cap, and nobody has measured what is left
    // of a flight after a wall run in the middle of it. So it is not touched here.
    const offRun = (vi: number, len: number, how: number): Label => ({ d: halfDown(len), y0: halfUp(q.feet), run: runOf(ui), ph: nodes[ui].z > pz || nodes[vi].z > pz, foe: nearEnemy[ui], offWall: how, flown: false, bent: false });
    // (asked without a length: would the best label there could be, nothing flown and either way off the wall, be no news?)
    const known = (vi: number, len = 0, how = 3): boolean => (cap[vi] ? !news(vi, offRun(vi, len, how)) : !!reached[vi]);
    const take = (vi: number, len: number, how: number): boolean => {
      if (!cap[vi]) arrive(ui, vi, li + 1);
      else if (!known(vi, len, how)) arrive(ui, vi, li + 1, offRun(vi, len, how));
      return false;
    };
    scanRun(q, known, take);
    if (runBarred) barredRuns.push(() => void scanRun(q, (vi, len, how) => !barredTo[vi] || known(vi, len, how), take, true));
  };
  /** the ground runs from u to the face under v: nowhere between them does it fall away (more than a step under u) */
  const footed = (u: { x: number; y: number; z: number }, v: { x: number; y: number; z: number }): boolean => {
    const n = Math.max(2, Math.ceil(Math.hypot(v.x - u.x, v.z - u.z) / 0.5));
    for (let k = 1; k < n; k++) if (phys.terrainHeight(u.x + ((v.x - u.x) * k) / n, u.z + ((v.z - u.z) * k) / n) < u.y - 0.5) return false;
    return true;
  };
  /** a thin stem: landed on, but no edge to grab. Thin is what is narrow BOTH ways (a round piece is as wide as its circle): a long wall under 1.2 m
   *  thick has an edge like any other, he grabs it and pulls himself up. */
  const thin = (s: Solid): boolean => {
    const w = s.box.max.x - s.box.min.x, d = s.box.max.z - s.box.min.z;
    return (s.shape === 'cylinder' ? Math.min(w, d) : Math.max(w, d)) < REACH.stem;
  };
  /** a climbable face is climbed from its foot, whatever its height (vines, climbable trunks) */
  const climbs = (u: CNode, v: CNode): boolean => !!v.solid?.climbable && Math.hypot(v.x - u.x, v.z - u.z) <= 3 && u.y >= v.solid.box.min.y - 1 && u.y <= v.solid.box.max.y;
  /** THE LONGEST FLIGHT (edge to edge) onto v, `dy` m up (`lifted`), from a take-off with this run-up and Phase; −1: none. An air edge: the measured reach
   *  for the run-up, or standing where that is more. Higher: only a solid's edge, a ledge grab within the rise-4 air reach (over `REACH.grab`:
   *  `highGrab`), no thin stem; bare earth a little higher than the tables go: only as far as he has really been seen to land on it. */
  const reachFor = (run: number, dy: number, v: CNode, ph: boolean): number => {
    const onto = v.solid ? 'solid' : 'terrain';
    if (dy <= REACH.airRise) return Math.max(airAcross(0, dy, onto, ph), airAcross(run, dy, onto, ph));
    if (!v.solid) {
      const earth = airAcross(run, dy, 'terrain', ph);
      return earth > 0 ? earth : -1;
    }
    if (thin(v.solid)) return -1;
    return dy <= REACH.grab ? airAcross(run, REACH.airRise, 'solid', ph) : highGrab(run, ph);
  };
  /** … and what needs no flight, over `REACH.airRise`: a kick ladder beside a solid's face, or bare earth climbed from its own foot */
  const byFace = (u: CNode, v: CNode, dy: number, he: number): boolean =>
    dy > REACH.airRise && (v.solid ? !thin(v.solid) && he <= REACH.wallAcross : dy <= realEarthRise() && he <= EARTH_FOOT && footed(u, v));
  /** WHAT HE BRINGS TO A CAP AND KEEPS: he is not stopped there, so the hop from it has the run-up, Phase and near enemy of the flight's take-off where they
   *  are better than the cap's own (a narrow cap has no run-up of its own), and the reach of a flight off a wall (`offWall`, with the height `y0` of such
   *  flights alone). The best of all these labels, field by field. Off the ground: nothing. */
  type Gear = Pick<Label, 'run' | 'ph' | 'foe' | 'offWall' | 'y0'>;
  const NO_GEAR: Gear = { run: 0, ph: false, foe: 0, offWall: 0, y0: -Infinity };
  const gear = (ui: number, from: readonly Label[]): Gear => (cap[ui] ? from.reduce((g, L) => ({ run: Math.max(g.run, L.run), ph: g.ph || L.ph, foe: Math.max(g.foe, L.foe), offWall: g.offWall | L.offWall, y0: L.offWall ? Math.max(g.y0, L.y0) : g.y0 }), NO_GEAR) : NO_GEAR);
  /** is `he` within a flight off the wall this one began at? */
  const byWallRun = (g: Pick<Label, 'offWall' | 'y0'>, v: CNode, he: number): boolean => g.offWall > 0 && he <= offWallReach(g.offWall, g.y0, v);
  /** a hop by air (a jump, a drop, a step, a ledge grab, a climb) from u to v, legal on its own: it depends on the two places and, off a cap, on what he brings */
  const airHop = (ui: number, vi: number, g: Gear = NO_GEAR): boolean => {
    byWall = false;
    const u = nodes[ui];
    const v = nodes[vi];
    if (climbs(u, v)) return true;
    const ph = u.z > pz || g.ph;
    const real = v.y - u.y;
    if (real > (ph ? REACH.upPhase : REACH.up)) return false;
    if (Math.hypot(v.x - u.x, v.z - u.z) > (ph ? SEARCH_PHASE : SEARCH)) return false;
    const dy = lifted(real, Math.max(nearEnemy[ui], g.foe));
    const he = gapEdge(u, v); // (edge to edge: S2)
    if (!byWallRun(g, v, he)) {
      if (dy <= REACH.airRise && he > airAcross(14, dy, v.solid ? 'solid' : 'terrain', ph)) return false; // (the best case first: cheap)
      if (he > reachFor(Math.max(anyRun(ui), g.run), dy, v, ph) && !byFace(u, v, dy, he)) return false;
    }
    return clear(u, v, Math.max(3.5, real) + 1);
  };
  /** … and the same hop round the end of a wall that stands in its straight line: the length of the shortest such way, measured as `gapEdge` does, under the
   *  same limits as a straight one and with `fits` (what else its length must agree with); −1: none. `look`: from ui (`lookFrom`) */
  const roundHop = (ui: number, vi: number, g: Gear, look: Look, fits: (he: number) => boolean): number => {
    const u = nodes[ui];
    const v = nodes[vi];
    if (climbs(u, v)) return -1; // (never refused in the first place)
    const ph = u.z > pz || g.ph;
    const real = v.y - u.y;
    if (real > (ph ? REACH.upPhase : REACH.up)) return -1;
    if (Math.hypot(v.x - u.x, v.z - u.z) > (ph ? SEARCH_PHASE : SEARCH)) return -1;
    const dy = lifted(real, Math.max(nearEnemy[ui], g.foe));
    const most = reachFor(Math.max(anyRun(ui), g.run), dy, v, ph);
    const legal = (he: number): boolean => (he <= most || byFace(u, v, dy, he) || byWallRun(g, v, he)) && fits(he);
    if (!legal(gapEdge(u, v))) return -1; // (no way round is shorter than the straight line)
    const edge = (len: number): number => Math.max(0, len - 0.5); // (from the launch cell's far edge)
    const len = wayRound(look, vi, (q) => legal(edge(q)));
    return len < 0 ? -1 : edge(len);
  };
  /** the label of a flight that starts at ground i */
  const takeOff = (i: number): Label => ({ d: 0, y0: nodes[i].y, run: runOf(i), ph: nodes[i].z > pz, foe: nearEnemy[i], offWall: 0, flown: false, bent: false });
  /** along the solid he is touching he slides: that costs nothing */
  const slides = (ui: number, vi: number): boolean => !!cap[ui] && nodes[ui].solid === nodes[vi].solid;
  /** the label he brings to cap v from u, where he had L (`he`: how far he flew, more than the straight line where he went round a wall).
   *  A CLIMB costs neither length nor height: he holds on to the face, so his height counts from its top. */
  const brings = (L: Label, ui: number, vi: number, he = gapEdge(nodes[ui], nodes[vi])): Label => {
    const u = nodes[ui];
    const v = nodes[vi];
    if (slides(ui, vi)) return { ...L, flown: false, bent: false };
    const climb = climbs(u, v);
    return { d: halfDown(L.d + (climb ? 0 : he)), y0: halfUp(climb ? Math.max(L.y0, v.y) : L.y0), run: L.run, ph: L.ph || u.z > pz, foe: Math.max(L.foe, nearEnemy[ui]), offWall: L.offWall, flown: false, bent: false };
  };
  /** does the WHOLE flight, from L's take-off over u to v, fit into one the search allows from there? Its length against the limit for its height (shares of
   *  different limits are never added up: a short hop up and a long drop can be one legal flight). */
  const fitsOne = (L: Label, ui: number, vi: number, he = gapEdge(nodes[ui], nodes[vi])): boolean => {
    const u = nodes[ui];
    const v = nodes[vi];
    if (slides(ui, vi) || climbs(u, v)) return true;
    const real = v.y - L.y0;
    const ph = L.ph || u.z > pz; // (he may have come to where he has Phase in this flight)
    if (real > (ph ? REACH.upPhase : REACH.up)) return false;
    const d = L.d + he - 1e-9;
    const dy = lifted(real, Math.max(L.foe, nearEnemy[ui]));
    if (d <= reachFor(L.run, dy, v, ph) || byWallRun(L, v, d)) return true; // (off a wall: the longer of the two limits)
    // (a whole no longer than a kick ladder is wide is one from the take-off as well)
    if (v.solid && !thin(v.solid) && d <= REACH.wallAcross) return true;
    // from the cap up a face: by a kick ladder as far as the grab limit at its longest, on bare earth from its foot whatever he has flown
    return byFace(u, v, lifted(v.y - u.y, nearEnemy[ui]), he) && (!v.solid || d <= airAcross(L.run, REACH.airRise, 'solid', ph));
  };
  /** does he come from u to v by air? From the ground: by a legal hop. From a cap: the hop must be legal on its own, and with one of these labels the whole
   *  flight since the take-off must fit into one. */
  const flies = (ui: number, vi: number, from: readonly Label[]): boolean => {
    byWall = false;
    return (!cap[ui] || from.some((L) => fitsOne(L, ui, vi))) && airHop(ui, vi, gear(ui, from));
  };
  /** … and round the end of a wall? */
  const fliesRound = (ui: number, vi: number, from: readonly Label[], look: Look): boolean =>
    roundHop(ui, vi, gear(ui, from), look, (he) => !cap[ui] || from.some((L) => fitsOne(L, ui, vi, he))) >= 0;
  let capAt = 0; // (the next in `capQueue`)
  /** THE SEARCH IN STRAIGHT LINES, until it finds nothing new. It marks what a wall refused, for the ways round walls */
  const searchStraight = () => {
    while (queue.length || capAt < capQueue.length) {
      const ui = queue.length ? queue.pop()! : capQueue[capAt++];
      // what he flies on with: from a cap the labels not yet flown on from (none: it was queued twice before its turn); from the ground a new flight
      const from = cap[ui] ? spent[ui]!.filter((L) => !L.flown) : anyCap ? [takeOff(ui)] : [];
      if (cap[ui] && !from.length) continue;
      for (const L of from) L.flown = true;
      const brought = gear(ui, from);
      const u = nodes[ui];
      const cu = Math.floor((u.x - dom.x0) / C);
      const ru = Math.floor((u.z - dom.z0) / C);
      const R = u.z > pz || brought.ph ? RP : R0;
      for (let dr = -R; dr <= R; dr++) {
        const rr = ru + dr;
        if (rr < 0 || rr >= nz) continue;
        for (let dc = -R; dc <= R; dc++) {
          const cc = cu + dc;
          if (cc < 0 || cc >= nx) continue;
          if (dc * dc + dr * dr > R * R) continue;
          for (const vi of cell[rr * nx + cc]) {
            if (!cap[vi]) {
              if (reached[vi]) continue;
              if (flies(ui, vi, from)) arrive(ui, vi, 0);
              else if (byWall) barredFrom[ui] = barredTo[vi] = 1;
              continue;
            }
            let legal: boolean | undefined; // (the hop itself is tested once, and only for a label that is news)
            for (const L of from) {
              const to = brings(L, ui, vi);
              if (!news(vi, to) || !fitsOne(L, ui, vi)) continue;
              if (!(legal ??= airHop(ui, vi, brought))) {
                if (byWall) barredFrom[ui] = barredTo[vi] = 1;
                break;
              }
              arrive(ui, vi, 0, to);
            }
          }
        }
      }
      const k = idx(u.x, u.z);
      if (k >= 0 && cellLines[k]) for (const li of cellLines[k]) wallFrom(ui, li);
    }
  };
  /** THE WAYS ROUND WALLS FROM PLACE ui, to what is not reached yet. Once for each place is enough: whether he gets from it to another place hangs on the
   *  two places alone. A cap is tried again with the labels that are new to it. */
  const searchRound = (ui: number) => {
    barredFrom[ui] = 0;
    const from = cap[ui] ? (spent[ui] ?? []).filter((L) => L.flown && !L.bent) : anyCap ? [takeOff(ui)] : [];
    if (cap[ui] && !from.length) return;
    for (const L of from) L.bent = true;
    const brought = gear(ui, from), u = nodes[ui], look = lookFrom(u);
    const cu = Math.floor((u.x - dom.x0) / C), ru = Math.floor((u.z - dom.z0) / C), R = u.z > pz || brought.ph ? RP : R0;
    for (let rr = Math.max(0, ru - R); rr <= Math.min(nz - 1, ru + R); rr++) for (let cc = Math.max(0, cu - R); cc <= Math.min(nx - 1, cu + R); cc++) {
      if ((cc - cu) ** 2 + (rr - ru) ** 2 > R * R) continue;
      for (const vi of cell[rr * nx + cc]) {
        if (!barredTo[vi]) continue;
        if (!cap[vi]) {
          if (!reached[vi] && fliesRound(ui, vi, from, look)) arrive(ui, vi, 0);
          continue;
        }
        // (a label that is no news over the straight line is none over a longer way)
        const live = from.filter((L) => news(vi, brings(L, ui, vi)) && fitsOne(L, ui, vi));
        if (!live.length) continue;
        const he = roundHop(ui, vi, brought, look, (q) => live.some((L) => fitsOne(L, ui, vi, q)));
        if (he >= 0) for (const L of live) {
          const to = brings(L, ui, vi, he);
          if (news(vi, to) && fitsOne(L, ui, vi, he)) arrive(ui, vi, 0, to);
        }
      }
    }
  };
  // STRAIGHT LINES FIRST, and only when they find nothing more the ways round walls, from the places and wall runs that a wall refused something, and only to
  // what a wall refused and nobody reached since. What that finds goes back into the straight search; the end is a round that finds nothing.
  // (A place found in this round has not been searched from yet, so it is not marked: its own ways round come in the next.)
  do {
    searchStraight();
    for (let i = 0; i < nodes.length; i++) if (barredFrom[i]) searchRound(i);
    for (const again of barredRuns.splice(0)) again();
  } while (queue.length || capAt < capQueue.length);
  return {
    phaseZ: pz,
    nodes,
    reached,
    touched: Uint8Array.from(nodes, (_, i) => (spent[i] ? 1 : 0)),
    cap,
    parent,
    wall,
    runLines: lines.map((L) => ({ axis: L.axis, n: L.n, p: L.p, a0: Math.min(...L.pieces.map((q) => q.a0)), a1: Math.max(...L.pieces.map((q) => q.a1)), top: Math.max(...L.pieces.map((q) => q.s.box.max.y)), ids: L.pieces.map((q) => q.s.id) })),
    route(i: number) {
      const out: CNode[] = [];
      for (let k = i; k >= 0; k = parent[k]) out.unshift(nodes[k]);
      return out;
    },
    takeOffs(near: (n: CNode) => boolean) {
      // (1: its whole way is on the near side; 2: it is not)
      const side = new Uint8Array(nodes.length);
      const stays = (i: number): boolean => {
        const way: number[] = [];
        let k = i;
        while (k >= 0 && !side[k]) way.push(k), (k = parent[k]);
        let ok = k < 0 || side[k] === 1;
        for (const q of way.reverse()) side[q] = (ok = ok && near(nodes[q])) ? 1 : 2;
        return side[i] === 1;
      };
      const out = new Set<number>();
      // (a touched cap over the line is a landing too: what is reached from it has its parent past the line already)
      nodes.forEach((n, i) => { if ((reached[i] || spent[i]) && parent[i] >= 0 && !near(n) && stays(parent[i])) out.add(parent[i]); });
      return [...out].map((i) => nodes[i]);
    },
    hopsOver(near: (n: CNode) => boolean) {
      const past = Uint8Array.from(nodes, (n) => (near(n) ? 0 : 1));
      // (how many places past the line stand in a box of cells, at once: most places are too far from it for any hop)
      const sum = new Int32Array((nx + 1) * (nz + 1));
      for (let r = 0; r < nz; r++) for (let c = 0; c < nx; c++) {
        let q = 0;
        for (const j of cell[r * nx + c]) q += past[j];
        sum[(r + 1) * (nx + 1) + c + 1] = q + sum[r * (nx + 1) + c + 1] + sum[(r + 1) * (nx + 1) + c] - sum[r * (nx + 1) + c];
      }
      const within = (x: number, z: number, r: number): boolean => {
        const cl = (v: number, m: number) => Math.max(0, Math.min(m, v));
        const [c0, c1] = [cl(Math.floor((x - r - dom.x0) / C), nx), cl(Math.ceil((x + r - dom.x0) / C), nx)];
        const [r0, r1] = [cl(Math.floor((z - r - dom.z0) / C), nz), cl(Math.ceil((z + r - dom.z0) / C), nz)];
        return sum[r1 * (nx + 1) + c1] - sum[r0 * (nx + 1) + c1] - sum[r1 * (nx + 1) + c0] + sum[r0 * (nx + 1) + c0] > 0;
      };
      const runs = new Map<string, boolean>(); // (the same launch, the same answer)
      const byAir = (ui: number): boolean => {
        const u = nodes[ui];
        const R = u.z > pz || gear(ui, spent[ui] ?? []).ph ? RP : R0;
        if (!within(u.x, u.z, R + 1)) return false;
        const cu = Math.floor((u.x - dom.x0) / C);
        const ru = Math.floor((u.z - dom.z0) / C);
        const barred: number[] = []; // (what a wall refused: round its end, once no straight line will do)
        for (let rr = Math.max(0, ru - R); rr <= Math.min(nz - 1, ru + R); rr++) for (let cc = Math.max(0, cu - R); cc <= Math.min(nx - 1, cu + R); cc++) {
          if ((cc - cu) ** 2 + (rr - ru) ** 2 > R * R) continue;
          for (const vi of cell[rr * nx + cc]) if (past[vi]) {
            if (flies(ui, vi, spent[ui] ?? [])) return true;
            if (byWall) barred.push(vi);
          }
        }
        const look = lookFrom(u);
        return barred.some((vi) => fliesRound(ui, vi, spent[ui] ?? [], look));
      };
      const byRun = (ui: number): boolean => {
        const u = nodes[ui];
        const k = idx(u.x, u.z);
        if (k < 0 || !cellLines[k] || !within(u.x, u.z, WR.run.sprint.length.max + WRAD + 5)) return false;
        for (const li of cellLines[k]!) {
          const q = runAt(ui, li);
          if (!q) continue;
          const key = runKey(li, q, true);
          let hit = runs.get(key);
          if (hit === undefined) runs.set(key, (hit = scanRun(q, (vi) => !past[vi], () => true) || (runBarred && scanRun(q, (vi) => !past[vi], () => true, true))));
          if (hit) return true;
        }
        return false;
      };
      const out: number[] = [];
      for (let i = 0; i < nodes.length; i++) if ((reached[i] || spent[i]) && !past[i] && (byAir(i) || byRun(i))) out.push(i);
      return out;
    },
    chain(i: number) {
      const out: string[] = [];
      for (let k = i; k >= 0 && out.length < 60; k = parent[k]) {
        const n = nodes[k];
        out.unshift(`(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})${n.solid ? ` ${n.solid.tag ?? 'solid'} ${n.solid.id}` : ''}${wall[k] ? ` [wall run along line ${wall[k] - 1}]` : ''}`);
      }
      return out;
    },
    reachedIn(r: Rect) {
      return nodes.filter((n, i) => reached[i] && n.x >= r.x0 && n.x <= r.x1 && n.z >= r.z0 && n.z <= r.z1);
    },
    near(x: number, z: number, r: number) {
      const out: number[] = [];
      const c0 = Math.floor((x - r - dom.x0) / C);
      const c1 = Math.floor((x + r - dom.x0) / C);
      const r0 = Math.floor((z - r - dom.z0) / C);
      const r1 = Math.floor((z + r - dom.z0) / C);
      for (let rr = Math.max(0, r0); rr <= Math.min(nz - 1, r1); rr++)
        for (let cc = Math.max(0, c0); cc <= Math.min(nx - 1, c1); cc++)
          for (const j of cell[rr * nx + cc]) if (Math.hypot(nodes[j].x - x, nodes[j].z - z) <= r) out.push(j);
      return out;
    },
    walkFrom(from: { x: number; z: number; y: number }[]) {
      const seen = new Uint8Array(nodes.length);
      const q: number[] = [];
      for (const f of from) {
        const k = idx(f.x, f.z);
        const i = k < 0 ? -1 : standAt(k, f.y);
        if (i < 0) continue;
        if (!seen[i] && Math.abs(nodes[i].y - f.y) < 1.5) (seen[i] = 1), q.push(i);
      }
      while (q.length) {
        const u = nodes[q.pop()!];
        const cu = Math.floor((u.x - dom.x0) / C);
        const ru = Math.floor((u.z - dom.z0) / C);
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            const rr = ru + dr;
            const cc = cu + dc;
            if (rr < 0 || rr >= nz || cc < 0 || cc >= nx) continue;
            for (const j of cell[rr * nx + cc]) {
              if (seen[j] || cap[j]) continue; // (nobody walks on a cap)
              const dy = nodes[j].y - u.y;
              if (dy > 0.45 || dy < -1.2) continue;
              seen[j] = 1;
              q.push(j);
            }
          }
      }
      const out: number[] = [];
      for (let i = 0; i < nodes.length; i++) if (seen[i]) out.push(i);
      return out;
    },
    runUpAt(i: number, _dx: number, _dz: number) {
      return anyRun(i);
    },
    arcClear(i: number, j: number) {
      return clear(nodes[i], nodes[j], Math.max(3.5, nodes[j].y - nodes[i].y) + 1);
    },
  };
}

/** Points along the layout's walked chain (x, y, z) with their arc length. */
export function pathChain(layout: AscentLayout = ASCENT): { x: number; y: number; z: number; s: number }[] {
  const out: { x: number; y: number; z: number; s: number }[] = [];
  for (const p of layout.paths)
    for (const q of p.points) {
      const last = out[out.length - 1];
      if (last && last.x === q[0] && last.z === q[2]) continue;
      const s = last ? last.s + Math.hypot(q[0] - last.x, q[2] - last.z) : 0;
      out.push({ x: q[0], y: q[1], z: q[2], s });
    }
  return out;
}

/** Whether seal probes start AT their seal (the first within 8 m of its box, in height too: today's chain passed over the journey's
 *  Empress's seal 31 m up): probes elsewhere judge nothing. */
export function probesAtSeal(seal: Box3, probes: { x: number; y: number; z: number }[]): boolean {
  const p = probes[0];
  if (!p) return false;
  const off = (v: number, lo: number, hi: number) => Math.max(lo - v, 0, v - hi);
  return Math.hypot(off(p.x, seal.min.x, seal.max.x), off(p.y, seal.min.y, seal.max.y), off(p.z, seal.min.z, seal.max.z)) <= 8;
}

/** Arc length along the chain of the point nearest (x, z). */
export function chainArc(chain: { x: number; z: number; s: number }[], x: number, z: number): { s: number; d: number } {
  let best = { s: 0, d: Infinity };
  for (let i = 1; i < chain.length; i++) {
    const a = chain[i - 1];
    const b = chain[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const L2 = dx * dx + dz * dz;
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2)) : 0;
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d < best.d) best = { s: a.s + Math.sqrt(L2) * t, d };
  }
  return best;
}

/**
 * THE WALKED CHAIN OF A BUILT LEVEL: its own layout's (`buildAscent` keeps it), moved with the level where it is stretched. The seal
 * probes read today's chain on every level: on the journey, 3 of them in the air past the Empress's seal and none at all past the
 * Ronin's (Sol on #481, the sweep) — the order check judged only the King's seal there. A level built by nobody we know of: today's.
 */
type Chain = ReturnType<typeof pathChain>;
const CHAIN_OF = new WeakMap<Level, Chain>();
export const keepChain = (l: Level, chain: Chain): void => void CHAIN_OF.set(l, chain);
export const chainOfLevel = (l?: Level): Chain => (l ? CHAIN_OF.get(l) : undefined) ?? pathChain();
/** the chain moved with its level (the stretch): each point by its own z, the arc measured again */
export function moveChain(l: Level, dz: (z: number) => number): void {
  let s = 0;
  const from = chainOfLevel(l);
  const out: Chain = [];
  for (const q of from) {
    const p = { ...q, z: q.z + dz(q.z) };
    const last = out[out.length - 1];
    if (last) s += Math.hypot(p.x - last.x, p.z - last.z);
    out.push({ ...p, s });
  }
  keepChain(l, out);
}

/** Probe points on the way on past a seal of `level`: its chain from 2 m to 40 m beyond it (x, y, z); with `next` all the way: to just before
 *  the next seal, or with null to the road's end. */
export function beyondSeal(seal: Box3, level?: Level, next?: Box3 | null): { x: number; y: number; z: number }[] {
  const chain = chainOfLevel(level);
  const s0 = chainArc(chain, (seal.min.x + seal.max.x) / 2, (seal.min.z + seal.max.z) / 2).s;
  const out: { x: number; y: number; z: number }[] = [];
  const end = next === undefined ? s0 + 40 : next ? chainArc(chain, (next.min.x + next.max.x) / 2, (next.min.z + next.max.z) / 2).s - 4 : chain[chain.length - 1].s;
  for (let s = s0 + 2; s <= Math.max(s0 + 40, end); s += 2)
    for (let i = 1; i < chain.length; i++)
      if (chain[i].s >= s) {
        const a = chain[i - 1];
        const b = chain[i];
        const t = (s - a.s) / Math.max(1e-6, b.s - a.s);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
        break;
      }
  return out;
}
