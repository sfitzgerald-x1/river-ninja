// THE SORCERESS's numbers, her ward, her three lights and her burst (docs: the Mechanics Lead's page on her). What she shares with the
// sorcerer (height, distances, how she gives ground, how blows set a charge back) is read from his SORCERER and CLOSE, never copied.
import type { Actor, HitInfo, ProjectileLike, ProjectileView, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { boxCenter, closestPointOnBox, dist3, inflateBox, norm3, segmentBox } from '../../core/math';
import { deliverHit, isThrownHit, makeHit } from '../shared/damage';
import { hostileTo } from '../shared/hitbox';
import { chestOf } from '../shared/targeting';
import { SORCERER } from '../sorcerer/spells';

/** Her numbers. (* = a first guess; a count decides) */
export const SORCERESS = {
  hp: SORCERER.hp * 2, // 88: twice the sorcerer's, whatever his is (the user)
  bladeOnly: 24, // what is thrown and Ink Fire take her no lower than this: the rest is the blade's
  thrownMost: 2, // thrown hits in a row without a sword blow between them: then her ward stands until his blade strikes her
  charge: 1.2, // s: the warning
  rest: 3.0, // s at least from a spell (its last light) to the next charge
  first: 1.0, // * s from noticing him, and from arriving on her ground, to her first charge
  stealth: 20, // a blade that strikes her before she has noticed him lands as one heavy blow of at least this much: two light swings (AMBUSH.damageMul)
  mirror: { up: 1.3, side: 0.45 }, // m: the hand mirror over her feet, and out to her right
  lights: {
    count: 3,
    gap: 0.6, // s between two that leave (ruled; at 0.5 one roll took him past two)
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
  perchWarp: { near: 2, level: 0.6, about: 4 }, // m: struck by a throw on her balcony she goes at least so far along it, to a place no more than so much higher or lower, and about so far if she can
  edge: 1.5, // m inside the edge of her own ground that every warp ends
  owed: { time: 1.0, retry: 0.1 }, // s for which a warp that found no place is still tried, and between two tries
  calm: 0.5, // s from the end of his Berserk to her next charge at the soonest
  hider: { unseen: 3.0, quiet: 1.0, retry: 0.5 }, // s without seeing him; s in which she begins nothing after arriving; s between two looks for a place
  down: { time: 2.0, most: 8, ease: 0.5 }, // s from the balcony to her ground, and m/s she never comes faster than: on a longer way the time grows (both ruled); * s of it each to start and to stop
  sight: 44, // * m she sees him from, once roused
  perch: { range: 40 }, // m: from up there she casts no farther
  flees: { beyond: 40, after: 2.0 }, // m, s: whom she lets go
  whole: 6.0, // s off her ground, and she is whole again
  under: 0.3, // * s a spell is due while he is so far under her that he does not see her whole: then she dashes out (CLOSE.leave)
  stray: 0.05, // m short of her height at which a spell may begin
} as const;

export type SorceressSpell = 'lights' | 'burst';
export type WardState = 'up' | 'drawn' | 'down';

/** Is this hit the blade's: not thrown, not fire, not a hazard of the place? Only such a one breaks a charge, and only such a one kills her. */
export const isBlade = (hit: HitInfo): boolean => !isThrownHit(hit) && hit.kind !== 'fire' && hit.kind !== 'hazard';

/** THE WARD. Down as the fight begins: throws land. Two of them in a row without a sword blow between, and it stands: it turns whatever is
 *  thrown, for as long as it takes, until his blade strikes her. While it is down and she casts, its light is in her mirror ('drawn'). */
export class Ward {
  private up = false;
  private thrownInRow = 0;
  private casting = false;

  state(): WardState {
    return this.up ? 'up' : this.casting ? 'drawn' : 'down';
  }
  /** A cast begins, or is over. */
  cast(on: boolean): void {
    this.casting = on;
  }
  raise(): void {
    this.up = true;
  }
  /** The blade has struck her: she is open to throws again. */
  lower(): void {
    this.up = false;
    this.thrownInRow = 0;
  }
  /** As the fight begins. */
  whole(): void {
    this.lower();
  }
  /** Something thrown has cost her health. */
  threw(): void {
    if (++this.thrownInRow >= SORCERESS.thrownMost) this.raise();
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
    /** the 1st, 2nd or 3rd of its cast */
    private readonly nth: number,
  ) {
    this.pos = { ...from };
  }
  alive(): boolean {
    return this.live;
  }
  cut(): void {
    this.live = false;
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
    const wall = step > 0 ? ctx.physics.raycast(this.pos, next) : null;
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
        const h = segmentBox(this.pos, d, inflateBox(body, L.radius));
        if (!h || h.t > t || (first && h.t === t)) continue;
        const at = { x: this.pos.x + d.x * h.t, y: this.pos.y + d.y * h.t, z: this.pos.z + d.z * h.t };
        if (!ctx.physics.lineOfSight(at, closestPointOnBox(body, at)) && !ctx.physics.lineOfSight(at, boxCenter(body))) continue;
        first = a;
        t = h.t;
      }
      if (!first) return false;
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
      if (res.applied) this.struck = phase;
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
    if (!ctx.physics.lineOfSight(centre, chestOf(a)) && !ctx.physics.lineOfSight(centre, { x: a.pos.x, y: body.max.y - 0.1, z: a.pos.z })) continue;
    if (deliverHit(ctx, a, makeHit({ id: ownerId, pos: centre }, a, { kind: 'enemyFire', damage: B.damage, knockback: B.knockback, from: centre })).applied) n++;
  }
  return n;
}
