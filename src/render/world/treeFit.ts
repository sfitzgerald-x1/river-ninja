import * as T from 'three';
import type { Heightfield } from '../../core/terrain';
import type { Solid } from '../../core/contract';
import type { Sapling } from './nature';

// Bilinear terrain reaches both extrema at corners of clipped grid cells.
export function groundLimit(field:Heightfield,x0:number,x1:number,z0:number,z1:number,upper:boolean) {
  // Stay in grid space. Interpolate each row's ends once, sharing the
  // samples across adjacent cells and both clipped edges of the patch.
  const {originX,originZ,cellSize,cols,rows,heights}=field.data;
  const left=T.MathUtils.clamp((x0-originX)/cellSize,0,cols-1.000001);
  const right=T.MathUtils.clamp((x1-originX)/cellSize,0,cols-1.000001);
  const back=T.MathUtils.clamp((z0-originZ)/cellSize,0,rows-1.000001);
  const front=T.MathUtils.clamp((z1-originZ)/cellSize,0,rows-1.000001);
  const i=Math.floor(left), j=Math.floor(right), tx=left-i, ux=right-j;
  let limit=upper ? -Infinity : Infinity;
  for(let z=back;;z=Math.min(Math.floor(z)+1,front)) {
    const row=Math.floor(z), start=row*cols, t=z-row;
    let k=start+i;
    let a=heights[k]*(1-t)+heights[k+cols]*t;
    for(let col=i;col<=j;col++) {
      k++;
      const b=heights[k]*(1-t)+heights[k+cols]*t;
      const lo=col===i ? a*(1-tx)+b*tx : a;
      const hi=col===j ? a*(1-ux)+b*ux : b;
      limit=upper ? Math.max(limit,lo,hi) : Math.min(limit,lo,hi);
      a=b;
    }
    if(z===front) return limit;
  }
}

// Index every cell a wall spans, including long walls whose centre is far
// from the tree. Visit a shared wall only in the first overlapping cell.
const cell=(p:number)=>Math.floor(p/16);
export class WallGrid {
  private columns=new Map<number,Map<number,Solid[]>>();
  constructor(walls:Solid[]) {
    for(const wall of walls) {
      const {min,max}=wall.box;
      for(let i=cell(min.x);i<=cell(max.x);i++) {
        let column=this.columns.get(i);
        if(!column) this.columns.set(i,column=new Map());
        for(let j=cell(min.z);j<=cell(max.z);j++) {
          let bucket=column.get(j);
          if(!bucket) column.set(j,bucket=[]);
          bucket.push(wall);
        }
      }
    }
  }
  near(x:number,y:number,z:number,scale:number) {
    const r=9*scale, left=cell(x-r), back=cell(z-r), nearby:Solid[]=[];
    for(let i=left;i<=cell(x+r);i++) {
      const column=this.columns.get(i);
      if(!column) continue;
      for(let j=back;j<=cell(z+r);j++) {
        const bucket=column.get(j);
        if(!bucket) continue;
        for(const wall of bucket) {
          const {min,max}=wall.box;
          if(i!==Math.max(left,cell(min.x)) || j!==Math.max(back,cell(min.z))) continue;
          if(max.y>y+2 && min.y<y+10*scale && min.x<x+r && max.x>x-r && min.z<z+r && max.z>z-r)
            nearby.push(wall);
        }
      }
    }
    return nearby;
  }
}

