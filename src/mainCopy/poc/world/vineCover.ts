// Archer cover of a vine climb, measured on the REAL climbing body (centre 0.35 m off the face, feet from the foot of
// the vine to the head at its top) with the archer's real shot: a clear sight line AND a clear ballistic arrow path
// (ARCHER arrowSpeed / arrowFlatTime / arrowGravity, aimed up to compensate the drop) from its chest to the body's
// chest, within ARCHER.maxRange in 3D. Test / POC only.
import type { EnemySpawn, Solid } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { ARCHER } from '../../mechanics/shared/tuning';

const CHEST = 0.6;

/** The free face's outward normal (x/z) of a thin vine column: the side away from its host. */
export function vineNormal(phys: PhysicsWorld, v: Solid): { x: number; z: number } {
  const b = v.box;
  const thinX = b.max.x - b.min.x <= b.max.z - b.min.z;
  const y = (b.min.y + b.max.y) / 2 + 1;
  const mx = (b.min.x + b.max.x) / 2;
  const mz = (b.min.z + b.max.z) / 2;
  const probe = (x: number, z: number) => phys.querySolids({ min: { x: x - 0.005, y: y - 0.005, z: z - 0.005 }, max: { x: x + 0.005, y: y + 0.005, z: z + 0.005 } }).some((o) => o.id !== v.id);
  if (thinX) return probe(b.min.x - 0.05, mz) ? { x: 1, z: 0 } : { x: -1, z: 0 };
  return probe(mx, b.min.z - 0.05) ? { x: 0, z: 1 } : { x: 0, z: -1 };
}

/** Climbing-body chest points along the whole climb (every 0.25 m of feet height). */
export function climbSamples(phys: PhysicsWorld, v: Solid): Vec3[] {
  const b = v.box;
  const n = vineNormal(phys, v);
  const face = n.x > 0 ? b.max.x : n.x < 0 ? b.min.x : n.z > 0 ? b.max.z : b.min.z;
  const mx = (b.min.x + b.max.x) / 2;
  const mz = (b.min.z + b.max.z) / 2;
  const r = BODY_SIZE.player.radius;
  const h = BODY_SIZE.player.height;
  const cx = n.x !== 0 ? face + n.x * r : mx;
  const cz = n.z !== 0 ? face + n.z * r : mz;
  const foot = phys.groundHeight(cx, cz, b.max.y - 0.5).y; // ground in front of the vine
  const g = Math.max(foot, phys.terrainHeight(cx, cz));
  const out: Vec3[] = [];
  for (let y = g; y <= b.max.y - h + 1e-6; y += 0.25) out.push({ x: cx, y: y + h * CHEST, z: cz });
  return out;
}

/** Does the archer's arrow, aimed to compensate its drop, fly clear from `a` to `t`? */
export function arrowClear(phys: PhysicsWorld, a: Vec3, t: Vec3): boolean {
  const d = Math.hypot(t.x - a.x, t.y - a.y, t.z - a.z);
  const T = d / ARCHER.arrowSpeed;
  const dropAt = (tau: number) => 0.5 * ARCHER.arrowGravity * Math.max(0, tau - ARCHER.arrowFlatTime) ** 2;
  const aim = { x: t.x - a.x, y: t.y + dropAt(T) - a.y, z: t.z - a.z };
  const l = Math.hypot(aim.x, aim.y, aim.z);
  const dir = { x: aim.x / l, y: aim.y / l, z: aim.z / l };
  const at = (tau: number): Vec3 => ({ x: a.x + dir.x * ARCHER.arrowSpeed * tau, y: a.y + dir.y * ARCHER.arrowSpeed * tau - dropAt(tau), z: a.z + dir.z * ARCHER.arrowSpeed * tau });
  const N = 12;
  let p = a;
  for (let i = 1; i <= N; i++) {
    const q = i === N ? t : at((T * i) / N);
    if (!phys.lineOfSight(p, q)) return false;
    p = q;
  }
  return true;
}

export interface Cover {
  /** Fraction of climb samples seen and shot within range. */
  frac: number;
  /** 3D range from the archer's chest to the nearest / farthest sample. */
  near: number;
  far: number;
  samples: number;
}

export function vineCover(phys: PhysicsWorld, v: Solid, archer: EnemySpawn): Cover {
  const a: Vec3 = { x: archer.pos.x, y: archer.pos.y + BODY_SIZE.ninja.height * CHEST, z: archer.pos.z };
  const pts = climbSamples(phys, v);
  let ok = 0;
  let near = Infinity;
  let far = 0;
  for (const t of pts) {
    const d = Math.hypot(t.x - a.x, t.y - a.y, t.z - a.z);
    near = Math.min(near, d);
    far = Math.max(far, d);
    if (d <= ARCHER.maxRange && phys.lineOfSight(a, t) && arrowClear(phys, a, t)) ok++;
  }
  return { frac: pts.length ? ok / pts.length : 0, near, far, samples: pts.length };
}
