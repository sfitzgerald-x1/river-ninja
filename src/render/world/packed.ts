// A shape's directions, colours and texture places in small whole numbers. As floats they took 32 of a vertex's 45 bytes, twice: on the page and on the graphics chip.
import * as T from 'three';

/** `n` numbers a vertex (2 or 3), each 0..1 (`Uint16Array`, `Uint8Array`) or -1..1 (`Int8Array`, `Int16Array`), kept as shares of the type's largest. Out of that range nothing is packed: floats, as before.
 *  Three of them lie in a row of four: the chip reads whole words only. (As an attribute of four, a colour would bring an alpha, and another program.) */
export function packed(values: ArrayLike<number>, n: 2 | 3, As: Uint8ArrayConstructor | Uint16ArrayConstructor | Int8ArrayConstructor | Int16ArrayConstructor): T.BufferAttribute | T.InterleavedBufferAttribute {
  const low = As === Int8Array || As === Int16Array ? -1 : 0, most = As === Uint16Array ? 65535 : As === Int16Array ? 32767 : As === Uint8Array ? 255 : 127, row = n === 2 && As.BYTES_PER_ELEMENT === 2 ? 2 : 4;
  for (let i = 0; i < values.length; i++) if (!(values[i] >= low - 1e-6 && values[i] <= 1 + 1e-6)) return new T.Float32BufferAttribute(values as number[], n);
  const count = values.length / n, out = new As(count * row);
  for (let i = 0; i < count; i++) for (let k = 0; k < n; k++) out[i * row + k] = Math.round(Math.min(1, Math.max(low, values[i * n + k])) * most);
  return row === n ? new T.BufferAttribute(out, n, true) : new T.InterleavedBufferAttribute(new T.InterleavedBuffer(out, row), n, 0, true);
}

/** The ground's directions and colours, in all that share them (its blocks, and the views the ponds mirror). Sixteen bits for the directions too: with eight its long smooth slopes showed it. */
export function packGround(shapes: readonly T.BufferGeometry[]): void {
  const { normal, color } = shapes[0]?.attributes ?? {};
  if (!normal || !color) return;
  const small = { normal: packed(normal.array, 3, Int16Array), color: packed(color.array, 3, Uint16Array) };
  for (const g of shapes) if (g.attributes.normal === normal && g.attributes.color === color) g.setAttribute('normal', small.normal).setAttribute('color', small.color);
}
