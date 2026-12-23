// THE SORCERER's FIREBALLS and the flames they leave. A ball leaves his palm, sinks slowly and turns a little after the player as it comes; nothing on
// the ground tells where it will land, for THE BALL IN FLIGHT IS THE WARNING. What makes that fair is all here:
//  - it turns by at most SORCERER.fan.turn, and no more at all once it has been within `straight` m of him: the last of its way is a line he can step off;
//  - it never rises: its fall is fixed as it is thrown, to come to his chest where he then stands;
//  - it harms nobody before it has been CLOSE.flight s in the air, however fast he runs into it (he is never thrown at from nearer than fan.near either);
//  - a volley of three costs one heart, a storm two, SORCERER.storm.apart s from one to the next (the storm's flames on the ground counted in);
//  - what it leaves on the ground: `lightPatch`, below.
// (Every number: SORCERER.fan, .storm and .patch in spells.ts. That file and this one import each other: nothing here reads it before it is called)
import type { Actor, GameEvents, ProjectileLike, SimContext } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { clamp, distXZ, wrapAngle, yawOf } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { throwShuriken, type EnemyDeps } from '../shared/enemy';
import { fireField } from '../shared/fire';
import { isPhased } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { FIRE } from '../shared/tuning';
import { CLOSE, patchAllowed, SORCERER } from './spells';

/** Sim times are sums of steps: two that are this near (s) are the same step. */
const SAME = 1e-6;
/** A surface whose normal rises at least so far is a floor, not a wall. */
const FLOOR = 0.5;

/** One storm: what it has cost the player so far, by its balls and by the flames they left. */
export interface Storm {
  hearts: number;
  last: number;
}
/** Three balls thrown one after the other. */
export interface Volley {
  /** one of them has hit: the others do no harm */
  spent: boolean;
  storm: Storm | null;
}
export const newStorm = (): Storm => ({ hearts: 0, last: -Infinity });
export const newVolley = (storm: Storm | null): Volley => ({ spent: false, storm });
/** May this storm cost him another heart now? */
const mayHurt = (s: Storm | null, now: number): boolean => !s || (s.hearts < SORCERER.storm.hearts && now - s.last >= SORCERER.storm.apart - SAME);

/** (`vel`: the thrown thing's own velocity, which it flies by: combat/shuriken.ts) */
export type Ball = ProjectileLike & { cut?(): void; isStuck?(): boolean; readonly vel?: Vec3 };
interface Flying {
  ball: Ball;
  volley: Volley;
  /** it has been near him, and turns no more */
  straight: boolean;
}

export class Fireballs {
  private readonly flying = new Map<number, Flying>();
  /** the time of his last step (a ball asks while it flies, without a context of its own) */
  private now = 0;

  constructor(
    private readonly ownerId: number,
    /** a ball of `storm` (null: of an ordinary three) has met the floor at this place */
    private readonly landed: (ctx: SimContext, at: Vec3, storm: Storm | null) => void,
  ) {}

  inAir(): boolean {
    for (const { ball } of this.flying.values()) if (ball.alive() && !ball.isStuck?.()) return true;
    return false;
  }

  /** One ball from `from` at a player whose feet are at `at`. */
  throwAt(ctx: SimContext, deps: EnemyDeps, from: Vec3, at: Vec3, volley: Volley): Ball {
    const F = SORCERER.fan;
    const yaw = yawToward(from, at);
    const t = Math.max(distXZ(from, at) / F.speed, SAME);
    const sink = clamp((at.y + F.chest - from.y) / t, -F.sink.most, -F.sink.least);
    const thrown = ctx.time;
    this.now = ctx.time;
    const ball = throwShuriken(ctx, deps.shuriken, {
      kind: 'fireBolt',
      ownerId: this.ownerId,
      faction: 'enemy',
      pos: { ...from },
      vel: { x: Math.sin(yaw) * F.speed, y: sink, z: Math.cos(yaw) * F.speed },
      damage: F.damage,
      hitKind: 'enemyFire',
      radius: F.radius,
      gravity: 0, // (it sinks at the pace it was thrown with, and so never rises)
      flatTime: 0,
      life: F.life,
      harms: () => !volley.spent && this.now - thrown >= CLOSE.flight - SAME && mayHurt(volley.storm, this.now),
    }) as Ball;
    this.flying.set(ball.id, { ball, volley, straight: false });
    return ball;
  }

