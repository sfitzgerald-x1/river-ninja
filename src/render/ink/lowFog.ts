import * as T from 'three';
import type { Backdrop, River } from '../../core/contract';
import { riverSampleInto } from '../../core/physics';
import type { Heightfield } from '../../core/terrain';

// Opt-in trial. A world owns its atlas, not the post processor (which can
// outlive it). The moving wash borrows the valley's repeating pigment field.
const mode=typeof location !== 'undefined' && new URLSearchParams(location.search).get('fog');
export const lowFogTrial=mode==='low' || mode==='heavy';
export const heavyFog=mode==='heavy';
export const lowFogScenes = new WeakMap<T.Scene, {bed:T.DataTexture; ink:T.Texture; sun:T.Vector3}>();

// Leg one's valley floor, at the native 2 m terrain pitch. Put the mist on
// the water *surface*, not the carved bed. Taper across the banks, the two
// clearings, the lip of the overlook and the climb beyond the toll crossing.
export function fogBed(terrain:Heightfield, river:River) {
  const w=96, h=192, bytes=new Uint8Array(w*h*2);
  const sample={dist:0,halfWidth:0,surfaceY:0,along:0};
  const smooth=T.MathUtils.smoothstep;
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    const x=2*i-80,z=2*j-464, k=2*(j*w+i);
    const ground=terrain.height(x,z);
    // This reach of the river runs east of x=0, from y=.3 to 3.4 m.
    // Skip the far bank and high slopes when tracing the waterline.
    const water=x>0 && ground<6.5 ? riverSampleInto(river,x,z,sample) : null;
    const wet=water ? (1-smooth(water.dist-water.halfWidth,-1,6))*(1-smooth(ground-water.surfaceY,.3,3)) : 0;
    const y=water && wet ? Math.max(ground,water.surfaceY) : ground;
    const glade=smooth(Math.hypot(x-47,z+257),5,23);
    const court=smooth(Math.hypot(x-4,z+134),9,26);
    const land=(.63+.37*smooth(6-y,0,4))*(.48+.52*glade)*(.38+.62*court);
    const basin=smooth(z,-460,-436)*(1-smooth(z,-129,-105))*(1-smooth(y,10.5,14));
    bytes[k]=Math.round(T.MathUtils.clamp((y+1)/16,0,1)*255);
    bytes[k+1]=Math.round(255*basin*T.MathUtils.lerp(land*.78,1,wet));
  }
  const bed=new T.DataTexture(bytes,w,h,T.RGFormat);
  bed.minFilter=bed.magFilter=T.LinearFilter;
  bed.needsUpdate=true;
  return bed;
}

export function attachLowFog(scene:T.Scene, backdrop:Backdrop, terrain:Heightfield, ink:T.Texture, river:River) {
  if(!lowFogTrial) return;
  const sun=new T.Vector3().copy(backdrop.sunDir).normalize();
  lowFogScenes.set(scene,{bed:fogBed(terrain,river),ink,sun});
}

// Integrate in world space up to the existing scene depth, never across
// silhouettes. The lower pool and the higher, ragged wisps drift together.
// Use an explicit mip so depth jumps at thin canes can't change the grain.
export const lowFogGLSL=`
  #ifdef LOW_FOG
    uniform sampler2D fogBed, fogInk;
    uniform vec3 fogSun;
    uniform float fogTime, fogWeight;
    vec3 lowMist(vec3 color, vec3 base, float depth) {
      vec3 eye=eyeToWorld[3].xyz;
      vec3 ray=mat3(eyeToWorld)*vec3((st-.5)*span,-1.);
      float reach=min(depth,72.);
      if(depth<6. || min(eye.y,eye.y+reach*ray.y)>17.) return color;
      float sum=0.;
      for(int i=0;i<7;i++) {
        float t=(float(i)+.5)/7.;
        vec3 p=eye+ray*(reach*t);
        vec2 bed=textureLod(fogBed,(p.xz+vec2(81.,465.))/vec2(192.,384.),0.).rg;
        float h=(p.y+1.-16.*bed.x)/(1.+.26*fogWeight);
        vec2 flow=(p.xz-vec2(.48,.12)*fogTime)*vec2(.009,.021);
        float pool=textureLod(fogInk,flow,3.5).r;
        float low=1.-smoothstep(.16,1.2,h-.8*(pool-.5));
        float wisp=1.-smoothstep(.05,.68,abs(h-1.18-1.63*(pool-.5)));
        sum+=bed.y*(.63*low+.85*wisp)*smoothstep(.27,.71,pool)*smoothstep(-1.4,-.3,h);
      }
      float sun=pow(max(0.,dot(normalize(ray),fogSun)),5.);
      float veil=(.65+.11*fogWeight)*(1.-exp(-(.134+.068*fogWeight)*reach*sum/7.))*smoothstep(7.,21.,depth);
      // Keep the dark ink of nearby silhouettes, the scarf and attack cues.
      float dark=1.-smoothstep(.015,.17,max(max(base.r,base.b),base.g));
      veil*=1.-.66*dark*(1.-smoothstep(27.,43.,depth));
      veil*=1.-.85*smoothstep(.045,.23,base.r-max(base.g,base.b));
      return mix(color,mix(vec3(.52,.61,.66),vec3(.99,.87,.64),sun),veil);
    }
  #endif`;
