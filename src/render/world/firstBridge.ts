import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

type Point = [number, number, number];
const ink = '#2d201c', cedar = '#754631', red = '#b0341d', brass = '#dc9d48', hemp = '#cca66f';
const planks = ['#a77148','#ad7951','#976443','#926142','#946b4d','#a47453'];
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
  const posts=tagged('first-bridge-post'), rails=tagged('first-bridge-rail');
  if(posts.length!==4 || !rails.length) return;
  const boards=tagged('beam'), spans=tagged('bridge');
  const base=spans.find(s=>s.box.max.z-s.box.min.z>1);
  const steps=spans.filter(s=>s!==base);
  if(!base || !steps.length || boards.length!==2) return;
  const {min:a,max:b}=base.box;
  const timber=new Faces(), paper=new Faces(), lights:Point[]=[];
  const rng=new Rng(1320);
  // Carry each walking surface to its exact edge, including the two flat
  // landings. The seam and peg are inlaid, not offset faces over the wood.
  const deck=[{lo:a.z,hi:steps[0].box.min.z,y:b.y},
    ...steps.map(({box})=>({lo:box.min.z,hi:box.max.z,y:box.max.y})),
    {lo:steps[steps.length-1].box.max.z,hi:b.z,y:b.y}];
  for(const [i,{lo,hi,y}] of deck.entries()) {
    for(const z of [lo,(lo+hi)/2]) {
      const color=rng.pick(planks), end=z+(hi-lo)/2;
      const strip=(l:number,r:number,s:number,e:number,c:string,k=1)=>
        timber.quad([l,y,s],[l,y,e],[r,y,e],[r,y,s],c,k);
      strip(a.x,b.x,z,z+.012,ink);
      strip(a.x+.39,b.x-.39,z+.012,end,color);
      for(const side of [-1,1]) {
        const edge=side<0?a.x:b.x, at=(d:number)=>edge-side*d;
        const wash=1+.9*Math.exp(-Math.min(z-a.z,b.z-z));
        strip(edge,at(.39),z+.012,z+.1,color,.76*wash);
        strip(edge,at(.31),z+.1,z+.14,color,.79*wash);
        strip(at(.31),at(.35),z+.1,z+.14,ink);
        strip(at(.35),at(.39),z+.1,z+.14,color,.92*wash);
        strip(edge,at(.39),z+.14,end,color,.84*wash);
      }
    }
    for(const x of [a.x,b.x]) timber.quad([x,y,lo],[x,y,hi],[x,a.y,hi],[x,a.y,lo],cedar);
    const prev=i?deck[i-1].y:a.y;
    if(prev!==y) timber.quad([a.x,prev,lo],[a.x,y,lo],[b.x,y,lo],[b.x,prev,lo],ink);
  }
  timber.quad([a.x,b.y,b.z],[a.x,a.y,b.z],[b.x,a.y,b.z],[b.x,b.y,b.z],ink);
  timber.quad([a.x,a.y,a.z],[b.x,a.y,a.z],[b.x,a.y,b.z],[a.x,a.y,b.z],ink);

  for(const board of boards) {
    const x=midX(board), sameSide=(s:Solid)=>Math.abs(midX(s)-x)<.1;
    const ends=posts.filter(sameSide), line=rails.filter(sameSide);
    if(ends.length!==2 || !line.length) return;
    const start=midZ(ends[0]), end=midZ(ends[1]);
    // Keep the original arch for the posts, ropes and lower stringer.
    const low=board.box.max.y, rise=Math.max(...line.map(s=>s.box.max.y))-low;
    const rail=(t:number)=>low+rise*Math.sin(Math.PI*t);
    const zAt=(t:number)=>start+t*(end-start);
    const bays=line.length+2;
    // Ease up from each bare board, then flatten towards the old crown.
    // The south step is higher than 30 cm: bury the last few cm of the
    // join inside the existing upright rather than lifting the bare rail.
    const crown=zAt(.5);
    for(const side of [-1,1]) {
      const outer=side<0?start:end, piece=side<0?line[0]:line[line.length-1];
      const edge=side<0?piece.box.min.z:piece.box.max.z;
      const step=piece.box.max.y-low, shoulder=Math.min(.145,step/2);
      for(const [from,to,y0,y1] of [[outer,edge,low,low+shoulder],
        [edge,crown,low+step-shoulder,low+rise]]) {
        const count=Math.ceil(Math.abs(to-from)*6*bays/(end-start));
        let z=from, y=y0;
        for(let j=1;j<=count;j++) {
          const t=j/count, next=from+(to-from)*t;
          const top=y0+(y1-y0)*(from===outer?t*t:t*(2-t));
          if(side<0) timber.rail(x,z,next,y,top,.135,.123,'#995631');
          else timber.rail(x,next,z,top,y,.135,.123,'#995631');
          z=next; y=top;
        }
      }
    }
    for(const z of [start,end]) timber.quad([x-.18,low-.82,z],[x+.18,low-.82,z],
      [x+.18,low-1.14,z],[x-.18,low-1.14,z],ink);
    for(let i=0;i<=bays;i++) {
      const t=i/bays, z=zAt(t), y=rail(t);
      const post=i===0?ends[0]:i===bays?ends[1]:undefined;
      const foot=post?.box.min.y??(y-1.06), top=post?.box.max.y??y+.115, r=post ? .163 : .108;
      timber.ring(x,foot,z,top-foot,r,r*.94,cedar);
      timber.ring(x,top-.09,z,.09,r+.01,r,ink,true);
      timber.ring(x,top-.11,z,.03,r+.009,r+.009,brass);
      timber.ring(x,y-.78,z,.1,r+.012,r+.012,ink);
      for(const d of [.17,.22,.27,.56,.61]) timber.ring(x,y-d,z,.043,r+.012,r+.009,hemp);
      if(post) {
        timber.ring(x,top-.32,z,.11,r+.007,r+.007,red);
        timber.ring(x,top,z,.07,.18,.20,ink,true);
        const radius=(j:number)=>.168+.109*Math.sin(Math.PI*j/10);
        const colors=['#e33e0c','#ff7217','#ffa12d','#ffd460','#fff3ae'];
        for(let j=0;j<10;j++) paper.ring(x,top+.07+.064*j,z,.064,radius(j),radius(j+1),colors[Math.min(j,9-j)]);
        timber.ring(x,top+.71,z,.06,.204,.204,ink,true);
        timber.ring(x,top+.77,z,.065,.215,.071,cedar,true);
        timber.ring(x,top+.835,z,.065,.055,.035,brass,true);
        lights.push([x,top+.39,z]);
      }
      if(i===bays) continue;
      for(let j=0;j<6;j++) {
        const u=(i+j/6)/bays, v=(i+(j+1)/6)/bays;
        // A continuous edge stringer seats the uprights outside the deck.
        timber.rail(x,zAt(u),zAt(v),rail(u)-.82,rail(v)-.82,.36,.32,cedar);
        const rope=(p:number)=>rail((i+p)/bays)-.485-.37*p*(1-p);
        timber.rail(x,zAt(u),zAt(v),rope(j/6),rope((j+1)/6),.061,.064,hemp);
      }
    }
  }
  const wood=new T.Mesh(timber.finish(),new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
  wood.castShadow=wood.receiveShadow=true;
  const lamps=new T.Mesh(paper.finish(),new T.MeshBasicMaterial({vertexColors:true}));
  return {meshes:[wood,lamps,lamplight(lights)],parts:new Set([...spans,...boards,...rails,...posts])};
}
