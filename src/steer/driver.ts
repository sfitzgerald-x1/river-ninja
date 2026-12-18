// STEERING → the real game: the one object a host (src/game/main.ts, the steer POC, the metrics) needs.
//   const steer = new SteerDriver(level.spawns.playerYaw);
//   const player = createPlayer({ …, combat: steer.wrapCombat(kit.combat) });
//   // each fixed step, with the camera's InputState from core Input:
//   sim.step(steer.map(input.sample(dt), player), dt);
// The camera is untouched: `map` keeps every camera field truthful and only rewrites `move` (see steering.ts).
import type { Actor, InputState } from '../core/contract';
import { isPlayerActor, type PlayerCombatModule } from '../mechanics/shared/player';
import { SteeringController, type SteerSubject } from './steering';

export class SteerDriver {
  readonly steer: SteeringController;

  constructor(yaw: number) {
    this.steer = new SteeringController(yaw);
  }

  /** What steering reads from the player (end of the previous step). The lock point is combat's own (HUD) lock, which
   *  survives hurt / dodge steps (a FREE directive carries no targetId). */
  subject(player: Actor): SteerSubject | null {
    if (!isPlayerActor(player)) return null;
    const m = player.motor;
    const lock = player.hud().lockOn;
    return { mode: m.mode, pos: m.pos, vel: m.vel, yaw: m.yaw, wallNormal: m.wallNormal, sprinting: m.sprinting, lockTarget: lock ?? null };
  }

  /** One fixed step: raw camera-relative input (core Input) → the InputState the sim steps with. */
  map(raw: InputState, player: Actor, dt: number): InputState {
    const s = this.subject(player);
    if (!s || !player.alive()) {
      this.steer.rawMove = { ...raw.move };
      return raw;
    }
    return this.steer.update(raw, s, dt);
  }

  /** No steering this step (the original camera-relative movement): combat still gets the raw stick. */
  passthrough(raw: InputState): InputState {
    this.steer.rawMove = { ...raw.move };
    this.steer.hint = {};
    return raw;
  }

  /**
   * Wrap the real combat module. Combat sees the SAME InputState object fields as the motor (truthful camera, the same
   * `pressed` / `down` records — combat's queued dodge writes `pressed.dodge` for the motor) except `move`, which is the
   * player's own camera-relative stick: combat owns "attack where you look" (Mechanics Lead) and reads directional
   * attacks in the camera frame. The steering hint (turn on the spot, face the lock target while circle-strafing) is
   * added only when combat asks nothing of the body's facing itself.
   */
  wrapCombat(inner: PlayerCombatModule): PlayerCombatModule {
    const steer = this.steer;
    const wrapped: PlayerCombatModule = {
      update(ctx, self, motor) {
        const cctx = { ...ctx, input: { ...ctx.input, move: { ...steer.rawMove } } };
        const d = inner.update(cctx, self, motor);
        const h = steer.hint;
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
}
