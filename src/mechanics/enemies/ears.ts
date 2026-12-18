// Per-simulation distraction feed (plan §4): a PLAYER projectile that hits a solid makes a noise at the impact point.
// One listener pair per Sim (keyed by its PhysicsWorld, like the squads): 'throw' records who threw which projectile,
// 'projectileImpact' with onEntity false queues the impact. Ninjas read the queue on their next update (they cannot
// receive a SimContext inside an event listener), so the distraction lands one step after the impact.
import type { GameEvents, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';

export interface Impact {
  seq: number;
  time: number;
  pos: Vec3;
  ownerId: number;
  /** Where the projectile was launched (the 'throw' event): only its DIRECTION from the impact is ever used. */
  from: Vec3 | null;
}

export class Ears {
  private readonly owners = new Map<number, { ownerId: number; from: Vec3 }>();
  readonly impacts: Impact[] = [];
  private seq = 0;
  private time = 0;

  constructor(events: EventBus<GameEvents>) {
    events.on('throw', (e) => {
      this.owners.set(e.projectileId, { ownerId: e.ownerId, from: { ...e.pos } });
      if (this.owners.size > 512) this.owners.delete(this.owners.keys().next().value as number);
    });
    events.on('projectileImpact', (e) => {
      if (e.onEntity) return;
      const o = this.owners.get(e.projectileId);
      if (o === undefined) return;
      this.impacts.push({ seq: ++this.seq, time: this.time, pos: { ...e.pos }, ownerId: o.ownerId, from: o.from });
    });
  }

  /** Drop impacts older than a second (called once per step by any ninja). */
  tick(time: number): void {
    // E-SLEEP: when NO ninja ticked for a while (all asleep under the Sim's activation), impacts heard since were stamped
    // with the stale last tick time — restamp them as of the previous step (what they would have carried had a ninja
    // ticked every step), so a waking ninja does not find them already a second old. Every-step ticking: untouched.
    if (time - this.time > FIXED_DT * 1.5) for (const im of this.impacts) if (im.time === this.time) im.time = time - FIXED_DT;
    this.time = time;
    while (this.impacts.length && time - this.impacts[0].time > 1) this.impacts.shift();
  }

  get lastSeq(): number {
    return this.seq;
  }
}

const registry = new WeakMap<PhysicsWorld, Ears>();
/** The distraction feed of this context's simulation (created, and subscribed, on first use). */
export function earsFor(ctx: SimContext): Ears {
  let e = registry.get(ctx.physics);
  if (!e) registry.set(ctx.physics, (e = new Ears(ctx.events)));
  return e;
}
