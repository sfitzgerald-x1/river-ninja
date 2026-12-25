import * as T from 'three';
import {Rng} from '../../core/math';

// One repeating sheet perpendicular to sunlight. Split each opening into
// a loaded stroke, a ragged edge and a few thin, detached bristles.
function openings(){
  const n=512,data=new Uint8Array(2*n*n),rng=new Rng(781);
  for(let row=0;row<6;row++) for(let i=0;i<12;i++){
    const x=(i+rng.range(-.38,.38))*n/12,y=(row+rng.range(-.39,.39))*n/6;
    const skew=rng.range(-.58,.58),length=rng.range(37,69),width=rng.range(6,14);
    for(let j=-Math.ceil(length);j<=length;j++){
      const f=j/length,span=width*Math.sqrt(Math.max(0,1-f*f));
      const centre=x+j*skew+1.5*Math.sin(j*.18+x)+rng.range(-1,1);
      for(let k=-22;k<=22;k++){
        const index=2*((Math.round(y+j)&511)*n+(Math.round(centre+k)&511));
        const brush=Math.abs(k)+rng.range(-1.6,1.6)+Math.sin(.76*k+y);
        const gap=1-T.MathUtils.smoothstep(brush,span*.34,span+2);
        const hair=Math.abs(k-span-4)<1.4 && Math.abs(f)<.7?.42:0;
        data[index]=Math.max(data[index],Math.round(255*Math.max(gap,hair)));
      }
    }
  }
  for(let i=0;i<420;i++) data[2*rng.int(0,n*n-1)+1]=rng.int(90,255);
  const tex=new T.DataTexture(data,n,n,T.RGFormat);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.magFilter=tex.minFilter=T.LinearFilter;
  tex.needsUpdate=true;
  return tex;
}

type Stem={box:T.Box3;bamboo:boolean};
export function canopy(stems:readonly Stem[],roots:Float32Array|undefined,sun:T.Vector3){
  if(!stems.length && !roots?.length) return;
  const box=new T.Box3(),p=new T.Vector3();
  for(const stem of stems) box.union(stem.box);
  if(roots) for(let i=0;i<roots.length;i+=4) box.expandByPoint(p.fromArray(roots,i));
  box.expandByScalar(26);
  const size=box.getSize(p),scale=Math.min(4,4096/Math.max(size.x,size.z));
  const w=Math.ceil(size.x*scale),h=Math.ceil(size.z*scale);
  const data=new Uint8Array(2*w*h);
  function plant(x:number,z:number,radius:number,reach:number,width:number){
    const cx=(x-box.min.x)*scale,cz=(z-box.min.z)*scale,r=radius*scale;
    for(let j=Math.ceil(cz-r);j<=cz+r;j++) for(let i=Math.ceil(cx-r);i<=cx+r;i++){
      const k=2*(j*w+i),d=((i-cx)**2+(j-cz)**2)/(r*r);
      data[k]=Math.max(data[k],Math.round(255*(1-T.MathUtils.smoothstep(d,.18,1))));
    }
    // Long, tapered shadows from the actual stem footprints.
    for(let t=0;t<reach;t+=.6/scale){
      const a=cx-t*sun.x*scale,b=cz-t*sun.z*scale;
      const rad=Math.max(1.18,width*scale*(1-.4*t/reach));
      for(let j=Math.ceil(b-rad);j<=b+rad;j++) for(let i=Math.ceil(a-rad);i<=a+rad;i++){
        const k=2*(j*w+i)+1;
        const v=1-((i-a)**2+(j-b)**2)/(rad*rad);
        if(v>0) data[k]=Math.max(data[k],Math.round(255*v*(1-(t/reach)**3)));
      }
    }
  }
  for(const {box:{min,max},bamboo} of stems){
    plant((min.x+max.x)/2,(min.z+max.z)/2,bamboo?8:12,
      Math.min(21,Math.max(6,(max.y-min.y)/Math.max(.2,sun.y))),Math.max(.22,(max.x-min.x)*.56));
  }
  if(roots) for(let i=0;i<roots.length;i+=4) plant(roots[i],roots[i+2],3,0,0);
  const floor=new T.DataTexture(data,w,h,T.RGFormat);
  floor.minFilter=floor.magFilter=T.LinearFilter;
  floor.needsUpdate=true;
  const cross=new T.Vector3(sun.z,0,-sun.x).normalize();
  const up=new T.Vector3().crossVectors(sun,cross);
  return {floor,holes:openings(),cross,up,bounds:new T.Vector4(box.min.x,box.min.z,scale/w,scale/h)};
}

