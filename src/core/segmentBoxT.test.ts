// PARITY PROOF FOR ZERO-ALLOC `segmentBoxT(o, d, b, pad = 0)` (Captain 8b459125):
// Bit-identical to `segmentBox(o, d, inflateBox(b, pad))?.t ?? -1` across 5,000 random cases + explicit edge cases
// (starts inside box, runs along a face, zero-length segment, near-parallel axis, positive & negative pad, inverted box).
import { describe, expect, it } from 'vitest';
import { box3, inflateBox, Rng, segmentBox, segmentBoxT, type Box3, type Vec3 } from './math';

function refT(o: Vec3, d: Vec3, b: Box3, pad = 0): number {
  const ib = pad === 0 ? b : inflateBox(b, pad);
  if (ib.min.x > ib.max.x || ib.min.y > ib.max.y || ib.min.z > ib.max.z) return -1;
  return segmentBox(o, d, ib)?.t ?? -1;
}

describe('segmentBoxT vs segmentBox + inflateBox parity (Captain 8b459125)', () => {
  it('1. 5,000 random segments, boxes, and pads (0, positive, valid negative, inverted negative) are bit-identical', () => {
    const rng = new Rng(20261225);
    let hits = 0, misses = 0, inverted = 0;
    for (let i = 0; i < 5000; i++) {
      const x0 = rng.range(-10, 10), y0 = rng.range(-5, 5), z0 = rng.range(-10, 10);
      const b = box3(x0, y0, z0, x0 + rng.range(0.3, 6), y0 + rng.range(0.3, 6), z0 + rng.range(0.3, 6));
      const cx = (b.min.x + b.max.x) * 0.5, cy = (b.min.y + b.max.y) * 0.5, cz = (b.min.z + b.max.z) * 0.5;
      const o: Vec3 = { x: cx + rng.range(-8, 8), y: cy + rng.range(-6, 6), z: cz + rng.range(-8, 8) };
      const aimAtBox = i % 2 === 0;
      const d: Vec3 = aimAtBox
        ? { x: cx - o.x + rng.range(-3, 3), y: cy - o.y + rng.range(-3, 3), z: cz - o.z + rng.range(-3, 3) }
        : { x: rng.range(-15, 15), y: rng.range(-10, 10), z: rng.range(-15, 15) };
      const mode = i % 5;
      const pad = mode === 0 ? 0 : mode === 1 ? rng.range(0.05, 1.5) : mode === 2 ? -rng.range(0.01, 0.09) : mode === 3 ? -rng.range(0.5, 4.0) : rng.range(-0.3, 0.8);
      const got = segmentBoxT(o, d, b, pad);
      const want = refT(o, d, b, pad);
      if (b.min.x - pad > b.max.x + pad || b.min.y - pad > b.max.y + pad || b.min.z - pad > b.max.z + pad) inverted++;
      else if (want >= 0) hits++;
      else misses++;
      expect(Object.is(got, want) || (got === 0 && want === 0), `case ${i} pad=${pad}`).toBe(true);
    }
    expect(hits).toBeGreaterThan(200);
    expect(misses).toBeGreaterThan(200);
    expect(inverted).toBeGreaterThan(200);
  });

  it('2. explicit edge cases: inside box, along each face, zero-length segment, near-parallel axis, negative pad', () => {
    const b = box3(0, 0, 0, 2, 2, 2);
    const cases: { name: string; o: Vec3; d: Vec3; pad?: number; expectT?: number }[] = [
      // Starts inside box -> t === 0
      { name: 'starts inside', o: { x: 1, y: 1, z: 1 }, d: { x: 5, y: 0, z: 0 }, expectT: 0 },
      // Zero-length segment inside -> t === 0; outside -> -1; on boundary -> 0
      { name: 'zero-length inside', o: { x: 1, y: 1, z: 1 }, d: { x: 0, y: 0, z: 0 }, expectT: 0 },
      { name: 'zero-length outside', o: { x: 3, y: 1, z: 1 }, d: { x: 0, y: 0, z: 0 }, expectT: -1 },
      { name: 'zero-length on corner', o: { x: 0, y: 0, z: 0 }, d: { x: 0, y: 0, z: 0 }, expectT: 0 },
      // Runs exactly along min/max faces
      { name: 'along x=0 face entering z', o: { x: 0, y: 1, z: -2 }, d: { x: 0, y: 0, z: 4 }, expectT: 0.5 },
      { name: 'along y=2 face', o: { x: -2, y: 2, z: 1 }, d: { x: 4, y: 0, z: 0 }, expectT: 0.5 },
      { name: 'along z=2 face outside y', o: { x: -2, y: 2.01, z: 2 }, d: { x: 4, y: 0, z: 0 }, expectT: -1 },
      // Near-parallel (|od| < 1e-12)
      { name: 'near-parallel inside', o: { x: 1, y: 1, z: -2 }, d: { x: 1e-14, y: -1e-14, z: 4 }, expectT: 0.5 },
      { name: 'near-parallel outside', o: { x: 2.1, y: 1, z: -2 }, d: { x: 1e-14, y: 0, z: 4 }, expectT: -1 },
      // Negative pad (valid shrunk box [0.5, 1.5])
      { name: 'negative pad hit shrunk box', o: { x: -0.5, y: 1, z: 1 }, d: { x: 2, y: 0, z: 0 }, pad: -0.5, expectT: 0.5 },
      { name: 'negative pad misses shrunk margin', o: { x: 0.25, y: 0.25, z: -1 }, d: { x: 0, y: 0, z: 4 }, pad: -0.5, expectT: -1 },
      // Negative pad that collapses box to a single point (lo === hi === 1)
      { name: 'negative pad exact point box hit', o: { x: 0, y: 1, z: 1 }, d: { x: 2, y: 0, z: 0 }, pad: -1.0, expectT: 0.5 },
      // Negative pad that inverts box (lo > hi) -> always -1 even on diagonal ray
      { name: 'negative pad inverted box returns -1', o: { x: -2, y: -2, z: -2 }, d: { x: 6, y: 6, z: 6 }, pad: -1.5, expectT: -1 },
    ];
    for (const c of cases) {
      const got = segmentBoxT(c.o, c.d, b, c.pad ?? 0);
      expect(got, c.name).toBe(refT(c.o, c.d, b, c.pad ?? 0));
      if (c.expectT !== undefined) expect(got, `${c.name} exact t`).toBeCloseTo(c.expectT, 12);
    }
  });
});