// The three sprays form ONE silhouette. Bake their natural spread, lean
// and rise once per cultivar. Placement may only turn and scale the whole.
export function hardwood(parts:{geometry:T.BufferGeometry;shadow?:T.BufferGeometry}[],cherry:boolean,lowFork=false) {
  const tiles=new Map<number,{bounds:T.Box3; children:T.Box3[]}>();
  const precise=new Map<number,T.Box3>();
  const point=new T.Vector3(), triangle=new T.Box3();
  const limbs=[0,-1,1].map(side=>{
    // A low fork has three spreading sprays instead of a tall central shoot.
    const rise=side ? (cherry?4.9:5.3)+.47*side : lowFork ? 6.2 : cherry?8:9.1;
    const spread=(cherry?10.7:11.8)*(side ? .68 : 1);
    const lean=side*(cherry?3.95:3.37);
    const m=new T.Matrix4().makeRotationY(side*2.17).scale(new T.Vector3(spread,rise,spread));
    m.elements[4]=lean;
    m.setPosition(-.405*lean,-.405*rise,0);
    // A single radius loses the gaps between sprays. Bound whole triangles
    // in small patches instead, including both ends of the distance morph.
    for(const {geometry,shadow} of parts) {
      // Plant against the unpruned envelope. Changing a distant leaf must
      // not turn, lift or remove a tree near a wall.
      const {position:p}=geometry.attributes, index=geometry.index;
      const far=shadow?.attributes.position ?? geometry.attributes.crownTarget;
      for(let i=0;i<(index?.count??p.count);i+=3) {
        triangle.makeEmpty();
        for(let j=i;j<i+3;j++) {
          const k=index?.getX(j)??j;
          triangle.expandByPoint(point.fromBufferAttribute(p,k).applyMatrix4(m));
          if(far) triangle.expandByPoint(point.fromBufferAttribute(far,k).applyMatrix4(m));
        }
        triangle.getCenter(point);
        const key=Math.floor(point.x)*64+Math.floor(point.z);
        let tile=tiles.get(key);
        if(!tile) tiles.set(key,tile={bounds:new T.Box3(),children:[]});
        tile.bounds.union(triangle);
        // In a tight slot don't charge the whole metre patch for the
        // lowest twig. Reserve this tighter bound for the last few trees.
        const id=(Math.floor(point.x*3)*128+Math.floor(point.z*3))*128+Math.floor(triangle.min.y*4);
        const cell=precise.get(id);
        if(cell) cell.union(triangle);
        else {
          const patch=triangle.clone();
          precise.set(id,patch);
          tile.children.push(patch);
        }
      }
    }
    return m;
  });
  // Test the outer edges first so an uphill collision rejects a turn early.
  const outsideFirst=(a:T.Box3,b:T.Box3)=>b.max.x**2+b.max.z**2-a.max.x**2-a.max.z**2;
  return {limbs,lowFork,tiles:[...tiles.values()].sort((a,b)=>outsideFirst(a.bounds,b.bounds))};
}

/** Match the natural fork to the hillside without changing a collision
 * column. A second orientation puts the long axis along the contour. */
