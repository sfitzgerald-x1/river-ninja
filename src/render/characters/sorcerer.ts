import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import type { Rig } from './pose';
import type { Contacts } from './contacts';
import { Robe } from './robe';

const up = new T.Vector3(0, 1, 0);
const upperBody = ['chest', 'neck', 'hood', 'upperR', 'upperL', 'armR', 'armL', 'sword', 'offhand'] as const;

// Keep the shared angular springs and sleeve weights, but cut the train
// differently from the closed robe. The heavy panels barely stir in a
// stationary hover. As the rear seam lifts, the tucked length pays out
// behind the hips. Rebuild from guide points (not last frame's offsets)
// so a zero-dt socket refresh cannot advance the cloth a second time.
class Coat extends Robe {
  private fallen = false;

  override advance(v: CharacterView, dt: number, clock: number, lift: number, power: number, pull = 0) {
    const fallen = v.hp === 0 || v.anim === 'dead';
    if (this.fallen && !fallen) this.reset();
    this.fallen = fallen;
    const speed = Math.sqrt(v.vel.x * v.vel.x + v.vel.z * v.vel.z);
    const air = clamp(lift * 1.25, 0, 1);
    const wind = air * clamp(0.15 + speed * 0.24 + Math.abs(v.vel.y) * 0.11 + power * 0.47, 0, 1);
    super.advance(v, dt, clock, wind * 0.8, power * 0.65, pull * 0.6);
    const back = this.seams[6].points;
    for (let j = 1; j < back.length; j++) {
      const t = j / (back.length - 1), drop = t * 0.74;
      const reach = smoothstep(0.42, 0.91, (back[0].z - back[j].z) / t);
      for (let i = 0; i < 12; i++) {
        const { x, z, points, length } = this.seams[i];
        // Only the back and side gores feed the train. Pulling the leading
        // corners aft would sweep their lining straight across the knees.
        const train = reach * (1 - smoothstep(0, 0.5, z)) * t;
        const scale = (0.762 + wind * (length - 0.762)) / length;
        // Open over the thighs before the lower folds catch the wind.
        // Leave the sash fixed and lift even the shorter side panels.
        const clearance = 0.095 * (1 - t);
        const flare = drop * 0.305 - clearance;
        const p = points[j];
        const dx = (p.x - points[0].x) * scale - x * flare;
        const dz = (p.z - points[0].z) * scale - z * flare - train * 0.48;
        // Hold the upper lining ahead of the bent leg while banking.
        // Taper the constraint to zero so the tips can still swing.
        const side = Math.sign(x);
        this.offsets[i * points.length + j].set(
          z > -0.1 ? side * Math.max(side * dx, clearance) : dx,
          p.y * scale + drop + reach * t * 0.055,
          z > 0.4 ? Math.max(dz, clearance) : dz,
        );
      }
    }
  }
}

/** The spare archery sockets carry the staff and the swinging hem. */
export class Sorcerer {
  readonly palm = new T.Vector3();
  readonly tip = new T.Vector3();
  staffVisible = false;
  private grip = 0;
  private tension = 0;
  private warning = 0;
  private readonly across = new T.Vector3();
  private readonly staffRotation = new T.Quaternion();
  private readonly gripRotation = new T.Quaternion();
  readonly robe = new Coat();
  resting = false;
  lift = 0;
  ember = 0;
  private swing = 0;
  private bank = 0;
  private pitch = 0;
  private clock = 0;
  private started = false;
  private spin = 0;
  fell = false;
  private readonly point = new T.Vector3();
  private readonly elbow = new T.Vector3();
  private readonly reach = new T.Vector3();
  private readonly pole = new T.Vector3();
  private readonly axis = new T.Vector3();
  private readonly normal = new T.Vector3();
  private readonly scale = new T.Vector3();
  private readonly turn = new T.Matrix4();
  private readonly angles = new T.Euler();

