import * as T from 'three';
import type { Decor, Solid } from '../../core/contract';
import { Occluder, type Sight, sightAlpha, sightFragment, sightSelect, sightVertex } from '../ink/sight';
import { Joinery, cedar, gold, iron, root } from './keepJoinery';
import { Finish, Room } from './keepWash';

// No sun, frost or shadow pass inside. The three opposing pairs of lanterns
// share one folded light field. Work in metres from the low threshold.
function tunnelWash(origin:T.Vector3, length:number, lights:T.Vector3[], sight:Sight) {
  return new T.ShaderMaterial({
    defines:{WELDED:1,INK_SIGHT:1},
    uniforms:{origin:{value:origin},span:{value:length},lightsAt:{value:lights},sightPass:sight.pass,sightBody:sight.body},
    vertexShader:`
      ${sightVertex}
      attribute vec3 dye, cut;
      attribute vec2 grain;
      varying vec3 p, n, colorInk;
      varying vec2 wood;
      varying float finish;
      void main(){
        p=position; n=normal; colorInk=dye; wood=grain+cut.z*.13; finish=cut.x;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        ${sightSelect}
      }`,
    fragmentShader:`
      ${sightFragment}
      uniform vec3 origin, lightsAt[3];
      uniform float span;
      varying vec3 p, n, colorInk;
      varying vec2 wood;
      varying float finish;
      float hash(vec2 a){
        vec3 d=fract(a.xyx*.1031); d+=dot(d,d.yzx+33.33); return fract((d.x+d.y)*d.z);
      }
      float wash(vec2 a){
        vec2 b=floor(a),t=fract(a); t=t*t*(3.-2.*t);
        return mix(mix(hash(b),hash(b+vec2(1,0)),t.x),mix(hash(b+vec2(0,1)),hash(b+1.),t.x),t.y);
      }
      float cutLine(float v,float w){
        float d=max(.001,fwidth(v));
        return (1.-smoothstep(w-.5*d,w+.5*d,abs(fract(v+.5)-.5)))*(1.-smoothstep(.14,.8,d));
      }
      void main(){
        vec3 q=p-origin, N=normalize(n);
        float side=abs(q.x), up=max(N.y,0.), end=span-q.z;
        vec3 ray=lightsAt[0]-vec3(side,q.yz);
        for(int i=1;i<3;i++){
          vec3 r=lightsAt[i]-vec3(side,q.yz);
          if(abs(r.z)<abs(ray.z))ray=r;
        }
        ray.x*=sign(q.x);
        float r2=dot(ray,ray), face=max(0.,dot(N,ray)*inversesqrt(.01+r2));
        float pool=(.32+.82*face)*2.4/(.8+r2)*(1.-smoothstep(1.45,3.65,r2*.24+abs(ray.z)));
        float rim=1.-abs(dot(normalize(cameraPosition-p),N));
        // Broken reflections on flagstones, not a second translucent halo.
        float wet=up*max(0.,1.-abs(ray.x)*.83)*max(0.,1.-abs(ray.z)*.41);
        float exitLight=1.-smoothstep(-.65,3.9,end);
        float yard=1.-smoothstep(-.6,3.9,q.z);
        // The shallow angle of the light reaches up the flight but not
        // under the eaves. The last stones catch the palest pink reflection.
        float spill=up*(1.-smoothstep(2.2,6.8,end))*(1.-smoothstep(1.2,2.5,side));
        vec3 fire=vec3(1.,.55,.215), light=vec3(.166,.209,.301)*(.76+.25*N.y);
        light+=fire*pool+vec3(.74,.82,1.)*yard+vec3(.82,.73,.69)*exitLight*(.48+.52*up);
        light+=vec3(.51,.37,.32)*spill;
        int m=int(finish+.5);
        vec2 uv=abs(N.y)>.5 ? q.xz : vec2(abs(N.x)>.5?q.z:q.x,q.y);
        float cloud=wash(uv*vec2(2.1,3.9)), tooth=hash(floor(uv*290.));
        float ink=.82+.23*cloud+.12*tooth;
        if(m==${Finish.Stone}){
          vec2 course=uv*vec2(.78,up>.5?1.13:1.67);
          course.x+=.5*mod(floor(course.y),2.);
          float seam=max(cutLine(course.x,.008),cutLine(course.y,.014));
          ink*=.82+.28*hash(floor(course))-.57*seam+.12*cutLine(course.y-.029,.009);
          ink*=.78+.36*wash(uv*vec2(9.,1.2)+cloud*.7);
          ink*=1.-up*.51*smoothstep(2.,2.48,side);
          ink*=1.-.74*up*(1.-smoothstep(.3,.67,length(ray.xz)));
        }else if(m==${Finish.Timber}){
          ink*=.75+.42*wash(wood*vec2(1.8,44.)+cloud*1.2);
        }
        vec3 dye=colorInk*light*ink;
        dye+=fire*wet*(.08+.13*cloud)+vec3(.035,.045,.072)*rim*rim;
        if(m==${Finish.Metal})dye+=colorInk*(.18+.32*rim);
        if(m==${Finish.Lamp})dye=colorInk*(1.25-.28*rim+.12*tooth-.18*cutLine(q.y*14.,.035));
        dye+=vec3(1.,.82,.75)*.055*exitLight;
        dye=mix(dye,vec3(.42,.5,.62),.16*smoothstep(4.,31.,distance(p,cameraPosition)));
        gl_FragColor=sRGBTransferEOTF(vec4(clamp(dye,0.,1.),1.));
        ${sightAlpha}
        #include <colorspace_fragment>
      }`,
  });
}

