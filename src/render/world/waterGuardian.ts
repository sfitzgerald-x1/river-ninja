import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';

// Local origin: centre of the mouth, on the lawn. +z faces the garden.
type Point = [number,number,number];
type Pair = [number,number];
const ink=0x14221f, deep=0x263d37, wet=0x455953, edge=0x91a294;

/** Stone relief, moss and ferns are a single draw. No per-leaf scene nodes. */
class Carving {
  private points:number[]=[];
  private colours:number[]=[];
  private tone=new T.Color();
  private r=new Rng(82723);
  private tri(a:Point,b:Point,c:Point,colour:number,light=1) {
    this.points.push(...a,...b,...c);
    const t=this.tone.setHex(colour).multiplyScalar(light);
    for(let i=0;i<3;i++) this.colours.push(t.r,t.g,t.b);
  }
  // Planes of the carved relief are deliberately shallow. The dark returns,
  // slivers of dry stone and recesses under the brows give the face its depth.
  face() {
    const plate=(s:number,z:number,t:number,...p:Pair[])=>{
      const at=([x,y]:Pair):Point=>[s*x,y,z];
      for(let i=1;i<p.length-1;i++) this.tri(at(p[0]),at(p[i]),at(p[i+1]),t);
    };
    for(const s of [-1,1]) {
      plate(s,.032,0x30443f,[0,6.56],[4.46,6.56],[4.46,4.02],[0,4.02]);
      plate(s,.038,0x4e6359,[0,6.52],[3.9,6.52],[.7,5.25],[0,5.73]);
      plate(s,.044,ink,[.7,4.32],[.46,5.38],[4.39,6.49],[3.96,5.1],[2.91,4.32]);
      plate(s,.048,0x122723,[.72,4.62],[.86,5.21],[3.91,5.95],[3.03,4.7],[1.42,4.39]);
      plate(s,.055,0x266046,[.98,4.93],[3.24,5.55],[2.58,4.85],[1.34,4.7]);
      plate(s,.062,0x75ee92,[1.05,4.98],[3.07,5.49],[2.43,4.98],[1.45,4.82]);
      plate(s,.066,0xe1ffab,[1.14,4.98],[2.92,5.41],[2.25,5.06],[1.48,4.9]);
      plate(s,.076,0x394b41,[.67,4.98],[.42,5.57],[4.45,6.56],[3.39,5.59]);
      plate(s,.088,0x758573,[.72,5.07],[.52,5.49],[4.41,6.54],[3.16,5.65]);
      plate(s,.092,0xb4bba1,[.56,5.43],[.54,5.51],[3.95,6.39]);
      plate(s,.096,deep,[3.22,5.65],[4.42,6.54],[4.04,5.69],[3.54,5.33]);
      plate(s,.07,0x66776a,[.91,4.35],[2.9,4.65],[4.48,5.21],[4.35,4.1],[2.98,4.15]);
      plate(s,.077,deep,[1.02,4.28],[2.98,4.56],[3.49,4.21],[2.81,4.32]);
      plate(s,.08,ink,[0,4.16],[1.36,4.26],[1.21,4.64],[.48,5.87],[0,5.58]);
      plate(s,.098,wet,[0,4.32],[1.26,4.36],[.7,5.03],[.5,5.82],[0,5.57]);
      plate(s,.11,0x899783,[0,4.66],[.87,4.86],[.5,5.78],[0,5.54]);
      plate(s,.118,ink,[.37,4.32],[.87,4.59],[1.14,4.33],[.85,4.44]);
      plate(s,.12,0x2b4440,[0,3.94],[3.02,3.94],[3.36,4.13],[1.24,4.22],[0,4.13]);
      plate(s,.125,edge,[0,4.11],[1.25,4.22],[2.9,4.08],[1.1,4.15]);
      // The tusks are incised into the jambs: nothing narrows the opening.
      plate(s,.054,ink,[3.01,3.96],[4.49,4.95],[4.1,3.13],[3.13,1.91]);
      plate(s,.07,0x61756a,[3.07,3.99],[4.45,4.72],[4.02,3.7],[3.51,3.29]);
      plate(s,.08,0x968765,[3.03,3.69],[3.6,3.54],[3.5,2.81],[3.07,2.35]);
      plate(s,.093,0xe1d7a5,[3.03,3.69],[3.42,3.42],[3.07,2.35]);
      plate(s,.094,0xffefd8,[3.04,3.66],[3.14,3.47],[3.07,2.35]);
    }
  }
  private leaf(x:number,y:number,z:number,dx:number,dy:number,w:number,t:number) {
    const k=w/Math.hypot(dx,dy),a:Point=[x,y,z],b:Point=[x+dx,y+dy,z+.006];
    this.tri(a,b,[x+dx*.46+dy*k,y+dy*.46-dx*k,z-.005],t);
    this.tri(a,b,[x+dx*.46-dy*k,y+dy*.46+dx*k,z-.005],t,.6);
  }
  private moss(x:number,y:number,z:number,width:number,height:number,n:number) {
    for(let i=0;i<n;i++) {
      const a=this.r.range(-1,1),b=this.r.range(-1,1)*Math.sqrt(1-a*a),s=this.r.range(.06,.18);
      this.leaf(x+a*width,y+b*height,z+this.r.range(0,.018),s*a,s*.64,s*.52,
        b>.35?0xb6c554:b>-.1?0x849836:b>-.5?0x536e2e:0x344d29);
    }
  }
  garden() {
    const r=this.r;
    for(let i=0;i<22;i++) this.moss(r.range(-4,4),6.38,.109,.34,r.range(.12,.22),30);
    for(const side of [-1,1]) {
      for(const [x,y] of [[3.94,4.42],[4.02,2.4],[3.74,.43],[4.03,1.08]]) this.moss(side*x,y,.109,.34,.41,58);
      for(let i=0;i<6;i++) this.moss(side*r.range(4.9,6.04),4.12,.08,.31,.195,37);
      for(let i=0;i<7;i++) {
        const root=side*r.range(3.44,4.22),n=r.int(8,26),start=r.range(4.26,5.78);
        for(let j=0;j<n;j++) {
          const x=root+.084*Math.sin(j*.55+i),y=start-j*.14;
          this.leaf(x,y,.126,.084*(Math.sin((j+1)*.55+i)-Math.sin(j*.55+i)),-.154,.02,0x324020);
          this.leaf(x,y,.13,(j%2?1:-1)*r.range(.09,.22),-.134,.072,r.int(0,2)?0x92a844:0x567631);
        }
      }
      for(const [x,y,z] of [[3.75,.04,.108],[5.52,.04,.087],[5.51,2.7,.087],[4.01,3.94,.123]]) {
        for(let i=0;i<8;i++) {
          const reach=r.range(-.58,.58),h=r.range(.41,1.18);
          for(let j=0;j<10;j++) {
            const t=j*.1,a=x*side+reach*t,b=y+h*t*(1.7-t),u=(1-t)*.16;
            this.leaf(a,b,z,.1*reach,h*.1*(1.61-2*t),.011,0x759136);
            for(const sign of [-1,1]) this.leaf(a,b,z+u*.05,sign*u+.06*reach,u*.8,.023,r.int(0,2)?0x749734:0xb5c960);
          }
        }
      }
    }
  }
  // Behind the garden perimeter the terrain is winter white. Carry a thin
  // wash of damp slate back over the level cave floor, under the leaves.
  floor(half:number,depth:number) {
    const a:Point=[-half,.012,0],b:Point=[half,.012,0];
    const c:Point=[half,.012,-depth],d:Point=[-half,.012,-depth];
    this.tri(a,b,c,wet);this.tri(a,c,d,wet);
  }
  geometry() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.points,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.colours,3));
    return g;
  }
}

