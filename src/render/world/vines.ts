import * as T from 'three';
import type { Solid, Zone } from '../../core/contract';
import { boxesOverlap, Rng } from '../../core/math';
import { Strokes } from './trees';

type Curtain = Solid | Zone;

/** Physical routes own their silhouette. A wider interaction zone can describe
 * the same route, but must not draw a second curtain or anchor the first. */
export function vineRoutes(solids: Solid[], zones: Zone[]) {
  const walls: Solid[] = [], hanging: Curtain[] = [];
  for (const s of solids) {
    if (s.material === 'vine') hanging.push(s);
    else walls.push(s);
  }
  for (const z of zones) {
    if (z.kind === 'climb' && z.tag === 'vine' && !hanging.some(s => boxesOverlap(s.box, z.box))) hanging.push(z);
  }
  return { walls, hanging };
}

/** The long dimension sweeps along the wall. Find which side is attached
 * rather than assuming the vine always hangs off the west face. */
export function vines(routes: Curtain[], walls: Solid[], near = true) {
  const g = new Strokes(near, new Rng(177));
  for (const zone of routes) {
    const { min, max } = zone.box, r = new Rng(zone.id);
    const along = max.x-min.x >= max.z-min.z ? 'x' : 'z';
    const across = along === 'x' ? 'z' : 'x';
    const span = max[along]-min[along], depth = max[across]-min[across], h = max.y-min.y;
    let sign = -1, nearest = Infinity;
    for (const { box } of walls) {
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
          for (let k=0; k<2; k++) {
            const a = phase + k*2.51 + y, l = r.range(.12,.28);
            const leaf = tip.clone().add(new T.Vector3(l*Math.cos(a),-l*r.range(.54,1.6),l*Math.sin(a)));
            g.ivy(tip,leaf,a,l*r.range(.33,.61),r.pick(['#647e3c','#a8b861','#42643e','#8d9c43','#709966']));
          }
        }
        last = next;
      }
    }
  }
  return g.finish();
}
