// THE SORCERESS's numbers, her ward, her three lights, her burst and her Petal Tsunami (docs: the Mechanics Lead's page on her). What she shares with the
// sorcerer (height, distances, how she gives ground, how blows set a charge back) is read from his SORCERER and CLOSE, never copied.
import type { Actor, HitInfo, ProjectileLike, ProjectileView, SimContext , PetalWaveView } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { boxCenter, closestPointOnBox, dist3, forwardFromYaw, norm3, rightFromYaw, segmentBoxT } from '../../core/math';
import { deliverHit, isThrownHit, makeHit, type HitResultEx, type MechanicsHitInfo } from '../shared/damage';
import { hostileTo } from '../shared/hitbox';
import { chestOf, isStairGuard } from '../shared/targeting';
import { SORCERER } from '../sorcerer/spells';

/** Her numbers. (* = a first guess; a count decides) */
export const SORCERESS = {
  hp: SORCERER.hp * 2, // 88: twice the sorcerer's, whatever his is (the user)
  ward: { open: 2.0 }, // s she stays open once his blade has broken her shield: the next hit lands and warps her; if none comes the shield is up again (the user)
  charge: 1.2, // s: the warning
  rest: 3.0, // s at least from a spell (its last light) to the next charge
  first: 1.0, // * s from noticing him, and from arriving on her ground, to her first charge
  stealth: 20, // a blade that strikes her before she has noticed him lands as one heavy blow of at least this much: two light swings (AMBUSH.damageMul)
  mirror: { up: 1.3, side: 0.45 }, // m: the hand mirror over her feet, and out to her right
  lights: {
    count: 3,
    gap: 0.6, // s between two that leave (ruled; at 0.5 one roll took him past two)
    // SIX LIGHTS, two threes, in every other cast (the first of them included) while she has no more than this share of her health
    sixAt: 0.5,
    sixGap: 0.15, // s between two of one three
    secondGap: 0.6, // s from the first light of the first three to the first of the second
    step: 28, // * degrees between two of one three, as a fan with its middle where he stood as the first left. The second three is turned by half of it: at 8.5 m the six come down 2 m apart
    apart: 0.8, // s at least between two hits of one such cast; each three hits him once at the most, so it costs two hearts at the most
    ahead: 1, // which of them (0 = the first) is laid where he will be if he goes on as he does; the others where he stands (ruled). -1: none
    speed: 14, // m/s, out and back (ruled)
    hang: 0.6, // s
    seen: 0.5, // s it must have hung before it can touch again somebody who has evaded it
    damage: 1, // hearts (ruled)
    radius: 0.25, // *
    knockback: 2, // * m/s
    far: 56, // m: no light flies farther in one direction
    comeBack: true as boolean, // THE SWITCH: false = a light goes out where it stops (the user has not said yes to the coming back yet)
  },
  burst: { within: 4, draw: 0.8, radius: 4.5, damage: 1, knockback: 6 }, // m (over the ground); s; m, a ball round her middle; hearts; * m/s
  // THE PETAL TSUNAMI (the user): a wave as wide as her court that rolls at him. The line it rises from is laid down as the swelling begins, and never turns
  wave: {
    first: 8, // s into the fight before the first …
    every: 12, // … and s at least from the beginning of one to the beginning of the next
    swell: 0.7, // s, knee-high: the warning …
    rise: 0.3, // … and s in which it stands up. It hurts nobody before it rolls
    knee: 0.5, // * m high while it swells (looks only)
    width: 18, // m from end to end while it swells and as it begins to roll: from its middle nobody gets out sideways …
    endWidth: 13.5, // … and m as it breaks: it closes in evenly over its whole way
    lead: 3.0, // m its ends run ahead of its middle: one even curve, round him (the user: "it should curve on the ends slightly so it collapses around you")
    endBreak: 0.3, // s its ends break sooner than its middle
    ahead: 2, // * m from her to the line it rises from
    high: 2.8, // m: over a single jump (2.2), under a double one (3.8)
    thick: 1.5, // m, front to back
    speed: 15, // m/s: faster than a sprint, but he can get a head start while it swells
    travel: 40, // m at the most
    damage: 2, // hearts (the player's health is counted in hearts, as for the lights and the burst)
    push: 3, // m at the most that it carries him along, at its own speed
    strip: 0.5, // * m: it is made of strips so wide (narrower as it closes in), each of which ends where its own way ends (her ground's edge, or something as high as itself)
    step: 0.6, // * m: what rises no more than this from the ground before it is ground to the wave (a step, a deck); a higher thing it washes over
    brink: 1.0, // * m the ground may rise or fall over half a metre (`strip`) of its way: more is a cliff, and it ends there
    drop: 0.5, // * m: it pushes nobody to where the ground lies so much lower
    wet: 0.05, // m of water it pushes nobody into
  },
  perchWarp: { near: 2, level: 0.6, about: 4 }, // m: struck by a throw on her balcony she goes at least so far along it, to a place no more than so much higher or lower, and about so far if she can
  edge: 1.5, // m inside the edge of her own ground, or of her battle's, that every warp ends
  // HER ENTRANCE (enemies/battle.ts `Member.enter`): so many warps from the balcony to her ground, each as long as any (WARP.gone), s she hangs between two,
  // * m each place between lies off the straight way (one to either side), and * m it is raised by, step by step, where something solid stands
  enter: { warps: 3, pause: 0.25, curve: 1.5, clear: [0, 1, 2, 3] },
  owed: { time: 1.0, retry: 0.1 }, // s for which a warp that found no place is still tried, and between two tries
  calm: 0.5, // s from the end of his Berserk to her next charge at the soonest
  hider: { unseen: 3.0, quiet: 1.0, retry: 0.5 }, // s without seeing him; s in which she begins nothing after arriving; s between two looks for a place
  down: { time: 2.0, most: 8, ease: 0.5, clear: 4.5 }, // s from the balcony to her ground, and m/s she never comes faster than: on a longer way the time grows (both ruled); * s of it each to start and to stop
  sight: 44, // * m she sees him from, once roused
  perch: { range: 40 }, // m: from up there she casts no farther
  flees: { beyond: 40, after: 2.0 }, // m, s: whom she lets go
  whole: 6.0, // s off her ground, and she is whole again
  // HIS LENS AT HIS BACK (the captain, 26 Dec: "the camera has no room" must never mean that he is left in peace): nearer than so many m to his shoulder (6.5 in the
  // open), or `tries` of her searches found no place in his picture, as when he stares at a wall (with 2 she took 9.98 s at the west wall, over the Lead's 9.3; with 1 6.8), and she not
  // whole in it for so many s: then her three lights may begin outside it, with their whole warning and the mark at her place
  cramped: { lens: 3.0, after: 6.0, tries: 1 },
  under: 0.3, // * s a spell is due while he is so far under her that he does not see her whole: then she dashes out (CLOSE.leave)
  stray: 0.05, // m short of her height at which a spell may begin
} as const;

