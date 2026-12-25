import * as T from 'three';
import { look } from '../look/state';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

type Point = [number, number, number];
const ink = '#2d201c', cedar = '#754631', red = '#b0341d', brass = '#dc9d48', hemp = '#cca66f';
const planks = ['#aa7248','#b58055','#96613f','#895639','#94694b','#ac7856'];
const slats = ['#865033','#995d3c',cedar,'#8e583c'];
const midX = ({box:b}: Solid) => (b.min.x+b.max.x)/2;

// Separate vertices at the folds, so the ink outline picks up the cut edges.
export class Faces {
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
  rail(x:number,z:number,end:number,y:number,top:number,w:number,h:number,color:string,endH=h) {
    const l=x-w/2, r=x+w/2;
    this.quad([l,y,z],[l,top,end],[r,top,end],[r,y,z],color,1.35);
    this.quad([l,y-h,z],[r,y-h,z],[r,top-endH,end],[l,top-endH,end],ink);
    for(const side of [l,r]) this.quad([side,y,z],[side,y-h,z],[side,top-endH,end],[side,top,end],color);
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
export function lamplight(centres:Point[]) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(centres.flatMap(p=>[...p,...p,...p,...p]),3));
  g.setAttribute('uv',new T.Float32BufferAttribute(centres.flatMap(()=>[-1,-1,1,-1,1,1,-1,1]),2));
  g.setIndex(centres.flatMap((_,i)=>[0,1,2,0,2,3].map(k=>4*i+k)));
  g.computeBoundingSphere(); g.boundingSphere!.radius+=1.3;
  const mesh=new T.Mesh(g,new T.ShaderMaterial({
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
  if(look?.fx.lights){
    // Keep the camera-facing halo close to the paper. A wide additive
    // quad can cover the player or river behind the lantern.
    const mat=mesh.material;
    mat.uniforms.newLook=look.enabled;
    // Fade out foreground cards inside the chase rig. They can be
    // nearer than the scarf, so depth testing alone cannot protect it.
    mat.vertexShader='uniform bool newLook;\n'+mat.vertexShader.replace('offset*1.15',
      'offset*(newLook?.38*smoothstep(4.5,7.,-p.z):1.15)');
  }
  return mesh;
}

/** One end of a solid side board, clad in paper behind a cedar frame. */
function boxLamp(timber:Faces,paper:Faces,x:number,top:number,z:number) {
  const band=(r:number,y:number,h:number,color:string)=>
    timber.block(x-r,x+r,top+y,top+y+h,z-r,z+r,color);
  band(.19,-.58,.12,cedar);
  band(.225,-.49,.03,red);
  band(.235,-.46,.045,ink);
  band(.222,-.416,.018,brass);
  const r=.207;
  for(const dx of [-1,1]) for(const dz of [-1,1]) {
    const u=x+dx*r,v=z+dz*r;
    timber.block(u-.021,u+.021,top-.41,top+.055,v-.021,v+.021,cedar);
  }
  const colors=['#ee4412','#ff801c','#ffb83d','#ffdf71','#fff3ae'];
  for(let i=0;i<10;i++) {
    const y=top-.4+.045*i, end=y+.045, color=colors[Math.min(i,9-i)];
    for(const side of [-1,1]) {
      const u=x+side*r,v=z+side*r;
      paper.quad([x-r,y,v],[x+r,y,v],[x+r,end,v],[x-r,end,v],color);
      paper.quad([u,y,z-r],[u,y,z+r],[u,end,z+r],[u,end,z-r],color);
    }
  }
  for(const y of [-.315,-.047]) band(.211,y,.012,cedar);
  band(.22,.046,.023,brass);
  band(.228,.065,.03,ink);
  band(.2,.095,.03,cedar);
}

/** The first crossing runs north. The same three wood pieces are present
 * in built and prepared levels; leave the piers and stepping stones alone. */
export function firstBridge(solids:readonly Solid[]) {
  const group=solids.filter(s=>s.group===1320);
  const boards=group.filter(s=>s.tag==='beam'), spans=group.filter(s=>s.tag==='bridge');
  if(spans.length!==1 || boards.length!==2) return;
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
  const sillBottom=a.y-1;
  for(const z of [a.z,b.z]) {
    const inner=z+(z===a.z ? .64 : -.64);
    timber.quad([a.x,a.y,z],[a.x,y,z],[b.x,y,z],[b.x,a.y,z],cedar);
    timber.block(a.x,b.x,sillBottom,a.y,Math.min(z,inner),Math.max(z,inner),cedar);
  }
  timber.quad([a.x,a.y,a.z],[b.x,a.y,a.z],[b.x,a.y,b.z],[a.x,a.y,b.z],ink);

  for(const board of boards) {
    const line=midX(board), {min,max}=board.box;
    const start=min.z, end=max.z;
    for(const z of [start+.15,end-.15]) {
      boxLamp(timber,paper,line,max.y,z);
      lights.push([line,max.y-.175,z]);
    }
    // The continuous collider stops even a shuriken. Leave light slots, not
    // shoot-through bays. Both end slats finish flush with the board ends.
    const gap=.037, length=max.z-min.z, count=Math.max(1,Math.round(length/.16));
    const pitch=(length+gap)/count;
    for(let i=0;i<count;i++) {
      const z=min.z+i*pitch;
      timber.block(min.x,max.x,b.y,max.y,z,z+pitch-gap,rng.pick(slats));
    }
    const side=Math.sign(line-midX(spans[0])), width=max.x-min.x;
    const low=max.y+.008, high=max.y+.14;
    const arch=(t:number)=>4*t*(1-t);
    const rail=(t:number)=>low+(high-low)*arch(t);
    const beam=(t:number)=>b.y+.015+.255*arch(t);
    const zAt=(t:number)=>start+t*(end-start);
    const bays=Math.max(1,Math.round((end-start)/2.2));
    // The deep bow is fascia on the river face only, never over the deck.
    const trim=line+side*(width/2+.024);
    // The rail solid can extend below the deck to keep swimmers out.
    // Anchor the visible joinery to the walking surface in both layouts.
    const bottom=(t:number)=>b.y-.14+.125*arch(t);
    const depth=(t:number)=>beam(t)-bottom(t);
    for(const z of [start,end-.32]) timber.block(min.x,max.x,sillBottom,b.y,z,z+.32,cedar);
    const ropeX=line-side*(width/2-.012);
    for(const z of [start,end]) {
      // End grain: no face shared with the end slat.
      const cap=z+(z===start?-.002:.002);
      timber.quad([trim-.024,beam(0),cap],[trim+.024,beam(0),cap],
        [trim+.024,bottom(0),cap],[trim-.024,bottom(0),cap],ink);
      timber.quad([min.x-.013,low,cap],[max.x+.013,low,cap],
        [max.x+.013,low-.15,cap],[min.x-.013,low-.15,cap],ink);
    }
    for(let i=0;i<=bays;i++) {
      const t=i/bays, z=zAt(t), y=rail(t);
      const at=Math.min(end-.12,Math.max(start+.12,z));
      const top=Math.min(y+.035,max.y+.098);
      const band=(base:number,h:number,pad:number,color:string)=>timber.block(
        min.x-pad,max.x+pad,base,base+h,at-.09-pad,at+.09+pad,color);
      band(b.y,top-b.y-.08,.005,cedar);
      band(top-.09,.09,.019,ink);
      band(top-.11,.03,.017,brass);
      for(const d of [.19,.24,.29,.56,.61]) band(y-d,.043,.02,hemp);
      if(i===bays) continue;
      for(let j=0;j<6;j++) {
        const u=(i+j/6)/bays, v=(i+(j+1)/6)/bays;
        timber.rail(line,zAt(u),zAt(v),b.y,b.y,width,b.y-bottom(u),cedar,b.y-bottom(v));
        timber.rail(trim,zAt(u),zAt(v),beam(u),beam(v),.048,depth(u),cedar,depth(v));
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
  const lamps=new T.Mesh(paper.finish(),new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
  return {lamps,meshes:[wood,lamps,lamplight(lights)],parts:new Set([...spans,...boards])};
}
