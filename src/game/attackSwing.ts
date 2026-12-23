// THE ATTACK SWING (user: "I find it hard to hit people after dodging because my view is the wrong direction, I want
// attacking to feel fluid"): a sword attack that turns him to an enemy he is not looking at (GameEvents.attackTurn) also turns
// the camera, gently, until that enemy is comfortably in view. The player always wins: it ends at his first look input.
import type { Actor } from '../core/contract';
import { angleDiff, clamp, smoothstep, yawOf, type Vec2, type Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { chestOf } from '../mechanics/shared/targeting';
import { PHANTOM } from '../mechanics/shared/tuning';

export const ATTACK_SWING = {
  /** rad between the view and the enemy (from the player) that counts as comfortably in view: the swing stops there, short of
   *  centring him, and one that begins inside it does nothing */
  view: 0.5,
  /** s: the time a swing takes (`perRad` for each radian of it) */
  min: 0.22, max: 0.6, perRad: 0.21,
  /** s after a swing in which the camera does not turn back toward his running direction */
  rest: 0.7,
  /** s without a stroke that ends an attack chain: one swing a chain, unless he turns to another enemy */
  chain: 1,
  /** s in which his running direction comes back to the camera's once the swing's rest is over */
  release: 0.5,
} as const;

/**
 * Where the swing's enemy `id` stands, while he lives, is seen and has a clear line to the player (chest to chest); else null.
 * Seen as the lock-on means it (`seen` in combat/lockOn.ts): the Hollow Ronin stays alive() while he is invisible, and whoever
 * has vanished is not given away by the camera.
 */
export function swingTarget(actors: readonly Actor[], physics: PhysicsWorld, player: Actor, id: number): Vec3 | null {
  const a = actors.find((o) => o.id === id && o.alive());
  if (!a) return null;
  const view = a.view(), seen = (view.presence ?? 1) >= PHANTOM.hittablePresence && !view.untargetable;
  return seen && physics.lineOfSight(chestOf(player), chestOf(a)) ? a.pos : null;
}

export class AttackSwing {
  private targetId: number | null = null;
  private t = 0;
  private length = 0;
  private rest = 0;
  private chainOn: number | null = null;
  /** The view his held keys are still read in (the one before the swing), the keys, and how much of it is left (1 … 0). */
  private keysYaw: number | null = null;
  private keys: Vec2 = { x: 0, y: 0 };
  private hold = 0;
  /** That direction was taken up by the swing under way (not kept from the one before). */
  private fresh = false;
  /** `lastLookAt` as the previous frame saw it (null before the first): any change since then is his own look. */
  private seenLook: number | null = null;
  private lastStroke = -Infinity;

  /** Every stroke of his, at sim time `time` (s): the chain goes on. */
  stroke(time: number): void {
    if (time - this.lastStroke > ATTACK_SWING.chain) this.chainOn = null;
    this.lastStroke = time;
  }

  /**
   * An attack began on enemy `targetId`, whom he is not looking at, at sim time `time` (s). `move`, `yaw`: his keys (as read,
   * before any steering) and the camera's yaw in that step: the direction he keeps is the one he had when he struck.
   */
  start(targetId: number, time: number, move: Vec2, yaw: number): void {
    this.stroke(time);
    if (this.chainOn === targetId) return;
    this.chainOn = targetId;
    this.targetId = targetId;
    this.t = 0;
    this.length = 0;
    // (on to another enemy with the same keys still down: they go on in the direction they already kept)
    this.fresh = this.keysYaw === null;
    if (this.fresh && Math.hypot(move.x, move.y) >= 0.05) {
      this.keysYaw = yaw;
      this.keys = { ...move };
    }
    this.hold = 1;
  }

  stop(): void {
    this.targetId = null;
    this.rest = 0;
    this.keysYaw = null;
  }

  /** Does the camera belong to the swing (or its rest) this frame? The ordinary follow waits meanwhile. */
  get active(): boolean {
    return this.targetId !== null || this.rest > 0;
  }

  /** Are his keys still read in the view before the swing? */
  get holding(): boolean {
    return this.keysYaw !== null;
  }

  /**
   * One rendered frame: the camera's yaw after it, or null when the swing does not turn it.
   * `free`: false while he climbs, runs on a wall or is in the air over an edge: no swing then, one under way ends. Asked only
   * while there is a target (it costs a ground query).
   * `enemy`: where the target `id` stands now, null when it is dead, gone or out of sight. `lastLookAt`: when he last moved the
   * view (ms). Call it in idle frames too: a movement still waiting when a swing starts is then known for his.
   */
  frame(dt: number, yaw: number, player: Vec3, enemy: (id: number) => Vec3 | null, lastLookAt: number, free: () => boolean = () => true): number | null {
    const looked = this.seenLook !== null && lastLookAt !== this.seenLook;
    this.seenLook = lastLookAt;
    if (looked) {
      this.stop();
      return null;
    }
    if (this.targetId === null) {
      this.rest = Math.max(0, this.rest - dt);
      return null;
    }
    const at = enemy(this.targetId);
    if (!at || !free()) {
      this.stop();
      return null;
    }
    const off = angleDiff(yaw, yawOf({ x: at.x - player.x, y: 0, z: at.z - player.z }));
    const left = Math.abs(off) - ATTACK_SWING.view;
    if (left <= 1e-3) {
      if (this.length === 0 && this.fresh) this.keysYaw = null; // (in view from the start: nothing turns, so there is nothing to keep)
      return this.end();
    }
    if (this.length === 0) this.length = clamp(left * ATTACK_SWING.perRad, ATTACK_SWING.min, ATTACK_SWING.max);
    // eased in and out over `length`, whatever the enemy does meanwhile: this frame's share of what is left to turn
    const a = smoothstep(0, 1, this.t / this.length);
    this.t += dt;
    const b = smoothstep(0, 1, this.t / this.length);
    const next = yaw + Math.sign(off) * left * (b >= 1 ? 1 : (b - a) / (1 - a));
    if (b >= 1) this.end();
    return next;
  }

  /**
   * His keys mean directions in the picture, so a turning camera would turn his run with it. While a swing and its rest last,
   * the keys he already held keep the direction he was running in; any other key, or his own look, is read in the new view at
   * once. One fixed step: `move` as the game reads it (x right, y forward, in the view `yaw`), turned to that direction.
   * `use`: 'busy' while a stroke is played or asked for: combat reads the keys as they are, the direction is kept for after it.
   * 'end' at a dodge or an ability: it goes where the keys point in the picture he sees, and so does he from then on.
   */
  steer(move: Vec2, yaw: number, dt: number, use: 'run' | 'busy' | 'end' = 'run'): Vec2 {
    if (this.keysYaw === null) return move;
    if (use === 'end' || Math.hypot(move.x - this.keys.x, move.y - this.keys.y) > 0.35 || Math.hypot(move.x, move.y) < 0.05) {
      this.keysYaw = null;
      return move;
    }
    if (!this.active) this.hold -= dt / ATTACK_SWING.release;
    if (this.hold <= 0) {
      this.keysYaw = null;
      return move;
    }
    if (use === 'busy') return move;
    const turn = angleDiff(this.keysYaw, yaw) * smoothstep(0, 1, this.hold), c = Math.cos(turn), s = Math.sin(turn);
    return { x: move.x * c + move.y * s, y: move.y * c - move.x * s };
  }

  private end(): null {
    this.targetId = null;
    this.rest = ATTACK_SWING.rest;
    return null;
  }
}
