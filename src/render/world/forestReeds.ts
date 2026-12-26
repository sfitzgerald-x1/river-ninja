import { Vector3 } from 'three';
import type { Level, River } from '../../core/contract';
import { Rng } from '../../core/math';
import { riverSample } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { beforeSources } from '../../world/riverTunnel';
import { insideHunt } from './forestFloor';
import { forestStep } from './forestCliff';
import type { WalkingPaths } from './paths';
import { Strokes } from './trees';

/** Broken fans of frost rushes mark the shallows, not a hedge enclosing
 * the stream. Use the finished bed, including any terrain lift or grading. */
export function forestReeds(level:Level, field:Heightfield, paths:WalkingPaths) {
  const was=beforeSources(level);
  if(!was) return rushes(level,field,paths);
  // The brook's new head moves no bed of rushes; those round its old end, now out in the current, go.
  return rushes({...level,...was},new Heightfield(was.terrain),paths).filter(({x,z})=>!level.rivers.some((r,i)=>{
    if(r.points.length===was.rivers[i].points.length) return false;
    const hit=riverSample(r,x,z);
    return !!hit && hit.dist<.62*hit.halfWidth && Math.hypot(x-was.rivers[i].points[0].x,z-was.rivers[i].points[0].y)<3;
  }));
}
function rushes(level:Level, field:Heightfield, paths:WalkingPaths) {
  const step=forestStep(level);
  if(!step) return [];
  const hunts=level.hunts!;
  // Only the lower river is fordable. Keep clear of the old waterfall's
  // apron as well as the new gorge mouth, even at full blade spread.
  const low=Math.min(...hunts.flatMap(h=>h.bounds.map(p=>p.z))), high=step.z-7.5;
  const streams=level.rivers.filter(r=>r.flow && r.points.some(p=>p.y>=low-8) && r.points.some(p=>p.y<=high+8));
  // The longest seed head reaches .36 × 1.22 m beyond its stem.
  const margin=.45;
  const decks=level.solids.filter(s=>s.tag==='bridge'||s.tag==='bridge-span').map(s=>s.box);
  const rng=new Rng(53188), beds=[];
  function eligible(river:River,x:number,z:number) {
    if(z>high || !hunts.some(h=>insideHunt(h.bounds,x,z)) || !field.inside(x,z)) return;
    const hit=riverSample(river,x,z);
    if(!hit || hit.dist>hit.halfWidth-.06 || hit.dist<.55*hit.halfWidth+margin) return;
    const depth=hit.surfaceY-field.height(x,z);
    // At a sharp shelf the stem may be shallow while its leaning tips
    // cross deep water. Reject the full fan, including blade widths.
    if(depth<.05 || depth>.7 || paths.overlaps(x,z,1)) return;
    for(const u of [-margin,0,margin]) for(const v of [-margin,0,margin])
      if(!field.inside(x+u,z+v) || hit.surfaceY-field.height(x+u,z+v)>.7) return;
    const pad=3+margin;
    if(decks.some(({min,max})=>x>=min.x-pad && x<=max.x+pad && z>=min.z-pad && z<=max.z+pad)) return;
    if(level.falls?.some(({lip,foot,halfWidth})=>Math.min(Math.hypot(x-lip.x,z-lip.z),Math.hypot(x-foot.x,z-foot.z))<halfWidth+4.4)) return;
    // Leave both sides of the open mouth to the water wash.
    for(const other of streams) if(other!==river) {
      const near=riverSample(other,x,z);
      if(near && near.dist<near.halfWidth+pad) return;
    }
    return hit.surfaceY;
  }
  for(const river of streams) for(let i=1;i<river.points.length;i++) {
    const a=river.points[i-1], b=river.points[i];
    if(Math.max(a.y,b.y)<low-8 || Math.min(a.y,b.y)>high+8) continue;
    const dx=b.x-a.x,dz=b.y-a.y,len=Math.hypot(dx,dz);
    if(!len) continue;
    for(const side of [-1,1]) for(let along=rng.range(0,1.9);along<len;along+=rng.range(1.1,3.3)) {
      if(rng.chance(.24)) continue;
      const t=along/len, span=(river.widths[i-1]*(1-t)+river.widths[i]*t)*.5;
      const x=a.x+t*dx, z=a.y+t*dz, blades=new Strokes(false,rng);
      let y:number|undefined;
      const count=rng.int(4,9);
      for(let j=0;j<count;j++) {
        const u=rng.range(-.91,.91)/len, v=side*span*rng.range(.63,.955)/len;
        const px=x+dx*u-dz*v, pz=z+dz*u+dx*v;
        const surface=eligible(river,px,pz);
        if(surface===undefined) continue;
        const root=new Vector3(px,field.height(px,pz)-.05,pz), height=rng.range(.55,1.16);
        for(let k=0;k<6;k++) {
          const angle=rng.range(0,Math.PI*2), lean=rng.range(.085,.36);
          const tip=new Vector3(px+lean*Math.cos(angle),surface+height*(1.14-lean),pz+lean*Math.sin(angle));
          const end=k%2?tip.clone().addScaledVector(new Vector3(tip.x-px,.62,tip.z-pz),.22):tip;
          const lane=riverSample(river,end.x,end.z);
          if(!lane || lane.dist<.55*lane.halfWidth+.06) continue;
          y=surface;
          blades.blade(root,tip,angle,rng.range(.032,.059),k%2?'#69714e':'#3c513e');
          if(k%2) {
            blades.blade(tip.clone().lerp(root,.14),end,angle,.052,'#e0e4dd');
          }
        }
      }
      if(y!==undefined) beds.push({x,y,z,blades:blades.finish()});
    }
  }
  return beds;
}
