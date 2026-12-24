import * as T from 'three';
import { expect, it } from 'vitest';
import { ThirdPersonCamera } from '../../core/camera';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world';
import { Forms } from './forms';
import { trail } from './paths';

// Retain each folded strip's real bounding box, including both tilted halves.
class Paper extends Forms {
  readonly pieces: T.Box3[] = [];
  protected override box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    if (color !== '#f4eadd') return;
    const start = this.points.length;
    super.box(color, x, y, z, w, h, d, tilt);
    this.pieces.push(new T.Box3().setFromArray(this.points.slice(start)));
  }
}

it('keeps folded paper out of the chase camera along the whole thousand-gates road', () => {
  const level = buildJourney(1), physics = new PhysicsWorld(level);
  const gates = level.decor.filter(d => d.kind === 'torii' && d.tag === 'tunnel');
  expect(gates.length).toBeGreaterThan(20);
  const paper = new Paper();
  for (const gate of gates) paper.decor(gate);
  const route = trail(level.paths!.find(p => p.id === 'thousand-gates-paving')!);
  const camera = new ThirdPersonCamera(), line = new T.Line3();
  const close = new T.Vector3(), centre = new T.Vector3();
  let sampled = 0, blocked = 0, worst = Infinity;
  const probe = (x: number, z: number, yaw: number) => {
    const feet = { x, y: physics.groundHeight(x, z).y, z };
    camera.snap(feet, yaw);
    camera.follow(feet, 1, physics);
    line.start.copy(camera.position);
    line.end.set(x, feet.y + 1.5, z);
    sampled++;
    for (const box of paper.pieces) {
      if (box.distanceToPoint(line.start) > 7) continue;
      line.closestPointToPoint(box.getCenter(centre), true, close);
      // Conservative: the whole tilted paper fits inside this sphere.
      const gap = centre.distanceTo(close) - centre.distanceTo(box.max);
      worst = Math.min(worst, gap);
      if (gap < .15) { blocked++; break; }
    }
  };
  probe(30.4, 334.8, Math.atan2(1, 2));
  for (let i = 1; i < route.length; ++i) {
    const a = route[i - 1], b = route[i], yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const n = Math.ceil(a.distanceTo(b) / .05);
    for (let j = 0; j < n; ++j) probe(T.MathUtils.lerp(a.x, b.x, j / n), T.MathUtils.lerp(a.z, b.z, j / n), yaw);
  }
  console.log({ gates: gates.length, sampled, blocked, worst });
  expect(blocked).toBe(0);
  expect(paper.pieces).toHaveLength(gates.length * 8);
}, 120_000);
