import * as T from 'three';

// A reflecting pool has no strip coordinates: its paint is entirely in
// world space. Keep its exposed shoreline and the opposite bank of each
// current, then triangulate the dry-cut outline just once, at load time.
type Point = T.Vector2 & {elevation:number};
type Face = { a:Point; b:Point; c:Point; x0:number; x1:number; z0:number; z1:number; stream:boolean };
type Edge = { a:Point; b:Point; face:Face; cuts:Point[] };
const cross=(a:Point,b:Point,p:T.Vector2)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);

export function cutPool(pool:T.BufferGeometry, currents:T.BufferGeometry[]) {
  const bounds=pool.boundingBox!;
  const nodes=new Map<string,Point>(), faces:Face[]=[], edges:Edge[]=[];
  function point(x:number,z:number,elevation:number) {
    const key=`${Math.round(x*1e6)}:${Math.round(z*1e6)}`;
    let p=nodes.get(key);
    if(!p) nodes.set(key,p=Object.assign(new T.Vector2(x,z),{elevation}));
    return p;
  }
  for(const geo of [pool,...currents]) {
    const p=geo.attributes.position, index=geo.index!, stream=geo!==pool;
    const points:Point[]=[], rim=new Map<Point,Map<Point,Edge>>();
    const read=(i:number)=>points[i]??=point(p.getX(i),p.getZ(i),p.getY(i));
    for(let i=0;i<index.count;i+=3) {
      const j=index.getX(i), k=index.getX(i+1), l=index.getX(i+2);
      const x0=Math.min(p.getX(j),p.getX(k),p.getX(l)), x1=Math.max(p.getX(j),p.getX(k),p.getX(l));
      const z0=Math.min(p.getZ(j),p.getZ(k),p.getZ(l)), z1=Math.max(p.getZ(j),p.getZ(k),p.getZ(l));
      if(stream && (x0>bounds.max.x || x1<bounds.min.x || z0>bounds.max.z || z1<bounds.min.z ||
        Math.abs(p.getY(j)-bounds.min.y)>.5)) continue;
      const a=read(j);let b=read(k),c=read(l);
      if(cross(a,b,c)<0) [b,c]=[c,b];
      if(cross(a,b,c)<1e-10) continue;
      const face={a,b,c,x0,x1,z0,z1,stream};
      faces.push(face);
      for(const [u,v] of [[a,b],[b,c],[c,a]]) {
        if(rim.get(v)?.delete(u)) continue;
        if(!rim.has(u)) rim.set(u,new Map());
        rim.get(u)!.set(v,{a:u,b:v,face,cuts:[u,v]});
      }
    }
    for(const out of rim.values()) for(const edge of out.values()) edges.push(edge);
  }
  // Split even same-strip crossings: at a sharp bend, successive inside
  // mitres can overtake each other. Only the outermost bank survives.
  edges.sort((a,b)=>Math.min(a.a.x,a.b.x)-Math.min(b.a.x,b.b.x));
  for(let i=0;i<edges.length;i++) {
    const {a,b,cuts}=edges[i];
    for(let j=i+1;j<edges.length;j++) {
      const {a:c,b:d}=edges[j];
      if(Math.min(c.x,d.x)>Math.max(a.x,b.x)) break;
      if(a===c||a===d||b===c||b===d) continue;
      const u=cross(a,b,c),v=cross(a,b,d);
      if(u*v>0 || u===v) continue;
      const s=cross(c,d,a),t=cross(c,d,b);
      if(s*t>0 || s===t) continue;
      const f=s/(s-t), g=u/(u-v);
      const hit=point(a.x+f*(b.x-a.x),a.y+f*(b.y-a.y),edges[i].face.stream ?
        T.MathUtils.lerp(a.elevation,b.elevation,f) : T.MathUtils.lerp(c.elevation,d.elevation,g));
      cuts.push(hit); edges[j].cuts.push(hit);
    }
  }
  const next=new Map<Point,Point>();
  const mid=new T.Vector2();
  faces.sort((a,b)=>a.x0-b.x0);
  for(const {a,face,cuts} of edges) {
    cuts.sort((u,v)=>a.distanceToSquared(u)-a.distanceToSquared(v));
    for(let i=1;i<cuts.length;i++) {
      const u=cuts[i-1],v=cuts[i];
      if(u===v) continue;
      const p=mid.lerpVectors(u,v,.5);
      let inside=false,hidden=false;
      for(const f of faces) {
        if(p.x<f.x0) break;
        if(f===face || p.x>f.x1 || p.y<f.z0 || p.y>f.z1) continue;
        if(cross(f.a,f.b,p)<0 || cross(f.b,f.c,p)<0 || cross(f.c,f.a,p)<0) continue;
        if(!face.stream || f.stream) { hidden=true; break; }
        inside=true;
      }
      if(!hidden && (!face.stream || inside)) {
        if(face.stream) next.set(v,u); else next.set(u,v);
      }
    }
  }
  const loops:Point[][]=[];
  for(const start of next.keys()) {
    const loop:Point[]=[];
    let p:Point|undefined=start;
    while(p && next.has(p)) {
      const from:Point=p;
      loop.push(from); p=next.get(from); next.delete(from);
    }
    // Ignore zero-width spurs and slivers between quantised copies of
    // tangent segments. Only a closed perimeter can bound a patch.
    const i=p && loop.indexOf(p);
    if(i===undefined || i<0) continue;
    const ring=loop.slice(i);
    if(Math.abs(T.ShapeUtils.area(ring))>1e-5) loops.push(ring);
  }
  const pos:number[]=[], indices:number[]=[];
  const holes=loops.filter(loop=>T.ShapeUtils.isClockWise(loop));
  for(const outer of loops) {
    if(holes.includes(outer)) continue;
    const inner=holes.filter(([p])=>{
      let within=false;
      for(let i=0;i<outer.length;i++) {
        const a=outer[i],b=outer[(i+1)%outer.length];
        if((a.y>p.y)!==(b.y>p.y) && (cross(a,b,p)>0)===(b.y>a.y)) within=!within;
      }
      return within;
    });
    const offset=pos.length/3;
    for(const tri of T.ShapeUtils.triangulateShape(outer,inner)) for(const i of tri) indices.push(offset+i);
    for(const loop of [outer,...inner]) for(const p of loop) pos.push(p.x,p.elevation,p.y);
  }
  if(!indices.length) return;
  pool.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  pool.deleteAttribute('uv');pool.deleteAttribute('run');
  pool.setIndex(indices);
  pool.computeBoundingBox();pool.computeBoundingSphere();
}
