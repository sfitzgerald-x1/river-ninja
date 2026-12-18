import * as T from 'three';
import type { CharacterView } from '../../core/contract';

// Current sightline and four short-lived snapshots. The live line follows
// camera shake immediately; the old lines leave the wash to dry for 200 ms.
const samples=5, hold=.2, cadence=hold/(samples-1);
export class Sight {
  readonly lines=new Float32Array(samples*8);
  readonly uniform={value:this.lines};
  private elapsed=0;
  private slot=1;

  clear() { this.lines.fill(0);this.elapsed=0;this.slot=1; }

  update(camera:T.PerspectiveCamera,dt:number,actors?:readonly CharacterView[]) {
    let player:CharacterView|undefined;
    if(actors) for(let i=0;i<actors.length;i++) if(actors[i].kind==='player') {player=actors[i];break;}
    const v=this.lines,eye=camera.position;
    if(!player||camera.userData.overview) { if(v[3]) this.clear();return; }
    const dx=player.pos.x-eye.x, dy=player.pos.y+1.17-eye.y,dz=player.pos.z-eye.z;
    const length=Math.sqrt(dx*dx+dy*dy+dz*dz);
    if(length<.1||length>16) { this.clear();return; }
    dt=Math.max(dt,0);
    for(let i=11;i<v.length;i+=8) v[i]=Math.max(0,v[i]-dt/hold);
    this.elapsed+=dt;
    // Keep even a very brief obstruction when a fast turn moves past it
    // between samples. Never refresh an old line using the new camera.
    const jump=(eye.x-v[0])**2+(eye.y-v[1])**2+(eye.z-v[2])**2>.32**2;
    if(this.elapsed>=cadence||jump) {
      if(v[3]&&dt<hold) {
        v.copyWithin(8*this.slot,0,8);
        v[8*this.slot+3]=1-dt/hold;
        if(++this.slot===samples) this.slot=1;
      }
      this.elapsed%=cadence;
    }
    v[0]=eye.x;v[1]=eye.y;v[2]=eye.z;v[3]=1;
    v[4]=dx/length;v[5]=dy/length;v[6]=dz/length;v[7]=length;
  }

  foliage(meshes:readonly T.Mesh[]) {
    for(const mesh of meshes) {
      const m=mesh.material;
      if(m instanceof T.MeshLambertMaterial) {
        m.userData.sight=this.uniform;
        m.defines={...m.defines,INK_SIGHT:1};
      }
    }
  }
}

// The screen-door threshold is identical through *all* layers, so even six
// overlapping leaf cards retain just one faint impression. No alpha sorting,
// additional passes, shadow holes or time-varying noise. Alpha remains the
// outline pressure consumed by InkPost, not blend opacity.
export const sightGLSL=`
  uniform vec4 sight[${samples*2}];
  float sightNib(vec3 point) {
    if(sight[0].w==0.) return 1.;
    vec3 offset=point-sight[0].xyz;
    if(dot(offset,offset)>324.) return 1.;
    float ghost=0.;
    for(int i=0;i<${samples*2};i+=2) {
      vec4 eye=sight[i], axis=sight[i+1];
      vec3 v=point-eye.xyz;
      float d=dot(v,axis.xyz);
      vec3 side=v-d*axis.xyz;
      float t=clamp(d/max(axis.w,.1),0.,1.);
      // A tall, feathered aperture keeps narrow trunks legible across
      // the viewport rather than cutting a round hole through the cane.
      side.y*=.34;
      float radius=.33+.57*t;
      float fade=1.-smoothstep(.32,1.,dot(side,side)/(radius*radius));
      fade*=smoothstep(-.12,.08,d)*smoothstep(-.08,.21,axis.w-d);
      ghost=max(ghost,fade*smoothstep(0.,1.,eye.w));
    }
    if(ghost>0.) {
      vec2 pixel=floor(gl_FragCoord.xy);
      float grain=fract(52.982*fract(dot(pixel,vec2(.06711056,.00583715))));
      if(grain<ghost*.82) discard;
    }
    return 1.-.91*ghost;
  }`;
