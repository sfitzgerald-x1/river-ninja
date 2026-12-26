import { describe, expect, it } from 'vitest';
import { GrowBuf } from './typedBuf';

type Numbers = Float32Array | Float64Array | Uint8Array | Uint32Array;
interface Kind { name: string; bytes: number; Ctor: new (values: ArrayLike<number>) => Numbers; make: () => GrowBuf<Numbers> }
// Made anew for each test, with room for two elements so that every test grows.
const kinds: Kind[] = [
  { name: 'Float32Array', bytes: 4, Ctor: Float32Array, make: () => new GrowBuf<Float32Array>(Float32Array, 2) },
  { name: 'Float64Array', bytes: 8, Ctor: Float64Array, make: () => new GrowBuf<Float64Array>(Float64Array, 2) },
  { name: 'Uint8Array', bytes: 1, Ctor: Uint8Array, make: () => new GrowBuf<Uint8Array>(Uint8Array, 2) },
  { name: 'Uint32Array', bytes: 4, Ctor: Uint32Array, make: () => new GrowBuf<Uint32Array>(Uint32Array, 2) },
];

describe.each(kinds)('GrowBuf of $name', ({ bytes, Ctor, make }) => {
  it('keeps the order of every push through several doublings', () => {
    const buf = make(), want: number[] = [];
    for (let i = 0; i < 20; i++) {
      buf.push(i); want.push(i);
      buf.push2(i + 1, i + 2); want.push(i + 1, i + 2);
      buf.push3(i + 3, i + 4, i + 5); want.push(i + 3, i + 4, i + 5);
      buf.push4(i + 6, i + 7, i + 8, i + 9); want.push(i + 6, i + 7, i + 8, i + 9);
      buf.push6(i + 10, i + 11, i + 12, i + 13, i + 14, i + 15); want.push(i + 10, i + 11, i + 12, i + 13, i + 14, i + 15);
      expect(buf.length).toBe(want.length);
    }
    expect(buf.data).toHaveLength(512); // 320 elements, from 2 by doubling
    expect(buf.finish()).toEqual(new Ctor(want));
  });

  it('changes elements in place and keeps the change when it grows', () => {
    const buf = make();
    buf.push2(1, 2);
    buf.data[1] += 40;
    buf.push(3);
    buf.data[0] = 7;
    expect(buf.finish()).toEqual(new Ctor([7, 42, 3]));
  });

  it('appends a whole list after what is there, and grows for it', () => {
    const buf = make();
    buf.push(1);
    buf.append([2, 3, 4, 5, 6]);
    buf.append(new Uint8Array([7, 8]));
    buf.append([]);
    buf.push(9);
    expect(buf.finish()).toEqual(new Ctor([1, 2, 3, 4, 5, 6, 7, 8, 9]));
  });

  it('finishes with an exact copy and keeps its own contents', () => {
    const buf = make();
    buf.push3(1, 2, 3);
    const out = buf.finish();
    expect(out).toBeInstanceOf(Ctor);
    expect(out).toHaveLength(3);
    expect(out.buffer.byteLength).toBe(3 * bytes);
    buf.data[0] = 9;
    expect(out[0]).toBe(1);
    expect(buf.length).toBe(3);
  });

  it('views what was written, not the spare room', () => {
    const buf = make();
    buf.push3(1, 2, 3);
    expect(buf.view()).toEqual(new Ctor([1, 2, 3]));
    expect(buf.view(1)).toEqual(new Ctor([2, 3]));
    expect(buf.view().buffer).toBe(buf.data.buffer);
  });

  it('handles nothing at all', () => {
    const buf = make();
    expect(buf.length).toBe(0);
    expect(buf.view()).toHaveLength(0);
    expect(buf.finish()).toEqual(new Ctor([]));
  });

  it('holds a large count', () => {
    const buf = make(), list: number[] = [];
    for (let i = 0; i < 300_000; i++) { buf.push(i); list.push(i); }
    const out = buf.finish(), want = new Ctor(list);
    expect(out).toHaveLength(list.length);
    let wrong = 0;
    for (let i = 0; i < list.length; i++) if (out[i] !== want[i]) wrong++;
    expect(wrong).toBe(0);
  });
});

it('grows from no capacity', () => {
  const buf = new GrowBuf<Uint32Array>(Uint32Array, 0);
  buf.push6(1, 2, 3, 4, 5, 6);
  expect(buf.finish()).toEqual(new Uint32Array([1, 2, 3, 4, 5, 6]));
});

it('wraps and truncates bytes and indices as a typed array made from a list does', () => {
  const odd = [-1, 256, 300.7, 1.9, -0.5, NaN, 2 ** 32 + 5];
  const bytes = new GrowBuf<Uint8Array>(Uint8Array, 1), words = new GrowBuf<Uint32Array>(Uint32Array, 1);
  for (const v of odd) { bytes.push(v); words.push(v); }
  expect(bytes.finish()).toEqual(new Uint8Array(odd));
  expect(words.finish()).toEqual(new Uint32Array(odd));
});

// Why Forms accumulates its points in float64.
it('moves points in place as a list does in float64, which float32 cannot', () => {
  const list: number[] = [];
  const wide = new GrowBuf<Float64Array>(Float64Array), narrow = new GrowBuf<Float32Array>(Float32Array);
  for (let i = 0; i < 10_000; i++) {
    const v = 100 + i * .0371;
    list.push(v); wide.push(v); narrow.push(v);
  }
  for (let i = 0; i < list.length; i++) {
    const shift = i * .00713;
    list[i] += shift; wide.data[i] += shift; narrow.data[i] += shift;
  }
  const want = new Float32Array(list);
  expect(new Float32Array(wide.view())).toEqual(want);
  expect(narrow.finish().some((v, i) => v !== want[i])).toBe(true);
});
