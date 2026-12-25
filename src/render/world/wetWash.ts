import * as T from 'three';
import {morning} from './dawn';
import {look} from '../look/state';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import type { Backdrop, CharacterView } from '../../core/contract';
import type { Vec3 } from '../../core/math';

// All visible points on the curved sheets are >104 m away horizontally.
// Closer actors have depth priority; reserve a 6 m envelope around distant
// bodies, weapons and scarves. Ease the guard in before the near fade ends.
export function clearElevation(eye:Vec3, actors?:readonly Pick<CharacterView,'pos'>[]) {
  let ceiling=.035;
  if(!actors) return ceiling;
  for(const {pos} of actors) {
    const dy=pos.y+6-eye.y;
    if(dy<=0) continue;
    const dx=pos.x-eye.x, dz=pos.z-eye.z, r=Math.sqrt(dx*dx+dz*dz);
    if(r<64) continue;
    const rise=dy/Math.sqrt((r-6)**2+dy*dy);
    ceiling=Math.max(ceiling,rise*T.MathUtils.smoothstep(r,64,98));
  }
  return ceiling;
}

/** Four different pools of pigment. Store distance, not opacity: the tide mark
 * and the paper bleeding through it can then move without moving the whole bank. */
function pools() {
  const w=192, h=64, bytes=new Uint8Array(w*h*4), rng=new Rng(3671);
  for(let bank=0;bank<4;bank++) {
    for(let i=0;i<11;i++) {
      const x=i===0?0:rng.range(-.78,.78), k=1-.64*Math.abs(x);
      const y=rng.range(-.2,.43)*k, rx=rng.range(.14,.37)*k, ry=rng.range(.32,.73)*k;
      for(let j=0;j<h;j++) for(let l=0;l<w;l++) {
        const q=((2*l/w-1-x)/rx)**2+((2*j/h-1-y)/ry)**2;
        const at=(bank*h+j)*w+l;
        bytes[at]=Math.max(bytes[at],Math.round(218-94*q));
      }
    }
  }
  const tex=new T.DataTexture(bytes,w,h*4,T.RedFormat);
  tex.minFilter=T.LinearMipmapLinearFilter; tex.magFilter=T.LinearFilter;
  tex.generateMipmaps=true; tex.needsUpdate=true;
  return tex;
}

/** A single translucent pass, behind the other transparent ink (including
 * phantoms). The high wash has fixed compass bearings; only the lower pools
 * have parallax. They are anchored to the valley, never to the look direction. */