// Stone tōrō with a low swept bronze cap, within the round camera-fade
// collider (r=.45, top=1.95) plus at most 10 cm. Feet sink into the stair.
function lamp(j:Joinery,{pos:{x,y,z}}:Decor) {
  const start=j.vertexCount;
  const stone=0x81828a;
  const ring=(h:number,r:number,base:number,height:number,dye:number,finish=Finish.Timber)=>
    j.put(new T.CylinderGeometry(r,base,height,8),x,y+h,z,dye,finish);
  ring(-.04,.41,.44,.4,stone);
  ring(.21,.27,.39,.12,stone);
  ring(.64,.148,.18,.78,stone);
  ring(1.05,.36,.19,.16,stone);
  ring(1.15,.4,.39,.075,iron);
  ring(1.195,.33,.33,.024,gold,Finish.Metal);
  j.box(x,y+1.47,z,.455,.53,.455,0xffb94f,Finish.Lamp);
  for(const s of [-1,1]) {
    for(const t of [-1,1])j.box(x+s*.225,y+1.47,z+t*.225,.056,.55,.056,root);
    j.box(x,y+1.47,z+s*.235,.024,.54,.026,iron);
    j.box(x+s*.235,y+1.47,z,.026,.54,.024,iron);
  }
  for(const v of [1.28,1.66])j.box(x,y+v,z,.49,.025,.49,iron);
  ring(1.75,.41,.33,.09,iron);
  ring(1.795,.517,.5,.027,gold,Finish.Metal);
  ring(1.85,.29,.53,.1,0x54433e);
  ring(1.952,.095,.29,.104,iron);
  ring(2.02,.049,.09,.06,gold,Finish.Metal);
  const box=new T.Box3(new T.Vector3(x-.53,y-.24,z-.53),new T.Vector3(x+.53,y+2.05,z+.53));
  return new Occluder(box,start,j.vertexCount,true);
}

