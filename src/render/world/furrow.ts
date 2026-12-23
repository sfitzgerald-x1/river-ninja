import * as T from 'three';
import type { Hunt, LevelPath, TerrainData } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { Rng } from '../../core/math';
import { crook } from './paths';

/** Only the hunter's trails. The stables and the village road keep their own wash. */
export function forestWay(id: string) { return id.startsWith('forest-trail-'); }
export type SnowLine = LevelPath & { faint?: boolean };

// Match the b–d diagonals drawn by ground.ts, including twist subdivisions.
// Never lift the bed: live stamps are 16 mm above this same surface.
function snowY(field: Heightfield, x: number, z: number) {
  const { originX, originZ, cellSize, cols, heights } = field.data;
  if(x<originX || z<originZ || x>=field.maxX || z>=field.maxZ) return field.height(x,z);
  const u = (x-originX)/cellSize, v = (z-originZ)/cellSize;
  const i = Math.floor(u) + Math.floor(v)*cols;
  const twist = heights[i]-heights[i+1]-heights[i+cols]+heights[i+cols+1];
  let n = 1;
  while (Math.abs(twist) > 4*.049*n*n) n *= 2;
  const a = u*n%1, b = v*n%1;
  return field.height(x,z)-twist*Math.min(a*b,(1-a)*(1-b))/(n*n);
}

const smooth=T.MathUtils.smoothstep;
const TILE=32;
const LIMIT=40000*3;
interface Sector { x:number; z:number; start:number; end:number; visible:boolean; }

/** One draw, one fixed upload buffer. All sections are wholly under the snow
 * by 15 m. The extra radius covers a tile's diagonal and camera hysteresis. */
export function nearby(geometry:T.BufferGeometry, sectors:Sector[], all:Uint16Array|Uint32Array) {
  const buffer=all.slice(0,LIMIT);
  const index=new T.BufferAttribute(buffer,1).setUsage(T.DynamicDrawUsage);
  geometry.setIndex(index);
  geometry.setDrawRange(0,0);
  let lastX=Infinity,lastZ=Infinity;
  return (x:number,z:number) => {
    if ((x-lastX)**2+(z-lastZ)**2<.25) return;
    lastX=x;lastZ=z;
    let changed=false;
    for(const tile of sectors) {
      const dist=(x-tile.x)**2+(z-tile.z)**2;
      const show=dist<(tile.visible?20*20:18.5*18.5);
      if(show!==tile.visible) { tile.visible=show; changed=true; }
    }
    if(!changed) return;
    let count=0;
    for(const tile of sectors) if(tile.visible) {
      const n=tile.end-tile.start;
      if(count+n>buffer.length) break;
      for(let i=tile.start;i<tile.end;i++) buffer[count++]=all[i];
    }
    geometry.setDrawRange(0,count);
    index.clearUpdateRanges();
    if(count) { index.addUpdateRange(0,count); index.needsUpdate=true; }
  };
}

type Point=LevelPath['points'][number];
const key=(p:Point)=>`${p.x},${p.z}`;

/** The earth corridor already turns gradually within each piece. Carry the
 * same arc across a two-piece continuation, but never round off a choice,
 * the two outgoing arms of an entrance or the end of a bridge. Do this on
 * the drawing copy only, not on the level used for movement and planting. */
function roundBends(ways:SnowLine[], joins:Map<string,number>):void {
  const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
  for(const way of ways) {
    if(way.faint) continue;
    const a=way.points,end=a.at(-1)!;
    if(joins.get(key(end))!==2) continue;
    const next=ways.find(b=>b!==way && !b.faint && b.main===way.main && key(b.points[0])===key(end));
    if(!next) continue;
    const b=next.points;
    // Limit the cut to about 2.5 m along either arm. Short pieces keep
    // at least half of their length for the bend at the other end.
    let i=a.length-1,j=0;
    while(i>Math.floor(a.length/2) && distance(a[i],end)<2.25) i--;
    while(j<Math.floor((b.length-1)/2) && distance(b[j],end)<2.25) j++;
    const vector=(p:Point)=>new T.Vector3(p.x,p.y,p.z);
    // Two-knot pieces still form a single stroke. Never apply the wider
    // fork union twice at a straight seam; it pushes both shoulders out.
    const guard=(p:Point)=>vector(end).lerp(vector(p),Math.min(.5,2.5/(distance(p,end)||1)));
    const before=i===a.length-1 ? guard(a[0]) : vector(a[i]);
    const after=j===0 ? guard(b[1]) : vector(b[j]);
    const curve=new T.QuadraticBezierCurve3(before,vector(end),after);
    const points=[...a.slice(0,i),...curve.getPoints(12),...b.slice(j+1)];
    ways[ways.indexOf(way)]={...way,points};
    ways.splice(ways.indexOf(next),1);
    // The new end can itself be another continuation.
    return roundBends(ways,joins);
  }
}

