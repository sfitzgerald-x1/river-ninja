import * as T from 'three';
import type { TerrainData } from '../../core/contract';
import type { Scarp } from './escarpment';

/** Only the scattered buttresses cast shadows, not the terrain behind them.
 * Close the daylight between them at the buried lip. Grid edges are linear
 * even on twisted cells, so the two triangles never pierce the ground. */
export function scarpShade(faces:readonly Scarp[],field:TerrainData) {
  const {cellSize:c,originX,originZ,cols,rows,heights:h}=field;
  const runs=new Map<string,Scarp[]>();
  for(const f of faces) {
    const key=`${f.nx},${f.nz},${f.nx?f.x:f.z}`;
    if(!runs.has(key)) runs.set(key,[]);
    runs.get(key)!.push(f);
  }
  const strips=new Map<Scarp,T.BufferGeometry>();
  for(const run of runs.values()) {
    const {nx,nz}=run[0],along=(p:Scarp)=>nx?p.z:p.x;
    run.sort((a,b)=>along(a)-along(b));
    for(let k=1;k<run.length;k++) {
      const a=run[k-1], b=run[k], span=(along(b)-along(a))/c;
      const vertices:number[]=[],index:number[]=[];
      // Follow each edge independently. A trail notch, spill or break in
      // the rock must not acquire a shadow hanging across its opening.
      let prev=-1;
      for(let j=0;j<=span;j++) {
        const x=a.x-nx*c+(nz?j*c:0),z=a.z-nz*c+(nx?j*c:0);
        const col=Math.round((x-originX)/c), row=Math.round((z-originZ)/c);
        if(col<0 || col>=cols || row<0 || row>=rows) break;
        const i=row*cols+col, low=h[i+nx+nz*cols];
        if(h[i]-low<=2.7*c) {prev=-1;continue;}
        const v=vertices.length/3;
        vertices.push(x,low-.16,z,x,h[i]-.16,z);
        if(prev>=0) {
          // Face downhill: Three casts the reverse side into the sun.
          if(nx>0 || nz<0) index.push(prev,prev+1,v,v,prev+1,v+1);
          else index.push(prev,v,prev+1,v,v+1,prev+1);
        }
        prev=v;
      }
      if(index.length) {
        const g=new T.BufferGeometry();
        g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
        strips.set(a,g.setIndex(index));
      }
    }
  }
  return strips;
}
