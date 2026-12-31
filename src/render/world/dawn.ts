import * as T from 'three';
import {Rng} from '../../core/math';
import type {Heightfield} from '../../core/terrain';
import {look} from '../look/state';

import type {Level} from '../../core/contract';
import {Daylight,springField} from '../look/daylight';

export const morning=()=>!!look?.fx.shafts;
export const inBower=(x:number,z:number)=>(look?.daylight.springAt(x,z)??0)>.5;
// Phones keep today's light, sky and ground, but their spring bamboo wears the new look's golden green: a few terms in
// the two brushes that paint it already, no texture, light or draw more.
let shoots:Daylight|undefined;
export function greenShoots(level:Level|undefined,phone=!!globalThis.matchMedia?.('(pointer: coarse)').matches){
 shoots=level && phone && !morning() ? new Daylight(level) : undefined;
}
/** Is the bamboo painted in its spring green: with the whole new look, or alone? */
export const greenCanes=()=>morning() || !!shoots;
const always={value:true};
export const clock={value:0};
export function lightUniforms(){
 const {enabled,daylight}=morning() ? look! : {enabled:always,daylight:shoots!};
 return {reedLight:enabled,reedClock:clock,springRoad:daylight.road,springBend:daylight.bend};
}
export const season=`
uniform bool reedLight;
uniform float reedClock;
${springField}
float bower(vec3 q){return reedLight ? springAt(q.xz) : 0.;}
float gust(vec3 q){return .5+.5*sin(.48*q.z+.26*q.x-.09*q.y-reedClock*2.35+.5*sin(q.z*.31-reedClock));}
`;

// Walk by distance, not by authored knot count. Keep the same centres in
// both directions, including the switchbacks where several trails meet.
export function verge(level:Level,step:number,plant:(x:number,z:number,nx:number,nz:number,width:number,id:string)=>void){
 for(const path of level.paths??[]){
  if(!(path.leg===1 || path.id==='grove' || path.id==='toll-road') || path.surface!=='earth') continue;
  let carry=0;
  for(let i=1;i<path.points.length;i++){
   const a=path.points[i-1],b=path.points[i],dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz);
   for(;carry<d;carry+=step) plant(a.x+dx*carry/d,a.z+dz*carry/d,dz/d,-dx/d,path.width*.5,path.id);
   carry-=d;
  }
 }
}

// Immutable 24 m stands, submitted as one short instanced draw per brush.
// Cull only OUTSIDE the shader's fade and the full envelope of wind travel.
export function stands(g:T.InstancedBufferGeometry, mat:T.ShaderMaterial, key:'root'|'fern', marks:number[], name:string){
 const tiles=new Map<number,number[]>(), span=24;
 for(let i=0;i<marks.length;i+=4){
  const id=Math.floor(marks[i]/span)+4096*Math.floor(marks[i+2]/span);
  let row=tiles.get(id);if(!row) tiles.set(id,row=[]);
  row.push(marks[i],marks[i+1],marks[i+2],marks[i+3]);
 }
 const cells=Array.from(tiles.values(),row=>({row,
   x:(Math.floor(row[0]/span)+.5)*span,z:(Math.floor(row[2]/span)+.5)*span}));
 const data=new Float32Array(marks.length);
 const attr=new T.InstancedBufferAttribute(data,4).setUsage(T.DynamicDrawUsage);
 g.setAttribute(key,attr);g.instanceCount=0;
 const mesh=new T.Mesh(g,mat);mesh.name=name;mesh.frustumCulled=false;
 const view=new T.Frustum(),projection=new T.Matrix4(),bounds=new T.Sphere();
 const gust=key==='root',reach=gust?35:43;
 const update=(camera:T.PerspectiveCamera)=>{
  const eye=camera.position;
  view.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  let n=0;
  for(const {row,x,z} of cells){
   const dx=Math.max(0,Math.abs(eye.x-x)-span/2),dz=Math.max(0,Math.abs(eye.z-z)-span/2);
   if(dx*dx+dz*dz>=reach*reach) continue;
   for(let i=0;i<row.length;i+=4){
    const px=row[i],py=row[i+1],pz=row[i+2],w=row[i+3];
    if((px-eye.x)**2+(pz-eye.z)**2>=reach*reach) continue;
    // Gusts traverse a 9 m column, fronds lean less than their height.
    bounds.center.set(px,py+(gust?4.5:.5*w),pz);
    bounds.radius=gust?5.5:w+.01;
    if(!view.intersectsSphere(bounds)) continue;
    data[n++]=px;data[n++]=py;data[n++]=pz;data[n++]=w;
   }
  }
  mesh.visible=n>0;g.instanceCount=n/4;
  if(n){attr.clearUpdateRanges();attr.addUpdateRange(0,n);attr.needsUpdate=true;}
 };
 return {mesh,update};
}

export function drift(ground:Heightfield,level:Level){
 const r=new Rng(906),marks:number[]=[];
 const g=new T.InstancedBufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3));g.setIndex([0,1,2,2,3,0]);
 verge(level,.092,(x,z,nx,nz,_width,id)=>{
  if(id==='toll-road'||id==='campfire-way') return;
  const d=r.range(-10,10);x+=nx*d;z+=nz*d;
  marks.push(x,ground.height(x,z),z,(id==='grove'?0:1)+r.next());
 });
 const m=new T.ShaderMaterial({uniforms:{reedClock:clock},transparent:true,depthWrite:false,vertexShader:`uniform float reedClock;
 attribute vec4 root; varying vec2 uvv; varying float dye,alpha;
 void main(){
 float a=fract(root.w), t=reedClock, u=t*(.81+.61*a)+a*115.;
 vec3 p=root.xyz;
 float size=.066+.126*fract(a*13.);
 float tilt=sin(u*2.8)*1.08;
 vec2 scale=vec2(1.,.10+.20*abs(cos(4.*u)));
  p.y+=9.*fract(a*39.-t*(.13+a*.06));p.x+=1.45*sin(u)+.45*cos(u*2.);p.z+=1.3*sin(u*.79);
 vec4 eye=modelViewMatrix*vec4(p,1.);
 vec2 offset=position.xy*scale*size;
 eye.xy+=mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*offset;
 gl_Position=projectionMatrix*eye;
 vec2 ndc=gl_Position.xy/max(.1,gl_Position.w);
 alpha=smoothstep(2.,5.,-eye.z)*(1.-smoothstep(16.,31.,length(eye.xyz)));
 alpha*=root.w>1.?.28:1.;
 alpha*=smoothstep(.16,.32,abs(ndc.x)+max(0.,ndc.y-.18));

 uvv=position.xy;dye=fract(a*17.);
 }`,fragmentShader:`varying vec2 uvv; varying float dye,alpha;
 void main(){
 float y=abs(uvv.y+.25-.55*uvv.x*uvv.x);float e=(1.-uvv.x*uvv.x)*.69-y;
 vec3 ink=mix(vec3(.66,.24,.012),vec3(1.45,1.04,.16),dye);
 ink*=.58+.42*smoothstep(.0,.18,e);ink+=.14*(1.-smoothstep(.01,.1,y));gl_FragColor=vec4(ink,alpha*smoothstep(-.14,.10,e));
 #include <colorspace_fragment>
 }`});
 return stands(g,m,'root',marks,'Paper gust');
}
