import * as T from 'three';
import { FIXED_DT, type CharacterView, type GroundSampler } from '../../core/contract';
import { March } from './march';
import { angleDiff, clamp, damp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';

const up = new T.Vector3(0, 1, 0),
  right = new T.Vector3(1, 0, 0);

// Hold while the sole rolls off/on the floor. Between those holds, ramp
// speed over the first/last 5% and keep the middle of the stride linear.
function swingTravel(phase: number) {
  const u = clamp((phase - 0.155) / 0.69, 0, 1);
  const ramp = 0.05;
  if (u < ramp) return (u * u) / (2 * ramp * (1 - ramp));
  if (u > 1 - ramp) return 1 - ((1 - u) * (1 - u)) / (2 * ramp * (1 - ramp));
  return (u - ramp / 2) / (1 - ramp);
}

type Footwork = NonNullable<CharacterView['footwork']>;

class Plant {
  toe = new T.Vector3();
  from = new T.Vector3();
  goal = new T.Vector3();
  phase = 1;
  angle = 0;
  start = 0;
  duration = 0;
  landed = false;
  coarse = false;
  takeoff = 0;
  landing = new T.Vector3();
  displayed = new T.Vector3();
  ankle = new T.Quaternion();
  curl = new T.Quaternion();
  source = new T.Quaternion();
  sourceCurl = new T.Quaternion();
  returning = false;
  target = new T.Vector3();
  rotation = new T.Quaternion();
}

// One stance, not eight looping walks. Blend the stride vector continuously in
// the arena frame. A planted toe never inherits a yaw change or a new heading.
export class Guard {
  private boots = [new Plant(), new Plant()];
  private last = new T.Vector3();
  private ankle = new T.Vector3();
  private temp = new T.Vector3();
  private pole = new T.Vector3();
  private rotation = new T.Quaternion();
  private pitch = new T.Quaternion();
  private readonly unscale = new T.Matrix4();
  private readonly basis = new T.Matrix4();
  private readonly origin = new T.Vector3();
  private recorded = false;
  private exitStart = 0;
  private exit = 1;
  private support = 0;
  private recovery = 0;
  private rushLanding = -1;
  private thrustTakeoff = -1;
  private pushOff = [new T.Vector3(), new T.Vector3()];
  private pushPitch = [new T.Quaternion(), new T.Quaternion()];
  // Blend in actor space: the first rush tick already advances 67 cm.
  takeoff(side: number, ankle: T.Vector3, pitch: T.Quaternion) {
    if (this.thrustTakeoff < 0) return;
    const i = side < 0 ? 1 : 0;
    const hold = 1 - smoothstep(0, 0.095, this.thrustTakeoff);
    ankle.lerp(this.pushOff[i], hold);
    pitch.slerp(this.pushPitch[i], hold);
  }
  private braced = false;
  private closing = false;
  private stepIn = 0;
  private settle = 0;
  private saluting = true;
  private draw = 0;
  // With no target hint at rest, bow the helmet rather than guessing
  // which shoulder the player will appear over.
  engage = -1;
  private lowering = false;
  get plantedSword() {
    // The torso can still be unwinding the salute after an interrupted draw.
    // The blade has already left the ground and must follow the carried grip.
    return this.guarding && this.salute > 0 && !this.lowering;
  }
  get drawFreedom() {
    return this.lowering ? 1 - smoothstep(0, 1, this.transfer) : 0;
  }
  private eyes = 0;
  private sight = 0;
  private pivotYaw = 0;
  private pivotSign = 0;
  private elbow = new T.Vector3();
  private elbowGoal = new T.Vector3();
  get pullStart() {
    return this.pivotSign ? 0.38 : 0.32;
  }
  private shoulders = 0;
  private wind = 0;
  salute = 1;
  get planting() {
    return this.active || this.braced || this.exiting || this.recovery > 0 || this.rushLanding >= 0;
  }
  private get exiting() {
    return this.exit < 1;
  }
  get footFit() {
    return this.active || this.braced ? 0 : smoothstep(0.48, 1, this.exit);
  }
  private prevYaw = 0;
  private time = 0;
  private vx = 0;
  private vz = 0;
  private driftX = 0;
  private driftZ = 0;
  private rate = 0;
  private step = 0;
  private prior?: CharacterView['anim'];
  private transfer = 1;
  private cutRelease = false;
  private releaseWrist = new T.Vector3();
  private returning = false;
  private releaseRight = new T.Quaternion();
  private releaseLeft = new T.Quaternion();
  private compression = new T.Vector3();
  private waist = new T.Quaternion();
  private shoulderFrom = new T.Quaternion();
  private gazeFrom = new T.Quaternion();
  releaseShoulders(scene: T.Object3D, nodes: Record<string, T.Object3D>) {
    // A rush can be interrupted at full compression. Carry its shoulder
    // height too: the bend plane alone cannot compensate for a 20 cm rise.
    if (!this.cutRelease || this.transfer >= 1) return;
    const hold = 1 - smoothstep(0, 1, this.transfer);
    scene.position.lerp(this.compression, hold);
    scene.quaternion.slerp(this.waist, hold);
    nodes.spine_01.quaternion.slerp(this.shoulderFrom, hold);
    nodes.Head.quaternion.slerp(this.gazeFrom, hold);
    scene.updateMatrixWorld(true);
  }
  private elbowR = new T.Vector3();
  private elbowL = new T.Vector3();
  private pitchPoint = new T.Vector3();
  private lastSword = new T.Matrix4();
  private lastWrist = new T.Vector3();
  private lastLeft = new T.Vector3();
  private offGrip = new T.Vector3();
  private fireLeft = new T.Vector3();
  private fireRight = new T.Vector3();
  private fireBlade = new T.Matrix4();
  private fireTime = 1;
  private fireEntry = false;
  private switching = false;
  private dashGrip = false;
  private valid = false;
  private grip = new T.Vector3();
  private advance = 0;
  private offset = new T.Vector3();
  private edge = new T.Quaternion();
  private size = new T.Vector3();
  weight = 0;
  private swing = 0;
  private next = 0;
  private flight?: Footwork;
  private flightT = 0;
  broken = 0;
  private fractureAt = 0;
  fractureTime = -1;
  get kneelProgress() {
    return this.fractureTime / 2.5;
  }
  get cracked() {
    return this.fractureTime >= 0;
  }
  private kneel = 0;
  private rage = 0;
  private heading = 0;
  private pursuit = 0;
  private rushFoot = 0;
  launch = 0;
  private dip = 0;
  private gaze = 0;
  private side = 0;
  private lean = 0;
  agile = false;
  private bank = 0;
  private drive = 0;
  private glide = 0;
  private coil = 0;
  private reach = 0;
  ready = 0;
  intent = 0;
  drawBack = 0;
  private load = 0;
  active = false;
  guarding = false;
  breath = 0;
  turn = 0;
  lateral = 0;
  forward = 0;
  cloth = 0;

  // Render delta, also used to bridge repeated 60 Hz sword samples.
  frameDt = 0;
  private march?: March;
  private marching = false;
  get onMarch() {
    return this.marching;
  }
  update(v: CharacterView, dt: number, scale: number, time?: number, ground?: GroundSampler) {
    this.frameDt = dt;
    const master = v.boss === 'shogun';
    // VFX counts from the displayed flag flip, not from the ordinary
    // stagger clip. The hit tick can still carry the outgoing animation
    // while the new exposed window is already live.
    if (!master || !v.armourCracked) this.fractureTime = -1;
    else if (v.anim !== 'stagger' && !(v.exposed && this.fractureTime < FIXED_DT)) this.fractureTime = 2.5;
    else if (!this.cracked) {
      this.fractureAt = time ?? 0;
      this.fractureTime = 0;
    } else if (this.kneelProgress < 1) {
      this.fractureTime = Math.min(2.5, time === undefined ? this.fractureTime + dt : time - this.fractureAt);
    }
    this.kneel = smoothstep(0.16, 0.74, this.fractureTime) * (1 - smoothstep(1.83, 2.48, this.fractureTime));
    // Footwork is only published during a move. Remember the producer
    // across its landing, the subsequent tell and the return to guard.
    this.agile ||= master && (v.height !== 2 || v.footwork !== undefined);
    const speedXZ = Math.sqrt(v.vel.x * v.vel.x + v.vel.z * v.vel.z);
    const move = this.agile ? (v.footwork ?? (v.anim === 'dodge' ? 'sidestep' : undefined)) : undefined;
    const flight = move === 'dashTell' || move === 'engage' ? undefined : move;
    const wasDrawing = this.engage >= 0;
    if (move === 'engage' && master && v.height > 2) {
      // Interpolate inside the last tick only. A slow render or an actor
      // materialising halfway through the beat must use the published phase.
      const p = v.footworkT ?? 0;
      this.engage = clamp(Math.max(0, this.engage) + dt / 1.2, Math.max(0, p - FIXED_DT / 1.2), p);
      this.saluting = false;
      this.draw = smoothstep(0.25, 0.84, this.engage);
    } else this.engage = -1;
    const stance =
      !!move ||
      (this.agile && v.grounded && (v.anim === 'stagger' || (v.armourCracked && v.anim === 'alerted'))) ||
      (v.grounded && (v.anim === 'idle' || v.anim === 'walk' || (v.anim === 'run' && (this.agile || speedXZ < 5))));
    // The master can close over a metre during the chain tell. A static
    // brace here would pull the pelvis underground over a locked rear leg.
    if (v.anim === 'windup') {
      const carried = this.closing && this.prior === 'windup';
      const slash = v.telegraph === 'slash' && (speedXZ > 0.4 || carried);
      this.closing = master && (slash || !!this.flight || (this.agile && carried));
    } else if (master && v.height > 2 && v.anim === 'shadowStep') {
      // The portal changes the root in one tick, not the stance. Keep
      // the feet planted on both sides; the distance reset below re-seeds
      // the anchors on arrival instead of dragging them across the court.
      this.closing = true;
    } else if (v.anim === 'attack' || v.anim === 'recover') this.closing ||= !!this.flight;
    else this.closing = false;
    const active = stance || (this.closing && v.grounded);
    // A dormant spawn reports idle → fall → idle before first contact.
    // Don't spend the one-shot salute on that placement tick.
    const placing = !v.grounded && v.awareness === 'unaware' && v.anim === 'fall';
    const dashGrip = master && v.height > 2 && (move === 'dashTell' || move === 'dashIn');
    if ((v.anim !== 'idle' && !placing) || v.stance || dashGrip) this.saluting = false;
    // The two-metre master hands fast strides to the clip but keeps the guard.
    const guarding = stance || (master && v.grounded && v.anim === 'run');
    if (!this.saluting && this.engage < 0) this.draw = this.prior ? Math.min(1, this.draw + dt / 0.39) : 1;
    this.salute = 1 - smoothstep(0, 1, this.draw);
    if (master && v.height > 2) {
      if (this.saluting || this.engage >= 0) {
        this.eyes = 1 - smoothstep(0.02, 0.31, this.engage);
        this.shoulders = 1 - smoothstep(0.17, 0.56, this.engage);
        this.wind = smoothstep(0.16, 0.48, this.engage) * (1 - smoothstep(0.52, 0.94, this.engage));
      } else {
        this.eyes = damp(this.eyes, 0, 14, dt);
        this.shoulders = damp(this.shoulders, 0, 12, dt);
        this.wind = damp(this.wind, 0, 16, dt);
      }
    }
    const windup = v.anim === 'windup' && v.telegraph !== 'rush' && v.telegraph !== 'throw';
    const entering = v.anim !== this.prior;
    // A cast can start straight from the two-handed salute. Keep both
    // wrists attached as the sword vanishes and as it returns on landing.
    const fire = v.anim === 'levitate' && v.telegraph === 'fire';
    const landing = (v.anim === 'recover' || v.anim === 'fall') && (this.prior === 'levitate' || this.prior === 'cast');
    if (entering && ((fire && this.valid) || landing)) {
      this.fireEntry = fire;
      this.fireTime = 0;
      this.fireRight.copy(this.lastWrist);
      this.fireLeft.copy(this.lastLeft);
      if (fire) this.fireBlade.copy(this.lastSword);
    } else if (entering) this.fireTime = 1;
    else {
      // The phase-driven cast gathers both palms in just 0.30 s. Share
      // that whole rise with the grip transfer, starting at the displayed
      // wrists. Landing and the slower legacy lift keep their old timing.
      const duration = this.fireEntry && v.castPhase === 'rise' ? 0.3 : 0.22;
      this.fireTime = Math.min(1, this.fireTime + dt / duration);
    }
    this.switching =
      this.valid &&
      !this.saluting &&
      ((wasDrawing && this.engage < 0) ||
        (guarding && !this.guarding) ||
        (this.agile && this.guarding && !guarding && v.anim === 'attack') ||
        // A blocked dash can stay in guard without a slash or recovery.
        (this.dashGrip && guarding && !move) ||
        (entering &&
          (v.anim === 'windup' ||
            v.anim === 'recover' ||
            (v.anim === 'dodge' && !guarding) ||
            v.anim === 'shadowStep' ||
            v.anim === 'slam' ||
            v.anim === 'sweep')));
    if (this.switching) {
      this.lowering = wasDrawing || this.drawFreedom > 0.1;
      this.transfer = 0;
    } else if (this.transfer < 1) {
      const short = active && !(this.agile && v.anim === 'attack');
      const seconds = this.lowering
        ? 0.36
        : short
          ? 0.21
          : v.anim === 'recover'
            ? 0.32
            : v.anim === 'dodge'
              ? 0.31
              : 0.235;
      this.transfer = Math.min(1, this.transfer + dt / seconds);
    }
    const reset = !this.active || this.last.distanceToSquared(v.pos) > 2.25;
    const nearby = this.recorded && this.origin.distanceToSquared(v.pos) <= 2.25;
    const carry = dt > 0 && nearby;
    const returning = active && !this.active && carry;
    // The cut's step can continue after poise breaks. Leave the outgoing
    // wrist in place as the body catches up, until it reaches close guard.
    this.advance =
      master && carry && v.height > 2 && v.anim === 'stagger'
        ? Math.max(0, (v.pos.x - this.origin.x) * Math.sin(v.yaw) + (v.pos.z - this.origin.z) * Math.cos(v.yaw))
        : 0;
    // A single idle tick between attacks may never reach the renderer.
    // Begin from the last displayed boots on *any* grounded wind-up entry.
    const leaving = !active && this.prior !== 'windup' && v.anim === 'windup' && v.grounded && carry;
    // A catch-up tick can end a rush just before pause. Capture the last
    // displayed stride even at dt=0; only the landing clock needs elapsed time.
    const slicing = v.anim === 'sweep';
    const braking = master && v.height > 2 && (slicing || v.anim === 'recover') && !active && v.grounded && nearby;
    const touchdown = braking && this.prior === 'rush';
    if (!braking) this.rushLanding = -1;
    else if (touchdown) this.rushLanding = 0;
    else if (this.rushLanding >= 0) this.rushLanding += dt;
    const push = master && v.height > 2 && v.anim === 'rush' && this.prior === 'windup' && this.recorded;
    if (push) this.thrustTakeoff = 0;
    else if (v.anim !== 'rush' || this.thrustTakeoff >= 0.095) this.thrustTakeoff = -1;
    else if (this.thrustTakeoff >= 0) this.thrustTakeoff += dt;
    if (leaving || returning || touchdown) {
      // With both boots gathered, plant the slam's left heel first. The
      // right knee rises in the clip and cannot support the second step.
      const slam =
        leaving && v.telegraph === 'slam' && Math.max(this.boots[0].displayed.y, this.boots[1].displayed.y) < 0.048;
      this.support = !slam && this.boots[0].displayed.y < this.boots[1].displayed.y ? 0 : 1;
      for (let i = 0; i < 2; i++) {
        const b = this.boots[i];
        b.toe.copy(b.displayed);
        b.toe.y -= scale * 0.0176;
        b.source.copy(b.ankle);
        b.sourceCurl.copy(b.curl);
      }
    }
    // A grounded swing has no motor jump. Step out of guard one boot at
    // a time and keep the authored airborne flourish in the upper body only.
    if (leaving) {
      this.braced = windup && (v.telegraph === 'slam' || v.telegraph === 'sweep' || v.telegraph === 'slash');
      this.stepIn = 0;
    } else if (
      active ||
      !carry ||
      !v.grounded ||
      (v.anim !== 'windup' && v.anim !== 'slam' && v.anim !== 'sweep' && v.anim !== 'attack' && v.anim !== 'recover')
    )
      this.braced = false;
    else if (this.braced) this.stepIn = Math.min(1, this.stepIn + dt / 0.6);
    this.settle = v.anim === 'recover' ? v.animProgress : 0;
    if (leaving) {
      this.exitStart = v.animProgress;
      this.exit = 0;
    } else if (!active && this.exiting && v.anim === 'windup' && v.grounded && carry) {
      // Progress can already be nonzero at the first displayed windup.
      const clip = (v.animProgress - this.exitStart) / Math.max(0.001, 1 - this.exitStart);
      this.exit = Math.min(1, Math.max(this.exit + dt / 0.46, clip));
    } else this.exit = 1;
    // The attack finishes in a wide, sideways lunge. Get a foot under the
    // hips while the motor is still stationary, not after it starts walking.
    const gathered = this.recovery >= 0.92;
    this.recovery = !active && v.anim === 'recover' && v.grounded && v.animProgress > 0.24 ? v.animProgress : 0;
    this.dashGrip = dashGrip;
    this.prior = v.anim;
    this.active = active;
    this.guarding = guarding;
    // Release procedural torso offsets over the tell instead of standing
    // straight up when the weapon takes over. The eyes follow the target
    // first; the hips don't inherit the absolute look direction.
    if (this.agile) {
      this.ready = reset && !this.recorded ? 1 - this.salute : damp(this.ready, active ? 1 - this.salute : 0, 14, dt);
      // Poise breaks interrupt a world-space plant. Fold over that same
      // support rather than standing the master up into Hit_Knockback.
      const breaking = this.cracked && this.kneelProgress < 1;
      let recoil = v.anim === 'stagger' ? 1 - smoothstep(0.71, 1, breaking ? this.kneelProgress : v.animProgress) : 0;
      if (breaking) recoil *= smoothstep(0, 0.11, this.fractureTime);
      this.broken = damp(this.broken, recoil, 12, dt);
      // Lean over the fixed guard, not the strike. Never steer the hands,
      // feet or a combat tell with the rage timer.
      const fierce = master && v.height > 2 && (v.enragedT ?? 0) > 0 && guarding && !move && !recoil;
      this.rage = fierce ? damp(this.rage, 1, 14, dt) : 0;
      this.dip = damp(this.dip, move === 'dashTell' ? 1 : 0, 14, dt);
      this.intent = damp(this.intent, v.feint ? 1 : 0, 20, dt);
      this.gaze = damp(this.gaze, clamp(angleDiff(v.yaw, v.lookYaw ?? v.yaw), -0.9, 0.9), 25, dt);
      this.coil = damp(this.coil, v.stance === 'planted' ? 1 : 0, 15, dt);
    }
    const wasMarching = this.marching && !reset;
    // Straight, deliberate walks only; strafing, turns and combat footwork
    // still need the reactive guard's short steps and landing predictor.
    this.marching =
      master && v.anim === 'walk' && v.grounded && !move && !v.turnDir && (reset || !this.flight) &&
      speedXZ > 0.15 && speedXZ <= 2.1 && (reset || Math.abs(angleDiff(this.prevYaw, v.yaw)) < 0.01) &&
      v.vel.x * Math.sin(v.yaw) + v.vel.z * Math.cos(v.yaw) > 0.999 * speedXZ;
    if (!active) {
      this.flight = undefined;
      return;
    }
    if (reset || flight) this.pursuit = 0;
    if (reset) {
      this.vx = this.vz = this.driftX = this.driftZ = this.rate = this.step = this.turn = this.weight = this.cloth = 0;
      this.next = returning && !gathered ? 1 - this.support : 0;
    }
    const yaw = v.yaw,
      sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    const dx = reset ? 0 : v.pos.x - this.last.x,
      dz = reset ? 0 : v.pos.z - this.last.z;
    const airborne = flight ?? (reset ? undefined : this.flight);
    if (flight && flight !== this.flight) {
      this.flightT = 0;
      this.heading = 0;
      for (const b of this.boots) {
        b.from.copy(b.toe).sub(this.last).applyAxisAngle(up, -this.prevYaw).divideScalar(scale);
        if (reset) b.from.set(b === this.boots[0] ? 0.18 : -0.18, 0, 0.11);
      }
    }
    this.flight = flight;
    const delta = reset ? 0 : angleDiff(this.prevYaw, yaw);
    this.last.copy(v.pos);
    this.prevYaw = yaw;
    this.time += dt;
    this.breath = Math.sin(2.16 * this.time + 0.27 * Math.sin(1.14 * this.time));
    // The motor reports intent immediately; interpolated displacement measures
    // the actual support travel even when pushing into a wall or stopping.
    const t = dt > 0 ? 1 / dt : 0;
    // A flying displacement is not a stride velocity. Don't feed a
    // 20 m/s launch back into the landing predictor or its braking lean.
    this.vx = damp(this.vx, airborne ? 0 : dx * t * 0.7 + v.vel.x * 0.3, 19, dt);
    this.vz = damp(this.vz, airborne ? 0 : dz * t * 0.7 + v.vel.z * 0.3, 19, dt);
    this.rate = damp(this.rate, clamp(delta * t, -6, 6), 18, dt);
    this.driftX = damp(this.driftX, this.vx, 5.5, dt);
    this.driftZ = damp(this.driftZ, this.vz, 5.5, dt);
    this.turn = clamp(this.rate * 0.065, -0.32, 0.32);
    const speed = Math.hypot(this.vx, this.vz);
    this.lateral = clamp((this.vx * cos - this.vz * sin) / 3, -1, 1);
    this.forward = clamp((this.vz * cos + this.vx * sin) / 3, -1, 1);
    const ax = this.vx - this.driftX,
      az = this.vz - this.driftZ;
    this.lean = clamp((ax * sin + az * cos) * 0.045, -0.105, 0.105);
    this.load = clamp(Math.hypot(ax, az) * 0.019, 0, 0.05);
    this.cloth = damp(this.cloth, -this.turn * 0.86 + (ax * cos - az * sin) * 0.077 + 0.39 * this.wind, 8, dt);
    if (this.agile) {
      this.side = damp(this.side, this.lateral, 10, dt);
      this.drive = damp(this.drive, this.forward, 10, dt);
      if (!flight) this.bank = damp(this.bank, clamp((ax * cos - az * sin) * 0.115, -0.29, 0.29), 18, dt);
      this.glide = damp(this.glide, smoothstep(0, 4.2, speed), 13, dt);
      this.reach = damp(this.reach, smoothstep(3.2, 8.5, speed), 14, dt);
      this.drawBack = damp(this.drawBack, 0.48 * this.side + this.bank + 0.63 * this.turn, 10, dt);
    }
    if (airborne) {
      // Position is interpolated one sim tick behind the hints. Complete
      // the last airborne displacement before fixing a world-space sole;
      // even 1 tick at dash speed can otherwise drag the knee 33 cm.
      const duration = airborne === 'dashIn' ? 0.2 : airborne === 'hop' ? 0.3 : 0.25;
      if (flight) {
        const phase = v.footworkT ?? v.animProgress;
        // On a reversal the displayed root can still be finishing the
        // stalk. Prefer the motor, but a direct glide may report only
        // residual forward velocity. Wait for travel in the new step.
        if (!this.heading) {
          const lateral = v.vel.x * cos - v.vel.z * sin;
          const across = Math.abs(lateral) > speedXZ * 0.25 ? lateral : phase > 0 ? dx * cos - dz * sin : 0;
          if (Math.abs(across) > 0.0001) this.heading = Math.sign(across);
        }
        this.flightT = clamp(this.flightT + dt / duration, phase - FIXED_DT / duration, phase);
      } else {
        // Continue the displayed arc even if an attack cancels the hint
        // before its final sample. Don't drop both toes onto the floor.
        this.flightT = Math.min(1, this.flightT + dt / duration);
        if (this.flightT < 1) this.flight = airborne;
      }
      this.bound(v, airborne, flight ? Math.min(0.97, this.flightT) : this.flightT, scale, dt);
      return;
    }
    this.launch = damp(this.launch, 0, 23, dt);
    if (this.engage >= 0) {
      if (!wasDrawing) {
        this.pivotYaw = reset ? yaw : yaw - delta;
        this.pivotSign = 0;
      }
      // lookYaw already leads the motor. Remove the ordinary stride's
      // delayed head turn so the helmet cannot overtake a stopped target.
      const target = v.lookYaw ?? yaw;
      this.sight = clamp(angleDiff(yaw, target), -1.2, 1.2) - 0.77 * this.turn;
      this.pivot(v, scale, target, reset || !wasDrawing);
      return;
    }
    if (this.sight) this.sight = damp(this.sight, 0, 18, dt);
    if (this.marching) {
      const walk = this.march ??= new March();
      if (!wasMarching) walk.begin(v, scale, this.boots, reset, ground);
      walk.advance(v, scale, this.boots, wasMarching ? dx * sin + dz * cos : 0, ground);
      this.weight = 0.65 * walk.weight;
      this.swing = walk.lift;
      this.step = this.load = this.lean = 0;
      return;
    }
    if (wasMarching) {
      // Return to the guard's own swing clock, not a stale takeoff time.
      for (const b of this.boots) b.phase = 1;
    }
    this.step += Math.hypot(dx, dz) / scale + Math.abs(delta) * (this.agile && v.turnDir ? 0.36 : 0.22);
    const stride = clamp((speed / scale) * 0.216, 0.265, 0.465 + 0.115 * this.glide);
    const moving = speed > 0.14 || Math.abs(this.rate) > 0.22;
    // Anticipate a hard start even while the torso eases into the new
    // heading. Only the next takeoff samples this duration.
    const travel = Math.max(speed, Math.hypot(dx, dz) * t);
    // Touchdown rounds up to a display sample. Budget half a frame for
    // that quantisation so the supporting knee stays in reach at 15 Hz.
    if (this.agile && !reset && (this.pursuit || (!this.closing && travel > 5.25))) {
      this.chase(v, scale, dt, travel);
      return;
    }
    const duration = clamp(
      (0.94 * stride) / (travel / scale + 0.22 * Math.abs(this.rate) + 0.001) - dt * 0.5,
      this.agile ? 0.06 : 0.094,
      0.305,
    );
    this.swing = 0;
    // A short step at a dead stop brings the trailing foot under the weight.
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        side = i ? -1 : 1;
      // Slip the trailing boot through the *other* lane on a sidestep;
      // keep the two soles staggered in depth so the shins pass clear.
      const cross = Math.abs(this.side);
      const lateral =
        side *
        (0.151 +
          0.237 * this.salute -
          0.035 * Math.abs(this.lateral) +
          this.ready * (0.076 - 0.06 * this.glide - 0.088 * cross));
      const depth =
        0.116 +
        side *
          ((0.101 - 0.068 * Math.min(1, speed / 1.55)) * (1 - this.salute) +
            this.ready * (0.086 * cross + 0.059 * (1 - this.glide)));
      b.goal.set(
        v.pos.x + scale * (cos * lateral + sin * depth),
        v.pos.y,
        v.pos.z + scale * (cos * depth - sin * lateral),
      );
      if (reset) {
        b.returning = returning;
        if (!returning) b.toe.copy(b.goal);
        b.angle = yaw + side * (0.12 + 0.38 * this.salute);
        b.phase = 1;
      }
      if (b.phase === 1) {
        if (!b.returning) b.toe.y = v.pos.y;
        continue;
      }
      // Valley guards use the original absolute stride clock. Integrating
      // phase again changes which sample owns touchdown at high rates.
      let elapsed = this.time - b.takeoff;
      if (this.agile) elapsed = Math.max(elapsed, b.phase * b.duration + dt);
      if (this.agile && travel > 3) {
        // Shorten an in-flight step on acceleration. Never rewind it, even
        // when a full run begins before the first slow transfer lands.
        const other = this.boots[1 - i];
        const extension = other.toe.distanceTo(v.pos) / scale;
        const pace = 1 + 0.8 * smoothstep(0.25, 0.43, extension);
        elapsed = Math.max(elapsed, b.duration * (b.phase + (dt * travel * pace) / (0.56 * scale)));
      }
      // Roundoff at a sample boundary must not add a frame to support.
      const h = (b.phase = elapsed + 1e-8 >= b.duration ? 1 : elapsed / b.duration);
      // At six samples or fewer the first and last interior samples are
      // already off the floor. Use the whole arc rather than compressing
      // horizontal travel into its middle sample.
      const s = b.coarse ? h : swingTravel(h);
      const ahead = (1 - h) * b.duration + Math.min((0.38 + 0.103 * this.glide) * b.duration, 0.09);
      if (h < 0.845 || b.toe.y - v.pos.y > 0.046) {
        b.landing.copy(b.goal);
        b.landing.x += this.vx * ahead;
        b.landing.z += this.vz * ahead;
      }
      b.toe.lerpVectors(b.from, b.landing, s);
      b.angle = b.start + s * angleDiff(b.start, yaw + (i ? -0.12 : 0.12) + this.rate * 0.045);
      const lift = Math.sin(Math.PI * h);
      if (!b.returning) b.toe.y = v.pos.y;
      b.toe.y += scale * (0.081 + 0.028 * Math.min(1, speed / 3)) * lift;
      this.swing = (i ? 1 : -1) * lift;
      if (h === 1) {
        b.returning = false;
        this.next = 1 - i;
      }
    }
    // Advance the old swing first. Its landing sample can be the other
    // shoe's takeoff, but never spends any of the new swing's time.
    const pivot = this.boots[this.next];
    const support = this.boots[1 - this.next];
    if ((!reset || returning) && dt > 0 && pivot.phase === 1 && support.phase === 1) {
      const a = pivot.toe.distanceTo(pivot.goal) / scale,
        b = support.toe.distanceTo(support.goal) / scale;
      if (
        pivot.returning ||
        this.step > stride ||
        Math.max(a, b) > (moving ? 0.222 : 0.135) ||
        Math.abs(angleDiff(pivot.angle, yaw)) > 0.6 ||
        (moving && this.step > 0.047 && this.load > 0.01)
      ) {
        const lag = (pivot.toe.x - support.toe.x) * this.vx + (pivot.toe.z - support.toe.z) * this.vz;
        // With both soles low after a deep lunge, collect the overextended
        // leg first instead of keeping the hip over a distant rear boot.
        const collect = returning && !gathered && support.toe.y - v.pos.y < 0.05 && b > a + 0.18;
        if (collect || (!pivot.returning && (speed > 0.16 ? lag > 0.15 * speed * scale : b > a + 0.105)))
          this.next = 1 - this.next;
        const boot = this.boots[this.next];
        boot.from.copy(boot.toe);
        boot.landing.copy(boot.goal);
        boot.start = boot.angle;
        boot.phase = 0;
        boot.takeoff = this.time;
        // Re-entry can be a single idle sample before full travel resumes.
        // Limit the first step by leg length, even with no velocity yet.
        const seconds = boot.returning ? Math.min(0.135 * scale, duration) : duration;
        // Budget whole samples at takeoff so we don't try to cover almost
        // the entire stride in the middle sample of a three-frame step.
        // The chain's short, fast closing steps must land before the
        // supporting knee straightens, including at reduced display rates.
        boot.duration = this.closing
          ? Math.max(1, Math.round(0.067 / dt)) * dt
          : Math.ceil(Math.max(this.agile ? 0.06 : 0.13, seconds) / dt - 1e-8) * dt;
        boot.coarse = boot.duration <= 6 * dt;
        this.step = 0;
      }
    }
    this.weight = damp(this.weight, this.swing, 17, dt);
  }

  // A turn in place is two low arcs, not a walking cycle. Open the
  // outside foot, transfer weight, then collect the other. Never move
  // both toes together or chase a changing aim after the steel comes out.
  private pivot(v: CharacterView, scale: number, target: number, entering: boolean) {
    const p = this.engage;
    const arc = angleDiff(this.pivotYaw, target);
    if (!this.pivotSign && p < 0.18 && Math.abs(arc) > 0.03) this.pivotSign = Math.sign(arc);
    this.step = this.swing = this.weight = 0;
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        side = i ? -1 : 1;
      if (entering) {
        if (!this.recorded) {
          b.toe
            .set(side * 0.388, 0, 0.116)
            .multiplyScalar(scale)
            .applyAxisAngle(up, v.yaw)
            .add(v.pos);
          b.angle = v.yaw + side * 0.5;
        }
        b.from.copy(b.toe);
        b.start = b.angle;
        b.landed = false;
        b.phase = 1;
        b.returning = false;
      }
      if (!this.pivotSign) continue;
      const opens = side === this.pivotSign;
      const h = opens ? smoothstep(0, 0.17, p) : smoothstep(0.2, 0.37, p);
      if (!h || b.landed) continue;
      const width = 0.388 - 0.19 * smoothstep(0, 1.9, Math.abs(arc));
      b.goal
        .set(side * width, 0, 0.116)
        .multiplyScalar(scale)
        .applyAxisAngle(up, target)
        .add(v.pos);
      const lift = Math.sin(Math.PI * h);
      const sweep = 0.17 * scale * smoothstep(0.4, 2.8, Math.abs(arc)) * lift * (opens ? -1 : 1);
      b.toe.lerpVectors(b.from, b.goal, h);
      b.toe.x += sweep * Math.sin(this.pivotYaw);
      b.toe.z += sweep * Math.cos(this.pivotYaw);
      b.toe.y = v.pos.y + 0.027 * scale * lift;
      // Unwrap around the motor so a 180° turn never flips the heel.
      const sweepYaw = angleDiff(this.pivotYaw, v.yaw) + angleDiff(v.yaw, target);
      b.angle = b.start + h * (sweepYaw - side * 0.31);
      this.weight -= side * lift * 0.45;
      b.landed = h === 1;
    }
  }

  // Above stalking speed the swing phases overlap: one long passing stride
  // rather than a dozen tiny steps per second. Each touchdown is a world
  // point. On braking, finish the transfer before handing back to guard.
  private chase(v: CharacterView, scale: number, dt: number, speed: number) {
    const period = 0.18;
    const contact = Math.min(period, (0.54 * scale) / speed);
    if (!this.pursuit) {
      this.rushFoot = this.boots[0].toe.y > this.boots[1].toe.y ? 0 : 1;
      for (const b of this.boots) {
        b.from.copy(b.toe).sub(v.pos);
        b.returning = false;
        b.phase = 1;
      }
    }
    this.pursuit += dt;
    let low = 0;
    this.swing = 0;
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        s = i ? -1 : 1;
      const start = i === this.rushFoot ? 0.075 : 0.075 + period;
      const t = this.pursuit - start;
      const since = (t + 1e-8) % (2 * period);
      // Lock the support duration at impact. Braking must not turn an
      // already swinging foot back into a support mid-air.
      if (t >= -1e-8 && (since < b.duration || since < dt)) {
        if (since < dt) {
          b.duration = contact;
          b.toe
            .set(s * 0.128, 0, 0.116)
            .multiplyScalar(scale)
            .applyAxisAngle(up, v.yaw)
            .add(v.pos);
          b.toe.x += this.vx * contact * 0.49;
          b.toe.z += this.vz * contact * 0.49;
          b.angle = v.yaw + s * 0.11;
        }
        b.toe.y = v.pos.y;
        b.from.copy(b.toe).sub(v.pos);
        low++;
        continue;
      }
      const progress = t < 0 ? this.pursuit / start : (since - b.duration) / (period * 2 - b.duration);
      const lift = Math.sin(Math.PI * progress);
      b.goal
        .set(s * 0.128, 0, 0.116)
        .multiplyScalar(scale)
        .applyAxisAngle(up, v.yaw);
      b.goal.x += this.vx * contact * 0.49;
      b.goal.z += this.vz * contact * 0.49;
      b.toe.lerpVectors(b.from, b.goal, smoothstep(0, 1, progress)).add(v.pos);
      // Roll up over the sole as soon as support releases and clear the
      // ground until the world anchor has taken over on touchdown.
      b.toe.y += (0.023 + 0.2 * lift) * scale;
      this.swing -= s * lift;
    }
    this.weight = damp(this.weight, this.swing, 17, dt);
    if (speed >= 4.45 || !low) return;
    this.pursuit = this.step = 0;
    this.next = this.boots[0].toe.y > this.boots[1].toe.y ? 0 : 1;
    const boot = this.boots[this.next];
    boot.from.copy(boot.toe);
    boot.start = boot.angle;
    boot.phase = 0;
    boot.duration = 0.106;
    boot.coarse = boot.duration <= dt * 6;
    boot.takeoff = this.time;
    boot.source.copy(boot.ankle);
    boot.sourceCurl.copy(boot.curl);
    boot.returning = true;
  }

  // Airborne travel belongs to the motor. Leave the last displayed step,
  // pass the knees under the belt, then open the leading leg for impact.
  // End in the very same arena-space anchors the walking solver inherits.
  private bound(v: CharacterView, move: Footwork, p: number, scale: number, dt: number) {
    const arc = Math.sin(Math.PI * p);
    const tuck = Math.sin(Math.PI * smoothstep(0, 1, p));
    const side = move === 'sidestep' || move === 'hop' ? this.heading : 0;
    const drive = move === 'dashIn' ? 1 : move === 'backstep' ? -1 : 0;
    this.step = 0;
    this.swing = damp(this.swing, 0, 25, dt);
    this.launch = drive * arc;
    this.bank = damp(this.bank, side * 0.42 * arc, 26, dt);
    this.weight = damp(this.weight, -side * arc, 21, dt);
    this.drawBack = damp(this.drawBack, (0.72 * side - drive) * arc, 16, dt);
    this.cloth -= side * arc * dt * 2;
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i];
      const s = i ? -1 : 1;
      const lead = side ? s * side : -s;
      const pass = smoothstep(0, 0.56, p);
      const land = smoothstep(0.42, 1, p);
      b.toe.set(s * (0.2 - 0.36 * Math.abs(side) * arc + 0.044 * land), 0, 0.116 + s * (0.129 - drive * 0.49 * tuck));
      b.toe.lerp(b.from, 1 - pass);
      b.toe.y += arc * (0.29 + 0.072 * lead);
      b.toe.multiplyScalar(scale).applyAxisAngle(up, v.yaw).add(v.pos);
      b.angle = v.yaw + s * 0.18;
      b.phase = 1;
      b.returning = false;
    }
  }

  // The clip mixer cannot see a procedurally aimed weapon. Transfer the
  // last displayed grip and its blade offset together, never the tip alone.
  carry(hand: T.Object3D, sword: T.Object3D, contacts: Contacts, solved: boolean, lifting: boolean, twoHanded = false) {
    if (twoHanded) return;
    if (this.transfer >= 1) this.cutRelease = false;
    if (!this.guarding && this.prior !== 'recover' && !this.cutRelease) this.returning = false;
    const blade = sword.matrixWorld;
    if (this.switching && this.valid) {
      this.grip.copy(this.lastWrist);
      this.lastSword.decompose(this.offset, this.edge, this.size);
      this.edge.normalize();
      this.offset.sub(this.grip);
    }
    if (this.transfer < 1 && this.size.x) {
      if (this.advance) this.grip.z -= Math.min(this.advance, Math.max(0, this.grip.z - 0.29));
      // With the lower pommel the rising cut has farther to travel. Lead
      // with the grip instead of accelerating twice at mid-windup.
      const t = lifting ? 1 - (1 - this.transfer) ** 2 : smoothstep(0, 1, this.transfer);
      const wrist = this.ankle.setFromMatrixPosition(hand.matrixWorld);
      blade.decompose(this.temp, this.rotation, this.pole);
      this.temp.sub(wrist).lerp(this.offset, 1 - t);
      this.rotation.normalize().slerp(this.edge, 1 - t);
      this.pole.lerp(this.size, 1 - t);
      wrist.lerp(this.grip, 1 - t);
      if (this.cutRelease) this.releaseWrist.copy(wrist);
      // Guard has already saved the arm on the contact restore stack.
      if (solved && this.lowering) {
        const lower = hand.parent!;
        this.unscale.copy(lower.parent!.parent!.matrixWorld).invert();
        this.elbowGoal.setFromMatrixPosition(lower.matrixWorld).lerp(this.elbow, 1 - t);
        contacts.reachLocal(hand, wrist.applyMatrix4(this.unscale), this.elbowGoal.applyMatrix4(this.unscale));
      } else if (solved) contacts.reachJoint(hand, wrist);
      else contacts.solve(hand, wrist);
      this.temp.add(wrist.setFromMatrixPosition(hand.matrixWorld));
      blade.compose(this.temp, this.rotation, this.pole);
    }
  }
  fireHands(right: T.Object3D, left: T.Object3D, sword: T.Object3D, contacts: Contacts) {
    const t = smoothstep(0, 1, this.fireTime);
    if (t < 1) {
      // Reaching for a wrist refreshes its children, including the sword.
      if (!this.fireEntry) this.fireBlade.copy(sword.matrixWorld);
      contacts.reachJoint(left, this.temp.setFromMatrixPosition(left.matrixWorld).lerp(this.fireLeft, 1 - t));
      this.offset.setFromMatrixPosition(right.matrixWorld);
      contacts.reachJoint(right, this.temp.copy(this.offset).lerp(this.fireRight, 1 - t));
      sword.matrixWorld.copy(this.fireBlade);
      if (this.fireEntry) {
        sword.matrixWorld.scale(this.temp.setScalar(1 - t));
        this.offset.copy(this.fireRight);
      }
      sword.matrixWorld.setPosition(
        this.temp
          .setFromMatrixPosition(sword.matrixWorld)
          .sub(this.offset)
          .add(this.ankle.setFromMatrixPosition(right.matrixWorld)),
      );
    }
    // The off-hand slides off the pommel on draw and returns from its
    // counterbalance on recovery. Share the sword hand's transfer clock.
    if (this.switching) this.offGrip.copy(this.lastLeft);
    if (
      this.transfer < 1 &&
      ((this.agile && (this.guarding || this.prior === 'attack')) ||
        (!this.guarding && (this.salute > 0 || this.prior === 'windup' || this.prior === 'recover')))
    ) {
      this.lastLeft.setFromMatrixPosition(left.matrixWorld).lerp(this.offGrip, 1 - smoothstep(0, 1, this.transfer));
      contacts.reachJoint(left, this.lastLeft);
    }
    // While drawn, rememberSword owns the previous displayed grip. Don't
    // overwrite it with the incoming clip before carry has consumed it.
    if (!this.valid || t < 1) this.lastWrist.setFromMatrixPosition(right.matrixWorld);
  }
  // Don't stamp the ceremonial planted point over a returning dash.
  get bladeSalute() {
    return this.cutRelease ? this.salute * smoothstep(0, 1, this.transfer) : this.salute;
  }
  // The temple cut transfers the whole hilt, not two independent arms.
  startCut(point: T.Vector3, rotation: T.Quaternion, right: T.Vector3, left: T.Vector3) {
    if (!this.valid) return false;
    this.lastSword.decompose(point, rotation, this.temp);
    rotation.normalize();
    right.copy(this.lastWrist);
    left.copy(this.lastLeft);
    return true;
  }
  endCutFrame(right: T.Object3D, sword: T.Matrix4) {
    this.valid = true;
    this.transfer = 1;
    this.cutRelease = this.returning = true;
    this.lastSword.copy(sword);
    this.lastWrist.setFromMatrixPosition(right.matrixWorld);
  }
  sheathe() {
    this.valid = false;
    this.transfer = 1;
  }
  // fitReach compresses each joint independently. On the way back from a
  // two-handed cut, fit the actual arm to the blended target instead. Work
  // above the nonuniform scale of the armour, just as for the cut itself.
  private releaseHand(
    hand: T.Object3D,
    goal: T.Vector3,
    from: T.Quaternion,
    elbow: T.Vector3,
    t: number,
    contacts: Contacts,
  ) {
    const lower = hand.parent!,
      upper = lower.parent!;
    this.basis.copy(upper.parent!.matrixWorld).invert();
    this.ankle
      .setFromMatrixPosition(hand.matrixWorld)
      .lerp(goal, 1 - t)
      .applyMatrix4(this.basis);
    // The new wrist alone does not determine the bend plane. Blend the
    // displayed elbow into the incoming pole in the same shoulder space.
    this.pole
      .copy(lower.position)
      .applyMatrix4(upper.matrix)
      .lerp(this.pitchPoint.copy(elbow).applyMatrix4(this.basis), 1 - t);
    contacts.reachLocal(hand, this.ankle, this.pole);
    // Interpolate in the avatar frame, not between unrelated forearm-local
    // rotations. The elbow is free to bend without rolling the gauntlet.
    this.basis.multiplyMatrices(this.unscale, lower.matrixWorld);
    this.rotation.setFromRotationMatrix(this.basis).normalize();
    this.pitch
      .multiplyQuaternions(this.rotation, hand.quaternion)
      .normalize()
      .slerp(from, 1 - t);
    hand.quaternion.multiplyQuaternions(this.rotation.invert(), this.pitch);
    hand.updateMatrixWorld(true);
  }
  releaseHands(scene: T.Object3D, right: T.Object3D, left: T.Object3D, sword: T.Object3D, contacts: Contacts) {
    if (!this.returning) return;
    const t = this.cutRelease ? smoothstep(0, 1, this.transfer) : 1;
    this.unscale.copy(scene.matrixWorld).invert().premultiply(this.basis.makeRotationFromQuaternion(scene.quaternion));
    this.lastSword.copy(sword.matrixWorld);
    this.temp
      .setFromMatrixPosition(right.matrixWorld)
      .sub(this.releaseWrist)
      .multiplyScalar(1 - t);
    this.releaseHand(right, this.releaseWrist, this.releaseRight, this.elbowR, t, contacts);
    this.releaseHand(left, this.lastLeft, this.releaseLeft, this.elbowL, t, contacts);
    // Arm updates refresh the sword child. Preserve the carried blade.
    sword.matrixWorld.copy(this.lastSword).setPosition(this.ankle.setFromMatrixPosition(this.lastSword).sub(this.temp));
  }
  rememberSword(hand: T.Object3D, sword: T.Object3D) {
    if (this.engage >= 0) this.elbow.setFromMatrixPosition(hand.parent!.matrixWorld);
    // A blade still fully stowed has no rotation to decompose.
    this.valid =
      sword.matrixWorld.elements[0] !== 0 || sword.matrixWorld.elements[1] !== 0 || sword.matrixWorld.elements[2] !== 0;
    this.lastSword.copy(sword.matrixWorld);
    this.lastWrist.setFromMatrixPosition(hand.matrixWorld);
    if (this.returning) {
      if (this.switching && this.size.x) {
        sword.matrixWorld.compose(this.temp.copy(this.grip).add(this.offset), this.edge, this.size);
        this.lastSword.copy(sword.matrixWorld);
      }
      return;
    }
    // At the boundary keep the exact post-fit grip and blade, even when
    // the new clip's shoulder can't reach the outgoing wrist in one tick.
    if (this.switching && !this.lowering && this.size.x) {
      hand.matrixWorld.setPosition(this.grip);
      sword.matrixWorld.compose(this.temp.copy(this.grip).add(this.offset), this.edge, this.size);
      this.lastSword.copy(sword.matrixWorld);
      this.lastWrist.copy(this.grip);
    }
  }

  // Work before the leg solve, so weight and breathing cannot move a plant.
  body(scene: T.Object3D, nodes: Record<string, T.Object3D>, scale: number) {
    const sway = Math.sin(1.52 * this.time + 0.42);
    const ready = this.ready;
    // Keep the chest behind the eyes on entry. Once fighting, let it
    // share the ordinary damped look direction with the helmet again.
    const pivot = this.engage >= 0 ? 0 : this.gaze;
    const brace = this.coil + this.intent + 2.6 * this.dip;
    // Loose pelvis, level eyes. Load the outside knee into the turn;
    // the rib cage counter-rotates so the blade still threatens centre.
    if (this.agile) {
      scene.position.x += scale * ready * (0.034 * this.weight + 0.064 * this.side + 0.108 * this.bank);
      scene.position.z += scale * ready * (0.042 * this.drive + 0.067 * this.intent);
      scene.position.y -=
        scale * ready * (0.088 + 0.038 * this.glide + 0.031 * brace + 0.14 * this.broken + 0.304 * this.kneel);
    }
    scene.position.x += scale * (0.036 * this.weight + 0.011 * sway - 0.024 * this.lateral);
    scene.position.z += scale * (0.033 * this.forward + (this.marching ? 0 : 0.025 * this.breath));
    scene.position.y +=
      scale *
      (-0.024 +
        (this.marching ? -0.025 * (1 - this.swing) : 0.012 * this.breath) -
        0.036 * Math.abs(this.lateral) -
        0.072 * Math.abs(this.forward) -
        // Load the supporting knee on a planted pivot, even at zero speed.
        0.132 * Math.abs(this.turn) +
        0.017 * Math.abs(this.swing) -
        this.load);
    scene.rotation.y = -this.turn * 0.81 + 0.057 * this.weight + ready * (0.31 * this.side + 0.12 * this.weight);
    // Let the advancing hip reach the long step. Counter-rotate below
    // the cuirass so the shoulder plates do not swing with the knees.
    const twist = this.marching ? this.march!.twist : 0;
    scene.rotation.y += twist;
    if (this.shoulders || this.wind) scene.rotation.y += 0.04 * this.shoulders + 0.16 * this.wind;
    scene.updateMatrixWorld(true);
    this.lead(
      nodes.spine_01,
      this.turn * 0.98 - twist -
        0.093 * this.weight +
        0.021 * sway +
        0.23 * pivot +
        0.05 * this.shoulders +
        0.29 * this.wind +
        ready * (0.23 - 0.39 * this.side - 0.205 * this.weight),
    );
    // Incline slightly over the lower pommel without lowering his pelvis.
    const bow = this.agile ? (this.salute * (scale - 0.975)) / 3 : 0;
    const pitch =
      ready *
        (0.137 + 0.17 * this.reach + 0.113 * this.intent + 0.22 * this.dip + 0.32 * this.launch + 0.19 * this.rage) +
      bow;
    nodes.spine_01.rotateX(
      0.05 * this.forward + this.lean + (this.agile ? 0.033 : 0.019) * this.breath + pitch + 0.52 * this.broken,
    );
    nodes.spine_01.rotateZ(0.043 * this.lateral - 0.019 * this.weight - ready * (0.128 * this.side + 0.52 * this.bank));
    nodes.spine_01.updateMatrixWorld(true);
    this.lead(
      nodes.Head,
      this.turn * 0.6 +
        0.038 * this.weight -
        0.014 * sway +
        0.62 * pivot -
        0.052 * this.shoulders -
        0.45 * this.wind +
        this.sight -
        ready * (0.23 - 0.08 * this.side - 0.085 * this.weight),
    );
    if (this.agile) nodes.Head.rotateX(-0.079 - 0.89 * pitch - 0.023 * this.breath + 0.18 * this.eyes);
    nodes.Head.updateMatrixWorld(true);
  }
  private lead(joint: T.Object3D, angle: number) {
    const axis = this.temp.copy(up).applyQuaternion(joint.parent!.getWorldQuaternion(this.rotation).invert());
    joint.quaternion.premultiply(this.pitch.setFromAxisAngle(axis, angle));
  }

  private blendFoot(b: Plant, ball: T.Object3D, contacts: Contacts, yaw: number, hold: number) {
    b.rotation.slerp(this.rotation.setFromAxisAngle(up, -yaw).multiply(b.source), hold);
    contacts.blendToe(ball, b.sourceCurl, hold);
  }

  // Sample after reach fitting, not from the mixer or the planned landing.
  // Strip the armour's anisotropic scale before recording ankle orientation.
  remember(v: CharacterView, scene: T.Object3D, nodes: Record<string, T.Object3D>, yaw: number) {
    if (v.boss === 'shogun') {
      // fitReach compresses wrists near the cylinder rim. The outgoing
      // position was already fitted: release that second compression as
      // the elbow comes back into reach, then store the displayed wrist.
      const left = nodes.hand_l.matrixWorld;
      if (this.cutRelease && this.transfer === 1) {
        this.compression.copy(scene.position);
        this.waist.copy(scene.quaternion);
        this.shoulderFrom.copy(nodes.spine_01.quaternion);
        this.gazeFrom.copy(nodes.Head.quaternion);
        this.elbowR.setFromMatrixPosition(nodes.lowerarm_r.matrixWorld);
        this.elbowL.setFromMatrixPosition(nodes.lowerarm_l.matrixWorld);
        this.unscale
          .copy(scene.matrixWorld)
          .invert()
          .premultiply(this.basis.makeRotationFromQuaternion(scene.quaternion));
        this.releaseRight
          .setFromRotationMatrix(this.basis.multiplyMatrices(this.unscale, nodes.hand_r.matrixWorld))
          .normalize();
        this.releaseLeft.setFromRotationMatrix(this.basis.multiplyMatrices(this.unscale, left)).normalize();
      }
      if (
        !this.returning &&
        (v.anim === 'recover' || (this.agile && (v.anim === 'attack' || this.guarding))) &&
        this.transfer < 1
      ) {
        this.lastLeft.lerp(this.temp.setFromMatrixPosition(left), smoothstep(0, 1, this.transfer));
        left.setPosition(this.lastLeft);
      } else this.lastLeft.setFromMatrixPosition(left);
    }
    this.recorded = v.grounded && v.anim !== 'dead';
    if (!this.recorded) return;
    this.origin.copy(v.pos);
    this.unscale.copy(scene.matrixWorld).invert();
    this.pitch.setFromAxisAngle(up, yaw).multiply(scene.quaternion);
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        ball = i ? nodes.ball_r : nodes.ball_l;
      b.displayed.setFromMatrixPosition(ball.matrixWorld).applyAxisAngle(up, yaw).add(v.pos);
      if (v.telegraph === 'rush' && v.anim === 'windup') {
        this.pushOff[i].setFromMatrixPosition(ball.parent!.matrixWorld);
        ball.parent!.getWorldQuaternion(this.pushPitch[i]);
      }
      if (v.anim === 'rush' && v.height > 2) {
        // Reconstruct the airborne toe before fitReach: both the ankle and
        // toe get their own radius constraint again after the landing solve.
        const foot = ball.parent!,
          calf = foot.parent!;
        b.from
          .copy(ball.position)
          .applyMatrix4(foot.matrix)
          .applyMatrix4(calf.matrix)
          .applyMatrix4(calf.parent!.matrixWorld);
      }
      this.basis.multiplyMatrices(this.unscale, ball.parent!.matrixWorld).decompose(this.temp, b.ankle, this.pole);
      b.ankle.premultiply(this.pitch).normalize();
      b.curl.copy(ball.quaternion);
    }
  }

  plant(v: CharacterView, scene: T.Object3D, nodes: Record<string, T.Object3D>, scale: number, contacts: Contacts) {
    // The Shogun is slimmed in XZ. Solve in the unscaled skeleton and undo
    // that compression on the goal, not by stretching a bone after the solve.
    const sx = scene.scale.x / scale,
      sz = scene.scale.z / scale,
      twist = scene.rotation.y;
    scene.scale.setScalar(scale);
    scene.updateMatrixWorld(true);
    let lower = 0;
    // Leave room for a missed tick at 30 Hz: the cracked master's
    // accelerated chained recovery can be over in just 0.25 seconds.
    const landing = this.rushLanding >= 0;
    const slicing = v.anim === 'sweep';
    const gatherBy = v.armourCracked ? 0.2 : 0.26;
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        foot = i ? nodes.foot_r : nodes.foot_l,
        ball = i ? nodes.ball_r : nodes.ball_l;
      const target = b.target;
      // Keep the airborne sample on entry. Set the leading heel down
      // by contact. A wall can also stop him *before* takeoff; roll that
      // nearly grounded boot into its stance instead of sliding it.
      const shortStep = landing && i === 1 && b.from.y < 0.07 && b.from.z < 0.14 * scale;
      const plantBy = slicing ? (shortStep ? 0.11 : 4 * FIXED_DT) : 0.15;
      const hold = landing ? 1 - smoothstep(0, i ? plantBy : gatherBy, this.rushLanding) : 0;
      if (this.braced) {
        // Gather in the reverse order. Use the same final stance as a
        // recovery sampled without its preceding telegraph.
        const step = i === this.support ? smoothstep(0.46, 1, this.stepIn) : smoothstep(0, 0.46, this.stepIn);
        const gather = i ? smoothstep(0.24, 0.54, this.settle) : smoothstep(0.54, 0.92, this.settle);
        target.set(i ? -0.237 : 0.237, 0.0176, i ? 0.354 : -0.052).multiplyScalar(scale);
        b.angle = v.yaw + (i ? -0.12 : 0.12);
        target.lerp(
          this.temp
            .copy(b.toe)
            .sub(v.pos)
            .applyAxisAngle(up, -v.yaw)
            .addScaledVector(up, 0.0176 * scale),
          1 - step,
        );
        target.lerp(this.temp.set(i ? -0.151 : 0.151, 0.0176, i ? 0.28 : 0.085).multiplyScalar(scale), gather);
        target.y += 0.084 * scale * (Math.sin(Math.PI * step) + Math.sin(Math.PI * gather));
      } else if (this.recovery || landing) {
        // Set down the leading right boot before gathering the trailing
        // left. Keep the split stance until the next actual step.
        target.set(i ? -0.151 : 0.151, 0.0176, i ? 0.28 : 0.085).multiplyScalar(scale);
        b.angle = v.yaw + (i ? -0.12 : 0.12);
        if (hold) {
          target.lerp(b.from, hold);
          if (shortStep) target.y += 0.032 * Math.sin(Math.PI * hold);
        }
      } else {
        target.set(b.toe.x - v.pos.x, b.toe.y - v.pos.y + scale * 0.0176, b.toe.z - v.pos.z).applyAxisAngle(up, -v.yaw);
      }
      if (this.kneel && !i) {
        target.lerp(this.temp.set(0.201, 0.0176, -0.487).multiplyScalar(scale), this.kneel);
        target.y += 0.093 * scale * Math.sin(Math.PI * this.kneel);
      }
      target.sub(scene.position).applyAxisAngle(up, -twist);
      target.x /= sx;
      target.z /= sz;
      target.applyAxisAngle(up, twist).add(scene.position);
      const bend = clamp(angleDiff(v.yaw, b.angle), -1.28, 1.28);
      // Keep the heel roll shallow: a steep pitch drives the skinned
      // forefoot through the floor even with a stationary ball joint.
      const roll = this.marching
        ? this.march!.roll(i)
        : 0.075 * smoothstep(0.15, 0.48, -target.z / scale) + (i ? 0 : 0.79 * this.kneel);
      if (this.braced) {
        const step = i === this.support ? smoothstep(0.46, 1, this.stepIn) : smoothstep(0, 0.46, this.stepIn);
        b.rotation.setFromAxisAngle(up, bend).multiply(this.pitch.setFromAxisAngle(right, 2.106));
        this.blendFoot(b, ball, contacts, v.yaw, 1 - step);
      } else if (this.exiting) {
        // The free shoe arrives first; only then release the supporting boot.
        const phase = i === this.support ? smoothstep(0.46, 1, this.exit) : smoothstep(0, 0.46, this.exit);
        target.lerp(this.temp.setFromMatrixPosition(ball.matrixWorld), phase);
        target.y += 0.085 * scale * Math.sin(Math.PI * phase);
        foot.getWorldQuaternion(b.rotation);
        this.blendFoot(b, ball, contacts, v.yaw, 1 - phase);
      } else {
        b.rotation.setFromAxisAngle(up, bend).multiply(this.pitch.setFromAxisAngle(right, 2.106 + roll));
        if (landing) this.blendFoot(b, ball, contacts, v.yaw, hold);
        else if (this.recovery) {
          const phase = i ? smoothstep(0.24, 0.54, this.recovery) : smoothstep(0.54, 0.92, this.recovery);
          target.lerp(this.temp.setFromMatrixPosition(ball.matrixWorld), 1 - phase);
          // Seat the armoured sole out of the clip's 20 mm brace margin
          // while the other foot steps. Fade the offset out with the clip.
          target.y -= 0.016 * (1 - phase) * smoothstep(0.24, 0.31, this.recovery);
          target.y += 0.081 * scale * Math.sin(Math.PI * phase);
          b.rotation.slerp(foot.getWorldQuaternion(this.rotation), 1 - phase);
        } else if (b.returning)
          this.blendFoot(b, ball, contacts, v.yaw, b.phase === 1 ? 1 : 1 - smoothstep(0, 1, b.phase));
      }
      const k = this.temp.setFromMatrixColumn(foot.matrixWorld, 1).length();
      target.sub(this.temp.copy(ball.position).multiplyScalar(k).applyQuaternion(b.rotation));
      // Bend into a long plant instead of pulling the displayed shoe up to
      // the new clip's pelvis. Both legs share the same vertical adjustment.
      const calf = foot.parent!;
      const hip = this.temp.setFromMatrixPosition(calf.parent!.matrixWorld);
      const knee = this.pole.setFromMatrixPosition(calf.matrixWorld);
      const reach = hip.distanceTo(knee) + knee.distanceTo(this.ankle.setFromMatrixPosition(foot.matrixWorld)) - 0.001;
      hip.sub(target);
      lower = Math.max(lower, hip.y - Math.sqrt(Math.max(0, reach * reach - hip.x * hip.x - hip.z * hip.z)));
    }
    if (lower > 0) {
      scene.position.y -= Math.min(lower, (this.braced ? 0.78 : 0.28) * scale);
      scene.updateMatrixWorld(true);
    }
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i];
      const bend = clamp(angleDiff(v.yaw, b.angle), -1.28, 1.28);
      this.pole.set((i ? -0.34 : 0.34) + 0.5 * bend, i ? 0 : -0.9 * this.kneel, 1);
      const foot = i ? nodes.foot_r : nodes.foot_l;
      if (landing) {
        this.pole.lerp(this.temp.set(i ? -0.2 : 0.2, 0, 1), 1 - smoothstep(0, gatherBy, this.rushLanding));
      } else if (!this.braced && (this.exiting || this.recovery)) {
        const calf = foot.parent!;
        const authored = this.temp
          .setFromMatrixPosition(calf.matrixWorld)
          .sub(this.ankle.setFromMatrixPosition(calf.parent!.matrixWorld));
        this.pole.lerp(
          authored.normalize(),
          this.recovery ? 1 - smoothstep(0.24, 0.92, this.recovery) : smoothstep(0, 1, this.exit),
        );
      }
      contacts.solve(foot, b.target, true, this.pole, b.rotation);
    }
    scene.scale.set(scale * sx, scale, scale * sz);
    scene.updateMatrixWorld(true);
  }
}
