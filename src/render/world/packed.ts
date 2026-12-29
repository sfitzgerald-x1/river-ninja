// A shape's directions, colours and texture places in small whole numbers. As floats they took 32 of a vertex's 45 bytes, twice: on the page and on the graphics chip.
import * as T from 'three';

/** `n` numbers a vertex (2 or 3), each 0..1 (`Uint16Array`, `Uint8Array`) or -1..1 (`Int8Array`), kept as shares of the type's largest. Out of that range nothing is packed: floats, as before.
 *  Three of them lie in a row of four: the chip reads whole words only. (As an attribute of four, a colour would bring an alpha, and another program.) */
export function packed(values: ArrayLike<number>, n: 2 | 3, As: Uint8ArrayConstructor | Uint16ArrayConstructor | Int8ArrayConstructor): T.BufferAttribute | T.InterleavedBufferAttribute {
  const low = As === Int8Array ? -1 : 0, most = As === Uint16Array ? 65535 : As === Uint8Array ? 255 : 127, row = n === 2 && As === Uint16Array ? 2 : 4;
  for (let i = 0; i < values.length; i++) if (!(values[i] >= low - 1e-6 && values[i] <= 1 + 1e-6)) return new T.Float32BufferAttribute(values as number[], n);
  const count = values.length / n, out = new As(count * row);
  for (let i = 0; i < count; i++) for (let k = 0; k < n; k++) out[i * row + k] = Math.round(Math.min(1, Math.max(low, values[i * n + k])) * most);
  return row === n ? new T.BufferAttribute(out, n, true) : new T.InterleavedBufferAttribute(new T.InterleavedBuffer(out, row), n, 0, true);
}
