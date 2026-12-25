import * as T from 'three';
import { lightWash } from '../look/wash';
import { bodySight, chaseSight } from '../ink/sight';
import { playerView } from './looseCover';
import type { CharacterView, Level } from '../../core/contract';
import { Rng, type Box3 } from '../../core/math';
import { forestScarf, forestWeather } from '../ink/forest';
import { type ForestFloor, huntWeather } from './forestFloor';
import { CaneMotion, hunterSight } from './caneMotion';
import { forestStep } from './forestCliff';
import type { BodyCover } from './bodyCover';

/** Feather across the shelf, never on the roofs or the lower trail. */
export function shelfView({x,y,z}:T.Vector3) {
  const smooth=T.MathUtils.smoothstep;
  return smooth(y,70,75)*(1-smooth(y,87,104))*(1-smooth(Math.abs(x-50),8,24))
    *smooth(z,651,659)*(1-smooth(z,680,698));
}

// A hooked brush and a second, dry stroke of snow deposited on top.
function spray() {
  const c=document.createElement('canvas'); c.width=512; c.height=256;
  const b=c.getContext('2d')!,r=new Rng(109);
  b.lineCap='round';
  function stroke(x:number,y:number,u:number,v:number,w:number,color:string) {
    b.strokeStyle=color; b.lineWidth=w; b.beginPath(); b.moveTo(x,y); b.lineTo(u,v); b.stroke();
  }
  for(const s of [-1,1]) for(let i=0;i<5;i++) {
    const l=r.range(85,207),h=r.range(16,104),x=256+s*l,y=155-h;
    stroke(256,155,x,y,5,'#2e4241');
    for(let j=2;j<10;j++) {
      const u=256+s*l*j/10,v=155-h*j/10;
      const dx=s*r.range(20,57),dy=r.range(1,72)*(j%3===0?-.47:1);
      b.fillStyle=r.pick(['#223538','#2c423a','#546958','#37524c','#789083']);
      b.beginPath(); b.moveTo(u,v); b.quadraticCurveTo(u+dx*.75,v-9,u+dx,v+dy);
      b.quadraticCurveTo(u+dx*.46,v+dy*.4+13,u,v); b.fill();
    }
    if(i%2) continue;
    stroke(256,150,x,y-5,9,'#a0b8c9');
    for(let j=1;j<16;j++) {
      const u=256+s*l*j/16,v=147-h*j/16;
      stroke(u,v,u+s*r.range(6,24),v-r.range(1,7),r.range(4,14),'#eef6fb');
    }
  }
  const map=new T.CanvasTexture(c); map.colorSpace=T.SRGBColorSpace; return map;
}

