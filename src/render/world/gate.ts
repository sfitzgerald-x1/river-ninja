import * as T from 'three';
import type { Box3 } from '../../core/math';
import { Forms } from './forms';

/** Visual only. GateController owns obstruction checks and the dynamic solid.
 * Slide into the wall pockets, never swing across the player's path. */
export class SlidingGate {
  readonly leaves: T.Mesh[];
  closed = false;
  private progress = 0;
  private axis: 'x' | 'z';
  private half: number;
  private middle: number;

  constructor({ min, max }: Box3, material: T.Material) {
    const w = max.x - min.x, d = max.z - min.z;
    this.axis = w >= d ? 'x' : 'z';
    this.half = Math.max(w, d) / 2;
    const center = new T.Vector3().addVectors(min, max).multiplyScalar(.5);
    this.middle = center[this.axis];
    const forms = new Forms();
    forms.door(this.half, max.y - min.y, Math.min(w, d));
    const left = forms.mesh(material);
    left.rotation.y = w >= d ? 0 : Math.PI / 2;
    left.position.copy(center);
    left.castShadow = left.receiveShadow = true;
    this.leaves = [left, left.clone()];
    this.place();
  }

  update(dt: number) {
    const p = T.MathUtils.clamp(this.progress + dt * (this.closed ? 4 : -4), 0, 1);
    if (p === this.progress) return;
    this.progress = p;
    this.place();
  }

  private place() {
    const offset = this.half * (1.5 - T.MathUtils.smoothstep(this.progress, 0, 1));
    this.leaves.forEach((leaf, i) => {
      leaf.position[this.axis] = this.middle + (i ? offset : -offset);
      leaf.visible = this.progress > 0;
    });
  }
}
