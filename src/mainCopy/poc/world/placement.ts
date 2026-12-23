// Walk-mode placement for the world POC: pure (core only, no three / DOM) so it can be unit-tested.
import { ThirdPersonCamera } from '../../core/camera';
import type { Level } from '../../core/contract';
import { dirFromYawPitch, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';

/** Bounded search sizes (every loop below has a fixed maximum iteration count). */
export const PLACEMENT_LIMITS = { rings: 40, ringStep: 1.5, yaws: 8, rayLength: 400 } as const;

/** Highest terrain on a 5 × 5 grid within `r` m of x/z (r ≤ 0: the terrain at x/z). */
export function terrainMax(phys: PhysicsWorld, x: number, z: number, r = 4): number {
  if (!(r > 0)) return phys.terrainHeight(x, z);
  let h = -Infinity;
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) h = Math.max(h, phys.terrainHeight(x - r + (i * r) / 2, z - r + (j * r) / 2));
  return h;
}

export interface FlyPose {
  position: Vec3;
  yaw: number;
  pitch: number;
}

/**
 * Where Tab drops the walker: the ground the fly camera looks at (or under it when the ray misses), searched outward in
 * rings for a spot inside the bounds with slope ≤ 35°, a free 1.9 m body, no hazard / deep water and a clear chase-camera
 * line; else the level start.
 */
export function walkerSpot(level: Level, phys: PhysicsWorld, fly: FlyPose): { pos: Vec3; yaw: number; fallback: boolean } {
  const L = PLACEMENT_LIMITS;
  const f = dirFromYawPitch(fly.yaw, fly.pitch);
  const far = { x: fly.position.x + f.x * L.rayLength, y: fly.position.y + f.y * L.rayLength, z: fly.position.z + f.z * L.rayLength };
  const hit = phys.raycast(fly.position, far);
  const c = hit ? hit.point : fly.position;
  const B = level.bounds;
  const hazards = level.zones.filter((zn) => zn.kind === 'deepWater' || zn.kind === 'killVolume');
  const cam = new ThirdPersonCamera();
  const r = 0.35 * 0.9;
  for (let ring = 0; ring <= L.rings; ring++) {
    const n = ring === 0 ? 1 : 8 + ring * 2;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const x = c.x + Math.cos(a) * ring * L.ringStep;
      const z = c.z + Math.sin(a) * ring * L.ringStep;
      if (x < B.min.x + 3 || x > B.max.x - 3 || z < B.min.z + 3 || z > B.max.z - 3) continue;
      const g = phys.groundHeight(x, z, (hit ? hit.point.y : phys.terrainHeight(x, z)) + 2);
      if (!g.solid && phys.terrain.slopeDeg(x, z) > 35) continue;
      let foot = g.y;
      for (const [dx, dz] of [
        [-r, -r],
        [r, -r],
        [-r, r],
        [r, r],
      ])
        foot = Math.max(foot, phys.groundHeight(x + dx, z + dz, g.y + 0.3).y);
      const pos = { x, y: foot + 0.02, z };
      const body = { min: { x: x - 0.35, y: pos.y, z: z - 0.35 }, max: { x: x + 0.35, y: pos.y + 1.9, z: z + 0.35 } };
      if (!phys.isFree(body)) continue;
      if (hazards.some((zn) => zn.box.min.x < body.max.x && zn.box.max.x > body.min.x && zn.box.min.y < body.max.y && zn.box.max.y > body.min.y && zn.box.min.z < body.max.z && zn.box.max.z > body.min.z)) continue;
      const w = phys.waterAt(x, z);
      if (w && w.surfaceY - pos.y > 0.8) continue;
      for (let yi = 0; yi < L.yaws; yi++) {
        const yaw = fly.yaw + (yi % 2 ? -1 : 1) * Math.ceil(yi / 2) * (Math.PI / 4);
        cam.snap(pos, yaw);
        const t = { x, y: pos.y + 1.5, z };
        const ideal = cam.position;
        if (!phys.raycast(t, { x: ideal.x + (ideal.x - t.x) * 0.15, y: ideal.y + (ideal.y - t.y) * 0.15, z: ideal.z + (ideal.z - t.z) * 0.15 })) return { pos, yaw, fallback: false };
      }
    }
  }
  return { pos: { ...level.spawns.player }, yaw: level.spawns.playerYaw, fallback: true };
}
