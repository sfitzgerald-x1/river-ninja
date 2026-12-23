import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';

const up = new T.Vector3(0, 1, 0),
  roll = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), 2.106);
class Boot {
  world = new T.Vector3();
  contact = new T.Vector3();
  from = new T.Vector3();
  goal = new T.Vector3();
  normal = new T.Vector3(0, 1, 0);
  ankle = new T.Vector3();
  rotation = new T.Quaternion();
  lift = 0;
  height = 0;
  sampleX = Infinity;
  sampleZ = Infinity;
  angle = 0;
  phase = 1;
  swinging = false;
  release = 0;
}

// A 17 m/s ram has an aerial interval. A walk cycle retimed to that
// speed still skates: advance by distance travelled and hold each contact
// in world space, even on the curved part of the charge.
export class KingStep {
  // The Berserker uses the King's bounding footfall but has shorter shins,
  // a narrower base and his own double-cleaver torso performance.
  constructor(private readonly light = false) {}
  private boots = [new Boot(), new Boot()];
  private origin = new T.Vector3();
  private target = new T.Vector3();
  private pole = new T.Vector3();
  private offset = new T.Vector3();
  private q = new T.Quaternion();
  private tilt = new T.Quaternion();
  readonly normal = new T.Vector3(0, 1, 0);
  private ready = false;
  private index = 0;
  private running = false;
  private beat = 0;
  private turn = 0;
  private heading = 0;
  private pivot = 0;
  private support = new T.Vector3();
  private weight = 0;
  private entry = 0;
  swing = 0;
  drive = 0;
  private clock = 0;
  private released = false;
  private simTime?: number;
  private windup = false;
  private exitAge = 0;
  private low = new T.Vector3();
  private back = new T.Quaternion();
  private neck = new T.Quaternion();
  exitWeight = 0;
  lastWind = 0;

  // Capture before restoring the torso. Even the death clip starts from the
  // unposed skeleton, and the render delta keeps ticking during hit-stop.
  beforePose(v: CharacterView, r: Rig, dt: number, time?: number) {
    const elapsed = time === undefined || this.simTime === undefined ? dt : time - this.simTime;
    this.simTime = time;
    const preparing = v.anim === 'windup' && v.telegraph === 'rush';
    if (preparing || v.anim === 'rush' || elapsed < 0 || this.released) {
      this.exitWeight = 0;
    } else if (this.windup || this.exitWeight) {
      if (this.windup) {
        this.low.copy(r.scene.position);
        this.back.copy(r.parts.chest.parent!.quaternion);
        this.neck.copy(r.parts.hood.parent!.quaternion);
        this.exitAge = 0;
      }
      this.exitAge += elapsed;
      // A constant rate also bounds the longer rise into the death clip.
      this.exitWeight = Math.max(0, 1 - this.exitAge / 0.115);
    }
    if (preparing) this.lastWind = v.animProgress;
    this.windup = preparing;
  }

  softenExit(r: Rig) {
    if (!this.exitWeight) return;
    r.scene.position.lerp(this.low, this.exitWeight);
    r.parts.chest.parent!.quaternion.slerp(this.back, this.exitWeight);
    r.parts.hood.parent!.quaternion.slerp(this.neck, this.exitWeight);
    r.scene.updateMatrixWorld(true);
  }

  releaseFootLocks() {
    this.released = true;
  }

  // Store the hip centre in offset. Both stance and swing use the same
  // reach, but the former preserves horizontal contact, the latter lift.
  private legReach(ankle: T.Object3D) {
    const shin = ankle.parent!;
    this.offset.setFromMatrixPosition(shin.parent!.matrixWorld);
    this.pole.setFromMatrixPosition(shin.matrixWorld);
    return (
      this.pole.distanceTo(this.offset) +
      this.pole.distanceTo(this.target.setFromMatrixPosition(ankle.matrixWorld)) -
      0.002
    );
  }

