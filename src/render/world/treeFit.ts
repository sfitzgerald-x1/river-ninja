import * as T from 'three';
import type { Heightfield } from '../../core/terrain';
import type { Solid } from '../../core/contract';
import type { Sapling } from './nature';

// Bilinear terrain reaches both extrema at corners of clipped grid cells.
export function groundLimit(field:Heightfield,x0:number,x1:number,z0:number,z1:number,upper:boolean) {
  const {originX,originZ,cellSize}=field.data;
  let limit=upper ? -Infinity : Infinity;
  for(let i=Math.floor((x0-originX)/cellSize);i<=Math.ceil((x1-originX)/cellSize);i++) {
    const x=T.MathUtils.clamp(originX+i*cellSize,x0,x1);
    for(let j=Math.floor((z0-originZ)/cellSize);j<=Math.ceil((z1-originZ)/cellSize);j++) {
      const z=T.MathUtils.clamp(originZ+j*cellSize,z0,z1);
      const y=field.height(x,z);
      limit=upper ? Math.max(limit,y) : Math.min(limit,y);
    }
  }
  return limit;
}

// The three sprays form ONE silhouette. Bake their natural spread, lean
// and rise once per cultivar. Placement may only turn and scale the whole.
export function hardwood(parts:{geometry:T.BufferGeometry}[],cherry:boolean,lowFork=false) {
  const tiles=new Map<number,T.Box3>();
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
    for(const {geometry} of parts) {
      const {position:p,crownTarget:far}=geometry.attributes, index=geometry.index;
      for(let i=0;i<(index?.count??p.count);i+=3) {
        triangle.makeEmpty();
        for(let j=i;j<i+3;j++) {
          const k=index?.getX(j)??j;
          triangle.expandByPoint(point.fromBufferAttribute(p,k).applyMatrix4(m));
          if(far) triangle.expandByPoint(point.fromBufferAttribute(far,k).applyMatrix4(m));
        }
        triangle.getCenter(point);
        const key=Math.floor(point.x)*64+Math.floor(point.z);
        const tile=tiles.get(key);
        if(tile) tile.union(triangle); else tiles.set(key,triangle.clone());
        // In a tight slot don't charge the whole metre patch for the
        // lowest twig. Reserve this tighter bound for the last few trees.
        const id=(Math.floor(point.x*3)*128+Math.floor(point.z*3))*128+Math.floor(triangle.min.y*4);
        const cell=precise.get(id);
        if(cell) cell.union(triangle); else precise.set(id,triangle.clone());
      }
    }
    return m;
  });
  // Test the outer edges first so an uphill collision rejects a turn early.
  const outsideFirst=(a:T.Box3,b:T.Box3)=>b.max.x**2+b.max.z**2-a.max.x**2-a.max.z**2;
  return {limbs,lowFork,tiles:[...tiles.values()],precise:[...precise.values()].sort(outsideFirst)};
}

/** Match the natural fork to the hillside without changing a collision
 * column. A second orientation puts the long axis along the contour. */
export function fitTree({matrix,stem,seed,scenery}:Sapling,shape:ReturnType<typeof hardwood>,field:Heightfield|undefined,walls:Solid[]) {
  const e=matrix.elements, root=e[13],top=stem.top;
  let scale=e[5];
  const x=e[12]+stem.elbow.x,z=e[14]+stem.elbow.z;
  const lift=(stem.profile===3 ? 2.15 : 2.34)+.16*Math.sin(seed*2.41);
  const collar=Math.max(stem.profile ? top-.1 : root,root+lift*scale);
  if(!field) return matrix.clone().setPosition(x,collar,z);
  const nearby=walls.filter(({box:{min,max}})=>max.y>root+2 && min.y<root+10*scale &&
    min.x<x+9*scale && max.x>x-9*scale && min.z<z+9*scale && max.z>z-9*scale);
  // Look past the planting cell: a vertical face may start just beyond
  // an entirely flat root. Turn the long axis across, not into, that bank.
  const r=3*scale;
  const along=Math.atan2(field.height(x-r,z)-field.height(x+r,z),field.height(x,z-r)-field.height(x,z+r));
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
    for(const {min,max} of compact ? shape.precise : shape.tiles) {
      const u=x+dx+(c*(min.x+max.x)+s*(min.z+max.z))/2;
      const v=z+dz+(c*(min.z+max.z)-s*(min.x+max.x))/2;
      const w=(Math.abs(c)*(max.x-min.x)+Math.abs(s)*(max.z-min.z))/2;
      const d=(Math.abs(s)*(max.x-min.x)+Math.abs(c)*(max.z-min.z))/2;
      const high=groundLimit(field!,u-w,u+w,v-d,v+d,true);
      const clearance=hillside && high>root && field!.slopeDeg(u,v)>50 ? .33 : 2.24;
      pivot=Math.max(pivot,Math.max(root+2.24,high+clearance)-scale*min.y);
      for(const {box} of nearby) if(box.min.x<u+w && box.max.x>u-w && box.min.z<v+d && box.max.z>v-d && box.min.y<top+7*scale)
        pivot=Math.max(pivot,box.max.y+.12-scale*min.y);
      if(pivot-root>=score*scale) return;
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
  for(const offset of scenery ? [0,1.2,1.85,2.35] : [0]) {
    const dx=Math.sin(along)*offset*scale,dz=Math.cos(along)*offset*scale;
    tryPose(along,dx,dz);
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
      for(let j=0;j<8;j++) tryPose(j*Math.PI/4,dx,dz,join);
      if(score<=4.1) return pose;
    }
  }
  // Never drop a solid. In the tightest slots ask for a low, spreading
  // fork and check its actual underside against the same terrain.
  return score>4.6 && !shape.lowFork ? undefined : pose;
}
