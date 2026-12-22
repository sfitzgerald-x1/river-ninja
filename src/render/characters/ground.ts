import * as T from 'three';
import type { CharacterView, GroundSampler } from '../../core/contract';
import { smoothstep } from '../../core/math';
import { joints, model, type Costume } from './model';
import type { Rig } from './pose';
import type { Bow } from './bow';

const up = new T.Vector3(0, 1, 0);
const supports = new Map<Costume | 'player', Float32Array[]>();
const hip = joints.indexOf('hips'),
  sash = joints.indexOf('sash'),
  chest = joints.indexOf('chest'),
  hood = joints.indexOf('hood');

// Keep the exact silhouette in socket-local coordinates. The hip panels,
// hat brim and bow can all extend much further than the skin. Group once
// per costume so projecting a plane only takes one dot product per point.
export function costumePoints(role: Costume | 'player', geometry?: T.BufferGeometry) {
  const cached = supports.get(role);
  if (cached) return cached;
  const g = geometry ?? (role === 'player' ? model('player') : model('ninja', role));
  const groups: number[][] = joints.map(() => []);
  const { position, swatch } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    groups[swatch.getX(i)].push(position.getX(i), position.getY(i), position.getZ(i));
  }
  const packed = groups.map((group) => new Float32Array(group));
  if (!geometry) g.dispose();
  supports.set(role, packed);
  return packed;
}

export function panelFloor(matrix: T.Matrix4, pts: Float32Array, n: T.Vector3) {
  const m = matrix.elements;
  if (!(m[0] || m[1] || m[2])) return Infinity;
  const x = n.x * m[0] + n.y * m[1] + n.z * m[2];
  const y = n.x * m[4] + n.y * m[5] + n.z * m[6];
  const z = n.x * m[8] + n.y * m[9] + n.z * m[10];
  const d = n.x * m[12] + n.y * m[13] + n.z * m[14];
  let min = Infinity;
  for (let i = 0; i < pts.length; i += 3) min = Math.min(min, d + x * pts[i] + y * pts[i + 1] + z * pts[i + 2]);
  return min;
}

export class GroundFit {
  private state = '';
  private origin = new T.Vector3();
  private normal = new T.Vector3();
  private local = new T.Vector3();
  private turn = new T.Quaternion();
  private inverse = new T.Quaternion();
  private shift = new T.Matrix4();
  private readonly support;
  private panels = [hip, chest, hood].map((index) => ({ index, folded: new T.Matrix4() }));

  constructor(private readonly role: Costume, geometry?: T.BufferGeometry) {
    this.support = costumePoints(role, geometry);
    // Only the grunt uses this socket for a belt rather than loose gear.
    if (role === 'bandit') this.panels.push({ index: sash, folded: new T.Matrix4() });
  }

  reset() {
    this.state = '';
  }

  private cachePlane(v: CharacterView, sample?: GroundSampler) {
    if (this.state !== v.anim) {
      // One sample on launch (or knockdown), then refresh at get-up.
      const { x, y, z } = v.pos;
      const ground = sample?.(x, z, y);
      this.origin.set(x, ground?.y ?? 0, z);
      this.normal.copy(ground?.normal ?? up).normalize();
      this.state = v.anim;
    }
  }

  // Vertical closing speed relative to the slope under the moving root.
  // Uphill the body can approach the plane before its world-space apex.
  approach(v: CharacterView, sample?: GroundSampler) {
    this.cachePlane(v, sample);
    return -this.normal.dot(v.vel) / Math.max(0.1, this.normal.y);
  }

  fit(v: CharacterView, rig: Rig, sample?: GroundSampler, bow?: Bow, landing = 0) {
    const down = v.anim === 'knockdown',
      descending = v.anim === 'launched';
    this.cachePlane(v, sample);
    const w = descending
      ? landing
      : down
        ? smoothstep(0.09, 0.31, v.animProgress)
        : 1 - smoothstep(0.61, 0.88, v.animProgress);
    const delta = this.local.subVectors(v.pos, this.origin).dot(this.normal);
    const n = this.local.copy(this.normal).applyAxisAngle(up, -rig.yaw);
    this.turn.setFromUnitVectors(up, n).slerp(this.inverse.identity(), 1 - w);
    // Pull the plane back through the partial slope rotation. The bow still
    // needs this plane after the torso has returned to vertical.
    n.applyQuaternion(this.inverse.copy(this.turn).invert());
    bow?.pose(v, rig.parts, n, delta);
    if (!w && down) return;
    // Cloth compresses against the back, rather than propping up the
    // whole body by the length of the hanging tunic or the hat brim.
    const fold = descending
      ? landing
      : down
        ? smoothstep(0.24, 0.36, v.animProgress)
        : 1 - smoothstep(0.43, 0.64, v.animProgress);
    for (const panel of this.panels) {
      const i = panel.index;
      const brim = this.role === 'archer' || this.role === 'wanderer';
      const k = i === hip || i === sash ? 0.57 : i === chest ? 0.54 : brim ? 0.36 : 0;
      const m = rig.matrices[i];
      // Scale the vertical basis about the panel's own pivot.
      panel.folded.multiplyMatrices(this.shift.makeScale(1, 1 - k * fold, 1), m).copyPosition(m);
      m.copy(panel.folded);
    }
    // The rigid boot socket stops short of the skinned toes. Test the
    // articulated extremities against the same plane as the visible costume.
    let min = Math.min(
      rig.parts.hood.matrixWorld.elements[13] - 0.2,
      rig.parts.hips.matrixWorld.elements[13] - 0.115,
      delta + rig.skinFloor(n),
    );
    for (let j = 0; j < this.support.length; j++)
      min = Math.min(min, delta + panelFloor(rig.matrices[j], this.support[j], n));
    // Clearance is a constraint, not an animation weight. Even a barely
    // tilted costume must clear the uphill edge at its displayed position.
    const lift = Math.max(0, 0.004 - min) / Math.max(0.1, this.normal.y);
    this.shift.makeRotationFromQuaternion(this.turn).setPosition(0, lift, 0);
    const { scene, parts } = rig;
    scene.position.applyMatrix4(this.shift);
    scene.quaternion.copy(this.turn);
    scene.updateMatrixWorld(true);
    for (const panel of this.panels) rig.matrices[panel.index].multiplyMatrices(this.shift, panel.folded);
    if (v.ninjaClass !== 'bandit') parts.sash.matrixWorld.makeScale(0, 0, 0);
    parts.sword.matrixWorld.makeScale(0, 0, 0);
    if (v.ninjaClass === 'archer') {
      parts.bow.matrixWorld.premultiply(this.shift);
      parts.topString.matrixWorld.premultiply(this.shift);
      parts.bottomString.matrixWorld.premultiply(this.shift);
    }
  }
}
