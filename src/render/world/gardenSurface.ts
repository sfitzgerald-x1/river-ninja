import * as T from 'three';
import { WATER_BOX, waterCalm, waterEdge } from '../../world/journey/palace/gardenWaters';

// The 2 m heightfield leaves wet ground up to .85 m outside the analytic
// bank near the koi basin. Run a metre under the bank and let terrain end
// the visible water. Shared cut vertices keep the junction watertight.
export const bankOverlap=1;
export function gardenSurface(y:number) {
  const {x0,z1}=WATER_BOX;
  const x1=WATER_BOX.x1+bankOverlap;
  const z0=WATER_BOX.z0-1/3; // one row into the recessed grille
  const step=1/3, nx=Math.round((x1-x0)/step)+1, nz=Math.round((z1-z0)/step)+1;
  const dist=new Float32Array(nx*nz), vertices=new Map<number,number>();
  const pos:number[]=[], tint:number[]=[], indices:number[]=[];
  const x=(i:number)=>x0+(i%nx)*step, z=(i:number)=>z0+Math.floor(i/nx)*step;
  for(let i=0;i<dist.length;i++) dist[i]=waterEdge(x(i),z(i))-bankOverlap;
  function point(a:number,b=a) {
    if(a>b) [a,b]=[b,a];
    if(dist[a]===0) b=a;
    if(dist[b]===0) a=b;
    const key=a*dist.length+b, existing=vertices.get(key);
    if(existing!==undefined) return existing;
    const t=a===b?0:dist[a]/(dist[a]-dist[b]);
    const px=x(a)+(x(b)-x(a))*t,pz=z(a)+(z(b)-z(a))*t;
    const id=pos.length/3;
    pos.push(px,y,pz);
    tint.push(a===b?-dist[a]:0,waterCalm(px,pz));
    vertices.set(key,id);
    return id;
  }
  const polygon:number[]=[];
  function edge(a:number,b:number) {
    if(dist[a]<0) polygon.push(point(a));
    if((dist[a]<0)!==(dist[b]<0)) polygon.push(point(a,b));
  }
  function triangle(a:number,b:number,c:number) {
    if(dist[a]>=0 && dist[b]>=0 && dist[c]>=0) return;
    polygon.length=0;
    edge(a,b);edge(b,c);edge(c,a);
    for(let i=2;i<polygon.length;i++) if(polygon[0]!==polygon[i] && polygon[0]!==polygon[i-1] && polygon[i-1]!==polygon[i])
      indices.push(polygon[0],polygon[i-1],polygon[i]);
  }
  for(let j=0;j<nz-1;j++) for(let i=j*nx;i<(j+1)*nx-1;i++) {
    triangle(i,i+nx,i+1);triangle(i+1,i+nx,i+nx+1);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('bank',new T.Float32BufferAttribute(tint,2));
  g.setIndex(indices);
  // The reflection collects nearby banks before Three's first culling pass.
  g.computeBoundingBox();g.computeBoundingSphere();
  return g;
}
