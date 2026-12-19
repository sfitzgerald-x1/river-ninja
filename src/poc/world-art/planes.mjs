// Area test for depth competition. A shared edge, an opposite-facing interior
// joint or two layers of identical pigment are not rival visible surfaces.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const eps=.00005; // 50 microns: accommodates Float32 packing at the far fort

function overlap(a,b) {
  const n=a.normal;
  if(dot(n,b.normal)<.999999 || b.points.some(p=>Math.abs(dot(n,p)-a.d)>eps)) return;
  let poly=a.points;
  for(let j=0;j<3;j++) {
    const p=b.points[j], side=cross(n,sub(b.points[(j+1)%3],p));
    const next=[];
    for(let i=0;i<poly.length;i++) {
      const x=poly[i], y=poly[(i+1)%poly.length];
      const u=dot(side,sub(x,p)),v=dot(side,sub(y,p));
      if(u>=0) next.push(x);
      if((u>=0)!==(v>=0)) next.push(x.map((s,k)=>s+(y[k]-s)*u/(u-v)));
    }
    if(next.length<3) return;
    poly=next;
  }
  let area=0;
  for(let i=2;i<poly.length;i++) area+=dot(n,cross(sub(poly[i-1],poly[0]),sub(poly[i],poly[0])))*.5;
  if(area<.00001) return;
  const center=n.map((_,k)=>poly.reduce((s,p)=>s+p[k],0)/poly.length);
  return {area,center,normal:n,names:[a.name,b.name],colors:[a.ink,b.ink].sort(),triangles:[a.index,b.index]};
}

export function inspect(pieces) {
  const bad=[];
  // Sweep in world Z; retire triangles behind the next chunk. Don't compare
  // the separate village fixture against the ascent occupying the same space.
  for(const village of [false,true]) {
    const bins=new Map();
    const sorted=pieces.filter(p=>p.name.startsWith('village-')===village);
    sorted.sort((a,b)=>a.box.min.z-b.box.min.z);
    let last=-Infinity;
    for(const piece of sorted) {
      if(piece.box.min.z>last+16) {
        last=piece.box.min.z-eps;
        for(const [key,faces] of bins) {
          const keep=faces.filter(f=>f.hi[2]>=last);
          if(keep.length) bins.set(key,keep);else bins.delete(key);
        }
      }
      scan(piece,bins,bad);
    }
  }
  return bad.sort((a,b)=>b.area-a.area);
}

function scan({name,geo},bins,bad) {
    const {position:p,color:c}=geo.attributes,ix=geo.index;
    for(let i=0;i<(ix?.count??p.count);i+=3) {
      const ids=[i,i+1,i+2].map(j=>ix?ix.getX(j):j);
      const points=ids.map(j=>[p.getX(j),p.getY(j),p.getZ(j)]);
      const [a,b,e]=points,n=cross(sub(b,a),sub(e,a)),size=Math.hypot(...n);
      if(size<.00002) continue;
      const normal=n.map(x=>x/size),d=dot(normal,a);
      // A per-vertex gradient isn't interchangeable with another face
      // just because the triangles happen to share their first vertex.
      const ink=c?Array.from(c.array.subarray(ids[0]*c.itemSize,(ids[0]+1)*c.itemSize)).join('.'):'plain';
      const solid=!c||ids.slice(1).every(j=>{
        for(let k=0;k<c.itemSize;k++) if(c.array[j*c.itemSize+k]!==c.array[ids[0]*c.itemSize+k]) return false;
        return true;
      });
      const lo=a.map((x,k)=>Math.min(x,b[k],e[k])),hi=a.map((x,k)=>Math.max(x,b[k],e[k]));
      const face={name,points,lo,hi,d,normal,ink,solid,index:i/3};
      // Hash by dominant normal axis and spatial cell, not by rounded
      // plane constant: tilted planes can straddle quantization boundaries.
      const axis=normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
      const u=(axis+1)%3,v=(axis+2)%3;
      // One-metre cells keep the many sub-metre masonry facets and their
      // neighbours local without changing the plane or area tolerances.
      for(let x=Math.floor(lo[u]);x<=Math.floor(hi[u]);x++) for(let y=Math.floor(lo[v]);y<=Math.floor(hi[v]);y++) {
        const key=`${axis}:${x}:${y}`;
        if(!bins.has(key)) bins.set(key,[]);
        const bin=bins.get(key);
        for(const other of bin) {
          if((solid&&other.solid&&other.ink===ink) || other.last===face || other.hi[axis]<lo[axis]-eps || other.lo[axis]>hi[axis]+eps ||
            other.hi[u]<=lo[u] || other.lo[u]>=hi[u] || other.hi[v]<=lo[v] || other.lo[v]>=hi[v]) continue;
          other.last=face;
          const hit=overlap(other,face);
          if(hit) bad.push(hit);
        }
        bin.push(face);
      }
    }
}
