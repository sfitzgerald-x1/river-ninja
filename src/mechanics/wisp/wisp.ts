// WISPS — the Hollow Ronin's ghost ninjas (the user: "wisp enemies, that are ghost ninjas … They will spawn in the ronin
// fight and assist"; and "while fragile, they should still pose a threat, light striking from a distance with a charge
// attack. Requiring you to keep them at bay"). The Mechanics Lead's ruled kit:
//
//  - RUNTIME ACTORS of his fight (ids from ctx.nextId, `summonedBy` = his id): never a level spawn, never a kill, never
//    fodder (no heart pip, no streak, no finisher). They DISSOLVE (0.4 s, no corpse) when killed, at his death, his
//    disengage / reset and the player's death.
//  - THE COUNT (WispCoven, below): after the breath that follows his half-health beat, every escort phantom already dead
//    rises as a wisp from where it fell, in turn; if none is dead, ONE free wisp rises anyway (it counts as the first
//    phantom's); a phantom killed later rises WISP.coven.laterDelay s after its death. Each phantom once: ≤ 3 a fight;
//    at most WISP.coven.maxAlive at once (a third waits).
//  - EVERY RISE IS MARKED ('wispRise', a disc) for WISP.rise.time before the wisp can act; while its presence is below
//    0.5 it can neither be hit nor hurt.
//  - LIGHT AND FRAGILE: 1 hp, any applied hit dissolves it. It DRIFTS (hovers, passes over anything ≤ 0.8 m, goes round
//    taller pieces), never teleports, never touches the squad's teleport lock, has no body contact.
//  - ONE ATTACK, A MARKED CHARGE: it HANGS BACK 7–10 m from the player (circling at drift speed; backing off at drift
//    speed if he comes within 5 m); its WINDUP (0.8 s) publishes 'wispStrike' with both ends fixed — the lane a → b
//    (b 1.2 m short of the player) and the cut wedge at b; the DASH (no damage, stops at any body in the lane); the CUT,
//    planted, one live tick, only a body inside the DRAWN wedge is hit (1 pip, through deliverHit); a 1.2 s open
//    RECOVERY where it stopped; 4.0 s before the next windup. Killing it before the cut calls the charge off
//    (`groundTellCancel`). One wisp winds up or dashes at a time; the cut lands under the squad's slash spacing; no
//    windup starts while his string or feint is live or during the beat, and a charge whose cut would fall within the
//    slash spacing of one of his planned cuts is called off.
import type { Actor, AnimState, CharacterView, HitInfo, HitResult, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { clamp, closestPointOnBox, distXZ, forwardFromYaw } from '../../core/math';
import { solidOverlaps } from '../../core/physics';
import { hazardAt, type Squad } from '../enemies';
import { TACTICS } from '../enemies/tactics';
import { intervalAllows } from '../phantom';
import { battleOf, closedGround, edgeBetween, inArena, nearestInArena, standsBy } from '../shared/battle';
import { StallClock } from '../shared/stallClock';
import { findLevelRiseSpot, GhostWallRouter } from './wallRoute';
import { cemeteryGraves } from './cemeteryGraves';
import { deliverHit, makeHit } from '../shared/damage';
import { boxInWedge, facingWedge, hostileTo, swipePlaneNormal, targetsInWedge, type Wedge } from '../shared/hitbox';
import { isUnstandableTop, onCapAt } from '../shared/kinematics';
import { inPicture, stealthOf } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { TURN } from '../shared/turn';
import { emitGroundTellEnd, LIT_FLARE, padField, WEDGE_PAD } from '../boss/groundTells';

const TICK = FIXED_DT;

/** The wisp's numbers (the Lead's ruling, 2026-12-20). Bench give-backs, in order: maxAlive 2 → 1, then
 *  charge.cooldown 4.0 → 6.0, then charge.windup. */
export const WISP = {
  radius: BODY_SIZE.ninja.radius,
  height: BODY_SIZE.ninja.height,
  chest: 1.1,
  /** Between charges: its distance band from the player, the back-off radius, its drift speed (m/s) and how fast it
   *  circles him while in the band (never at rest in sight of him). */
  hover: { min: 7, max: 10, ideal: 8.5, backOff: 5, drift: 3.0, orbit: 1.2 },
  /** It passes over anything this tall above its ground (graves, steps, low walls); taller pieces it goes round. */
  overStep: 0.8,
  rise: { time: 1.2, markRadius: 1.0, hittablePresence: 0.5 },
  dissolve: 0.4,
  charge: {
    /** (the Lead's ruling after the screens: 0.8 → 0.5 s) */
    windup: 0.5,
    /** its cut never lands sooner than this after the tell's first tick (a short lane waits planted): the wedge is on
     *  the ground ≥ 1.0 s before it can hurt */
    minWarning: 1.0,
    /** dash speed (m/s): a 7.2 m lane in 0.45 s */
    speed: 16,
    minLen: 4,
    /** (reaches a lead-aimed point from the back of its 7–10 m band: 10 m + a walker's 2 m lead − the 1.2 m short) */
    maxLen: 11.5,
    /** b stops this far short of where the player stood */
    short: 1.2,
    /** (the review of fd9120d, item 1: a perpendicular step begun 0.4 s after the mark, from a standing start, clears the
     *  cut with ≥ 0.2 m to spare wherever in the wedge he stood): 1.5 m, ± 20° — the cut's sector is 0.44 m to either
     *  side of the lane at 1.2 m from its apex (where it aims him), 0.55 m at its tip; his body (0.35 m) must clear it */
    radius: 1.5,
    halfAngleDeg: 20,
    /** ticks planted before the cut's contact */
    plantTicks: 5,
    /** the cut's whole animation (contact on tick plantTicks) */
    cutTicks: 16,
    /** two marks of one wisp are at least this far apart (a called-off charge does not strobe) */
    markGap: 2.0,
    damage: 1,
    knockback: 4,
    recover: 1.2,
    /** (the Lead's ruling: two on the field, each charging about as often as one did at 6.0 s) — from the start of its
     *  last DASH (a called-off charge does not restart it) */
    cooldown: 8.0,
    /** after a rise, before its first windup */
    first: 0.6,
    /** (the Lead's knob) b is placed where the player is HEADING at the contact: his position + his velocity × the time to
     *  contact, the lead clamped to `leadMax` m and to free court floor, then `short` m short of it along a → b */
    leadAim: true,
    leadMax: 4,
  },
  /** `giveWay` (a battle's wisps only): s without a place to rise after which one takes any valid place, however near him. `firstAway`: m from
   *  him at least, the first one of a battle with an `opening`. */
  coven: { maxAlive: 2, spacing: 0.75, laterDelay: 3.0, minFromPlayer: 3, giveWay: 5, firstAway: 8 },
};

/** What a wisp needs of its summoner (the Hollow Ronin). */
export interface WispHost {
  readonly id: number;
  alive(): boolean;
  /** His string or feint is live (first mark to last cut), or the beat: no windup starts. */
  wispQuiet(): boolean;
  /** Sim times of his cuts still to land (the reserved one and his string's later ones). */
  plannedCuts(): readonly number[];
  /** Inside his court and clear of his gate box (with its margin): where a wisp may be. */
  wispInCourt(p: Vec3): boolean;
  wispSquad(): Squad | null;
  /** (a battle, not a master) its group: its wisps are its members, on its ground (shared/battle.ts) */
  readonly battleGroup?: number;
  /** Garden wisps share the blade turn and ask for a pressing place except in close quarters.
   *  They respect the ground and stand-by orders in either case. */
  readonly garden?: true;
  /** Only a garden keeper with a ground of its own. An uprooted wisp flies back to the nearest edge of that ground. */
  readonly actGround?: readonly Box3[];
}
/** Whoever raised a wisp (the WispCoven; the garden's GardenWisps): the one charge claim, and how it charges. */
export interface WispFlock {
  readonly leadAim: boolean;
  /** s */
  readonly windup: number;
  chargeFree(w: WispActor): boolean;
  claimCharge(w: WispActor): void;
  /** Its charge is over, in this very step (`now`): the claim and the shared turn are free. */
  releaseCharge(w: WispActor, now: number): void;
}
/** Where one without a place near him holds off (shared/turn.ts), m from him. */
const RING = { ...TURN.ring, ideal: (TURN.ring.min + TURN.ring.max) / 2 };

type Seq = 'rise' | 'hover' | 'windup' | 'dash' | 'cut' | 'recover' | 'dissolve' | 'gone';

/** Can a wisp's body be at `p` (feet on the ground under it)? In the court, on real ground (never a trunk or ward top),
 *  its body clear of solids, no hazard, no kill volume, no deep water. */
/** No solid's BOX overlaps `b` (a cylinder counted by its box: the conservative reading; 2 mm of skin) and no terrain rises into it. */
export function clearOf(ctx: SimContext, b: Box3, near?: Near): boolean {
  // (physics forgives a millimetre of overlap; a wisp's clearance does not: 2 mm of skin on every side)
  const k: Box3 = { min: { x: b.min.x - SKIN, y: b.min.y, z: b.min.z - SKIN }, max: { x: b.max.x + SKIN, y: b.max.y, z: b.max.z + SKIN } };
  if (!(near ? ctx.physics.isFreeAmong(near.solids, near.n, k) : ctx.physics.isFree(k))) return false;
  // (querySolids reads a cylinder by its round shape: ask a wider box, then test each candidate's BOX)
  const wide: Box3 = { min: { x: k.min.x - 0.5, y: k.min.y, z: k.min.z - 0.5 }, max: { x: k.max.x + 0.5, y: k.max.y, z: k.max.z + 0.5 } };
  const list = near ? near.solids : ctx.physics.querySolids(wide), n = near ? near.n : list.length;
  for (let i = 0; i < n; i++) {
    const o = list[i].box;
    if (o.min.x < k.max.x && o.max.x > k.min.x && o.min.y < k.max.y && o.max.y > k.min.y && o.min.z < k.max.z && o.max.z > k.min.z && (!near || solidOverlaps(list[i], wide))) return false;
  }
  return true;
}
const SKIN = 0.002;
/** The solids near a piece of a lane, fetched once for all its samples (one every 4 cm). Good for that piece, in this step. */
export interface Near {
  readonly solids: Solid[];
  n: number;
}
const NEAR: Near = { solids: [], n: 0 };
const NEAR_BOX: Box3 = { min: { x: 0, y: -1e6, z: 0 }, max: { x: 0, y: 1e6, z: 0 } };
/** All solids within `m` of the straight way between two points, and as far beyond it as `clearOf` looks. */
function nearWay(ctx: SimContext, x0: number, z0: number, x1: number, z1: number, m: number): Near {
  const r = m + 0.5 + SKIN + 0.01;
  NEAR_BOX.min.x = Math.min(x0, x1) - r;
  NEAR_BOX.min.z = Math.min(z0, z1) - r;
  NEAR_BOX.max.x = Math.max(x0, x1) + r;
  NEAR_BOX.max.z = Math.max(z0, z1) + r;
  NEAR.n = ctx.physics.queryInto(NEAR_BOX, NEAR.solids);
  return NEAR;
}
const G: { y: number; solid: Solid | null } = { y: 0, solid: null };
function ground(ctx: SimContext, near: Near | undefined, x: number, z: number, fromY: number): { y: number; solid: Solid | null } {
  if (!near) return ctx.physics.groundHeight(x, z, fromY, G);
  G.y = ctx.physics.groundHeightAmong(near.solids, near.n, x, z, fromY, G);
  return G;
}
export function ghostSpotOk(ctx: SimContext, host: WispHost, p: Vec3, near?: Near): boolean {
  if (!host.wispInCourt(p)) return false;
  const g = ground(ctx, near, p.x, p.z, p.y + 0.2);
  if (!Number.isFinite(g.y) || Math.abs(g.y - p.y) > 0.15) return false;
  if (isUnstandableTop(g.solid)) return false;
  if (onCapAt(ctx.physics, p.x, g.y, p.z, WISP.radius, WISP.height)) return false; // (#470: the full footprint on a slideTop cap — the shared probe, not the centre sample)
  const R = WISP.radius;
  // (it hovers: anything up to overStep under any part of it is passed over — only its body above that must be clear)
  const box: Box3 = { min: { x: p.x - R, y: p.y + WISP.overStep, z: p.z - R }, max: { x: p.x + R, y: p.y + WISP.height - 0.05, z: p.z + R } };
  if (!clearOf(ctx, box, near)) return false;
  if (hazardAt(ctx.physics, p) || ctx.physics.inZone(box, 'killVolume') || ctx.physics.inZone(box, 'deepWater')) return false;
  return true;
}

/** The ground a drifting wisp would hover over at (x, z), coming from feet height `fromY`: the highest support no more
 *  than WISP.overStep above it, its body clear there. Null = blocked (a taller piece, a hazard, out of the court). */
export function ghostStep(ctx: SimContext, host: WispHost, fromY: number, x: number, z: number, near?: Near): Vec3 | null {
  const g = ground(ctx, near, x, z, fromY + WISP.overStep + 0.05);
  if (!Number.isFinite(g.y) || fromY - g.y > 3) return null;
  const p = { x, y: g.y, z };
  return ghostSpotOk(ctx, host, p, near) ? p : null;
}

/** Its body's box with its feet at `p` (from its overStep clearance up: anything lower under it is hovered over). */
function bodyBox(p: Vec3): Box3 {
  const R = WISP.radius;
  return { min: { x: p.x - R, y: p.y + WISP.overStep, z: p.z - R }, max: { x: p.x + R, y: p.y + WISP.height - 0.05, z: p.z + R } };
}
/** Its body SWEPT from `from` to `to` touches no solid taller than its clearance: the box enclosing its body at both
 *  ends of every piece of ≤ SWEEP m (conservative: it contains the true swept volume). */
export function sweptBodyClear(ctx: SimContext, from: Vec3, to: Vec3, near?: Near): boolean {
  const n = Math.max(1, Math.ceil(distXZ(from, to) / SWEEP));
  let p0 = from;
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    const p1 = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t };
    const b0 = bodyBox(p0);
    const b1 = bodyBox(p1);
    // the floor under the piece every ≤ 4 cm (a sliver of lower floor between two tops lowers its body there)
    let low = Math.min(p0.y, p1.y);
    const m = Math.ceil(distXZ(p0, p1) / 0.04);
    let gy = p0.y;
    for (let i = 1; i < m; i++) {
      const u = i / m;
      const g = ground(ctx, near, p0.x + (p1.x - p0.x) * u, p0.z + (p1.z - p0.z) * u, gy + WISP.overStep + 0.05);
      if (!Number.isFinite(g.y)) return false;
      gy = g.y;
      low = Math.min(low, g.y);
    }
    const u: Box3 = {
      min: { x: Math.min(b0.min.x, b1.min.x), y: low + WISP.overStep, z: Math.min(b0.min.z, b1.min.z) },
      max: { x: Math.max(b0.max.x, b1.max.x), y: Math.max(b0.max.y, b1.max.y), z: Math.max(b0.max.z, b1.max.z) },
    };
    if (!clearOf(ctx, u, near)) return false;
    p0 = p1;
  }
  return true;
}
/** A drift / dash step from `from` toward (x, z): the ghostStep there AND its body swept clear on the way. */
export function ghostMove(ctx: SimContext, host: WispHost, from: Vec3, x: number, z: number, near?: Near): Vec3 | null {
  const q = ghostStep(ctx, host, from.y, x, z, near);
  return q && sweptBodyClear(ctx, from, q, near) ? q : null;
}
const SWEEP = 0.2;
/** m of a lane whose solids are fetched together. */
const STRETCH = 3;

