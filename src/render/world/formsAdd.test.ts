import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { palaceLift } from '../../world/journey/palace/courtData';
import { courtCourses } from './courtCoping';
import { escarpments } from './escarpment';
import { Forms, gateBridge } from './forms';
import * as gardenArt from './gardenBundle';
import type { LooseSpans } from './looseCover';
import { WalkingPaths } from './paths';
import type { GrowBuf } from './typedBuf';
import { vineRoutes } from './vines';
import { Waymarks } from './waymarks';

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
    const inner = this as unknown as { colors: GrowBuf<Uint8Array>; plasterRun: boolean };
    const start = this.points.length, tint = inner.colors.length;
    super.add(g, color, x, y, z, w, h, d, tilt);
    // toEqual would let -0 pass for 0; the arrays must match bit for bit.
    const want = fresh(g, this.origin, this.yaw, this.scale, x, y, z, w, h, d, tilt);
    const got = this.points.view(start);
    if (got.length !== want.length || got.some((v, i) => !Object.is(v, want[i]))) throw Error(`piece ${this.pieces} moved`);
    if (!inner.plasterRun && !g.attributes.patina) {
      const rgb = bytes(color);
      for (let i = tint; i < inner.colors.length; i += 4) for (let k = 0; k < 3; k++)
        if (inner.colors.data[i + k] !== rgb[k]) throw Error(`${color} painted ${inner.colors.data.slice(i, i + 3)}`);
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

/** The accumulator as it was before GrowBuf: a plain list of float64 numbers. */
class List {
  readonly data: number[] = [];
  get length() { return this.data.length; }
  private readonly add = (...v: number[]) => { this.data.push(...v); };
  push = this.add; push2 = this.add; push3 = this.add; push4 = this.add; push6 = this.add;
}
interface Lists { points: List; colors: List; indices: List; loose: LooseSpans }

/** The same kit over plain lists, packed as `geometry()` used to pack them. */
class Listed extends Waymarks {
  constructor(winter: boolean, cover: T.Box3[]) { super(winter, cover); this.restart(); }
  private restart() {
    const lists = this as unknown as Lists;
    lists.points = new List(); lists.colors = new List(); lists.indices = new List();
  }
  override geometry() {
    const { points, colors, indices, loose } = this as unknown as Lists, g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(points.data, 3));
    g.setAttribute('color', new T.Uint8BufferAttribute(colors.data, 4, true));
    g.setIndex(indices.data);
    loose.write(g);
    this.restart();
    return g;
  }
}

function sameBytes(a: T.TypedArray, b: T.TypedArray, name: string) {
  if (a.constructor !== b.constructor) throw Error(`${name}: ${a.constructor.name}, was ${b.constructor.name}`);
  if (a.length !== b.length) throw Error(`${name}: ${a.length} elements, were ${b.length}`);
  const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) throw Error(`${name}: byte ${i} of ${x.length} differs`);
}
function sameGeometry(a: T.BufferGeometry, b: T.BufferGeometry, name: string) {
  expect(Object.keys(a.attributes), name).toEqual(Object.keys(b.attributes));
  for (const key in a.attributes) {
    const p = a.attributes[key], q = b.attributes[key];
    expect([p.itemSize, p.normalized], `${name} ${key}`).toEqual([q.itemSize, q.normalized]);
    sameBytes(p.array, q.array, `${name} ${key}`);
  }
  sameBytes(a.index!.array, b.index!.array, `${name} index`);
  expect(a.groups, name).toEqual(b.groups);
  expect(a.drawRange, name).toEqual(b.drawRange);
}

it('packs the whole journey bit for bit as plain lists did', () => {
  const level = buildJourney(1), ground = new Heightfield(level.terrain);
  const { walls } = vineRoutes(courtCourses(level.solids), level.zones);
  // As in index.ts: one batch for each cell of 64 m.
  const cells = new Map<string, ((f: Waymarks) => void)[]>();
  const batch = (p: { x: number; z: number }, draw: (f: Waymarks) => void) => {
    const key = `${Math.floor(p.x / 64)},${Math.floor(p.z / 64)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(draw);
  };
  for (const s of walls) batch(s.box.min, f => {
    f.solid(s, ground);
    if (s.tag === 'rock' || s.tag === 'cliff' || s.tag === 'outcrop') f.scree(s, ground);
    if (s.material === 'rock') f.moss(s, ground);
  });
  for (const d of level.decor) batch(d.pos, f => {
    if (d.kind === 'routeMarker') f.marker(d, walls);
    else f.markProp(() => f.decor(d, ground, walls), d, level.solids);
    if (d.kind === 'blossom') f.roots(d.pos.x, d.pos.z, .5, d.seed, ground);
    f.shingle([{ x: d.pos.x, z: d.pos.z, size: .4 }], ground);
  });
  for (const z of level.zones) if (z.kind === 'climb' && z.tag !== 'vine') batch(z.box.min, f => f.ladder(z));
  for (const fall of level.falls ?? []) batch(fall.lip, f => f.spillBanks(fall, ground));
  for (const face of escarpments(level, new WalkingPaths(level.paths)).faces) batch(face, f => f.escarpment(face, ground));
  for (const id of ['stream-bridge', 'fork-footbridge'] as const) {
    const span = gateBridge(level, id);
    if (span) batch(span.deck.points[0], f => f.streamBridge(span.deck, span.slice, ground, span.sill));
  }

  const roofs: T.Box3[] = [], oldRoofs: T.Box3[] = [];
  const forms = new Waymarks(true, roofs), old = new Listed(true, oldRoofs);
  for (const f of [forms, old]) {
    if (walls.some(s => s.tag === 'pagoda-stair')) f.dressTempleCourt(walls, gardenArt, palaceLift(level));
    f.dressForest(walls, level.paths);
    f.palaceCourt = walls.some(s => s.tag === 'palace-tower');
    f.palaceCrowned = walls.some(s => s.tag === 'palace-crown');
    f.sunkenCourt = walls.some(s => s.tag === 'ronin-terrace');
    for (const fort of level.forts) if (fort.gate) f.gateOpenings.push(fort.gate);
  }
  let vertices = 0;
  for (const [cell, draws] of cells) {
    for (const draw of draws) { draw(forms); draw(old); }
    const a = forms.geometry(), b = old.geometry();
    sameGeometry(a, b, `cell ${cell}`);
    vertices += a.attributes.position.count;
    a.dispose(); b.dispose();
  }
  expect(vertices).toBeGreaterThan(100_000);
  // What was read from the accumulators on the way: the props' bounds and spans, and the roofs' strips.
  expect(forms.props.length).toBeGreaterThan(0);
  expect(forms.props).toEqual(old.props);
  expect(roofs.length).toBeGreaterThan(0);
  expect(roofs).toEqual(oldRoofs);
}, 180_000);

it('gives an index 16 or 32 bits by the same rule as a plain list', () => {
  // Vertices of a single piece, so that the highest index is its last vertex.
  const piece = (count: number) => new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(3 * count), 3));
  const widths = [0, 3, 65535, 65536].map(count => {
    const forms = new Waymarks(false, []), old = new Listed(false, []);
    if (count) for (const f of [forms, old]) f.litter(piece(count));
    const a = forms.geometry(), b = old.geometry();
    sameGeometry(a, b, `${count} vertices`);
    return a.index!.array.BYTES_PER_ELEMENT;
  });
  expect(widths).toEqual([2, 2, 2, 4]);
});
