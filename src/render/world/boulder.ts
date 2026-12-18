import * as T from 'three';
import { Rng } from '../../core/math';

/** A fractured slab lofted through four offset courses. Playable rocks keep a
 * flush top to all four corners; only loose stones can shear and taper freely. */
export function boulder(w: number, h: number, d: number, seed: number, playable: boolean) {
  const rng = new Rng(seed), points: number[] = [], faces: number[] = [], patina: number[] = [];
  const count = playable ? 16 : 8, relief = Math.min(.096, w*.12, d*.12);
  const shear = rng.range(-.37,.37), pitch = rng.range(-.18,.18);
  const cut = Array.from({length: count}, () => rng.range(.76,1.06));
  for (let row = 0; row < 4; row++) {
    const t = [0,.36,.82,1][row];
    for (let j = 0; j < count; j++) {
      const a = j * 2 * Math.PI / count;
      const x = Math.cos(a), z = Math.sin(a), edge = Math.max(Math.abs(x),Math.abs(z));
      const corner = j % 4 === 2;
      let y = t;
      if (row === 1 || row === 2) y += x*.064 + rng.range(-.09,.09);
      if (playable) {
        // The upper rim flares between corners, never recedes inside the
        // landing. Keep a dark perimeter around a lighter, chipped oval crown.
        const r = row === 3 ? (corner ? 0 : relief*rng.range(.12,.99))
          : relief * (corner ? rng.range(-1,-.73) : rng.range(-.93,1));
        points.push(x / edge * (w*.5+r), h*y, z / edge * (d*.5+r));
        patina.push(row === 3 ? (corner ? 0 : rng.range(.11,.57)) : rng.range(.09,.63));
      } else {
        const r = [1,1.1,.94,.62][row] * cut[j] * rng.range(.87,1.08) / Math.sqrt(edge);
        points.push((x*r + shear*t)*w*.5, (y + pitch*x + rng.range(-.043,.043))*h, z*r*d*.5);
      }
      const i = row*count + j, k = row*count + (j+1)%count;
      if (row) faces.push(i-count, i, k, i-count, k, k-count);
      if (row === 3) faces.push(i, 4*count, k);
      if (row === 0) faces.push(i, k, 4*count+1);
    }
  }
  points.push(0, playable ? h : 1.13*h, 0, 0, 0, 0);
  const g = new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  if (playable) g.setAttribute('patina', new T.Float32BufferAttribute([...patina, 1, 0], 1));
  g.setIndex(faces);
  return g;
}