export type SorceressSpell = 'lights' | 'burst' | 'wave';
export type WardState = 'up' | 'drawn' | 'down';

/** Is this hit the blade's: not thrown, not fire, not a hazard of the place? Only such a one breaks a charge, and only such a one breaks her shield. */
export const isBlade = (hit: HitInfo): boolean => !isThrownHit(hit) && hit.kind !== 'fire' && hit.kind !== 'hazard';

/** THE WARD. Up as the fight begins and after every warp: it turns whatever is thrown. His blade breaks it, and for `SORCERESS.ward.open` s she
 *  is open to one hit of any kind; then it is up again. While it is broken and she casts, its light is in her mirror ('drawn'). */
export class Ward {
  /** s it stays broken; 0: it is up */
  private broken = 0;
  private casting = false;

  state(): WardState {
    return this.broken <= 0 ? 'up' : this.casting ? 'drawn' : 'down';
  }
  /** s until it is up again (0: it is). */
  left(): number {
    return this.broken;
  }
  /** A cast begins, or is over. */
  cast(on: boolean): void {
    this.casting = on;
  }
  raise(): void {
    this.broken = 0;
  }
  /** His blade has broken it. */
  open(): void {
    this.broken = SORCERESS.ward.open;
  }
  tick(dt: number): void {
    this.broken = this.broken - dt > 1e-9 ? this.broken - dt : 0;
  }
}

