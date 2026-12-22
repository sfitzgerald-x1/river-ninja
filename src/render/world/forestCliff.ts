import type { Level } from '../../core/contract';
import { huntFloor } from './forestFloor';

/** The new step is cut into the finished heightfield, after the arena
 * edges were authored. Locate it by the fall between the two crossings,
 * and follow the steep cells up either cheek of the trail through it.
 * Return lip/foot pairs in the same form as the arena edges. */
export function forestCliff(level:Level) {
  const hunt=huntFloor(level);
  if(!hunt) return [];
  const paths=level.paths?.filter(p=>hunt.trails.includes(p.id))??[];
  const bridges=paths.filter(p=>p.surface==='boards');
  const spill=level.falls?.find(f=>f.dir.z<-.95 && f.drop>=8 &&
    [-1,1].every(sign=>bridges.some(({points})=>points.length>1 &&
      (points[0].x-f.lip.x)*(points.at(-1)!.x-f.lip.x)<0 && sign*(points[0].z-f.lip.z)>0)));
  if(!spill) return [];
  const {cols,rows,originX,originZ,heights,cellSize:c}=level.terrain;
  const row=Math.round((spill.lip.z-originZ)/c), edges:number[]=[];
  const xs=level.hunts!.flatMap(h=>h.bounds.map(b=>b.x));
  const start=Math.max(1,Math.floor((Math.min(...xs)-originX)/c));
  const end=Math.min(cols-2,Math.ceil((Math.max(...xs)-originX)/c));
  if(row<1 || row>=rows) return [];
  const sheer=2.7*c;
  for(let col=start;col<=end;col++) {
    const i=row*cols+col;
    if(heights[i]-heights[i-cols]>sheer) edges.push(i,i-cols);
  }
  // The path crossing the fall's row identifies the notch. Look out from
  // its centre at each height, stopping at the first real rock face.
  for(const {points} of level.paths??[]) for(let j=1;j<points.length;j++) {
    const a=points[j-1],b=points[j];
    if((a.z<spill.lip.z)===(b.z<spill.lip.z)) continue;
    const x=a.x+(b.x-a.x)*(spill.lip.z-a.z)/(b.z-a.z);
    const col=Math.round((x-originX)/c);
    if(col<start || col>end || heights[row*cols+col]-heights[(row-1)*cols+col]>sheer) continue;
    for(const sign of [-1,1]) for(let r=row;r<rows;r++) {
      let found=false;
      for(let k=col;k>=start && k<=end && Math.abs(k-col)*c<=12;k+=sign) {
        const i=r*cols+k;
        if(heights[i+sign]-heights[i]<=sheer) continue;
        edges.push(i+sign,i);found=true;break;
      }
      if(!found) break;
    }
  }
  return edges;
}
