import type * as T from 'three';
import type { Heightfield } from '../../core/terrain';

/** One uninterrupted opaque backing quad of masonry, not its collision box or battlements. */
export interface Panel { alongX:boolean; plane:number; left:number; right:number; foot:number; top:number }

/** Can every ray to a rectangle of level water be stopped by opaque ground or masonry?
 * Cut the bundle at a fixed X or Z. Its horizontal and vertical extrema are at corners.
 * Subdivide only on failure: the two halves may be behind different hills. There is
 * no history across camera movement; any doubt (including exhausted work) draws. */
export class MirrorSight {
  private left=0;
  private bottom=0;
  constructor(private readonly field:Heightfield, private readonly panels:readonly Panel[]=[], private readonly sill?:T.Box2) {}

  /** `on`: one more patch of the same water. All its patches share one allowance: whoever is not reached is drawn. */
  hidden(eye:T.Vector3,box:T.Box3,on=false) {
    const {min,max}=box;
    if(box.isEmpty() || box.distanceToPoint(eye)<12 || !this.field.inside(eye.x,eye.z)) return false;
    // The entire near plane must start above the drawn bed. Include every
    // corner of each cell it can touch; never use the fitted bridge grade.
    const {originX,originZ,cellSize:c}=this.field.data;
    const {x,y,z}=eye;
    if(this.sill && x>=this.sill.min.x-.5 && x<=this.sill.max.x+.5 && z>=this.sill.min.y-.5 && z<=this.sill.max.y+.5) return false;
    for(let i=Math.floor((x-.4-originX)/c);i<=Math.ceil((x+.4-originX)/c);i++)
      for(let j=Math.floor((z-.4-originZ)/c);j<=Math.ceil((z+.4-originZ)/c);j++)
        if(!(y>this.field.vertex(i,j)+.5)) return false;
    // A joined stream can lift or lower the cut edge of a flat pool.
    this.bottom=min.y;
    if(!on) this.left=6000;
    return this.covered(eye,max.y,min.x,max.x,min.z,max.z,0);
  }

  private covered(e:T.Vector3,y:number,x0:number,x1:number,z0:number,z1:number,depth:number):boolean {
    if(this.left<=0) return false;
    if(this.blocked(e,y,x0,x1,z0,z1,true) || this.blocked(e,y,z0,z1,x0,x1,false)) return true;
    if(depth===14 || this.left<=0) return false;
    if(x1-x0>z1-z0) {
      const x=(x0+x1)*.5;
      return this.covered(e,y,x0,x,z0,z1,depth+1) && this.covered(e,y,x,x1,z0,z1,depth+1);
    }
    const z=(z0+z1)*.5;
    return this.covered(e,y,x0,x1,z0,z,depth+1) && this.covered(e,y,x0,x1,z,z1,depth+1);
  }

  private blocked(e:T.Vector3,y:number,l:number,r:number,near:number,far:number,alongX:boolean) {
    const o=alongX?e.z:e.x, u=alongX?e.x:e.z, dy=y-e.y;
    const dir=o<near-2?1:o>far+2?-1:0;
    if(!dir) return false;
    const stop=dir>0?near:far;
    const a=1/(near-o),b=1/(far-o);
    for(const p of this.panels) {
      if(p.alongX!==alongX || (p.plane-o)*dir<2 || (stop-p.plane)*dir<.1) continue;
      const t=(p.plane-o)*a,s=(p.plane-o)*b;
      const low=this.bottom-e.y;
      if(e.y+Math.min(t*low,s*low)>p.foot+.1 && e.y+Math.max(t*dy,s*dy)<p.top-.1 &&
        u+Math.min(t*(l-u),s*(l-u))>p.left+.1 && u+Math.max(t*(r-u),s*(r-u))<p.right-.1) return true;
    }
    // Along a grid line the bed is piecewise linear. Test both ends and every
    // intervening knot. Allow for the lowered contact vertices in ground.ts;
    // the bridge sill uses its own grade, so never use that part of the bed.
    const {cols,rows,cellSize:c,originX,originZ,heights:h}=this.field.data;
    if(c<1) return false;
    const start=alongX?originZ:originX,side=alongX?originX:originZ,step=alongX?1:cols;
    for(let k=Math.round((o-start)/c)+2*dir; (stop-start-k*c)*dir>0; k+=dir) {
      if(--this.left<0 || k<0 || k>=(alongX?rows:cols)) return false;
      const plane=start+k*c,d=plane-o,t=d*a,s=d*b;
      const low=u+Math.min(t*(l-u),s*(l-u))-.1,high=u+Math.max(t*(r-u),s*(r-u))+.1;
      if(this.sill) {
        const {min,max}=this.sill;
        if(alongX ? plane>=min.y && plane<=max.y && low<=max.x && high>=min.x :
          plane>=min.x && plane<=max.x && low<=max.y && high>=min.y) continue;
      }
      const first=(low-side)/c,last=(high-side)/c,i=Math.floor(first),j=Math.ceil(last);
      if(i<0 || j>=(alongX?cols:rows)) continue;
      const base=alongX?k*cols:k,top=e.y+Math.max(t*dy,s*dy)+.16;
      const from=base+i*step,to=base+j*step;
      if(h[from]+(first-i)*(h[from+step]-h[from])<=top || h[to]+(j-last)*(h[to-step]-h[to])<=top) continue;
      this.left-=j-i-1;
      if(this.left<0) return false;
      let q=from+step;
      while(q<to && h[q]>top) q+=step;
      if(q>=to) return true;
    }
    return false;
  }
}
