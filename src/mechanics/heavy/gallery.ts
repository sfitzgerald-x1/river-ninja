// Only the Watch's top three. The lookouts keep their own stair rules and
// the *whole* Watch still schedules warnings and damage with the same turn.
import type { Actor, HitInfo, SimContext } from '../../core/contract';
import { feetOfThrow } from '../shared/battle';
import type { MechanicsHitInfo } from '../shared/damage';
import type { Vec3 } from '../../core/math';
import { SharedTurn } from '../shared/turn';

/** Together by default. If staggered, release the second at the earlier of
 * the deadline and the first knight's specified HP loss (or his death). */
type Delay = { seconds: number; lostHp?: number };
// Captain's difficulty lever for the count: null = both now. Only if too hard,
// try { seconds: 12, lostHp: 90 } (12 s or half the first knight's HP gone).
export const SECOND_ENTRY: Delay | null = null;
const empty = new Set<number>();
const galleries = new WeakMap<SimContext['physics'], Gallery | null>();

export class Gallery {
  // Separate places, NOT a separate attack queue: a red still alive on the
  // stairs can neither borrow the keeper's place nor shorten a knight's turn.
  private readonly places = new SharedTurn({ gap: 0, pressing: { max: 2, within: 6 } });

  // Notifications AFTER the Watch grants or ends an attack. There is no
  // second ask: these only protect an ongoing move, then mark the place used.
  committed(id: number, now: number, latest: number): void { this.places.begin(id, now, latest); }
  spent(id: number, now: number): void { this.places.end(id, now); }
  forget(id: number, now: number): void { this.places.drop(id, now); }

  constructor(readonly centre: Vec3, readonly radius: number, readonly keeper: number, readonly first: number, readonly second: number,
    private readonly roof: { radius: number; underside: number }) {}

  // Sim settles actors in place. Rebind on a resume, even a swap at the same
  // index with the same id. Once bound, other squads joining/leaving after
  // these three don't invalidate them. A solo fixture can lack both knights.
  private actors: Actor[] | null = null;
  private size = 0;
  private r = -1;
  private a = -1;
  private b = -1;
  private ronin?: Actor;
  private left?: Actor;
  private right?: Actor;

  private bind({ actors }: SimContext): void {
    if (actors === this.actors && actors[this.r] === this.ronin && actors[this.a] === this.left && actors[this.b] === this.right
        && (actors.length === this.size || (this.r >= 0 && this.a >= 0 && this.b >= 0))) return;
    this.actors = actors;
    this.size = actors.length;
    this.r = this.a = this.b = -1;
    for (let i = 0; i < actors.length; i++) {
      const id = actors[i].id;
      if (id === this.keeper) this.r = i;
      else if (id === this.first) this.a = i;
      else if (id === this.second) this.b = i;
      if (this.r >= 0 && this.a >= 0 && this.b >= 0) break;
    }
    this.ronin = actors[this.r];
    this.left = actors[this.a];
    this.right = actors[this.b];
  }

  guarded(ctx: SimContext): boolean {
    this.bind(ctx);
    return !!(this.left?.alive() || this.right?.alive());
  }

  inside(x: number, z: number): boolean {
    // Leave even the knight's half-metre square footprint on the round
    // floor, including where the parapet is missing at the stair head.
    return Math.hypot(x - this.centre.x, z - this.centre.z) <= this.radius - Math.SQRT1_2;
  }

  target(p: Vec3, blade?: Vec3): boolean {
    const x = p.x - this.centre.x, z = p.z - this.centre.z, h = p.y - this.centre.y;
    // The eaves cover the inner disc, not the open ring. A double jump
    // outside them is still on our floor; a throw from any roof course isn't.
    const radius = Math.hypot(x, z);
    if (h >= -0.05 && radius <= this.radius && (radius > this.roof.radius || p.y < this.roof.underside)) return true;
    // A blade can meet a blade at the open stair head. Only a defender
    // already there can answer; neither a throw nor a pursuit gets through.
    return !!blade && h >= -0.61 && h <= 0.05 && Math.abs(x) <= 1.9 && z <= -this.radius + 0.15
      && Math.hypot(p.x - blade.x, p.z - blade.z) <= 2.2;
  }

