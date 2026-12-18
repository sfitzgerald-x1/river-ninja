// STEERING EXPERIMENT: the simulation side of the steer POC, pure (no three.js) so the same code runs in the browser
// page and in headless metric tests. Wires the REAL player motor + combat kit + enemies (adapters only; nothing in
// src/mechanics is changed) to the SteeringController and the ChaseCamera.
import type { Actor, InputState, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import type { Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { createShogun } from '../mechanics/boss';
import { createCombatKit } from '../mechanics/combat';
import { createNinja } from '../mechanics/enemies';
import { createHeavy } from '../mechanics/heavy';
import { createPhantom } from '../mechanics/phantom';
import { createPlayer, type Player } from '../mechanics/player';
import { byClass, spawnEnemies } from '../mechanics/shared/enemy';
import type { CombatKit, PlayerCombatModule } from '../mechanics/shared/player';
import { chestOf } from '../mechanics/shared/targeting';
import { ChaseCamera, type ChaseMode, type ChaseSubject } from './chaseCamera';
import { SteeringController, type SteerHint, type SteerSubject } from './steering';

/** Wrap the real combat module: when combat itself asks nothing of the body's facing, add the steering hint
 *  (turn on the spot, face the lock target while circle-strafing). Everything else passes straight through. */
export function steerCombat(inner: PlayerCombatModule, hint: () => SteerHint): PlayerCombatModule {
  const wrapped: PlayerCombatModule = {
    update(ctx, self, motor) {
      const d = inner.update(ctx, self, motor);
      const h = hint();
      if (h.faceYaw !== undefined && d.faceYaw === undefined && d.snapYaw === undefined && !d.anim && !d.setVelXZ) return { ...d, faceYaw: h.faceYaw };
      return d;
    },
    interrupt: (r) => inner.interrupt(r),
    hud: () => inner.hud(),
  };
  if (inner.grantAbility) wrapped.grantAbility = (id) => inner.grantAbility!(id);
  if (inner.clearAbilities) wrapped.clearAbilities = () => inner.clearAbilities!();
  if (inner.abilities) wrapped.abilities = () => inner.abilities!();
  if (inner.refill) wrapped.refill = () => inner.refill!();
  return wrapped;
}

export interface SessionOptions {
  level: Level;
  spawn?: { pos: Vec3; yaw: number };
  /** Spawn the level's enemies (default true). */
  enemies?: boolean;
  /** Camera mode: 'hybrid' (mouse-look + steering, default) or 'chase' (stage 1, no mouse camera). */
  camera?: ChaseMode;
}

export class SteerSession {
  readonly level: Level;
  readonly sim: Sim;
  readonly kit: CombatKit;
  readonly player: Player;
  readonly steer: SteeringController;
  readonly cam: ChaseCamera;
  /** The InputState the motor saw on the last step (debug). */
  lastInput: InputState = emptyInput();

  constructor(opts: SessionOptions) {
    this.level = opts.level;
    this.cam = new ChaseCamera(opts.camera ?? 'hybrid');
    this.sim = new Sim(opts.level);
    const spawn = opts.spawn ?? { pos: opts.level.spawns.player, yaw: opts.level.spawns.playerYaw };
    this.steer = new SteeringController(spawn.yaw);
    this.kit = createCombatKit();
    const combat = steerCombat(this.kit.combat, () => this.steer.hint);
    this.player = createPlayer({ spawn: spawn.pos, yaw: spawn.yaw, combat });
    this.sim.add(this.player);
    (this.player as { bindEvents?: (e: Sim['events']) => void }).bindEvents?.(this.sim.events);
    if (opts.enemies !== false) {
      const ninja = byClass({ blade: createNinja, heavy: createHeavy, phantom: createPhantom });
      spawnEnemies(opts.level, { ninja, shogun: createShogun }, { shuriken: this.kit.shuriken }, (a) => this.sim.add(a));
    }
    this.cam.snap(this.subject(), this.sim.physics);
  }

  private lockId: number | null = null;
  /** The locked-on actor, if any. A FREE directive (hurt, dodge start, respawn) carries no targetId at all — the lock
   *  itself survives hurt / dodge in combat — so the last known lock is kept until combat says null. */
  lockActor(): Actor | null {
    const id = this.player.currentDirective().targetId;
    if (id !== undefined) this.lockId = id;
    if (!this.player.alive()) this.lockId = null;
    if (this.lockId === null) return null;
    return this.sim.actors.find((a) => a.id === this.lockId && a.alive()) ?? null;
  }

  steerSubject(): SteerSubject {
    const m = this.player.motor;
    const t = this.lockActor();
    return { mode: m.mode, pos: m.pos, vel: m.vel, yaw: m.yaw, wallNormal: m.wallNormal, sprinting: m.sprinting, lockTarget: t ? t.pos : null };
  }

  /** Camera subject; `feet` may be the render-interpolated position. */
  subject(feet: Vec3 = this.player.pos): ChaseSubject {
    const m = this.player.motor;
    const t = this.lockActor();
    return { feet, vel: m.vel, yaw: m.yaw, mode: m.mode, grounded: m.grounded, wallNormal: m.wallNormal, height: m.height, sprinting: m.sprinting, lockTarget: t ? chestOf(t) : null };
  }

  /** One fixed simulation step from raw (WASD) input. */
  step(raw: InputState, dt: number = FIXED_DT): void {
    const i = this.steer.update(raw, this.steerSubject(), dt);
    if (this.steer.sincePivot === 0) this.cam.snapBehind(); // S pivot: swing the camera round behind
    i.cameraPitch = this.cam.pitch;
    i.cameraPos = { ...this.cam.position };
    i.aimDir = this.cam.forward();
    this.lastInput = i;
    this.sim.step(i, dt);
  }

  updateCamera(dt: number, feet?: Vec3): void {
    this.cam.update(this.subject(feet), dt, this.sim.physics);
  }

  /** Teleport (POC T key / scripted scenarios) and snap the camera behind. */
  teleport(pos: Vec3, yaw: number): void {
    this.player.teleport(pos, this.sim.context(emptyInput(), FIXED_DT), yaw);
    this.steer.heading = yaw;
    this.steer.resync({ vel: { x: 0, y: 0, z: 0 }, yaw });
    this.cam.snap(this.subject(), this.sim.physics);
  }
}