/** THE ONE PREDICATE for a charge (the choice of a charge and the tests use it): from `a` along `yaw` for `len` m —
 *  (ii) its BODY swept along the whole lane in pieces of ≤ 0.2 m (at hover height, its radius) touches no solid taller
 *  than its 0.8 m clearance, every step a drift step it could take, and never leaves his court (inside the seal box);
 *  (i) EVERY point of the cut's wedge at the lane's end — its interior and its whole boundary, as polar cells of ≤ 0.2 m,
 *  each cell's enclosing box tested (conservative) — lies in his court, on floor within the clearance of b, and in no
 *  solid between that clearance and its height. Returns b, or null. */
export function chargeIsClear(ctx: SimContext, host: WispHost, a: Vec3, yaw: number, len: number): Vec3 | null {
  const f = forwardFromYaw(yaw);
  const n = Math.max(1, Math.ceil(len / SWEEP));
  let prev: Vec3 = a;
  let near: Near | undefined;
  let until = -1;
  for (let k = 1; k <= n; k++) {
    const s = (k / n) * len;
    if (s > until) {
      until = Math.min(len, ((k - 1) / n) * len + STRETCH);
      near = nearWay(ctx, prev.x, prev.z, a.x + f.x * until, a.z + f.z * until, WISP.radius);
    }
    const q = ghostMove(ctx, host, prev, a.x + f.x * s, a.z + f.z * s, near);
    if (!q) return null;
    prev = q;
  }
  const b = prev;
  return wedgeIsClear(ctx, host, b, yaw) ? b : null;
}
/** (i) above: the wedge from `b` along `yaw` (WISP.charge.radius, ± halfAngleDeg) on free court floor. */
export function wedgeIsClear(ctx: SimContext, host: WispHost, b: Vec3, yaw: number): boolean {
  const R = WISP.charge.radius;
  const half = (WISP.charge.halfAngleDeg * Math.PI) / 180;
  const nr = Math.max(1, Math.ceil(R / SWEEP));
  const na = Math.max(1, Math.ceil((2 * half * R) / SWEEP));
  const pt = (i: number, j: number): Vec3 => {
    const r = (R * i) / nr;
    const th = yaw - half + (2 * half * j) / na;
    return { x: b.x + Math.sin(th) * r, y: b.y, z: b.z + Math.cos(th) * r };
  };
  const near = nearWay(ctx, b.x, b.z, b.x, b.z, R);
  // the grid's points (every cell corner, the boundary included): in the court, on floor within the clearance of b
  for (let i = 0; i <= nr; i++)
    for (let j = 0; j <= na; j++) {
      const p = pt(i, j);
      if (!host.wispInCourt(p)) return false;
      const g = ground(ctx, near, p.x, p.z, b.y + WISP.overStep + 1e-3);
      if (!Number.isFinite(g.y) || Math.abs(g.y - b.y) > WISP.overStep + 1e-6) return false;
      if (i === 0) break;
    }
  // every cell (its four corners and its outer arc's middle, enclosed): no solid from the clearance to its height
  const y0 = b.y + WISP.overStep + 1e-3;
  const y1 = b.y + WISP.height;
  for (let i = 0; i < nr; i++)
    for (let j = 0; j < na; j++) {
      const ps = [pt(i, j), pt(i, j + 1), pt(i + 1, j), pt(i + 1, j + 1)];
      const r1 = (R * (i + 1)) / nr;
      const thm = yaw - half + (2 * half * (j + 0.5)) / na;
      ps.push({ x: b.x + Math.sin(thm) * r1, y: b.y, z: b.z + Math.cos(thm) * r1 });
      let x0 = Infinity,
        x1 = -Infinity,
        z0 = Infinity,
        z1 = -Infinity;
      for (const q of ps) {
        x0 = Math.min(x0, q.x);
        x1 = Math.max(x1, q.x);
        z0 = Math.min(z0, q.z);
        z1 = Math.max(z1, q.z);
      }
      if (!clearOf(ctx, { min: { x: x0 - 1e-3, y: y0, z: z0 - 1e-3 }, max: { x: x1 + 1e-3, y: y1, z: z1 + 1e-3 } }, near)) return false;
    }
  return true;
}

let tellSeq = 1;

/** THE BLOCKED-WISP GATE's MARGIN (m): a blocked wisp's tell is cancelled only when its two wedges are PROVABLY apart by at
 *  least this much (the Lead's ruling on the boss reviewer's read of 4ce8e176: when in doubt it is main). Larger than every
 *  approximation in the test, each stated with its size:
 *  - the sectors are polygons with their arcs at 2° chords: a chord lies inside its arc by at most its sagitta,
 *    R(1 − cos 1°) = 2.3e-4 m at R 1.5 m — on both wedges, ≤ 4.6e-4 m of gap the polygons may over-state;
 *  - the hit test (`boxInWedge`) never accepts a box that does not touch the closed sector (its straight-edge, arc-point,
 *    footprint-point and apex tests are each exact contacts; its angle tolerance is 1e-9 rad ≈ 1.5e-9 m at R) — so a
 *    proven geometric gap is a proven miss;
 *  - the body: the player's box is BODY_SIZE.player.radius in half-width in every pose (Motor.bounds), at most
 *    BODY_SIZE.player.height tall;
 *  - only edge normals of the two hulls are tried as separating axes: a conservative test (it may fail to prove a real
 *    gap, never prove a false one);
 *  - float error: ~1e-12 m at these coordinates.
 *  1 cm is ~20× the largest.
 *  STATED LIMIT (the Lead's wording, e3c890cf): a lit tell with nothing hittable is possible only while the gap is under
 *  about 1 cm. The separation test tries the hulls' edge normals, 2° apart near the arc (its 2° chords), so the nearest is
 *  at most 1° from the true separating direction: a gap g shows at least g·cos 1° − R(1 − cos 1°) on it (R = 1.5 m, the
 *  arc's curvature) — certainly recognised from (1 cm + R(1 − cos 1°)) / cos 1° = 10.23 mm, and possibly unrecognised just
 *  above 10 mm (measured: a diagonal lane's gap is first recognised at 10.010 mm; the boss reviewer's probe LIT at
 *  10.0005 mm, harmless). It errs the safe way: lit and harmless, never a lost hit. */
