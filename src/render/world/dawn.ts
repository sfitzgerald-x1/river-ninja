import * as T from 'three';
import {Rng} from '../../core/math';
import type {Heightfield} from '../../core/terrain';
import {look} from '../look/state';

// The opening shares shaders with snow country. Gate on the successfully loaded
// shaft pass (never a requested tier), and bound both paint and geometry.
export const morning=()=>!!look?.fx.shafts;
export const inBower=(x:number,z:number)=>z < -278 && z > -450 && Math.abs(x-60)<30;
export const clock={value:0};
export const season=`
uniform bool reedLight;
uniform float reedClock;
float bower(vec3 q){return reedLight ? (1.-smoothstep(-312.,-278.,q.z))*(1.-smoothstep(14.,30.,abs(q.x-60.)))*(1.-smoothstep(16.,28.,q.y)) : 0.;}
float gust(vec3 q){return .5+.5*sin(.48*q.z+.26*q.x-.09*q.y-reedClock*2.35+.5*sin(q.z*.31-reedClock));}
`;
// One brush of cut paper. Root positions follow the existing path, not the camera.
export function drift(ground:Heightfield){
 const r=new Rng(906); const count=2150;
 const g=new T.InstancedBufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3));g.setIndex([0,1,2,2,3,0]);
 const info=new Float32Array(count*4);
 for(let i=0;i<count;i++){
  const z=r.range(-445,-280), x=62-.061*(425+z)+6*Math.sin(Math.max(0,Math.min(5.4,(z+354)*.092)))+r.range(-10,10);
  info.set([x,ground.height(x,z),z,r.range(0,1)],i*4);
 }
 g.instanceCount=count;g.setAttribute('root',new T.InstancedBufferAttribute(info,4));
 const m=new T.ShaderMaterial({uniforms:{reedClock:clock},transparent:true,depthWrite:false,vertexShader:`uniform float reedClock;
 attribute vec4 root; varying vec2 uvv; varying float dye,alpha;
 void main(){
 float a=root.w, t=reedClock, u=t*(.81+.61*a)+a*115.;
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
 alpha=smoothstep(2.,5.,-eye.z)*(1.-smoothstep(16.,31.,-eye.z))*(1.-smoothstep(-313.,-287.,p.z));
 alpha*=smoothstep(.16,.32,abs(ndc.x)+max(0.,ndc.y-.18));

 uvv=position.xy;dye=fract(a*17.);
 }`,fragmentShader:`varying vec2 uvv; varying float dye,alpha;
 void main(){
 float y=abs(uvv.y+.25-.55*uvv.x*uvv.x);float e=(1.-uvv.x*uvv.x)*.69-y;
 vec3 ink=mix(vec3(.66,.24,.012),vec3(1.45,1.04,.16),dye);
 ink*=.58+.42*smoothstep(.0,.18,e);ink+=.14*(1.-smoothstep(.01,.1,y));gl_FragColor=vec4(ink,alpha*smoothstep(-.14,.10,e));
 #include <colorspace_fragment>
 }`});
 const mesh=new T.Mesh(g,m);mesh.frustumCulled=false;mesh.name='Paper gust';return mesh;
}
