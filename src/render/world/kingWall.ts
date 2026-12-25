import * as T from 'three';
import type { Solid } from '../../core/contract';
import { blankMap } from './blankMap';
import type { Panel } from './mirrorSight';
import { Rng, type Box3 } from '../../core/math';
import type { Heightfield } from '../../core/terrain';

type Point = [number, number, number];
export const stone = ['#a6a49c', '#9e9b99', '#898685', '#ada598', '#99978d', '#b9b0a4', '#857e7a', '#969998'];
export const damp = ['#757665', '#7b796b', '#686b61', '#8a8a78'];

// Carry the lintel's courses across the adjoining walls on both banks.
// Only the lowest (buried) row needs to end at a different height.
export function courseHeight(base:number, top:number) {
  const rise=top-.65-base;
  return rise/Math.max(1,Math.round(rise/.8));
}

export function riverLintel(solids: readonly Solid[], grate: Box3) {
  return solids.find(({tag,box:b})=>tag==='king-wall' && b.min.x<=grate.min.x && b.max.x>=grate.max.x &&
    b.min.z<=grate.min.z && b.max.z>=grate.max.z && b.min.y>=grate.max.y)?.box;
}

// A turret has three adjacent slide-off slabs, not three narrow towers. Bond
// them up to their common height and retain the irregular crest above it.
function spans(parts: Solid[]) {
  const runs: Box3[] = [], slabs: Box3[] = [], towers: Box3[][] = [];
  for (const { box: b } of parts) {
    if (Math.abs(b.max.x-b.min.x-1.2)<.001 && Math.abs(b.max.z-b.min.z-3.6)<.001) slabs.push(b);
    else runs.push(b);
  }
  slabs.sort((a,b)=>a.min.z-b.min.z || a.min.x-b.min.x);
  for (const b of slabs) {
    const group = towers[towers.length-1], prev = group?.[group.length-1];
    if (prev && prev.min.z===b.min.z && prev.max.x===b.min.x) group.push(b);
    else towers.push([b]);
  }
  return {runs,towers};
}

/** Inline with the pass masonry. The gate batch loads and releases their one
 * atlas. All the variation in the long walls is baked into this static mesh. */
