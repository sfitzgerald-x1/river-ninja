import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { emptyCowl } from './emptyCowl';
import { joints, model } from './model';
import { lastSection, steel, stroke, templePitch } from './shogun';

it('narrows from the guard through the drying ink by at most 12% per section until the point', () => {
  const mesh = model('shogun', 'shogun', true);
  const { position, swatch, uv } = mesh.attributes;
  const widths = (dye: number) => {
    const rows: number[] = [];
    for (let i = 0; i < swatch.count; i++) {
      if (swatch.getY(i) !== dye) continue;
      if (uv.getX(i) === 0) rows.push(position.getY(i));
      if (uv.getX(i) === 0.5) rows[rows.length - 1] -= position.getY(i);
    }
    return rows;
  };
  const blade = widths(steel), ink = widths(stroke);
  mesh.dispose();
  expect(ink[0]).toBe(blade.at(-1));
  expect(ink.at(-1)).toBe(0);
  // At full retraction the penultimate ring and the ink root coincide.
  expect(ink[0] * lastSection.width).toBeCloseTo(blade.at(-2)!, 6);
  for (const close of [0, 0.25, 0.5, 0.75, 1]) {
    const scale = 1 + close * (lastSection.width - 1);
    const profile = blade.slice(0, -1).concat(ink.slice(0, -1).map(w => w * scale));
    for (let i = 1; i < profile.length; i++) {
      expect(profile[i]).toBeLessThanOrEqual(profile[i - 1] + 1e-7);
      expect(profile[i]).toBeGreaterThanOrEqual(profile[i - 1] * 0.88);
    }
  }
});

// Echoes change only the phantom wash. The two master builds select
// distinct steel swatches. The valley boss also uses straight steel (42).
const swords = [
  ['player', () => model('player'), 5, 4],
  ['red', () => model('ninja', 'blade'), 5, 4],
  ['phantom and echo', () => model('ninja', 'phantom'), 5, 4],
  ['white wanderer', () => model('ninja', 'wanderer'), 5, 4],
  ['heavy', () => model('ninja', 'heavy'), 5, 4],
  ['armoured heavy', () => model('ninja', 'heavy', true), 5, 4],
  ['Hollow Ronin', () => model('shogun', 'hollowRonin'), 5, 4],
  ['master Shogun', () => model('shogun', 'shogun'), 42, 4],
  ['temple master Shogun', () => model('shogun', 'shogun', true), steel, steel],
  ['valley Shogun', () => model('shogun'), 42, 4],
  ['wisp', () => model('ninja', 'wisp'), 2, 6],
  ['wraith', () => emptyCowl(false), 2, 6],
] as const;

it.each(swords)('%s steel follows the grip without reversing curvature', (_, build, flat, bevel) => {
  const g = build();
  const { position, swatch, uv } = g.attributes;
  // Brush.loft tilts each cross-section. Opposite vertices at the same V
  // cancel the actual half-width in both Y and Z, even at the point.
  function rail(color: number, u: number) {
    const points = new Map<number, Vector3>();
    for (let i = 0; i < position.count; i++) {
      if (joints[swatch.getX(i)] !== 'sword' || swatch.getY(i) !== color || uv.getX(i) !== u) continue;
      // The armoured heavy also has ivory trim on the pommel.
      if (position.getZ(i) > 0) points.set(uv.getY(i), new Vector3().fromBufferAttribute(position, i));
    }
    return points;
  }
  const face = rail(flat, 0),
    back = rail(flat, 0.5),
    edge = rail(bevel, 0);
  // Measure against the grip axis, not the chord to the ink socket.
  if (flat === steel) {
    const x = new Vector3(1, 0, 0);
    for (const side of [face, back, edge]) for (const p of side.values()) p.applyAxisAngle(x, -templePitch);
  }
  const rows = [...face.keys()].sort((a, b) => a - b);
  g.dispose();
  expect(rows.length).toBeGreaterThanOrEqual(3);
  expect(rows[0]).toBe(0);
  expect(rows.at(-1)).toBe(1);
  const eps = 1e-6;
  const line = rows.map((t) => {
    const centre = face.get(t)!.clone().lerp(back.get(t)!, 0.5);
    expect(Math.abs(centre.x)).toBeLessThan(eps);
    if (flat === 42 || t === 0) expect(Math.abs(centre.y)).toBeLessThan(eps);
    // The sharpened side is +Y (painted directly on U=0 for temple steel).
    expect(edge.get(t)!.y).toBeGreaterThan(centre.y);
    // At the point the wisp's two lofts meet with different tangents.
    if (flat !== 42 && t < 1) expect(edge.get(t)!.y + eps).toBeGreaterThanOrEqual(face.get(t)!.y);
    return centre;
  });
  if (flat !== 42) {
    let previous = 0; // grip tangent
    for (let i = 1; i < line.length; i++) {
      const dz = line[i].z - line[i - 1].z;
      expect(dz).toBeGreaterThan(0);
      const slope = (line[i].y - line[i - 1].y) / dz;
      expect(slope, `turn at ring ${i - 1}`).toBeLessThanOrEqual(previous + eps);
      // Allow the small first chord of a tangent curve (under one degree).
      if (i === 1) expect(Math.abs(slope)).toBeLessThan(0.017);
      previous = slope;
    }
    expect(line.at(-1)!.y).toBeLessThan(-eps);
  }
});
