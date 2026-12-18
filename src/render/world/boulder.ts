import * as T from 'three';
import { Rng } from '../../core/math';

/** A fractured slab lofted through four offset courses. Playable rocks keep a
 * flush top to all four corners; only loose stones can shear and taper freely. */
export function boulder(w: number, h: number, d: number, seed: number, playable: boolean) {
  const rng = new Rng(seed), points: number[] = [], faces: number[] = [], patina: number[] = [];
  const count = playable ? 32 : 8, relief = Math.min(.096, w*.12, d*.12);
  const shear = rng.range(-.37,.37), pitch = rng.range(-.18,.18);
  const cut = Array.from({length: count}, () => rng.range(.76,1.06));
  // A different break height and depth for each corner. Follow the fault
  // through the lower courses instead of lofting four matching rectangles.
  const faults = Array.from({length: 4}, () => ({
    shoulder: rng.range(.54,.91), bite: rng.range(.21,.41), lean: rng.range(-.18,.18),
  }));
  for (let row = 0; row < 4; row++) {
    const t = [0,.36,.82,1][row];
    for (let j = 0; j < count; j++) {
      const a = j * 2 * Math.PI / count;
      const x = Math.cos(a), z = Math.sin(a), edge = Math.max(Math.abs(x),Math.abs(z));
      const corner = j % 8 === 4;
      let y = t;
      if (row === 1 || row === 2) y += x*.064 + rng.range(-.09,.09);
      if (playable) {
        const f = faults[Math.floor(j/8)], u = (j%8-4)/4;
        const chip = Math.max(0,1-Math.abs(u-f.lean)*1.63);
        const fracture = chip*f.bite*[.47,1,.78,0][row];
        const inset = row === 3 ? 0 : (fracture + (1-t)*rng.range(0,.075))*Math.min(w,d)*.5;
        if (row === 2) y = T.MathUtils.lerp(y,f.shoulder,chip);
        // The flat cap entirely covers the landing. Beneath it the split
        // courses pinch in and shear, most strongly at the corner faults.
        const r = relief * (row === 3 ? (corner ? 0 : rng.range(.14,.98)) : rng.range(-.72,.95));
        points.push(x/edge*(w*.5+r-inset), h*y, z/edge*(d*.5+r-inset));
        patina.push((1-chip)*rng.range(.16,.67) + (row === 1 ? .12 : 0));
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