export function kingWall(solids: readonly Solid[], terrain: Heightfield) {
  const parts = solids.filter(s=>s.tag==='king-wall');
  if (!parts.length) return;
  const {runs,towers} = spans(parts);
  const panels:Panel[]=[];
  const grate = solids.find(s=>s.tag==='sakura-water-grate')?.box;
  const lintel = grate && riverLintel(parts,grate);
  const positions: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  const rng = new Rng(901), tint = new T.Color();
  function vertex([x,y,z]:Point, light:number, tile:number, u:number, v:number) {
    positions.push(x,y,z);
    colors.push(tint.r*light,tint.g*light,tint.b*light);
    if (tile<0) uv.push(.93,.064);
    else if (tile===12) uv.push(.75+u*.25,1-v*1520/2048);
    else uv.push(((tile%3)*512+8+u*496)/2048,1-(Math.floor(tile/3)*512+8+v*496)/2048);
  }
  function quad(a:Point,b:Point,c:Point,d:Point,color:string,light:number,tile=-1) {
    const i = positions.length/3;
    tint.set(color);
    vertex(a,light,tile,0,1); vertex(b,light,tile,1,1);
    vertex(c,light,tile,1,0); vertex(d,light,tile,0,0);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  function block(x:number,z:number,y:number,top:number,w:number,d:number,color:string) {
    const row = (h:number):Point[] => [[x-w/2,h,z-d/2],[x+w/2,h,z-d/2],[x+w/2,h,z+d/2],[x-w/2,h,z+d/2]];
    const a=row(y), b=row(top);
    for(let j=0;j<4;j++) {
      const k=(j+1)%4;
      quad(a[j],a[k],b[k],b[j],color,[.67,.9,.8,.72][j],rng.int(0,2));
    }
    quad(b[0],b[1],b[2],b[3],color,1.07,5);
    quad(a[0],a[1],a[2],a[3],color,.32);
  }
  // Straight courses but irregular stones. A folded lip at the upper edge
  // catches the light; the lower edge sinks into the dark joint. No shelf.
  function masonry({min:a,max:b}: Box3, crest:number) {
    const w=b.x-a.x, d=b.z-a.z;
    const bank=lintel && a.z===lintel.min.z && b.z===lintel.max.z && b.y===lintel.max.y &&
      (a.x===lintel.max.x || b.x===lintel.min.x);
    const step=bank ? courseHeight(lintel.min.y,lintel.max.y) : (crest-a.y)/Math.max(1,Math.round((crest-a.y)/.8));
    const layers=Math.max(1,Math.round((crest-a.y)/step));
    // At a bare elbow the transverse run owns the corner, including its
    // projecting cap. Don't stack two coplanar courses where a tower was.
    const bareEnd=d>w && !towers.some(t=>t[0].min.z<b.z && t[0].max.z>b.z &&
      t[0].min.x<=a.x && t[t.length-1].max.x>=b.x);
    const cross=bareEnd && runs.find(r=>r.max.y===b.y && r.min.x<=a.x && r.max.x>=b.x &&
      r.min.z>a.z && r.min.z<b.z && r.max.z>b.z && r.max.x-r.min.x>r.max.z-r.min.z);
    if(cross) b={...b,z:cross.min.z};
    for(const axis of ['x','z'] as const) for(const sign of [-1,1]) {
      const across=axis==='x', edge=across?'z':'x';
      const face=sign>0?b[edge]:a[edge];
      const p=(u:number,y:number,h:number):Point => across?[u,y,face+sign*h]:[face+sign*h,y,u];
      const start=a[axis], end=b[axis];
      const light=across?(sign>0?.86:.77):(sign>0?1:.84);
      quad(p(start,a.y,-.034),p(end,a.y,-.034),p(end,crest,-.034),p(start,crest,-.034),'#48453e',light);
      panels.push({alongX:across,plane:face-sign*.034,left:start,right:end,foot:a.y,top:crest});
      for(let row=0;row<layers;row++) {
        const high=crest-(layers-row-1)*step-.015;
        const base=row===0?a.y:crest-(layers-row)*step;
        for(let u=start;u<end-.001;) {
          let next=u+rng.range(.94,2.26);
          if(end-next<.51) next=end;
          const mid=p((u+next)/2,base,0), grade=terrain.height(mid[0],mid[2]);
          const moss=base<grade+rng.range(.45,1.55);
          const color=rng.pick(moss?damp:stone), tile=moss?rng.int(6,8):rng.int(0,5);
          const shade=light*(row===layers-1?.78:1);
          const l=u+.012, r=next-.013, y=base+.016;
          const h=rng.range(.008,.039)+(base-grade<1.2?.021:0);
          const tl=p(l+rng.range(.009,.075),high-.055,h), tr=p(r-.032,high-.045,h);
          const bl=p(l+.02,y+.038,h*.7), br=p(r-rng.range(.01,.085),y+.035,h*.7);
          quad(bl,br,tr,tl,color,shade,tile);
          quad(tl,tr,p(r,high,-.036),p(l,high,-.036),color,shade*1.36,tile);
          quad(p(l,y,-.036),p(r,y,-.036),br,bl,color,shade*.49,tile);
          u=next;
        }
      }
    }
    // Stop the projecting coping just short of the next run.
    function coping(depth:number,lo:number,hi:number,color:string) {
      const end=cross?b.z-depth/2:b.z;
      block((a.x+b.x)/2,(a.z+end)/2,lo,hi,w+(w>d?-.006:depth),end-a.z+(d>w?-.006:depth),color);
    }
    coping(.064,crest-.106,crest+.034,'#544f46');
    coping(.115,crest+.034,crest+.23,'#b0a694');
    // Close the underside where a header sits on thicker gate masonry.
    quad([a.x,a.y,a.z],[b.x,a.y,a.z],[b.x,a.y,b.z],[a.x,a.y,b.z],'#49433d',.55);
  }
  function pennant(x:number,y:number,z:number) {
    const cols=12, rows=9;
    block(x+.074,z,y-.073,y+.055,.12,2.36,'#a27c51');
    tint.set('#fff');
    for(let j=0;j<=rows;j++) for(let i=0;i<=cols;i++) {
      const u=i/cols,v=j/rows,fold=Math.sin(u*15+v*4);
      const k=positions.length/3;
      vertex([x+.12+v*(.10+.063*fold),y-5.4*v,z+1.98*(u-.5)+v*v*.22],.88+.15*fold,12,u,v);
      if(i&&j) indices.push(k,k-1,k-cols-2,k,k-cols-2,k-cols-1);
    }
  }
  for(const b of runs) {
    const {min:a,max:c}=b, across=c.x-a.x>c.z-a.z;
    const span=across?'x':'z', depth=across?'z':'x';
    const n=Math.max(1,Math.round((c[span]-a[span])/2.45)), pitch=(c[span]-a[span])/n;
    const crest=c.y-.65;
    masonry(b,crest);
    for(let i=0;i<n;i++) {
      const u=a[span]+(i+.5)*pitch, v=(a[depth]+c[depth])/2;
      const w=pitch*rng.range(.45,.68),d=c[depth]-a[depth]-.075;
      const y=crest+.23, top=c.y-rng.range(0,rng.chance(.18)?.31:.07);
      block(across?u:v,across?v:u,y,top,across?w:d,across?d:w,rng.pick(stone));
    }
  }
  for(const group of towers) {
    const a=group[0].min,b=group[group.length-1].max;
    const top=Math.min(...group.map(s=>s.max.y));
    masonry({min:a,max:b},top-.59);
    for(const {min,max} of group) {
      block((min.x+max.x)/2,(min.z+max.z)/2,top-.36,max.y,max.x-min.x-.035,max.z-min.z-.03,rng.pick(stone));
    }
    // Two sentry cloths facing the road. Keep the toll keeper's smaller
    // pair and seal prominent by leaving the actual lintel clear.
    if(group===towers[1] || group===towers[2]) pennant(b.x,top-1.16,(a.z+b.z)/2);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true,alphaTest:.44,map:blankMap()}));
  mesh.name='King rampart';
  return {mesh,parts:new Set(parts),panels};
}