export function fitTree({matrix,stem,seed,scenery}:Sapling,shape:ReturnType<typeof hardwood>,field:Heightfield|undefined,walls:WallGrid) {
  const e=matrix.elements, root=e[13],top=stem.top;
  let scale=e[5];
  const x=e[12]+stem.elbow.x,z=e[14]+stem.elbow.z;
  const lift=(stem.profile===3 ? 2.15 : 2.34)+.16*Math.sin(seed*2.41);
  const collar=Math.max(stem.profile ? top-.1 : root,root+lift*scale);
  if(!field) return matrix.clone().setPosition(x,collar,z);
  const nearby=walls.near(x,root,z,scale);
  const yaw=Math.atan2(e[8],e[10]);
  const pose=new T.Matrix4();
  let best=Infinity;
  const limit=Math.max(collar,root+(stem.bark===2 ? 3.34 : 3.16)*scale);
  const hillside=scenery && field.slopeDeg(x,z)>45;
  // A backed trunk must stay on its column. Only decorative hillside
  // stems can lean all the way from the ground towards an open patch.
  let compact=false;
  let score=Infinity;
  function tryPose(angle:number,dx:number,dz:number,join=collar) {
    const c=Math.cos(angle)*scale,s=Math.sin(angle)*scale;
    let pivot=scenery && (dx||dz) ? top : join;
    if(pivot-root>=score*scale || (scenery && pivot>limit)) return;
    function required({min,max}:T.Box3) {
      const u=x+dx+(c*(min.x+max.x)+s*(min.z+max.z))/2;
      const v=z+dz+(c*(min.z+max.z)-s*(min.x+max.x))/2;
      const w=(Math.abs(c)*(max.x-min.x)+Math.abs(s)*(max.z-min.z))/2;
      const d=(Math.abs(s)*(max.x-min.x)+Math.abs(c)*(max.z-min.z))/2;
      const high=groundLimit(field!,u-w,u+w,v-d,v+d,true);
      const foot=scale*min.y;
      const clearance=hillside && high>root && high+2.24>pivot+foot && field!.slopeDeg(u,v)>50 ? .33 : 2.24;
      let height=Math.max(root+2.24,high+clearance);
      for(const {box} of nearby) if(box.min.x<u+w && box.max.x>u-w && box.min.z<v+d && box.max.z>v-d && box.min.y<top+7*scale)
        height=Math.max(height,box.max.y+.12);
      return height-foot;
    }
    for(const tile of shape.tiles) {
      const height=required(tile.bounds);
      if(height<=pivot) continue;
      // A clear metre patch proves all its twigs clear. Only descend into
      // obstructed patches when trying a compact fork against a solid.
      if(compact) {
        for(const patch of tile.children) {
          pivot=Math.max(pivot,required(patch));
          if(pivot-root>=score*scale) return;
        }
      } else {
        pivot=height;
        if((scenery && pivot>limit) || pivot-root>=score*scale) return;
      }
    }
    // A shorter fork on a tall bare leader is still a spindly tree.
    // Compare the required lift relative to the whole crown's scale.
    if((pivot-root)/scale<score) {
      score=(pivot-root)/scale;
      best=pivot;
      pose.makeRotationY(angle).scale(new T.Vector3(scale,scale,scale)).setPosition(x+dx,pivot,z+dz);
    }
  }
  tryPose(yaw,0,0);
  if(best<=limit) return pose;
  // Only probe the contour once the authored turn has failed.
  const r=3*scale;
  const along=Math.atan2(field.height(x-r,z)-field.height(x+r,z),field.height(x,z-r)-field.height(x,z+r));
  for(const offset of scenery ? [0,1.2,1.85,2.35] : [0]) {
    const dx=Math.sin(along)*offset*scale,dz=Math.cos(along)*offset*scale;
    tryPose(along,dx,dz);
    if(best<=limit) return pose;
    tryPose(along+Math.PI,dx,dz);
    if(best<=limit) return pose;
  }
  if(scenery) return;
  // Inside a gully the average gradient may point at the opposite bank.
  for(let i=0;i<8;i++) {
    const angle=i*Math.PI/4;
    tryPose(angle,0,0);
    if(best<=limit) return pose;
  }
  // A short collision sleeve can have a fork already higher than the
  // nominal limit. Keep the full-size spread if that fork fits.
  if(best<=top+.48 || score<=4.1) return pose;
  // Last resort at a solid trunk: a compact cultivar. Scale the entire
  // fork (rise, spread and shear) together; never squeeze a single axis.
  compact=true;
  for(const factor of [1,.9,.8,.7,.6]) {
    scale=e[5]*factor;
    for(let i=0;i<12;i++) {
      tryPose(i*Math.PI/6,0,0);
      if(score<=4.1) return pose;
    }
  }
  if(!stem.profile) return pose;
  // In a narrow gully the base stays fixed. Let the leader branch out
  // above the solid only if the entire route to the crown is open.
  const turns=shape.lowFork ? 24 : 12;
  for(const distance of [1,1.65,2.45,3.3]) for(let i=0;i<turns;i++) {
    const direction=i*2*Math.PI/turns;
    const dx=Math.sin(direction)*distance*e[5], dz=Math.cos(direction)*distance*e[5];
    const u0=Math.min(x,x+dx)-.2,u1=Math.max(x,x+dx)+.2;
    const v0=Math.min(z,z+dz)-.2,v1=Math.max(z,z+dz)+.2;
    if(nearby.some(({box})=>box.min.x<u1 && box.max.x>u0 && box.min.z<v1 && box.max.z>v0)) continue;
    let join=top+.55*distance*e[5];
    for(let j=0;j<6;j++) {
      const a=j/6,b=(j+1)/6;
      const high=groundLimit(field,x+Math.min(dx*a,dx*b)-.15,x+Math.max(dx*a,dx*b)+.15,
        z+Math.min(dz*a,dz*b)-.15,z+Math.max(dz*a,dz*b)+.15,true);
      if(high+2.21>top) join=Math.max(join,top+(high+2.21-top)/Math.max(a,.1));
    }
    if(join-root>score*e[5]) continue;
    for(const factor of [1,.8,.6]) {
      scale=e[5]*factor;
      for(let j=0;j<8;j++) {
        tryPose(j*Math.PI/4,dx,dz,join);
        if(score<=4.1) return pose;
      }
    }
  }
  // Never drop a solid. In the tightest slots ask for a low, spreading
  // fork and check its actual underside against the same terrain.
  return score>4.6 && !shape.lowFork ? undefined : pose;
}