/** s from the first light of a cast to the one with this index (0 …). */
export function leavesAt(index: number, six: boolean): number {
  const L = SORCERESS.lights;
  return six ? Math.floor(index / L.count) * L.secondGap + (index % L.count) * L.sixGap : index * L.gap;
}
/** s from the first light of a cast until she has done with it. (Six: counted from the second three's first light, as the six are drawn; its last has left by then) */
export const releaseTime = (six: boolean): number => (six ? SORCERESS.lights.secondGap : leavesAt(SORCERESS.lights.count - 1, false)) + SORCERER.release;

/** WHAT SIX LIGHTS MAY COST HIM together: one hit from either three, and no two within `SORCERESS.lights.apart` s. */
export class SixHits {
  private readonly had = new Map<number, { threes: Set<number>; at: number }>();
  /** May a light of this three (0, 1) hit him now? */
  may(id: number, three: number, now: number): boolean {
    const h = this.had.get(id);
    return !h || (!h.threes.has(three) && now - h.at >= SORCERESS.lights.apart - 1e-9);
  }
  took(id: number, three: number, now: number): void {
    const h = this.had.get(id);
    if (h) {
      h.threes.add(three);
      h.at = now;
    } else this.had.set(id, { threes: new Set([three]), at: now });
  }
}

export type LightPhase = 'out' | 'hang' | 'back';

/** ONE LIGHT: out to where his chest was, still for a moment, and straight back to the mirror. */
export class Light implements ProjectileLike {
  phase: LightPhase = 'out';
  readonly pos: Vec3;
  private live = true;
  private flown = 0;
  private hung = 0;
  /** who has evaded it in this direction, and who ever has */
  private readonly passed = new Set<number>();
  private readonly evaded = new Set<number>();
  /** in which part of its way it hit somebody (tests) */
  struck: LightPhase | null = null;

