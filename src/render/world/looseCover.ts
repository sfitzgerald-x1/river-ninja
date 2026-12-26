import { BufferAttribute, MathUtils, Vector3, Vector4, type BufferGeometry, type Material } from 'three';
import type { CharacterView } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { bodySight, screenDoor } from '../ink/sight';
import { nibPass } from '../ink/nib';

export function playerView(actors?:readonly CharacterView[]) {
  if(actors) for(let i=0;i<actors.length;i++) if(actors[i].kind==='player') return actors[i];
}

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
const main=/void main\s*\(\s*\)\s*\{/;

// Radius about mid-height, shared by the foliage and loose-prop fringe.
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

// Distance from the chest to the tangent ray of the nearest waiting
// rig. Retract the fringe as a unit, never punch a crescent out of it.
export function guardFringe(eye:Vec3,actors:readonly CharacterView[],dx:number,dy:number,dz:number,edge=1) {
  const reach=Math.hypot(dx,dy,dz);
  for(let i=0;edge && i<actors.length;i++) {
    const a=actors[i];
    if(a.kind==='player' || a.hp<=0 || a.presence===0 || a.awareness==='alert') continue;
    const x=a.pos.x-eye.x,y=a.pos.y+a.height*.5-eye.y,z=a.pos.z-eye.z;
    const range=(x-dx)**2+(z-dz)**2;
    if(range>=42**2) continue;
    const r=guardRadius(a), d2=x*x+y*y+z*z;
    const along=(x*dx+y*dy+z*dz)/Math.max(.001,reach);
    if(along<=-r) continue;
    const side2=Math.max(0,d2-along*along);
    const gap=d2<=r*r ? 0 : reach*(Math.sqrt(side2*(d2-r*r))-along*r)/d2;
    edge=Math.min(edge,Math.max(gap/2.4,MathUtils.smoothstep(range,40**2,42**2)));
  }
  return edge;
}

const mask=screenDoor+bodySight+`
  uniform bool looseInkPass;
  uniform float looseFringe;
  varying vec4 vLoose;
  uniform vec4 looseChest;
`;

export class LooseCover {
  private readonly eye=new Vector3();
  private readonly chest=new Vector4(0,0,0,0);
  private readonly fringe={value:1};
  private phase=0;

  reset() { this.phase=this.chest.w=0; }

  // VFX decides whether the danger is live and occluded, using the original
  // solids. Other cues can request the same opening without knowing the mesh.
  update(eye:Vec3,actors:readonly CharacterView[]|undefined,dt:number,cue?:Trigger) {
    if(!cue?.on && !this.phase) return;
    const player=playerView(actors);
    if(!player || !actors || player.hp<=0) return this.reset();
    const p=player.pos;
    const on=cue?.on && (cue.at.x-p.x)**2+(cue.at.z-p.z)**2<=4.00001 && Math.abs(cue.at.y-p.y)<=1.5;
    this.phase=MathUtils.clamp(this.phase+Math.max(0,dt)/(on ? .095 : -.12),0,1);
    this.eye.copy(eye);
    const c=this.chest.set(p.x-eye.x,p.y+.6*player.height-eye.y,p.z-eye.z,MathUtils.smoothstep(this.phase,0,1));
    if(this.phase) this.fringe.value=guardFringe(eye,actors,c.x,c.y,c.z);
  }

  // Continuous fraction for probes with the camera aimed at the chest.
  openAt(point:Vec3) {
    const x=point.x-this.eye.x,y=point.y-this.eye.y,z=point.z-this.eye.z,c=this.chest;
    const along=x*c.x+z*c.z, span=c.x*c.x+c.z*c.z;
    const t=(along+y*c.y)/(span+c.y*c.y);
    if(!c.w || along<=0 || along>=span || t<=0 || t>=1) return 0;
    const radius=Math.hypot(x/t-c.x,y/t-c.y,z/t-c.z);
    const outer=Math.max(1.52,2.4*this.fringe.value), inner=1.04+.51*(outer-1.52)/.88;
    return c.w*(1-MathUtils.smoothstep(radius,inner,outer));
  }

  bind(material:Material) {
    const ink=nibPass(material);
    material.onBeforeCompile=shader=>{
      shader.uniforms.looseChest={value:this.chest};
      shader.uniforms.looseFringe=this.fringe;
      shader.uniforms.looseInkPass=ink;
      shader.vertexShader='attribute float loose; varying vec4 vLoose;\n'+shader.vertexShader.replace(main,`$&
        vLoose=vec4(position-cameraPosition,loose);`);
      shader.fragmentShader=mask+shader.fragmentShader.replace(main,`$&
        float looseCut=0.;
        if(looseChest.w>0. && vLoose.w>.5 && beforePlayer(vLoose.xyz,looseChest.xyz)) {
          looseCut=looseChest.w*roundOpening(vLoose.xyz,looseChest.xyz,looseFringe);
          if(looseCut>1.-groveThreshold()) discard;
        }`).replace('#include <colorspace_fragment>',`if(looseInkPass) gl_FragColor.a*=1.-smoothstep(0.,.5/16.,looseCut);
          $&`);
    };
  }
}
