// Minimal placeholder player (walk / sprint / jump) used by the integrated build until the real
// movement module (src/mechanics/player) lands. Owned by the captain. Proves core physics + camera + input.
import type { Actor, AnimState, CharacterView, HitInfo, HitResult, SimContext } from '../core/contract';
import { BODY_SIZE, GRAVITY, moveDirWorld } from '../core/contract';
import { approach, dampAngle, yawOf, type Box3, type Vec3 } from '../core/math';
import { bodyBox, type Body } from '../core/physics';

export class DemoPlayer implements Actor {
  readonly id = 1;
  readonly kind = 'player' as const;
  readonly faction = 'player' as const;
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  private grounded = false;
  private anim: AnimState = 'idle';
  private animTime = 0;
  private body: Body;

  constructor(spawn: Vec3, yaw = 0) {
    this.pos = { ...spawn };
    this.yaw = yaw;
    this.body = { pos: this.pos, vel: this.vel, radius: BODY_SIZE.player.radius, height: BODY_SIZE.player.height };
  }
  bounds(): Box3 {
    return bodyBox(this.body);
  }
  alive() {
    return true;
  }
  hp() {
    return 5;
  }
  maxHp() {
    return 5;
  }
  awareness() {
    return 'unaware' as const;
  }
  receiveHit(_h: HitInfo, _c: SimContext): HitResult {
    return { applied: false, damage: 0, killed: false };
  }

  update(ctx: SimContext): void {
    const i = ctx.input;
    const dir = moveDirWorld(i);
    const mag = Math.hypot(dir.x, dir.z);
    const sprint = i.down.dodge || i.down.sprint;
    const speed = sprint ? 13 : 8;
    const accel = this.grounded ? 60 : 25;
    this.vel.x = approach(this.vel.x, dir.x * speed, accel * ctx.dt);
    this.vel.z = approach(this.vel.z, dir.z * speed, accel * ctx.dt);
    if (mag > 0.1) this.yaw = dampAngle(this.yaw, yawOf(dir), 14, ctx.dt);
    if (i.pressed.jump && this.grounded) {
      this.vel.y = 12;
      ctx.events.emit('jump', { id: this.id, pos: { ...this.pos }, kind: 'ground' });
    }
    this.vel.y -= GRAVITY * ctx.dt;
    const was = this.grounded;
    const c = ctx.physics.moveAndCollide(this.body, ctx.dt, { wasGrounded: was });
    this.grounded = c.grounded;
    if (!was && c.grounded && c.impact.y < -6) ctx.events.emit('land', { id: this.id, pos: { ...this.pos }, impact: -c.impact.y });
    // respawn if fallen out
    if (this.pos.y < ctx.level.bounds.min.y + 5 || ctx.physics.inZone(this.bounds(), 'killVolume')) {
      this.pos.x = ctx.level.spawns.player.x;
      this.pos.y = ctx.level.spawns.player.y + 1;
      this.pos.z = ctx.level.spawns.player.z;
      this.vel.x = this.vel.y = this.vel.z = 0;
    }
    const h = Math.hypot(this.vel.x, this.vel.z);
    const next: AnimState = !this.grounded ? (this.vel.y > 0 ? 'jump' : 'fall') : h > 10 ? 'sprint' : h > 4 ? 'run' : h > 0.5 ? 'walk' : 'idle';
    if (next !== this.anim) {
      this.anim = next;
      this.animTime = 0;
    } else this.animTime += ctx.dt;
  }

  view(): CharacterView {
    return {
      id: this.id,
      kind: 'player',
      pos: { ...this.pos },
      vel: { ...this.vel },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: 0,
      comboIndex: 0,
      charge: 0,
      grounded: this.grounded,
      wallNormal: null,
      climbDir: null,
      height: BODY_SIZE.player.height,
      hp: 5,
      maxHp: 5,
      invulnerable: false,
      hitFlash: 0,
      awareness: 'unaware',
      hidden: false,
      aim: null,
      targetId: null,
    };
  }
}