const protection=bodySight+`
uniform vec3 chest;
varying vec3 caneRay;
flat varying float hiddenCane;`;
const vertex=protection+`
attribute vec4 root, bend;
uniform vec4 hunters[3];
uniform int visibleHunters;
uniform float groveStrength;
uniform vec2 shelf;
attribute float glow;
#ifdef LEAF
  attribute float powder;
  varying float spill;
#endif
uniform vec4 silk;
// Sightline to a bend in the scarf. Do not thin stems behind the cloth.
float opening(vec2 ray, vec2 offset) {
  float t=clamp(dot(offset,ray)/max(.001,dot(ray,ray)),0.,1.);
  return length(offset-t*ray)+smoothstep(.90,1.,t);
}
varying vec4 tint;
varying vec2 ink;
void main(){
  vec3 p=root.xyz;
  vec2 rel=cameraPosition.xz-p.xz;
  float d=length(rel), r=root.w;
  float h=6.6+5.8*fract(r*17.3);
  // A wind-pruned fringe at the cliff foot. Never move or thin roots.
  float edge=smoothstep(638.,655.,p.z+3.*sin(p.x*.29)+2.*sin(p.x*.7));
  h*=1.-shelf.y*.26*edge*(1.-smoothstep(656.,659.,p.z));
  float t=position.y;
  float spread=position.x*mix(.054,.115,r)*(1.-max(t,0.)*.42);
  #ifdef LEAF
    spill=powder;
    float k=position.z;
    // Keep a few of the existing upper sprays against the snow across
    // the notch. Stagger their fade instead of cutting a bright line.
    float end=k>0.?29.:(fract(r*81.)<.25?mix(62.,109.,shelf.x):40.);
    if(d>end || (k>0. && r<.29)) {gl_Position=vec4(2.,2.,2.,1.);return;}
    t=k==0.?(.86+.14*fract(7.6*r)):(.13+.54*fract(29.5*r));
    float size=(k==0.?1.26:.91)*(.68+.82*fract(37.*r));
    size*=1.-smoothstep(end-(end>40.?12.:4.),end,d);
    spread=position.x*min(size,bend.z);
    p.y+=(position.y-.395)*size;
    ink=uv;
  #else
    // Two soil rings. Root stays buried; the lower culm has already
    // yielded before it crosses the ground or the player's feet.
    if(t<0.) p.y-=2.9;
    if(t==0.) p.y-=1.3;
    ink=vec2(position.x,(max(t,0.)*h+p.y-root.y)*(1.+r*.4)+5.*r);
  #endif
  // Linear spans through a bowed knee. Use the very same interpolation
  // for every leaf node. At rest the distant shaft is a single straight line.
  vec2 lean=(fract(vec2(97.1,43.2)*r)-.5)*1.55*bend.w;
  float knee=smoothstep(25.,40.,d);
  float slope=max(0.,(t*h+1.3)/(.32*h+1.3));
  float bow=(1.-knee)*.12*min(slope,(1.-t)/.68);
  vec2 offset=bend.xy*(1.+bow/max(1.,length(bend.xy)))+(t<.32?.32*slope:t)*lean;
  if(t>=0.) p.xz+=offset;
  p.y+=max(0.,t)*h;
  vec2 right=d>.001?vec2(-rel.y,rel.x)/d:vec2(1.,0.);
  caneRay=p-cameraPosition;
  caneRay.xz+=right*spread;
  hiddenCane=0.;
  // Chase-camera sight corridor is strictly visual. Narrow only stems in
  // front of the ninja, independently of their displacement in the world.
  if(d<17. && chest.y>0. && groveStrength>0.) {
    // Like CaneScreens: measure to the vertical span. Both draws share this axis.
    float y=cameraPosition.y-root.y;
    float dy=y-clamp(y,0.,h);
    float range2=dot(rel,rel)+dy*dy;
    bool lens=range2<4.;
    if(lens && groveStrength==1.) hiddenCane=1.;
    vec2 eye=cameraPosition.xz, delta=bend.xy-rel;
    float gap=min(opening(chest.xz-eye,delta),
      min(opening(silk.xy-eye,delta),opening(silk.zw-eye,delta)));
    float sight=smoothstep(.39,.94,gap);
    #ifdef LEAF
      sight=smoothstep(.85,2.12,gap);
    #endif
    // Push the foreground brush to the projected edge of the arriving
    // body. Use one chest-height sample per stem so rings agree on a side.
    if(visibleHunters>0) {
      vec2 stem=delta+lean*.21;
      float reach=0.;
      vec2 away=vec2(0.);
      for(int i=0;i<3;i++) {
        if(i>=visibleHunters) break;
        vec4 hunter=hunters[i];
        float u=dot(stem,hunter.xy)/hunter.z;
        if(u<=0. || u>=1. || dot(-rel,hunter.xy)>=hunter.z) continue;
        vec2 axis=vec2(hunter.y,-hunter.x);
        float side=dot(stem,axis), gap=abs(side), halfChest=.26*u+.07;
        float push=hunter.w*max(0.,halfChest+.13-gap)*(1.-smoothstep(halfChest,halfChest+.13,gap));
        if(push>reach) { reach=push; away=side<0.?-axis:axis; }
        #ifdef LEAF
          // Fold a long spray back onto its own shaft; keep its snow visible.
          spread=mix(spread,clamp(spread,-.11,.11),hunter.w*(1.-smoothstep(halfChest+.35,halfChest+1.45,gap)));
        #endif
      }
      if(reach>0.) {
        // CaneMotion reserves bend.z for the shaft and spray together.
        // Keep that clearance around the runner and scarf even when the
        // cone pushes inward. Interpolate to the same knee as the leaves.
        float shift=min(reach,max(0.,bend.z-.116));
        p.xz+=away*shift*min(1.,slope);
        spread=clamp(spread,shift-bend.z,bend.z-shift)*(1.-.42*smoothstep(0.,.22,reach));
        // Where the scarf stops a shaft short, turn its remaining width
        // edge-on instead of driving it into the runner or widening the bend.
        spread*=1.-.84*smoothstep(.01,.13,reach-shift);
      }
    }
    // A subpixel ribbon still writes isolated depth samples. The ink pass
    // outlines each of those as a black thread. Cull the entire instance
    // (all rings share the same sight value), including its attached sprays,
    // before the remaining width falls below a brush stroke at 1080p.
    sight=mix(1.,lens?0.:sight,groveStrength);
    float radius=mix(.054,.115,r)*sight;
    if(sight<1. && radius*projectionMatrix[1][1]<.009*max(.1,d)) {
      hiddenCane=1.;
    }
    spread*=sight;
  }
  p.xz+=right*spread;
  // A tilted view can put the foot of a lens cane past the runner. Keep
  // its actual geometry for the depth veto instead of clipping vertices.
  if(hiddenCane>0. || !beforePlayer(caneRay,chest-cameraPosition)) p=cameraPosition+caneRay;
  float mist=1.-exp(-mix(.00108,.000116,shelf.x)*d*d);
  // Keep the near wash. Seen from the climb, let the snow mist cool
  // rather than bleaching every distant shaft to the same paper white.
  mist=min(mist,.65+.12*fract(r*73.)+.17*smoothstep(32.,115.,d));
  tint=vec4(mix(vec3(.017,.042,.041),vec3(.13,.198,.102),fract(r*149.)),mist);
  // Reflected light, not an emissive canopy. Cool leaves remain green;
  // their bright ridges of snow catch the most lantern light.
  float warmth=shelf.x*glow*smoothstep(.22,.87,t);
  #ifdef LEAF
    tint.r=warmth;
  #else
    tint.rgb+=vec3(.24,.14,.025)*warmth;
  #endif
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const fragment=protection+`
varying vec4 tint; varying vec2 ink;
uniform sampler2D spray;
#ifdef LEAF
  varying float spill;