export const BLOCKED_GAP = 0.01;
/** The gate's switch (tests only: its pin compares the wisp's timeline with the gate off — main's plant). */
export const BLOCKED_GATE = { on: true };
/** Are the two wedges PROVABLY apart for one body (an axis-aligned XZ box of half-size `r`, at most `h` tall — the hit
 *  test's own shape)? A box overlaps a wedge exactly when its centre lies in the wedge grown by the box; two such regions
 *  are apart exactly when one wedge is apart from the other grown by twice the box. Proven when the height bands leave
 *  ≥ `gap` m more than a body's height between them, or a separating axis (an edge normal of either hull) shows ≥ `gap`
 *  m of clear space. Anything else — touching, overlapping, or a gap the test cannot prove — is NOT apart. */
export function wedgesProvablyApart(w1: Wedge, w2: Wedge, r: number, h: number, gap = BLOCKED_GAP): boolean {
  const lo1 = w1.yMin ?? w1.center.y - w1.halfHeight, hi1 = w1.yMax ?? w1.center.y + w1.halfHeight;
  const lo2 = w2.yMin ?? w2.center.y - w2.halfHeight, hi2 = w2.yMax ?? w2.center.y + w2.halfHeight;
  if (Math.max(lo1, lo2) - Math.min(hi1, hi2) >= h + gap) return true;
  const poly = (w: Wedge): { x: number; z: number }[] => {
    const mid = Math.atan2(w.dir.x, w.dir.z);
    const half = Math.min(w.arc, Math.PI) / 2;
    const n = Math.max(2, Math.ceil((2 * half) / (Math.PI / 90))); // (2° chords)
    const pts = [{ x: w.center.x, z: w.center.z }];
    for (let i = 0; i <= n; i++) {
      const a = mid - half + (2 * half * i) / n;
      pts.push({ x: w.center.x + Math.sin(a) * w.radius, z: w.center.z + Math.cos(a) * w.radius });
    }
    return pts;
  };
  const hull = (ps: { x: number; z: number }[]): { x: number; z: number }[] => {
    const p = [...ps].sort((a, b) => a.x - b.x || a.z - b.z);
    const cross = (o: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
    const lower: typeof p = [], upper: typeof p = [];
    for (const q of p) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
      lower.push(q);
    }
    for (const q of [...p].reverse()) {
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
      upper.push(q);
    }
    return lower.slice(0, -1).concat(upper.slice(0, -1));
  };
  const a = hull(poly(w1).flatMap((q) => [{ x: q.x - 2 * r, z: q.z - 2 * r }, { x: q.x + 2 * r, z: q.z - 2 * r }, { x: q.x - 2 * r, z: q.z + 2 * r }, { x: q.x + 2 * r, z: q.z + 2 * r }]));
  const b = hull(poly(w2));
  for (const P of [a, b])
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length];
      let nx = -(q.z - p.z), nz = q.x - p.x;
      const L = Math.hypot(nx, nz);
      if (L < 1e-12) continue;
      nx /= L;
      nz /= L;
      let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
      for (const v of a) {
        const d = v.x * nx + v.z * nz;
        if (d < amin) amin = d;
        if (d > amax) amax = d;
      }
      for (const v of b) {
        const d = v.x * nx + v.z * nz;
        if (d < bmin) bmin = d;
        if (d > bmax) bmax = d;
      }
      if (bmin - amax >= gap || amin - bmax >= gap) return true;
    }
  return false;
}

export class WispActor implements Actor {
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  groupId: number | undefined;
  readonly pos: Vec3;
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  /** No body while it cannot be hit (rising below presence 0.5, dissolving): nothing lands on it, nothing collides.
   *  While it can be hit it HAS a body — a thrown shuriken treats a `noBodyContact` actor as bodyless and flies through
   *  it (combat/drop.bodyless), which made every shuriken at a wisp a miss (the Lead's screens: 193 throws, 0 hits). It
   *  never applies separation itself (it is never pushed); a player walking into a risen wisp bumps it. */
  get noBodyContact(): boolean {
    return !this.hittable();
  }
  private seq: Seq = 'rise';
  private t = 0;
  private presence = 0;
  private cooldown: number = WISP.charge.first;
  private orbitDir: 1 | -1;
  private anim: AnimState = 'rise';
  private animTime = 0;
  private animProgress = 0;
  // the charge in progress
  private tellId = 0;
  private tellAt = 0;
  private a: Vec3 | null = null;
  private b: Vec3 | null = null;
  private laneYaw = 0;
  private dashLen = 0;
  private dashT = 0;
  private dangerStart = 0;
  private contactAt = 0;
  private cutStart = 0;
  private struck = false;
  /** (the captain's reviewer on #464) its cut, from where it stopped, PROVABLY hurts nowhere inside its published wedge: its
   *  tell was cancelled at the plant and its contact makes no cut. Per charge: set at each plant. */
  private cutHarmless = false;
  /** the tell id of the last charge whose tell was cancelled as harmless at its plant (0 = none) */
  harmlessTellId = 0;
  private stoppedAt: Vec3 | null = null;
  /** its published marks not yet resolved (the rise; the charge): tellId → the sim time its danger would start. Every
   *  exit cancels those still before it (one place: cancelMarks) */
  private readonly marks = new Map<number, number>();
  private lastMarkAt = -Infinity;
  private blockedSightT = 0;
  private sightShut = false;
  private readonly wallRouter = new GhostWallRouter();
  get wallRouteUses(): number { return this.wallRouter.uses; }
  /** Candidate places/steps refused by `inArena`. */
  arenaRefused = 0;
  private readonly stallClock = new StallClock(2.5, 5.0);
  private stallRisePending = false;
  /** Counter: how many stall-rises onto the player's level this wisp has performed. */
  stallRises = 0;
  /** Physics probes spent by the last `findLevelRiseSpot` call (<= 400). */
  lastRiseProbes = 0;
  /** where it rose: it waits there while it stands by */
  private readonly post: Vec3;
  private now = 0;
  /** Counters (bench / tests). */
  readonly stats = { charges: 0, calledOff: 0, harmless: 0, landed: 0, cuts: 0, inWedge: 0, evaded: 0, killedBy: null as null | 'sword' | 'shuriken' | 'other' | 'dissolve' };

  constructor(
    readonly id: number,
    public host: WispHost,
    at: Vec3,
    private coven: WispFlock,
    /** the phantom it rose from (null: the free wisp) */
    readonly fromPhantom: number | null,
    faceTo: Vec3,
  ) {
    this.groupId = host.battleGroup;
    this.pos = { ...at };
    this.post = { ...at };
    this.yaw = yawToward(at, faceTo);
    this.orbitDir = id % 2 ? 1 : -1;
  }

  // ---------------------------------------------------------------- Actor basics
  bounds(): Box3 {
    const R = WISP.radius;
    return { min: { x: this.pos.x - R, y: this.pos.y, z: this.pos.z - R }, max: { x: this.pos.x + R, y: this.pos.y + WISP.height, z: this.pos.z + R } };
  }
  private hittable(): boolean {
    return this.seq !== 'dissolve' && this.seq !== 'gone' && this.presence >= WISP.rise.hittablePresence - 1e-9;
  }
  /** A target (lockable, hittable) only while its presence is ≥ 0.5 and it is not dissolving. */
  alive(): boolean {
    return this.hittable();
  }
  gone(): boolean {
    return this.seq === 'gone';
  }
  /** Not gone and not dissolving (it counts toward the coven's maxAlive, risen or rising). */
  active(): boolean {
    return this.seq !== 'dissolve' && this.seq !== 'gone';
  }
  /** Holds the coven's charge claim (winding up, dashing, or planted before its cut). */
  charging(): boolean {
    return this.seq === 'windup' || this.seq === 'dash' || (this.seq === 'cut' && !this.struck);
  }
  currentSeq(): Seq {
    return this.seq;
  }
  hp(): number {
    return this.hittable() ? 1 : 0;
  }
  maxHp(): number {
    return 1;
  }
  awareness(): 'alert' {
    return 'alert';
  }
  canBeAssassinatedBy(): boolean {
    return false;
  }
  /** The charge's published tell (tests / debug): lane a → b, the cut wedge at b. */
  tell(): { tellId: number; a: Vec3; b: Vec3; yaw: number; dangerStart: number; at: number } | null {
    return this.a && this.b && (this.seq === 'windup' || this.seq === 'dash' || this.seq === 'cut') ? { tellId: this.tellId, a: { ...this.a }, b: { ...this.b }, yaw: this.laneYaw, dangerStart: this.dangerStart, at: this.tellAt } : null;
  }

  receiveHit(hit: HitInfo, ctx: SimContext): HitResult {
    if (!this.hittable()) return { applied: false, damage: 0, killed: false };
    const k = hit.kind as string;
    this.stats.killedBy = k === 'shuriken' || k === 'fireBolt' ? 'shuriken' : k === 'swipe' || k === 'heavy' || k === 'launcher' || k === 'sprintSlash' || k === 'legSweep' || k === 'chargeSpin' || k === 'finisher' ? 'sword' : 'other';
    this.dissolve(ctx);
    // ONE hit and it dissolves — never a kill (its summoner's power, not fodder: CharacterView.summonedBy)
    return { applied: true, damage: 1, killed: false };
  }

  /** Fade out now (a hit, the fight's end): harmless and untargetable from this tick; a charge not yet lit is called off. */
  /** Handover from ambient cemetery ghosts into the Hollow Ronin's fight: preserves an active rise,
   *  cancels any open windup/dash/cut, releases old flock/turn bindings, and rebinds host + coven. */
  rebind(host: WispHost, coven: WispFlock, ctx: SimContext): void {
    if (this.seq === 'dissolve' || this.seq === 'gone') return;
    if (this.seq === 'windup' || this.seq === 'dash' || this.seq === 'cut') {
      this.callOffTell(ctx);
      this.cancelMarks(ctx);
      this.coven.releaseCharge(this, ctx.time);
      this.a = this.b = null;
      this.seq = 'hover';
      this.t = 0;
      this.cooldown = Math.max(this.cooldown, WISP.charge.first);
    } else {
      this.coven.releaseCharge(this, ctx.time);
    }
    this.host.wispSquad()?.leave(this.id);
    this.host = host;
    this.coven = coven;
    this.groupId = host.battleGroup;
    host.wispSquad()?.join(this);
  }

