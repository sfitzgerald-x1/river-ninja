// Minimal simulation harness: owns actors, projectiles, physics and events and builds the SimContext.
// POC pages and the integrated game both use it. Owned by the captain.
import { ACTIVATION, type Actor, type GameEvents, type InputState, type Level, type ProjectileLike, type SimContext } from './contract';
import { EventBus } from './events';
import { emptyInput } from './input';
import { PhysicsWorld } from './physics';
import { Sleepers } from './sleepers';

export interface SimOptions {
  /** Thin and pause far, unaware actors (Actor.canSleep, ACTIVATION). Off by default: `new Sim(level)` updates every
   *  actor every step, exactly as before. The game and perf tests turn it on. */
  activation?: boolean;
}

export class Sim {
  readonly events = new EventBus<GameEvents>();
  readonly physics: PhysicsWorld;
  actors: Actor[] = [];
  projectiles: ProjectileLike[] = [];
  player: Actor | null = null;
  time = 0;
  private idSeq = 10_000;
  private pendingSpawns: Actor[] = [];
  private readonly activation: boolean;
  private stepCount = 0;
  /** Activation bookkeeping per actor INSTANCE (not id: two actors can briefly share an id around a resume swap): the sim time its last update simulated up to, and whether it is dormant. */
  private lastUpdate = new WeakMap<Actor, number>();
  private dormant = new WeakSet<Actor>();
  /** Reused per-actor context (only its dt differs from the step's). */
  private thinCtx: SimContext | null = null;
  private sleepers: Sleepers | null;
  /** How often somebody has joined or left. */
  private changes = 0;

  constructor(
    public readonly level: Level,
    opts: SimOptions = {},
  ) {
    this.physics = new PhysicsWorld(level);
    this.activation = opts.activation ?? false;
    this.sleepers = this.activation ? new Sleepers(level, this.physics, this.events) : null;
  }

  nextId = (): number => this.idSeq++;

  add(actor: Actor): void {
    this.actors.push(actor);
    this.changes++;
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
    if (this.activation) this.updateActivated(ctx, (ctx.stirs = { n: 0 }));
    else for (const a of this.actors) a.update(ctx);
    this.stepCount++;
    this.settleActors();
    for (const p of this.projectiles) p.update(ctx);
    this.projectiles = this.projectiles.filter((p) => p.alive());
    this.time += dt;
    return ctx;
  }

  /** The actor loop with activation: full rate near the player or whenever canSleep() is false; every
   *  ACTIVATION.thinEvery-th step (staggered by id, dt = time since last update) between full and dormant; no update
   *  beyond dormant (waking with one fixed step's dt, no catch-up). Eligibility is evaluated every step, before the
   *  update, so an actor that stops being able to sleep runs at full rate from that same step. A dormant one whose class
   *  takes part (Actor.sleepsOn) is not asked while nothing can have changed his answer (sleepers.ts). */
  private updateActivated(ctx: SimContext, stirs: { n: number }): void {
    const pl = this.player;
    const end = this.time + ctx.dt; // every update this step simulates up to here
    const sleepers = (this.sleepers ??= new Sleepers(this.level, this.physics, this.events)); // (a test may turn activation on after the fact)
    sleepers.begin(pl, this.actors, this.changes);
    for (const a of this.actors) {
      const asks = pl !== null && a !== pl && a.faction !== 'player';
      if (asks && this.dormant.has(a) && sleepers.leaves(a, ctx)) continue;
      const can = asks ? a.canSleep?.(ctx) : undefined;
      if (asks) sleepers.said(a, can, pl);
      if (can === 'hold') {
        // held cell: skip at any distance; forget the last update so the first step after the hold runs with that
        // step's dt (no catch-up), whatever tier it lands in. The dormant flag is left as it was.
        this.lastUpdate.delete(a);
        continue;
      }
      const sleepy = can === true;
      if (!sleepy || pl === null) {
        this.dormant.delete(a);
        this.lastUpdate.set(a, end);
        stirs.n++;
        a.update(ctx);
        stirs.n++;
        continue;
      }
      const d = Math.hypot(a.pos.x - pl.pos.x, a.pos.z - pl.pos.z);
      const wasDormant = this.dormant.has(a);
      const dormantAt = wasDormant ? ACTIVATION.dormant - ACTIVATION.hysteresis : ACTIVATION.dormant;
      if (d > dormantAt) {
        this.dormant.add(a);
        continue;
      }
      if (wasDormant) {
        // waking: one fixed step, no catch-up on the time it slept
        this.dormant.delete(a);
        this.lastUpdate.set(a, end);
        stirs.n++;
        a.update(ctx);
        stirs.n++;
        continue;
      }
      if (d <= ACTIVATION.full || ACTIVATION.thinEvery <= 1) {
        this.lastUpdate.set(a, end);
        stirs.n++;
        a.update(ctx);
        stirs.n++;
        continue;
      }
      if ((this.stepCount + a.id) % ACTIVATION.thinEvery !== 0) continue;
      const last = this.lastUpdate.get(a);
      const thinDt = last === undefined ? ctx.dt : end - last;
      this.lastUpdate.set(a, end);
      const tc = this.thinCtx ?? (this.thinCtx = { ...ctx });
      Object.assign(tc, ctx);
      tc.dt = thinDt;
      stirs.n++;
      a.update(tc);
      stirs.n++;
    }
    stirs.n++; // (what comes after the loop may move anybody)
  }

  private settleActors(): void {
    if (this.pendingSpawns.length) {
      for (const a of this.pendingSpawns) this.add(a);
      this.pendingSpawns.length = 0;
    }
    let w = 0;
    for (let r = 0; r < this.actors.length; r++) {
      const a = this.actors[r];
      if (a !== this.player && a.gone?.()) {
        this.changes++;
        continue;
      }
      this.actors[w++] = a;
    }
    this.actors.length = w;
  }
}
