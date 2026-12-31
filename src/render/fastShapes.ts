import * as T from 'three';

/**
 * three's own loops over a shape's points, for the plain case nearly every shape here is: three floats a point, nothing packed
 * or interleaved. Theirs go through a vector object and three getters for each point, which adds up to seconds behind the loading screen of a
 * phone. The sums are theirs, in their order, so that every number comes out the same to the last bit
 * (fastShapes.test.ts compares them). Everything else goes on to three's own.
 */
const { computeVertexNormals, normalizeNormals } = T.BufferGeometry.prototype;
const { applyMatrix4, applyNormalMatrix } = T.BufferAttribute.prototype;
const { setFromBufferAttribute } = T.Box3.prototype;
const { computeBoundingSphere } = T.BufferGeometry.prototype;

/** `at`'s numbers, if they are three plain floats a point. (Read once: on a phone, numbers that were let go come back for the asking.) */
function floats(at: T.BufferAttribute | T.InterleavedBufferAttribute | T.GLBufferAttribute | undefined): Float32Array | null {
  if (!at || !(at instanceof T.BufferAttribute) || at.itemSize !== 3 || at.normalized) return null;
  const { array } = at;
  return array instanceof Float32Array && array.length === at.count * 3 ? array : null;
}

T.BufferGeometry.prototype.normalizeNormals = function (this: T.BufferGeometry) {
  const n = floats(this.attributes.normal);
  if (!n) return normalizeNormals.call(this);
  for (let i = 0; i < n.length; i += 3) {
    const x = n[i], y = n[i + 1], z = n[i + 2], s = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    n[i] = x * s;
    n[i + 1] = y * s;
    n[i + 2] = z * s;
  }
};

T.BufferGeometry.prototype.computeVertexNormals = function (this: T.BufferGeometry) {
  const { position, normal } = this.attributes, p = floats(position), { index } = this, count = index ? index.count : position?.count;
  const kept = normal && normal.count === position?.count;
  if (!p || count % 3 || (kept && !floats(normal))) return computeVertexNormals.call(this);
  if (!kept) this.setAttribute('normal', new T.BufferAttribute(new Float32Array(p.length), 3));
  const n = this.attributes.normal.array as Float32Array;
  if (kept) n.fill(0);
  const of = index?.array;
  for (let i = 0; i < count; i += 3) {
    const a = 3 * (of ? of[i] : i), b = 3 * (of ? of[i + 1] : i + 1), c = 3 * (of ? of[i + 2] : i + 2);
    const bx = p[b], by = p[b + 1], bz = p[b + 2];
    const cbx = p[c] - bx, cby = p[c + 1] - by, cbz = p[c + 2] - bz, abx = p[a] - bx, aby = p[a + 1] - by, abz = p[a + 2] - bz;
    const x = cby * abz - cbz * aby, y = cbz * abx - cbx * abz, z = cbx * aby - cby * abx;
    if (!of) {
      n[a] = n[b] = n[c] = x;
      n[a + 1] = n[b + 1] = n[c + 1] = y;
      n[a + 2] = n[b + 2] = n[c + 2] = z;
      continue;
    }
    // (all three are read before one is written: a triangle that uses a point twice adds to it once, as in three)
    const ax = n[a] + x, ay = n[a + 1] + y, az = n[a + 2] + z, Bx = n[b] + x, By = n[b + 1] + y, Bz = n[b + 2] + z, cx = n[c] + x, cy = n[c + 1] + y, cz = n[c + 2] + z;
    n[a] = ax; n[a + 1] = ay; n[a + 2] = az;
    n[b] = Bx; n[b + 1] = By; n[b + 2] = Bz;
    n[c] = cx; n[c + 1] = cy; n[c + 2] = cz;
  }
  this.normalizeNormals();
  this.attributes.normal.needsUpdate = true;
};

T.BufferAttribute.prototype.applyMatrix4 = function (this: T.BufferAttribute, m: T.Matrix4) {
  const p = floats(this);
  if (!p) return applyMatrix4.call(this, m);
  const [a, b, c, d, e, f, g, h, i, j, k, l, q, r, s, t] = m.elements;
  for (let o = 0; o < p.length; o += 3) {
    const x = p[o], y = p[o + 1], z = p[o + 2], w = 1 / (d * x + h * y + l * z + t);
    p[o] = (a * x + e * y + i * z + q) * w;
    p[o + 1] = (b * x + f * y + j * z + r) * w;
    p[o + 2] = (c * x + g * y + k * z + s) * w;
  }
  return this;
};

T.BufferAttribute.prototype.applyNormalMatrix = function (this: T.BufferAttribute, m: T.Matrix3) {
  const n = floats(this);
  if (!n) return applyNormalMatrix.call(this, m);
  const [a, b, c, d, e, f, g, h, i] = m.elements;
  for (let o = 0; o < n.length; o += 3) {
    const u = n[o], v = n[o + 1], w = n[o + 2], x = a * u + d * v + g * w, y = b * u + e * v + h * w, z = c * u + f * v + i * w;
    const s = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    n[o] = x * s;
    n[o + 1] = y * s;
    n[o + 2] = z * s;
  }
  return this;
};

T.Box3.prototype.setFromBufferAttribute = function (this: T.Box3, at: T.BufferAttribute) {
  const p = floats(at);
  if (!p) return setFromBufferAttribute.call(this, at);
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
  }
  this.min.set(x0, y0, z0);
  this.max.set(x1, y1, z1);
  return this;
};

const box = new T.Box3();
T.BufferGeometry.prototype.computeBoundingSphere = function (this: T.BufferGeometry) {
  const p = this.morphAttributes.position ? null : floats(this.attributes.position);
  if (!p) return computeBoundingSphere.call(this);
  const { center } = this.boundingSphere ??= new T.Sphere();
  box.setFromBufferAttribute(this.attributes.position as T.BufferAttribute).getCenter(center);
  const { x, y, z } = center;
  let far = 0;
  for (let i = 0; i < p.length; i += 3) {
    const dx = x - p[i], dy = y - p[i + 1], dz = z - p[i + 2];
    far = Math.max(far, dx * dx + dy * dy + dz * dz);
  }
  this.boundingSphere.radius = Math.sqrt(far);
  if (Number.isNaN(this.boundingSphere.radius)) computeBoundingSphere.call(this); // (three says what is wrong)
};
