import { BufferGeometry, Vector3 } from 'three';
import { fanJoin } from './fanJoin';

/** Join the 16 flutes of gardenBole to the six-sided branchBrush strokes.
 * Work after fitting and yaw, before packing. Keep the crown's outer knots,
 * leaf stamps, spray centres and the entire collision-height bole. */
export function gardenFork(wood:BufferGeometry,offset:number,starts:number[],thinLeader=false) {
  const p=wood.attributes.position,c=wood.attributes.color;
  const at=(i:number)=>new Vector3().fromBufferAttribute(p,i);
  const put=(i:number,v:Vector3)=>p.setXYZ(i,v.x,v.y,v.z);
  const middle=(k:number,n:number)=>{
    const sum=new Vector3();
    for(let j=0;j<n;j++) sum.add(at(k+j));
    return sum.divideScalar(n);
  };
  // The eighth ring meets the column. Reuse both spare rings above
  // it to swell into the fork instead of making a flat, open stump.
  const foot=offset-48,top=offset-16,base=middle(foot,16);
  const arms=starts.map(s=>offset+s+6);
  const radius=at(foot).distanceTo(base);
  const target=middle(arms[0]+6,6);
  const fan=arms.length>3;
  const centre=base.clone().lerp(target,thinLeader?.11:.055);
  centre.y=base.y+Math.min(fan?.23:.17,Math.max(.087,(target.y-base.y)*.17));
  const rim=Array.from({length:16},(_,i)=>top+i);
  rim.forEach((k,i)=>{
    const flute=at(foot+i).sub(base);
    put(k-16,flute.clone().multiplyScalar(.95).add(base.clone().lerp(centre,.51)));
    put(k,flute.multiplyScalar(fan?1.02:.94).add(centre));
  });
  // The first ring of each old arm was buried in the shaft. Drop its
  // faces; its slots can now hold the central loop of a blossom fan.
  const roots=new Set(arms.map(k=>k-6));
  const old=wood.index!.array, indices:number[]=[];
  for(let j=0;j<old.length;j+=3) {
    const low=Math.min(old[j],old[j+1],old[j+2]);
    if(low>=offset && roots.has(low-(low-offset)%6)) continue;
    indices.push(old[j],old[j+1],old[j+2]);
  }
  const edge=fan?.225:.48;
  for(const [i,k] of arms.entries()) {
    const upper=middle(k+6,6),aim=upper.clone().sub(centre);
    const end=centre.clone().addScaledVector(aim,.48);
    end.y=Math.max(end.y,centre.y+Math.min(.12,radius*.54));
    // Begin on the same side as each outgoing arm. A slender leader
    // carries the central tuft; the lateral branches share its area.
    const lateral=new Vector3(aim.x,0,aim.z);
    if(i && lateral.lengthSq()>0) {
      lateral.setLength(radius*(fan?.84:.68));
      end.x=centre.x+lateral.x+.31*aim.x;end.z=centre.z+lateral.z+.31*aim.z;
    }
    const a=middle(k,6),size=radius*(i?edge:fan?.34:arms.length===1?.84:.62);
    for(let j=0;j<6;j++) {
      const v=at(k+j).sub(a).normalize();
      put(k+j,v.multiplyScalar(size).add(end));
    }
    if(arms.length===3) {
      // Two offshoots start on sprig's first elbow. Move their buried
      // sockets with it, keeping their wrists, buds and stamps in place.
      // The fitted ring is asymmetric; use its actual centre after tapering.
      const elbow=middle(k,6),stride=(starts[1]/6-7)/5; // seven spine rings, five paired twigs
      for(const ring of [7,7+stride]) {
        const socket=k-6+6*ring,delta=elbow.clone().sub(middle(socket,6));
        for(let j=0;j<6;j++) put(socket+j,at(socket+j).add(delta));
      }
    }
    // The ginkgo originally stepped to nearly twice the trunk diameter.
    if(thinLeader) for(let j=2;j<=21;j++) {
      const ring=k+(j-1)*6,mid=middle(ring,6);
      for(let l=ring;l<ring+6;l++) {
        const v=at(l).sub(mid);
        put(l,v.clampLength(0,radius*(.85-.034*j)).add(mid));
      }
    }
  }
  let inner=0;
  fanJoin(rim,arms,at,i=>{
    const slot=arms[Math.floor(inner/6)]-6+inner%6;inner++;
    put(slot,at(i).lerp(centre,.58));
    c.setXYZ(slot,c.getX(i),c.getY(i),c.getZ(i));
    return slot;
  },indices);
  wood.setIndex(indices);wood.computeVertexNormals();
}

/** Run the existing ash/umber value changes along the crown's strokes.
 * The inner six-sided strokes use both light and dark sides of the bole. */
export function crownGrain(wood:BufferGeometry,start:number) {
  const c=wood.attributes.color;
  for(let k=start;k<c.count;k++) {
    const t=(k-start)%6,f=.96+.17*Math.cos(t*2.8)+.12*Math.sin(t+.009*(k-start));
    c.setXYZ(k,c.getX(k)*f,c.getY(k)*f,c.getZ(k)*f);
  }
}
