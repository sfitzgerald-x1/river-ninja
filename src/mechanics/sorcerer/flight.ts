// WHERE THE SORCERER MAY FLY. He is a camp's enemy who floats, not a scout: `Ground` answers, for any point, whether he may
// hover there, from data he checks on every step. He never
//  - leaves the leash round his post, or the level;
//  - passes over anything taller than LOW (walls, roofs, tree trunks, eaves, lintels), with a body's room to spare;
//  - crosses a gate (open or shut), an arena seal or a barred gate, or a court's edge from either side;
//  - crosses water (SORCERER.overWater: he may), a hazard or a cliff's edge;
//  - backs away up a bank the player cannot climb after him (single terrace steps he crosses);
//  - hangs in dense growth, where the player could not see him.
// With EnemySpawn.fightAt his ground lies round THAT point, and `Crossing` is the one way between it and where he waits.
import type { Level, River, SimContext, Solid } from '../../core/contract';
import { BODY_SIZE, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { distXZ, lerp } from '../../core/math';
import { bodyBox, riverSampleInto, solidOverlaps, type WaterHit } from '../../core/physics';
import { hazardAt } from '../enemies';
import { supportOnCap } from '../shared/kinematics';
import { FIRE } from '../shared/tuning';
import { SORCERER } from './spells';

export const FLIGHT = {
  low: 1.2, // m: a crate or a kerb he passes over; anything taller is a wall to him
  side: 1.0, // m kept from the side of anything tall …
  tree: 2.0, // … and from a trunk or a cane: among trees he could not be seen
  gate: 1.0, // m kept from a gate's, seal's or bar's box
  cliff: 1.0, // m the ground may rise or fall over one probe
  bank3: 3 * Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180), // m the ground may rise or fall over 3 m: as steep as a player can stand on
  level: 0.2, // m per m: from such a bank he may still go any way that climbs no more than this
  follow: 2.0, // m: a player who stands this much higher than the ground under him (a rock, a crate, up a slope) raises him by as much, so that he is as far out of a sword's reach and as well in view as from level ground; from higher up (a roof) he can be got at
  probe: 0.5, // m between probes along a way
  inside: 2.0, // m past the first open, dry point of his fighting ground: there a crossing ends
  bank: 0.25 as number, // m: water deeper than this parts two banks. A flooded rice terrace of 0.15 m is no river: at 0.05 the strips of a rice camp shut him onto one terrace
  arch: 8.0, // m: the most a crossing is bent upward in its middle to clear what stands in its way
} as const;

const inXZ = (b: Box3, x: number, z: number, g = 0): boolean => x >= b.min.x - g && x <= b.max.x + g && z >= b.min.z - g && z <= b.max.z + g;

/** The square metre a point lies in, as `farBank` counts them. */
const metre = (x: number, z: number): number => Math.round(x) * 100003 + Math.round(z);
/** Math.hypot(a, b) > most (most > 0): squares decide, and the builtin only where they are too near to each other to say. */
const longer = (a: number, b: number, most: number): boolean => {
  const [q, m] = [a * a + b * b, most * most];
  return q < m * (1 - 1e-9) ? false : q > m * (1 + 1e-9) ? true : Math.hypot(a, b) > most;
};
const SAMPLE = { dist: 0, halfWidth: 0, surfaceY: 0, along: 0 };

/** WHAT LIES ROUND A FAN OF WAYS from one place, asked once for all of its points (`Ground.round`). A point outside its square asks the world. */
interface Round {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** the river segments that can reach into the square, each by its box as core/physics.ts waterAt draws it, in the level's order */
  wet: { river: River; x0: number; x1: number; z0: number; z1: number }[];
  solids: Solid[];
  killVolume: boolean;
  thicket: boolean;
  /** the place the ways begin at, its `top` and its `bank` … */
  x: number;
  z: number;
  top: number;
  banked: boolean;
  /** … and the last point `reach` has passed, with its `bank` */
  endX: number;
  endZ: number;
  endBanked: boolean;
}

