import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Contacts } from './contacts';
import type { Rig } from './pose';

const axis = new T.Vector3(0, 0, 1);
const sides = [-1, 1];

// Shared vocabulary: the player's three learned techniques inherit the
// bosses' pose language. Only move bones and props here: never the motor,
// actor root, portal position or levitation height.
export class Disciplines {
  private point = new T.Vector3();
  private pole = new T.Vector3();
  private dir = new T.Vector3();
  private rotation = new T.Quaternion();
  private twist = new T.Quaternion();

  // Place at the grip *after* elbow IK, using the actual reachable wrist.
  private hold(hand: T.Object3D, prop: T.Object3D, scale: number, x: number, y: number, z: number, roll = 0) {
    const direction = this.dir.set(x, y, z).normalize();
    this.point.setFromMatrixPosition(hand.matrixWorld).addScaledVector(direction, 0.059 * scale);
    this.rotation.setFromUnitVectors(axis, direction).multiply(this.twist.setFromAxisAngle(axis, roll));
    prop.matrixWorld.compose(this.point, this.rotation, this.pole.setScalar(scale));
  }

  // The wrist leads the tip through a single unbroken arc. The slide
  // crosses at shin height; the sprint travels from high guard to low left.
  private cut(v: CharacterView, rig: Rig, contacts: Contacts, k: number) {
    const { handR, handL, sword } = rig.parts;
    const low = v.anim === 'slideAttack';
    const p = v.animProgress;
    const through = low ? smoothstep(0.045, 0.31, p) : smoothstep(0.066, 0.293, p);
    const settle = smoothstep(0.42, 0.96, p);
    const angle = (through - 0.5) * (low ? 3.62 : 2.96) - 2.35 * settle;
    const x = Math.sin(angle),
      z = Math.cos(angle);
    const height = low ? 0.28 + 0.56 * settle : 1.24 - 0.61 * through + 0.24 * settle;
    this.point.set(-0.105 + 0.44 * x, height, (low ? 0.04 : 0.28) + 0.47 * z - 0.38 * settle);
    contacts.solve(handR, this.point, false, this.pole.set(-1, low ? 0.2 : -0.5, -0.57));
    const pitch = low ? -0.085 : 0.38 - 0.64 * through;
    this.hold(handR, sword, k, x, pitch, z, -1.38 + 0.61 * settle);
    // Let the other arm counterbalance the trunk, then return to the clip.
    this.point.set(0.48, low ? 0.18 : 1.07, -0.38 - 0.25 * through);
    this.point.lerp(this.dir.setFromMatrixPosition(handL.matrixWorld), settle);
    contacts.solve(handL, this.point, false, this.pole.set(1, -0.36, -0.24));
  }