  constructor(
    readonly id: number,
    private readonly ownerId: number,
    from: Vec3,
    private to: Vec3,
    /** where the mirror is now */
    private readonly home: () => Vec3,
    /** the 1st, 2nd or 3rd of its cast (of six: of its three) */
    private readonly nth: number,
    /** one of six: what they have cost so far, and which three it belongs to */
    private readonly six: { hits: SixHits; three: number } | null = null,
    private readonly season?: 'autumn',
  ) {
    this.pos = { ...from };
  }
  alive(): boolean {
    return this.live;
  }
  cut(ctx?: SimContext): void {
    if (!this.live) return;
    this.live = false;
    ctx?.events.emit('projectileImpact', { projectileId: this.id, pos: { ...this.pos }, normal: { x: 0, y: 1, z: 0 }, onEntity: false });
  }
  private dir(): Vec3 {
    return norm3({ x: this.to.x - this.pos.x, y: this.to.y - this.pos.y, z: this.to.z - this.pos.z });
  }
  velocity(): Vec3 {
    if (this.phase === 'hang') return { x: 0, y: 0, z: 0 };
    const u = this.dir();
    const v = SORCERESS.lights.speed;
    return { x: u.x * v, y: u.y * v, z: u.z * v };
  }
  update(ctx: SimContext): void {
    if (!this.live || ctx.dt <= 0) return;
    const L = SORCERESS.lights;
    if (this.phase === 'hang') {
      this.hung += ctx.dt;
      if (this.touch(ctx, { x: 0, y: 0, z: 0 }, 1)) return;
      if (this.hung < L.hang - 1e-9) return;
      this.phase = 'back';
      this.passed.clear();
      this.flown = 0;
      this.to = { ...this.home() };
      return;
    }
    const left = dist3(this.pos, this.to);
    const step = Math.min(L.speed * ctx.dt, left);
    const u = this.dir();
    const d = { x: u.x * step, y: u.y * step, z: u.z * step };
    const next = { x: this.pos.x + d.x, y: this.pos.y + d.y, z: this.pos.z + d.z };
    const wall = step > 0 ? ctx.physics.raycast(this.pos, next, isStairGuard) : null;
    if (this.touch(ctx, d, wall ? wall.t : 1)) return;
    if (wall) {
      // (a solid stops it for good, both ways)
      Object.assign(this.pos, wall.point);
      this.live = false;
      ctx.events.emit('projectileImpact', { projectileId: this.id, pos: { ...this.pos }, normal: { ...wall.normal }, onEntity: false });
      return;
    }
    Object.assign(this.pos, next);
    this.flown += step;
    if (step < left - 1e-9 && this.flown < L.far) return;
    if (this.phase === 'back' || !L.comeBack) this.live = false;
    else {
      this.phase = 'hang';
      this.passed.clear();
    }
  }
  /** The earliest body it meets on `d`, before `limit` of it. True: it has hit, and is gone. */
  private touch(ctx: SimContext, d: Vec3, limit: number): boolean {
    const L = SORCERESS.lights;
    for (;;) {
      let first: Actor | null = null;
      let t = limit;
      for (const a of ctx.actors) {
        if (!hostileTo('enemy')(a) || this.passed.has(a.id)) continue;
        // (a roll answers one light: who has evaded it sees it hang for a while before it can touch him again)
        if (this.phase !== 'out' && this.hung < L.seen - 1e-9 && this.evaded.has(a.id)) continue;
        const body = a.bounds();
        const ht = segmentBoxT(this.pos, d, body, L.radius);
        if (ht < 0 || ht > t || (first && ht === t)) continue;
        const at = { x: this.pos.x + d.x * ht, y: this.pos.y + d.y * ht, z: this.pos.z + d.z * ht };
        if (!ctx.physics.lineOfSight(at, closestPointOnBox(body, at), isStairGuard) && !ctx.physics.lineOfSight(at, boxCenter(body), isStairGuard)) continue;
        first = a;
        t = ht;
      }
      if (!first) return false;
      if (this.six && !this.six.hits.may(first.id, this.six.three, ctx.time)) {
        // (it passes through him, as through one who is safe after a hit)
        this.passed.add(first.id);
        this.evaded.add(first.id);
        continue;
      }
      const at = { x: this.pos.x + d.x * t, y: this.pos.y + d.y * t, z: this.pos.z + d.z * t };
      const u = norm3(d);
      const hit = makeHit({ id: this.ownerId, pos: this.pos }, first, { kind: 'enemyFire', damage: L.damage, knockback: L.knockback, from: this.phase === 'hang' ? this.pos : { x: first.pos.x - u.x, y: first.pos.y, z: first.pos.z - u.z }, pos: at, lift: 0.2 });
      hit.sourceId = this.id;
      const phase = this.phase;
      const res = deliverHit(ctx, first, hit);
      if (res.evaded) {
        this.passed.add(first.id);
        this.evaded.add(first.id);
        continue;
      }
      // (his death may have put it out already: it is his hit all the same)
      if (res.applied) {
        this.struck = phase;
        this.six?.hits.took(first.id, this.six.three, ctx.time);
      }
      Object.assign(this.pos, at);
      this.live = false;
      ctx.events.emit('projectileImpact', { projectileId: this.id, pos: at, normal: { x: -u.x, y: -u.y, z: -u.z }, onEntity: true });
      return true;
    }
  }
  view(): ProjectileView {
    return {
      id: this.id,
      kind: 'light',
      owner: 'enemy',
      pos: { ...this.pos },
      vel: this.velocity(),
      spin: 0,
      stuck: false,
      nth: this.nth,
      ...(this.phase === 'hang' ? { hangLeft: Math.max(0, SORCERESS.lights.hang - this.hung) } : {}),
      ...(this.season ? { sorceressSeason: this.season } : {}),
    };
  }
}

/** THE BURST: everybody hostile inside the ball round `centre`, unless something solid stands between. Returns how many it hit. */
export function burst(ctx: SimContext, ownerId: number, centre: Vec3): number {
  const B = SORCERESS.burst;
  let n = 0;
  for (const a of ctx.actors.filter(hostileTo('enemy'))) {
    const body = a.bounds();
    const near = closestPointOnBox(body, centre);
    if (dist3(near, centre) > B.radius) continue;
    if (!ctx.physics.lineOfSight(centre, chestOf(a), isStairGuard) && !ctx.physics.lineOfSight(centre, { x: a.pos.x, y: body.max.y - 0.1, z: a.pos.z }, isStairGuard)) continue;
    if (deliverHit(ctx, a, makeHit({ id: ownerId, pos: centre }, a, { kind: 'enemyFire', damage: B.damage, knockback: B.knockback, from: centre })).applied) n++;
  }
  return n;
}

