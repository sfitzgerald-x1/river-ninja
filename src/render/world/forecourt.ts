import * as T from 'three';
import type { Level, Solid, GameEvents } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { Forms } from './forms';
import type { Box3 } from '../../core/math';

// The Last Watch. Bake the study's fittings into one welded wash mesh;
// props replace their generic solid art, never the underlying collision.
// Use Forms' lantern finish for the gilding and paper windows: the
// unclassified finish would receive the wall's vertical mineral wash.
const ink='#191921', iron='#3d4248', slate='#535963', stone='#7e8284', brass='#cb9450', gold='#e29f42';
const sides=[-1,1];
const drum=new T.CylinderGeometry(1,1,1,10), cap=new T.CylinderGeometry(.2,1,1,8);
const petal=new T.IcosahedronGeometry(1);
const cedar='#8e291f', red='#b33d25', snow='#e4ebec';
const nail=drum.clone().rotateX(Math.PI/2);
const pillar=new T.CylinderGeometry(.53,.61,1,12);
const centre=({box:{min,max}}:Solid)=>(min.x+max.x)*.5;

class Fittings extends Forms {
  private flower(x:number,y:number,z:number,r:number) {
    for(let i=0;i<14;i++) {
      const a=i*Math.PI/7;
      this.add(petal,gold,x+Math.sin(a)*r*.59,y+Math.cos(a)*r*.59,z,r*.18,r*.43,.025,-a);
    }
    this.add(petal,brass,x,y,z-.02,r*.28,r*.28,.05);
  }

  basin(x:number,y:number,z:number) {
    this.origin.set(x,y,z);
    this.box(slate,0,.12,0,1.6,.24,1);
    this.box(stone,0,.445,0,1.35,.45,.85);
    this.box('#b5afa0',0,.74,0,1.59,.19,.99);
    for(const s of sides) {
      this.box(iron,.74*s,.85,0,.12,.1,1);
      this.box(iron,0,.85,.445*s,1.36,.1,.11);
    }
    this.box(ink,0,.844,0,1.365,.032,.785);
    this.flower(0,.45,-.44,.19);
  }

