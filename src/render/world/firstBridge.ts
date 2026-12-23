import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

type Point = [number, number, number];
const ink = '#2d201c', cedar = '#754631', red = '#b0341d', brass = '#dc9d48', hemp = '#cca66f';
const planks = ['#aa7248','#b58055','#96613f','#895639','#94694b','#ac7856'];
const slats = ['#865033','#995d3c',cedar,'#8e583c'];
const midX = ({box:b}: Solid) => (b.min.x+b.max.x)/2;
const midZ = ({box:b}: Solid) => (b.min.z+b.max.z)/2;

// Separate vertices at the folds, so the ink outline picks up the cut edges.
class Faces {
  private p:number[]=[];
  private rgb:number[]=[];
  private indices:number[]=[];
  private tint = new T.Color();
  quad(a:Point,b:Point,c:Point,d:Point,color:string,tone=1) {
    const i=this.p.length/3;
    this.tint.set(color).multiplyScalar(tone);
    this.p.push(...a,...b,...c,...d);
    for(let k=0;k<4;k++) this.rgb.push(this.tint.r,this.tint.g,this.tint.b);
    this.indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  block(l:number,r:number,y:number,top:number,z:number,end:number,color:string) {
    this.rail((l+r)/2,z,end,top,top,r-l,top-y,color);
    for(const p of [z,end]) this.quad([l,y,p],[r,y,p],[r,top,p],[l,top,p],color,.68);
  }
  // Open joins: the handrail has no coincident caps between sections.
  rail(x:number,z:number,end:number,y:number,top:number,w:number,h:number,color:string) {
    const l=x-w/2, r=x+w/2;
    this.quad([l,y,z],[l,top,end],[r,top,end],[r,y,z],color,1.35);
    this.quad([l,y-h,z],[r,y-h,z],[r,top-h,end],[l,top-h,end],ink);
    for(const side of [l,r]) this.quad([side,y,z],[side,y-h,z],[side,top-h,end],[side,top,end],color);
  }
  ring(x:number,y:number,z:number,h:number,r:number,tip:number,color:string,cap=false) {
    const pt=(i:number,dy:number,radius:number):Point=>[x+radius*Math.cos(i*Math.PI/4),y+dy,z+radius*Math.sin(i*Math.PI/4)];
    for(let i=0;i<8;i++) this.quad(pt(i,0,r),pt(i,h,tip),pt(i+1,h,tip),pt(i+1,0,r),color);
    if(cap) for(let i=0;i<8;i+=2) this.quad([x,y+h,z],pt(i+2,h,tip),pt(i+1,h,tip),pt(i,h,tip),color);
  }
  finish() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.rgb,3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

// One soft wash for all four lights. Depth-tested, so a cane between the
// camera and the light still reads as a dark stroke. No local shadow maps.
function lamplight(centres:Point[]) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(centres.flatMap(p=>[...p,...p,...p,...p]),3));
  g.setAttribute('uv',new T.Float32BufferAttribute(centres.flatMap(()=>[-1,-1,1,-1,1,1,-1,1]),2));
  g.setIndex(centres.flatMap((_,i)=>[0,1,2,0,2,3].map(k=>4*i+k)));
  g.computeBoundingSphere(); g.boundingSphere!.radius+=1.3;
  return new T.Mesh(g,new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`varying vec2 offset;
      void main(){
        offset=uv;
        vec4 p=modelViewMatrix*vec4(position,1.);
        p.xy+=offset*1.15;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`varying vec2 offset;
      void main(){
        float d=max(0.,1.-length(offset));
        gl_FragColor=vec4(1.,.32,.042,.68*d*d*d);
      }`,
  }));
}

/** The first crossing runs north. Use only serialized pieces, never builder
 * state. An older map with just the flat deck and beams keeps its old art. */
export function firstBridge(solids:readonly Solid[]) {
  const group=solids.filter(s=>s.group===1320);
  const tagged=(tag:string)=>group.filter(s=>s.tag===tag).sort((a,b)=>midZ(a)-midZ(b));
  const posts=tagged('first-bridge-post'), boards=tagged('beam'), spans=tagged('bridge');
  if(spans.length!==1 || boards.length!==2 || posts.length!==4) return;
  const {min:a,max:b}=spans[0].box;
  const timber=new Faces(), paper=new Faces(), lights:Point[]=[];
  const rng=new Rng(1320);
  // Stagger the joints so the ink lines stay distinct in the foreshortened
  // road view. Each cut is shared by both boards, exactly on the deck plane.
  const y=b.y;
  for(const [lo,hi,width] of [[a.z,a.z+1,.5],[a.z+1,b.z-1,.375],[b.z-1,b.z,.5]]) {
    const count=Math.round((hi-lo)/width);
    let z=lo;
    for(let i=1;i<=count;i++) {
      const end=i===count?hi:lo+i*width+rng.range(-.07,.07);
      const color=rng.pick(planks), seam=z+.037;
      const strip=(l:number,r:number,s:number,e:number,c:string,k=1)=>
        timber.quad([l,y,s],[l,y,e],[r,y,e],[r,y,s],c,k);
      strip(a.x,b.x,z,seam,ink);
      strip(a.x+.39,b.x-.39,seam,end,color);
      for(const side of [-1,1]) {
        const edge=side<0?a.x:b.x, at=(d:number)=>edge-side*d;
        const wash=1+.9*Math.exp(-Math.min(z-a.z,b.z-z));
        strip(edge,at(.39),seam,z+.1,color,.76*wash);
        strip(edge,at(.31),z+.1,z+.14,color,.79*wash);
        strip(at(.31),at(.35),z+.1,z+.14,ink);
        strip(at(.35),at(.39),z+.1,z+.14,color,.92*wash);
        strip(edge,at(.39),z+.14,end,color,.84*wash);
      }
      z=end;
    }
  }
  for(const x of [a.x,b.x]) timber.quad([x,y,a.z],[x,y,b.z],[x,a.y,b.z],[x,a.y,a.z],cedar);
  // The road falls away at the corners. Carry the cedar sill down into
  // the bank, inside the deck footprint and below the walking surface.
  const sillBottom=Math.min(a.y-1,...posts.map(p=>p.box.min.y));
  for(const z of [a.z,b.z]) {
    const inner=z+(z===a.z ? .64 : -.64);
    timber.quad([a.x,a.y,z],[a.x,y,z],[b.x,y,z],[b.x,a.y,z],cedar);
    timber.block(a.x,b.x,sillBottom,a.y,Math.min(z,inner),Math.max(z,inner),cedar);
  }
  timber.quad([a.x,a.y,a.z],[b.x,a.y,a.z],[b.x,a.y,b.z],[a.x,a.y,b.z],ink);

  // The four freestanding lamps have square feet, including the corners a
  // diagonal jump can touch. No return crosses the gap to the railing.
  for(const post of posts) {
    const {min,max}=post.box, x=midX(post), z=midZ(post), top=max.y;
    const band=(base:number,h:number,pad:number,color:string)=>timber.block(
      min.x-pad,max.x+pad,base,base+h,min.z-pad,max.z+pad,color);
    band(min.y,top-min.y-.08,0,cedar);
    band(top-.09,.09,.012,ink);
    band(top-.11,.03,.01,brass);
    band(top-.32,.11,.01,red);
    band(y+.015,.1,.012,ink);
    for(const d of [.24,.29,.58,.63,.68]) band(y+d,.043,.013,hemp);
    timber.ring(x,top,z,.07,.18,.20,ink,true);
    const radius=(j:number)=>.168+.109*Math.sin(Math.PI*j/10);
    const colors=['#e33e0c','#ff7217','#ffa12d','#ffd460','#fff3ae'];
    for(let j=0;j<10;j++) paper.ring(x,top+.07+.064*j,z,.064,radius(j),radius(j+1),colors[Math.min(j,9-j)]);
    timber.ring(x,top+.71,z,.06,.204,.204,ink,true);
    timber.ring(x,top+.77,z,.065,.215,.071,cedar,true);
    timber.ring(x,top+.835,z,.065,.055,.035,brass,true);
    lights.push([x,top+.39,z]);
  }
  for(const board of boards) {
    const line=midX(board), {min,max}=board.box;
    const start=min.z, end=max.z;
    // The continuous collider stops even a shuriken. Leave light slots, not
    // shoot-through bays. Both end slats finish flush with the board ends.
    const gap=.037, length=max.z-min.z, count=Math.max(1,Math.round(length/.16));
    const pitch=(length+gap)/count;
    for(let i=0;i<count;i++) {
      const z=min.z+i*pitch;
      timber.block(min.x,max.x,min.y,max.y,z,z+pitch-gap,rng.pick(slats));
    }
    const side=Math.sign(line-midX(spans[0])), width=max.x-min.x;
    const low=max.y+.008, high=max.y+.14;
    const arch=(t:number)=>4*t*(1-t);
    const rail=(t:number)=>low+(high-low)*arch(t);
    const beam=(t:number)=>b.y+.015+.255*arch(t);
    const zAt=(t:number)=>start+t*(end-start);
    const bays=Math.max(1,Math.round((end-start)/2.2));
    // The deep bow is fascia on the river face only, never over the deck.
    const trim=line+side*(width/2+.014), depth=.65;
    timber.block(min.x,max.x,a.y,b.y,min.z,max.z,cedar);
    for(const z of [start,end-.32]) timber.block(min.x,max.x,sillBottom,a.y,z,z+.32,cedar);
    const ropeX=line-side*(width/2-.012);
    for(const z of [start,end]) {
      // End grain: no face shared with the end slat.
      const cap=z+(z===start?-.002:.002);
      timber.quad([trim-.024,beam(0),cap],[trim+.024,beam(0),cap],
        [trim+.024,beam(0)-depth,cap],[trim-.024,beam(0)-depth,cap],ink);
      timber.quad([min.x-.013,low,cap],[max.x+.013,low,cap],
        [max.x+.013,low-.15,cap],[min.x-.013,low-.15,cap],ink);
    }
    for(let i=0;i<=bays;i++) {
      const t=i/bays, z=zAt(t), y=rail(t);
      const at=Math.min(end-.12,Math.max(start+.12,z));
      const top=Math.min(y+.035,max.y+.098);
      const band=(base:number,h:number,pad:number,color:string)=>timber.block(
        min.x-pad,max.x+pad,base,base+h,at-.09-pad,at+.09+pad,color);
      band(min.y,top-min.y-.08,.005,cedar);
      band(top-.09,.09,.019,ink);
      band(top-.11,.03,.017,brass);
      for(const d of [.19,.24,.29,.56,.61]) band(y-d,.043,.02,hemp);
      if(i===bays) continue;
      for(let j=0;j<6;j++) {
        const u=(i+j/6)/bays, v=(i+(j+1)/6)/bays;
        timber.rail(trim,zAt(u),zAt(v),beam(u),beam(v),.048,depth,cedar);
        const z0=zAt(u), z1=zAt(v);
        const rope=(p:number)=>rail((i+p)/bays)-.485-.37*p*(1-p);
        timber.rail(line,z0,z1,rail(u),rail(v),width+.026,.15,'#995631');
        // Rope ends disappear into the bindings on the terminal uprights.
        const from=i===0 && j===0?at:z0;
        const to=i===bays-1 && j===5?end-.12:z1;
        timber.rail(ropeX,from,to,rope(j/6),rope((j+1)/6),.061,.064,hemp);
      }
    }
  }
  const wood=new T.Mesh(timber.finish(),new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
  wood.castShadow=wood.receiveShadow=true;
  const lamps=new T.Mesh(paper.finish(),new T.MeshBasicMaterial({vertexColors:true}));
  return {meshes:[wood,lamps,lamplight(lights)],parts:new Set([...spans,...boards,...posts])};
}