  /** Every step, before they fly: each turns after him, and goes out on water. */
  step(ctx: SimContext): void {
    this.now = ctx.time;
    const F = SORCERER.fan;
    const p = ctx.player?.alive() ? ctx.player : null;
    for (const [id, f] of [...this.flying]) {
      const { ball } = f;
      if (!ball.alive()) {
        this.flying.delete(id);
        continue;
      }
      const { pos } = ball.view();
      const w = ctx.physics.waterAt(pos.x, pos.z);
      if (w && w.depth > FIRE.waterDepth && pos.y <= w.surfaceY && pos.y >= w.surfaceY - w.depth) {
        this.flying.delete(id);
        ball.cut?.();
        continue;
      }
      if (!p || f.straight || !ball.vel) continue;
      if (distXZ(pos, p.pos) <= F.straight) {
        f.straight = true;
        continue;
      }
      if (isPhased(p)) continue; // (it cannot follow whom nobody sees)
      const yaw = yawOf(ball.vel);
      const to = yaw + clamp(wrapAngle(yawToward(pos, p.pos) - yaw), -F.turn * ctx.dt, F.turn * ctx.dt);
      const v = Math.hypot(ball.vel.x, ball.vel.z);
      ball.vel.x = Math.sin(to) * v;
      ball.vel.z = Math.cos(to) * v;
    }
  }

  /** A projectile came to rest: is it one of his, a body it hit spends its volley, and a floor takes fire. */
  impact(ctx: SimContext, e: GameEvents['projectileImpact']): void {
    const f = this.flying.get(e.projectileId);
    if (!f) return;
    this.flying.delete(e.projectileId);
    f.ball.cut?.(); // (a flame does not stay stuck in the ground like an arrow)
    if (e.onEntity) {
      if (e.harmless) return;
      f.volley.spent = true;
      if (f.volley.storm) hurtBy(f.volley.storm, ctx.time);
    } else if (e.normal.y >= FLOOR) this.landed(ctx, e.pos, f.volley.storm);
  }

  /** All of them are taken out of the air. */
  cut(): void {
    for (const { ball } of this.flying.values()) if (ball.alive()) ball.cut?.();
    this.flying.clear();
  }
}

/** The storm has cost him a heart. */
export function hurtBy(s: Storm, now: number): void {
  s.hearts++;
  s.last = now;
}

/** The patches of every sorcerer in this world, the oldest first. */
const LIT = new WeakMap<PhysicsWorld, number[]>();
export interface PatchOwner {
  id: number;
  /** may a tick of it be delivered to `victim` now? */
  admit: (ctx: SimContext, victim: Actor) => boolean;
  /** the storm it comes from: its ticks count among that storm's hearts */
  storm: Storm | null;
  /** a tick of a storm's patch is about to be delivered */
  asks?: (storm: Storm) => void;
}
/** THE FLAMES ON THE GROUND at `at`, or null: not where fire may not lie (`patchAllowed`), not within SORCERER.patch.apart of flames that burn already, and
 *  never more than SORCERER.patch.most at once, all sorcerers together: the oldest goes out for a new one. */
export function lightPatch(ctx: SimContext, at: Vec3, by: PatchOwner): number | null {
  const P = SORCERER.patch;
  const g = patchAllowed(ctx, at, true);
  if (!g) return null;
  const field = fireField(ctx.physics);
  const live = field.views().filter((v) => v.faction === 'enemy');
  if (live.some((v) => distXZ(v.pos, g) < P.apart)) return null;
  const lit = (LIT.get(ctx.physics) ?? []).filter((id) => live.some((v) => v.id === id));
  while (lit.length >= P.most) field.quench(ctx, lit.shift()!);
  const onTerrain = Math.abs(g.y - ctx.physics.terrainHeight(g.x, g.z)) < 0.05;
  const id = field.ignite(ctx, {
    ownerId: by.id,
    faction: 'enemy',
    pos: g,
    radius: P.radius,
    duration: P.burn,
    hitKind: 'enemyFire',
    tick: { damage: P.damage, interval: P.every },
    grace: P.grace,
    ...(onTerrain ? { hurtHeight: P.hurtHeight } : {}), // (low fire is measured from the terrain; on a floor the field's own height holds)
    wallBlocks: true,
    admit: (c, victim) => {
      if (!mayHurt(by.storm, c.time) || !by.admit(c, victim)) return false;
      if (by.storm) by.asks?.(by.storm);
      return true;
    },
  });
  if (id !== null) lit.push(id);
  LIT.set(ctx.physics, lit);
  return id;
}