  // The two piers and fallen half are separate solids. Anchor the break,
  // sagging rope, paper offerings and surviving cap to the pair itself.
  torii(left:Solid,right:Solid) {
    const spacing=centre(right)-centre(left);
    const foot=right.box.max.y-6;
    const z=(right.box.min.z+right.box.max.z)*.5;
    this.origin.set(centre(left)+spacing*.5,foot,z);
    const radius=spacing*.5;
    for(const s of sides) {
      const x=radius*s, h=s<0?4.75:6.08;
      this.box(stone,x,.27,0,1.42,.54,1.55);
      this.box(iron,x,.59,0,1.29,.19,1.43);
      this.add(pillar,cedar,x,h/2+.24,0,1,h-.42,1);
      for(const y of [.79,1.09,h-1.34,h-.39,h-.2]) {
        this.add(drum,ink,x,y,0,.62,.205,.62);
        this.add(drum,brass,x,y+.074,0,.626,.029,.626);
      }
      for(const dx of [-.34,0,.34]) this.add(nail,gold,x+dx,1.08,-Math.sqrt(.62**2-dx**2),.075,.075,.08);
      if(s<0) {
        for(let i=0;i<10;i++) this.add(petal,i%2?'#622523':'#b47749',x+.43*Math.sin(i*7),h+.25,.32*Math.cos(i*4),
          .12,.44+.46*Math.abs(Math.sin(i*2)),.17,.17*Math.cos(i*5));
      } else {
        for(let j=0;j<3;j++) this.box(j===1?red:ink,x,5.61+.2*j,0,1.65+.35*j,.22,1.29+.19*j);
        this.box(brass,x,5.93,0,2.16,.06,1.74);
      }
    }
    this.box(cedar,radius-1.46,4.49,0,6.5,.38,.83);
    this.box(iron,radius-1.46,4.23,0,6.59,.13,.85);
    this.box(brass,radius-1.46,4.37,-.43,6.52,.056,.057);
    for(let j=0;j<17;j++) {
      const x=radius-4.64+j*.393, lift=.52*(Math.abs(x)/5.25)**4+.025*x;
      this.box(j%2?'#622523':cedar,x,6.27+lift,0,.396,.49,1.21);
      this.box(brass,x,6.49+lift,0,.398,.064,1.34);
      this.box(ink,x,6.73+lift,0,.398,.39,1.69);
      this.box(snow,x,6.94+lift,0,.401,.082+.031*Math.sin(j*7),1.65);
      this.add(nail,slate,x,6.75+lift,-.87,.095,.095,.16);
    }
    for(let i=0;i<9;i++) this.add(petal,i%2?'#bd8c5e':'#844b31',radius-4.74,6.41+.33*Math.cos(5*i),.49*Math.sin(i*4),
      .31+.28*Math.sin(i*8),.13,.16,.26*Math.cos(i*9));
    this.box(brass,.15,5.48,-.64,1.54,1.97,.17,-.1);
    this.box(ink,.15,5.48,-.76,1.42,1.83,.12,-.1);
    this.flower(.15,5.5,-.86,.59);
    const rope=(x:number)=>3.16+.97*(x/radius)**2;
    for(let j=0;j<20;j++) {
      const x=spacing*(j/20-.5), dx=spacing/20, dy=rope(x+dx)-rope(x);
      this.box('#b3986c',x+dx*.5,rope(x)+dy*.5,-.48,Math.hypot(dx,dy)+.016,.088,.089,Math.atan2(dy,dx));
    }
    for(let i=-3;i<=3;i++) for(let j=0;j<3;j++) {
      const x=i*radius*.26;
      this.box(i%3?'#e1d6bd':red,x+.07*(j%2),rope(x)-.11-.134*j,-.49,.17,.23,.024,j%2?.45:-.39);
    }
  }

  fallenBeam({min,max}:Box3) {
    const w=max.x-min.x,d=max.z-min.z;
    this.origin.set((min.x+max.x)/2,max.y-.9,(min.z+max.z)/2);
    this.box(red,0,.4,0,w,.67,d);
    this.box(ink,0,.77,0,w,.16,d*1.06);
    this.box(snow,0,.875,0,w-.16,.05,d);
    for(const s of sides) {
      this.box(iron,.364*w*s,.43,0,.42,.86,d+.11);
      for(const face of sides) this.add(nail,brass,.364*w*s,.46,face*(d*.5+.06),.11,.11,.064);
    }
  }

  // The bronze is the bell-dome collider, not a new interactable bell.
  // The broken yoke leans behind it, as in the Last Watch study.
  bell(x:number,y:number,z:number) {
    this.origin.set(x,y,z);
    this.yaw=-.72;
    for(const s of sides) {
      this.box(stone,s*1.84,.24,.3,1,.48,1.32);
      this.box('#622523',s*1.84,s<0?2.08:1.22,.3,.49,s<0?3.72:1.79,.49,s*.073);
      this.box(iron,s*1.84,.69,.3,.56,.24,.58);
    }
    this.box(cedar,-.08,3.22,.31,4.86,.46,.56,-.37);
    this.box(snow,-.08,3.47,.3,4.75,.08,.6,-.37);
    const jade='#467069', angle=1.31, cos=Math.cos(angle), sin=Math.sin(angle);
    const shell=(color:string,offset:number,r:number,h:number,top=r)=>{
      const g=new T.CylinderGeometry(top,r,h,24).rotateX(angle);
      this.add(g,color,0,1.14+offset*cos,offset*sin,1,1,1);
      g.dispose();
    };
    shell(jade,-.21,1.057,1.96,.837);
    for(const [offset,r,h] of [[-1.24,1.19,.19],[-.99,1.07,.13],[-.23,.97,.07],[.03,.94,.084],[.71,.87,.15]])
      shell(brass,offset,r,h);
    shell('#25312e',-1.35,1.06,.056);
    shell(ink,-1.386,.95,.042);
    this.add(petal,jade,0,1.14+.77*cos,.77*sin,.86,.86,.68);
    for(let i=0;i<14;i++) for(const u of [.24,.48]) {
      const a=Math.PI*i/7, v=.887*Math.cos(a);
      this.add(petal,brass,.887*Math.sin(a),1.14+u*cos-v*sin,u*sin+v*cos,.067,.067,.067);
    }
    this.yaw=0;
  }