  pose(v: CharacterView, rig: Rig, contacts: Contacts, k: number) {
    const { handR, handL, sword, offhand, footL, footR } = rig.parts;
    const a = v.anim,
      p = v.animProgress;
    const king = v.boss === 'banditKing',
      fan = v.boss === 'dragonEmpress';
    const preparing = a === 'windup' && v.telegraph === 'rush';
    if (a === 'sprintAttack' || a === 'slideAttack') return this.cut(v, rig, contacts, k);
    if (a === 'berserk') {
      const gather = smoothstep(0, 0.23, p),
        burst = smoothstep(0.23, 0.49, p);
      const release = smoothstep(0.59, 1, p);
      for (const side of sides) {
        const hand = side < 0 ? handR : handL;
        this.point.set(
          side * (0.18 - 0.32 * gather + 0.89 * burst),
          0.75 + 0.6 * gather - 0.1 * burst,
          0.37 - 0.58 * burst,
        );
        this.point.lerp(this.dir.setFromMatrixPosition(hand.matrixWorld), release);
        contacts.solve(hand, this.point, false, this.pole.set(side, -0.68, -0.48));
      }
      // Solving the arms refreshed both child prop matrices.
      sword.matrixWorld.makeScale(0, 0, 0);
      offhand.matrixWorld.makeScale(0, 0, 0);
      return;
    }
    if (!rig.drawn && a !== 'levitate' && a !== 'cast') {
      offhand.matrixWorld.makeScale(0, 0, 0);
      return;
    }
    if (king) {
      // Scrape both blades outwards, then bring the horns forward. During
      // the flurry the hands take turns, one always loading the next blow.
      const ready = preparing ? smoothstep(0, 0.74, p) : 0;
      const rush = a === 'rush' ? 1 : 0;
      const chop = a === 'slam' || a === 'fall' || a === 'jump';
      const crushing = chop ? (a === 'slam' ? smoothstep(0, 0.36, p) : 0) : 0;
      for (const side of sides) {
        const right = side === -1,
          hand = right ? handR : handL,
          tool = right ? sword : offhand;
        const attacking = a === 'attack' && right === (v.comboIndex % 2 === 0);
        const wind = a === 'windup' && !preparing;
        const load = chop
          ? 1 - crushing
          : wind
            ? smoothstep(0.02, 0.71, p)
            : attacking
              ? 1 - smoothstep(0, 0.31, p)
              : 0;
        const cut = attacking ? Math.sin(Math.PI * smoothstep(0, 0.87, p)) : 0;
        const carry = a === 'idle' || a === 'walk' || a === 'run' || wind || attacking || chop || rush || preparing;
        if (carry) {
          this.point
            .set(
              side * (0.417 + 0.144 * ready + 0.058 * load - 0.253 * cut),
              1.006 - 0.454 * ready + 0.172 * rush + 0.558 * load - 0.31 * crushing,
              0.222 - 0.398 * load - 0.324 * ready + 0.304 * rush + 0.475 * cut + 0.18 * crushing,
            )
            .multiplyScalar(k);
          contacts.solve(hand, this.point, false, this.pole.set(side, -0.74, -0.27));
        }
        const pitch = 0.18 - 0.94 * ready + 0.34 * rush + 1.7 * load - 0.71 * crushing - 0.32 * cut;
        this.hold(
          hand,
          tool,
          k * 0.806,
          side * (0.566 - 0.356 * rush - 1.05 * cut),
          pitch,
          1 - 1.35 * load,
          side * (0.4 + 0.42 * ready),
        );
        if (a === 'throw' && right && p > 0.25) tool.matrixWorld.makeScale(0, 0, 0);
      }
    } else if (v.ninjaClass === 'bandit') {
      if (a === 'idle' || a === 'walk') this.hold(handR, sword, 0.72, -0.717, -0.418, 0.64, 0.56);
    } else if (a === 'levitate' || a === 'cast') {
      const lift = a === 'levitate' ? smoothstep(0, 0.68, p) : 1;
      const release = a === 'cast' ? smoothstep(0, 0.41, p) : 0;
      const recoil = a === 'cast' ? smoothstep(0.52, 1, p) : 0;
      const flare = Math.sin(Math.PI * lift);
      // The back leg falls away from the leading knee. Sleeves describe a
      // wide circle, gather at eye level, then strike through the centre.
      for (const s of sides) {
        const hand = s < 0 ? handR : handL;
        this.point
          .set(
            s * (0.35 + 0.347 * flare - 0.169 * lift + 0.18 * recoil),
            1.04 + 0.516 * lift - 0.272 * release - 0.14 * recoil,
            0.23 + 0.223 * lift + 0.401 * release - 0.193 * recoil,
          )
          .multiplyScalar(k);
        contacts.solve(hand, this.point, false, this.pole.set(s, -1, -0.43));
        const ankle = (s < 0 ? footR : footL).parent!;
        this.point
          .set(s * 0.159, (s > 0 ? 0.46 : 0.184) * lift + 0.127, (s > 0 ? 0.068 : -0.32) * lift)
          .multiplyScalar(k);
        contacts.solve(
          ankle,
          this.point,
          false,
          this.pole.set(s * 0.33, 0, 1),
          this.rotation.setFromAxisAngle(this.dir.set(1, 0, 0), 2.04 + 0.76 * lift),
        );
      }
      if (fan) {
        this.hold(handR, sword, k * 0.813, -0.747, 0.55 - 0.47 * release, 0.35, 0.76);
        this.hold(handL, offhand, k * 0.813, 0.747, 0.55 - 0.47 * release, 0.35, -0.76);
      } else sword.matrixWorld.makeScale(0, 0, 0);
    } else if (a === 'rush' || preparing || a === 'shadowStep' || a === 'portal') {
      const shadow = a === 'shadowStep' || a === 'portal';
      const plant = a === 'rush' ? (v.plantAt ?? 0) : 0;
      const draw = preparing || a === 'portal' ? 0 : smoothstep(0.04, 0.55, (p - plant) / Math.max(0.001, 1 - plant));
      const side = 1 - 2 * draw;
      contacts.solve(
        handR,
        this.point
          .set(0.163 * side - 0.141, 0.849 + 0.243 * draw, 0.263 + 0.33 * Math.sin(draw * Math.PI))
          .multiplyScalar(k),
        false,
        this.pole.set(-0.87, -0.23, -0.3),
      );
      contacts.solve(
        handL,
        this.point.set(0.254 + 0.144 * draw, 0.976 + 0.291 * draw, 0.1 - 0.565 * draw).multiplyScalar(k),
        false,
        this.pole.set(1, -0.18, -0.4),
      );
      this.hold(
        handR,
        sword,
        k * (v.kind === 'shogun' && v.boss !== 'hollowRonin' ? 0.533 : 0.952),
        -0.25 - 0.76 * Math.sin(Math.PI * draw),
        shadow ? 0.63 : -0.19 + 0.3 * draw,
        -0.86 + 1.99 * draw,
        0.83,
      );
    } else if (fan) {
      if (a === 'idle') {
        contacts.solve(
          handR,
          this.point.set(-0.36, 1.145, 0.273).multiplyScalar(k),
          false,
          this.pole.set(-1, -1, -0.3),
        );
        contacts.solve(handL, this.point.set(0.37, 1.016, 0.24).multiplyScalar(k), false, this.pole.set(1, -1, -0.3));
      }
      this.hold(handR, sword, k * 0.772, -0.84, 0.66, 0.094, 0.33);
      this.hold(handL, offhand, k * 0.772, 0.84, 0.37, 0.15, -0.77);
    } else if (a === 'idle') {
      // A narrow, low guard, with a hand at the hip instead of a roar.
      const ronin = v.boss === 'hollowRonin';
      contacts.solve(
        handR,
        this.point.set(-0.319, 1.01, 0.207).multiplyScalar(k),
        false,
        this.pole.set(-1, -0.5, -0.4),
      );
      this.hold(handR, sword, k * (ronin ? 0.93 : 0.552), ronin ? -0.88 : -0.45, ronin ? -0.64 : -0.48, 0.88, 0.38);
    }
  }
}
