import * as T from 'three';
import type { River } from '../../core/contract';
import { riverSample } from '../../core/physics';

// In a segment's frame, s is downstream distance and u is signed metres from
// the centreline. Clip the inside bank at the angle bisector, where the nearest
// segment changes. Outside the bend the nearest point is the joint itself.
type Section = { s: number; u: number };
function clip(polygon: Section[], distance: (p: Section) => number) {
  const out: Section[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = distance(a), db = distance(b);
    if (da >= 0) out.push(a);
    if (da * db < 0) {
      const f = da / (da - db);
      out.push({ s: a.s + (b.s - a.s) * f, u: a.u + (b.u - a.u) * f });
    }
  }
  return out;
}

export function riverGeometry(r: River) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [], falls: number[] = [];
  const tangents = r.points.slice(1).map((p, i) => new T.Vector2().subVectors(p, r.points[i]).normalize());
  const turns = tangents.map((v, i) => i ? Math.atan2(tangents[i - 1].cross(v), tangents[i - 1].dot(v)) : 0);
  let along = 0;
  for (let i = 0; i < tangents.length; i++) {
    const a = r.points[i], b = r.points[i + 1], t = tangents[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    const start = r.widths[i] / 2, end = r.widths[i + 1] / 2;
    const before = turns[i], after = turns[i + 1] ?? 0;
    function vertex(s: number, u: number) {
      const x = a.x + s * t.x - u * t.y, z = a.y + s * t.y + u * t.x;
      // At a shared bisector the two one-sided levels may differ. Sample an
      // infinitesimal step toward this segment rather than smearing that step
      // across the entire next reach. Caps project onto the endpoint.
      const sample = riverSample(r, x + u * t.y * 1e-8, z - u * t.x * 1e-8)!;
      positions.push(x, sample.surfaceY, z);
      uv.push(u / Math.max(1e-6, sample.halfWidth), along + T.MathUtils.clamp(s, 0, length));
    }
    // Match the shader's .74 normal-Y threshold. Only the sloping ribbons
    // can cascade: joint fans, end caps and vertical seams are ordinary water.
    const drop = r.surfaceY[i + 1] - r.surfaceY[i];
    const ribbon = length < .74 * Math.hypot(length, drop) ? falls : indices;
    for (const side of [-1, 1]) {
      // Split at u=0 so every segment keeps its full centreline, even at a sharp bend.
      let poly = [{ s: 0, u: 0 }, { s: 0, u: side * start }, { s: length, u: side * end }, { s: length, u: 0 }];
      poly = clip(poly, p => p.s - Math.tan(before / 2) * p.u);
      poly = clip(poly, p => length - p.s - Math.tan(after / 2) * p.u);
      const base = positions.length / 3;
      for (const p of poly) vertex(p.s, p.u);
      for (let k = 2; k < poly.length; k++) ribbon.push(base, base + k - 1, base + k);
    }
    function fan(s: number, radius: number, angle: number, turn: number) {
      const base = positions.length / 3;
      // Limit arc chord error to a few millimetres at gameplay widths.
      const steps = Math.max(2, Math.ceil(Math.abs(turn) * Math.sqrt(radius / .016)));
      vertex(s, 0);
      for (let k = 0; k <= steps; k++) {
        const theta = angle + turn * k / steps;
        vertex(s + radius * Math.cos(theta), radius * Math.sin(theta));
        if (k) indices.push(base, base + k, base + k + 1);
      }
    }
    if (!i) fan(0, start, Math.PI / 2, Math.PI);
    if (after) {
      fan(length, end, -Math.sign(after) * Math.PI / 2, after);
      // Across a sloped inside bend, the nearest-segment rule can jump in Y.
      // Stitch the two one-sided heights vertically along the shared bisector;
      // don't smear the step through either reach (or change its footprint).
      const nextLength = Math.hypot(r.points[i + 2].x - b.x, r.points[i + 2].y - b.y);
      const k = Math.abs(Math.tan(after / 2));
      // The projected distance into either reach is k * radius. Intersect
      // that line with both linearly varying widths and stop at the first bank.
      const radius = (width: number, len: number) => end / (1 + k * (end - width) / len);
      const reach = Math.min(radius(start, length), radius(r.widths[i + 2] / 2, nextLength));
      const u = Math.sign(after) * reach, inset = k * reach;
      if (end > 0 && inset > 0 && inset < Math.min(length, nextLength)) {
        const y = r.surfaceY[i + 1];
        const y0 = T.MathUtils.lerp(y, r.surfaceY[i], inset / length);
        const y1 = T.MathUtils.lerp(y, r.surfaceY[i + 2], inset / nextLength);
        if (Math.abs(y1 - y0) > .00001) {
          const x = b.x - inset * t.x - u * t.y, z = b.y - inset * t.y + u * t.x;
          const base = positions.length / 3;
          positions.push(b.x, y, b.y, x, y0, z, x, y1, z);
          uv.push(0, along + length, u / end, along + length - inset, u / end, along + length + inset);
          indices.push(base, base + 1, base + 2);
        }
      }
    }
    if (i === tangents.length - 1) fan(length, end, -Math.PI / 2, Math.PI);
    along += length;
  }
  const position = new T.Float32BufferAttribute(positions, 3), coords = new T.Float32BufferAttribute(uv, 2);
  return [indices, falls].map((index, cascade) => {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', position);
    geo.setAttribute('uv', coords);
    geo.setIndex(index);
    const box = geo.boundingBox = new T.Box3(), p = new T.Vector3();
    for (const i of index) box.expandByPoint(p.fromBufferAttribute(position, i));
    geo.boundingSphere = box.getBoundingSphere(new T.Sphere());
    return { geo, cascade: Boolean(cascade) };
  }).filter(({ geo }) => geo.index!.count);
}