  dissolve(ctx: SimContext): void {
    if (this.seq === 'dissolve' || this.seq === 'gone') return;
    this.callOffTell(ctx);
    this.cancelMarks(ctx);
    this.coven.releaseCharge(this, ctx.time);
    if (this.host.garden) this.host.wispSquad()?.turn?.drop(this.id, ctx.time); // (its place near him and in the queue too, not when it has faded)
    if (!this.stats.killedBy) this.stats.killedBy = 'dissolve';
    this.seq = 'dissolve';
    this.t = 0;
  }
  /** Removed at once (its summoner retired from the sim): its live marks are cancelled. */
  remove(ctx: SimContext): void {
    if (this.seq !== 'gone') {
      this.callOffTell(ctx);
      this.cancelMarks(ctx);
    }
    this.seq = 'gone';
    this.coven.releaseCharge(this, ctx.time);
    const sq = this.host.wispSquad();
    if (sq && sq.members.get(this.id) === (this as unknown)) sq.leave(this.id);
  }
  /** The game takes it out of the sim (a battle put back, a resume). */
  retire(ctx: SimContext): void {
    this.remove(ctx);
  }
  /** Publish a mark of its own (a rise, a charge): kept until it resolves or is cancelled. */
  private mark(ctx: SimContext, tellId: number, dangerAt: number): void {
    this.marks.set(tellId, dangerAt);
    this.lastMarkAt = ctx.time;
  }
  private resolveMark(tellId: number): void {
    this.marks.delete(tellId);
  }
  /** Every published mark of its that has not RESOLVED (its own update delivering its cut, or completing its rise):
   *  `groundTellCancel` — by the mark's state, whatever the clock says (a hit on its contact tick, processed before
   *  its update, leaves a mark that will never be delivered: the review of 9310edb, item 1). */
  private cancelMarks(ctx: SimContext): void {
    for (const tellId of this.marks.keys()) ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId });
    this.marks.clear();
  }
  /** (announced tells) its pending marks cancelled now (the player's death); nothing else of it changes */
  settleTells(ctx: SimContext): void {
    this.cancelMarks(ctx);
  }
  /** Its rise, marked on the ground ('wispRise') for WISP.rise.time; cancelled if it ends before it has risen. */
  publishRise(ctx: SimContext): void {
    const tellId = tellSeq++;
    this.riseTell = tellId;
    ctx.events.emit('groundTell', { ownerId: this.id, kind: 'wispRise', a: { ...this.pos }, radius: WISP.rise.markRadius, duration: WISP.rise.time, startTime: ctx.time, tellId, dangerStart: WISP.rise.time });
    this.mark(ctx, tellId, ctx.time + WISP.rise.time);
  }
  private riseTell = 0;

  /** A published charge whose cut has not been delivered: `groundTellCancel` (by its state, not the clock). */
  private callOffTell(ctx: SimContext): void {
    if (!this.a || this.struck) return;
    if (this.marks.has(this.tellId)) {
      ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId: this.tellId });
      this.marks.delete(this.tellId);
    }
    const sq = this.host.wispSquad();
    if (sq) sq.cancelSlash(this.id);
    this.a = this.b = null;
  }
  /** Its battle comes to rest or is won (enemies/battle.ts): an open charge is over at once and the turn free. A cut whose contact tick has come
   *  still lands; a rise goes on. */
  callOff(ctx: SimContext): void {
    this.stallClock.reset();
    this.stallRisePending = false;
    this.wallRouter.clear();
    this.sightShut = false;
    this.blockedSightT = 0;
    if (this.charging() && ctx.time < this.contactAt - 1e-9) this.abandon(ctx);
  }
  private abandon(ctx: SimContext): void {
    this.stats.calledOff++;
    this.callOffTell(ctx);
    this.coven.releaseCharge(this, ctx.time);
    this.setSeq('hover');
  }

  private setSeq(s: Seq): void {
    this.seq = s;
    this.t = 0;
  }

  // ---------------------------------------------------------------- per step
  update(ctx: SimContext): void {
    if (this.seq === 'gone') return;
    if (!this.host.alive()) {
      this.dissolve(ctx);
    }
    const dt = ctx.dt;
    this.now = ctx.time;
    this.t += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.vel.x = 0;
    this.vel.z = 0;
    const p = ctx.player;
    const back = this.host.actGround && this.active() && !this.host.wispInCourt(this.pos) ? this.host.actGround : null;
    if (back && this.charging()) this.abandon(ctx);
    // (asked all through its charge and its recovery too: a place nobody asks for is gone two steps later, and it stands right beside him)
    if (this.host.garden && p?.alive() && (this.charging() || this.seq === 'cut' || this.seq === 'recover')) this.askPlace(ctx, distXZ(this.pos, p.pos), false);
    switch (this.seq) {
      case 'rise':
        this.presence = clamp(this.t / WISP.rise.time, 0, 1);
        if (p && !(this.host.garden && edgeBetween(ctx, this, p))) this.yaw = yawToward(this.pos, p.pos);
        if (this.t >= WISP.rise.time - 1e-9) {
          this.presence = 1;
          this.resolveMark(this.riseTell);
          this.setSeq('hover');
        }
        break;
      case 'hover':
        if (!back) this.hover(ctx);
        break;
      case 'windup':
        this.runWindup(ctx);
        break;
      case 'dash':
        this.runDash(ctx);
        break;
      case 'cut':
        this.runCut(ctx);
        break;
      case 'recover':
        if (this.t >= WISP.charge.recover - 1e-9) {
          this.setSeq('hover');
        }
        break;
      case 'dissolve':
        this.presence = clamp(1 - this.t / WISP.dissolve, 0, 1);
        if (this.t >= WISP.dissolve - 1e-9) {
          this.seq = 'gone';
          const sq = this.host.wispSquad();
          if (sq && sq.members.get(this.id) === (this as unknown)) sq.leave(this.id);
        }
        break;
    }
    if (back) this.flyBack(ctx, back);
    this.updateAnim(dt);
  }

  /** Outside its act, even with him across the edge: only steps back in, still testing the floor, hazards and swept body. */
  private flyBack(ctx: SimContext, ground: readonly Box3[]): void {
    let nearest = this.post;
    for (const box of ground) {
      const q = closestPointOnBox(box, this.pos);
      if (distXZ(this.pos, q) < distXZ(this.pos, nearest)) nearest = q;
    }
    this.yaw = yawToward(this.pos, nearest);
    const d = distXZ(this.pos, nearest);
    this.drift(ctx, this.yaw, WISP.hover.drift, { ...this.host, wispInCourt: (p) => this.host.wispInCourt(p) || distXZ(p, nearest) < d });
  }

  // ---------------------------------------------------------------- hanging back
  private hover(ctx: SimContext): void {
    const p = ctx.player;
    if (!p || !p.alive()) return;
    if (!inArena(ctx.physics, this, this.pos.x, this.pos.z, this.pos.y)) {
      const back = nearestInArena(ctx.physics, this, this.pos);
      if (back) {
        this.wallRouter.clear();
        this.yaw = yawToward(this.pos, back);
        this.drift(ctx, this.yaw, WISP.hover.drift, this.host, back);
        return;
      }
    }
    if (this.host.garden && this.keepsOut(ctx, p)) return;
    const d = distXZ(this.pos, p.pos);
    this.yaw = yawToward(this.pos, p.pos);
    const ready = this.cooldown <= 0 && ctx.time - this.lastMarkAt >= WISP.charge.markGap - 1e-9;
    const ring = this.host.garden ? this.askPlace(ctx, d, ready) : null;
    if (ready && !ring && this.tryWindup(ctx)) {
      this.stallClock.reset();
      this.stallRisePending = false;
      return;
    }
    if (battleOf(ctx.level, this.groupId)?.acts?.length) {
      const offLevel = Math.abs(this.pos.y - p.pos.y) > 1.2;
      const standing = offLevel || (this.sightShut && this.wallRouter.failed(ctx.time));
      if (!standing) this.stallRisePending = false;
      if (this.stallRisePending || this.stallClock.step(ctx.dt, ready && !ring, standing, false)) {
        const res = findLevelRiseSpot(ctx, this.host, this, p, Math.max(1, this.stallClock.attempt));
        if (res.deferred) {
          this.stallRisePending = true;
        } else {
          this.stallRisePending = false;
          this.lastRiseProbes = res.probes;
          if (res.spot) {
            this.wallRouter.clear();
            this.sightShut = false;
            this.blockedSightT = 0;
            this.drift(ctx, yawToward(res.spot, p.pos), 0, this.host, null, res.spot);
            this.yaw = yawToward(this.pos, p.pos);
            this.seq = 'rise';
            this.t = 0;
            this.presence = 0;
            this.stallRises++;
            this.publishRise(ctx);
            return;
          }
        }
      }
    }
    // Wall-bypass via shared ground planner (Lead e4be6b09 / 87cedf9d):
    // ZERO extra ray or probe on open ground! `sightShut` is set only by `tryWindup`'s own LOS check (or when `drift` fails);
    // once shut, re-check LOS only while `sightShut` or `wallRouter.active()`, and run the 3 m probe only after >= 0.5 s.
    if (this.sightShut || this.wallRouter.active()) {
      const inActBattle = !!battleOf(ctx.level, this.groupId)?.acts?.length;
      if (!inActBattle) {
        this.sightShut = false;
        this.blockedSightT = 0;
        this.wallRouter.clear();
      } else {
        const canSee = ctx.physics.lineOfSight(
          { x: this.pos.x, y: this.pos.y + WISP.chest, z: this.pos.z },
          { x: p.pos.x, y: p.pos.y + 1.0, z: p.pos.z },
        );
        if (canSee) {
          this.sightShut = false;
          this.blockedSightT = 0;
          if (this.wallRouter.active()) {
            const dirYaw = yawToward(this.pos, p.pos);
            const f = forwardFromYaw(dirYaw);
            const probe = Math.min(3.0, d);
            if (ghostMove(ctx, this.host, this.pos, this.pos.x + f.x * probe, this.pos.z + f.z * probe)) {
              this.wallRouter.clear();
            } else {
              const wp = this.wallRouter.step(ctx, this.pos, p.pos);
              if (wp) { this.drift(ctx, yawToward(this.pos, wp), WISP.hover.drift); return; }
            }
          }
        } else {
          this.blockedSightT += ctx.dt;
          if (this.blockedSightT >= 0.5 - 1e-9) {
            const dirYaw = yawToward(this.pos, p.pos);
            const f = forwardFromYaw(dirYaw);
            const probe = Math.min(3.0, d);
            const straightFree = !!ghostMove(ctx, this.host, this.pos, this.pos.x + f.x * probe, this.pos.z + f.z * probe);
            if (!straightFree || this.wallRouter.active()) {
              const wp = this.wallRouter.step(ctx, this.pos, p.pos);
              if (wp) {
                this.drift(ctx, yawToward(this.pos, wp), WISP.hover.drift);
                return;
              }
            }
          }
        }
      }
    }
    const { min, max, ideal } = ring ?? WISP.hover;
    // the wish: out to the band (away from him inside backOff / the band's inner edge, toward him beyond its outer edge),
    // circling him while in it — never at rest in his sight
    const ax = (this.pos.x - p.pos.x) / (d || 1);
    const az = (this.pos.z - p.pos.z) / (d || 1);
    let wx = 0;
    let wz = 0;
    if (d < min) {
      wx = ax;
      wz = az;
      // At an act corner every ordinary bearing away from him can point out. Take the nearest legal hover mark instead.
      if (this.host.actGround && !ring && !this.host.wispInCourt({ x: p.pos.x + ax * min, y: p.pos.y, z: p.pos.z + az * min })) {
        let best = Infinity;
        for (let i = 0; i < 8; i++) {
          const f = forwardFromYaw(i * Math.PI / 4);
          const x = p.pos.x + f.x * min, z = p.pos.z + f.z * min, far = Math.hypot(x - this.pos.x, z - this.pos.z);
          if (far >= best || !ghostStep(ctx, this.host, p.pos.y, x, z)) continue;
          best = far;
          wx = x - this.pos.x;
          wz = z - this.pos.z;
        }
      }
    } else if (d > max) {
      wx = -ax;
      wz = -az;
    } else {
      const radial = clamp((ideal - d) / 1.5, -1, 1) * 0.6;
      wx = ax * radial + -az * this.orbitDir * (WISP.hover.orbit / WISP.hover.drift);
      wz = az * radial + ax * this.orbitDir * (WISP.hover.orbit / WISP.hover.drift);
    }
    const len = Math.hypot(wx, wz);
    if (len < 1e-6) return;
    const speed = d < min || d > max ? WISP.hover.drift : Math.min(WISP.hover.drift, WISP.hover.drift * len);
    if (!this.drift(ctx, Math.atan2(wx, wz), speed)) {
      this.orbitDir = this.orbitDir === 1 ? -1 : 1; // blocked: circle the other way
      if (battleOf(ctx.level, this.groupId)?.acts?.length) this.sightShut = true;
    }
  }
  /** (the garden) A PLACE AMONG THOSE WHO PRESS HIM: asked for while it is ready to charge, or is near him. Null: it has one, or there is no limit;
   *  else the ring in which it holds off. (Between two charges, out there, it asks for none: it would only keep a red from his.) */
  private askPlace(ctx: SimContext, d: number, ready: boolean): typeof RING | null {
    const turn = this.host.wispSquad()?.turn;
    // On the lawn, bid and renew as before. Inside, stop renewing; the ring can reclaim
    // the place normally, without dropping a warning already in progress at the crossing.
    if (!turn || turn.closeQuarters) return null;
    const limit = turn.limit(ctx.time);
    if (!limit) return null;
    return (ready || d < limit.within + TURN.clear) && turn.mayPress(this.id, ctx.time, d) ? null : RING;
  }
  /** (the garden) He is across the edge: it knows nothing of him and hovers where it is. It stands by: at its post, its eyes on him. It begins nothing. */
  private keepsOut(ctx: SimContext, p: Actor): boolean {
    const apart = edgeBetween(ctx, this, p), stands = standsBy(ctx.physics, this);
    if (!apart && !stands) return false;
    if (stands && distXZ(this.pos, this.post) > 0.3) this.drift(ctx, yawToward(this.pos, this.post), WISP.hover.drift);
    if (!apart) this.yaw = yawToward(this.pos, p.pos);
    return true;
  }
  /** One drift step along `yaw` at `speed` (or the nearest free bearing within ±90°); false when every bearing is blocked. */
  private drift(ctx: SimContext, yaw: number, speed: number, host = this.host, returnTo: Vec3 | null = null, place: Vec3 | null = null): boolean {
    const step = speed * ctx.dt;
    const shut = this.host.garden && closedGround(ctx.physics, this);
    const curBack = returnTo ? distXZ(this.pos, returnTo) : Infinity;
    const offs = place ? [0] : [0, 0.5, -0.5, 1.0, -1.0, 1.57, -1.57, 2.2, -2.2];
    for (const off of offs) {
      const f = forwardFromYaw(yaw + off * this.orbitDir);
      const q = place ?? ghostMove(ctx, host, this.pos, this.pos.x + f.x * step, this.pos.z + f.z * step);
      if (!q || (!place && shut && shut(this.pos, q.x, q.z))) continue;
      if (!place && !inArena(ctx.physics, this, q.x, q.z, q.y) && !(returnTo && distXZ(q, returnTo) < curBack - 1e-4)) {
        this.arenaRefused++;
        continue;
      }
      this.vel.x = place ? 0 : (q.x - this.pos.x) / ctx.dt;
      this.vel.z = place ? 0 : (q.z - this.pos.z) / ctx.dt;
      this.pos.x = q.x;
      this.pos.y = q.y;
      this.pos.z = q.z;
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- the charge
  /** Its windup starts now if everything allows it: the coven's charge claim free, his string / feint / beat not live,
   *  the player seen and targetable at charge range, a lane it can follow to a valid end, and its cut's moment clear of
   *  the squad's landings and of his planned cuts. */
  private tryWindup(ctx: SimContext): boolean {
    const p = ctx.player;
    if (!p || !p.alive()) return false;
    const st = stealthOf(p);
    if (st.untargetable || st.phased) return false;
    if (this.host.wispQuiet() || !this.coven.chargeFree(this)) return false;
    if (edgeBetween(ctx, this, p)) return false; // (a battle's: nothing begins against him while he is off its ground)
    if (!ctx.physics.lineOfSight({ x: this.pos.x, y: this.pos.y + WISP.chest, z: this.pos.z }, { x: p.pos.x, y: p.pos.y + 1.0, z: p.pos.z })) {
      if (battleOf(ctx.level, this.groupId)?.acts?.length) this.sightShut = true;
      return false;
    }
    // the lead-aimed charge; a lead its lane cannot reach or whose wedge leaves free court floor is shortened toward
    // where he stands (4 steps); none of them → no charge
    const leadAt = this.aimPoint(ctx, p);
    let plan: { len: number; yaw: number; end: Vec3 } | null = null;
    for (const f of [1, 0.75, 0.5, 0.25, 0]) {
      plan = this.planCharge(ctx, { x: p.pos.x + (leadAt.x - p.pos.x) * f, y: leadAt.y, z: p.pos.z + (leadAt.z - p.pos.z) * f });
      if (plan || !this.coven.leadAim) break;
    }
    if (!plan) return false;
    if (!inArena(ctx.physics, this, plan.end.x, plan.end.z, plan.end.y)) { this.arenaRefused++; return false; }
    const { len, yaw, end } = plan;
    const dash = len / WISP.charge.speed;
    const dangerStart = Math.max(this.coven.windup + dash + WISP.charge.plantTicks * TICK, WISP.charge.minWarning);
    const contact = ctx.time + dangerStart;
    if (!this.landingClear(contact)) return false;
    const turn = this.host.wispSquad()?.turn;
    if (turn && !turn.ask(this.id, ctx.time, false, dangerStart, dangerStart + 0.2, !!this.host.garden && turn.closeQuarters)) return false; // (one warning at a time, where the battle says so)
    turn?.begin(this.id, ctx.time, contact + 0.2);
    // commit: the claim, the tell (both ends fixed now)
    this.coven.claimCharge(this);
    this.stats.charges++;
    this.tellId = tellSeq++;
    this.tellAt = ctx.time;
    this.a = { ...this.pos };
    this.b = end;
    this.laneYaw = yaw;
    this.yaw = yaw;
    this.dashLen = len;
    this.dashT = dash;
    this.dangerStart = dangerStart;
    this.contactAt = contact;
    this.struck = false;
    this.stoppedAt = null;
    ctx.events.emit('groundTell', {
      ownerId: this.id,
      kind: 'wispStrike',
      a: { ...this.a },
      b: { ...this.b },
      halfWidth: WISP.radius,
      radius: WISP.charge.radius,
      halfAngleDeg: WISP.charge.halfAngleDeg,
      yaw,
      // ANNOUNCED (as his marks): harmless until `groundTellLit` on its contact tick (before the cut's damage), drawn lit
      // for LIT_FLARE inside `duration`, ended by `groundTellEnd` after that tick; called off before → `groundTellCancel`
      duration: dangerStart + LIT_FLARE,
      startTime: ctx.time,
      tellId: this.tellId,
      dangerStart,
      litEvent: true,
      ...padField(WEDGE_PAD), // (#462) its wedge's hurt footprint, grown by the body box's half-diagonal
    });
    this.mark(ctx, this.tellId, ctx.time + dangerStart);
    ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.b }, kind: 'rush', duration: dangerStart });
    this.setSeq('windup');
    return true;
  }
  /** A charge at `aim` (b `short` m before it): chargeIsClear, the one predicate. Null: no such charge. */
  private planCharge(ctx: SimContext, aim: Vec3): { len: number; yaw: number; end: Vec3 } | null {
    const len = distXZ(this.pos, aim) - WISP.charge.short;
    if (len < WISP.charge.minLen || len > WISP.charge.maxLen) return null;
    const yaw = yawToward(this.pos, aim);
    const end = chargeIsClear(ctx, this.host, this.pos, yaw, len);
    return end ? { len, yaw, end } : null;
  }
  /** Where the charge aims: the player, or (leadAim) where he is heading at the contact — his velocity × the time to
   *  contact, clamped to WISP.charge.leadMax m and shrunk until the point is free court floor. */
  private aimPoint(ctx: SimContext, p: Actor): Vec3 {
    if (!this.coven.leadAim) return { ...p.pos };
    const vx = p.vel.x;
    const vz = p.vel.z;
    if (Math.hypot(vx, vz) < 0.2) return { ...p.pos };
    // the time to contact depends on the lane's length, which depends on the aim: two passes settle it
    let q = { ...p.pos };
    for (let k = 0; k < 2; k++) {
      const len = Math.max(0, distXZ(this.pos, q) - WISP.charge.short);
      const T = this.coven.windup + len / WISP.charge.speed + WISP.charge.plantTicks * TICK;
      let lx = vx * T;
      let lz = vz * T;
      const l = Math.hypot(lx, lz);
      if (l > WISP.charge.leadMax) {
        lx *= WISP.charge.leadMax / l;
        lz *= WISP.charge.leadMax / l;
      }
      q = { x: p.pos.x + lx, y: p.pos.y, z: p.pos.z + lz };
    }
    // free court floor: shrink the lead toward him until it is
    for (let f = 1; f > 0.01; f -= 0.25) {
      const x = p.pos.x + (q.x - p.pos.x) * f;
      const z = p.pos.z + (q.z - p.pos.z) * f;
      const g = ctx.physics.groundHeight(x, z, p.pos.y + 1);
      if (Number.isFinite(g.y) && ghostSpotOk(ctx, this.host, { x, y: g.y, z })) return { x, y: g.y, z };
    }
    return { ...p.pos };
  }
  /** Its cut at `at`: within the squad's slash spacing of nobody's landing and of no planned cut of his. */
  private landingClear(at: number): boolean {
    const sq = this.host.wispSquad();
    if (sq && (!sq.canSlash(this.id, at) || !intervalAllows(sq, this.id, at, TACTICS.slashSpacing))) return false;
    for (const c of this.host.plannedCuts()) if (Math.abs(c - at) < TACTICS.slashSpacing) return false;
    return true;
  }
  /** During the windup and the dash: a cut of his now planned within the spacing of ours → called off. */
  private conflictsWithHim(): boolean {
    for (const c of this.host.plannedCuts()) if (Math.abs(c - this.contactAt) < TACTICS.slashSpacing) return true;
    return false;
  }
  private runWindup(ctx: SimContext): void {
    if (this.conflictsWithHim()) {
      this.abandon(ctx);
      return;
    }
    this.yaw = this.laneYaw;
    if (this.t >= this.coven.windup - 1e-9) {
      this.cooldown = WISP.charge.cooldown; // the per-wisp cooldown runs from the start of its last DASH
      this.setSeq('dash');
    }
  }
  private runDash(ctx: SimContext): void {
    if (this.conflictsWithHim()) {
      this.abandon(ctx);
      return;
    }
    const a = this.a!;
    const b = this.b!;
    const f = forwardFromYaw(this.laneYaw);
    const travelled = distXZ(this.pos, a);
    const left = this.dashLen - travelled;
    const step = Math.min(left, WISP.charge.speed * ctx.dt);
    let planted = left <= 1e-6;
    if (!planted) {
      const q = ghostMove(ctx, this.host, this.pos, this.pos.x + f.x * step, this.pos.z + f.z * step);
      const blocked = !q || this.bodyAt(ctx, q);
      if (blocked) {
        // a body (or a changed lane) ahead: it stops here — never passing through anyone; the cut lands from the stop,
        // and only inside the drawn wedge
        this.stoppedAt = { ...this.pos };
        planted = true;
      } else {
        this.vel.x = (q.x - this.pos.x) / ctx.dt;
        this.vel.z = (q.z - this.pos.z) / ctx.dt;
        this.pos.x = q.x;
        this.pos.y = q.y;
        this.pos.z = q.z;
        if (step >= left - 1e-6) {
          this.pos.x = b.x;
          this.pos.z = b.z;
          planted = true;
        }
      }
    }
    if (planted) this.plant(ctx);
  }
  /** Another living body overlapping its box at `q`? */
  private bodyAt(ctx: SimContext, q: Vec3): boolean {
    const R = WISP.radius;
    for (const o of ctx.actors) {
      if (o === this || !o.alive() || o instanceof WispActor) continue;
      if ((o as { noBodyContact?: boolean }).noBodyContact) continue;
      const ob = o.bounds();
      if (ob.max.y <= q.y || ob.min.y >= q.y + WISP.height) continue;
      if (Math.abs(o.pos.x - q.x) < R + (ob.max.x - ob.min.x) / 2 && Math.abs(o.pos.z - q.z) < R + (ob.max.z - ob.min.z) / 2) return true;
    }
    return false;
  }
  /** Planted: its contact is exactly the published danger start. A landing of the squad's now planned within the slash
   *  spacing of it → the charge is called off here, before it lights (no hold: a lit mark with no cut — the review of
   *  fd9120d, item 4 — never happens). */
  private plant(ctx: SimContext): void {
    const sq = this.host.wispSquad();
    const at = this.contactAt;
    if (!this.landingClear(at)) {
      this.abandon(ctx);
      return;
    }
    if (sq) sq.reserveSlash(this.id, at);
    this.cutStart = this.tellAt + this.dangerStart - WISP.charge.plantTicks * TICK;
    // A BLOCKED WISP LIGHTS NO GROUND THAT CANNOT HURT (the Lead's rulings on the captain's reviewer's #464 and the boss
    // reviewer's read of 4ce8e176): stopped short of b, its damage needs a body inside BOTH the drawn wedge at b and its
    // own wedge from the stop. ONLY when the two are PROVABLY apart (BLOCKED_GAP) is its tell CANCELLED here (never lit,
    // never ended) and its contact makes no cut; in every other case the plant is main's. No hit can be lost.
    const w = this.cutWedges();
    this.cutHarmless = BLOCKED_GATE.on && !!this.stoppedAt && wedgesProvablyApart(w.drawn, w.actual, BODY_SIZE.player.radius, BODY_SIZE.player.height);
    if (this.cutHarmless && this.marks.has(this.tellId)) {
      this.harmlessTellId = this.tellId; // (before the event: its listeners read it)
      ctx.events.emit('groundTellCancel', { ownerId: this.id, tellId: this.tellId });
      this.marks.delete(this.tellId);
      this.stats.harmless++;
    }
    this.setSeq('cut');
  }
  /** The cut's two wedges: the DRAWN one (from b, as published) and the one from where it actually is (its stop, else b). */
  private cutWedges(): { drawn: Wedge; actual: Wedge } {
    const b = this.b!;
    const top = b.y + WISP.height + 0.3;
    const drawn: Wedge = { ...facingWedge({ x: b.x, y: b.y + WISP.chest, z: b.z }, this.laneYaw, WISP.charge.radius, WISP.charge.halfAngleDeg * 2, 0), yMin: b.y - 0.3, yMax: top };
    const from = this.stoppedAt ?? b;
    const actual: Wedge = { ...facingWedge({ x: from.x, y: from.y + WISP.chest, z: from.z }, this.laneYaw, WISP.charge.radius, WISP.charge.halfAngleDeg * 2, 0), yMin: from.y - 0.3, yMax: top };
    return { drawn, actual };
  }
  private runCut(ctx: SimContext): void {
    this.yaw = this.laneYaw;
    if (!this.struck && ctx.time >= this.contactAt - 1e-9) {
      this.struck = true;
      const pending = this.marks.has(this.tellId); // (a tell already cancelled never lights)
      this.resolveMark(this.tellId);
      if (pending) ctx.events.emit('groundTellLit', { ownerId: this.id, tellId: this.tellId }); // (before its damage)
      if (!this.cutHarmless) this.contact(ctx); // (a harmless cut — its tell cancelled at the plant — makes none)
      if (pending) emitGroundTellEnd(ctx, this.id, this.tellId); // (its one live tick is over)
      this.coven.releaseCharge(this, ctx.time);
    }
    const cutEnd = this.contactAt + (WISP.charge.cutTicks - WISP.charge.plantTicks) * TICK;
    if (this.struck && ctx.time >= cutEnd - 1e-9) {
      const sq = this.host.wispSquad();
      if (sq) sq.cancelSlash(this.id);
      this.a = this.b = null;
      this.setSeq('recover');
    }
  }
  /** The cut's one live tick: a body inside the DRAWN wedge (from b) — and, after a stop short of b, inside the stop's
   *  wedge too (never beyond the drawn one) — takes 1 pip through deliverHit. */
  private contact(ctx: SimContext): void {
    const { drawn, actual } = this.cutWedges();
    ctx.events.emit('swipe', { ownerId: this.id, pos: { ...actual.center }, dir: { ...actual.dir }, planeNormal: swipePlaneNormal(actual.dir, 15), radius: actual.radius, arc: actual.arc, comboIndex: 0, air: false });
    this.stats.cuts++;
    for (const t of targetsInWedge(ctx, drawn, hostileTo(this.faction))) {
      if (this.stoppedAt && !boxInWedge(t.bounds(), actual)) continue;
      this.stats.inWedge++;
      const res = deliverHit(ctx, t, makeHit(this, t, { kind: 'enemySlash', damage: WISP.charge.damage, knockback: WISP.charge.knockback, heavy: false }));
      if (res.applied) this.stats.landed++;
      else this.stats.evaded++;
    }
  }

  // ---------------------------------------------------------------- look
  private updateAnim(dt: number): void {
    let a: AnimState;
    let prog = 0;
    switch (this.seq) {
      case 'rise':
        a = 'rise';
        prog = clamp(this.t / WISP.rise.time, 0, 1);
        break;
      case 'windup':
        a = 'windup';
        prog = clamp(this.t / this.coven.windup, 0, 1);
        break;
      case 'dash':
        a = 'rush';
        prog = clamp(this.t / Math.max(this.dashT, TICK), 0, 1);
        break;
      case 'cut': {
        // 'rush' at its end until the cut's own frames begin (plantTicks before the published danger start); contact at
        // plantTicks / cutTicks; a spacing hold freezes the cut at 4 / 16 = 0.25 until its contact
        const sinceCut = this.ticksSince(this.cutStart);
        if (sinceCut < 0) {
          a = 'rush';
          prog = 1;
        } else {
          a = 'attack';
          prog = this.struck ? clamp((WISP.charge.plantTicks + this.ticksSince(this.contactAt)) / WISP.charge.cutTicks, 0, 1) : Math.min(sinceCut, WISP.charge.plantTicks - 1) / WISP.charge.cutTicks;
        }
        break;
      }
      case 'recover':
        a = 'recover';
        prog = clamp(this.t / WISP.charge.recover, 0, 1);
        break;
      case 'dissolve':
      case 'gone':
        a = 'dissolve';
        prog = clamp(this.t / WISP.dissolve, 0, 1);
        break;
      default:
        a = Math.hypot(this.vel.x, this.vel.z) > 0.2 ? 'walk' : 'idle';
        prog = 0;
    }
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    } else this.animTime += dt;
    this.animProgress = prog;
  }
  /** Whole ticks from sim time `at` to now (negative before it). */
  private ticksSince(at: number): number {
    return Math.round((this.now - at) / TICK);
  }

  view(): CharacterView {
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'wisp',
      summonedBy: this.host.id,
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: this.animProgress,
      comboIndex: 0,
      charge: 0,
      grounded: true,
      wallNormal: null,
      climbDir: null,
      height: WISP.height,
      hp: this.hp(),
      maxHp: 1,
      invulnerable: !this.hittable(),
      hitFlash: 0,
      awareness: 'alert',
      hidden: false,
      aim: null,
      targetId: null,
      ...(this.presence < 1 ? { presence: this.presence } : {}),
      ...(this.seq === 'windup' ? { telegraph: 'rush' as const, telegraphCommitted: true } : {}),
    };
  }
}

