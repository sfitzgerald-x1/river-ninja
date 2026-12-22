// The sight test (seen.testkit.ts) on the game's own chase camera, against a look-at projection worked out another way.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { Rng, type Vec3 } from '../../core/math';
import { BODY_POINTS, inFrame, sees, seesPuff, type SightEye } from './seen.testkit';

const eyeOf = (cam: ThirdPersonCamera): SightEye => ({ pos: { ...cam.position }, forward: cam.forward(), yaw: cam.yaw, fov: cam.fov, aspect: 16 / 9 });
const chase = (yaw: number, feet: Vec3 = { x: 0, y: 0, z: 0 }) => {
  const cam = new ThirdPersonCamera();
  cam.snap(feet, yaw);
  for (let k = 0; k < 30; k++) cam.follow(feet, FIXED_DT, null);
  return cam;
};
const yes = () => true;

describe('CAN HE SEE THIS NINJA (seen.testkit)', () => {
  it('the frame is a look-at camera\'s: 4,000 random points, every camera yaw, pitch and place', () => {
    const rng = new Rng(71);
    let inside = 0;
    for (let k = 0; k < 4000; k++) {
      const cam = chase(rng.range(-Math.PI, Math.PI), { x: rng.range(-50, 50), y: rng.range(0, 60), z: rng.range(-50, 50) });
      cam.pitch = rng.range(-1, 0.5);
      cam.follow({ x: 0, y: 5, z: 0 }, FIXED_DT, null);
      const eye = eyeOf(cam);
      const q = { x: eye.pos.x + rng.range(-15, 15), y: eye.pos.y + rng.range(-8, 8), z: eye.pos.z + rng.range(-15, 15) };
      // a look-at basis from the rig's TARGET and the world's up (no yaw, no `forward`), then the angles off its axis
      const sub = (a: Vec3, b: Vec3) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
      const cross = (a: Vec3, b: Vec3) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
      const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
      const unit = (a: Vec3) => { const l = Math.hypot(a.x, a.y, a.z); return { x: a.x / l, y: a.y / l, z: a.z / l }; };
      const ax = unit(sub(cam.target, cam.position)), right = unit(cross(ax, { x: 0, y: 1, z: 0 })), up = cross(right, ax), d = sub(q, cam.position);
      const deep = dot(d, ax);
      if (Math.abs(deep) < 0.2) continue; // (at the lens itself)
      const half = (cam.fov * Math.PI) / 360, wide = Math.atan(Math.tan(half) * (16 / 9));
      const h = Math.atan2(Math.abs(dot(d, right)), deep), v = Math.atan2(Math.abs(dot(d, up)), deep);
      if (Math.min(Math.abs(h - wide), Math.abs(v - half)) < 1e-9) continue; // (on the very edge)
      const want = h < wide && v < half;
      expect(inFrame(eye, q), `point ${k}`).toBe(want);
      if (want) inside++;
    }
    expect(inside).toBeGreaterThan(300);
  });
  it('ahead of him: seen; behind the camera: not; gone (presence 0): not; behind a wall: not; its head over a low wall: seen', () => {
    for (const yaw of [0, 1.3, -2.6]) {
      const eye = eyeOf(chase(yaw)), at = (d: number): Vec3 => ({ x: Math.sin(yaw) * d, y: 0, z: Math.cos(yaw) * d });
      expect(sees({ enemy: { pos: at(6), presence: 1 }, eye, clear: yes })).toBe(true);
      expect(sees({ enemy: { pos: at(-9), presence: 1 }, eye, clear: yes })).toBe(false);
      expect(sees({ enemy: { pos: at(6), presence: 0 }, eye, clear: yes })).toBe(false);
      expect(sees({ enemy: { pos: at(6), presence: 1 }, eye, clear: () => false })).toBe(false);
      expect(sees({ enemy: { pos: at(6), presence: 1 }, eye, clear: (q) => q.y > 1.5 })).toBe(true);
      expect(seesPuff({ eye, clear: yes }, at(6))).toBe(true);
      expect(seesPuff({ eye, clear: yes }, at(-9))).toBe(false);
    }
    expect([...BODY_POINTS]).toEqual([0.1, 0.9, 1.3, 1.65]);
  });
});