export class Ground {
  private readonly shut: Box3[] = [];
  /** He walks (calm, on his feet) and does not hang: then a top nobody can stand on is closed to him, however low it is. (set by its owner) */
  afoot = false;
  /** Walkable high built floor (e.g. Watch gallery y=77.6 over terrain y=50.9); null on terrain / level ground. */
  deckY: number | null = null;
  /** Battle canopy boxes (Battle.canopies) the sorcerer must not hover or charge with his head inside. */
  canopies: readonly Box3[] = [];
  /** He flies home, calm: the way he came is open to him over a bank too, or a post on one, or near a brink, would be closed to him for good
   *  and he would hang beside it. (set by its owner) */
  homeward = false;
  /** Under a roof: m from the ground to just over his head as he hangs now. What lies higher than that is then no wall to him, so that he
   *  finds the way out from under it; in the open (null) every roof is one, and he never flies in under it. (set by its owner) */
  head: number | null = null;
  /** THE EDGE of a heart battle's ground: is x / z on its wrong side for him? Null: the level has no battles. (set by its owner) */
  edge: ((x: number, z: number) => boolean) | null = null;
  /** That ground takes the place of his leash (shared/battle.ts `heldGround`). (set by its owner) */
  held = false;
  /** Optional predicate (battles with `acts` only): returns true for spots on the open act's ground where water inside the ground does not part it (Lead d4735fa5). */
  crossesWater: ((ctx: SimContext, x: number, z: number) => boolean) | null = null;
  /** Optional predicate (battles with `acts` only): on the open act's ground that ground decides, not the court his post stands in: a season may reach beyond the old court. */
  ofTheAct: ((ctx: SimContext, x: number, z: number) => boolean) | null = null;
  /** Per square metre: is it dry ground on the far side of water from his post? (asked once each) */
  private readonly far = new Map<number, boolean>();
  /** only while `round` runs: the world stands still in it */
  private near: Round | null = null;
  private readonly courts: { box: Box3; inside: boolean }[] = [];

  constructor(
    level: Level,
    readonly post: Vec3,
  ) {
    const court = (box: Box3 | undefined) => box && this.courts.push({ box, inside: inXZ(box, post.x, post.z) });
    for (const f of level.forts) {
      if (f.gate) this.shut.push(f.gate);
      this.shut.push(...(f.seal ?? []));
      court(f.courtyard);
      court(f.sealInside);
    }
    for (const g of level.barredGates ?? []) {
      this.shut.push(...g.bar);
      court(g.court);
    }
  }

  /** `f`, a fan of ways of at most `want` m from `from`, with what lies round them asked once. Nothing may move or change in `f`. */
  round(ctx: SimContext, from: Vec3, want: number, f: () => void): void {
    const ph = ctx.physics;
    const far = want + 2.5; // (a probe looks FLIGHT.tree, or a bank's 1.5 m, past itself)
    const [x0, x1, z0, z1] = [from.x - far, from.x + far, from.z - far, from.z + far];
    const all: Box3 = { min: { x: x0, y: -Infinity, z: z0 }, max: { x: x1, y: Infinity, z: z1 } };
    const wet: Round['wet'] = [];
    for (const river of ph.level.rivers) {
      const { points: p, widths: w } = river;
      for (let i = 0; i < p.length - 1; i++) {
        const a = p[i], b = p[i + 1], h = Math.max(w[i], w[i + 1]) / 2 + 0.01;
        const s = { river, x0: Math.min(a.x, b.x) - h, x1: Math.max(a.x, b.x) + h, z0: Math.min(a.y, b.y) - h, z1: Math.max(a.y, b.y) + h };
        if (s.x1 >= x0 && s.x0 <= x1 && s.z1 >= z0 && s.z0 <= z1) wet.push(s);
      }
    }
    const o: Round = { x0, x1, z0, z1, wet, solids: ph.querySolids(all), killVolume: ph.inZone(all, 'killVolume'), thicket: ph.inZone(all, 'thicket'), x: NaN, z: NaN, top: 0, banked: false, endX: NaN, endZ: NaN, endBanked: false };
    this.near = o;
    try {
      o.top = this.top(ctx, from.x, from.z);
      o.banked = this.bank(ctx, from.x, from.z);
      o.x = from.x;
      o.z = from.z;
      f();
    } finally {
      this.near = null;
    }
  }
  /** `physics.waterAt`; in a `round` only the segments near it are gone through. */
  water(ctx: SimContext, x: number, z: number): WaterHit | null {
    const o = this.near;
    if (!o || !(x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1)) return ctx.physics.waterAt(x, z);
    let done: River | null = null;
    for (const w of o.wet) {
      if (w.river === done || !(x >= w.x0 && x <= w.x1 && z >= w.z0 && z <= w.z1)) continue;
      done = w.river;
      const s = riverSampleInto(w.river, x, z, SAMPLE);
      if (!s || !(s.dist <= s.halfWidth)) continue;
      const depth = s.surfaceY - ctx.physics.terrain.height(x, z);
      if (depth > 0) return { surfaceY: s.surfaceY, depth, river: w.river };
    }
    return null;
  }
  private zone(ctx: SimContext, b: Box3, kind: 'killVolume' | 'thicket'): boolean {
    const o = this.near;
    return !(o && !o[kind] && within(o, b)) && ctx.physics.inZone(b, kind);
  }
  /** Has `farBank` its answer for every probe of this way? It keeps the FIRST point asked in each square metre, so a way may be left out, or taken out
   *  of its turn, only when walking it would add none. */
  known(from: Vec3, dir: { x: number; z: number }, want: number): boolean {
    for (let d = Math.min(FLIGHT.probe, want); ; d = Math.min(d + FLIGHT.probe, want)) {
      if (!this.far.has(metre(from.x + dir.x * d, from.z + dir.z * d))) return false;
      if (d >= want - 1e-9) return true;
    }
  }

