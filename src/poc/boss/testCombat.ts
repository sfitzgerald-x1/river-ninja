// POC-local stand-in for player combat (until src/mechanics/combat lands on main). Plugs into StubPlayer.
//   attack press (left click / F) — a quick wedge swipe: 10 damage / 8 poise, soft-targeted (pickSoftTarget).
//   keep attack held ≥ 0.6 s, release — heavy sphere around the chest: 40 damage / 55 poise, heavy.
//   E (interact) or attack while findAssassinationTarget() has a target — the 'assassination' hit (ambush on a shogun).
import { moveDirWorld, type SimContext } from '../../core/contract';
import { forwardFromYaw, lenXZ } from '../../core/math';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInSphere, targetsInWedge } from '../../mechanics/shared/hitbox';
import { assassinationSnap, findAssassinationTarget, type AssassinationTarget } from '../../mechanics/shared/perception';
import { FREE, ROOTED, type CombatHud, type MotorDirective, type MotorView, type PlayerActor, type PlayerCombatModule } from '../../mechanics/shared/player';
import { chestOf, pickSoftTarget, yawToward } from '../../mechanics/shared/targeting';
import { COMBAT } from '../../mechanics/shared/tuning';

const SW = COMBAT.swipes[0];
const HEAVY = { hold: 0.6, radius: COMBAT.spin.radiusMax, damage: 40, poise: 55, knockback: COMBAT.spin.knockback, active: 0.15, recovery: 0.25 };

type State = 'idle' | 'swipe' | 'heavy' | 'assassinate';

export function createTestCombat(): PlayerCombatModule {
  let state: State = 'idle';
  let t = 0;
  let hold = 0;
  let holding = false;
  let yaw = 0;
  let available: AssassinationTarget | null = null;
  const once = new HitOnce();

  const end = () => {
    state = 'idle';
    t = 0;
  };

  return {
    update(ctx: SimContext, self: PlayerActor, motor: MotorView): MotorDirective {
      const input = ctx.input;
      const dt = ctx.dt;
      t += dt;
      available = findAssassinationTarget(ctx, self);
      if (holding) {
        if (input.down.attack) hold += dt;
        if (input.released.attack || !input.down.attack) {
          holding = false;
          if (hold >= HEAVY.hold && state !== 'assassinate') {
            state = 'heavy';
            t = 0;
            once.reset();
            ctx.events.emit('chargeRelease', { ownerId: self.id, pos: chestOf(self), radius: HEAVY.radius, charge: 1 });
          }
          hold = 0;
        }
      }
      // --- start actions
      if (state === 'idle' || (state === 'swipe' && t > SW.startup + SW.active)) {
        if (available && (input.pressed.interact || input.pressed.attack)) {
          const { target, kind } = available;
          state = 'assassinate';
          t = 0;
          ctx.events.emit('assassinate', { attackerId: self.id, targetId: target.id, pos: chestOf(target), yaw: self.yaw });
          deliverHit(ctx, target, makeHit(self, target, { kind: 'assassination', damage: COMBAT.assassinDamage, knockback: 0, heavy: true }));
          const snap = kind === 'behind' ? assassinationSnap(target, 0.35) : null;
          return { ...ROOTED, invulnerable: true, snapTo: snap?.pos, snapYaw: snap?.yaw ?? yawToward(self.pos, target.pos), setVelY: kind === 'above' ? -COMBAT.assassinPlungeSpeed : undefined, anim: { anim: 'assassinate', time: 0, progress: 0 } };
        }
        if (input.pressed.attack) {
          const move = moveDirWorld(input);
          const want = lenXZ(move) > 0.1 ? move : forwardFromYaw(input.cameraYaw);
          const soft = pickSoftTarget(ctx, self, want);
          yaw = soft ? yawToward(self.pos, soft.pos) : Math.atan2(want.x, want.z);
          state = 'swipe';
          t = 0;
          holding = true;
          hold = 0;
          once.reset();
          const dir = forwardFromYaw(yaw);
          ctx.events.emit('swipe', { ownerId: self.id, pos: motor.center(), dir, planeNormal: swipePlaneNormal(dir, SW.tiltDeg), radius: SW.radius, arc: (SW.arcDeg * Math.PI) / 180, comboIndex: 0, air: !motor.grounded });
          return { ...FREE, moveScale: COMBAT.swipeMoveScale, snapYaw: yaw, allowTurn: false, anim: { anim: 'swipe', time: 0, progress: 0 } };
        }
      }
      // --- run actions
      switch (state) {
        case 'swipe': {
          const total = SW.startup + SW.active + SW.recovery;
          if (t >= SW.startup && t < SW.startup + SW.active) {
            const w = facingWedge(motor.center(), yaw, SW.radius, SW.arcDeg, SW.halfHeight);
            for (const target of targetsInWedge(ctx, w, hostileTo(self.faction)))
              if (once.first(target.id)) deliverHit(ctx, target, makeHit(self, target, { kind: 'swipe', damage: SW.damage, poiseDamage: SW.poise, knockback: SW.knockback }));
          }
          if (t >= total) {
            end();
            break;
          }
          const charging = holding && hold >= COMBAT.chargeHold;
          return { ...FREE, moveScale: COMBAT.swipeMoveScale, allowTurn: false, noise: 7, anim: charging ? { anim: 'chargeWindup', time: hold, progress: Math.min(1, hold / HEAVY.hold), charge: Math.min(1, hold / HEAVY.hold) } : { anim: 'swipe', time: t, progress: t / total } };
        }
        case 'heavy': {
          if (t < HEAVY.active)
            for (const target of targetsInSphere(ctx, chestOf(self), HEAVY.radius, hostileTo(self.faction)))
              if (once.first(target.id)) deliverHit(ctx, target, makeHit(self, target, { kind: 'spin', damage: HEAVY.damage, poiseDamage: HEAVY.poise, knockback: HEAVY.knockback, heavy: true }));
          if (t >= HEAVY.active + HEAVY.recovery) {
            end();
            break;
          }
          return { ...FREE, moveScale: 0.3, allowJump: false, anim: { anim: 'chargeSpin', time: t, progress: t / (HEAVY.active + HEAVY.recovery) } };
        }
        case 'assassinate': {
          if (t >= COMBAT.assassinTime) {
            end();
            break;
          }
          return { ...ROOTED, invulnerable: true, anim: { anim: 'assassinate', time: t, progress: t / COMBAT.assassinTime } };
        }
      }
      if (holding && hold >= COMBAT.chargeHold) return { ...FREE, moveScale: COMBAT.chargeMoveScale, anim: { anim: 'chargeWindup', time: hold, progress: Math.min(1, hold / HEAVY.hold), charge: Math.min(1, hold / HEAVY.hold) } };
      return FREE;
    },
    interrupt(): void {
      end();
      holding = false;
      hold = 0;
    },
    hud(): CombatHud {
      return { shuriken: 0, shurikenMax: 0, charge: holding ? Math.min(1, hold / HEAVY.hold) : 0, prompt: available ? 'E: Ambush' : null, lockOn: null };
    },
  };
}