  /** The battle edge is down in the meadow. Here the stair is on its legal
   * side but deliberately beyond pursuit. As for hitCrossesEdge, judge a
   * missile by its launch and a burning patch by its owner's current feet. */
  unanswered(ctx: SimContext, hit: HitInfo, blade?: Vec3): boolean {
    if (!ctx.player || hit.attackerId !== ctx.player.id) return false;
    const origin = (hit as MechanicsHitInfo).thrownFrom;
    if (!origin) return !this.target(ctx.player.pos, hit.kind === 'shuriken' || hit.kind === 'fire' ? undefined : blade);
    const feet = feetOfThrow(origin);
    // A crouched release can read 39 cm low. The final landing is 60 cm
    // down and the step between it and the gallery is outside the disc.
    if (feet.y >= this.centre.y - 0.4 && feet.y < this.centre.y) feet.y = this.centre.y;
    return !this.target(feet);
  }

  ready(ctx: SimContext, id: number, elapsed: number, delay: Delay | null): boolean {
    if (!delay || id === this.first || elapsed >= delay.seconds) return true;
    this.bind(ctx);
    const lead = this.left;
    return !lead?.alive() || lead.maxHp() - lead.hp() >= (delay.lostHp ?? Infinity);
  }

  // Even out of sight for the entire fight the living ronin owns one.
  // SharedTurn makes the longest waiter next after one served turn or
  // TURN.pressFor (6 s) without one. Count the outgoing body too: a timeout
  // in backAway mustn't let the relief walk through him and make a third.
  press(ctx: SimContext, id: number, distance: number): boolean {
    this.bind(ctx);
    const up = !!this.ronin?.alive();
    this.places.stage(up ? this.keeper : null, empty);
    if (!this.places.mayPress(id, ctx.time, distance)) return false;
    const p = ctx.player;
    const other = id === this.first ? this.right : this.left;
    return !up || !p || !other?.alive() || Math.hypot(other.pos.x - p.pos.x, other.pos.z - p.pos.z) > 6;
  }

  // A fixed station on his own side, beyond the 5.8 m escape annulus.
  // Walk towards the front past the paired rear posts, never into the
  // 3.8 m wide stair opening on the south side.
  flank(post: Vec3, front = false): Vec3 {
    return { x: this.centre.x + Math.sign(post.x - this.centre.x) * 7.4, y: this.centre.y, z: this.centre.z + (front ? -4.5 : 4.5) };
  }
}

/** Derive the rim from the actual cylinder, not from the battle's rectangular
 * activation box or the terrain below it. No change to the solo Watch. */
export function watchGallery(ctx: SimContext, groupId: number, forRonin = false): Gallery | null {
  if (groupId !== 245) return null;
  let g = galleries.get(ctx.physics);
  if (g === undefined) {
    g = readGallery(ctx, groupId);
    galleries.set(ctx.physics, g);
  }
  // Last knight down (or solo Watch fixture): the ronin resumes his ordinary
  // chase down the stair, including the Watch's existing marked leaps.
  if (forRonin && g && !g.guarded(ctx)) return null;
  return g;
}

function readGallery(ctx: SimContext, groupId: number): Gallery | null {
  const members = ctx.level.spawns.enemies.filter(s => s.groupId === groupId);
  const [first, second] = members.filter(s => s.class === 'heavy');
  const keeper = members.find(s => s.class === 'wanderer');
  const floor = first && keeper && ctx.level.solids.find(s => s.tag === 'watch-gallery' && s.shape === 'cylinder');
  let result: Gallery | null = null;
  if (floor && first && second && keeper) {
    const { min, max } = floor.box;
    const centre = { x: (min.x + max.x) / 2, y: max.y, z: (min.z + max.z) / 2 };
    const roof = { radius: 0, underside: Infinity };
    for (const s of ctx.level.solids) if (s.tag === 'watch-roof' && s.shape === 'cylinder') {
      roof.radius = Math.max(roof.radius, (s.box.max.x - s.box.min.x) / 2);
      roof.underside = Math.min(roof.underside, s.box.min.y);
    }
    if (roof.radius) result = new Gallery(centre, (max.x - min.x) / 2, keeper.id, first.id, second.id, roof);
  }
  return result;
}
