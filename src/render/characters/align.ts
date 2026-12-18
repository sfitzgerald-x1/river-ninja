import type * as T from 'three';

// Shortest arc between two (not necessarily unit) limb directions. Compute
// both lengths together; returning individual lengths and dots through the
// generic vector methods boxes numbers in the warmed pose loop on V8.
export function align(q: T.Quaternion, a: T.Vector3, b: T.Vector3) {
  const aa = a.x * a.x + a.y * a.y + a.z * a.z;
  const bb = b.x * b.x + b.y * b.y + b.z * b.z;
  const length = Math.sqrt(aa * bb);
  if (length === 0) return q.identity();
  const w = length + a.x * b.x + a.y * b.y + a.z * b.z;
  // For opposed vectors the cross product can't select a rotation axis.
  if (w < length * 1e-12) return q.setFromUnitVectors(a.normalize(), b.normalize());
  return q.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x, w).normalize();
}
