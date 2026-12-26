import * as T from 'three';
import type { River, Solid } from '../../core/contract';
import { lerp, Rng } from '../../core/math';
import { riverSample } from '../../core/physics';

const pavers = ['#c6c1ad','#b9b9ad','#c8c6b9','#bfc2bd','#a3a39a','#d1cbbb','#adafa9','#b8aa94'];
const granite = ['#aaa99d','#a29f92','#96988f','#afb0a7','#bab6a6'];
const arch = ['#666b69','#72736b','#747b7a','#626767','#83847a'];
const lichen = ['#939650','#a2a35e','#778443','#57603d'];
const joint = '#393b38';
const byZ = (a: Solid,b: Solid) => a.box.min.z-b.box.min.z;

/** Only the newer, vaulted crossings have parapets. Match by group, not by
 * position, id order, span or a non-serialized world-generation record. */
export function cobbleBridges(solids: readonly Solid[], rivers: readonly River[]) {
  const parts = new Set<Solid>();
  const spans: { anchor: Solid; draw: () => T.BufferGeometry }[] = [];
  const groups = new Set<number>();
  for (const s of solids) if (s.tag==='pond-parapet' && s.group!==undefined) groups.add(s.group);
  for (const group of groups) {
    const members = solids.filter(s=>s.group===group);
    const tagged = (tag:string) => members.filter(s=>s.tag===tag).sort(byZ);
    const deck = tagged('pond-slab'), rails = tagged('pond-parapet'), posts = tagged('pond-post');
    if (!deck.length || posts.length!==4) continue;
    const {min,max} = deck[0].box, x=(min.x+max.x)/2, z=(min.z+deck.at(-1)!.box.max.z)/2;
    const left = rails.find(s=>s.box.max.x<=min.x+.01), right = rails.find(s=>s.box.min.x>=max.x-.01);
    if (!left || !right || Math.abs(posts[0].box.min.z-min.z)>.001 ||
        Math.abs(posts.at(-1)!.box.max.z-deck.at(-1)!.box.max.z)>.001 ||
        deck.some((s,i)=>i>0 && Math.abs(deck[i-1].box.max.z-s.box.min.z)>.001)) continue;
    let water: number|undefined;
    for (const r of rivers) {
      const p = riverSample(r,x,z);
      if (p && p.dist<=p.halfWidth && (water===undefined || p.surfaceY>water)) water=p.surfaceY;
    }
    const apron=tagged('temple-step');
    // The old round bearings remain as buried level records, not as piers in the opening.
    for (const s of [...deck,...rails,...posts,...apron,...tagged('stepping-stone')]) parts.add(s);
    const height = Math.max(...rails.map(s=>s.box.max.y))-Math.max(...deck.map(s=>s.box.max.y));
    spans.push({anchor:deck[0],draw:()=>masonry(deck,posts,apron,left.box.min.x,right.box.max.x,height,water)});
  }
  return { parts, spans };
}

/** All stone shares the bank's static ink mesh. The bed and vault are continuous;
 * the pavers, projecting arch ring and coping cast short dark joints over it. */
