import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import type { Rig } from './pose';
import type { StrokeWeight } from './paint';

const flecks = 7;
const life = 0.15;

/** Two alternating bursts of grit at actual UAL toe plants. The wider ground
 * spray is owned by VFX. Coordinates are kept in world axes after release. */
export class ToeInk {
  private slots = (['footL', 'footR'] as const).map((foot) => ({
    foot,
    down: false,
    at: -Infinity,
    origin: new T.Vector3(),
  }));
  private point = new T.Vector3();
  readonly mesh: T.Points<T.BufferGeometry, T.PointsMaterial>;
  constructor() {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute(
      'position',
      new T.BufferAttribute(new Float32Array(flecks * 2 * 3), 3).setUsage(T.DynamicDrawUsage),
    );
    const colors = [];
    for (let i = 0; i < flecks * 2; i++) colors.push(...new T.Color(i % 3 === 0 ? 0xae9470 : 0x211918).toArray());
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geometry.boundingSphere = new T.Sphere(new T.Vector3(), 4);
    this.mesh = new T.Points(
      geometry,
      new T.PointsMaterial({ size: 0.035, vertexColors: true, transparent: true, opacity: 0.64, depthWrite: false }),
    );
  }
  reset() {
    for (const slot of this.slots) {
      slot.at = -Infinity;
      slot.down = false;
    }
    this.mesh.quaternion.identity();
    this.mesh.material.opacity = 0.64;
    this.mesh.geometry.setDrawRange(0, Infinity);
  }
  update(v: CharacterView, rig: Rig, root: T.Group, time: number, weight?: StrokeWeight) {
    const detail = weight ? weight.value : 1;
    if (!detail) {
      this.mesh.visible = false;
      for (let i = 0; i < this.slots.length; i++) {
        this.slots[i].down = false;
        this.slots[i].at = -Infinity;
      }
      return;
    }
    const live =
      v.grounded && !v.hidden && (v.anim === 'sprint' || v.anim === 'run') && (rig.motion?.intensity ?? 0) > 0.42;
    const attr = this.mesh.geometry.attributes.position;
    let index = 0;
    for (let slot = 0; slot < this.slots.length; slot++) {
      const s = this.slots[slot];
      const foot = this.point.setFromMatrixPosition(rig.parts[s.foot].matrixWorld);
      const down = live && foot.y < (s.down ? 0.12 : 0.046);
      if (down && !s.down) {
        s.origin.copy(foot).applyQuaternion(root.quaternion).add(root.position);
        s.origin.y = root.position.y + 0.025;
        s.at = time;
      }
      s.down = down;
      const t = (time - s.at) / life;
      if (t < 0 || t >= 1 || v.hidden || s.origin.distanceToSquared(root.position) > 9) {
        s.at = -Infinity;
        continue;
      }
      for (let i = 0; i < flecks * (1 - t * t); i++) {
        const angle = i * 2.4,
          distance = 0.035 + t * (0.09 + 0.024 * i);
        attr.setXYZ(
          index++,
          s.origin.x - root.position.x + Math.cos(angle) * distance,
          s.origin.y - root.position.y + t * (1 - t) * (0.21 + 0.091 * i),
          s.origin.z - root.position.z + Math.sin(angle) * distance,
        );
      }
    }
    this.mesh.visible = index > 0;
    if (index) {
      this.mesh.material.opacity = 0.64 * detail;
      this.mesh.quaternion.copy(root.quaternion).invert();
      attr.needsUpdate = true;
      this.mesh.geometry.setDrawRange(0, index);
    }
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