/** Something that rose (or will rise) as a wisp: an escort phantom of his group. */
export interface Escort {
  readonly id: number;
  readonly pos: Vec3;
  isDead(): boolean;
}

/**
 * THE COVEN: the Hollow Ronin's wisps — when and where they rise, the one charge claim. Owned by him; `arm` after his
 * beat's breath, `update` every step of his second half, `end` at his death / disengage / the player's death.
 */
export class WispCoven implements WispFlock {
  /** (bench switch / test hook) false: no wisp ever rises (a fight exactly as before the wisps) */
  on = true;
  maxAlive = WISP.coven.maxAlive;
  /** (bench switch) the charge's b LEADS the player: where he is heading at its contact (WISP.charge.lead) */
  leadAim = WISP.charge.leadAim;
  /** (bench switch) the charge's windup (s) */
  windup = WISP.charge.windup;
  readonly wisps: WispActor[] = [];
  /** escort ids that rose (or were credited to the free wisp) */
  private readonly risen = new Set<number>();
  private readonly deathAt = new Map<number, number>();
  /** the fallback wisp: decided once a fight, when the rises begin (it rises only if no escort had been killed by then) */
  private freeDecided = false;
  private freeDue = false;
  private freeUsed = false;
  private riseFrom = Infinity;
  private lastRise = -Infinity;
  /** Next continuous grave rise time (Hollow Ronin's cemetery fight, 8..10 s cadence). */
  private nextGraveAt = Infinity;
  private graveCursor = 0;
  private gravesCache: { level: unknown; list: Vec3[] } | null = null;
  /** Configurable grave-rise interval (s); default 8..10 s (Captain b8048888: raise to 8..12 s if too hard). */
  graveGapMin = 8;
  graveGapMax = 10;
  private chargeOwner: WispActor | null = null;
  /** sim time of the last update (the wisps' animation clock) */
  now = 0;
  /** Bench counters for the fight. */
  readonly stats = { risen: 0, free: 0, adopted: 0, graveRisen: 0 };
  /** Pending grave-scan remaining budget across ticks (strictly <= 8 probes per step, matching CemeteryWisps). */
  private graveScanLeft = 0;
  private gravePhase: 'graves' | 'props' | 'court' = 'graves';
  private graveFallback: Vec3 | null = null;
  private repeatVis: Vec3 | null = null;
  private noVisibleSince = NaN;
  private lastGraveSpot: Vec3 | null = null;
  private propsCache: { level: SimContext['level']; list: readonly { x: number; y: number; z: number; r: number }[] } | null = null;
  /** Whether continuous grave rises are active on this coven (also gates in-picture windup check behind stones). */
  private graveMode = false;

