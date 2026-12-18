// POC-local stand-in for the player's combat until src/mechanics/combat merges (NOT for the game):
//   left click / F  → a 10-damage sword wedge that soft-targets the nearest enemy in front (pickSoftTarget)
//   E (or the attack) while the 'Assassinate' prompt shows → an instant silent 'assassination' hit
import type { SimContext } from '../../core/contract';
import { moveDirWorld } from '../../core/contract';
import { forwardFromYaw, yawOf } from '../../core/math';
import { deliverHit, makeHit } from '../../mechanics/shared/damage';
import { facingWedge, HitOnce, hostileTo, swipePlaneNormal, targetsInWedge } from '../../mechanics/shared/hitbox';
import { assassinationSnap, findAssassinationTarget, type AssassinationTarget } from '../../mechanics/shared/perception';
import { FREE, ROOTED, type CombatHud, type MotorDirective, type MotorView, type PlayerActor, type PlayerCombatModule } from '../../mechanics/shared/player';
import { chestOf, pickSoftTarget, yawToward } from '../../mechanics/shared/targeting';
import { BODY_SIZE } from '../../core/contract';
import { COMBAT, STEALTH } from '../../mechanics/shared/tuning';

const SWING = { time: 0.28, radius: 2.2, arcDeg: 150, halfHeight: 1.2, damage: 10, knockback: 4.5 };

export function createTestCombat(): PlayerCombatModule & { lastTarget(): AssassinationTarget | null } {
  let swingT = -1;
  let swingYaw = 0;
  let killT = -1;
  let killYaw = 0;
  let target: AssassinationTarget | null = null;
  let combo = 0;
  const once = new HitOnce();
  return {
    lastTarget: () => target,
    update(ctx: SimContext, self: PlayerActor, motor: MotorView): MotorDirective {
      const input = ctx.input;
      target = motor.mode === 'ground' || motor.mode === 'air' ? findAssassinationTarget(ctx, self) : null;
      // assassination in progress: rooted + invulnerable
      if (killT >= 0) {
        killT += ctx.dt;
        if (killT >= COMBAT.assassinTime) killT = -1;
        else return { ...ROOTED, invulnerable: true, anim: { anim: 'assassinate', time: killT, progress: killT / COMBAT.assassinTime } };
      }
      if (target && (input.pressed.interact || input.pressed.attack)) {
        const t = target.target;
        ctx.events.emit('assassinate', { attackerId: self.id, targetId: t.id, pos: chestOf(t), yaw: yawToward(self.pos, t.pos) });
        deliverHit(ctx, t, makeHit(self, t, { kind: 'assassination', damage: COMBAT.assassinDamage, knockback: 0, heavy: true }));
        killT = 0;
        swingT = -1;
        const snap = target.kind === 'behind' ? assassinationSnap(t, BODY_SIZE.player.radius) : null;
        killYaw = snap ? snap.yaw : yawToward(self.pos, t.pos);
        target = null;
        return { ...ROOTED, invulnerable: true, snapYaw: killYaw, ...(snap ? { snapTo: snap.pos } : {}), anim: { anim: 'assassinate', time: 0, progress: 0 } };
      }
      if (input.pressed.attack && swingT < 0 && (motor.mode === 'ground' || motor.mode === 'air')) {
        const move = moveDirWorld(input);
        const want = Math.hypot(move.x, move.z) > 0.1 ? move : forwardFromYaw(input.cameraYaw);
        const soft = pickSoftTarget(ctx, self, want);
        swingYaw = soft ? yawToward(self.pos, soft.pos) : yawOf(want);
        swingT = 0;
        combo = (combo + 1) % 2;
        once.reset();
        const w = facingWedge(chestOf(self), swingYaw, SWING.radius, SWING.arcDeg, SWING.halfHeight);
        ctx.events.emit('swipe', { ownerId: self.id, pos: w.center, dir: w.dir, planeNormal: swipePlaneNormal(w.dir, combo ? -20 : 20), radius: w.radius, arc: w.arc, comboIndex: combo, air: !motor.grounded });
        for (const t of targetsInWedge(ctx, w, hostileTo('player'))) {
          if (once.first(t.id)) deliverHit(ctx, t, makeHit(self, t, { kind: 'swipe', damage: SWING.damage, knockback: SWING.knockback }));
        }
        return { ...FREE, moveScale: 0.4, snapYaw: swingYaw, allowTurn: false, noise: STEALTH.noiseAttack, anim: { anim: 'swipe', time: 0, progress: 0, comboIndex: combo } };
      }
      if (swingT >= 0) {
        swingT += ctx.dt;
        if (swingT >= SWING.time) swingT = -1;
        else return { ...FREE, moveScale: 0.4, allowTurn: false, noise: STEALTH.noiseAttack, anim: { anim: 'swipe', time: swingT, progress: swingT / SWING.time, comboIndex: combo } };
      }
      return FREE;
    },
    interrupt() {
      swingT = -1;
      killT = -1;
    },
    hud(): CombatHud {
      return { shuriken: 0, shurikenMax: 0, charge: 0, prompt: target ? 'Assassinate' : null, lockOn: null };
    },
  };
}