  /** Dry ground with water between it and his post belongs to someone else: he may hang over the water, not over that bank. */
  private farBank(ctx: SimContext, x: number, z: number): boolean {
    const key = metre(x, z);
    const known = this.far.get(key);
    if (known !== undefined) return known;
    const far = this.across(ctx, x, z);
    this.far.set(key, far);
    return far;
  }
  /** The same asked for the exact point, not for its square metre: a player at the water's edge stands on one side of it. */
  across(ctx: SimContext, x: number, z: number): boolean {
    const deep = (px: number, pz: number) => (this.water(ctx, px, pz)?.depth ?? 0) > FLIGHT.bank;
    let far = false;
    if (!deep(x, z)) {
      const n = Math.ceil(Math.hypot(x - this.post.x, z - this.post.z));
      for (let i = 1; i < n && !far; i++) far = deep(this.post.x + ((x - this.post.x) * i) / n, this.post.z + ((z - this.post.z) * i) / n);
    }
    return far;
  }
  /** The terrain, or the water's surface over it when he may fly there. */
  top(ctx: SimContext, x: number, z: number): number {
    if (this.near && x === this.near.x && z === this.near.z) return this.near.top;
    if (this.deckY !== null) return ctx.physics.groundHeight(x, z, this.deckY + FLIGHT.low).y;
    const t = ctx.physics.terrainHeight(x, z);
    return SORCERER.overWater ? Math.max(t, this.water(ctx, x, z)?.surfaceY ?? t) : t;
  }
  /** Is the ground at x / z a face, a brink or its foot (it changes by more than 2 m within 1 m)? Judged by the place, never by his step:
   *  by short steps, or going along it, he crept over a cliff's edge and found no way back. Water hides what lies under it. */
  private sheer(ctx: SimContext, x: number, z: number): boolean {
    return this.steep(ctx, x, z, FLIGHT.probe, 2 * FLIGHT.cliff);
  }
  /** Does x / z lie on a bank steeper, over 3 m, than a player can stand on (or at its brink or foot)? Up there no sword would reach him. */
  bank(ctx: SimContext, x: number, z: number): boolean {
    const o = this.near;
    if (o && x === o.x && z === o.z) return o.banked;
    if (o && x === o.endX && z === o.endZ) return o.endBanked;
    return this.steep(ctx, x, z, 1.5, FLIGHT.bank3);
  }
  private steep(ctx: SimContext, x: number, z: number, r: number, most: number): boolean {
    const ph = ctx.physics;
    return (
      longer(ph.terrainHeight(x + r, z) - ph.terrainHeight(x - r, z), ph.terrainHeight(x, z + r) - ph.terrainHeight(x, z - r), most) &&
      longer(this.top(ctx, x + r, z) - this.top(ctx, x - r, z), this.top(ctx, x, z + r) - this.top(ctx, x, z - r), most)
    );
  }
  /** What stands or hangs over x / z, `n` m round it, between a crate's height and the highest he may ever be there. */
  private above(ctx: SimContext, x: number, z: number, t: number, n: number): Solid[] {
    const high = SORCERER.height + FLIGHT.follow + BODY_SIZE.ninja.height + 0.3;
    const b: Box3 = { min: { x: x - n, y: t + FLIGHT.low, z: z - n }, max: { x: x + n, y: t + high, z: z + n } };
    const o = this.near;
    return o && within(o, b) ? o.solids.filter((q) => solidOverlaps(q, b)) : ctx.physics.querySolids(b);
  }
  /** m from the ground at x / z up to the lowest roof over his body there; Infinity in the open. */
  room(ctx: SimContext, x: number, z: number): number {
    const t = this.top(ctx, x, z);
    let room = Infinity;
    for (const q of this.above(ctx, x, z, t, FLIGHT.side))
      if (q.tag !== 'trunk' && q.tag !== 'cane' && q.box.min.y > t + FLIGHT.low && inXZ(q.box, x, z, FLIGHT.side)) room = Math.min(room, q.box.min.y - t);
    return room;
  }
  /** The height of the ground he would hover over at x / z, or null when he may not be there. `leaving`: he comes off a bank. */
  at(ctx: SimContext, x: number, z: number, leaving = false): number | null {
    if (!this.held && Math.hypot(x - this.post.x, z - this.post.z) > SORCERER.leash) return null;
    if (this.edge?.(x, z)) return null;
    const lb = ctx.level.bounds;
    if (!inXZ(lb, x, z, -1)) return null;
    for (const b of this.shut) if (inXZ(b, x, z, FLIGHT.gate)) return null;
    for (const c of this.courts) if (inXZ(c.box, x, z) !== c.inside && !this.ofTheAct?.(ctx, x, z)) return null;
    const ph = ctx.physics;
    const s = FLIGHT.side;
    const t = this.top(ctx, x, z);
    if (this.deckY !== null) {
      const gh = ph.groundHeight(x, z, this.deckY + FLIGHT.low);
      if (gh.solid === null || Math.abs(gh.y - this.deckY) > FLIGHT.cliff) return null;
    } else if (this.sheer(ctx, x, z) || (!leaving && !this.homeward && this.bank(ctx, x, z))) return null;
    if (SORCERER.overWater) {
      if (this.zone(ctx, { min: { x: x - s, y: t - 0.5, z: z - s }, max: { x: x + s, y: t + 1.6, z: z + s } }, 'killVolume') || (!this.crossesWater?.(ctx, x, z) && this.farBank(ctx, x, z))) return null;
    } else {
      const w = ph.waterAt(x, z);
      if ((w && w.depth > FIRE.waterDepth) || hazardAt(ph, { x, y: t, z })) return null;
    }
    if (this.zone(ctx, { min: { x: x - s, y: t, z: z - s }, max: { x: x + s, y: t + 1.6, z: z + s } }, 'thicket')) return null;
    const n = FLIGHT.tree;
    for (const q of this.above(ctx, x, z, t, n)) {
      if (q.tag === 'trunk' || q.tag === 'cane') return null;
      if (inXZ(q.box, x, z, s) && (this.head === null || q.box.min.y < t + this.head)) return null;
    }
    if (this.afoot && supportOnCap(ph, x, this.deckY !== null ? t : ph.groundHeight(x, z, ph.terrainHeight(x, z) + FLIGHT.low).y, z, BODY_SIZE.ninja.radius, BODY_SIZE.ninja.height)) return null;
    return t;
  }