  /** `from` (a battle's wisps): one always rises as it begins, and each fallen member's rises there, not where he fell.
   *  `shown` (Battle.opening): the first one rises at a distance, in the player's view, if there is such a place. */
  constructor(private readonly host: WispHost, private readonly from: Vec3 | null = null, private readonly shown = false) {}
  /** How many have risen in this fight (an attempt that starts over: from 0 again). */
  risenNow(): number {
    return this.risen.size + (this.freeUsed ? 1 : 0);
  }
  /** Wisps here, or still to rise for the fallen among `escorts`. */
  pending(escorts: readonly Escort[]): boolean {
    return this.wisps.some((w) => !w.gone()) || (this.on && this.armed() && ((this.freeDue && !this.freeUsed) || escorts.some((e) => e.isDead() && !this.risen.has(e.id))));
  }

  /** The breath after his beat ended at `at`: rises may start. Once a fight. */
  arm(at: number): void {
    if (this.riseFrom === Infinity) this.riseFrom = at;
  }
  armed(): boolean {
    return this.riseFrom !== Infinity;
  }
  chargeFree(w: WispActor): boolean {
    if (this.chargeOwner !== null && this.chargeOwner !== w) return false;
    // In grave-wisp fights (cemetery stones), never begin an unseen charge behind a haka or out of picture
    if (this.graveMode && this.lastCtx && !inPicture(this.lastCtx, { x: w.pos.x, y: w.pos.y + WISP.chest, z: w.pos.z })) return false;
    return true;
  }
  private lastCtx: SimContext | null = null;
  claimCharge(w: WispActor): void {
    this.chargeOwner = w;
  }
  releaseCharge(w: WispActor): void {
    if (this.chargeOwner !== w) return;
    this.chargeOwner = null;
    this.host.wispSquad()?.turn?.end(w.id, this.now);
  }
  active(): WispActor[] {
    return this.wisps.filter((w) => w.active());
  }

