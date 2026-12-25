import * as T from 'three';

// RoofMask samples a world-aligned half-metre lattice, even as its window
// follows the camera. Project once at build time, never raycast per flake.
const cell=.5;
const first=(v:number)=>Math.ceil(v/cell-.5);
const last=(v:number)=>Math.floor(v/cell-.5);
const centre=(i:number)=>(i+.5)*cell;

/** Shrines share local geometry. Wait for their world transform before
 * projecting; transforming a finished AABB would fill the open corners. */
export class RoofTemplate {
  readonly parts: ((out:T.Box3[],matrix:T.Matrix4)=>void)[]=[];
  place(out:T.Box3[],matrix:T.Matrix4) {
    for(const part of this.parts) part(out,matrix);
  }
}

// Clip the triangle against the strip's four sides. Its height extrema
// occur at the remaining vertices, not necessarily at a mask sample.
function clip(src:T.Vector3[],dst:T.Vector3[],n:number,axis:'x'|'z',edge:number,sign:number) {
  let count=0;
  for(let i=0;i<n;i++) {
    const a=src[i],b=src[(i+1)%n],da=a[axis]-edge,db=b[axis]-edge;
    if(da*sign>=0) dst[count++].copy(a);
    if(da*db<0) dst[count++].lerpVectors(a,b,da/(da-db));
  }
  return count;
}

/** One continuous roof skin, not its supports, finials or projecting tile
 * ends. Intersect vertical columns with the indexed triangles in xz. The
 * lowest hit is the soffit; overlapping roofs remain independent so VFX
 * can choose the highest shelter above each column. */
export function roofStrips(out:T.Box3[],points:ArrayLike<number>,indices:ArrayLike<number>,start:number,end:number,yaw:number,matrix?:T.Matrix4) {
  if(start===end) return;
  const a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3();
  const read=(p:T.Vector3,i:number)=>{
    p.fromArray(points,indices[i]*3);
    // Match the Float32 position buffer, including vertices on grid lines.
    p.set(Math.fround(p.x),Math.fround(p.y),Math.fround(p.z));
    if(matrix) p.applyMatrix4(matrix);
  };
  const bounds=new T.Box3(), local=new T.Box3();
  if(matrix) yaw+=Math.atan2(matrix.elements[8],matrix.elements[0]);
  const cs=Math.cos(yaw),sn=Math.sin(yaw),oblique=Math.abs(sn*cs)>1e-6;
  const unturn=(x:number,z:number)=>b.set(x*cs-z*sn,0,x*sn+z*cs);
  for(let i=start;i<end;i++) {
    read(a,i);bounds.expandByPoint(a);
    if(oblique) local.expandByPoint(unturn(a.x,a.z));
  }
  const {min,max}=bounds;
  const x0=first(min.x),z0=first(min.z),cols=last(max.x)-x0+1,rows=last(max.z)-z0+1;
  if(!cols||!rows) return;
  const low=new Float64Array(cols*rows).fill(Infinity),high=new Float64Array(cols*rows).fill(-Infinity);
  const occupied=new Uint8Array(cols*rows);
  const polygon=()=>Array.from({length:8},()=>new T.Vector3());
  const src=polygon(),dst=polygon();
  // The boundary cells reach as far as the mesh, even when its last few
  // centimetres extend into a neighbouring cell with no sample under it.
  const column=(v:number)=>T.MathUtils.clamp(Math.floor(v/cell),x0,x0+cols-1);
  const row=(v:number)=>T.MathUtils.clamp(Math.floor(v/cell),z0,z0+rows-1);
  for(let i=start;i<end;i+=3) {
    read(a,i);read(b,i+1);read(c,i+2);
    const bx=b.x-a.x,bz=b.z-a.z,cx=c.x-a.x,cz=c.z-a.z;
    const det=bx*cz-bz*cx;
    if(Math.abs(det)<1e-12) continue;
    const left=column(Math.min(a.x,b.x,c.x)),right=column(Math.max(a.x,b.x,c.x));
    const near=row(Math.min(a.z,b.z,c.z)),far=row(Math.max(a.z,b.z,c.z));
    for(let z=near;z<=far;z++) for(let x=left;x<=right;x++) {
      const k=(z-z0)*cols+x-x0;
      const dx=centre(x)-a.x,dz=centre(z)-a.z;
      const u=(dx*cz-dz*cx)/det,v=(dz*bx-dx*bz)/det;
      if(u>=-1e-8&&v>=-1e-8&&u+v<=1.00000001) occupied[k]=1;
      src[0].copy(a);src[1].copy(b);src[2].copy(c);
      let n=clip(src,dst,3,'x',x===x0?min.x:x*cell,1);
      n=clip(dst,src,n,'x',x===x0+cols-1?max.x:(x+1)*cell,-1);
      n=clip(src,dst,n,'z',z===z0?min.z:z*cell,1);
      n=clip(dst,src,n,'z',z===z0+rows-1?max.z:(z+1)*cell,-1);
      for(let j=0;j<n;j++) {
        low[k]=Math.min(low[k],src[j].y);high[k]=Math.max(high[k],src[j].y);
      }
    }
  }
  for(let k=0;k<low.length;k++) if(!occupied[k]) low[k]=Infinity;
  // Coalesce level runs and identical successive rows, without filling
  // gaps. Use the lowest underside in a strip, never the roof's peak.
  for(let j=0;j<rows;j++) for(let i=0;i<cols;) {
    const k=j*cols+i;
    if(low[k]===Infinity) { i++; continue; }
    const band=Math.floor(low[k]*20);
    let r=i+1,f=j+1;
    while(r<cols&&Math.floor(low[j*cols+r]*20)===band) r++;
    depth: for(;f<rows;f++) for(let t=i;t<r;t++) if(Math.floor(low[f*cols+t]*20)!==band) break depth;
    let bottom=Infinity,top=-Infinity;
    for(let z=j;z<f;z++) for(let x=i;x<r;x++) {
      const q=z*cols+x;
      bottom=Math.min(bottom,low[q]);top=Math.max(top,high[q]);low[q]=Infinity;
    }
    const box=new T.Box3(
      new T.Vector3(i===0?min.x:(x0+i)*cell,bottom,j===0?min.z:(z0+j)*cell),
      new T.Vector3(r===cols?max.x:(x0+r)*cell,top,f===rows?max.z:(z0+f)*cell));
    if(oblique) {
      // A rotated eave cuts across boundary cells. Grow the strip from its
      // outer sample centres only as far as the nearest local roof edge.
      const left=centre(x0+i),right=centre(x0+r-1),near=centre(z0+j),far=centre(z0+f-1);
      let pad=cell/2;
      for(const x of [left,right]) for(const z of [near,far]) {
        const p=unturn(x,z);
        const gap=Math.min(p.x-local.min.x,local.max.x-p.x,p.z-local.min.z,local.max.z-p.z);
        pad=Math.min(pad,Math.max(0,gap-1e-5)/(Math.abs(cs)+Math.abs(sn)));
      }
      box.min.set(left-pad,bottom,near-pad);box.max.set(right+pad,top,far+pad);
    }
    out.push(box);
    i=r;
  }
}
