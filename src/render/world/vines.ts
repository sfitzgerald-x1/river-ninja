import * as T from 'three';
import type { Solid, Zone } from '../../core/contract';
import { Rng } from '../../core/math';
import { Strokes } from './trees';

/** The long dimension sweeps along the wall. Find which side is attached
 * rather than assuming the vine always hangs off the west face. */
export function vines(zones: Zone[], solids: Solid[]) {
  const g = new Strokes(true, new Rng(177));
  for (const zone of zones) {
    const { min, max } = zone.box, r = new Rng(zone.id);
    const along = max.x-min.x >= max.z-min.z ? 'x' : 'z';
    const across = along === 'x' ? 'z' : 'x';
    const span = max[along]-min[along], depth = max[across]-min[across], h = max.y-min.y;
    let sign = -1, nearest = Infinity;
    for (const { box } of solids) {
      if (box.max.y < max.y-.1 || box.min.y >= max.y || box.min[along] >= max[along] || box.max[along] <= min[along]) continue;
      for (const side of [-1,1]) {
        const gap = Math.abs(side < 0 ? box.min[across]-max[across] : box.max[across]-min[across]);
        if (gap < nearest) { sign = side; nearest = gap; }
      }
    }
    const point = (u: number, drop: number, lift: number) => {
      const v = new T.Vector3();
      v.y = max.y-drop;
      v[along] = min[along] + u*span;
      v[across] = (sign < 0 ? max : min)[across] + sign*lift*depth;
      return v;
    };
    const strands = Math.max(3, Math.ceil(span*3.6));
    for (let j=0; j<strands; j++) {
      const start = (j+.5)/strands, end = h*(j%3 === 1 ? 1 : r.range(.46,.99));
      const phase = r.range(0,6.28), thick = r.range(.027,.057);
      let last = point(start,0,0);
      const steps = Math.max(1, Math.ceil(end/.295));
      for (let i=0; i<=steps; i++) {
        const t = i/steps, y = end*t;
        const u = start + Math.sin(y*1.73+phase)*.041 + Math.sin(y*.76)*.018;
        const next = point(u,y,.23+.11*Math.sin(phase-y*1.31));
        const radius = thick*(1-.67*t);
        g.stem(last,next,radius,radius*.94,'#563f27',4);
        if (y < h-.62 && r.chance(.76)) for (const side of [-1,1]) {
          const tip = point(u+side*r.range(.025,.115),y+r.range(.08,.33),r.range(.32,.52));
          g.stem(next,tip,.016,.007,'#526438',3);
          for (let k=0; k<3; k++) {
            const a = phase + k*2.21 + y, l = r.range(.12,.31);
            const leaf = tip.clone().add(new T.Vector3(l*Math.cos(a),-l*r.range(.54,1.6),l*Math.sin(a)));
            g.blade(tip,leaf,a,r.range(.052,.132),r.pick(['#5e7838','#93a357','#42552a','#819256']));
          }
        }
        last = next;
      }
    }
  }
  return g.finish();
}
