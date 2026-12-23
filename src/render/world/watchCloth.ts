import * as T from 'three';

export const watchHem = { front: 2.55, back: 1.18 };

/** One open-fronted field awning. X runs between the cedar poles; the
 * canvas falls away from the high front hem towards two short back poles.
 * Duplicate the winding for the lining, visible from below the fly. */
export function watchCloth() {
  const xyz: number[] = [], rgb: number[] = [], index: number[] = [];
  const tint = new T.Color();
  const scarlet = '#ad3222', border = '#652b28', gold = '#e4b567';
  const segments = 32;
  // Every strip samples the same seams; no gaps between the two colours.
  const row = (depth: number, drop: number, colour: string) => {
    for (let i=0; i<=segments; i++) {
      const u = i/segments, x = (u-.5)*3.8;
      const sag = Math.max(0, 1 - (x/1.78)**2);
      const ripple = Math.sin(26*u + depth*2) + .54*Math.sin(57*u);
      const y = T.MathUtils.lerp(watchHem.front, watchHem.back, depth) - .19*sag - .22*Math.sin(depth*Math.PI)
        + .042*ripple - drop*(1 + .11*Math.sin(u*19));
      xyz.push(x, y, 1.12 - 2.24*depth + drop*(.15 + .09*ripple));
      tint.set(colour).multiplyScalar(.94 + .14*ripple - .27*depth);
      rgb.push(tint.r, tint.g, tint.b);
    }
  };
  function strip(a: number, b: number, colour: string, flap = false) {
    const start = xyz.length/3;
    for (const t of [a,b]) row(flap ? 0 : t, flap ? t : 0, colour);
    for (let i=0; i<segments; i++) {
      const l = start+i, r = l+1, p = l+segments+1, q = p+1;
      index.push(l,r,p, p,r,q, l,p,r, p,q,r);
    }
  }
  strip(0,.055,border);
  strip(.055,.085,gold);
  for (let j=0; j<8; j++) strip(.085+j*.105,.085+(j+1)*.105,'#ddbb88');
  strip(.925,1,scarlet);
  strip(0,.26,scarlet,true);
  strip(.26,.30,gold,true);
  strip(.30,.37,border,true);
  const g = new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(rgb,3));
  g.setIndex(index);
  return g;
}
