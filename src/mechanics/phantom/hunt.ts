// THE HUNT (the hunters' forest; the user 2026-12-21: "Build it as drawn"; the contract's `Hunt`, #449): ground where
// dispersed hidden white assassins hunt the player BY EAR. One controller per Hunt (huntController.ts); its members are
// the ambush-marked phantom spawns naming its id.
//
// STATED RULES (beyond the contract's text; the Mechanics Lead's rulings, each with its test):
//   - THE LED CUT (accepted on 5c0e2184; huntlead.test.ts): against a player at or above the lead speed (8.5 m/s) the
//     arrival's mark is placed AHEAD along his travel (the lead's search ranked by his travel: just beyond the lead
//     point, so a runner meets it), and the cut's aim is COMMITTED when the mark opens — where he will be when it lands
//     if he keeps the velocity he had then. A straight sprinter who never dodges takes it (20 / 20); a STOP, a TURN or a
//     ROLL on the mark clears it (20 / 20 each). Marks and tells unchanged; every other phantom unchanged.
//   - WAVES AND LULLS (HUNT_WAVES, above; huntfield's wave rows): stalked, struck, stalked — never continuous pressure.
//   - THE PUNISH WINDOW (the Lead's rule): AFTER ITS CUT RESOLVES, HIT OR MISS, A HUNTER STANDS ITS FULL ORDINARY RECOVERY
//     (PHANTOM.recover), materialised and targetable, before it may phase to a shadow — a lull or a wave's end never
//     shortens it, nor does a hit that ends the recovery early (huntwaves' window rows); then HUNT_STAND.after more on
//     foot (no phasing, no new strike from it).
//   - NO HIGH TOPS (the Lead's ruling on the boss reviewer's 6 m platform): a hunt assumes its bounds hold no standable
//     top beyond the phantom's reach (APPEAR.strikeUp, 2.0 m above the ground round it) — the level's to keep; hunt
//     validation (`huntMembership().tops`) reports one, never throws. Meanwhile a striker with no strike of any kind
//     phases out and PACES AS A DRAWN SHADOW in the band, its held search bringing it back by a marked arrival the moment
//     a strike exists again.
//   - A WALLED HOLLOW (the reviewer's read of c654a272 (2)): a walled hollow no hunter can arrive in is a level fault the
//     report names (`huntMembership(level, { grid, arrival: huntArrivalExists }).unanswerable`; the level's test asserts
//     none). Meanwhile the hunt waits as on a high top: no tell while he is in it, a marked arrival the moment one exists
//     (huntreread's hollow row: within 2 s of his climbing out), never an end, a reset or an idle beyond that.
//   - THE GLADE's TRUCE both ways (the reviewer's read of c654a272 (1)): while his centre is inside a glade nothing wakes
//     or hurts a hunter — no FOUND, no touch wake — and a throw released there carries the truce for its whole flight.
//   - THE REST SPOT (the reviewer's read of c654a272 (3)): a hunter asleep is at its rest spot (`huntRestSpot`: its
//     authored post snapped to the ground as at its placement), unmoved — bit-equal on every path home, activation on or off.
//
// This file holds the hunt's pure rules: its tuning (PHANTOM_AI.hunt), its ground (the bounds polygon, the exact
// on-trail test, the glades), the player's pace and the notice by ear, and the authoring validation (MEMBERSHIP).
import type { Actor, EnemySpawn, Hunt, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { PhysicsWorld } from '../../core/physics';
import { isUnstandableTop } from '../shared/kinematics';
import { stealthOf } from '../shared/perception';
import { MOVE, NINJA } from '../shared/tuning';

export type { Hunt };

/** WAVES AND LULLS (the Mechanics Lead's ruling on the real forest's rows): the pack attacks in a WAVE of up to `wave`
 *  telegraph starts (hunt-wide ≥ startGap apart; a cancelled or missed attempt and a killed teller count), then FALLS
 *  BACK — every striker a shadow, no telegraph starts — for a LULL that ends after `lull` s or once he has travelled
 *  `lullTravel` m (XZ) since the wave's last start, whichever first; then the next wave by ordinary marked arrivals.
 *  Mutable for the sizing bench; the chosen cell is the shipped default. */
export const HUNT_WAVES = { wave: 2, lull: 22, lullTravel: 45 }; // (the user's pick, 2026-12-22: option A)

/** THE CHAIN (the user, 2026-12-21: "punish simply running through the bamboo and not fighting"; the Mechanics Lead's
 *  design and rulings). ON as shipped, at 1 pip: only a hunt's controller reads it, so a level with no `Level.hunts` never
 *  strings one. In an awake hunt, against a player who has SPRINTED for `offTrailFor` s without following a trail, outside
 *  every clearing and glade, a striker due a telegraph may instead string a CHAIN across his committed line (the led cut's
 *  commit: where he will be when it is taut if he keeps his velocity): the snarer materialises crouched at whichever end is
 *  standable; the chain is a LINE ground tell of one of `lengths` m, `depth` m deep, knee height (`clearHeight`), with the
 *  cut's own warning (the arrival's tell + leap time to taut) and announced lighting. Crossing it TAUT at sprint pace, on
 *  the ground, not rolling and with the feet below `clearHeight`: it HITS for `damage` pips and, if that hit is applied,
 *  he is TRIPPED — `stun` s down, no input; at most once a chain. A jump, a roll, a stop, a turn or a slower pace answers
 *  it. At most one a wave; it counts as one of the wave's starts; the wave's other start, a cut, may open its telegraph
 *  `cutAfter` s after a landed trip (the start gap waived for it) so it lands no sooner than 1.4 s after the trip.
 *  `on: false`: nothing of it runs (bit-identical). */
export const HUNT_SNARE = {
  on: true,
  stun: 1.0,
  depth: 0.6,
  side: 1.5,
  clearHeight: 0.7,
  litFor: 0.25,
  cutAfter: 0.6,
  /** (the Lead's ruling on the reviewer's read of 3a535d80) no hunt member's hit and no chain applies to him from the trip until
   *  this long (s) after he is back on his feet: `stun` + `rise` = 1.4 s, the earliest a follow-up cut lands */
  rise: 0.4,
  /** (the Lead's second ruling (b)) he has sprinted continuously, and followed no trail, for at least this long (s);
   *  FOLLOWING = on a trail's width with his direction within `crossDeg` of the trail's */
  offTrailFor: 1.0,
  /** (b) the chain may lie across a trail only where his line crosses it at ≥ this (degrees) */
  crossDeg: 30,
  /** (the Lead's second ruling (a)) the warning is the DRAWN line where he will cross it: at the tell's opening a sample
   *  (every `sample` m) within `seenNear` m of his crossing in his ±60° cone with a clear line from his eyes to it */
  sample: 0.5,
  seenNear: 1.0,
  /** (the second ruling) the chain is 4–8 m long, centred on his line or offset so that one end — either — is standable
   *  for its snarer (tried in this order) */
  lengths: [5, 4, 6, 7, 8],
  /** (the Lead's ruling C1) the trip is a warned, answerable HIT costing this many pips (with its mercy i-frames) */
  damage: 1,
  /** (the Lead's harsh setting) > 0: at most one chain every `rearm` s, in place of one per wave. `damage: 2` is allowed
   *  ONLY with `rearm: 30` (uncapped, two 2-pip trips in one crossing killed 20 of 20 on seed 3) */
  rearm: 0,
};
/** Knock the player down for `seconds` — of itself no damage, no mercy i-frames, no `playerDamaged` (the chain's hit is dealt
 *  before it) — by his own `trip(seconds)` where the player has one, else through his body's hitstun (`hurt`, then its length). */
export function tripPlayer(p: Actor, seconds: number): boolean {
  const own = (p as { trip?: (s: number) => void }).trip;
  if (own) {
    own.call(p, seconds);
    return true;
  }
  const body = (p as unknown as { body?: { hurt?: (k: Vec3, heavy: boolean) => void; hurtFor?: number } }).body;
  if (!body?.hurt) return false;
  body.hurt({ x: 0, y: 0, z: 0 }, false);
  body.hurtFor = seconds;
  (p as unknown as { combat?: { interrupt?: (why: string) => void } }).combat?.interrupt?.('hurt');
  return true;
}
/** BREAKING THE TRUCE COSTS ITS SHELTER (the Mechanics Lead's ruling on the rim dance, be38b68a): for `breakFor` s after
 *  any hit of his DAMAGES or WAKES a hunt member (blade, shuriken, Ink Fire and its splash, an assassination; wherever he
 *  stands, wherever it was released), the glade gives him NO shelter — the hunt treats him as on ordinary hunt ground
 *  (notice, the call, slots, marks and landings inside it, cuts land on him there, his releases there are not stamped),
 *  each with its full cue and telegraph. Each further such hit restarts it. When it runs out with him inside, the shelter
 *  returns: no NEW mark opens; a cut telegraphed while it was broken plays out and may land. A REFUSED hit of his breaks
 *  nothing. Signalled by the `huntTruce` event (broken / restored; not yet in the contract — proposed). */
export const HUNT_TRUCE = { breakFor: 4.0 };
/** `strikeAim` (CharacterView, view only): published by every hunt member's open strike. `publish` false only in the
 *  identity test that proves publishing it changes no gameplay state. */
export const HUNT_AIM = { publish: true };
/** THE STAND (s): after its recovery a striker stays on foot, materialised and targetable, `after` s longer before it may
 *  phase or strike again — the punish window: fighting back pays in kills. The user's pick (2026-12-22: option A, 3 s).
 *  Mutable for the bench. */
export const HUNT_STAND = { after: 3 };
/** HOLD WHILE PUNISHED (the Lead's e68b6657): while he is PUNISHING a striker that stands its recovery or its stand, no
 *  OTHER hunter's telegraph may START (one already open plays out). Punishing = a sword swing of his whose wedge reaches
 *  that standing striker (its active frames, `swingActive`, + `grace` after it, so the gaps inside a combo do not release
 *  it), or a throw of his whose line passes within `throwLine` m of it while in flight. Bounded by the STRIKER: the hold
 *  ends the moment its stand ends, it dies or it phases; a held start still counts toward the wave, the start gap is
 *  measured from when it actually starts, and the lull clock is not stretched (a hold spends lull). Mutable: the bench. */
export const HUNT_PUNISH = { on: true, swingActive: 0.12, grace: 0.4, throwLine: 1.0 };

/** The hunt's tuning (the Lead's numbers; the contract states only the rules). Exposed as PHANTOM_AI.hunt. */
export const HUNT = {
  waves: HUNT_WAVES,
  stand: HUNT_STAND,
  /** (FROM OUTSIDE (c), the Lead's 7dccedfc) the ANSWER RANGE (m from HIM): while he stands outside the bounds he may hurt
   *  a sleeping hunter only within it — the range inside which a sprung phantom SEES him and answers at once (its alert
   *  vision, derived: never typed, so the two cannot drift apart); beyond it his hit deflects (no damage, no wake) */
  answerRange: NINJA.visionRangeAlert,
  /** (FROM OUTSIDE (a)) the LET-GO LEASH (m from its POST, main's ordinary rule): an answering hunter keeps on him while he
   *  backs off; beyond it (after main's let-go delay) it goes home hidden at its current health */
  answerLeash: 32,
  /** (FROM OUTSIDE (b)) a hunter he hurt this recently before a LEFT end answers him instead of going home (s) */
  answerWindow: 3,
  /** NOTICE BY EAR (m from the hunter's post, in plan), by the player's pace, on a trail / off the trails. Sneaking is
   *  heard only within `sneak` and only from the hunter's FRONT half (its post's yaw ± 90°, the boundary included);
   *  below `stillBelow` he is not heard whatever his state. */
  notice: {
    trail: { walk: 9, run: 11, sprint: 14 },
    off: { walk: 12, run: 14, sprint: 16 },
    sneak: 3,
    frontHalfDeg: 90,
  },
  /** m/s (horizontal): below this he is not heard; the pace bands' upper edges are the player's own speeds */
  stillBelow: 0.5,
  walkUpTo: MOVE.walkSpeed + 0.25,
  runUpTo: MOVE.runSpeed + 0.25,
  trailHalf: 2.5,
  /** THE CALL: a sleeping hunter within callRadius (m) of him; ahead of his travel = within ± callAheadDeg of his XZ
   *  velocity (when he moves faster than stillBelow) */
  callRadius: 30,
  callAheadDeg: 60,
  /** at most this many STRIKERS at once (arrivals not yet materialised included) */
  strikers: 3,
  /** telegraph starts by DIFFERENT hunters at least this far apart (s; a lone striker keeps its own cooldown) */
  startGap: 2.5,
  /** a woken hunter's first telegraph no earlier than this after the wake cue (s), its first cut no earlier than cutAfter */
  noStrike: 0.8,
  cutAfter: 1.4,
  /** THE LED MARK (m): the lead's cap — the predicted cut point at most this far ahead of him (a sprint's 12.5 m/s × the
   *  1.65 s from an ordinary vanish to its cut is 20.6 m; the pursuit's 14 m would leave every led speed above 8.5 m/s
   *  short) — and the rings searched round that point when it is not itself a valid appear point */
  leadCap: 21,
  /** the led mark stands this far AHEAD of the committed point along his travel (its leap lands `landGap` short of him,
   *  facing him: he runs into the front of the cut), within leadRings of that — always within the blade's 2 m of it */
  leadAhead: 1.5,
  leadRings: [0, 0.5] as readonly number[],
  /** the CLOSE RING (m from him): an arrival's last resort, inside the ordinary band (his own wide top) */
  closeRing: [2.5, 3.0, 3.5, 4.0] as readonly number[],
  /** the wake cue's `ambush.duration` (s, ≥ 0.6): the cover tell — no opening vanish before it ends */
  coverTell: 0.6,
  /** SHADOWS: drawn ones paced this far from him (m); at most drawnShadows drawn, the rest wait hidden at their posts */
  shadowBand: [10, 16] as const,
  drawnShadows: 4,
  /** drawn shadows keep at least this far beyond every glade's edge (m) */
  gladeShadowClear: 2,
  /** THE END: his bounds' centre outside the hunt's bounds continuously this long (s) */
  endOutside: 1,
  /** the trail index's bucket (m) */
  cell: 4,
} as const;

/** The hunts of a level (`Level.hunts`). */
export function huntsOf(level: Level): readonly Hunt[] {
  return level.hunts ?? [];
}
/** The hunt id an ambush spawn names (`ambush.hunt`), or null. */
export function huntOfSpawn(ambush: unknown): number | null {
  const h = (ambush as { hunt?: unknown } | null | undefined)?.hunt;
  return typeof h === 'number' ? h : null;
}

/** Is (x, z) inside the closed polygon `poly` (either winding; edges and vertices count as inside)? Even-odd rule. */
export function insidePolygon(poly: readonly { x: number; z: number }[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (segDist(x, z, a, b) < 1e-9) return true; // on an edge or a vertex
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** The distance in XZ between the segments a → b and c → d (0 where they cross). */
export function segSegDist(a: Vec3, b: Vec3, c: Vec3, d: Vec3): number {
  const cr = (o: Vec3, p: Vec3, q: Vec3) => (p.x - o.x) * (q.z - o.z) - (p.z - o.z) * (q.x - o.x);
  if (cr(a, b, c) * cr(a, b, d) < 0 && cr(c, d, a) * cr(c, d, b) < 0) return 0;
  return Math.min(segDist(a.x, a.z, c, d), segDist(b.x, b.z, c, d), segDist(c.x, c.z, a, b), segDist(d.x, d.z, a, b));
}

/** Distance in plan from (x, z) to the segment a–b. */
export function segDist(x: number, z: number, a: { x: number; z: number }, b: { x: number; z: number }): number {
  const ex = b.x - a.x, ez = b.z - a.z;
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / len2)) : 0;
  return Math.hypot(a.x + t * ex - x, a.z + t * ez - z);
}

/** Inside a closed XZ disk (distance ≤ radius). */
export function inDisk(d: { pos: Vec3; radius: number }, x: number, z: number): boolean {
  return Math.hypot(x - d.pos.x, z - d.pos.z) <= d.radius;
}

/**
 * The hunt's ground, prepared once: "ON A TRAIL" = XZ distance ≤ `trailHalf` to the nearest segment of any named path
 * (each path's own consecutive points; paths are not joined to one another), or inside a clearing — EXACT, with the
 * segments bucketed by a coarse grid so a test reads a handful of them.
 */
export class HuntGround {
  readonly hunt: Hunt;
  private readonly level: Level;
  private readonly half: number;
  private readonly segs: { a: Vec3; b: Vec3 }[] = [];
  private readonly buckets = new Map<string, number[]>();
  constructor(level: Level, hunt: Hunt) {
    this.hunt = hunt;
    this.level = level;
    this.half = hunt.trailHalf ?? HUNT.trailHalf;
    for (const id of hunt.trails) {
      const p = (level.paths ?? []).find((q) => q.id === id);
      if (!p) continue;
      for (let k = 1; k < p.points.length; k++) this.segs.push({ a: p.points[k - 1], b: p.points[k] });
    }
    const c = HUNT.cell;
    this.segs.forEach((s, i) => {
      const x0 = Math.floor((Math.min(s.a.x, s.b.x) - this.half) / c), x1 = Math.floor((Math.max(s.a.x, s.b.x) + this.half) / c);
      const z0 = Math.floor((Math.min(s.a.z, s.b.z) - this.half) / c), z1 = Math.floor((Math.max(s.a.z, s.b.z) + this.half) / c);
      for (let ix = x0; ix <= x1; ix++)
        for (let iz = z0; iz <= z1; iz++) {
          const k = `${ix},${iz}`;
          const l = this.buckets.get(k);
          if (l) l.push(i);
          else this.buckets.set(k, [i]);
        }
    });
  }
  /** Is (x, z) inside the hunt's bounds (edges inside)? */
  inside(x: number, z: number): boolean {
    return insidePolygon(this.hunt.bounds, x, z);
  }
  /** Is (x, z) on a trail (exact)? */
  onTrail(x: number, z: number): boolean {
    if ((this.hunt.clearings ?? []).some((cl) => inDisk(cl, x, z))) return true;
    const l = this.buckets.get(`${Math.floor(x / HUNT.cell)},${Math.floor(z / HUNT.cell)}`);
    if (!l) return false;
    for (const i of l) if (segDist(x, z, this.segs[i].a, this.segs[i].b) <= this.half + 1e-9) return true;
    return false;
  }
  /** (THE SNARE, the Lead's ruling (b)) may a chain lie at (x, z) for a man running along (ux, uz)? Off every trail and
   *  clearing: yes. In a clearing: no. On a trail: only where his line CROSSES every trail segment there at ≥ `minDeg`. */
  crossingOk(x: number, z: number, ux: number, uz: number, minDeg: number): boolean {
    if ((this.hunt.clearings ?? []).some((cl) => inDisk(cl, x, z))) return false;
    const l = this.buckets.get(`${Math.floor(x / HUNT.cell)},${Math.floor(z / HUNT.cell)}`);
    if (!l) return true;
    const cosMax = Math.cos((minDeg * Math.PI) / 180);
    for (const i of l) {
      const s = this.segs[i];
      if (segDist(x, z, s.a, s.b) > this.half + 1e-9) continue;
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, L = Math.hypot(dx, dz) || 1;
      if (Math.abs((dx * ux + dz * uz) / L) > cosMax + 1e-9) return false; // (within minDeg of running along it)
    }
    return true;
  }
  /** (THE CHAIN) why its band — everything within `half` m of a → b — may not lie here for a man running along (ux, uz), or
   *  null. EXACT distances, no samples: never touching any glade of any hunt, nor a clearing, nor a trail he would be
   *  running along (within `minDeg` of its direction). */
  chainRefusal(a: Vec3, b: Vec3, half: number, ux: number, uz: number, minDeg: number): string | null {
    const touches = (d: { pos: Vec3; radius: number }) => segDist(d.pos.x, d.pos.z, a, b) <= d.radius + half + 1e-9;
    for (const h of this.level.hunts ?? []) if ((h.glades ?? []).some(touches)) return 'chain in a glade';
    if ((this.hunt.glades ?? []).some(touches)) return 'chain in a glade';
    if ((this.hunt.clearings ?? []).some(touches)) return 'chain along a trail (< 30°) or in a clearing';
    const cosMax = Math.cos((minDeg * Math.PI) / 180);
    for (const s of this.segs) {
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, L = Math.hypot(dx, dz) || 1;
      if (Math.abs((dx * ux + dz * uz) / L) > cosMax + 1e-9 && segSegDist(a, b, s.a, s.b) <= this.half + half + 1e-9) return 'chain along a trail (< 30°) or in a clearing';
    }
    return null;
  }
  /** (THE SNARE, the Lead's second ruling (b)) is a man at (x, z) running along (ux, uz) FOLLOWING a trail: on a trail's
   *  width with his direction within `maxDeg` of that trail's there? (Crossing it at a wider angle is not following.) */
  follows(x: number, z: number, ux: number, uz: number, maxDeg: number): boolean {
    const l = this.buckets.get(`${Math.floor(x / HUNT.cell)},${Math.floor(z / HUNT.cell)}`);
    if (!l) return false;
    const cosMin = Math.cos((maxDeg * Math.PI) / 180);
    for (const i of l) {
      const s = this.segs[i];
      if (segDist(x, z, s.a, s.b) > this.half + 1e-9) continue;
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z, L = Math.hypot(dx, dz) || 1;
      if (Math.abs((dx * ux + dz * uz) / L) >= cosMin - 1e-9) return true;
    }
    return false;
  }
  /** Is (x, z) inside one of the hunt's clearings? */
  inClearing(x: number, z: number): boolean {
    return (this.hunt.clearings ?? []).some((cl) => inDisk(cl, x, z));
  }
  /** The glade (x, z) is inside, or null. */
  glade(x: number, z: number): { pos: Vec3; radius: number } | null {
    return (this.hunt.glades ?? []).find((g) => inDisk(g, x, z)) ?? null;
  }
  /** At least `clear` metres beyond every glade's edge. */
  clearOfGlades(x: number, z: number, clear: number): boolean {
    return (this.hunt.glades ?? []).every((g) => Math.hypot(x - g.pos.x, z - g.pos.z) >= g.radius + clear - 1e-9);
  }
}

export type Pace = 'still' | 'sneak' | 'walk' | 'run' | 'sprint';
/** His pace from his horizontal speed and whether he crouch-walks (the player's own bands: walk ≤ walkSpeed, run ≤
 *  runSpeed). Below the still threshold he is not heard whatever his state. */
export function paceOf(speed: number, crouchWalking: boolean): Pace {
  if (speed < HUNT.stillBelow) return 'still';
  if (crouchWalking) return 'sneak';
  if (speed <= HUNT.walkUpTo) return 'walk';
  if (speed <= HUNT.runUpTo) return 'run';
  return 'sprint';
}
/** A player's pace now, read from his MOTOR STATE and his horizontal speed: crouch-walking (the sneak state, on the
 *  ground) is a sneak; airborne, sliding and rolling he is classed by horizontal speed alone. */
export function paceOfPlayer(p: Actor): Pace {
  const v = (p as { view?: () => { grounded?: boolean; anim?: string } }).view?.();
  const airborne = v?.grounded === false;
  const moving = v?.anim === 'slide' || v?.anim === 'dodge' || v?.anim === 'roll';
  return paceOf(Math.hypot(p.vel.x, p.vel.z), !airborne && !moving && !!stealthOf(p).sneaking);
}

/**
 * NOTICE BY EAR: does a sleeping hunter at `post` facing `yaw` hear him at `at` moving at `pace`? By pace and by on /
 * off a trail (any direction, no cone, no line); sneaking only within `sneak` and only from its front half (± 90°,
 * inclusive); standing still never.
 */
export function hears(post: Vec3, yaw: number, at: { x: number; z: number }, pace: Pace, onTrail: boolean): boolean {
  if (pace === 'still') return false;
  const dx = at.x - post.x, dz = at.z - post.z;
  const d = Math.hypot(dx, dz);
  if (pace === 'sneak') {
    if (d > HUNT.notice.sneak + 1e-9) return false;
    if (d < 1e-9) return true;
    const fx = Math.sin(yaw), fz = Math.cos(yaw); // (yaw 0 faces +Z)
    return (dx * fx + dz * fz) / d >= Math.cos((HUNT.notice.frontHalfDeg * Math.PI) / 180) - 1e-9;
  }
  return d <= (onTrail ? HUNT.notice.trail : HUNT.notice.off)[pace] + 1e-9;
}

/** A boss spawn (its `boss` set, or a shogun), as pursuit validation reads it. */
function bossSpawn(e: EnemySpawn): boolean {
  return !!e.boss || e.kind === 'shogun';
}

/**
 * MEMBERSHIP (hunt validation): per hunt id, its VALID hunt groups — every authored spawn with that groupId is an ambush
 * phantom naming the SAME hunt and posted inside its `bounds`, and the group is no boss's group or escort — and the
 * errors for every other group naming a hunt (such a group runs as an ordinary leashed ambush, with no pursuit). Hunt
 * ids are unique; every trail resolves to exactly one path with ≥ 2 points.
 */
/** (huntMembership's UNANSWERABLE report) a probe: can a hunter of the level's hunt ARRIVE for a player standing at `at`
 *  (its own arrival search: every ring, the close ring, the reach rule)? Supplied by the phantom (`huntArrivalExists`). */
export type HuntArrivalProbe = (level: Level, at: Vec3) => boolean;
export function huntMembership(level: Level, opts: { grid?: number; arrival?: HuntArrivalProbe } = {}): { groups: Map<number, Set<number>>; errors: string[]; tops: string[]; unanswerable: string[] } {
  const errors: string[] = [];
  const tops: string[] = [];
  const unanswerable: string[] = [];
  const hunts = huntsOf(level);
  const byId = new Map<number, Hunt>();
  for (const h of hunts) {
    if (byId.has(h.id)) errors.push(`hunt ${h.id}: duplicate id`);
    else byId.set(h.id, h);
    if (h.bounds.length < 3) errors.push(`hunt ${h.id}: bounds need ≥ 3 vertices`);
    for (const t of h.trails) {
      const ps = (level.paths ?? []).filter((p) => p.id === t);
      if (ps.length !== 1 || ps[0].points.length < 2) errors.push(`hunt ${h.id}: trail '${t}' must resolve to exactly one path with ≥ 2 points`);
    }
  }
  const all = level.spawns.enemies;
  const bossGroups = new Set(all.filter(bossSpawn).map((e) => e.groupId));
  const groups = new Map<number, Set<number>>();
  const named = new Map<number, number[]>(); // groupId → hunt ids its members name
  for (const e of all) {
    const h = huntOfSpawn(e.ambush);
    if (h !== null) named.set(e.groupId, [...(named.get(e.groupId) ?? []), h]);
  }
  for (const [gid, ids] of named) {
    const members = all.filter((e) => e.groupId === gid);
    const hid = ids[0];
    const hunt = byId.get(hid);
    const why = !hunt
      ? `names no existing hunt (${hid})`
      : bossGroups.has(gid)
        ? `shares a boss's groupId`
        : members.some((e) => e.kind !== 'ninja' || e.class !== 'phantom' || !e.ambush || huntOfSpawn(e.ambush) !== hid)
          ? `has a member that is not an ambush phantom of hunt ${hid}`
          : members.some((e) => !insidePolygon(hunt.bounds, e.pos.x, e.pos.z))
            ? `has a member posted outside hunt ${hid}'s bounds`
            : null;
    if (why) {
      errors.push(`group ${gid} ${why}: it runs as a plain leashed ambush`);
      continue;
    }
    const s = groups.get(hid) ?? new Set<number>();
    s.add(gid);
    groups.set(hid, s);
  }
  // NO HIGH TOPS: a solid whose top (≥ 0.5 × 0.5 m, a body can stand on it) lies inside a hunt's bounds more than the
  // phantom's reach above the terrain round it (its footprint's corners and centre: the lowest) — reported, never thrown
  if (hunts.length && level.terrain) {
    const hf = new Heightfield(level.terrain);
    for (const so of level.solids ?? []) {
      const b = so.box;
      if (b.max.x - b.min.x < 0.5 || b.max.z - b.min.z < 0.5) continue;
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      const h = hunts.find((q) => insidePolygon(q.bounds, cx, cz));
      if (!h) continue;
      const ground = Math.min(...[[cx, cz], [b.min.x, b.min.z], [b.max.x, b.min.z], [b.min.x, b.max.z], [b.max.x, b.max.z]].map(([x, z]) => hf.height(x, z)));
      if (b.max.y - ground > HUNT_REACH_UP + 1e-6) tops.push(`hunt ${h.id}: solid ${so.id} top ${(b.max.y - ground).toFixed(2)} m above the ground at (${cx.toFixed(1)}, ${cz.toFixed(1)}) — beyond the phantom's reach (${HUNT_REACH_UP} m)`);
    }
  }
  // UNANSWERABLE (the reviewer's read of c654a272 (2)): standable places inside a hunt's bounds (outside its glades), on a
  // `grid` m grid, where the hunt's OWN arrival search finds no appear point for a player standing there — a walled hollow
  // no hunter can arrive in is a level fault this names. Only with a probe (the phantom's); reported, never thrown.
  if (opts.arrival && hunts.length) {
    const g = opts.grid ?? 1;
    const phys = new PhysicsWorld(level);
    for (const h of hunts) {
      const xs = h.bounds.map((q) => q.x), zs = h.bounds.map((q) => q.z);
      for (let x = Math.ceil(Math.min(...xs) / g) * g; x <= Math.max(...xs); x += g)
        for (let z = Math.ceil(Math.min(...zs) / g) * g; z <= Math.max(...zs); z += g) {
          if (!insidePolygon(h.bounds, x, z)) continue;
          if ((h.glades ?? []).some((gl) => Math.hypot(x - gl.pos.x, z - gl.pos.z) <= gl.radius)) continue;
          const top = phys.groundHeight(x, z);
          if (!Number.isFinite(top.y) || isUnstandableTop(top.solid as { tag?: string } | null)) continue;
          if (!opts.arrival(level, { x, y: top.y, z })) unanswerable.push(`hunt ${h.id}: no hunter can arrive for a player standing at (${x.toFixed(1)}, ${top.y.toFixed(2)}, ${z.toFixed(1)})`);
        }
    }
  }
  return { groups, errors, tops, unanswerable };
}
/** The phantom's reach up (APPEAR.strikeUp: a cut lands on feet at most this above its own). */
export const HUNT_REACH_UP = 2.0;

const MEMBERSHIP = new WeakMap<Level, ReturnType<typeof huntMembership>>();
/** The level's hunt membership, validated once per level object. */
export function membershipFor(level: Level): ReturnType<typeof huntMembership> {
  let v = MEMBERSHIP.get(level);
  if (!v) MEMBERSHIP.set(level, (v = huntMembership(level)));
  return v;
}
/** Is a spawn of `groupId` naming hunt `huntId` a member of a VALID hunt group of `level`? */
export function isHuntMember(level: Level | null, huntId: number | null, groupId: number): boolean {
  return !!level && huntId !== null && !!membershipFor(level).groups.get(huntId)?.has(groupId);
}
