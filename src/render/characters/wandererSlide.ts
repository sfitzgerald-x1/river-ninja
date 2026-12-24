import * as T from 'three';
import { smoothstep } from '../../core/math';
import type { Rig } from './pose';

// The shell carries the actor along the path. Pose in that frame, never
// integrate another velocity here: a seek or a held frame has the same cut.
export class WandererSlide {
  private readonly target = new T.Vector3();
  private readonly turn = new T.Matrix4();
  private cut = 0;
  private high = false;
  low = 0;
  private coil = 0;

  sample(s: number, ash: boolean) {
    this.high = ash;
    this.coil = 1 - smoothstep(0, .4, s);
    this.cut = smoothstep(.4, .75, s);
    this.low = 1 - smoothstep(.75, 1.15, s);
    return this;
  }

  sink(r: Rig) {
    const h = this.low, hips = r.parts.hips.matrixWorld;
    r.scene.rotateZ(-.265 * h);
    r.scene.rotateX(.718 * h);
    r.scene.rotateY((.35 - .64 * this.cut) * h);
    r.scene.updateMatrixWorld(true);
    this.target.setFromMatrixPosition(hips);
    r.scene.position.x -= this.target.x * h;
    r.scene.position.y += (.375 - this.target.y) * h;
    r.scene.position.z += (-.104 - this.target.z) * h;
    r.scene.updateMatrixWorld(true);
  }

  legs(rear: number, ankle: T.Vector3, pole: T.Vector3, yaw: number) {
    const h = this.low;
    if (rear) {
      ankle.lerp(this.target.set(.316, .108, -.325), h);
      pole.lerp(this.target.set(.87, -.37 + .17 * this.cut, 1), h);
      return yaw + (1.32 - yaw) * h;
    }
    ankle.lerp(this.target.set(-.208, .108, .592), h);
    pole.lerp(this.target.set(-.34, .94, 1), h);
    return yaw * (1 - h);
  }

  dress(r: Rig) {
    const h = this.low;
    const hat = r.parts.hood.matrixWorld;
    hat.multiply(this.turn.makeRotationX((.106 + .074 * this.coil) * h));
    // Fold the full hakama above the planted knee instead of letting
    // its long standing hem run through the snow.
    r.parts.thighL.matrixWorld.scale(this.target.set(1 - .17 * h, 1 - .181 * h, 1 - .17 * h));
    r.parts.hips.matrixWorld.scale(this.target.set(1, 1 - .32 * h, 1));
  }

  skim(hand: T.Vector3) {
    hand.lerp(this.target.set(.536, .134, .142), this.low);
  }

  belt(mouth: T.Vector3, waist: number) {
    mouth.lerp(this.target.set(.32, waist + .074, .04), this.low);
  }

  grip(hand: T.Vector3) {
    const u = this.cut;
    hand.lerp(this.target.set(.085 - .78 * u, this.high ? .518 + .286 * u : .487 - .083 * u,
      .71 - .44 * u + .263 * Math.sin(Math.PI * u)), this.low);
    // Lift around the outside of the brim on the way back to guard.
    hand.z += .16 * Math.sin(Math.PI * this.low);
  }

  sweep(handle: T.Matrix4, bearing: number, pitch: number) {
    const h = this.low;
    const lift = this.high ? -.055 - .198 * this.cut : .22;
    handle.makeRotationY(bearing + h * (1.18 - .375 * this.coil - 2.76 * this.cut - bearing))
      // Return first across the chest and only then lift past the rim.
      .multiply(this.turn.makeRotationX(pitch + h * (lift - pitch) + (this.high ? .49 : .39) * Math.sin(Math.PI * h)));
  }
}