#endif
void main(){
  if(hiddenCane>0. && beforePlayer(caneRay,chest-cameraPosition)) discard;
  #ifdef LEAF
    vec4 m=texture2D(spray,ink);
    // Let the snow stroke fall through its own spray card. No new mesh,
    // ring, target or projected line. The remaining needles spring back.
    if(spill>0.) {
      float shed=smoothstep(0.,.10,spill)*(1.-smoothstep(.85,1.6,spill));
      m.rgb=mix(m.rgb,vec3(.031,.073,.056),shed*smoothstep(.29,.72,m.b));
      if(spill<.45) {
        vec2 source=ink+vec2(.043*spill,4.8*spill*spill);
        vec4 snow=texture2D(spray,source);
        if(source.y<1. && snow.b>.72 && snow.a>.55) m=snow;
      }
    }
    if(m.a<.42) discard;
    vec3 col=m.rgb+vec3(.55,.34,.047)*tint.r*(.38+.62*m.g);
  #else
    float node=fract(ink.y);
    vec3 col=tint.rgb*(.51+.67*smoothstep(-.68,.54,ink.x));
    col*=.79+.21*step(.23,fract(ink.x*3.8));
    col*=.52+.48*step(.054,node);
    col=mix(col,vec3(.61,.76,.84),(.22+.46*step(.1,ink.x))*step(.96,node));
    col*=.6+.4*smoothstep(.0,.26,1.-abs(ink.x));
  #endif
  gl_FragColor=vec4(mix(col,vec3(.849,.886,.902),tint.w),.84-.73*tint.w);
  #include <colorspace_fragment>
}`;

export function forestCanes(level:Level, hunt:ForestFloor, roots:Float32Array,
  scene:T.Scene, group:T.Group, cover:readonly Box3[],body?:BodyCover) {
  const motion=new CaneMotion(roots);
  const groveStrength=body?.strength??{value:1};
  if(body) body.snow=(cover,eye)=>motion.sample(cover,eye);
  const hunters={value:Array.from({length:3},()=>new T.Vector4())},visibleHunters={value:0};
  const enabled=!!forestStep(level)?.gorge.length;
  const shelf=new T.Vector2(0,enabled?1:0);
  const rows=new T.InstancedBufferAttribute(roots,4), chest=new T.Vector3(), silk=new T.Vector4();
  const weather=huntWeather(hunt,cover,level);
  forestWeather.set(scene,weather);
  // Static, one byte per root shared across both instanced draws. The
  // path centre is bare for 2.5 m, then light falls off over the next 4 m.
  const lights=level.decor.filter(d=>d.tag==='forest-lantern-lit');
  const strength=new Uint8Array(rows.count);
  if(enabled) for(let i=0;i<roots.length;i+=4) {
    let dd=42.25;
    for(const {pos} of lights) {
      const x=roots[i]-pos.x,z=roots[i+2]-pos.z;
      dd=Math.min(dd,x*x+z*z);
    }
    strength[i/4]=Math.round(255*(1-dd/42.25)**2);
  }
  const glow=new T.InstancedBufferAttribute(strength,1,true);
  const bounds=new T.Box3();
  for(let i=0;i<roots.length;i+=4) bounds.expandByPoint(chest.fromArray(roots,i));
  bounds.max.y+=14; bounds.expandByScalar(6);
  for(const leaf of [false,true]) {
    const geo=new T.InstancedBufferGeometry(), vertices=[], uv=[], idx=[];
    for(let i=0;i<(leaf?2:1);i++) {
      for(const y of (leaf?[0,1]:[-1,0,.32,1])) {
        const n=vertices.length/3;
        if(n && !(leaf && y===0)) idx.push(n-2,n-1,n+1,n-2,n+1,n);
        vertices.push(-1,y,i,1,y,i); uv.push(0,y,1,y);
      }
    }
    if(leaf) geo.setAttribute('powder',motion.powder);
    geo.setAttribute('glow',glow);
    geo.setAttribute('root',rows); geo.setAttribute('bend',motion.offset);
    geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2)); geo.setIndex(idx); geo.instanceCount=rows.count;
    geo.boundingSphere=bounds.getBoundingSphere(new T.Sphere());
    const mat=new T.ShaderMaterial({defines:leaf?{LEAF:1}:{}, uniforms:{hunters,visibleHunters,groveStrength,shelf:{value:shelf},chest:{value:chest},silk:{value:silk},spray:{value:leaf?spray():null}},
      vertexShader:vertex, fragmentShader:fragment, side:T.DoubleSide, depthWrite:true, blending:T.NoBlending});
    lightWash(mat,'canes');
    const mesh=new T.Mesh(geo,mat); mesh.name=leaf?'Cane sprays':'Cane shafts';
    mesh.renderOrder=leaf?1:-1; group.add(mesh);
  }
  // Root's normal resource traversal disposes the geometry, mats and atlas.
  return {
    update(camera:T.PerspectiveCamera,dt:number,actors?:readonly CharacterView[]) {
      shelf.x=enabled?shelfView(camera.position):0;
      const hero=playerView(actors);
      const scarf=forestScarf.get(scene);
      if(hero && chaseSight(camera) && camera.position.distanceToSquared(hero.pos)<256) {
        chest.copy(hero.pos).y+=.6*hero.height;
        const points=scarf?.points;
        const mid=points?.[points.length>>1]??hero.pos, end=points?.at(-1)??hero.pos;
        silk.set(mid.x,mid.z,end.x,end.z);
      } else chest.y=0;
      weather.weight=weather.sample(hero?.pos,camera);
      motion.update(hero,scarf,dt,actors,camera.position);
      visibleHunters.value=chest.y && actors ? hunterSight(hunters.value,camera.position,actors) : 0;
    },
    dispose(){ if(forestWeather.get(scene)===weather) forestWeather.delete(scene); },
  };
}
