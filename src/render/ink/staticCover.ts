import { Box3, MathUtils, Ray, Vector3, type Mesh, type InstancedMesh } from 'three';
import { stillRead } from '../world/oneCopy';
import type { Occluder } from './sight';

// The four stance bands are shared with the trees, so a post covering an
// already hidden shoulder doesn't vote a second time.
export const heights=[.07,.44,.68,.93], widths=[.17,.19,.23,.12];

interface Piece { mesh:Mesh; row:Occluder; first:number; end:number }

/** Fixed, welded props only. The box rejects distant work; it never supplies a hit. */
export class StaticCover {
  private readonly pieces:Piece[]=[];
  private readonly rays=Array.from({length:16},()=>new Ray());
  private readonly limits=new Float64Array(16);
  private readonly sweep=new Box3();
  private readonly a=new Vector3();
  private readonly b=new Vector3();
  private readonly c=new Vector3();
  private readonly hit=new Vector3();
  readonly forward=new Vector3();
  mask=0;
  near=0;

  constructor(readonly strength:{value:number}) {}

  add(mesh:Mesh,rows:Occluder[]) {
    // Forms appends indices and vertices together, in placement order.
    // The village concatenates the same way, then recentres its one instance.
    const {index,attributes}=mesh.geometry, n=index?.count??attributes.position.count;
    stillRead(attributes.position,...(index?[index]:[])); // (`sample` tests these very triangles in play)
    let i=0;
    for(const row of rows) {
      while(i<n && (index?index.getX(i):i)<row.start) i+=3;
      const first=i;
      while(i<n && (index?index.getX(i):i)<row.end) i+=3;
      this.pieces.push({mesh,row,first,end:i});
    }
  }

  reset() {
    this.mask=this.near=0;
    for(const {row} of this.pieces) row.remaining=0;
  }

  sample(eye:Vector3,dx:number,foot:number,dz:number,height:number,d:number,dt:number) {
    this.mask=this.near=0;
    if(!this.pieces.length) return;
    const {a,b,c,hit,forward,sweep}=this;
    const depth=a.set(dx,foot+.6*height,dz).dot(forward);
    sweep.makeEmpty().expandByPoint(eye);
    for(let i=0;i<16;i++) {
      const ray=this.rays[i],band=i>>2,side=(2*(i%4)-3)*widths[band]/(3*d);
      const v=ray.direction.set(dx+dz*side,foot+heights[band]*height,dz-dx*side);
      sweep.expandByPoint(a.copy(eye).add(v));
      // As in beforePlayer: stop at the earlier of the body plane in
      // plan and the camera-space chest plane (important on steep shots).
      const reach=v.length(),along=v.normalize().dot(forward);
      this.limits[i]=along>0 ? Math.min(reach,depth/along) : 0;
    }
    for(let k=0;k<this.pieces.length;k++) {
      const {mesh,row,first,end}=this.pieces[k];
      row.remaining=Math.max(0,row.remaining-dt);
      if(!mesh.visible || !sweep.intersectsBox(row.bounds)) continue;
      const instance=mesh as InstancedMesh;
      if(instance.isInstancedMesh && !instance.count) continue;
      const {index,attributes:{position:p}}=mesh.geometry;
      let bits=0;
      for(let i=0;i<16;i++) {
        const ray=this.rays[i],limit=this.limits[i];
        ray.origin.copy(eye);
        if(limit<=0 || !ray.intersectsBox(row.bounds)) continue;
        if(instance.isInstancedMesh) ray.origin.sub(a.fromArray(instance.instanceMatrix.array,12));
        for(let j=first;j<end;j+=3) {
          a.fromBufferAttribute(p,index?index.getX(j):j);
          b.fromBufferAttribute(p,index?index.getX(j+1):j+1);
          c.fromBufferAttribute(p,index?index.getX(j+2):j+2);
          if(!ray.intersectTriangle(a,b,c,false,hit)) continue;
          const dist=hit.distanceToSquared(ray.origin);
          if(dist<=0 || dist>=limit*limit) continue;
          bits|=1<<i;
          if(dist<9) this.near|=1<<i;
          if(limit<=3 || dist<9 || (this.near&(1<<i))) break;
        }
      }
      this.mask|=bits;
      // Retire this piece even when another one keeps the shared shot open.
      if(bits) row.remaining=.25+.24;
    }
  }

  amount(row:Occluder) {
    return Math.min(this.strength.value,MathUtils.smoothstep(row.remaining,0,.24));
  }
}