// ---------------------------------------------------------------- the Petal Tsunami
/** `a`'s hit, delivered as if he were not rolling (a roll or an air dash never carries him through the wave: his kit has no hit that says so, and to
 *  ask it first would pay him for a perfect dodge). Whatever else protects him still does, and then his roll goes on as it was. */
function throughRoll(ctx: SimContext, a: Actor, hit: MechanicsHitInfo): HitResultEx {
  const motor = (a as { body?: { dodgeInvulnerable?: boolean } }).body;
  if (!motor?.dodgeInvulnerable) return deliverHit(ctx, a, hit);
  motor.dodgeInvulnerable = false;
  const r = deliverHit(ctx, a, hit);
  if (!r.applied) motor.dodgeInvulnerable = true;
  return r;
}

export type WavePhase = 'swell' | 'rise' | 'roll' | 'over';
/** One strip of it: its place between the wave's ends (-1 … 1), how far to the wave's right that is now (m), the floor under its front, and whether it
 *  still runs. */
export interface WaveStrip {
  readonly u: number;
  at: number;
  floor: number;
  live: boolean;
}

/** THE WAVE: a thing of the ground, not of her. It stays where it was laid down, wherever she is meanwhile. A shallow crescent, its ends ahead of its
 *  middle from the first moment of its swelling: as it rolls it closes in, and it breaks from its ends to its middle. */
export class Tsunami {
  readonly dir: { x: number; z: number };
  readonly right: { x: number; z: number };
  readonly strips: WaveStrip[] = [];
  /** s since the swelling began */
  t = 0;
  private done = false;
  /** who has had it, or has let it pass through him */
  private readonly met = new Set<number>();