  update(v: CharacterView, r: Rig, contacts: Contacts, dt: number, tall = 0) {
    const { anim: a, animProgress: p, pos } = v;
    this.clock += dt;
    // The King sets the rear boot first and loads the front knee while
    // still tracking. Release the extra crouch into the overhead clash.
    const ram = !this.light && a === 'windup' && v.telegraph === 'rush';
    const brace = ram ? smoothstep(0, 0.38, p) * (1 - smoothstep(0.65, 1, p)) : 0;
    const charge = a === 'rush' ? 1 : v.telegraph === 'rush' ? smoothstep(0, ram ? 0.27 : 0.86, p) : 0;
    const stagger = a === 'stagger' ? Math.sin(v.animTime * 18) * Math.exp(-1.7 * v.animTime) : 0;
    const load = a === 'recover' ? 1 - smoothstep(0, 0.52, p) : v.telegraph === 'slam' ? smoothstep(0.14, 0.91, p) : 0;
    const hack = a === 'attack' ? Math.sin(p * Math.PI) * (v.comboIndex === 1 ? 1 : -1) : 0;
    const travel = Math.hypot(pos.x - this.origin.x, pos.z - this.origin.z);
    const wake = this.released;
    this.released = false;
    const reset = wake || !this.ready || travel > 1.5;
    // Both the original walk-only pursuit and the faster run publish
    // ground velocity. A flurry step or pivot creep isn't a running stride.
    const rush = a === 'rush';
    const speed = Math.hypot(v.vel.x, v.vel.z);
    // A 0.45 m/s creep and the brake between charges both publish walk.
    // Lead a signalled turn with the shoulders, never with a root offset.
    const walking = a === 'walk';
    const idle = a === 'idle' && speed < 0.5;
    if (!v.grounded || (!idle && !walking)) this.pivot = 0;
    else if (dt > 0) {
      const pivot =
        v.lookYaw != null
          ? angleDiff(v.yaw, v.lookYaw)
          : idle && !reset
            ? angleDiff(this.heading, v.yaw) / (dt * 12)
            : 0;
      this.pivot += clamp(clamp(pivot, -1, 1) - this.pivot, -dt * 18, dt * 18);
    }
    this.heading = v.yaw;
    const moving = v.grounded && (a === 'walk' || a === 'run' || a === 'sprint') && speed >= 0.5;
    const stride = moving || rush;
    const run = rush ? 1 : smoothstep(1.35, 3.15, speed);
    const bearing = moving ? Math.atan2(v.vel.x, v.vel.z) : v.yaw;
    // An engaged King now turns his motor onto the pursuit and pivots
    // before a tell. Never add a second root turn while tracking a target:
    // it would have to disappear the instant the damage wedge locks.
    // Unopposed travel can still bank freely into a crossing step.
    const target = v.targetId == null && v.lookYaw == null ? angleDiff(v.yaw, bearing) : 0;
    if (reset || (a !== 'idle' && !moving)) this.turn = target;
    else this.turn += clamp(angleDiff(this.turn, target), -dt * 13, dt * 13);
    const yaw = (r.yaw = v.yaw + this.turn);
    // Fade out tracking directly behind him; crossing ±π must not whip
    // the head from one shoulder to the other.
    const aim = angleDiff(yaw, v.yaw);
    const twist = clamp(aim, -1.6, 1.6) * (1 - smoothstep(2.1, Math.PI, Math.abs(aim)));
    const cross = Math.abs(Math.sin(twist));
    this.ready = v.grounded;
    this.origin.copy(pos);
    // One beat per footfall. Longer bounds, not faster playback, once
    // the foot can no longer stay down for the entire opposing swing.
    const stepLength = rush ? (this.light ? 2.9 : 3.4) : Math.max(0.49 + 0.225 * speed, speed / 4.1);
    const stance = Math.min(1, (this.light ? 1.02 : 1.52) / stepLength);
    const starting = stride && (!this.running || reset);
    if (starting) {
      // For a lateral start, push off the boot already in front. The
      // trailing leg would reach full extension before its first release.
      const rightLeads = !reset && Math.sin(target) < -0.35;
      // A far-away rest invalidates world anchors, not the stride phase.
      if (!wake || !this.running) this.beat = rush ? 0.18 : rightLeads ? 1.36 : 0.36;
      this.entry = reset ? 1 : 0;
    }
    if (stride) this.entry = Math.min(1, this.entry + dt / (rush ? 0.095 : 0.145));
    if (stride && !reset) this.beat = (this.beat + travel / stepLength) % 2;
    this.weight = reset ? +stride : clamp(this.weight + (stride ? 1 : -1) * dt * 6, 0, 1);
    if (stride) this.drive = (0.32 + 0.68 * run) * this.weight;
    else this.drive = Math.min(this.weight, Math.max(0, this.drive - dt * 6));
    const wave = Math.PI * this.beat;
    this.swing = Math.cos(wave - 0.38) * this.drive;
    const spine = r.parts.chest.parent!;
    const lean = 0.27 * this.drive * (1 - charge);
    const torque = 0.31 * this.swing + 0.43 * twist + 0.21 * this.pivot;
    if (!this.light) spine.rotateX(0.061 + 0.35 * charge + 0.18 * load + lean + 0.48 * brace);
    spine.rotateY(this.light ? torque : 0.46 * hack + 0.24 * stagger + torque);
    spine.rotateZ(-0.065 * this.swing);
    r.parts.hood.parent!.rotateY(1.1 * stagger + 0.77 * twist + 0.36 * this.pivot - torque);
    // Counter the bow at the neck. Keep the red eyes under the brim
    // looking down the lane until the irons come together.
    const sight = ram ? charge * (1 - smoothstep(0.72, 1, p)) : 0;
    if (!this.light) r.parts.hood.parent!.rotateX(-0.54 * lean - 0.58 * brace - 0.35 * sight);
    const hips = r.parts.hips.matrixWorld.elements;
    if (v.grounded) {
      const bounce =
        this.drive * (0.087 * Math.sin(wave - 0.63) ** 2 - 0.025) +
        (1 - this.weight) * 0.014 * Math.sin(this.clock * 2.73);
      r.scene.position.y += (this.light ? 0.845 + 0.09 * tall : 0.839) + bounce - 0.072 * charge - 0.078 * load - 0.048 * Math.abs(hack) - hips[13];
      if (brace) {
        r.scene.position.y -= 0.23 * brace;
        r.scene.position.z += 0.135 * brace;
      }
    } else r.scene.position.y += 0.873 - hips[13];
    r.scene.updateMatrixWorld(true);
    if (!v.grounded) {
      this.softenExit(r);
      const fold = Math.sin(Math.PI * p);
      for (let i = 0; i < 2; i++) {
        const sign = i ? -1 : 1;
        const ankle = (i ? r.parts.footR : r.parts.footL).parent!;
        contacts.solve(
          ankle,
          this.target.set(
            sign * (this.light ? 0.33 - 0.14 * fold : 0.62 - 0.275 * fold),
            0.148 + fold * (0.284 + 0.121 * sign),
            -0.41 * fold + 0.16 * sign,
          ),
          false,
          this.pole.set(sign * 0.93, 0, 1),
          this.q.setFromAxisAngle(up, 0.34 * sign).multiply(roll),
        );
      }
      this.running = false;
      return;
    }
    let error = 0.16,
      step = -1;
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        s = i ? -1 : 1;
      const width = this.light ? 0.391 - 0.161 * charge - 0.18 * tall : 0.68 - 0.373 * charge - 0.17 * Math.abs(this.pivot);
      b.goal
        .set(s * width, 0, 0.125 - (this.light ? 0.226 - 0.11 * tall : 0.078) * s + 0.35 * charge * (i ? -1 : 1))
        .applyAxisAngle(up, yaw)
        .add(pos);
      if (reset) {
        b.world.copy(b.goal);
        b.sampleX = Infinity;
        b.phase = 1;
        b.angle = yaw;
      }
      const gap = Math.hypot(b.goal.x - b.world.x, b.goal.z - b.world.z);
      if (b.phase < 1) this.index = i;
      if (gap > error || (ram && i === 1 && gap > 0.16 && p < 0.25)) {
        step = i;
        error = gap;
      }
    }
    if (!stride && this.running && !wake) {
      // Finish the airborne step first, then widen the support for the tell.
      // Both steps start at the displayed contact, not the overhanging goal.
      this.index = this.boots[0].lift > this.boots[1].lift ? 0 : 1;
      const b = this.boots[this.index];
      b.from.copy(b.contact);
      b.release = b.lift;
      b.phase = 0;
    }
    if (!stride && step >= 0 && this.boots[this.index].phase === 1) {
      const b = this.boots[step];
      this.index = step;
      b.phase = 0;
      b.release = 0;
      b.from.copy(b.contact);
    }
    let downhill = 0;
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        s = i ? -1 : 1;
      let lift = 0;
      if (stride) {
        const phase = (this.beat + i) % 2;
        const span = stepLength * stance;
        const width = (this.light ? 0.232 - 0.036 * tall : 0.34) - 0.075 * run - 0.095 * cross;
        if (phase < stance) {
          if (reset || (!starting && b.swinging)) {
            // Land at the same world point even when contact was between frames.
            b.world
              .set(s * width, 0, 0.15 + 0.5 * span - phase * stepLength)
              .applyAxisAngle(up, bearing)
              .add(pos);
            b.angle = bearing;
          }
          b.swinging = false;
          this.index = i;
        } else {
          const u = (phase - stance) / (2 - stance);
          if (!b.swinging || starting) b.from.copy(b.world);
          b.swinging = true;
          const pass = Math.sin(Math.PI * u);
          // Sweep through the inside lane. Match the ground's relative
          // velocity before touchdown instead of sliding the toe into place.
          const remaining = (1 - u) * (2 - stance) * stepLength;
          const brake = remaining * (1 - smoothstep(0.05, 0.28, remaining));
          const forward = (smoothstep(0.12, 0.93, u) - 0.5) * span + 0.15 + brake;
          b.goal
            .set(s * (width - 0.225 * cross * pass ** 2), 0, forward)
            .applyAxisAngle(up, bearing)
            .add(pos);
          b.world.lerpVectors(b.from, b.goal, smoothstep(0.025, 0.29, u) * smoothstep(0, 1, this.entry));
          b.angle += angleDiff(b.angle, bearing) * smoothstep(0, 0.75, u);
          lift = (0.14 + 0.265 * run) * pass * this.entry;
          // A wall can cut speed to a creep and restart the same swing a
          // tick later. Keep its vertical motion; never defer touchdown.
          if (!reset && !rush) lift = b.lift + clamp(lift - b.lift, -dt * 5.2, dt * 5.2);
        }
        b.phase = 1;
      } else if (b.phase < 1) {
        // From a run the airborne boot lands first. Leave time for the
        // opposite foot to take the weight by the quarter mark, too.
        const plantTime = ram ? 0.099 : 0.138 - 0.053 * Math.abs(this.pivot);
        b.phase = Math.min(1, b.phase + dt / plantTime);
        b.world.lerpVectors(b.from, b.goal, smoothstep(0, 1, b.phase));
        lift = b.release * (1 - b.phase) + 0.129 * Math.sin(Math.PI * b.phase);
        b.angle += angleDiff(b.angle, yaw) * b.phase;
      }
      b.lift = lift;
      // Cache the plane under each planted ball separately: v.pos.y is
      // the height at the middle of a wide stance.
      if (r.groundSampler) {
        if (b.world.x !== b.sampleX || b.world.z !== b.sampleZ) {
          b.sampleX = b.world.x;
          b.sampleZ = b.world.z;
          // A charge can end with the next toe beyond the bank. Shorten
          // that contact toward the grounded motor before either leg can
          // pull the pelvis down to the riverbed. Keep the planned stride
          // intact so a clipped idle stance doesn't trigger another step.
          let inside = 0,
            outside = 1;
          b.contact.copy(pos);
          b.height = pos.y;
          b.normal.copy(up);
          for (let probe = 0; probe <= 4; probe++) {
            const t = probe === 0 ? 1 : (inside + outside) / 2;
            this.target.lerpVectors(pos, b.world, t);
            const floor = r.groundSampler(this.target.x, this.target.z, pos.y);
            // At a flat lip the terrain normal looks a half-cell into the
            // drop. Don't cut a hole between the bank and its level cap.
            const steep = floor.normal.y < 0.6;
            if (floor.y < pos.y - 0.45 || (steep && Math.abs(floor.y - pos.y) >= 0.01)) {
              outside = t;
              continue;
            }
            inside = t;
            b.contact.copy(this.target);
            b.height = floor.y;
            b.normal.copy(steep ? up : floor.normal).normalize();
            if (probe === 0) break;
          }
        }
        downhill = Math.min(downhill, b.height - pos.y);
      } else b.contact.copy(b.world);
    }
    this.normal.addVectors(this.boots[0].normal, this.boots[1].normal).normalize().applyAxisAngle(up, -yaw);
    // On a step-in the motor advances 70 cm before the back foot can
    // release. Carry the pelvis over the two boots, not the motor centre.
    // Carry the correction in world axes across changes in heading and
    // support. A single walking tick must not erase it, then restore it.
    const settle = 0.86 * (1 - this.weight) ** 2;
    this.target.lerpVectors(this.boots[0].contact, this.boots[1].contact, 0.5).sub(pos).applyAxisAngle(up, -yaw);
    this.target.set(this.target.x * settle, 0, (this.target.z - 0.125) * settle);
    this.target
      .addScaledVector(this.normal, 0.31 * (1 - this.weight))
      .setY(0)
      .applyAxisAngle(up, yaw);
    if (reset) this.support.copy(this.target);
    else this.support.add(this.target.sub(this.support).clampLength(0, dt * 3.8));
    r.scene.position.add(this.support.applyAxisAngle(up, -yaw));
    if (downhill < 0) r.scene.position.y += Math.max(-0.21, 0.51 * downhill);
    r.scene.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        s = i ? -1 : 1;
      const ball = i ? r.parts.footR : r.parts.footL,
        foot = ball.parent!;
      const turn = angleDiff(yaw, b.angle) + s * (0.48 - 0.39 * Math.max(this.weight, charge));
      this.q.setFromAxisAngle(up, turn).multiply(roll);
      if (r.groundSampler) {
        this.offset.copy(b.normal).applyAxisAngle(up, -yaw);
        this.q.premultiply(this.tilt.setFromUnitVectors(up, this.offset));
      }
      const scale = this.offset.setFromMatrixColumn(foot.matrixWorld, 1).length();
      this.target.copy(b.contact).sub(pos).applyAxisAngle(up, -yaw);
      this.target.y = 0.023 + b.lift + (r.groundSampler ? b.height - pos.y : 0);
      b.ankle.copy(this.target).sub(this.offset.copy(ball.position).multiplyScalar(scale).applyQuaternion(this.q));
      b.rotation.copy(this.q);
    }
    // The stride may still be in progress after a flurry ends. Ankle IK
    // alone clamps an unreachable ankle upwards, lifting both feet at once.
    // Project the pelvis into the support leg's reach sphere *before* either
    // solve. Translate by only the excess, keeping the planted ball fixed.
    if (!stride || this.boots[this.index].lift === 0) {
      const support = this.boots[this.index].lift > 0 ? 1 - this.index : this.index;
      const ankle = (support ? r.parts.footR : r.parts.footL).parent!;
      const reach = this.legReach(ankle);
      this.target.subVectors(this.boots[support].ankle, this.offset);
      const length = this.target.length();
      if (length > reach) {
        this.target.multiplyScalar(1 - reach / length);
        this.support.add(this.target);
        r.scene.position.add(this.target);
        r.scene.updateMatrixWorld(true);
      }
    }
    this.support.applyAxisAngle(up, yaw);
    this.softenExit(r); // before IK so the boots stay planted
    for (let i = 0; i < 2; i++) {
      const b = this.boots[i],
        foot = (i ? r.parts.footR : r.parts.footL).parent!;
      // During flight shorten the horizontal arc at the requested height.
      // The planted-foot solver otherwise preserves XZ by lifting a trailing
      // ankle all the way up to the hip when a fast charge outruns it.
      if (b.lift > 0) {
        const reach = this.legReach(foot);
        const radius = Math.sqrt(Math.max(0, reach * reach - (b.ankle.y - this.offset.y) ** 2));
        this.target.subVectors(b.ankle, this.offset).setY(0).clampLength(0, radius);
        b.ankle.x = this.offset.x + this.target.x;
        b.ankle.z = this.offset.z + this.target.z;
      }
      const spread = this.light ? 0.62 - 0.38 * this.weight : 3.1 - 2.84 * Math.max(charge, this.weight);
      contacts.solve(foot, b.ankle, true, this.pole.set((i ? -1 : 1) * spread, 0.27, 1), b.rotation);
    }
    this.running = stride;
  }
}
