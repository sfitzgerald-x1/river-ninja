import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { Forms } from './forms';

afterEach(() => { vi.restoreAllMocks(); });

const { solids } = makeTestLevel();
// Colours of its own: no other batch of this file has parsed them.
const palette = ['#010203', '#0a0b0c', '#7f8081', '#c0ffee', '#fefdfc'];

/** The placement as it was written with fresh objects for every piece. */
function fresh(g: T.BufferGeometry, origin: T.Vector3, yaw: number, scale: number,
  x: number, y: number, z: number, w: number, h: number, d: number, tilt: number) {
  const mat = new T.Matrix4().makeRotationY(yaw).scale(new T.Vector3().setScalar(scale));
  mat.setPosition(origin);
  mat.multiply(new T.Matrix4().makeRotationZ(tilt).scale(new T.Vector3(w, h, d)).setPosition(x, y, z));
  const a = g.attributes.position, out: number[] = [];
  for (let i = 0; i < a.count; i++) out.push(...new T.Vector3().fromBufferAttribute(a, i).applyMatrix4(mat).toArray());
  return out;
}
function bytes(color: string) {
  const c = new T.Color(color);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

/** Compares each piece at once, before a caller bends its points. */
class Checked extends Forms {
  pieces = 0;
  tinted = 0;
  protected override add(g: T.BufferGeometry, color: string, x: number, y: number, z: number,
    w: number, h: number, d: number, tilt = 0) {
    const inner = this as unknown as { colors: number[]; plasterRun: boolean };
    const start = this.points.length, tint = inner.colors.length;
    super.add(g, color, x, y, z, w, h, d, tilt);
    // toEqual would let -0 pass for 0; the arrays must match bit for bit.
    const want = fresh(g, this.origin, this.yaw, this.scale, x, y, z, w, h, d, tilt);
    const got = this.points.slice(start);
    if (got.length !== want.length || got.some((v, i) => !Object.is(v, want[i]))) throw Error(`piece ${this.pieces} moved`);
    if (!inner.plasterRun && !g.attributes.patina) {
      const rgb = bytes(color);
      for (let i = tint; i < inner.colors.length; i += 4) for (let k = 0; k < 3; k++)
        if (inner.colors[i + k] !== rgb[k]) throw Error(`${color} painted ${inner.colors.slice(i, i + 3)}`);
      this.tinted++;
    }
    this.pieces++;
  }
  put(color: string, yaw: number, scale: number, tilt: number) {
    this.origin.set(-31.7, 4.2, 188.3); this.yaw = yaw; this.scale = scale;
    this.box(color, .31, -1.7, 2.9, 1.3, .07, 4.1, tilt);
  }
}

it('places and paints every piece of the test range exactly as with fresh objects', () => {
  const forms = new Checked();
  for (const s of solids) forms.solid(s);
  expect(forms.pieces).toBeGreaterThan(solids.length);
  expect(forms.tinted).toBeGreaterThan(0);
  forms.geometry().dispose();
});

it('carries nothing over from the piece before: turned, scaled and tilted pieces in both orders', () => {
  const poses: [number, number, number][] = [[0, 1, 0], [1.1, .36, -.8], [-Math.PI / 2, 2.4, 0], [-0, 1, .46], [Math.PI, 0, 1]];
  const forms = new Checked();
  for (const [yaw, scale, tilt] of [...poses, ...[...poses].reverse()])
    for (const color of palette) forms.put(color, yaw, scale, tilt);
  expect(forms.pieces).toBe(2 * poses.length * palette.length);
  forms.geometry().dispose();
});

it('parses a colour once, however many pieces and batches use it', () => {
  class Plain extends Forms {
    put(color: string) { this.box(color, 0, 0, 0, 1, 1, 1); }
  }
  const parse = vi.spyOn(T.Color.prototype, 'setStyle');
  const colors = ['#123456', '#345612', '#561234'];
  for (let batch = 0; batch < 3; batch++) {
    const forms = new Plain();
    for (let i = 0; i < 100; i++) for (const color of colors) forms.put(color);
    forms.geometry().dispose();
  }
  for (const color of colors) expect(parse.mock.calls.filter(([style]) => style === color), color).toHaveLength(1);
});