  /** Cached authored cemetery graves (`haka`) for `level`. */
  gravesOf(level: SimContext['level']): readonly Vec3[] {
    if (!this.gravesCache || this.gravesCache.level !== level) {
      this.gravesCache = { level, list: cemeteryGraves(level) };
    }
    return this.gravesCache.list;
  }
  /** Whether this level has authored cemetery graves (`haka`). */
  hasGraves(level: SimContext['level']): boolean {
    return this.gravesOf(level).length > 0;
  }
  /** Begin continuous grave rises from the start of the Hollow Ronin's fight. */
  armGraves(at: number): void {
    if (this.nextGraveAt === Infinity) this.nextGraveAt = at;
  }
  /** Adopt live ambient cemetery ghosts into this fight's coven (capped at 2) so they count against its cap and share its turn. */
  adopt(wisps: readonly WispActor[], ctx: SimContext): void {
    for (const w of wisps) {
      if (w.gone() || this.wisps.includes(w)) continue;
      if (this.active().length >= 2) { w.dissolve(ctx); continue; }
      w.rebind(this.host, this, ctx);
      this.wisps.push(w);
      this.stats.adopted++;
    }
  }
  /** Every step (alive and engaged): note escort deaths, raise the next wisp when it is due. */
  update(ctx: SimContext, escorts: readonly Escort[], canRise: boolean, cap = this.maxAlive, graves = false): void {
    this.now = ctx.time;
    this.lastCtx = ctx;
    this.graveMode = graves;
    for (let i = this.wisps.length - 1; i >= 0; i--) if (this.wisps[i].gone()) this.wisps.splice(i, 1);
    for (const e of escorts) if (e.isDead() && !this.deathAt.has(e.id)) this.deathAt.set(e.id, ctx.time);
    if (!this.on || !canRise) return;
    if (this.active().length >= cap) return;
    const p = ctx.player;
    if (!p || !p.alive()) return;
    // Continuous grave rises throughout the Hollow Ronin's fight (both halves, 8..10 s, 5..16 m from player, <= 8 probes/step)
    if (graves && ctx.time >= this.nextGraveAt - 1e-9 && ctx.time - this.lastRise >= WISP.coven.spacing - 1e-9) {
      const res = this.pickGraveSpot(ctx, p);
      if (res === 'pending') return;
      if (res) {
        this.raise(ctx, res, null);
        this.stats.graveRisen++;
        const span = Math.max(0, this.graveGapMax - this.graveGapMin);
        const frac = ((this.stats.graveRisen * 37) % 21) / 20;
        this.nextGraveAt = ctx.time + this.graveGapMin + span * frac;
        return;
      }
      this.nextGraveAt = ctx.time + 0.5;
    }
    if (ctx.time < this.riseFrom - 1e-9) return;
    if (ctx.time - this.lastRise < WISP.coven.spacing - 1e-9) return;
    // the fallback (the user's rule: one rises even if none had fallen): decided once a fight, when the rises begin — it
    // rises only if no escort had been killed by then, and it never uses up a kill's rise (every killed escort rises)
    const dead = escorts.filter((e) => e.isDead() && !this.risen.has(e.id));
    if (!this.freeDecided) {
      this.freeDecided = true;
      this.freeDue = this.from !== null || !escorts.some((e) => e.isDead());
    }
    if (this.freeDue && !this.freeUsed) {
      const at = this.from ? ((this.shown && ctx.time >= this.placeAskAt - 1e-9 ? this.shownSpot(ctx, this.from, p) : null) ?? this.placeFor(ctx, this.from, p.pos)) : this.farthestSpot(ctx, p.pos, graves ? 5 : undefined);
      if (at) {
        this.freeUsed = true;
        if (at !== 'struck') this.raise(ctx, at, null);
      }
      return;
    }
    // escorts in order of death; one dead before the rises began is due at once (spaced), a later one laterDelay after it
    dead.sort((a, b) => this.deathAt.get(a.id)! - this.deathAt.get(b.id)!);
    for (const e of dead) {
      const died = this.deathAt.get(e.id)!;
      const due = died < this.riseFrom ? this.riseFrom : died + WISP.coven.laterDelay;
      if (ctx.time < due - 1e-9) continue;
      const at = this.from ? this.placeFor(ctx, this.from, p.pos) : this.spotNear(ctx, e.pos, p.pos, graves ? 5 : undefined);
      if (!at) continue;
      this.risen.add(e.id);
      if (at !== 'struck') this.raise(ctx, at, e.id);
      return;
    }
  }
  /** Warm the courtyard props cache at construction time (after host's court/cemetery box is set) so fight steps never scan level.solids/decor. */
  warmCourtProps(level: SimContext['level']): void {
    this.courtPropsOf(level);
  }
  /** Cached courtyard low grave slabs & stone lanterns (8..14 m beside-prop rises preferred over open ground). */
  private courtPropsOf(level: SimContext['level']): readonly { x: number; y: number; z: number; r: number }[] {
    if (!this.propsCache || this.propsCache.level !== level) {
      const list: { x: number; y: number; z: number; r: number }[] = [];
      for (const s of level.solids) {
        if (s.tag === 'haka' || s.climbable === false) continue;
        const dx = s.box.max.x - s.box.min.x, dz = s.box.max.z - s.box.min.z, dy = s.box.max.y - s.box.min.y;
        if (dx > 4 || dz > 4 || dy < 0.25 || dy > 5) continue;
        const pt = { x: (s.box.min.x + s.box.max.x) * 0.5, y: s.box.min.y, z: (s.box.min.z + s.box.max.z) * 0.5 };
        if (this.host.wispInCourt(pt)) list.push({ ...pt, r: Math.max(dx, dz) * 0.5 + 0.9 });
      }
      for (const d of level.decor) {
        if (!d.kind.toLowerCase().includes('lantern')) continue;
        if (this.host.wispInCourt(d.pos)) list.push({ x: d.pos.x, y: d.pos.y, z: d.pos.z, r: 1.1 });
      }
      this.propsCache = { level, list };
    }
    return this.propsCache.list;
  }
  private sameLastSpot(q: Vec3): boolean {
    return this.lastGraveSpot !== null && distXZ(q, this.lastGraveSpot) < 2.0;
  }
  private commitGraveSpot(q: Vec3): Vec3 {
    this.lastGraveSpot = { ...q };
    this.noVisibleSince = NaN;
    this.graveScanLeft = 0;
    this.gravePhase = 'graves';
    this.graveFallback = null;
    this.repeatVis = null;
    return q;
  }
  /** Visible-first rise search, strictly <= 8 probes per tick:
   *  1) cemetery graves (5..16 m) in player's picture;
   *  2) courtyard low grave slabs & stone lanterns (8..14 m) in player's picture;
   *  3) open courtyard mist (8..14 m) in player's picture;
   *  4) only after 3 s with no visible spot, a revalidated unseen grave/court fallback (with its mark).
   *  Avoids repeating the previous rise spot (< 2 m) whenever another valid spot exists. */
  private pickGraveSpot(ctx: SimContext, p: Actor): Vec3 | 'pending' | null {
    const list = this.gravesOf(ctx.level);
    const n = list.length;
    if (this.gravePhase === 'graves') {
      if (n > 0) {
        if (this.graveScanLeft <= 0) {
          this.graveScanLeft = n;
          this.graveFallback = null;
          this.repeatVis = null;
        }
        const budget = Math.min(8, this.graveScanLeft);
        for (let i = 0; i < budget; i++) {
          const idx = this.graveCursor % n;
          this.graveCursor = (idx + 1) % n;
          this.graveScanLeft--;
          const g = list[idx];
          const d = distXZ(g, p.pos);
          if (d < 5 || d > 16) continue;
          if (!ghostSpotOk(ctx, this.host, g)) continue;
          if (inPicture(ctx, { x: g.x, y: g.y + WISP.chest, z: g.z })) {
            if (!this.sameLastSpot(g)) return this.commitGraveSpot(g);
            if (!this.repeatVis) this.repeatVis = g;
            continue;
          }
          if (!this.graveFallback && !this.sameLastSpot(g)) this.graveFallback = g;
        }
        if (this.graveScanLeft > 0) return 'pending';
      }
      this.gravePhase = 'props';
      this.graveScanLeft = 0;
      return 'pending';
    }
    if (this.gravePhase === 'props') {
      const props = this.courtPropsOf(ctx.level);
      const pn = props.length;
      if (pn > 0) {
        if (this.graveScanLeft <= 0) this.graveScanLeft = pn;
        const budget = Math.min(8, this.graveScanLeft);
        for (let i = 0; i < budget; i++) {
          const idx = this.graveCursor % pn;
          this.graveCursor = (idx + 1) % pn;
          this.graveScanLeft--;
          const pr = props[idx];
          const pd = distXZ(pr, p.pos);
          if (pd < 8 || pd > 14) continue;
          const inv = 1 / Math.max(0.01, pd);
          const q = this.ground(ctx, pr.x + (p.pos.x - pr.x) * inv * pr.r, pr.z + (p.pos.z - pr.z) * inv * pr.r, pr.y);
          if (!q) continue;
          const d = distXZ(q, p.pos);
          if (d < 5 || d > 16 || !ghostSpotOk(ctx, this.host, q)) continue;
          if (inPicture(ctx, { x: q.x, y: q.y + WISP.chest, z: q.z })) {
            if (!this.sameLastSpot(q)) return this.commitGraveSpot(q);
            if (!this.repeatVis) this.repeatVis = q;
          }
        }
        if (this.graveScanLeft > 0) return 'pending';
      }
      this.gravePhase = 'court';
      this.graveScanLeft = 0;
      return 'pending';
    }
    // Phase 3 ('court'): <= 6 open mist spots (reserving 2 slots for repeatVis + fb so total probes per tick is strictly <= 8)
    this.gravePhase = 'graves';
    this.graveScanLeft = 0;
    const baseYaw = ctx.input.aimDir && Math.hypot(ctx.input.aimDir.x, ctx.input.aimDir.z) > 0.05
      ? Math.atan2(ctx.input.aimDir.x, ctx.input.aimDir.z)
      : (ctx.input.cameraYaw ?? 0);
    let courtUnseen: Vec3 | null = null;
    for (let i = 0; i < 6; i++) {
      const ang = baseYaw + (((this.graveCursor + i) % 6) - 2.5) * 0.34;
      const r = 8 + ((this.graveCursor + i) % 3) * 3; // 8, 11, 14 m
      const q = this.ground(ctx, p.pos.x + Math.sin(ang) * r, p.pos.z + Math.cos(ang) * r, p.pos.y);
      if (!q || distXZ(q, p.pos) < 5 || distXZ(q, p.pos) > 16 || !ghostSpotOk(ctx, this.host, q)) continue;
      if (inPicture(ctx, { x: q.x, y: q.y + WISP.chest, z: q.z })) {
        this.graveCursor = (this.graveCursor + i + 1) % 64;
        if (!this.sameLastSpot(q)) return this.commitGraveSpot(q);
        if (!this.repeatVis) this.repeatVis = q;
        continue;
      }
      if (!courtUnseen && !this.sameLastSpot(q)) courtUnseen = q;
    }
    this.graveCursor = (this.graveCursor + 6) % 64;
    if (this.repeatVis) {
      const rv = this.repeatVis;
      this.repeatVis = null;
      const d = distXZ(rv, p.pos);
      if (d >= 5 && d <= 16 && ghostSpotOk(ctx, this.host, rv) && inPicture(ctx, { x: rv.x, y: rv.y + WISP.chest, z: rv.z })) {
        return this.commitGraveSpot(rv);
      }
    }
    // No visible spot anywhere this cycle: wait 3 s before falling back to an unseen grave or court spot
    if (Number.isNaN(this.noVisibleSince)) this.noVisibleSince = ctx.time;
    if (ctx.time - this.noVisibleSince < 3.0 - 1e-9) return null;
    const fb = this.graveFallback ?? courtUnseen;
    this.graveFallback = null;
    if (fb) {
      const d = distXZ(fb, p.pos);
      if (d >= 5 && d <= 16 && ghostSpotOk(ctx, this.host, fb)) return this.commitGraveSpot(fb);
    }
    return null;
  }