function masonry(deck: Solid[], posts: Solid[], apron: Solid[], west: number, east: number,
                 railHeight: number, water?: number) {
  const xyz:number[]=[], rgb:number[]=[], indices:number[]=[];
  const rng=new Rng(11731+deck.length), tint=new T.Color();
  const {min,max}=deck[0].box;
  function vertex(x:number,y:number,z:number,c:string,k=1) {
    tint.set(c).multiplyScalar(k);
    xyz.push(x,y,z); rgb.push(tint.r,tint.g,tint.b);
    return xyz.length/3-1;
  }
  function sides(i:number,n:number) {
    for (let a=i;a<i+n;a++) {
      const b=a===i+n-1?i:a+1;
      indices.push(a,b,b+n,a,b+n,a+n);
    }
  }
  function cap(i:number,n:number) {
    for (let a=1;a<n-1;a++) indices.push(i,i+a,i+a+1);
  }
  // Cut block between two cross-sections. Both the underside and the top may slope.
  function stone(l:number,r:number,z:number,end:number,a:number,b:number,u:number,v:number,c:string,
                 startTop=z,endTop=end) {
    const i=vertex(l,a,z,c,.64);
    vertex(l,b,end,c,.64); vertex(r,b,end,c,.64); vertex(r,a,z,c,.64);
    vertex(l,u,startTop,c); vertex(l,v,endTop,c); vertex(r,v,endTop,c); vertex(r,u,startTop,c);
    sides(i,4); cap(i+4,4); indices.push(i,i+2,i+1,i,i+3,i+2);
  }
  // Exposed face of a course laid against the core, with no hidden back or ends.
  function face(x:number,sign:number,z:number,end:number,a:number,b:number,u:number,v:number,c:string) {
    const k=vertex(x,a,z,c,.64);
    vertex(x,u,z,c); vertex(x,v,end,c); vertex(x,b,end,c,.64);
    if (sign>0) cap(k,4);
    else indices.push(k,k+2,k+1,k,k+3,k+2);
  }
  // Eight-sided stones with four independently worn corners and a bevel.
  function worn(l:number,r:number,z:number,end:number,y:number,top:number,h:number,
                c:string,cut:number,bevel:number) {
    const base=xyz.length/3, chips=[0,1,2,3].map(()=>cut*rng.range(.6,1.24));
    for (const upper of [false,true]) {
      const inset=upper?bevel:0;
      for (let i=0;i<4;i++) {
        const sx=i<2?-1:1, sz=i===0||i===3?-1:1;
        for (let j=0;j<2;j++) {
          const x=(sx<0?l:r)-sx*(inset+((i+j)%2?0:chips[i]));
          const t=(sz<0?z:end)-sz*(inset+((i+j)%2?chips[i]:0));
          vertex(x,lerp(y,top,(t-z)/(end-z))+(upper?h:0),t,c,upper?rng.range(.95,1.06):.48);
        }
      }
    }
    sides(base,8); cap(base+8,8);
  }
  // River cobbles are smaller than the cut stones above. The joints meander
  // across the road, independently of both the treads and the coping.
  const pebbles=new Rng(5903+deck.length);
  function pave(start:number,end:number,height:(z:number)=>number) {
    const w=max.x-min.x, rows=Math.max(1,Math.round((end-start)/.285));
    const seam=(row:number,x:number)=>row===0?start:row===rows?end:
      lerp(start,end,row/rows)+.026*Math.sin(row*4.2+x*3)+.015*Math.cos(row*1.7-x*6);
    for (let row=0;row<rows;row++) {
      const n=Math.max(1,Math.round(w/pebbles.range(.265,.335)));
      let l=min.x;
      for (let i=0;i<n;i++) {
        const r=i===n-1?max.x:min.x+w*(i+1)/n+pebbles.range(-.061,.061);
        const c=(i===0||i===n-1)&&pebbles.chance(.2)?'#8f956e':pebbles.pick(pavers);
        const h=pebbles.range(.014,.029), power=pebbles.range(.53,.87);
        const point=(u:number,v:number,lift:number,shade:number)=>{
          const x=lerp(l,r,.5+u*.49), z=lerp(seam(row,x),seam(row+1,x),.5+v*.49);
          return vertex(x,height(z)+lift,z,c,shade);
        };
        // Four high points fan out to a twelve-point water-worn outline.
        const k=xyz.length/3, curve=(t:number)=>Math.sign(t)*Math.pow(Math.abs(t),power);
        for (let j=0;j<4;j++) {
          point((j===0||j===3?1:-1)*pebbles.range(.38,.58),(j<2?-1:1)*pebbles.range(.38,.58),
            h-pebbles.range(0,.008),pebbles.range(1,1.19));
        }
        cap(k,4);
        for (let j=0;j<12;j++) {
          const a=j*Math.PI/6+pebbles.range(-.11,.11);
          point(curve(Math.cos(a))*pebbles.range(.96,1),-curve(Math.sin(a))*pebbles.range(.96,1),-.021,.4);
          const p=k+Math.floor(j/3), q=k+4+j;
          indices.push(p,q,k+4+(j+1)%12);
          if (j%3===0) indices.push(p,k+(j/3+3)%4,q);
        }
        l=r;
      }
    }
  }

  // Join neighbouring midpoints halfway, including the intrados. At the
  // abrupt drop to the foundations keep a vertical return, not a ramp.
  const boundary=(i:number,side:number,under=false)=>{
    const k=under?'min':'max';
    const a=deck[i].box[k].y, b=deck[i+side]?.box[k].y??a;
    return Math.abs(a-b)>.28?a:(a+b)/2;
  };
  const far=deck.at(-1)!.box.max.z, crown=(min.z+far)/2;
  const fan=(z:number)=>z+Math.min(.1,z-min.z,far-z)*(z-crown)/(crown-min.z);
  pave(min.z,far,z=>{
    const i=deck.findIndex(s=>s.box.max.z>=z), {min:a,max:b}=deck[i].box;
    return lerp(boundary(i,-1),boundary(i,1),(z-a.z)/(b.z-a.z));
  });
  for (let i=0;i<deck.length;i++) {
    const {min:a,max:b}=deck[i].box, z=a.z, end=b.z;
    const y=boundary(i,-1), top=boundary(i,1), lo=boundary(i,-1,true), hi=boundary(i,1,true);
    // Between its corner posts the bridge ends in the posts' own plane. Stop
    // the dark core beside them there: two stones in one plane flicker.
    const posted=posts.some(({box:p})=>p.min.z<=z+.001 && p.max.z>=end-.001);
    stone(posted?min.x:west+.018,posted?max.x:east-.018,z,end,lo,hi,y-.02,top-.02,joint);
    for (const s of [-1,1]) {
      const x=s<0?west:east, inner=s<0?min.x:max.x;
      const l=Math.min(x,inner), r=Math.max(x,inner);
      // The spandrel gets shallower towards the keystone. The ring stands
      // proud of it; turn each joint outwards towards its own springing.
      const thick=Math.min(.4,y-lo-.09,top-hi-.09);
      const key=Math.abs(z-crown)<.001 || Math.abs(end-crown)<.001;
      const u=lo+thick, v=hi+thick;
      const ring=key?'#bcaf91':rng.pick(arch);
      const lip=x+s*(key ? .096 : .057), back=x-s*.03;
      if (water===undefined || Math.max(u,v)>water) {
        const start=z===crown?z:z+.012, finish=end===crown?end:end-.012;
        stone(Math.min(lip,back),Math.max(lip,back),start,finish,lo,hi,u,v,ring,fan(start),fan(finish));
      }
      const count=Math.max(1,Math.ceil(Math.max(y-lo,top-hi)/.35));
      for (let j=0;j<count;j++) {
        const low=j/count, high=(j+1)/count;
        face(x+s*rng.range(.008,.024),s,z+.009,end-.009,lerp(lo,y-.035,low),lerp(hi,top-.035,low),
          lerp(lo,y-.035,high)-.017,lerp(hi,top-.035,high)-.017,rng.pick(granite));
      }
      // Little broken tongues of moss follow the wet stones at both springings.
      if (water!==undefined && Math.min(lo,hi)<water+.33) {
        for (let k=0;k<4;k++) {
          const base=Math.max(water-.07,lerp(lo,hi,(k+.5)/4)+.012);
          face(x+s*rng.range(.065,.087),s,lerp(z,end,k/4),lerp(z,end,(k+1)/4),
            base,base,base+rng.range(.09,.28),base+rng.range(.07,.22),rng.pick(lichen));
        }
      }
      const h=railHeight;
      if (!posted) stone(l+.012,r-.012,z,end,y-.08,top-.08,y+h-.018,top+h-.018,joint);
      const block=rng.pick(granite);
      for (const plane of [l,r]) face(plane,plane===r?1:-1,z+.009,end-.009,y-.04,top-.04,y+h-.137,top+h-.137,block);
      stone(l-.025,r+.025,z+.004,end-.004,y+h-.13,top+h-.13,y+h-.07,top+h-.07,'#757973');
      worn(l-.032,r+.032,z+.004,end-.004,y+h-.075,top+h-.075,.083,rng.pick(pavers),.025,.017);
    }
  }
  for (const {box:{min:a,max:b}} of posts) {
    const h=b.y, near=a.z<crown;
    const z=near?a.z-.038:a.z, end=near?b.z:b.z+.038;
    stone(a.x-.006,b.x+.006,a.z,b.z,a.y,a.y,h-.18,h-.18,'#9e9f93');
    stone(a.x-.025,b.x+.025,a.z-.025,b.z+.025,h-.99,h-.99,h-.715,h-.715,'#777d66');
    stone(a.x-.019,b.x+.019,a.z-.019,b.z+.019,h-.715,h-.715,h-.68,h-.68,'#b6b4a7');
    stone(a.x-.012,b.x+.012,a.z-.012,b.z+.012,h-.19,h-.19,h-.128,h-.128,joint);
    stone(a.x-.038,b.x+.038,z,end,h-.13,h-.13,h-.075,h-.075,'#99978b');
    worn(a.x-.039,b.x+.039,z,end,h-.076,h-.076,.092,'#d5d0bc',.021,.081);
  }
  for (const {box:{min:a,max:b}} of apron) {
    stone(a.x,b.x,a.z,b.z,a.y,a.y,b.y-.02,b.y-.02,joint);
    pave(a.z,b.z,()=>b.y);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  g.setIndex(indices);
  return g;
}