  lamp(x:number,y:number,z:number) {
    this.origin.set(x,y,z);
    this.add(drum,stone,0,.105,0,.335,.21,.335);
    this.add(drum,ink,0,.59,0,.104,.84,.104);
    this.add(drum,brass,0,.89,0,.13,.075,.13);
    this.add(drum,ink,0,1,0,.31,.14,.31);
    this.add(drum,'#ffac52',0,1.39,0,.26,.69,.26);
    this.add(drum,gold,0,1.43,0,.274,.38,.274);
    for(let k=0;k<6;k++) {
      const a=k*Math.PI/3;
      this.box('#40282b',.269*Math.cos(a),1.4,.269*Math.sin(a),.032,.74,.032);
    }
    for(const h of [1.1,1.68]) this.add(drum,iron,0,h,0,.295,.055,.295);
    this.add(cap,ink,0,1.84,0,.44,.248,.44);
    this.add(cap,'#e4ebec',0,1.905,0,.36,.166,.36);
    this.add(petal,brass,0,1.98,0,.077,.1,.077);
  }
}

// Paving has no collider. A single flush plane uses the authored extent
// and the world's existing ink texture, not a second 2K canvas. Keep the
// northern edge untrimmed where the swept stones meet the hall threshold.
export function paving({min,max}:Box3,field:T.Texture) {
  const w=max.x-min.x,d=max.z-min.z;
  const g=new T.PlaneGeometry(w,d).rotateX(-Math.PI/2);
  const m=new T.ShaderMaterial({
    name:'Swept flags',fog:true,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),field:{value:field},span:{value:new T.Vector2(w,d)}},
    vertexShader:`
      #include <fog_pars_vertex>
      varying vec2 q;
      uniform vec2 span;
      void main(){
        q=position.xz+span*.5;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`
      #include <fog_pars_fragment>
      varying vec2 q;
      uniform vec2 span;
      uniform sampler2D field;
      void main(){
        vec2 inset=vec2(min(q.x,span.x-q.x),q.y);
        float edge=min(inset.x,inset.y);
        vec2 tile=(q-.59)/vec2(1.76,1.213);
        tile.x+=.5*mod(floor(tile.y),2.);
        if(edge<.59) tile=inset.y<.59?q/vec2(1.5,.59):vec2(inset.x/.59,(q.y-.59)/1.34);
        vec2 uv=fract(tile);
        vec2 joint=min(uv,1.-uv);
        vec3 grain=texture2D(field,q*.26).rgb;
        float tone=fract(52.982*fract(dot(floor(tile),vec2(.06711,.005837))));
        vec3 slate=vec3(.252,.261,.282)*(.73+.30*tone+.28*(grain.g-.5)+.10*grain.b);
        if(edge<.59) slate*=.42;
        float aa=clamp(length(fwidth(q))*.36,.003,.07);
        float seam=min(joint.x,joint.y);
        slate*=.45+.55*smoothstep(.002,.012+aa,seam);
        float trim=min(abs(edge-.56),abs(edge-.66));
        slate=mix(slate,vec3(.63,.39,.14)*(.69+.41*grain.r),1.-smoothstep(.01,.02+aa,trim));
        gl_FragColor=vec4(slate,1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh=new T.Mesh(g,m);
  mesh.position.set((min.x+max.x)/2,max.y,(min.z+max.z)/2);
  mesh.name=m.name;
  return mesh;
}

// One transparent batch: amber paper lamps, the basin's quiet reflection and
// its water. VFX owns the ink rising, the flash and the player's feedback.
function lights(points:number[]) {
  const g=new T.InstancedBufferGeometry(), plane=new T.PlaneGeometry();
  g.setIndex(plane.index);
  g.setAttribute('position',plane.attributes.position);
  g.setAttribute('source',new T.InstancedBufferAttribute(new Float32Array(points),4));
  g.instanceCount=points.length/4;
  const bounds=new T.Box3();
  for(let i=0;i<points.length;i+=4) bounds.expandByPoint(new T.Vector3().fromArray(points,i));
  g.boundingSphere=bounds.expandByScalar(2).getBoundingSphere(new T.Sphere());
  const m=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{water:{value:1}},
    vertexShader:`
      attribute vec4 source;
      varying vec3 brush;
      void main(){
        brush=vec3(position.xy*2.,source.w);
        vec4 p=modelViewMatrix*vec4(source.xyz,1.);
        if(source.w<0.) p+=modelViewMatrix*vec4(position.x*1.36,0.,-position.y*.78,0.);
        else {
          p.xy+=position.xy*source.w;
          // Keep the centre of the halo in front of the lamp, not
          // occluded by its own paper shade. Still depth-test on walls.
          if(source.w<2.) p.z+=.32;
        }
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 brush;
      uniform float water;
      void main(){
        float r=length(brush.xy);
        float k=max(0.,1.-r);
        vec4 col=vec4(1.,.37,.057,.72*k*k);
        if(brush.z<0.) col=vec4(vec3(.009,.012,.021)+vec3(.093,.38,.35)*(.69+.23*cos(r*20.))*water,1.);
        else if(brush.z>2.) col=vec4(.43,.83,.64,k*k*.45*water);
        gl_FragColor=col;
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(g,m);
  mesh.name='Pilgrim lights';
  return mesh;
}

export function forecourt(level:Level, events?:EventBus<GameEvents>, eventTime?:()=>number) {
  const basin=level.solids.find(s=>s.tag==='forecourt-basin');
  // (the garden of the four seasons took the basin away; the torii, the bell and the lamps still stand)
  if(!basin && !level.solids.some(s=>s.tag==='forecourt-gate-pier' || s.tag==='forecourt-bell-dome')) return;
  const art=new Fittings(true), handled=new Set<Solid>(), points:number[]=[];
  const piers=level.solids.filter(s=>s.tag==='forecourt-gate-pier').sort((a,b)=>centre(a)-centre(b));
  if(piers.length===2 && centre(piers[1])>centre(piers[0])) {
    art.torii(piers[0],piers[1]);
    for(const pier of piers) handled.add(pier);
  }
  for(const s of level.solids) {
    const {min,max}=s.box, x=(min.x+max.x)/2, z=(min.z+max.z)/2;
    if(s===basin) {
      art.basin(x,max.y-.9,z);
      points.push(x,max.y-.036,z,-1,x,max.y+.045,z,2.6);
    } else if(s.tag==='forecourt-bell-dome') {
      art.bell(x,max.y-2.2,z);
    } else if(s.tag==='forecourt-lintel') {
      art.fallenBeam(s.box);
    } else if(s.tag==='lantern-post') {
      art.lamp(x,max.y-2,z);
      points.push(x,max.y-.6,z,1.85);
    } else if(s.tag!=='forecourt-gate-beam') continue; // (its solids: torii() draws them)
    handled.add(s);
  }
  const glow=lights(points);
  const water=glow.material.uniforms.water;
  let now=0, heal=-Infinity;
  const off=events?.on('gateHeal',()=>{heal=eventTime?.()??now;});
  return {handled,art,glow,off,update(t:number){
    now=t;
    const age=t-heal;
    water.value=1-T.MathUtils.smoothstep(age,0,.18)+T.MathUtils.smoothstep(age,1.2,2.4);
  }};
}