export function gardenTunnel(solids:readonly Solid[],decor:readonly Decor[],sight:Sight) {
  const floor=solids.find(s=>s.tag==='tunnel-floor')?.box;
  if(!floor)return;
  const {min:a,max:b}=floor, centre=(a.x+b.x)/2, width=b.x-a.x;
  const roofs=solids.filter(s=>s.tag==='tunnel-roof');
  if(!roofs.length)return;
  const head=roofs[0].box.min.y, end=Math.max(...roofs.map(s=>s.box.max.z)), length=end-a.z;
  const parts=new Set(solids.filter(({tag,box:{min,max}})=>tag==='tunnel-floor'||tag==='tunnel-stair'||
    (tag==='garden-terrace' && min.x===a.x && max.x===b.x && min.z>=b.z && max.z<=end)));
  const lamps=new Set(decor.filter(d=>d.kind==='stoneLantern' && d.tag==='yard-tunnel'));
  const origin=new T.Vector3(centre,b.y,a.z);
  const lights=[...lamps].filter(d=>d.pos.x>centre).map(({pos})=>new T.Vector3(pos.x,pos.y+1.47,pos.z).sub(origin));
  if(lights.length!==3)return;
  const j=new Joinery(Room.Passage), stone=0x85828a;
  for(const {tag,box:{min,max}} of parts) {
    const d=max.z-min.z;
    j.box(centre,(min.y+max.y)/2,(min.z+max.z)/2,width,max.y-min.y,d,stone,Finish.Stone);
    if(tag==='tunnel-stair')j.box(centre,max.y-.018,min.z,width,.046,.055,0xb8aaa0);
  }
  // Retain the outdoor faces and copings in the ordinary palace batch.
  // A shallow lining covers just the inside, even across the gate lintel.
  const mid=a.z+length/2, h=head-b.y;
  for(const x of [a.x,b.x])j.box(x,b.y+h/2,mid,.068,h,length,stone,Finish.Stone);
  j.box(centre,head,mid,width,.02,length,root);
  for(let i=0;i<10;i++)j.box(a.x+width*(i+.5)/10,head-.013,mid,width/10-.007,.046,length,cedar);
  for(let i=0;i<=6;i++) {
    const z=a.z+.28+(length-.56)*i/6;
    j.box(centre,head-.066,z,width,.132,.32,root);
    for(const s of [-1,1]) {
      const x=centre+s*(width/2-.058);
      j.box(x,b.y+h/2,z,.119,h,.308,cedar);
      for(const t of [-1,1])j.box(x-s*.059,b.y+h/2,z+t*.134,.025,h,.032,root);
      for(const drop of [.3,1.02]) {
        j.box(x,head-drop,z,.16,.137,.354,iron,Finish.Metal);
        j.box(x-s*.082,head-drop,z,.012,.048,.048,gold,Finish.Metal);
      }
      j.box(x,head-.235,z,.16,.245,.55,root);
      j.box(x,head-.375,z,.15,.067,.46,gold,Finish.Metal);
      j.box(centre+s*(width/2-.46),head-.111,z,.22,.062,.34,iron,Finish.Metal);
    }
  }
  // A dark rebated frame on each outside face. The transverse sill above
  // the opening carries the same bronze studs as the ribs, not a new gate.
  for(const z of [a.z,end]) {
    const face=j.face(centre,z,z===end?0:Math.PI);
    const foot=z===end ? Math.max(...[...parts].map(s=>s.box.max.y)) : b.y;
    const redwood=0x78382b;
    face(0,head+.19,.045,width+1.04,.51,.11,root);
    face(0,head+.17,.096,width+.99,.325,.047,redwood);
    face(0,head+.422,.09,width+1.18,.095,.096,iron,Finish.Metal);
    face(0,head+.17,.122,.278,.278,.036,gold,Finish.Metal,Math.PI/4);
    face(0,head+.17,.142,.181,.181,.014,root,Finish.Metal,Math.PI/4);
    for(const side of [-1,1]) {
      const u=side*(width/2+.163);
      face(u,(head+foot)/2,.036,.416,head-foot,.094,root);
      face(u,(head+foot)/2,.086,.278,head-foot,.041,redwood);
      face(u,foot+.265,.06,.483,.53,.133,iron,Finish.Metal);
      for(const y of [foot+.56,head-.46,head+.17]) {
        face(u,y,.113,.44,.142,.045,iron,Finish.Metal);
        face(u,y,.14,.063,.063,.012,gold,Finish.Metal,Math.PI/4);
      }
    }
  }
  const occluders=[...lamps].map(d=>lamp(j,d));
  const mesh=j.finish(tunnelWash(origin,length,lights,sight));
  mesh.name='Garden tunnel';
  mesh.renderOrder=-1;
  // One continuous roof, including the separate lintel over the portcullis.
  // Keep RoofMask's four half-metre samples covered even right at a jamb.
  const cover=new T.Box3(new T.Vector3(a.x-.5,head,a.z-.5),new T.Vector3(b.x+.5,head+.1,end+.5));
  return {mesh,parts,lamps,occluders,cover};
}
