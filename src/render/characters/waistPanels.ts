import { Matrix3, Matrix4, Vector3, type BufferGeometry } from 'three';
import type { Joint } from './model';
import type { Rig } from './pose';

// Front left/right, then back left/right. Offhand carries the temple stroke.
export const armourSockets = ['topString', 'bottomString', 'arrow', 'bow'] as const;
export function quadrant(x: number, z: number) {
  return (z > 0 ? 0 : 2) + (x < 0 ? 1 : 0);
}

const limbs = ['thighL', 'thighR', 'shinL', 'shinR'] as const;

// One hinge per quadrant, but not one flat surface. A single plane
// cutting across a whole curved fan would raise both edges at rest.
export function sectors(i: number) {
  return [.19, .74, 1.38].map(a => new Vector3(
    (i % 2 ? -1 : 1) * Math.sin(a), .31, (i < 2 ? 1 : -1) * Math.cos(a),
  ).normalize());
}

export class WaistPanels {
  private readonly panels;
  private readonly legs;
  private readonly normalMatrix = new Matrix3();
  private readonly pivot = new Vector3();
  private readonly axis = new Vector3();
  private readonly base = new Vector3();
  private readonly normal = new Vector3();
  private readonly turn = new Matrix4();
  private readonly shift = new Vector3();

  constructor(g: BufferGeometry, joints: readonly Joint[]) {
    const { position, swatch } = g.attributes;
    this.panels = armourSockets.map((socket, i) => ({
      socket, planes: sectors(i).map(n => ({ n, origin: new Vector3(), normal: new Vector3(), d: Infinity })),
      pivot: new Vector3(i % 2 ? -.52 : .52, .315, i < 2 ? .52 : -.52),
      angle: 0, speed: 0,
    }));
    this.legs = limbs.map(joint => ({ joint, points: [] as Vector3[], posed: [] as Vector3[] }));
    const p = new Vector3();
    for (let i = 0; i < position.count; i++) {
      const joint = joints[swatch.getX(i)];
      const leg = this.legs.find(l => l.joint === joint);
      if (!leg || (joint.startsWith('shin') && position.getY(i) > .23)) continue;
      leg.points.push(new Vector3().fromBufferAttribute(position, i));
      leg.posed.push(new Vector3());
    }
    const index = g.index!;
    for (let i = 0; i < index.count; i += 3) {
      const panel = this.panels.find(a => a.socket === joints[swatch.getX(index.getX(i))]);
      if (!panel) continue;
      let best = -Infinity, face = panel.planes[0];
      for (const plane of panel.planes) {
        let d = Infinity;
        for (let j = 0; j < 3; j++) d = Math.min(d, p.fromBufferAttribute(position, index.getX(i + j)).dot(plane.n));
        if (d > best) { best = d; face = plane; }
      }
      face.d = Math.min(face.d, best);
    }
    for (const panel of this.panels) {
      panel.planes = panel.planes.filter(f => Number.isFinite(f.d));
      for (const f of panel.planes) f.origin.copy(f.n).multiplyScalar(f.d);
    }
  }

  reset() {
    for (const panel of this.panels) panel.angle = panel.speed = 0;
  }
  update(parts: Rig['parts'], dt: number) {
    const hips = parts.hips.matrixWorld;
    this.normalMatrix.getNormalMatrix(hips);
    for (const leg of this.legs) {
      const m = parts[leg.joint].matrixWorld;
      for (let i = 0; i < leg.points.length; i++) leg.posed[i].copy(leg.points[i]).applyMatrix4(m);
    }
    for (const panel of this.panels) {
      // Rotate after the belt's nonuniform scale, preserving plate rigidity.
      this.pivot.copy(panel.pivot).applyMatrix4(hips);
      this.base.set(panel.pivot.x, 0, panel.pivot.z).transformDirection(hips);
      this.axis.setFromMatrixColumn(hips, 1).crossVectors(this.base, this.axis).normalize();
      for (const f of panel.planes) {
        f.normal.copy(f.n).applyNormalMatrix(this.normalMatrix);
        f.d = this.shift.copy(f.origin).applyMatrix4(hips).sub(this.pivot).dot(f.normal);
      }
      // The leg raises the plates immediately; gravity brings them down.
      panel.speed += dt * 36;
      let angle = 0, lift = 0;
      const settling = Math.max(0, panel.angle - dt * panel.speed);
      for (let step = 0; step < 4; step++) {
        if (step === 3) angle = Math.max(angle, settling);
        this.turn.makeRotationAxis(this.axis, angle);
        const out = this.shift.copy(this.base).applyMatrix4(this.turn);
        lift = 0;
        for (const f of panel.planes) {
          const n = this.normal.copy(f.normal).applyMatrix4(this.turn);
          let reach = -Infinity;
          for (const leg of this.legs) {
            const points = leg.posed;
            for (let j = 0; j < points.length; j++) reach = Math.max(reach, points[j].dot(n));
          }
          lift = Math.max(lift, (reach + .002 - this.pivot.dot(n) - f.d) / out.dot(n));
        }
        if (step === 3 || (angle >= settling && lift <= 0)) break;
        if (lift <= 0) {
          // Only the residual gravity angle remains; check it once, without
          // feeding a high thigh's lift back into next frame's starting angle.
          step = 2;
        } else angle = Math.min(.55, angle + lift / .52);
      }
      if (angle >= panel.angle) panel.speed = 0;
      panel.angle = angle;
      // If the knee has risen above the pivot the laces lift with it.
      this.shift.multiplyScalar(lift).add(this.pivot).sub(this.normal.copy(this.pivot).applyMatrix4(this.turn));
      parts[panel.socket].matrixWorld.multiplyMatrices(this.turn.setPosition(this.shift), hips);
    }
  }
}