  /** `from`: the middle of the line it rises from, on the floor. `hers`: does x / z belong to her ground? */
  constructor(
    ctx: SimContext,
    private readonly ownerId: number,
    readonly from: Vec3,
    readonly yaw: number,
    private readonly hers: (x: number, z: number) => boolean,
    private readonly damage: number = SORCERESS.wave.damage,
  ) {
    const W = SORCERESS.wave;
    this.dir = forwardFromYaw(yaw);
    this.right = rightFromYaw(yaw);
    const n = Math.round(W.width / W.strip);
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) * 2) / n - 1;
      this.strips.push({ u, at: (u * W.width) / 2, floor: from.y, live: true });
    }
    // (from the middle outward, so that each finds its floor from the one beside it)
    for (const side of [-1, 1]) {
      let floor = from.y;
      for (let i = side < 0 ? n / 2 - 1 : n / 2; i >= 0 && i < n; i += side) {
        const s = this.strips[i];
        s.floor = floor;
        s.live = this.advance(ctx, s, this.ahead(s.u));
        floor = s.floor;
      }
    }
  }
  phase(): WavePhase {
    const W = SORCERESS.wave;
    if (this.done) return 'over';
    return this.t < W.swell - 1e-9 ? 'swell' : this.t < W.swell + W.rise - 1e-9 ? 'rise' : 'roll';
  }
  /** Its warning still runs. */
  warns(): boolean {
    const p = this.phase();
    return p === 'swell' || p === 'rise';
  }
  /** m the middle of its front has gone from the line; the front at `u` is `ahead(u)` farther. */
  front(): number {
    const W = SORCERESS.wave;
    return Math.min(W.travel, Math.max(0, this.t - W.swell - W.rise) * W.speed);
  }
  /** m the wave at `u` (-1 … 1 from end to end) runs ahead of its middle. */
  ahead(u: number): number {
    return SORCERESS.wave.lead * u * u;
  }
  /** m from end to end now. */
  width(): number {
    const W = SORCERESS.wave;
    return W.width + ((W.endWidth - W.width) * this.front()) / W.travel;
  }
  /** Has the wave at `u` broken: the ends sooner than the middle? */
  private broken(u: number): boolean {
    const W = SORCERESS.wave;
    return this.t - W.swell - W.rise >= W.travel / W.speed - W.endBreak * u * u - 1e-9;
  }
  /** 0..1 through the warning, then through the way. */
  progress(): number {
    const W = SORCERESS.wave;
    return this.warns() ? this.t / (W.swell + W.rise) : this.front() / W.travel;
  }
  /** m high now. */
  /** Reusable snapshot for CharacterView.petalWave (absent once over; reuses `this.strips` with zero per-frame array allocation). */
  view(): PetalWaveView | undefined {
    const ph = this.phase();
    if (ph === 'over') return undefined;
    const W = SORCERESS.wave;
    const dist = ph === 'roll' ? Math.max(0, (this.t - W.swell - W.rise) * W.speed) : 0;
    return { from: this.from, yaw: this.yaw, phase: ph, t: this.t, dist, width: this.width(), height: this.height(), thick: W.thick, lead: W.lead, strips: this.strips };
  }
  height(): number {
    const W = SORCERESS.wave;
    if (this.done) return 0;
    const [a, b] = [this.t / W.swell, (this.t - W.swell) / W.rise];
    return b <= 0 ? W.knee * a : W.knee + (W.high - W.knee) * Math.min(1, b);
  }
  /** Does it run where the player stood as it was laid down? */
  runsAhead(): boolean {
    const m = this.strips.length / 2;
    return this.strips[m - 1].live && this.strips[m].live;
  }
  point(at: number, along: number): { x: number; z: number } {
    return { x: this.from.x + this.right.x * at + this.dir.x * along, z: this.from.z + this.right.z * at + this.dir.z * along };
  }

  /** One step. `caught`: it has struck him, and takes him along. */
  update(ctx: SimContext, caught: (a: Actor) => void): void {
    if (this.done || ctx.dt <= 0) return;
    this.t += ctx.dt;
    if (this.warns()) return;
    const front = this.front();
    const half = this.width() / 2;
    for (const s of this.strips) {
      s.at = s.u * half;
      if (s.live) s.live = !this.broken(s.u) && this.advance(ctx, s, front + this.ahead(s.u));
    }
    for (const a of ctx.actors.filter(hostileTo('enemy'))) if (!this.met.has(a.id) && this.reaches(ctx, a, front)) this.strike(ctx, a, caught);
    if (front >= SORCERESS.wave.travel - 1e-9 || !this.strips.some((s) => s.live)) this.done = true;
  }
  /** Take a strip's front to `along`; false: its way ends there. */
  private advance(ctx: SimContext, s: WaveStrip, along: number): boolean {
    const W = SORCERESS.wave;
    const { x, z } = this.point(s.at, along);
    if (!this.hers(x, z)) return false;
    const y = ctx.physics.groundHeight(x, z, s.floor + W.step).y;
    const p = this.point(s.at, along + W.strip);
    if (Math.abs(y - s.floor) > W.brink || Math.abs(ctx.physics.groundHeight(p.x, p.z, y + W.step).y - y) > W.brink) return false;
    s.floor = y;
    // (as high as itself, from the ground up, of one piece or of several: a roof or a branch over it does not stop it)
    const h = W.strip / 2;
    let top = y;
    const stands = ctx.physics.querySolids({ min: { x: x - h, y: y + 0.05, z: z - h }, max: { x: x + h, y: y + W.high, z: z + h } }).sort((a, b) => a.box.min.y - b.box.min.y);
    for (const q of stands) if (q.box.min.y <= top + W.step) top = Math.max(top, q.box.max.y);
    return top < y + W.high - 1e-6;
  }
  /** Is he in it now: in a strip that runs, between its curved front and its back there, and his feet under its crest? */
  private reaches(ctx: SimContext, a: Actor, front: number): boolean {
    const W = SORCERESS.wave;
    const [dx, dz] = [a.pos.x - this.from.x, a.pos.z - this.from.z];
    const u = (dx * this.right.x + dz * this.right.z) / (this.width() / 2);
    if (Math.abs(u) > 1) return false;
    const n = this.strips.length;
    const s = this.strips[Math.min(n - 1, Math.floor(((u + 1) / 2) * n))];
    if (!s.live) return false;
    const body = a.bounds();
    const r = (body.max.x - body.min.x) / 2;
    // (how far he is from the line it rose from, which is curved as its front is)
    const along = dx * this.dir.x + dz * this.dir.z - this.ahead(u);
    if (along - r > front || along + r < Math.max(0, front - W.thick)) return false;
    const floor = ctx.physics.groundHeight(a.pos.x, a.pos.z, s.floor + W.step).y;
    return a.pos.y < floor + W.high - 1e-6 && body.max.y > floor;
  }
  private strike(ctx: SimContext, a: Actor, caught: (a: Actor) => void): void {
    // (the knock only says which way: `caught` moves him, so that it can never take him where he must not go)
    const from = { x: a.pos.x - this.dir.x, y: a.pos.y, z: a.pos.z - this.dir.z };
    const res = throughRoll(ctx, a, makeHit({ id: this.ownerId, pos: from }, a, { kind: 'enemyFire', damage: this.damage, knockback: 0.01, lift: 0, from }));
    if (res.applied) {
      this.met.add(a.id);
      if (!res.killed) caught(a);
    } else if (res.evadedBy === 'phase' || res.evadedBy === 'berserk') this.met.add(a.id); // (it has gone through him; any other refusal, the moment after a hit, only puts it off)
  }
}

