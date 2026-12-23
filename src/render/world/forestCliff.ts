import type { Level } from '../../core/contract';

// The valley's first raised row stays fixed when the bridge breaks and
// the waterfall moves upstream. A hunt alone isn't evidence of this cut.
export function forestStep(level:Level) {
  if(!level.hunts?.some(h=>h.bounds.length>=3 && h.trails.length)) return;
  const z=658;
  const gorge=level.zones.filter(s=>s.kind==='deepWater' && s.tag==='valley gorge').map(s=>s.box);
  if(gorge.length || level.falls?.some(f=>f.dir.z<-.95 && Math.abs(f.lip.z-z)<.1 && f.drop>=8)) return {z,gorge};
}

/** The step is cut into the finished heightfield, after the arena edges
 * were authored. Follow steep cells up either cheek of the trail through
 * it; return lip/foot pairs in the same form as the arena edges. */
export function forestCliff(level:Level,step=forestStep(level)) {
  if(!step) return [];
  const {cols,rows,originX,originZ,heights,cellSize:c}=level.terrain;
  const row=Math.round((step.z-originZ)/c), edges:number[]=[];
  const xs=level.hunts!.flatMap(h=>h.bounds.map(b=>b.x));
  const start=Math.max(1,Math.floor((Math.min(...xs)-originX)/c));
  const end=Math.min(cols-2,Math.ceil((Math.max(...xs)-originX)/c));
  if(row<1 || row>=rows) return [];
  const sheer=2.7*c;
  for(let col=start;col<=end;col++) {
    const i=row*cols+col;
    if(heights[i]-heights[i-cols]>sheer) edges.push(i,i-cols);
  }
  // The path crossing the step's row identifies the notch. Look out from
  // its centre at each height, stopping at the first real rock face.
  for(const {points} of level.paths??[]) for(let j=1;j<points.length;j++) {
    const a=points[j-1],b=points[j];
    if((a.z<step.z)===(b.z<step.z)) continue;
    const x=a.x+(b.x-a.x)*(step.z-a.z)/(b.z-a.z);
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
