// STEERING EXPERIMENT: the simulation side of the steer POC, pure (no three.js) so the same code runs in the browser
// page and in headless metric tests. Wires the REAL player motor + combat kit + enemies (adapters only; nothing in
// src/mechanics is changed) to the steering layer (SteerDriver) and a camera: 'main' = the main game's own camera
// (MainFollowCamera, the stage-2 port), 'hybrid' (stage 1.5) or 'chase' (stage 1).
import type { Actor, InputState, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import type { Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { createShogun } from '../mechanics/boss';
import { createCombatKit } from '../mechanics/combat';
import { createNinja } from '../mechanics/enemies';
import { createArcher } from '../mechanics/archer';
import { createHeavy } from '../mechanics/heavy';
import { createPhantom } from '../mechanics/phantom';
import { createHollowRonin } from '../mechanics/ronin';
import { createPlayer, type Player } from '../mechanics/player';
import { byClass, spawnEnemies, type EnemyFactory } from '../mechanics/shared/enemy';
import type { CombatKit } from '../mechanics/shared/player';
import { chestOf } from '../mechanics/shared/targeting';
import { ChaseCamera, type ChaseSubject } from './chaseCamera';
import { SteerDriver } from './driver';
import { MainFollowCamera } from './mainCamera';
import type { SteeringController, SteerSubject } from './steering';

export type CameraMode = 'main' | 'hybrid' | 'chase';

export interface SessionOptions {
  level: Level;
  spawn?: { pos: Vec3; yaw: number };
  /** Spawn the level's enemies (default true). */
  enemies?: boolean;
  /** Camera: 'main' (the game's own camera — stage 2, default), 'hybrid' (stage 1.5) or 'chase' (stage 1). */
  camera?: CameraMode;
  /** false = no steering: the game's original camera-relative movement (the before-port baseline). Default true. */
  steering?: boolean;
}

export class SteerSession {
  readonly level: Level;
  readonly sim: Sim;
  readonly kit: CombatKit;
  readonly player: Player;
  readonly driver: SteerDriver;
  readonly steer: SteeringController;
  readonly cam: ChaseCamera | MainFollowCamera;
  readonly camMode: CameraMode;
  readonly steering: boolean;
  /** The InputState the motor saw on the last step (debug). */
  lastInput: InputState = emptyInput();

  constructor(opts: SessionOptions) {
    this.level = opts.level;
    this.camMode = opts.camera ?? 'main';
    this.steering = opts.steering ?? true;
    this.cam = this.camMode === 'main' ? new MainFollowCamera() : new ChaseCamera(this.camMode);
    this.sim = new Sim(opts.level);
    const spawn = opts.spawn ?? { pos: opts.level.spawns.player, yaw: opts.level.spawns.playerYaw };
    this.driver = new SteerDriver(spawn.yaw);
    this.steer = this.driver.steer;
    this.kit = createCombatKit();
    this.player = createPlayer({ spawn: spawn.pos, yaw: spawn.yaw, combat: this.driver.wrapCombat(this.kit.combat) });
    this.sim.add(this.player);
    (this.player as { bindEvents?: (e: Sim['events']) => void }).bindEvents?.(this.sim.events);
    if (opts.enemies !== false) {
      // the same factories as src/game/registry.ts
      const ninja = byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom });
      const shogun: EnemyFactory = (sp, lv, deps) => (sp.boss === 'hollowRonin' ? createHollowRonin : createShogun)(sp, lv, deps);
      spawnEnemies(opts.level, { ninja, shogun }, { shuriken: this.kit.shuriken }, (a) => this.sim.add(a));
    }
    this.snapCamera(spawn.yaw);
  }

  private snapCamera(yaw: number): void {
    if (this.cam instanceof MainFollowCamera) this.cam.snap(this.player.pos, yaw);
    else this.cam.snap(this.subject(), this.sim.physics);
  }

  /** The camera's view yaw (what the player is looking along). */
  viewYaw(): number {
    const f = this.cam.forward();
    return Math.atan2(f.x, f.z);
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

  steerSubject(): SteerSubject | null {
    return this.driver.subject(this.player);
  }

  /** Camera subject; `feet` may be the render-interpolated position. */
  subject(feet: Vec3 = this.player.pos): ChaseSubject {
    const m = this.player.motor;
    const t = this.lockActor();
    return { feet, vel: m.vel, yaw: m.yaw, mode: m.mode, grounded: m.grounded, wallNormal: m.wallNormal, height: m.height, sprinting: m.sprinting, lockTarget: t ? chestOf(t) : null };
  }

  /** One fixed simulation step from raw (WASD) input. */
  step(raw: InputState, dt: number = FIXED_DT): void {
    // the camera fields as core Input fills them from the live camera
    const withCam: InputState = { ...raw, cameraYaw: this.cam.yaw, cameraPitch: this.cam.pitch, cameraPos: { ...this.cam.position }, aimDir: this.cam.forward() };
    if (this.cam instanceof ChaseCamera) withCam.cameraYaw = this.viewYaw(); // (its rig yaw excludes the look offset)
    const i = this.steering ? this.driver.map(withCam, this.player, dt) : this.driver.passthrough(withCam);
    if (this.steer.sincePivot === 0 && this.cam instanceof ChaseCamera) this.cam.snapBehind(); // stage 1.5: S pivot swings it behind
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
    this.snapCamera(yaw);
  }
}
