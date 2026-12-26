// One alarm, not a relay: a blade can be more than three shouts away from the other end of the yard.
import type { Actor, Battle, SimContext } from '../../core/contract';
import { distXZ } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { onActiveGround, onGround, setGathering } from '../shared/battle';
import { isPhased } from '../shared/perception';
import { NINJA } from '../shared/tuning';
import type { SharedTurn } from '../shared/turn';

export interface DrillOrder { readonly last: boolean; readonly close: boolean }
const orders = new WeakMap<Actor, DrillOrder>();
/** Only once he has his way. Last three: come of your own accord (bows to 9–12 m). Close: pursue from beyond 12 m;
 * a bow with a clear line who is not among the last three can shoot from there. Neither is a licence to attack out of turn. */
export const drillOrder = (actor: Actor): DrillOrder | undefined => orders.get(actor);

interface Way { actor: Actor; at: number; guard?: readonly number[] }
type Drill = NonNullable<Battle['yard']>;

export class DrillYard {
  private readonly block = new Map<number, number>();
  private readonly paid = new Set<number>();
  private readonly spotted = new Map<number, number>();
  private readonly hit = new Set<number>();
  private readonly waiting = new Map<number, Way>();
  private readonly sent = new Set<Actor>();
  private stop?: () => void;

  constructor(private readonly drill: Drill) {
    for (const { leader, ranks } of drill.blocks) {
      this.block.set(leader, leader);
      for (const id of ranks) this.block.set(id, leader);
    }
  }
  /** A hit, not a deflection (an edge sparks too). HP and fallen also cover a blow before the runner's first step. */
  listen(ctx: SimContext, left: readonly Actor[]): void {
    if (this.stop) return;
    for (const a of left) if (a.hp() < a.maxHp()) this.hit.add(a.id);
    this.stop = ctx.events.on('hit', ({ targetId }) => {
      if (this.block.has(targetId)) this.hit.add(targetId);
    });
  }
  /** The first blow takes precedence over a shout due on that same step. A dead spotter's fall is itself the alarm. */
  alarm(ctx: SimContext, spec: Battle, left: readonly Actor[], fallen: ReadonlySet<number>): boolean {
    if (!ctx.player?.alive()) return false;
    for (const id of fallen) this.hit.add(id);
    if (this.hit.size) return true;
    // Nobody can first spot him this far outside the yard. Finish a sighting already underway, and never gate a hit.
    const p = ctx.player.pos;
    if (!this.spotted.size && spec.ground && !onGround(spec.ground, p.x, p.z, 48)) return false;
    for (const a of left) {
      if (a.awareness() !== 'alert') { this.spotted.delete(a.id); continue; }
      const since = this.spotted.get(a.id);
      if (since === undefined) this.spotted.set(a.id, ctx.time);
      else if (ctx.time - since >= NINJA.shoutDelay - 1e-9) return true;
    }
    return false;
  }
  /** Alertness belongs to everyone NOW. Only setting off (and thus first asking for a route) is spread across steps.
   * Let the struck blocks go first, nearest first within those. Never interrupt a warning that a spotter has already opened. */
  begin(ctx: SimContext, left: readonly Actor[], turn: SharedTurn): void {
    const first = new Set<number>();
    for (const id of this.hit.size ? this.hit : this.spotted.keys()) first.add(this.block.get(id)!);
    const later = (a: Actor) => !first.has(this.block.get(a.id)!);
    const p = ctx.player!.pos;
    const queue = [...left].sort((a, b) => Number(this.hit.has(b.id)) - Number(this.hit.has(a.id)) || Number(later(a)) - Number(later(b)) || distXZ(a.pos, p) - distXZ(b.pos, p) || a.id - b.id);
    // The first member in the distance-sorted queue ranks his whole block, once, at the alarm.
    const rank = new Map<number, number>();
    for (const a of queue) {
      if (turn.holds(a.id)) { this.sent.add(a); continue; }
      const block = this.block.get(a.id)!;
      if (!first.has(block) && !rank.has(block)) rank.set(block, rank.size + 1);
      // A distant blade of the first block raises once too, even at a sight alarm. Bows can fire from their posts.
      const distant = first.has(block) && !turn.spec.lanes?.far.includes(a.id) && distXZ(a.pos, p) > 12;
      this.waiting.set(a.id, { actor: a, at: ctx.time + (rank.get(block) ?? (distant ? 1 : 0)) * this.drill.raiseSec });
      setGathering(ctx.physics, a.id, true);
      turn.hold(a.id, Infinity);
    }
    // The knight waits for half the reds still standing at the alarm, at least eight seconds (whoever fells them fast keeps his time) and at most twelve.
    for (const { leader, ranks } of this.drill.blocks) {
      const way = this.waiting.get(leader);
      if (way?.actor.view().ninjaClass !== 'heavy') continue;
      way.guard = ranks.filter(id => left.some(a => a.id === id));
      way.at = ctx.time + 12;
    }
    this.spotted.clear();
  }
  step(ctx: SimContext, spec: Battle, left: readonly Actor[], fallen: ReadonlySet<number>, turn: SharedTurn): void {
    const p = ctx.player! as Actor & { heal?(n: number): number };
    const last = left.length <= 3;
    let ways = this.drill.waysPerStep || Infinity;
    for (const [id, { actor, at, guard }] of this.waiting) {
      const down = fallen.has(id);
      // A blow always frees its target. The knight's own signal bypasses the normal dispatch queue.
      if (!down && !this.hit.has(id) && actor.hp() >= actor.maxHp()) {
        if (guard) {
          let lost = 0;
          for (const red of guard) if (fallen.has(red)) lost++;
          if (ctx.time < (lost * 2 < guard.length ? at : at - 4) - 1e-9) continue;
        } else if (!last && (ctx.time < at - 1e-9 || ways <= 0)) continue;
      }
      this.waiting.delete(id);
      setGathering(ctx.physics, id, false);
      turn.hold(id, ctx.time);
      if (!down) { this.sent.add(actor); ways--; }
    }
    this.hit.clear();
    for (const { leader } of this.drill.blocks) if (fallen.has(leader) && !this.paid.has(leader)) {
      this.paid.add(leader); // full health does not bank a heart
      const amount = p.heal?.(1) ?? 0;
      if (amount > 0) ctx.events.emit('heal', { amount, source: 'boss' });
    }
    const pursue = !isPhased(p) && onActiveGround(ctx.physics, spec, p.pos.x, p.pos.z, p.pos.y);
    for (const a of left) {
      if (!this.sent.has(a)) continue;
      if (!spec.lanes?.far.includes(a.id)) turn.bladeAt(a.id, a.pos.x - p.pos.x, a.pos.z - p.pos.z);
      const order = orders.get(a), close = pursue && distXZ(a.pos, p.pos) > 12;
      if (!order || order.last !== last || order.close !== close) orders.set(a, { last, close });
    }
  }
  dismiss(world: PhysicsWorld, turn: SharedTurn | null, now: number): void {
    this.stop?.();
    this.stop = undefined;
    for (const id of this.waiting.keys()) {
      setGathering(world, id, false);
      turn?.hold(id, now);
    }
    for (const a of this.sent) orders.delete(a);
    this.sent.clear();
    this.waiting.clear();
    this.spotted.clear();
    this.hit.clear();
    this.paid.clear();
  }
}