  /** Where a straight way from `from` toward `to` comes well inside his ground, over dry land; `to` itself if it never does. */
  entry(ctx: SimContext, from: Vec3, to: Vec3): Vec3 {
    const l = distXZ(from, to);
    let first = Infinity;
    for (let d = 0; d <= l; d += FLIGHT.probe) {
      const t = l > 0 ? d / l : 0;
      const x = lerp(from.x, to.x, t);
      const z = lerp(from.z, to.z, t);
      const y = this.at(ctx, x, z);
      if (y === null || ctx.physics.waterAt(x, z)) continue;
      first = Math.min(first, d);
      if (d >= first + FLIGHT.inside - 1e-9) return { x, y, z };
    }
    return to;
  }

  /** How far (≤ want) he may fly from `from` along the unit `dir`. */
  reach(ctx: SimContext, from: Vec3, dir: { x: number; z: number }, want: number): number {
    let y = this.top(ctx, from.x, from.z);
    let ok = 0;
    // (on a bank already, as with a post there: any way that does not climb is open, until he is off it)
    let leaving = !this.homeward && this.bank(ctx, from.x, from.z);
    for (let d = Math.min(FLIGHT.probe, want); ; d = Math.min(d + FLIGHT.probe, want)) {
      const [x, z] = [from.x + dir.x * d, from.z + dir.z * d];
      const g = this.at(ctx, x, z, leaving);
      if (g === null || Math.abs(g - y) > FLIGHT.cliff) return ok;
      if (leaving && !this.bank(ctx, x, z)) leaving = false;
      if (leaving && g - y > FLIGHT.level * (d - ok) + 1e-9) return ok;
      y = g;
      ok = d;
      // (`at` has just refused every bank, unless he is leaving one, and then it was asked in the line above)
      if (this.near && this.deckY === null && !this.homeward) {
        this.near.endX = x;
        this.near.endZ = z;
        this.near.endBanked = leaving;
      }
      if (d >= want - 1e-9) return ok;
    }
  }
  /** Does a gate (open or shut), a seal, a bar or a court he does not belong in lie between `a` and `b`? For him who goes in smoke: `at` knows only the
   *  place he comes to, and behind an open gate that is as good as any. */
  parted(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
    // (posted within its margin he may still go away from it, not through it)
    return this.shut.some((q) => cuts(q, a, b, inXZ(q, a.x, a.z, FLIGHT.gate) ? 0 : FLIGHT.gate)) || this.courts.some((c) => !c.inside && cuts(c.box, a, b, 0));
  }
  /** Does a hovering sorcerer at (x, y, z) have his head (y + 1.65) or upper body inside any battle canopy box? (Passing below is fine.) */
  inCanopy(x: number, y: number, z: number): boolean {
    for (const c of this.canopies) {
      if (x >= c.min.x - 0.35 && x <= c.max.x + 0.35 && z >= c.min.z - 0.35 && z <= c.max.z + 0.35 && y + 1.65 >= c.min.y && y <= c.max.y) return true;
    }
    return false;
  }
  /** Is the straight way from `a` to `b` open to him all along? */
  open(ctx: SimContext, a: Vec3, b: Vec3): boolean {
    const l = distXZ(a, b);
    return l < 1e-6 || this.reach(ctx, a, { x: (b.x - a.x) / l, z: (b.z - a.z) / l }, l) >= l - 1e-6;
  }
}

