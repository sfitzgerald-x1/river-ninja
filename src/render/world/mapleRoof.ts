import { MAPLE_HALL as hall } from '../../world/journey/palace/mapleHallData';
import { WatchBrush, type Point } from './watchBrush';

/** Four swept pitches over the stepped, slide-off roof. The long sides
 * share their last rib with the hips. Only the outermost tips rise again. */
export function mapleRoof(near: boolean) {
  const b = new WatchBrush(near), r = b.random, o = hall.roof;
  const half = o.wide*o.courses + o.ridge/2, long = (hall.z1-hall.z0)/2 + o.over;
  const crest = long - half + .46, rise = o.up*o.courses;
  const rows = near ? 8 : 4, lip = o.first-.25;
  // The kick at the corner dies out before the second course. The ridge
  // ends rise on their own, with room for the curved ridge tile above.
  const y = (u: number, t: number) => lip + .22*t + (rise-.16)*t*t
    + (.04 + (o.tip.top-lip-.08)*(1-t)**9 + .10*t**9)*Math.abs(u)**10;
  type Surface = (u: number, t: number) => Point;
  const lower = ([x,h,z]: Point, d: number):Point => [x,h-d,z];
  function pitch(fn: Surface, n: number, reverse: boolean) {
    const face = (color: string, a: Point, c: Point, d: Point, e: Point) => {
      if (reverse) b.face(color, 1, e, d, c, a); else b.face(color, 1, a, c, d, e);
    };
    for (let i = 0; i < n; i++) {
      const u = i*2/n-1, v = (i+1)*2/n-1;
      const a = fn(u, 0), c = fn(v, 0);
      face('#242733', lower(a,.24), lower(c,.24), c, a);
      face('#946045', lower(a,.32), lower(c,.32), lower(c,.24), lower(a,.24));
      // A sloping cedar soffit returns from the curled lip to the ceiling.
      const inner = (u:number):Point => { const [x,,z]=fn(u,.24); return [x,0,z]; };
      face('#996345', lower(c,.32),lower(a,.32),inner(u),inner(v));
      for (let j = 0; j < rows; j++) {
        const t = j/rows, k = (j+1)/rows;
        const p = fn(u, t), q = fn(u, k);
        face(near && r.chance(.22) ? '#516276' : '#414e5e', p, fn(v, t), fn(v, k), q);
        if (near && j < rows-1 && i%2 === 0) {
          const rib = (v: number, h: number) => lower(fn(v,h),-.026);
          face('#657887', rib(u,t), rib(u+.008,t), rib(u+.008,k), rib(u,k));
        }
      }
    }
  }
  // Broken drifts hang a little over the lip. Put the colour on the
  // outward face as well as the top so the leaves read from the lawn.
  function gutter(fn:Surface, side:number) {
    for (const at of [-.82,-.68,-.39,-.19,-.11,.12,.36,.65,.78]) {
      for (let i=0; i<6; i++) {
        const u=at+r.range(-.082,.082), [x,h,z]=fn(u,0), size=r.range(.13,.31);
        const shift=side*r.range(.027,.093);
        b.disc(x-side*(size-.097),z,size,h-.115,h+r.range(.04,.148),r.pick(['#a3b75c','#9ba343','#829447','#b2a84c']),5,'top');
        const w=r.range(.09,.2), top=h+r.range(.068,.17);
        const stem:Point=[x+shift,h-.03,z], tip:Point=[x+shift,top,z+w*.3];
        const leaf=r.pick(['#ff5a24','#da3017','#ff9926','#e53d17']);
        for (const s of [-1,1]) b.face(leaf,1,stem,[x+shift,top-.034,z+s*w],[x+shift,top-.082,z+s*w*.37],tip);
      }
    }
  }
  for (const s of [-1, 1]) {
    const main: Surface = (u,t) => [s*half*(1-t), y(u,t), -u*(long+(crest-long)*t)];
    const end: Surface = (u,t) => [u*half*(1-t), y(1,t)-.56*(1-u*u)*(1-t)**9, -s*(long+(crest-long)*t)];
    pitch(main, near ? 48 : 12, s < 0);
    pitch(end, near ? 24 : 6, s > 0);
    if (near) gutter(main,s);
    for (const side of [-1, 1]) {
      for (let j = 0; j < rows; j++) b.beam('#384655', main(side, j/rows), main(side, (j+1)/rows), .132);
      const [x,h,z]=main(side,0);
      b.beam('#29232a',[x-.4*s,h-.29,z+.48*side],[x,h+.102,z],.146);
    }
  }
  const n = near ? 12 : 4;
  const ridge = (u: number):Point => [0, y(u,1)+.065, -u*crest];
  for (let i = 0; i < n; i++) b.beam('#394758', ridge(i*2/n-1), ridge((i+1)*2/n-1), .234, .184);
  return b.geometry();
}