export function wetWash(terrain:Heightfield, b:Backdrop, field:T.Texture) {
  const pos:number[]=[], uv:number[]=[], banks:number[]=[], indices:number[]=[];
  const rng=new Rng(b.seed ^ 0x978b);
  function card(x:number,y:number,z:number,halfWidth:number,halfHeight:number) {
    const phase=rng.range(0,6.28), slot=rng.int(0,3);
    // Curve each sheet around the horizon. A single wide quad would read
    // as a straight spoke converging on the centre when looking up.
    for(let j=0;j<=12;j++) {
      const i=pos.length/3;
      for(const v of [-1,1]) {
        pos.push(x,y,z); uv.push(j/6-1,v);
        banks.push(halfWidth,halfHeight,phase,slot);
      }
      if(j) indices.push(i-2,i,i-1,i-1,i,i+1);
    }
  }
  // Negative width distinguishes the distant sheet from the valley cards.
  for(const [angle,lift,width] of [[.31,.74,.73],[1.44,.85,.77],[2.39,.66,.72],[3.63,.655,.71],[4.37,.88,.5],[5.27,.65,.55]])
    card(Math.sin(angle),lift,Math.cos(angle),-width,.244);
  const {originX,originZ}=terrain.data, mid=(originX+terrain.maxX)*.5;
  for(let z=originZ-180;z<terrain.maxZ+240;z+=141) {
    const floor=Math.min(terrain.height(mid,z),terrain.height(mid-35,z),terrain.height(mid+35,z));
    for(const side of [-1,1]) {
      const x=mid+side*rng.range(60,130);
      card(x,floor+rng.range(36,66),z+rng.range(-43,43),rng.range(72,111),rng.range(18,34));
    }
  }
  // Cross the gap above the ring in a flat XZ chart. Each stroke has its
  // own tilt and reach, with paper left between the shorter neighbours.
  // Zero width tags pre-expanded corners; bank.y carries opacity instead.
  function veil(x:number,z:number,dx:number,dz:number,radius:number,opacity:number,phase:number,slot:number) {
    const scale=radius/Math.hypot(dx,dz);
    // Wind bends the wet edge; taper the ends rather than layering a
    // second bank over the horizon. U cross V faces down towards the eye.
    const steps=24;
    for(let j=0;j<=steps;j++) {
      const i=pos.length/3,u=2*j/steps-1;
      const bend=.32*Math.sin(5*u+phase)+.1*Math.sin(9*u-.8);
      const span=1-.53*u*u+.19*Math.sin(8*u-phase);
      for(const v of [-1,1]) {
        const offset=(bend+v*span)*scale;
        pos.push(x+u*dx-dz*offset,760,z+u*dz+dx*offset);
        uv.push(u,v);
        banks.push(0,opacity,phase,slot);
      }
      if(j) indices.push(i-2,i,i-1,i-1,i,i+1);
    }
  }
  veil(65,-22,925,285,182,.46,1.7,0);
  veil(-335,348,590,80,156,.37,3.2,2);
  veil(394,568,398,204,155,.31,4.6,1);
  veil(183,-402,724,72,181,.39,.4,3);
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setAttribute('bank',new T.Float32BufferAttribute(banks,4));
  geometry.setIndex(indices);
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false, depthTest:true,
    uniforms:{ ...(morning()?{reedLight:look!.enabled,daylight:look!.daylight.weights}:{}),time:{value:0}, field:{value:field}, pools:{value:pools()},
      sun:{value:morning()?look!.skyKey:new T.Vector3().copy(b.sunDir).normalize()}, aboveActors:{value:0} },
    vertexShader:`
      attribute vec4 bank;
      uniform float time;
      varying vec2 point;
      varying vec3 ray;
      varying vec3 wash;
      void main(){
        bool high=bank.x<0.;
        float phase=bank.z, motion=phase+time*.026;
        point=uv;
        if(bank.x==0.){
          ray=position+vec3(54.,0.,17.)*sin(motion);
          wash=vec3(phase,bank.w,bank.y);
          gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*ray,1.);
          return;
        }
        vec3 centre=high?position*760.:position-cameraPosition;
        float range=length(centre.xz);
        float fade=high?1.:smoothstep(105.,163.,range)*(1.-smoothstep(243.,347.,range))*smoothstep(8.,34.,centre.y);
        float width=high?-bank.x:min(.72,bank.x/max(range,1.));
        float angle=width*(uv.x+.15*sin(motion));
        ray=centre;
        ray.xz=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*centre.xz;
        ray.y+=bank.y*(high?760.:1.)*(uv.y*(1.+.07*sin(motion*1.7))+.07*cos(motion));
        wash=vec3(phase,bank.w,fade);
        gl_Position=fade>0.?projectionMatrix*vec4(mat3(viewMatrix)*ray,1.):vec4(2.,2.,2.,1.);
      }`,
    fragmentShader:`
      uniform sampler2D field,pools;
      uniform float time,aboveActors;
      ${morning()?'uniform bool reedLight; uniform vec4 daylight;':''}
      uniform vec3 sun;
      varying vec2 point;
      varying vec3 ray,wash;
      void main(){
        vec2 p=point;
        vec2 n=vec2(p.x*.54,p.y*.31)+wash.x;
        float flow=time*.0012;
        float bleed=texture2D(field,n+vec2(flow,0.)).r-.5;
        float fiber=texture2D(field,n*3.6-vec2(0.,flow)).r-.5;
        float fleck=texture2D(field,n*11.).r-.5;
        float split=texture2D(field,n*vec2(1.6,11.)+flow).r-.5;
        float grain=bleed+.59*fiber+.33*fleck+.21*split;
        vec2 uvw=.5+.5*p+vec2(.11,.27)*grain;
        float mass=texture2D(pools,vec2(uvw.x,(wash.y+clamp(uvw.y,.01,.99))*.25)).r;
        float pool=mass-.51+.87*grain;
        float rim=1.-smoothstep(.01,.15,abs(pool));
        float ink=.15*smoothstep(.04,.5,mass)+smoothstep(-.2,.29,pool)*(.435-.24*p.y+.57*grain)+.15*rim;
        vec2 foot=vec2(p.x*1.28,(p.y+.39)*2.93);
        float paper=1.-smoothstep(.06,1.18,dot(foot,foot)-1.9*grain-1.12*split);
        float edge=1.-smoothstep(.61,.993,max(abs(p.x),abs(p.y)));
        vec3 direction=normalize(ray);
        float safe=smoothstep(aboveActors,aboveActors+.048,direction.y);
        // The opaque sky already contains the disc and aureole. Let the
        // wash cover both; a saturated pool scatters the last hard edge.
        float glare=1.-smoothstep(.06,.19,distance(direction,sun));
        vec4 colour=vec4(.038,.065,.104,clamp(ink,0.,.78));
        float white=paper*.8;
        float alpha=mix(colour.a,1.,white);
        vec3 rgb=mix(colour.rgb,vec3(1.,.982,.922),white/max(.001,alpha));
        ${morning()?`if(reedLight) rgb=mix(rgb,mix(vec3(.35,.142,.105),vec3(1.,.804,.58),white/max(.001,alpha)),daylight.x*.7);`:''}
        ${morning()?`if(reedLight) {
          float light=white/max(.001,alpha);
          vec3 cotton=mix(vec3(.61,.796,.97),vec3(1.),light);
          vec3 copper=mix(vec3(.49,.18,.152),vec3(1.,.714,.328),light);
          rgb+=(cotton-rgb)*daylight.y+(copper-rgb)*daylight.z;
          alpha*=1.-.21*daylight.y;
        }`:''}
        float coverage=alpha*wash.z*edge;
        coverage+=(1.-coverage)*glare*smoothstep(.34,.83,coverage)*.86;
        gl_FragColor=vec4(rgb,coverage*safe);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.name='Wet wash'; mesh.renderOrder=-100;
  // A sky layer cannot sit between a fading occluder and the viewer.
  mesh.userData.skipForegroundReplay=true;
  // Shader expands the cards and culls distant/near banks before rasterizing.
  mesh.frustumCulled=false;
  return mesh;
}