/** Bake a single signed distance field over the actual built polylines. Each
 * path contributes at most once at a fork, regardless of its sampling rate. */
export function furrow(paths:readonly SnowLine[], plate:T.DataTexture, bounds:T.Box2,
  field:Heightfield, sun={x:.12,y:.34,z:.93}, openings?:Pick<Hunt,'glades'|'clearings'>) {
  const { width:w, height:h, data }=plate.image;
  const dx=(bounds.max.x-bounds.min.x)/w, dz=(bounds.max.y-bounds.min.y)/h;
  const x0=bounds.min.x+dx*.5, z0=bounds.min.y+dz*.5;
  const ways=paths.filter(p=>p.surface==='earth' && p.points.length>=2);
  if(!ways.length) return;
  const joins=new Map<string,number>();
  for(const way of ways) if(!way.faint) for(const point of [way.points[0],way.points.at(-1)!]) {
    const k=key(point); joins.set(k,(joins.get(k)??0)+1);
  }
  roundBends(ways,joins);
  const edge=new Float32Array(w*h).fill(2), fade=new Uint8Array(w*h);
  const stroke=new Float32Array(w*h).fill(2), touched:number[]=[];
  const active:number[]=[];
  for(const {id,points,main,faint} of ways) {
    const half=faint ? .34 : main ? .68 : .45;
    const start=points[0], end=points.at(-1)!;
    // Two outgoing paths can share an entrance: they must not close it
    // across the approach from the Ronin or the far end of the bridge.
    const [from,to]=id.split('-').slice(-2);
    const entry=from==='S0';
    const openStart=joins.get(key(start))===1 || from==='B1E';
    const openEnd=joins.get(key(end))===1 || to==='B1E';
    const reach=half+1.1;
    for(let l=1;l<points.length;l++) {
      const a=points[l-1], b=points[l], tx=b.x-a.x, tz=b.z-a.z;
      const inv=1/(tx*tx+tz*tz);
      if(!Number.isFinite(inv)) continue;
      const left=Math.max(1,Math.floor((Math.min(a.x,b.x)-reach-x0)/dx));
      const right=Math.min(w-2,Math.ceil((Math.max(a.x,b.x)+reach-x0)/dx));
      const top=Math.max(1,Math.floor((Math.min(a.z,b.z)-reach-z0)/dz));
      const bottom=Math.min(h-2,Math.ceil((Math.max(a.z,b.z)+reach-z0)/dz));
      for(let j=top;j<=bottom;j++) for(let i=left;i<=right;i++) {
        const x=x0+i*dx-a.x,z=z0+j*dz-a.z,k=j*w+i;
        const t=Math.max(0,Math.min(1,(x*tx+z*tz)*inv));
        const d=Math.sqrt((x-t*tx)**2+(z-t*tz)**2)-half;
        if(d>=1.1 || d>=stroke[k]) continue;
        if(stroke[k]===2) touched.push(k);
        stroke[k]=d;
      }
    }
    for(let n=0;n<touched.length;n++) {
      const k=touched[n],i=k%w,j=(k-i)/w;
      const x=x0+i*dx,z=z0+j*dz;
      let weight=1;
      if(faint) {
        // Only a trace in the powder. It never closes a regular trail's exit.
        weight=.50*smooth((x-end.x)**2+(z-end.z)**2,.08,3.6);
        if(weight===0 || edge[k]<stroke[k]) { stroke[k]=2; continue; }
      } else {
        if(openStart) weight=smooth((x-start.x)**2+(z-start.z)**2,2.25,9);
        if(openEnd) weight=Math.min(weight,smooth((x-end.x)**2+(z-end.z)**2,2.25,9));
        if(entry) weight*=smooth((x-start.x)**2+(z-start.z+.95)**2,2.25,5.3);
      }
      if(edge[k]===2) active.push(k);
      // Round the inside of every meeting, not just the favourite at J19.
      edge[k]=faint?stroke[k]:-crook(-edge[k],-stroke[k],1.05);
      fade[k]=Math.max(fade[k],Math.round(255*weight));
      stroke[k]=2;
    }
    touched.length=0;
  }
  // Leave the glade, camps and open ascent flat. Small junction discs are
  // foliage clearances, not cuts in the trail network.
  for(const {pos,radius} of [...openings?.glades??[],...openings?.clearings??[]]) {
    if(radius<7) continue;
    const l=Math.max(0,Math.floor((pos.x-radius-x0)/dx)), r=Math.min(w-1,Math.ceil((pos.x+radius-x0)/dx));
    const t=Math.max(0,Math.floor((pos.z-radius-z0)/dz)), b=Math.min(h-1,Math.ceil((pos.z+radius-z0)/dz));
    for(let j=t;j<=b;j++) for(let i=l;i<=r;i++) {
      const d=(x0+i*dx-pos.x)**2+(z0+j*dz-pos.z)**2;
      fade[j*w+i]*=smooth(d,(radius-2)**2,radius*radius);
    }
  }

  // Reuse the per-stroke scratch space for relief. Zero is unbroken ground.
  const relief=stroke; relief.fill(0);
  const rng=new Rng(7041), grain=new Float32Array(128*128);
  for(let i=0;i<grain.length;i++) grain[i]=rng.next()-.5;
  const noise=(x:number,z:number)=>{
    const u=Math.floor(x),v=Math.floor(z),s=x-u,t=z-v;
    const a=(v&127)*128,b=((v+1)&127)*128,l=u&127,q=(u+1)&127;
    return (grain[a+l]*(1-s)+grain[a+q]*s)*(1-t)+(grain[b+l]*(1-s)+grain[b+q]*s)*t;
  };
  const light=Math.hypot(sun.x,sun.z)||1;
  for(let n=0;n<active.length;n++) {
    const k=active[n];
    if(edge[k]>.78 || !fade[k]) continue;
    const i=k%w, x=x0+i*dx,z=z0+((k-i)/w)*dz,p=fade[k]/255;
    const wind=.15*noise(1.7*x,1.7*z)+.081*noise(5*z,5*x);
    const grit=rng.next()-.5,d=edge[k]+wind+.042*grit;
    const rim=smooth(d,-.045,.087)*(1-smooth(d,.11,.34));
    const broken=noise(10*x,11*z)+.86*grit;
    const chips=smooth(broken,-.08,.62)*(1-smooth(d,.14,.51));
    const rise=(.065+.071*noise(3*x,3*z))*rim+.133*chips*smooth(d,0,.085);
    const bed=smooth(edge[k],-.025,.045);
    // At the coarsest pitch a wind notch can erase the only crest sample
    // in the cross-section. Retain a low shoulder beneath the broken top.
    const base=edge[k]>.066 && edge[k]<.18 ? .029 : 0;
    const crest=Math.max(base,rise-.037*smooth(d,.15,.5));
    relief[k]=Math.max(0,Math.min(.255,(1.33*crest+.035)*bed*p-.035));
    const dent=noise(8*x+2*z+wind,6*z-4*x)+.82*noise(14*z+4*x,12*x-8*z)+.43*grit;
    const facing=((edge[k+1]-edge[k-1])*sun.x/dx+(edge[k+w]-edge[k-w])*sun.z/dz)/(2*light);
    const lee=smooth(facing,.015,.57)*(1-smooth(Math.abs(d+.068),.024,.31));
    const debris=smooth(d,.12,.35)*(1-smooth(d,.32,.73))*smooth(broken,.13,.62);
    // A pale, broad shoulder survives mip filtering. Only the bank between
    // the bed and the sun casts into it; never draw two parallel blue rules.
    const frost=(1-smooth(facing,.015,.57))*smooth(d,-.18,.04)*(1-smooth(d,.12,.48));
    const pressure=Math.max(-126,Math.min(61,(-20+88*dent-lee*(101+24*grit))*(1-smooth(d,-.09,.32))-debris*74+49*frost));
    data![k]=Math.round(128+pressure*p);
  }
  // Cast towards the tread, once. Broad pressure remains beyond the geometry.
  const sx=sun.x/Math.max(.22,sun.y)/dx, sz=sun.z/Math.max(.22,sun.y)/dz;
  for(let n=0;n<active.length;n++) {
    const k=active[n],rise=relief[k];
    if(rise<=.012 || (edge[k+1]-edge[k-1])*sx+(edge[k+w]-edge[k-w])*sz<=0) continue;
    const x=k%w,z=(k-x)/w;
    for(let s=0;s<rise;s+=.03) {
      const i=x-Math.round(sx*s),j=z-Math.round(sz*s);
      if(i<0 || i>=w || j<0 || j>=h || edge[j*w+i]>.16) continue;
      const at=j*w+i;
      data![at]=Math.min(data![at],Math.round(128-119*smooth(rise-s,0,.14)));
    }
  }

  const vertices:number[]=[], rise:number[]=[], indices:number[]=[], sectors:Sector[]=[];
  const ids=new Uint32Array(edge.buffer);ids.fill(0);
  function vertex(k:number) {
    if(!ids[k]) {
      const i=k%w,j=(k-i)/w;
      // Opening a hidden path must not shuffle vertices elsewhere.
      const x=x0+dx*(i+.21*grain[k&16383]),z=z0+dz*(j+.21*grain[(k+6251)&16383]);
      // Reduce isolated spikes without adding triangles. Every exposed edge
      // dives under the ground rather than skimming along it.
      const avg=.25*(relief[k-1]+relief[k+1]+relief[k-w]+relief[k+w]);
      const y=relief[k] ? relief[k]*.77+avg*.23 : -.027;
      vertices.push(x,snowY(field,x,z)+y,z);
      rise.push(y);ids[k]=rise.length;
    }
    return ids[k]-1;
  }
  for(let row=0;row<h-1;row+=TILE) for(let col=0;col<w-1;col+=TILE) {
    const start=indices.length;
    const bottom=Math.min(row+TILE,h-1),right=Math.min(col+TILE,w-1);
    for(let j=row;j<bottom;j++) for(let i=col;i<right;i++) {
      const k=j*w+i,n=k+w;
      if(!(relief[k] || relief[k+1] || relief[n] || relief[n+1])) continue;
      const a=vertex(k), b=vertex(n), c=vertex(n+1), d=vertex(k+1);
      // Follow the gentler diagonal so neighbouring chips share shoulders.
      if(Math.abs(rise[a]-rise[c])<Math.abs(rise[b]-rise[d])) indices.push(a,b,c,a,c,d);
      else indices.push(a,b,d,b,c,d);
    }
    if(indices.length>start) sectors.push({x:x0+(col+TILE/2)*dx,z:z0+(row+TILE/2)*dz,start,end:indices.length,visible:false});
  }
  if(!indices.length) return;
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('rise',new T.Float32BufferAttribute(rise,1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const all=geometry.index!.array as Uint16Array|Uint32Array;
  return {geometry,sectors,all};
}

export interface SnowJob {
  lines:SnowLine[];
  terrain:TerrainData;
  bounds:number[];
  width:number;
  height:number;
  ink:Uint8Array;
  sun:{x:number;y:number;z:number};
  openings:Pick<Hunt,'glades'|'clearings'>;
}

/** Same bake in the module worker and on browsers without workers. */
export function bakeSnow(job:SnowJob) {
  const {bounds,ink,width,height}=job;
  const area=new T.Box2(new T.Vector2(bounds[0],bounds[1]),new T.Vector2(bounds[2],bounds[3]));
  const plate=new T.DataTexture(ink,width,height,T.RedFormat);
  const banks=furrow(job.lines,plate,area,new Heightfield(job.terrain),job.sun,job.openings);
  if(!banks) return {ink};
  const {position,normal,rise}=banks.geometry.attributes;
  return {ink,mesh:{position:position.array,normal:normal.array,rise:rise.array,all:banks.all,sectors:banks.sectors}};
}