/** Does the box lie in the square, seen from above? */
const within = (o: Round, b: Box3): boolean => b.min.x >= o.x0 && b.max.x <= o.x1 && b.min.z >= o.z0 && b.max.z <= o.z1;

/** Does the straight way from `a` to `b` touch the box, grown by `g` m, seen from above? */
function cuts(box: Box3, a: { x: number; z: number }, b: { x: number; z: number }, g: number): boolean {
  let [from, to] = [0, 1];
  for (const k of ['x', 'z'] as const) {
    const [lo, hi, d] = [box.min[k] - g - a[k], box.max[k] + g - a[k], b[k] - a[k]];
    if (Math.abs(d) < 1e-9) {
      if (lo > 0 || hi < 0) return false;
      continue;
    }
    from = Math.max(from, Math.min(lo / d, hi / d));
    to = Math.min(to, Math.max(lo / d, hi / d));
  }
  return from <= to;
}

/**
 * THE WAY OVER, between the place where he waits and his fighting ground: straight over the ground, its height going evenly from
 * the one to the other. Only where something solid stands in that line is it bent upward, by no more than clears it. He goes
 * back by the same way.
 */
export class Crossing {
  /** m over the ground */
  readonly len: number;
  private arch = 0;

  constructor(
    ctx: SimContext,
    readonly from: Vec3,
    readonly end: Vec3,
  ) {
    this.len = distXZ(from, end);
    while (this.arch < FLIGHT.arch && !this.clear(ctx)) this.arch += 0.5;
    if (!this.clear(ctx)) this.arch = 0; // (no way over it: he will stop before it)
  }
  /** His feet, `s` m along it. */
  at(s: number): Vec3 {
    const t = s / this.len;
    return { x: lerp(this.from.x, this.end.x, t), y: lerp(this.from.y, this.end.y, t) + this.arch * 4 * t * (1 - t), z: lerp(this.from.z, this.end.z, t) };
  }
  /** m up for each m over the ground, `s` m along it. */
  slope(s: number): number {
    return (this.end.y - this.from.y + this.arch * 4 * (1 - (2 * s) / this.len)) / this.len;
  }
  private clear(ctx: SimContext): boolean {
    const { radius, height } = BODY_SIZE.ninja;
    for (let s = 0; s < this.len; s += 0.1) {
      // (a finger's breadth to spare, but none where he starts: he may wait close above a roof)
      const spare = Math.min(0.02, s * 0.05);
      const pos = this.at(s);
      if (!ctx.physics.isFree(bodyBox({ pos: { x: pos.x, y: pos.y - spare, z: pos.z }, radius: radius + spare, height: height + 2 * spare }))) return false;
    }
    return true;
  }
}
