import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import type { Rig } from './pose';
import type { Contacts } from './contacts';
import { Robe } from './robe';

const up = new T.Vector3(0, 1, 0);
const upperBody = ['chest', 'neck', 'hood', 'upperR', 'upperL', 'armR', 'armL', 'sword', 'offhand'] as const;

/** The robe, exposed hands and blackthorn share the regular ninja's UAL rig.
 * The spare archery sockets carry the crook and the swinging hem. */
export class Sorcerer {
  readonly palm = new T.Vector3();
  readonly robe = new Robe();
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
    // The same last four tenths signal the end of both the long opening
    // after a spell and the shorter one when the player stands underneath.
    // Hits and death own their whole pose, even if the opening is still live.
    const hanging = flying && v.exposed && (a === 'levitate' || a === 'cast');
    const spent = hanging ? smoothstep(0, 0.4, v.exposedLeft ?? 0.4) : 0;
    const cast = !v.exposed && (v.castPhase === 'charge' || v.castPhase === 'release');
    const power = cast ? (v.castPhase === 'charge' ? smoothstep(0, 0.6, v.castT ?? 0) : 1) : 0;
    const ring = v.castPattern === 'ring' ? power : 0;
    const release = a === 'cast' && !v.exposed ? smoothstep(0, 0.24, v.animProgress) : 0;
    this.ember = flying && (a === 'levitate' || a === 'cast') ? power : 0;
    const p = v.animProgress;
    const reel =
      flying && (a === 'hurt' || a === 'stagger') ? smoothstep(0, 0.16, p) * (1 - smoothstep(0.32, 1, p)) : 0;
    const breeze = this.started ? 1 - Math.exp(-8 * dt) : 1;
    this.started = true;
    const air = flying ? 0.78 + 0.16 * power + 0.66 * reel + 0.07 * pulse : 0;
    this.lift += (air * (1 - spent) - this.lift) * breeze;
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
          w.set(0.52, 1.12 + 0.021 * pulse + 0.47 * ring - 0.27 * release * ring - 0.27 * reel, 0.24 + 0.18 * release);
        else
          w.set(
            -0.53 + 0.25 * release,
            1.29 + 0.027 * pulse + 0.26 * power - 0.32 * ring - 0.19 * release - 0.54 * reel,
            0.33 + 0.28 * release - 0.12 * ring,
          );
        if (spent) w.lerp(this.reach.set(i ? 0.47 : -0.4, i ? 0.83 : 0.77, i ? 0.43 : 0.36), spent);
        c.solve(hand, w, false, this.pole.set(i ? 1 : -1, -1.1, -0.8));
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
    if (spent) {
      // Fold only the upper body. Boots and belt stay upright, unlike the
      // full-body roll of a falling mage. Let the empty palm hang open.
      const pivot = this.point.setFromMatrixPosition(hips.matrixWorld);
      this.turn.makeRotationX((0.72 + 0.035 * pulse) * spent);
      this.turn.setPosition(this.elbow.copy(pivot).sub(this.reach.copy(pivot).applyMatrix4(this.turn)));
      for (const joint of upperBody) r.parts[joint].matrixWorld.premultiply(this.turn);
      sword.matrixWorld.multiply(this.turn.makeRotationX(0.61 * spent));
      // The crook tips out to the side; the ferrule passes in front of
      // the skirt. Reattach at the lowered grip, not the old wrist socket.
      const staff = bow.matrixWorld.makeRotationZ(-0.115 - 0.68 * spent);
      staff.elements[6] = -0.25;
      staff.premultiply(this.turn.makeRotationX(-0.48 * spent)).copyPosition(offhand.matrixWorld);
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
    this.robe.fitStaff(bow.matrixWorld, hips.matrixWorld);
    this.robe.advance(v, dt, this.clock, this.lift, power);
  }
}
