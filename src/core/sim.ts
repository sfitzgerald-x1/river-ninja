// Minimal simulation harness: owns actors, projectiles, physics and events and builds the SimContext.
// POC pages and the integrated game both use it. Owned by the captain.
import type { Actor, GameEvents, InputState, Level, ProjectileLike, SimContext } from './contract';
import { EventBus } from './events';
import { emptyInput } from './input';
import { PhysicsWorld } from './physics';

export class Sim {
  readonly events = new EventBus<GameEvents>();
  readonly physics: PhysicsWorld;
  actors: Actor[] = [];
  projectiles: ProjectileLike[] = [];
  player: Actor | null = null;
  time = 0;
  private idSeq = 10_000;
  private pendingSpawns: Actor[] = [];

  constructor(public readonly level: Level) {
    this.physics = new PhysicsWorld(level);
  }

  nextId = (): number => this.idSeq++;

  add(actor: Actor): void {
    this.actors.push(actor);
    if (actor.faction === 'player' && !this.player) this.player = actor;
  }

  context(input: InputState, dt: number): SimContext {
    return {
      dt,
      time: this.time,
      input,
      level: this.level,
      physics: this.physics,
      events: this.events,
      actors: this.actors,
      player: this.player,
      spawnProjectile: (p) => this.projectiles.push(p),
      spawnActor: (a) => this.pendingSpawns.push(a),
      nextId: this.nextId,
    };
  }

  /** One fixed step. Dead non-player actors are kept (their corpse anim plays). After the actor loop, actors spawned
   *  through `ctx.spawnActor` join and actors whose `gone()` is true leave (in place: `actors` keeps its identity). */
  step(input: InputState = emptyInput(), dt: number): SimContext {
    const ctx = this.context(input, dt);
    for (const a of this.actors) a.update(ctx);
    this.settleActors();
    for (const p of this.projectiles) p.update(ctx);
    this.projectiles = this.projectiles.filter((p) => p.alive());
    this.time += dt;
    return ctx;
  }

  private settleActors(): void {
    if (this.pendingSpawns.length) {
      for (const a of this.pendingSpawns) this.add(a);
      this.pendingSpawns.length = 0;
    }
    let w = 0;
    for (let r = 0; r < this.actors.length; r++) {
      const a = this.actors[r];
      if (a !== this.player && a.gone?.()) continue;
      this.actors[w++] = a;
    }
    this.actors.length = w;
  }
}
