import * as T from 'three';
import { BODY_SIZE, type Solid } from '../../core/contract';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { Forms } from '../../render/world/forms';

/** Highest front-facing tile at the centre of the feet. Intersect the final
 * mesh, not the collision box or a lower roof hidden by a higher tier. Keep
 * only upward triangles and tolerate roundoff along shared tile edges. */
function visibleHeight(geo:T.BufferGeometry) {
  const p=geo.attributes.position, index=geo.index!;
  const faces:{a:T.Vector3;b:T.Vector3;c:T.Vector3;min:T.Vector3;max:T.Vector3;det:number}[]=[];
  for(let i=0;i<index.count;i+=3) {
    const a=new T.Vector3().fromBufferAttribute(p,index.getX(i));
    const b=new T.Vector3().fromBufferAttribute(p,index.getX(i+1));
    const c=new T.Vector3().fromBufferAttribute(p,index.getX(i+2));
    const bounds=new T.Box3().setFromPoints([a,b,c]);
    b.sub(a);c.sub(a);
    const det=b.z*c.x-b.x*c.z;
    if(det>1e-10) faces.push({a,b,c,det,min:bounds.min,max:bounds.max});
  }
  faces.sort((a,b)=>b.max.y-a.max.y);
  return (x:number,z:number)=>{
    let y=-Infinity;
    for(const {a,b,c,det,min,max} of faces) {
      if(max.y<=y) break;
      if(x<min.x||x>max.x||z<min.z||z>max.z) continue;
      const u=((z-a.z)*c.x-(x-a.x)*c.z)/det;
      const v=((x-a.x)*b.z-(z-a.z)*b.x)/det;
      if(u>=-1e-7&&v>=-1e-7&&u+v<=1+1e-7) y=Math.max(y,a.y+u*b.y+v*c.y);
    }
    return y;
  };
}

/** Drop on all distinct tile vertices and upward-facing triangle centres. */
export function palaceDrops(s:Solid, physics:PhysicsWorld) {
  class Rings extends Forms {
    rings:number[][]=[];
    protected override recordRoof(start:number) {
      this.rings.push([...this.indices.view(start)]);
    }
  }
  const forms=new Rings();
  forms.palaceCourt=true;
  forms.solid(s);
  const geo=forms.geometry(), p=geo.attributes.position;
  const heightAt=visibleHeight(geo);
  const {min,max}=s.box;
  // Include the entire silhouette: wall walks change which higher roofs
  // can be reached. No movement-height exemption for a crown or its trim.
  const extent=(x:number,z:number)=>Math.max(x-max.x,min.x-x,z-max.z,min.z-z,0);
  let reachableTrim=0;
  for(let i=0;i<p.count;i++)
    reachableTrim=Math.max(reachableTrim,extent(p.getX(i),p.getZ(i)));
  const rings=forms.rings.map(indices=>{
    const sites=new Map<string,{x:number;z:number}>();
    let reach=0,lowest=Infinity;
    for(const i of indices) {
      const x=p.getX(i),z=p.getZ(i),y=p.getY(i),key=`${x},${z}`;
      reach=Math.max(reach,extent(x,z));lowest=Math.min(lowest,y);
      sites.set(key,{x,z});
    }
    for(let i=0;i<indices.length;i+=3) {
      const a=indices[i],b=indices[i+1],c=indices[i+2];
      if((p.getZ(b)-p.getZ(a))*(p.getX(c)-p.getX(a))<=(p.getX(b)-p.getX(a))*(p.getZ(c)-p.getZ(a))) continue;
      const x=(p.getX(a)+p.getX(b)+p.getX(c))/3,z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3;
      sites.set(`${x},${z}`,{x,z});
    }
    let landed=0,shared=0,misses=0,maxGap=0,floating=0,obstructed=0;
    for(const {x,z} of sites.values()) {
      const body={...BODY_SIZE.player,pos:{x,y:max.y+.15,z},vel:{x:0,y:-18,z:0}};
      // A gallery runs into a taller tower. A drop starting inside its wall
      // tests depenetration instead of footwear. Count these separately and
      // also test the entire eave in isolation (see palaceContact.mjs).
      if(!physics.isFree(bodyBox(body))) {obstructed++;continue;}
      const hit=physics.moveAndCollide(body,1/60);
      // At the two south corners the foot spans two equally high galleries.
      // Physics returns just the first support. Count that tie only over the
      // tested cap itself (allow Float32 packing), never over empty trim.
      const support=hit.groundSolid;
      const tie=support!==s && s.tag==='palace-gallery' && support?.tag===s.tag &&
        support.group===s.group && support.box.max.y===max.y && extent(body.pos.x,body.pos.z)<.00005;
      if(hit.grounded && (support===s || tie) && body.pos.y>=max.y-.001) {
        landed++;
        if(tie) shared++;
        const gap=Math.abs(body.pos.y-heightAt(body.pos.x,body.pos.z));
        if(gap>.05) floating++;
        maxGap=Math.max(maxGap,gap);
      }
      else misses++;
    }
    return {reach,lowest,drops:sites.size,landed,shared,misses,maxGap,floating,obstructed};
  });
  geo.dispose();
  return {reachableTrim,rings};
}
