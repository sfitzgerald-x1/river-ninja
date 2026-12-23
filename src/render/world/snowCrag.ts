import * as T from 'three';
import type { Solid } from '../../core/contract';

export const isCrag = (s:Solid) => s.material==='rock' && (s.tag==='snow-crag' || s.tag==='snow-crag-top');

/** The lookout is built from interleaved boxes, some cantilevered. A height
 * field would close the undercut. Split at the box planes and emit just the
 * faces separating air from stone, then fracture that continuous skin. */
export function snowCrag(pieces:readonly Solid[]) {
  const planes = (axis:'x'|'y'|'z') => {
    const cuts = [...new Set(pieces.flatMap(({box})=>[box.min[axis],box.max[axis]]))].sort((a,b)=>a-b);
    // Interior samples give long shoulders room for a few larger facets.
    const out=[cuts[0]];
    for(let i=1;i<cuts.length;i++) {
      const a=cuts[i-1],d=cuts[i]-a,n=Math.ceil(d/.61);
      for(let j=1;j<n;j++) out.push(a+d*j/n);
      out.push(cuts[i]);
    }
    return out;
  };
  const x=planes('x'), y=planes('y'), z=planes('z');
  const nx=x.length, ny=y.length, layer=nx*ny;
  const cells=new Uint8Array(layer*z.length);
  for(const {box:{min,max}} of pieces) {
    const a=x.indexOf(max.x), b=y.indexOf(max.y), c=z.indexOf(max.z);
    for(let k=z.indexOf(min.z);k<c;k++) for(let i=x.indexOf(min.x);i<a;i++) {
      const row=k*layer+i;
      for(let j=y.indexOf(min.y);j<b;j++) cells[row+nx*j]=1;
    }
  }
  const walk=pieces.filter(p=>p.tag==='snow-crag-top');
  const points:number[]=[], tint:number[]=[], indices:number[]=[];
  const ids=new Map<number,number>();
  function vertex(v:number) {
    const seen=ids.get(v);
    if(seen!==undefined) return seen;
    const id=ids.size; ids.set(v,id);
    const a=x[v%nx], b=y[Math.floor(v/nx)%ny], c=z[Math.floor(v/layer)];
    // Vary continuously even where successive cuts are millimetres apart.
    // Pin the whole walkable surface, not just the centres of the steps.
    const bed=Math.sin(2.6*a+1.7*c-.92*b), chip=Math.sin(3.1*c-2.4*a+2*b);
    const height=(b-y[0])/(y[ny-1]-y[0]);
    let loose=Math.min(1,(b-y[0])*1.25);
    for(const {box:{min,max}} of walk) {
      // Ease into a fixed vertex instead of folding the last narrow strip.
      const d=Math.hypot(Math.max(0,min.x-a,a-max.x),max.y-b,Math.max(0,min.z-c,c-max.z));
      loose=Math.min(loose,1.25*d);
    }
    points.push(a+loose*.105*chip,b-loose*(.21+.12*bed+.085*chip),c+loose*.115*bed);
    tint.push(.45+.18*chip+.1*bed,.43+.24*bed,height);
    return id;
  }
  const face=(v:number,u:number,w:number)=>{
    const a=vertex(v),b=vertex(v+u),c=vertex(v+u+w),d=vertex(v+w);
    indices.push(a,b,c,a,c,d);
  };
  for(let v=0;v<cells.length;v++) if(cells[v]) {
    if(!cells[v-1]) face(v,layer,nx);
    if(!cells[v+1]) face(v+1,nx,layer);
    if(!cells[v-nx]) face(v,1,layer);
    if(!cells[v+nx]) face(v+nx,layer,1);
    if(!cells[v-layer]) face(v,nx,1);
    if(!cells[v+layer]) face(v+layer,1,nx);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(tint,3));
  g.setIndex(indices);
  return g;
}
