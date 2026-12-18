import { Rng } from '../../core/math';
import { brush, dab, wash, type Ctx } from '../../render/ink';

// The title is a small stroke alphabet, not a system font. Each pair of points
// has a starting pressure, a release pressure and a signed curvature.
type Pull = [number, number, number, number, number, number, number?];
const alphabet: Record<string, Pull[]> = {
  R: [[16,2,9,91,21,8,1], [-3,16,54,0,14,19,-4], [51,0,53,32,19,13,-13], [59,28,8,51,14,4,-4], [24,42,79,102,23,1,6]],
  I: [[23,1,9,89,22,12,2]],
  V: [[6,0,23,88,22,12,0], [21,86,71,-9,14,4,-4]],
  E: [[15,0,7,84,21,14,2], [-2,15,73,-5,17,2,1], [10,47,55,32,14,4,0], [0,85,70,68,20,1,-2]],
  N: [[12,15,3,90,14,6,-3], [6,-4,54,87,24,10,4], [52,90,71,-9,12,7,-3]],
  J: [[44,0,33,73,23,16,-3], [37,69,-19,51,17,3,-21]],
  A: [[-4,88,41,-2,17,6,-3], [40,0,65,86,17,23,2], [-10,64,85,40,13,0,0]],
};

export function lettering(c: Ctx) {
  const r = new Rng(9001), ink = '#130f0f', scarlet = '#bb2419';
  function word(text: string, x: number, y: number, spacing: number[], scale: number) {
    c.save(); c.translate(x, y); c.scale(scale, scale); c.transform(1, 0, -0.08, 1, 0, 0);
    for (const [i, letter] of [...text].entries()) {
      for (const [a,b,u,v,w,end,k=0] of alphabet[letter]) {
        brush(c, r, ink, a,b,u,v,w,end,k);
        // Broken, lightly loaded bristles run past the body of each letter.
        for (let j=0;j<16;j++) {
          const h = r.range(-.54,.54), length = Math.hypot(v-b,u-a);
          const nx = (b-v)/length, ny = (u-a)/length, tip = r.range(0, .11);
          brush(c,r,ink,a+nx*w*h,b+ny*w*h,u+nx*end*h+(u-a)*tip,v+ny*end*h+(v-b)*tip,r.range(.5,2),.1,k,.47);
        }
      }
      c.translate(spacing[i],r.range(-3.5,3.5));
    }
    c.restore();
  }
  c.save(); c.translate(971, 134); c.rotate(-.087);
  c.save(); c.scale(1,.62);
  const mist = c.createRadialGradient(0, 0, 126, 0, 0, 330);
  mist.addColorStop(0, '#fbf5e9e6'); mist.addColorStop(.42, '#fbf5e9bd'); mist.addColorStop(1, '#fbf5e900');
  dab(c,0,0,350,350,mist); c.restore();
  word('RIVER', -109, -78, [82,42,82,79,0], .68);
  word('NINJA', -152, 4, [84,45,93,62,0], .92);
  brush(c,r,scarlet,-190,117,176,98,2,7,-6);
  brush(c,r,scarlet,-121,114,108,90,8,1,-4);
  // Vermilion square seal cut with the three currents of 川 (river).
  c.translate(161,-33); c.rotate(.18);
  wash(c,r,scarlet,[[-20,-20],[20,-20],[20,20],[-20,20]],1.3);
  for (const x of [-10,0,10]) brush(c,r,'#fff1d8',x,-13,x===-10?-14:x,13,4,2.3,x===-10?-2:0);
  c.restore();
}
