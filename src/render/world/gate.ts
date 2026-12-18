import * as T from 'three';
import type { Box3 } from '../../core/math';
import { Forms } from './forms';
import { gateImpact } from './impact';

/** GateController is authoritative. Switch the whole opening synchronously;
 * only a dust/splatter shock and the recoil inside the wall pockets linger. */
export class SlidingGate {
  readonly leaves: T.Mesh[];
  readonly impact: ReturnType<typeof gateImpact>;
  private shut = false;
  private age = 1;
  private axis: 'x' | 'z';
  private half: number;
  private depth: number;
  private middle: number;
  private yaw: number;

  constructor({ min, max }: Box3, material: T.Material) {
    const w = max.x - min.x, d = max.z - min.z;
    this.axis = w >= d ? 'x' : 'z';
    this.half = Math.max(w, d) / 2;
    this.depth = Math.min(w, d);
    const center = new T.Vector3().addVectors(min, max).multiplyScalar(.5);
    this.middle = center[this.axis];
    const forms = new Forms();
    forms.door(this.half, max.y - min.y, this.depth);
    const left = forms.mesh(material);
    this.yaw = w >= d ? 0 : Math.PI / 2;
    left.position.copy(center);
    left.castShadow = left.receiveShadow = true;
    this.leaves = [left, left.clone()];
    this.impact = gateImpact(this.half * 2, max.y - min.y, this.depth);
    this.impact.position.copy(center).y = min.y;
    this.impact.rotation.y = this.yaw;
    this.place();
  }

  get closed() { return this.shut; }
  set closed(value: boolean) {
    if (this.shut === value) return;
    this.shut = value;
    this.age = 0;
    this.place();
  }

  update(dt: number) {
    if (this.age === 1 || dt <= 0) return;
    this.age = Math.min(1, this.age + dt / .32);
    this.place();
  }

  private place() {
    this.impact.visible = this.age < 1;
    this.impact.material.uniforms.opening.value = !this.shut;
    this.impact.material.uniforms.age.value = this.age;
    const angle = this.shut ? 0 : .136 * (1 - this.age) ** 2 * Math.cos(this.age * 10);
    // Compensate for the rotated depth. Even at peak recoil the nearest
    // corner is outside the passage. Closed leaves never leave the collider.
    const offset = this.shut ? this.half / 2 : this.half * 1.5 + Math.abs(Math.sin(angle)) * this.depth / 2;
    for (let i = 0; i < 2; i++) {
      const leaf = this.leaves[i], side = i ? 1 : -1;
      leaf.visible = this.shut || this.age < 1;
      leaf.position[this.axis] = this.middle + side * offset;
      leaf.rotation.y = this.yaw + side * angle;
    }
  }
}