  advance(r: Rig, v: CharacterView, c: Contacts, dt: number) {
    const { handR, handL, armR, armL, sword, offhand, bow, hips, topString, bootR, bootL, hood } = r.parts;
    const a = v.anim;
    const loose =
      a === 'dead' ||
      a === 'finished' ||
      a === 'assassinated' ||
      a === 'knockdown' ||
      a === 'launched' ||
      a === 'getUp' ||
      a === 'sit' ||
      a === 'standUp';
    const flying = !v.grounded && (!loose || a === 'dead');
    this.clock += dt;
    const pulse = Math.sin(3.7 * this.clock + v.id);
    const charging = flying && v.castPhase === 'charge' && (a === 'levitate' || a === 'hurt');
    const casting = a === 'cast' && v.castPhase === 'release';
    const p = v.animProgress;
    const hit = flying && (a === 'hurt' || a === 'stagger') ? smoothstep(0, 0.16, p) * (1 - smoothstep(0.32, 1, p)) : 0;
    // A gliding caster can hold the same charge indefinitely. Follow the
    // published fraction, not clip time. Ease a shuriken's lost progress back
    // under the knock; only a broken spell releases the second hand.
    const t = clamp(v.castT ?? 0, 0, 1);
    if (charging) {
      this.tension = this.grip ? Math.max(t, this.tension - dt * 1.6) : t;
      const warn = +(v.telegraph === 'fire');
      this.warning = this.grip ? this.warning + clamp(warn - this.warning, -dt * 6, dt * 6) : warn;
    }
    this.staffVisible = !loose;
    if (charging) this.grip = this.started ? Math.min(1, this.grip + dt * 6) : 1;
    else this.grip = flying && !loose ? Math.max(0, this.grip - dt * 11) : 0;
    const hold = smoothstep(0, 1, this.grip);
    const rise = smoothstep(0.05, 0.85, this.tension);
    const snap = this.warning * smoothstep(0.75, 0.96, this.tension);
    const knock = charging ? hit : 0;
    const reel = charging ? 0 : hit;
    const pull = hold * (0.18 + 0.46 * rise + 0.36 * snap) * (1 - 0.65 * knock);
    const power = casting ? 1 : charging ? this.tension * (1 - 0.45 * knock) : 0;
    const ring = v.castPattern === 'ring' ? power : 0;
    const release = casting ? smoothstep(0, 0.24, p) : 0;
    this.ember = power;
    const breeze = this.started ? 1 - Math.exp(-8 * dt) : 1;
    this.started = true;
    const air = flying ? 0.78 + 0.16 * power + 0.66 * reel + 0.07 * pulse : 0;
    this.lift += (air - this.lift) * breeze;
    // Recoil has an immediate silhouette. The skirt lags the impact, like
    // the last step of a walk. Keep the bottom weighted below the knees.
    const hem = topString.matrixWorld;
    if (loose && !flying) {
      hem.copy(hips.matrixWorld).scale(this.scale.set(1, a === 'sit' ? 0.36 : 0.82, 1));
    } else {
      const stride = bootL.matrixWorld.elements[14] - bootR.matrixWorld.elements[14];
      this.swing += (stride - this.swing) * breeze;
      const seat = this.point.setFromMatrixPosition(hips.matrixWorld);
      hem
        .makeRotationY(this.swing * 0.28)
        .scale(this.scale.set(1, Math.max(0.65, seat.y / 0.8), 1 + 0.6 * Math.abs(this.swing)));
      hem.setPosition(seat.x * 0.25 + 0.06 * this.swing + 0.014 * pulse, seat.y, seat.z * 0.2);
    }
    for (let i = 0; i < 2; i++) {
      const hand = i ? handL : handR,
        arm = i ? armL : armR;
      const w = this.point;
      if (!loose) {
        if (i)
          w.set(0.52, 1.12 + 0.021 * pulse + 0.47 * ring - 0.21 * release * ring - 0.27 * reel, 0.24 + 0.18 * release);
        else
          w.set(
            -0.53 + 0.25 * release,
            1.29 + 0.027 * pulse + 0.26 * power - 0.32 * ring - 0.19 * release - 0.54 * reel,
            0.33 + 0.28 * release - 0.12 * ring,
          );
        if (hold) {
          // Seat the shaft broadside above the brow, then lever the crook
          // high with the left hand. Keep the elbows outside the lapels.
          const x = i ? 0.39 - 0.12 * rise - 0.06 * snap : -0.36 + 0.06 * rise - 0.055 * snap;
          const y = i ? 1.68 + 0.18 * rise + 0.13 * snap - 0.36 * knock : 1.64 - 0.035 * rise - 0.2 * snap;
          w.lerp(this.reach.set(x, y, 0.32 - 0.065 * rise + 0.09 * knock), hold);
        }
        c.solve(hand, w, false, this.pole.set((i ? 1 : -1) * (1 + hold), -1.1, -0.8));
      }
      w.setFromMatrixPosition(hand.matrixWorld);
      const dir = this.reach.subVectors(w, this.elbow.setFromMatrixPosition(arm.matrixWorld));
      const len = dir.length();
      dir.normalize();
      const x = this.axis.crossVectors(up, dir).normalize();
      arm.matrixWorld
        .makeBasis(x, this.normal.crossVectors(dir, x), dir)
        .scale(this.scale.set(1, 1, len / 0.29))
        .setPosition(this.elbow);
      if (!i) sword.matrixWorld.makeRotationY(-0.83 + 0.48 * release).setPosition(w);
      else {
        offhand.matrixWorld.makeTranslation(w.x, w.y, w.z);
        if (loose) bow.matrixWorld.makeScale(0, 0, 0);
        else {
          // Keep the ferrule outboard and in front of the flaring hem.
          const staff = bow.matrixWorld.makeRotationZ(-0.115 - 0.04 * ring).setPosition(w);
          staff.elements[6] = -0.25;
          // At rest a breathing wrist must not drive the tip below ground.
          if (v.grounded) staff.elements[5] = Math.min(staff.elements[5], (w.y - 0.006) / 1.13);
        }
      }
    }
    if (hold) {
      // Use the solved wrists, not the targets: at full extension the IK
      // can shorten the reach. Keep the crook's opening toward the player.
      const left = this.point.setFromMatrixPosition(offhand.matrixWorld);
      const right = this.elbow.setFromMatrixPosition(sword.matrixWorld);
      const shaft = this.across.setFromMatrixColumn(bow.matrixWorld, 1)
        .lerp(this.reach.subVectors(left, right).normalize(), hold).normalize();
      const x = this.axis.set(shaft.y, -shaft.x, 0).normalize();
      bow.matrixWorld.makeBasis(x, shaft, this.normal.crossVectors(x, shaft)).setPosition(left);
      offhand.matrixWorld.copy(bow.matrixWorld);
      // Curl the open casting hand over the lower grip.
      const grip = this.gripRotation.setFromRotationMatrix(bow.matrixWorld);
      const rot = this.staffRotation;
      grip.multiply(rot.setFromAxisAngle(this.axis.set(0, 0, 1), Math.PI / 2));
      rot.setFromRotationMatrix(sword.matrixWorld).slerp(grip, hold);
      sword.matrixWorld.makeRotationFromQuaternion(rot).scale(this.scale.set(1, 1, 1 - 0.52 * hold)).setPosition(right);
      const pivot = this.point.setFromMatrixPosition(hips.matrixWorld);
      const lean = 0.09 * hold + 0.15 * pull - 0.13 * knock;
      this.turn.makeRotationFromEuler(this.angles.set(lean, 0, -0.1 * pull));
      this.turn.setPosition(this.elbow.copy(pivot).sub(this.reach.copy(pivot).applyMatrix4(this.turn)));
      for (const joint of upperBody) r.parts[joint].matrixWorld.premultiply(this.turn);
      bow.matrixWorld.premultiply(this.turn);
      hood.matrixWorld.multiply(this.turn.makeRotationX(-lean));
      // Final 8% (~0.2 s on the 2–3 s charge): drive
      // the shoulders up from the belt. Stretch only the crossed lapels;
      // the hood, crook and two grips travel together as rigid pieces.
      const thrust = hold * this.warning * smoothstep(0.92, 0.985, this.tension) * (1 - knock);
      if (thrust) {
        const extension = 0.14 * thrust;
        this.turn.makeScale(1, 1 + extension / 0.52, 1).setPosition(0, -pivot.y * extension / 0.52, 0);
        r.parts.chest.matrixWorld.premultiply(this.turn);
        this.turn.makeTranslation(0, extension, 0);
        for (const joint of upperBody) if (joint !== 'chest') r.parts[joint].matrixWorld.premultiply(this.turn);
        bow.matrixWorld.premultiply(this.turn);
      }
    }
    // Rotate the costumed figure about its belt, not about the feet. The
    // motor supplies all height and travel. Face the player below the hood
    // even as the body banks back, away from the player.
    const s = Math.sin(v.yaw),
      co = Math.cos(v.yaw);
    const forward = v.vel.x * s + v.vel.z * co,
      side = v.vel.x * co - v.vel.z * s;
    this.pitch += (clamp(forward * 0.055, -0.21, 0.21) - this.pitch) * breeze;
    this.bank += (clamp(-side * 0.055, -0.21, 0.21) - this.bank) * breeze;
    if (a !== 'dead') this.fell = false;
    if (!flying || (a !== 'dead' && !reel)) this.spin = 0;
    if (flying) {
      const dead = a === 'dead';
      if (dead) this.fell = true;
      const tumble = dead ? smoothstep(0, 0.62, v.animTime) : reel;
      const punch = dead ? 2.77 : a === 'stagger' ? 1.28 : 0.74;
      // Lock the spin direction on impact; lateral velocity decays mid-turn.
      if (this.spin === 0 && (dead || reel)) this.spin = Math.abs(side) > 0.3 ? -Math.sign(side) : v.id % 2 ? 1 : -1;
      const pitch = this.pitch + 0.025 * pulse - punch * tumble * (dead ? 0.08 : 0.31);
      const roll = this.bank + this.spin * punch * tumble;
      if (!dead) hood.matrixWorld.multiply(this.turn.makeRotationX(0.54 - this.pitch - 0.13 * reel));
      this.turn.makeRotationFromEuler(this.angles.set(pitch, 0, roll));
      const pivot = this.point.setFromMatrixPosition(hips.matrixWorld);
      this.turn.setPosition(this.elbow.copy(pivot).sub(this.reach.copy(pivot).applyMatrix4(this.turn)));
      for (const m of r.matrices) m.premultiply(this.turn);
    }
    this.palm.set(0, 0.032, 0.067).applyMatrix4(sword.matrixWorld);
    this.tip.set(0.03, 0.62, 0).applyMatrix4(bow.matrixWorld);
    this.robe.fitStaff(bow.matrixWorld, hips.matrixWorld);
    this.robe.advance(v, dt, this.clock, this.lift, power, pull);
  }
}