const vertexShader=`
  #include <fog_pars_vertex>
  varying vec3 p;
  #ifdef USE_COLOR
    varying vec3 tint;
  #endif
  void main(){
    p=position;
    #ifdef USE_COLOR
      tint=color;
    #endif
    vec4 mvPosition=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }`;
const surface=`
  #include <fog_pars_fragment>
  varying vec3 p;
  uniform sampler2D field;
  uniform float waiting,parted,clock;`;
const finish=`
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;
const stone=surface+`
  varying vec3 tint;
  void main(){
    vec2 uv=p.xy+vec2(.53,.78)*p.z;
    vec3 wash=texture2D(field,uv*.18).rgb;
    vec3 grain=texture2D(field,uv*.73).rgb;
    vec3 base=tint*(.45+.73*wash.r+.39*grain.r+.22*wash.g);
    if(p.z<0.) {
      vec2 q=p.xz+vec2(.72*mod(floor(p.z),2.),0.);
      vec2 joint=abs(fract(q*vec2(.67,1.)+.014*(grain.r-.5))-.5);
      float slab=1.-smoothstep(.478,.5,max(joint.x,joint.y));
      base*=mix(.22,1.08,smoothstep(-5.9,0.,p.z))*(.46+.54*slab);
    }
    float moss=smoothstep(.46,.78,wash.r+.3*grain.b)*smoothstep(4.1,4.6,p.y);
    base=mix(base,base*vec3(1.14,1.37,.64),moss);
    vec2 q=vec2(abs(p.x)-1.97,p.y-5.12);
    float green=exp(-dot(q,q*vec2(1.3,8.)));
    base+=vec3(.06,.52,.28)*green*(.16+.6*waiting+.24*parted);
    gl_FragColor=vec4(base,1.);
  `+finish;

// The same draw spans the thin veil, its catch of white at the sill and a
// shallow fan of wet stone underfoot. No scene capture or refraction pass.
const falls=surface+`
  void main(){
    float x=p.x,y=p.y-max(0.,p.z-.19),a=abs(x);
    float gap=parted*(2.88-.11*smoothstep(2.8,4.,y));
    if(a<gap) discard;
    float u=(a-gap)/(3.08-gap);
    float t=clock;
    vec3 wet=texture2D(field,vec2(x*.13,y*.13+t*.29)).rgb;
    float strand=u*3.14159*4.+.38*(wet.r-.5);
    float curtain=smoothstep(.24,.94,abs(cos(strand)));
    vec3 brush=texture2D(field,vec2(x*1.13,(y+t*3.5)*.067)).rgb;
    float thread=smoothstep(.43,.87,brush.r+brush.b*.34);
    float ink=curtain*(.49+.57*thread+.25*brush.g);
    vec3 spray=texture2D(field,vec2(1.73*x,1.34*y-1.2*t)).rgb;
    float froth=1.-smoothstep(.095,.42,abs(y)+.43*(spray.r-.48));
    float lip=smoothstep(3.72,4.07,y+.21*(wet.g-.45));
    float foam=max(froth,lip)*(.69+.31*thread);
    vec3 hue=mix(vec3(.012,.046,.052),vec3(.37,.73,.68),ink);
    hue+=vec3(.56,.79,.73)*(foam+thread*.24*curtain);
    float alpha=.32+.53*ink+.26*waiting+.58*foam;
    if(y<0.){
      hue=mix(vec3(.028,.112,.094),vec3(.54,.79,.67),foam);
      alpha=(.67+foam*.28)*(1.-smoothstep(.22,.89,-y+.42*(wet.r-.45)));
    }
    // Four little masked faces appear in the intervals between bright bands.
    // These are a warning, not a second set of actors or a persistent decal.
    float col=min(1.,floor(a/1.54));
    vec2 q=vec2(a-.77-1.54*col,y-1.64+.09*col+.04*sign(x));
    float hood=1.-smoothstep(.86,1.16,length(q*vec2(4.7,3.8)));
    float coat=1.-smoothstep(.19,.46,length(vec2(q.x,(q.y+.56)*.59)));
    float mask=waiting*max(hood,coat);
    hue=mix(hue,vec3(.003,.011,.013)+ink*.035,mask*.94);
    alpha=mix(alpha,.96,mask);
    vec2 slit=vec2(abs(q.x)-.077,q.y-.23*abs(q.x));
    float eye=length(slit*vec2(15.,54.));
    float ray=waiting*(1.-smoothstep(.58,1.14,eye));
    hue+=vec3(1.,.8,.29)*(2.*ray+waiting*.28*exp(-13.*length(q)));
    alpha=clamp(max(alpha,ray),0.,1.);
    float edge=1.-smoothstep(3.,3.08,a);
    gl_FragColor=vec4(hue,alpha*edge);
  `+finish;

export function waterGuardian(walls:readonly Solid[],field:T.Texture) {
  // The real lintel anchors both the relief and the sheet, even after the
  // palace lift. Leave the wall, jambs, handholds and sliding door in their
  // ordinary batches: this is carving, not a second gatehouse.
  const {places,half,high}=GARDEN_PLAN.doors;
  const {at:[mid,front],room}=places.find(p=>p.group===2)!;
  const lintel=walls.find(({tag,box:{min,max}})=>tag==='court-wall' && max.z===front &&
    min.x===mid-half && max.x===mid+half);
  if(!lintel) return;
  const origin=new T.Vector3(mid,lintel.box.min.y-high,front);
  const relief=new Carving();
  relief.face();relief.garden();relief.floor(half,room);
  const uniforms={...T.UniformsUtils.clone(T.UniformsLib.fog),field:{value:field},
    waiting:{value:0},parted:{value:0},clock:{value:0}};
  const shared={uniforms,vertexShader,fog:true,side:T.DoubleSide};
  const body=new T.Mesh(relief.geometry(),new T.ShaderMaterial({...shared,vertexColors:true,fragmentShader:stone}));
  body.name='Water Guardian';body.position.copy(origin);body.castShadow=true;
  const sheet=new T.BufferGeometry();
  sheet.setAttribute('position',new T.Float32BufferAttribute([
    -3.08,4.05,.15, 3.08,4.05,.15, -3.08,.025,.19, 3.08,.025,.19,
    -3.08,.025,1.32, 3.08,.025,1.32],3));
  sheet.setIndex([0,2,1,1,2,3,2,4,3,3,4,5]);
  const veil=new T.Mesh(sheet,new T.ShaderMaterial({...shared,fragmentShader:falls,transparent:true,depthWrite:false}));
  veil.name='Summer curtain';veil.position.copy(origin);veil.material.forceSinglePass=true;
  return {body,veil,update(time:number,progress:number) {
    uniforms.clock.value=time;
    uniforms.waiting.value=progress<0?1:0;
    uniforms.parted.value=T.MathUtils.smoothstep(progress,0,.44);
  }};
}
