type Numbers = Float32Array | Float64Array | Uint8Array | Uint32Array;
type TypedArrayCtor<T> = new (length: number) => T;

/** A typed array that grows, for geometry of unknown size. A `number[]` costs 8 bytes an element, whatever it holds.
 *
 * `data` is longer than what was written: loop to `length`, not to `data.length`. Read it anew after a push, which may
 * replace it. Elements are rounded when stored. Accumulate in `Float64Array` whatever is read back and moved before it
 * is packed into float32; rounding twice would shift some vertices by a bit. */
export class GrowBuf<T extends Numbers> {
  data: T;
  length = 0;

  constructor(private readonly Ctor: TypedArrayCtor<T>, initialCapacity = 1024) {
    this.data = new Ctor(initialCapacity);
  }

  private grow(need: number) {
    let capacity = Math.max(1, this.data.length);
    while (capacity < need) capacity *= 2;
    const next = new this.Ctor(capacity);
    next.set(this.data.subarray(0, this.length));
    this.data = next;
  }

  /** Makes room for `n` more elements and returns the index of the first. */
  private extend(n: number) {
    const at = this.length, need = at + n;
    if (need > this.data.length) this.grow(need);
    this.length = need;
    return at;
  }

  // One method per size: a rest parameter would allocate an array on every call.
  push(a: number) {
    const i = this.extend(1), d: Numbers = this.data;
    d[i] = a;
  }

  push2(a: number, b: number) {
    const i = this.extend(2), d: Numbers = this.data;
    d[i] = a; d[i + 1] = b;
  }

  push3(a: number, b: number, c: number) {
    const i = this.extend(3), d: Numbers = this.data;
    d[i] = a; d[i + 1] = b; d[i + 2] = c;
  }

  push4(a: number, b: number, c: number, e: number) {
    const i = this.extend(4), d: Numbers = this.data;
    d[i] = a; d[i + 1] = b; d[i + 2] = c; d[i + 3] = e;
  }

  push6(a: number, b: number, c: number, e: number, f: number, g: number) {
    const i = this.extend(6), d: Numbers = this.data;
    d[i] = a; d[i + 1] = b; d[i + 2] = c; d[i + 3] = e; d[i + 4] = f; d[i + 5] = g;
  }

  /** Appends a whole list, such as a grid that later elements are mixed from. */
  append(values: ArrayLike<number>) {
    const at = this.extend(values.length);
    this.data.set(values, at);
  }

  /** The elements from `start` on, without a copy. Good until the next push. */
  view(start = 0): T {
    return this.data.subarray(start, this.length) as T;
  }

  /** A copy of exactly what was written. The buffer keeps its contents: drop it to free the spare capacity. */
  finish(): T {
    return this.data.slice(0, this.length) as T;
  }
}