export const sunlight=`
  uniform sampler2D crowns,apertures;
  uniform vec4 canopyBox;
  uniform vec3 sunAcross,sunUp;
  uniform mat4 lightToWorld;
  uniform float lightStrength;
  vec2 openingUV(vec3 p){
    return vec2(dot(p,sunAcross),dot(p,sunUp))/44.;
  }
  vec2 standUV(vec3 p){return (p.xz-canopyBox.xy)*canopyBox.zw;}
  // Metres perpendicular to sunlight. Stagger two live cells in every
  // five so neighbouring rows leave stretches of unlit ink between them.
  const float spacing=3.75;
  const vec2 phase=vec2(0.,-.25);
  vec3 sunHole(vec2 point){
    vec2 cell=floor((point-phase)/spacing+.5);
    vec2 key=mod(cell,97.);
    float seed=mod(dot(key,vec2(17.,31.))+key.x*key.y,97.);
    vec3 jitter=fract((seed*seed+seed*vec3(11.,37.,71.))/97.);
    vec2 center=phase+cell*spacing+(jitter.xy-.5)*1.36;
    float radius=mix(.22,.43,jitter.z);
    return vec3(center,mod(dot(cell,vec2(2.,3.)),5.)<2.?radius:0.);
  }
`;

// Permanent openings along the bamboo road, cherry approach and summer
// gate. XYZ is the centre of the illuminated air in world metres, W the
// radius across the sun. Only the composite needs these narrow strokes.
export const groveLight=`
  const vec4 openings[42]=vec4[42](
    vec4(64.72,12.81,-426.76,.19), vec4(63.96,11.86,-425.78,.14),
    vec4(64.43,12.07,-427.10,.13), vec4(61.05,12.03,-425.57,.19),
    vec4(59.82,12.21,-425.59,.21), vec4(60.18,12.80,-426.81,.14),

    vec4(56.35,6.81,-187.33,.14), vec4(55.11,6.58,-186.76,.18),
    vec4(54.15,6.55,-187.70,.13), vec4(52.54,6.72,-187.55,.18),
    vec4(52.09,7.44,-187.22,.15),

    vec4(-27.55,24.17,-11.68,.16), vec4(-28.07,23.40,-11.97,.22),
    vec4(-28.69,23.02,-11.11,.13), vec4(-30.80,23.48,-10.68,.17),
    vec4(-32.35,23.29,-10.63,.20), vec4(-32.04,24.12,-11.51,.14),

    // Three narrower breaks above the bamboo road, fanning toward the verge.
    vec4(64.51,10.98,-425.23,.21), vec4(63.96,11.29,-424.64,.16),
    vec4(63.26,11.67,-424.09,.23),

    // Maple fork and the two breaks beside the spray.
    vec4(51.2,31.7,247.8,.18),vec4(50.3,32.4,244.1,.23),
    vec4(53.4,31.5,242.9,.16),vec4(52.6,32.8,249.2,.24),
    vec4(50.7,31.1,251.3,.15),vec4(54.6,31.9,245.3,.17),
    vec4(60.1,32.6,258.1,.22),vec4(65.4,31.8,260.7,.19),

    // Snowy cane path, then the sparse eastern edge of the graves.
    vec4(18.0,70.6,567.8,.18),vec4(21.6,70.9,569.3,.19),
    vec4(19.8,70.0,568.8,.15),vec4(15.1,70.7,566.5,.22),
    vec4(13.8,69.9,568.3,.17),vec4(16.4,71.4,570.6,.22),
    vec4(107.1,64.6,556.0,.19),vec4(110.6,64.1,554.4,.24),

    // Behind the King's threshold, clear of the open span.
    vec4(14.9,8.2,-144.5,.24),vec4(13.2,7.8,-146.3,.19),
    vec4(12.7,8.6,-143.2,.15),
    // Winter gate and first court.
    vec4(29.4,82.2,793.8,.19),vec4(32.8,81.9,793.6,.23),
    vec4(30.2,82.7,796.5,.14)
  );
  float brushLight(vec3 eye,vec3 ray,float depth,float strength,out float openAir,out float maplePool){
    openAir=0.;
    maplePool=0.;
    // Disjoint culling volumes. Fade the outer shell before switching
    // groups, especially between the cherry approach and the gate.
    int first=distance(eye,openings[0].xyz)<48.?0:
              distance(eye,openings[6].xyz)<28.?6:
              distance(eye,openings[11].xyz)<48.?11:
              distance(eye,openings[20].xyz)<40.?20:
              distance(eye,openings[28].xyz)<38.?28:
              distance(eye,openings[34].xyz)<32.?34:
              distance(eye,openings[36].xyz)<28.?36:
              distance(eye,openings[39].xyz)<32.?39:-1;
    if(first<0 || depth<=1.25) return 0.;
    bool cherry=first==6;
    float reach=cherry || first==36?28.:first==20?40.:first==28?38.:first>=34?32.:48.;
    float fade=1.-smoothstep(reach-8.,reach,distance(eye,openings[first].xyz));
    vec2 v=44.*openingUV(ray);
    float speed=length(v);
    vec2 direction=v/max(speed,.001);
    vec3 sun=cross(sunAcross,sunUp);
    vec3 lateral=sunAcross,vertical=sunUp;
    float forward=dot(ray,sun);
    float best=0.;
    int count=first==0?9:cherry?5:6;
    if(first>=20) count=first==20?8:first==28?6:first==34?2:3;
    for(int i=0;i<count;i++){
      // Morning light crosses the bamboo road from +X, camera left
      // when facing north. Only the last three gaps use this axis.
      if(first==0 && i==6){
        sun=normalize(vec3(.78,.60,.16));
        forward=dot(ray,sun);
        lateral=normalize(cross(vec3(0.,1.,0.),sun));
        vertical=cross(sun,lateral);
        v=vec2(dot(ray,lateral),dot(ray,vertical));
        speed=length(v);
        direction=v/max(speed,.001);
      }
      if(speed<.075) continue;
      vec4 hole=openings[first==0 && i>=6?17+i-6:first+i];
      vec3 offset=hole.xyz-eye;
      vec2 delta=vec2(dot(offset,lateral),dot(offset,vertical));
      float radius=hole.w*mix(1.,1.34,strength);
      if((first==11 || (first==20 && i<6)) && depth<24.){
        // The same opening widens into a pool on the maple litter.
        float gap=length(delta-v*depth);
        maplePool=max(maplePool,fade*(1.-smoothstep(18.,24.,depth))
          *(1.-smoothstep(radius,2.6*radius,gap)));
      }
      float across=dot(delta,vec2(-direction.y,direction.x))/radius;
      if(abs(across)>1.4) continue;
      float t=dot(delta,direction)/speed;
      bool aerial=first==11 || i>=6;
      if(first>=20) aerial=true;
      if(aerial && depth<=t) continue;
      float axial=t*forward-dot(offset,sun);
      // Feather the lower end in world height at the closest ray hit.
      // These gains scale linear emission, before the display transfer.
      float lift=smoothstep(-1.8,0.,eye.y+ray.y*t-hole.y);
      float emission=cherry?mix(.05,.32,lift*lift):mix(.065,.72,smoothstep(-1.25,-.32,eye.y+ray.y*t-hole.y));
      if(first==11) emission*=1.-smoothstep(.35,2.35,abs(axial));
      if(first>=20){
        // Waterfall spray and gate dust catch a shorter, softer cut.
        bool spray=first==20 && i>=6;
        emission*=spray?.58:first==34?.42:first>=36?.54:.96;
        // Begin above the low trunk forks, not partway across the cliff.
        if(spray) emission*=smoothstep(.1,2.5,axial);
        if(first>=34 || spray) emission*=1.-smoothstep(1.,4.5,abs(axial));
      }
      float foreground=cherry?smoothstep(1.4,4.2,t):smoothstep(1.25,2.60,t);
      float envelope=(1.-smoothstep(1.8,7.8,abs(axial)))
        *emission*foreground*(1.-smoothstep(13.,18.,t))
        *smoothstep(.22,.95,length(delta));
      // Fade as the front of the cylinder intersects a rock or trunk.
      float chord=min(.85,radius/speed);
      envelope*=smoothstep(-chord,chord+.12,depth-t);
      if(envelope<=0.) continue;
      float d=abs(across);
      float core=1.-smoothstep(.08,.68,d);
      float rim=1.-smoothstep(.35,1.19,d);
      float fibre=sin(across*19.+.34*sin(axial*4.)+hole.y);
      float split=1.-smoothstep(.025,.125,abs(d-1.16));
      float streak=.54*core+.31*rim+(.09*rim+.13*split)*(.5+.5*fibre);
      float beam=fade*envelope*streak*smoothstep(.075,.19,speed);
      best=max(best,beam);
      // Evaluate clearance per shaft before taking the maximum. A clear
      // distant shaft cannot grant another one passage through a trunk.
      if(aerial){
        float clearance=smoothstep(chord+.5,chord+3.5,depth-t);
        openAir=max(openAir,beam*clearance*smoothstep(7.,11.,depth));
      }
    }
    return best;
  }
`;