/** HE IS CARRIED ALONG by the wave that struck him: at its speed, SORCERESS.wave.push m at the most, never off her ground, over a drop, into water, a
 *  hazard or a wall. */
export class Carry {
  private left: number = SORCERESS.wave.push;

  constructor(
    private readonly who: Actor,
    private readonly dir: { x: number; z: number },
    private readonly hers: (x: number, z: number) => boolean,
  ) {}
  /** One step; false: it is over. */
  step(ctx: SimContext): boolean {
    const a = this.who;
    if (!a.alive() || ctx.dt <= 0) return a.alive();
    const go = Math.min(this.left, SORCERESS.wave.speed * ctx.dt);
    if (go <= 1e-6) return false;
    const box = a.bounds();
    const r = (box.max.x - box.min.x) / 2;
    if (!this.safe(ctx, a, go, r)) return false;
    const was = { x: a.pos.x, z: a.pos.z };
    const stands = a.view().grounded;
    const v = go / ctx.dt;
    ctx.physics.moveAndCollide({ pos: a.pos, vel: { x: this.dir.x * v, y: 0, z: this.dir.z * v }, radius: r, height: box.max.y - box.min.y }, ctx.dt, { wasGrounded: stands, stepHeight: stands ? 0.4 : 0, snapDown: stands ? 0.3 : 0 });
    this.left -= go;
    // (a wall holds him)
    return this.left > 1e-6 && (a.pos.x - was.x) * this.dir.x + (a.pos.z - was.z) * this.dir.z > go / 2;
  }
  /** Is all the ground he would stand on after `go` m hers, dry, no hazard, and no drop? */
  private safe(ctx: SimContext, a: Actor, go: number, r: number): boolean {
    const W = SORCERESS.wave;
    const ph = ctx.physics;
    const here = ph.groundHeight(a.pos.x, a.pos.z, a.pos.y + 0.1).y;
    for (const [on, side] of [[go, 0], [go + r, 0], [go + r, r], [go + r, -r]]) {
      const x = a.pos.x + this.dir.x * on + this.dir.z * side;
      const z = a.pos.z + this.dir.z * on - this.dir.x * side;
      if (!this.hers(x, z) || (ph.waterAt(x, z)?.depth ?? 0) > W.wet) return false;
      const y = ph.groundHeight(x, z, a.pos.y + 0.5).y;
      if (y < here - W.drop) return false;
      const spot = { min: { x: x - 0.05, y: y - 0.3, z: z - 0.05 }, max: { x: x + 0.05, y: a.pos.y + 0.5, z: z + 0.05 } };
      if (ph.inZone(spot, 'killVolume') || ph.inZone(spot, 'deepWater')) return false;
    }
    return true;
  }
}