  private raise(ctx: SimContext, at: Vec3, from: number | null): void {
    const p = ctx.player!;
    const w = new WispActor(ctx.nextId(), this.host, at, this, from, p.pos);
    this.wisps.push(w);
    this.lastRise = ctx.time;
    this.stats.risen++;
    if (from === null) this.stats.free++;
    ctx.spawnActor(w);
    this.host.wispSquad()?.join(w);
    w.publishRise(ctx);
  }
  /** A BATTLE's WISP ALWAYS HAS ITS TURN (the battle is won only when the last is gone, and its well must be able to open): as spotNear;
   *  after `giveWay` s with no place any valid one near the named point, however near him; with none at all it is struck off. */
  private placeFor(ctx: SimContext, at: Vec3, player: Vec3): Vec3 | 'struck' | null {
    if (ctx.time < this.placeAskAt - 1e-9) return null;
    const q = this.spotNear(ctx, at, player);
    if (q) {
      this.noPlaceSince = NaN;
      return q;
    }
    if (Number.isNaN(this.noPlaceSince)) this.noPlaceSince = ctx.time;
    this.placeAskAt = ctx.time + 0.25;
    if (ctx.time - this.noPlaceSince < WISP.coven.giveWay - 1e-9) return null;
    const any = this.spotNear(ctx, at, player, 0);
    if (any) this.noPlaceSince = NaN;
    return any ?? 'struck';
  }
  private noPlaceSince = NaN;
  private placeAskAt = -Infinity;
  /** A rise spot: valid, in the court, ≥ `min` m from him. */
  private riseOk(ctx: SimContext, q: Vec3, player: Vec3, min: number = WISP.coven.minFromPlayer): boolean {
    return distXZ(q, player) >= min && ghostSpotOk(ctx, this.host, q);
  }
  private ground(ctx: SimContext, x: number, z: number, y: number): Vec3 | null {
    const g = ctx.physics.groundHeight(x, z, y + 1.5);
    return Number.isFinite(g.y) ? { x, y: g.y, z } : null;
  }
  /** Where the phantom fell, else the nearest valid point round it (rings of 1–6 m), else the farthest from him. */
  private spotNear(ctx: SimContext, at: Vec3, player: Vec3, min?: number): Vec3 | null {
    const g0 = this.ground(ctx, at.x, at.z, at.y);
    if (g0 && this.riseOk(ctx, g0, player, min)) return g0;
    for (let r = 1; r <= 6; r++)
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const g = this.ground(ctx, at.x + Math.sin(a) * r, at.z + Math.cos(a) * r, at.y);
        if (g && this.riseOk(ctx, g, player, min)) return g;
      }
    return this.farthestSpot(ctx, player, min);
  }
  /** The valid point nearest the named one that is ≥ firstAway m from him and in his view: that point itself, else on a 1 m grid round
   *  him, out to 20 m. Null: there is none. */
  private shownSpot(ctx: SimContext, at: Vec3, p: Actor): Vec3 | null {
    const good = (g: Vec3): boolean => distXZ(g, p.pos) >= WISP.coven.firstAway && this.riseOk(ctx, g, p.pos) && inPicture(ctx, { x: g.x, y: g.y + WISP.chest, z: g.z });
    const g0 = this.ground(ctx, at.x, at.z, at.y);
    if (g0 && good(g0)) return g0;
    let best: Vec3 | null = null;
    let bestD = Infinity;
    for (let dx = -20; dx <= 20; dx += 1)
      for (let dz = -20; dz <= 20; dz += 1) {
        const g = this.ground(ctx, p.pos.x + dx, p.pos.z + dz, at.y);
        if (!g || distXZ(g, at) >= bestD || !good(g)) continue;
        best = g;
        bestD = distXZ(g, at);
      }
    return best;
  }
  /** The valid court point farthest from the player within reach of his charge band (≤ hover.max + 2 m, a clear line
   *  to him) — a 1 m grid round his court's centre, out to 20 m. */
  private farthestSpot(ctx: SimContext, player: Vec3, min?: number): Vec3 | null {
    let best: Vec3 | null = null;
    let bestD = -1;
    const c = (this.host as unknown as { wispCourtCentre?(): Vec3 }).wispCourtCentre?.() ?? player;
    for (let dx = -20; dx <= 20; dx += 1)
      for (let dz = -20; dz <= 20; dz += 1) {
        const x = c.x + dx;
        const z = c.z + dz;
        const g = this.ground(ctx, x, z, c.y);
        if (!g || !this.host.wispInCourt(g)) continue;
        const d = distXZ(g, player);
        if (d <= bestD || d > WISP.hover.max + 2) continue;
        if (!this.riseOk(ctx, g, player, min)) continue;
        if (!ctx.physics.lineOfSight({ x: g.x, y: g.y + WISP.chest, z: g.z }, { x: player.x, y: player.y + 1.0, z: player.z })) continue;
        best = g;
        bestD = d;
      }
    return best;
  }

  /** The player died: every pending announced tell of every wisp is CANCELLED on that tick (their dissolve may follow
   *  later; their state is untouched here). */
  settleTells(ctx: SimContext): void {
    for (const w of this.wisps) w.settleTells(ctx);
  }
  /** The fight is over for them (his death, a disengage, the player's death): every wisp dissolves; `reset` also
   *  forgets the fight's rises (a fresh engagement starts over). */
  end(ctx: SimContext, reset: boolean): void {
    for (const w of this.wisps) w.dissolve(ctx);
    this.chargeOwner = null;
    if (reset) this.startOver();
  }
  private startOver(): void {
    this.noPlaceSince = NaN;
    this.placeAskAt = -Infinity;
    this.risen.clear();
    this.deathAt.clear();
    this.freeDecided = false;
    this.freeDue = false;
    this.freeUsed = false;
    this.riseFrom = Infinity;
    this.nextGraveAt = Infinity;
    this.graveScanLeft = 0;
    this.gravePhase = 'graves';
    this.graveFallback = null;
    this.repeatVis = null;
    this.noVisibleSince = NaN;
    this.lastGraveSpot = null;
    this.lastRise = -Infinity;
  }
  /** (a battle that starts over) As new, whoever takes its wisps out of the sim: it waits for none of them. */
  forget(): void {
    this.wisps.length = 0;
    this.chargeOwner = null;
    this.startOver();
  }
  /** Removed at once (his instance left the sim). */
  remove(ctx: SimContext): void {
    for (const w of this.wisps) w.remove(ctx);
    this.wisps.length = 0;
    this.chargeOwner = null;
  }
}

export function isWisp(a: unknown): a is WispActor {
  return a instanceof WispActor;
}
