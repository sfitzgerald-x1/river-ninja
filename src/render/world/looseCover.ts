import { BufferAttribute, MathUtils, Vector3, Vector4, type BufferGeometry, type Material } from 'three';
import type { CharacterView } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { bodySight } from '../ink/sight';

export function looseProp(tag?:string) {
  return tag==='crate' || tag==='barrel' || tag==='stable-crates' || tag==='stable-hay';
}

// Vertices belong to a single stamp, even after the building and yard have
// been welded. Mark the spans once, never by comparing coordinates at runtime.
export class LooseSpans {
  private readonly spans:number[]=[];
  add(start:number,end:number) { this.spans.push(start,end); }
  write(g:BufferGeometry,sharedMaterial=false) {
    if(!sharedMaterial && !this.spans.length) return;
    const flags=new Uint8Array(g.attributes.position.count);
    for(let i=0;i<this.spans.length;i+=2) flags.fill(1,this.spans[i],this.spans[i+1]);
    this.spans.length=0;
    g.setAttribute('loose',new BufferAttribute(flags,1));
  }
}

interface Trigger { on:boolean; at:Vec3 }
const guards=16;
const main=/void main\s*\(\s*\)\s*\{/;

// Radius about mid-height, shared by cone rejection and the fragment test.
// The standing/crouching/walking rigs put the ninja knot up to .565 m from
// centre. Include the entire chain (2.53 m, 3.37 for phantom) and .106 m
// half-width even when the last gust sends the scarf sideways. The masters'
// scaled mantle and the valley shogun's scarf are longer still.
export function guardRadius(a:CharacterView) {
  if(a.kind==='shogun') {
    if(!a.boss || a.boss==='shogun') return 4.5;
    return 3.6; // King, Empress and Ronin: widest overhead silhouette 3.11 m
  }
  switch(a.ninjaClass) {
    case 'phantom': return 4.15;
    case undefined: case 'blade': case 'archer': return 3.3;
    // No trailing scarf: the lieutenant's cleaver reached 2.213 m, the
    // heavy's blade 1.933 m and the sorcerer's staff 1.288 m from centre.
    default: return Math.max(a.height,2.45);
  }
}

// Project only foreground fragments onto a vertical plane through the
// player's feet. All layers of a stack use the same screen-door sample:
// the straps, planks, snow and back wall don't fill in each other's holes.
const mask=bodySight+`
  uniform float looseHeight;
  varying vec4 vLoose;
  uniform vec4 looseFeet;
  uniform int guardCount;
  uniform vec4 guardRay[${guards}];
  float opening(vec3 ray) {
    vec3 chest=looseFeet.xyz+vec3(0.,.6*looseHeight,0.);
    float lead=sightLead(ray,chest);
    if(lead<=0.) return 0.;
    // The original low circle about the warning, not a full-height slot.
    float t=dot(ray.xz,chest.xz)/dot(chest.xz,chest.xz);
    vec3 gap=ray/t-looseFeet.xyz;
    gap.y=(gap.y-.45)*.84;
    float amount=looseFeet.w*lead*(1.-smoothstep(1.28,2.2,length(gap)));
    if(amount<=0.) return 0.;
    for(int i=0;i<${guards};i++) {
      if(i>=guardCount) break;
      vec4 rig=guardRay[i];
      float along=max(0.,dot(rig.xyz,ray)/dot(ray,ray));
      amount*=smoothstep(rig.w,rig.w+.18,length(rig.xyz-along*ray));
    }
    return amount;
  }
`;

export class LooseCover {
  private readonly eye=new Vector3();
  private readonly feet=new Vector4(0,0,0,0);
  private readonly rigs=Array.from({length:guards},()=>new Vector4());
  private readonly count={value:0};
  private phase=0;
  private readonly height={value:0};

  reset() { this.phase=this.feet.w=this.count.value=0; }

  // VFX decides whether the danger is live and occluded, using the original
  // solids. Other cues can request the same opening without knowing the mesh.
  update(eye:Vec3,actors:readonly CharacterView[]|undefined,dt:number,cue?:Trigger) {
    if(!cue?.on && !this.phase) return;
    const player=actors?.find(a=>a.kind==='player');
    if(!player || !actors || player.hp<=0) return this.reset();
    const p=player.pos;
    const on=cue?.on && (cue.at.x-p.x)**2+(cue.at.z-p.z)**2<=4.00001 && Math.abs(cue.at.y-p.y)<=1.5;
    this.phase=MathUtils.clamp(this.phase+Math.max(0,dt)/(on ? .095 : -.12),0,1);
    this.eye.copy(eye);
    this.height.value=player.height;
    this.feet.set(p.x-eye.x,p.y-eye.y,p.z-eye.z,MathUtils.smoothstep(this.phase,0,1));
    this.count.value=0;
    if(!this.phase) return;
    // Reserve the whole angular silhouette of non-alert rigs (including their
    // weapons and scarf), even on the first idle frame before a crouch.
    const {x:fx,z:fz}=this.feet, fy=this.feet.y+.45;
    const side=Math.hypot(fx,fz), d2=side*side+fy*fy;
    if(side<.1) return this.reset();
    for(const a of actors) {
      if(a.kind==='player' || a.awareness==='alert' || a.hp<=0 || a.presence===0) continue;
      const x=a.pos.x-eye.x, y=a.pos.y+a.height*.5-eye.y, z=a.pos.z-eye.z;
      // Reject spheres outside the cone before using a uniform. At the
      // player's plane the widest opening fits a radius of 2.2/.84.
      const radius=guardRadius(a), r=radius+.18, far=((x*fx+z*fz)/side+r)/side;
      const t=Math.max(0,(x*fx+y*fy+z*fz)/d2);
      if(far<=0 || (x-fx*t)**2+(y-fy*t)**2+(z-fz*t)**2>(r+far*2.2/.84)**2) continue;
      if(this.count.value===guards) { this.feet.w=0; return; }
      this.rigs[this.count.value++].set(x,y,z,radius);
    }
  }

  // Continuous fraction before quantization, for line-of-sight probes.
  openAt(point:Vec3) {
    const x=point.x-this.eye.x,y=point.y-this.eye.y,z=point.z-this.eye.z,f=this.feet;
    const d2=f.x*f.x+f.z*f.z,t=(x*f.x+z*f.z)/Math.max(.001,d2);
    if(!f.w || t<=0 || t>=1) return 0;
    const gap=Math.hypot(x/t-f.x,(y/t-f.y-.45)*.84,z/t-f.z);
    let amount=f.w*(1-MathUtils.smoothstep(gap,1.28,2.2))*MathUtils.smoothstep((1-t)*Math.sqrt(d2),0,.13);
    for(let i=0;i<this.count.value;i++) {
      const r=this.rigs[i],along=Math.max(0,(r.x*x+r.y*y+r.z*z)/(x*x+y*y+z*z));
      amount*=MathUtils.smoothstep(Math.hypot(r.x-along*x,r.y-along*y,r.z-along*z),r.w,r.w+.18);
    }
    return amount;
  }

  bind(material:Material) {
    material.onBeforeCompile=shader=>{
      shader.uniforms.looseFeet={value:this.feet};
      shader.uniforms.looseHeight=this.height;
      shader.uniforms.guardCount=this.count;
      shader.uniforms.guardRay={value:this.rigs};
      shader.vertexShader='attribute float loose; varying vec4 vLoose;\n'+shader.vertexShader.replace(main,`$&
        vLoose=vec4(position-cameraPosition,loose);`);
      shader.fragmentShader=mask+shader.fragmentShader
        .replace('#include <colorspace_fragment>','gl_FragColor.a*=sightNib;\n#include <colorspace_fragment>')
        .replace(main,`$&
        if(looseFeet.w>0. && vLoose.w>.5) {
          const mat4 ranks=mat4(0.,12.,3.,15., 8.,4.,11.,7., 2.,14.,1.,13., 10.,6.,9.,5.);
          ivec2 pixel=ivec2(gl_FragCoord.xy)&3;
          if(sightCoverage(opening(vLoose.xyz))<1.-(ranks[pixel.x][pixel.y]+.5)/16.) discard;
        }`);
    };
  }
}
