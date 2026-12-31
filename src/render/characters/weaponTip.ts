import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { katanaPointY, katanaBow, katanaPointZ, katanaWidth, masterPointZ } from './dimensions';
import type { Rig } from './pose';
import { wispPoint } from './paperVow';
import { cowlTip } from './emptyCowl';
import { wandererBlade } from './wandererLight';

// A borrowed sample of the displayed weapon, not the gameplay wedge. The
// costume shader uses actor-local matrices; the root hasn't rendered yet.
export class WeaponTip {
  time = 0;
  weapon = 0; // Per-actor trail key: 0 main hand, 1 offhand.
  readonly grip = new T.Vector3();
  readonly tip = new T.Vector3();
  contact?: T.Vector3;
  private starPoint?: T.Vector3;

  sample(v: CharacterView, rig: Rig, root: T.Group, time: number, empressCut?: number) {
    this.contact = undefined;
    if (!root.visible || v.hidden || v.anim === 'dead') return false;
    const { sword, offhand, arrow, handR } = rig.parts;
    const { grip, tip } = this;
    if (rig.wanderer) {
      if (!wandererBlade(rig, grip, tip, v.anim === 'windup' && v.telegraph === 'rush')) return false;
      this.weapon = 0;
    } else if (v.ninjaClass === 'archer') {
      // The bow stays in the left hand. The jab has no dagger mesh: follow
      // the striking wrist and knuckle, never the bow limb or nocked arrow.
      if (v.anim !== 'attack' && v.anim !== 'recover' && !(v.anim === 'windup' && v.telegraph === 'slash'))
        return false;
      this.weapon = 0;
      grip.setFromMatrixPosition(handR.matrixWorld);
      tip.setFromMatrixPosition(rig.body.skeleton.getBoneByName('middle_02_r')!.matrixWorld);
    } else {
      let blade = sword;
      if (v.boss === 'banditKing') {
        if (v.comboIndex % 2) blade = offhand;
        tip.set(0, 0.259, 1.035); // outer cutting corner, not the blunt spine
      } else if (v.boss === 'dragonEmpress') {
        // The hanfu's sword slots carry the two clawed palms. On the hit
        // tick the view already names the next tell; prefer the actual cut.
        if ((empressCut ?? v.comboIndex) % 2) blade = offhand;
        tip.set(0, 0.049, 0.208);
      } else if (v.ninjaClass === 'wisp') {
        // A projectile may cancel the charge after the actor published its pose this tick.
        if (v.hp <= 0 || v.anim === 'rise' || v.anim === 'dissolve') return false;
        if (v.maxHp === 3) {
          // Only ink the part of the rake inside the marked wedge. In particular,
          // don't let the history buffer join the harmless dash to the swipe.
          if (v.anim !== 'attack' || v.animProgress < 3 / 16 || v.animProgress > 7 / 16) return false;
          blade = arrow; // Empty Cowl's open left hand
          tip.set(...cowlTip);
        } else tip.set(...wispPoint);
      } else if (v.ninjaClass === 'berserker') {
        if (v.comboIndex % 2) blade = offhand;
        tip.set(0, 0.312, 1.031);
      } else if (v.ninjaClass === 'bandit' || v.ninjaClass === 'lieutenant') tip.set(0, 0.292, 1.106);
      else if (v.kind === 'shogun' && v.boss !== 'hollowRonin') tip.set(0, 0, masterPointZ);
      else tip.set(0, katanaPointY, katanaPointZ);
      // Thrown and sheathed blades are collapsed by their pose. The
      // Ronin's hilt stays in the arrow slot while his steel retracts.
      if (grip.setFromMatrixColumn(blade.matrixWorld, 2).lengthSq() === 0) return false;
      this.weapon = blade === offhand ? 1 : 0;
      grip.setFromMatrixPosition((v.boss === 'hollowRonin' ? arrow : blade).matrixWorld);
      tip.applyMatrix4(blade.matrixWorld);
    }
    if (rig.starCatch !== undefined) {
      // Cutting edge a little past mid-blade, on the same curve as model.sword.
      const u = (0.62 - 0.154) / 0.905;
      this.contact = (this.starPoint ??= new T.Vector3()).set(0, katanaBow(u) + katanaWidth(u), 0.62)
        .applyMatrix4(sword.matrixWorld).applyQuaternion(root.quaternion).add(root.position);
    }
    grip.applyQuaternion(root.quaternion).add(root.position);
    tip.applyQuaternion(root.quaternion).add(root.position);
    this.time = time;
    return true;
  }
}
