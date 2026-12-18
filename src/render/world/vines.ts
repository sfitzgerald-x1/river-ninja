import * as T from 'three';
import type { Solid, Zone } from '../../core/contract';
import { boxesOverlap, Rng } from '../../core/math';
import { Strokes } from './trees';

type Vine = Solid | Zone;

/** Physical routes own their silhouette. A wider interaction zone can describe
 * the same route, but must not draw a second strand or anchor the first. */
export function vineRoutes(solids: Solid[], zones: Zone[]) {
  const walls: Solid[] = [], hanging: Vine[] = [];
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
export function vines(routes: Vine[], walls: Solid[], near = true) {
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
    const phase=r.range(0,6.28), steps=Math.max(2,Math.ceil(h/.16));
    const radius=Math.min(.071,span*.16), amplitude=Math.min(.32,.31*span);
    const lift=Math.min(depth*.66,.12)/depth;
    const line=(y:number)=>point(.5+amplitude/span*(.66*Math.sin(1.34*y+phase)+
      .23*Math.cos(y*3.1)+.1*Math.sin(4.8*y-phase)),y,lift*(.95+.13*Math.sin(y*1.9)));
    let last=line(0), nextLeaf=.56, side=r.chance(.5)?1:-1;
    const sprout=(base:T.Vector3,dir:number,root=false)=>{
      const l=r.range(.2,.33), tip=base.clone();
      tip[along]+=dir*.13; tip[across]+=sign*.056; tip.y-=.07;
      g.stem(base,tip,.021,.009,'#516133',3);
      const leaf=tip.clone();
      leaf[along]+=dir*l*.71; leaf[across]+=sign*l*.64; leaf.y-=l*r.range(.65,1.19);
      const a=Math.atan2(leaf.z-tip.z,leaf.x-tip.x);
      g.ivy(tip,leaf,a,l*.59,r.pick(['#6e923d','#b1ba59','#63925a','#95a635']));
      if(!root && r.chance(.16)) {
        let prev=tip;
        for(let j=1;j<=10;j++) {
          const q=tip.clone(); q[along]+=dir*(.08+(.078-.005*j)*Math.sin(j*.58-1.57));
          q[across]+=sign*.006*j; q.y+=.015*j+.064*Math.sin(j*.58);
          g.stem(prev,q,.013-.0009*j,.012-.0009*j,'#546129',3); prev=q;
        }
      }
    };
    for(let i=1;i<=steps;i++) {
      const y=h*i/steps, next=line(y), thick=radius*(1-.39*i/steps);
      g.stem(last,next,thick,thick*.98,'#77542c',6);
      if(i<=2 && h>.9) {sprout(last,1,true); sprout(next,-1,true);}
      else if(y>=nextLeaf && h-y>.56) {
        sprout(next,side); side=-side; nextLeaf=y+r.range(.54,1.09);
      }
      last=next;
    }
  }
  return g.finish();
}
