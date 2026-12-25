import * as T from 'three';
import type { Look } from './state';
import {groveLight,sunlight} from './canopy';
import {Bloom} from './bloom';
import {reflectBanks} from './reflections';

// Paired obscurance cancels the slope of a plane in reciprocal depth.
// Reject discontinuities beyond the local radius instead of tracing silhouettes.
function pooling(look:Look){
  const count=look.fx.medium?3:5;
  const steps=look.fx.medium?6:10;
  return `
    uniform sampler2D depthMap;
    uniform vec2 planes, span;
    uniform vec3 sunEye;
    varying vec2 st;
    ${look.fx.shafts?`
    ${sunlight}
    uniform highp sampler2DShadow shadeMap;
    uniform mat4 eyeToSun,eyeToGrove;
    uniform sampler2D groveShade;
    uniform float groveRange;
    float beams(float z){
      if(z<3. || z>155.) return .5;
      vec3 ray=vec3((st-.5)*span,-1.);
      vec3 entry=eyeToSun[3].xyz;
      vec3 advance=mat3(eyeToSun)*ray;
      vec3 stemRay=mat3(eyeToGrove)*ray;
      float integral=0.,air=0.,canopy=0.,openings=0.;
      vec3 worldRay=mat3(lightToWorld)*ray;
      vec3 eye=lightToWorld[3].xyz;
      vec2 start=44.*openingUV(eye),travel=44.*openingUV(worldRay);
      float speed=length(travel);
      if(speed<.095) return .5;
      vec2 direction=travel/speed;
      // Through the cane belt a hard core makes the gaps in dark foliage
      // sparkle like chalk. Spread the same opening before it is sampled;
      // keep the authored shafts and the pools on the path independent.
      float cane=smoothstep(205.,234.,-eye.z);
      float best=0.,hit=0.,bristles=0.;
      // March in metres, stopping before the receiver. A smooth distribution
      // follows the ray as the camera turns, without jitter or fixed Z slices.
      float reach=min(25.,z);
      for(int i=0;i<${steps};i++){
        float u=(float(i)+.5)/${steps}.;
        float t=mix(2.,reach,u*(.78+.22*u));
        vec3 q=entry+advance*t;
        float exposure=textureLod(shadeMap,vec3(q.xy,q.z-.0003),0.);
        float border=max(abs(q.x-.5),abs(q.y-.5));
        float weight=(1.-smoothstep(.4,.49,border))*smoothstep(.1,1.6,z-t);
        vec3 stem=eyeToGrove[3].xyz+stemRay*t;
        vec2 edge=min(stem.xy,1.-stem.xy);
        if(groveRange>0. && min(edge.x,edge.y)>0.){
          vec2 mask=textureLod(groveShade,stem.xy,0.).rg;
          float ahead=(mask.r/max(.004,mask.g)-stem.z)*groveRange;
          float block=mask.g*smoothstep(-1.,2.,ahead)*(1.-smoothstep(24.,40.,ahead));
          // Direct sun must reach the air sample. Weight clear intervals
          // more than an evenly shaded ray of the same mean visibility.
          canopy+=weight*smoothstep(.015,.24,block);
          float gap=exposure*(1.-smoothstep(.38,.91,block));
          openings+=weight*gap*gap;
          exposure*=1.-block;
        }else{
          openings+=weight*exposure*exposure;
        }
        integral+=weight*exposure;
        air+=weight;
        // Fixed probes identify nearby cells only. Solve the closest
        // approach analytically, so depth changes never slide a column.
        vec3 hole=sunHole(start+direction*((float(i)+.5)*${look.fx.medium?2.1:1.4}));
        if(hole.z>0.){
          vec2 delta=hole.xy-start;
          float along=clamp(dot(delta,direction)/speed,0.,reach-.1);
          float radius=hole.z*(1.+.105*(lightStrength-3.))*(1.+.58*cane);
          float d=length(delta-travel*along)/radius;
          float ends=smoothstep(2.8,5.8,along)*(1.-smoothstep(16.,24.,along))
            *smoothstep(.1,.95,z-along)*(1.-smoothstep(10.,12.,along*speed));
          float core=1.-smoothstep(.12,.75,d);
          float edge=1.-smoothstep(.42,1.12,d);
          // Avoid a fan spanning the view when the eye crosses a hole.
          float power=ends*smoothstep(1.45,3.1,length(delta))*(.76*core+.24*edge);
          if(power>best){
            best=power;
            hit=along;
            bristles=d;
          }
        }
      }
      float visibility=integral/max(.01,air);
      float haze=smoothstep(3.,20.,reach)*air/${steps}.;
      // Forward scattering is strongest when looking into the sun.
      // Keep the response monotonic as individual blockers cross the ray.
      float towardSun=smoothstep(-.25,.93,dot(normalize(ray),sunEye));
      float shaft=(visibility-.66)*mix(.81,1.58,towardSun);
      float inGrove=smoothstep(.035,.32,canopy/max(.01,air));
      float filtered=openings/max(.01,air);
      float catchLight=smoothstep(.06,.57,filtered);
      shaft=mix(shaft,mix(-.34,.66,catchLight)*mix(.81,1.12,towardSun),inGrove);
      float shade=min(0.,shaft)*haze*.52;
      if(best<=0.) return .5+shade;
      vec3 point=eye+worldRay*hit;
      float trees=textureLod(crowns,standUV(point),0.).r;
      vec3 samplePos=entry+advance*hit;
      float direct=textureLod(shadeMap,vec3(samplePos.xy,samplePos.z-.0003),0.);
      // Modulate only the fringe. The core remains continuous even
      // under a dense crown or a coarse shadow proxy.
      float brush=textureLod(apertures,vec2(bristles*.23,point.y*.035),0.).r;
      float edgeInk=mix(1.,.48+.72*brush,smoothstep(.25,.86,bristles));
      float beam=best*edgeInk*smoothstep(.095,.29,speed)*smoothstep(.01,.48,trees)
        *(.73+.27*direct)*mix(.68,1.,towardSun);
      // The repeating lattice lives in the canopy. Looking down, a column
      // in front of the road would bleach its shadow, with every protected
      // fleck punching a hole in it. Fade on the continuous view ray, not
      // the noisy receiver normal. Ground pools and authored rays are separate.
      float rise=normalize(worldRay).y;
      beam*=smoothstep(-.09,.21,rise)*mix(.54,1.,smoothstep(0.,.21,rise));
      // At the cascade the hillside splits the regular lattice into
      // short chalk marks. Let the feathered spray openings take over.
      beam*=smoothstep(12.,20.,distance(point.xz,vec2(60.,264.)));
      // A negative shade cancelling the dimmer fringe was clipping it
      // into a thin line. Fade the shade before the soft light arrives.
      float wash=mix(shade,.5,clamp(beam,0.,1.));
      float silk=shade*(1.-smoothstep(0.,.09,beam))+.085*beam;
      return .5+mix(wash,silk,cane);
    }`:''}
    float atDepth(vec2 uv){
      float d=texture2D(depthMap,uv).r;
      return planes.x*planes.y/mix(planes.y,planes.x,d);
    }
    float hollow(vec2 offset,float z){
      float a=atDepth(st+offset), b=atDepth(st-offset);
      float curvature=z*(z/a+z/b-2.);
      return smoothstep(.024,.18,curvature)*(1.-smoothstep(.18,.48,max(abs(a-z),abs(b-z))));
    }
    void main(){
      float z=atDepth(st);
      float beam=${look.fx.shafts?'beams(z)':'.5'};
      if(z>44.) {gl_FragColor=vec4(0.,1.,0.,beam);return;}
      float ao=0., contact=0.;
      ${look.fx.ssao?`
      vec2 r=1./(max(z,1.5)*span);
      ao=hollow(r*vec2(.14,0.),z)+hollow(r*vec2(0.,.14),z)
        +hollow(r*vec2(.19,.19),z)+hollow(r*vec2(.19,-.19),z);
      ao*=.25;`:''}
      ${look.fx.contact?`
      vec3 origin=vec3((st-.5)*span,-1.)*z;
      for(int i=1;i<=${count};i++){
        vec3 point=origin+sunEye*(float(i)*${.42/count});
        vec2 uv=.5-point.xy/(point.z*span);
        float gap=-point.z-atDepth(uv);
        float hit=smoothstep(.018,.065,gap)*(1.-smoothstep(.115,.27,gap));
        float border=max(abs(uv.x-.5),abs(uv.y-.5));
        contact=max(contact,hit*(1.-smoothstep(.47,.5,border))*(1.-.42*float(i)/${count}.));
      }`:''}
      float depth=z/48.;
      gl_FragColor=vec4((.84*ao+.7*contact)*(1.-smoothstep(24.,44.,z)),
        floor(depth*255.)/255.,fract(depth*255.),beam);
    }`;
}

const gather=`
  uniform sampler2D poolMap;
  vec2 pooled(vec2 uv,float z){
    vec2 size=vec2(textureSize(poolMap,0));
    vec2 p=uv*size-.5;
    vec2 f=fract(p);
    vec3 sum=vec3(0.);
    vec2 air=vec2(0.);
    for(int i=0;i<4;i++){
      vec2 o=vec2(i%2,i/2);
      vec4 tap=texture2D(poolMap,(floor(p)+o+.5)/size);
      vec2 w=1.-abs(f-o);
      float behind=48.*(tap.g+tap.b/255.)-min(z,48.);
      float dz=abs(behind);
      // Air in front of a nearer tap is also in front of this surface.
      // Allow smooth depth slopes without leaking behind silhouettes.
      air+=vec2(tap.a-.5,1.)*w.x*w.y*(1.-smoothstep(.12,.34+.025*z,behind));
      sum+=vec3(tap.r,tap.a-.5,1.)*w.x*w.y*(1.-smoothstep(.025,.085+.007*z,dz));
    }
    float beam=mix(sum.y/max(.18,sum.z),air.x/max(.12,air.y),1.-smoothstep(.1,.62,sum.z));
    return vec2(sum.x/max(.18,sum.z),beam);
  }`;

const grade=`
  uniform highp sampler3D film;
  uniform vec3 season;
  uniform float grave;
  vec3 graded(vec3 c){
    vec3 uv=(sqrt(clamp(c,0.,1.))*31.+.5)/vec3(32.,32.,128.);
    vec3 a=texture(film,uv+vec3(0.,0.,season.x*.25)).rgb;
    vec3 b=texture(film,uv+vec3(0.,0.,season.y*.25)).rgb;
    vec3 v=mix(a,b,season.z);
    // Take exposure alone from the seasonal film. Its per-channel
    // shoulders would otherwise turn neutral paper yellow.
    vec3 weights=vec3(.28,.59,.13);
    float l=dot(c,weights);
    float exposure=clamp(dot(v*v,weights)/max(.001,l),.92,1.06);
    float peak=max(c.r,max(c.g,c.b));
    float spread=peak-min(c.r,min(c.g,c.b));
    float accent=smoothstep(.065,.28,spread/max(.06,peak));
    float shade=(1.-smoothstep(.055,.39,l))*(1.-accent);
    vec3 tone=mix(vec3(1.),vec3(.96,.97,1.04),shade*(.65+.35*grave));
    // Expand existing colour around its luminance with room at both
    // ends of the range. Keep the paper and the deepest ink untouched.
    float room=max(0.,min(1.-peak,peak-spread));
    float lift=min(.16*accent,room/max(.001,spread));
    vec3 dye=c+(c-l)*lift;
    tone.b+=.009*(1.-accent)*smoothstep(.28,.6,l);
    return dye*tone*mix(exposure,1.,max(accent,smoothstep(.63,.94,peak)));
  }
  float protectSignal(vec3 c){
    return smoothstep(.12,.4,max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b)));
  }`;

export class LookPost {
  readonly bloom?:Bloom;
  private bankFrame?:T.Matrix4;
  extra?:{scene:T.Mesh<T.PlaneGeometry,T.ShaderMaterial>;target:T.WebGLRenderTarget};
  private direction=new T.Vector3();
  constructor(private look:Look,quad:T.Mesh<T.PlaneGeometry,T.ShaderMaterial>){
    const material=quad.material,u=material.uniforms;
    u.newLook=look.enabled;
    if(look.fx.shafts){
      u.daylight=look.daylight.weights;
      material.fragmentShader='uniform vec4 daylight;\n'+material.fragmentShader;
    }
    material.fragmentShader='uniform bool newLook;\n'+material.fragmentShader.replace('vec3 base=mid.rgb;',`
      vec3 base=mid.rgb;
      // Decode only the centre tap. Filtered neighbour alpha still carries
      // the original outline weight, including across the waterline.
      float code=floor(mid.a*255.+.5);
      bool keepPaper=newLook && (code==1. || code==254. || (code==53. && base.b>=base.r));
      if(keepPaper) mid.a=code==254.?1.:code==53.?.21:0.;
      if(newLook && code==252.) {mid.a=1.;keepPaper=true;}
      if(newLook && code==251.) {mid.a=1.;keepPaper=true;}
      // Preserve the original ink path for scarlet cloth and warnings,
      // including dark folds where absolute chroma alone is small.
      bool keepRed=base.r>.012 && base.r>3.*max(base.g,base.b);`)
      .replace('vec3 color=mix(base,bleed,wet);',`
        // Only subtract the pale component carried in from behind a red
        // jacket. Leave the red channel, inner folds and brush width intact.
        if(newLook && code==253. && keepRed){
          float behind=max(max(l,r),max(t,b))-z;
          vec2 carry=max(bleed.gb-base.gb,vec2(0.));
          float pale=min(carry.x,carry.y);
          bleed.gb-=vec2(.32*pale*smoothstep(.025,.16,behind));
        }
        vec3 color=mix(base,bleed,wet);`)
      .replace('if(gorge.z>0. && nib<1.',`
        if(newLook && abs(nib*255.-253.)<.01) nib=1.;
        if(newLook && abs(nib*255.-252.)<.01) nib=1.;
        if(newLook && abs(nib*255.-251.)<.01) nib=1.;
        if(gorge.z>0. && nib<1.`);
    if(look.fx.ssao||look.fx.contact||look.fx.shafts){
      const target=new T.WebGLRenderTarget(1,1,{depthBuffer:false,minFilter:T.NearestFilter,magFilter:T.NearestFilter});
      const scene=new T.Mesh(quad.geometry,new T.ShaderMaterial({
        vertexShader:material.vertexShader,fragmentShader:pooling(look),depthTest:false,depthWrite:false,
        uniforms:{depthMap:u.depthMap,planes:u.planes,span:u.span,sunEye:{value:this.direction}},
      }));
      if(look.fx.shafts){
        const shared={crowns:{value:null},apertures:{value:null},canopyBox:{value:new T.Vector4()},
          sunAcross:{value:new T.Vector3()},sunUp:{value:new T.Vector3()},lightToWorld:{value:new T.Matrix4()},
          lightStrength:look.strength};
        Object.assign(u,shared);
        Object.assign(scene.material.uniforms,shared,{shadeMap:{value:null},eyeToSun:{value:new T.Matrix4()},
          groveShade:{value:null},eyeToGrove:{value:new T.Matrix4()},groveRange:{value:0}});
        u.canopyMood={value:look.mood};
        material.fragmentShader=sunlight+groveLight+'uniform vec3 canopyMood;\n'+material.fragmentShader;
      }
      scene.frustumCulled=false;
      this.extra={scene,target};
      u.poolMap={value:target.texture};
      material.fragmentShader=gather+material.fragmentShader.replace('line*=nib;',`
        line*=nib;
        if(newLook && !keepPaper && !keepRed){
        ${look.fx.shafts?`
          vec3 beforeLight=color;
          // A warning core can share the path depth behind the sprite.
          float flare=smoothstep(.58,.88,base.r)*smoothstep(.22,.51,min(base.g,base.b));`:''}
        float chroma=max(base.r,max(base.g,base.b))-min(base.r,min(base.g,base.b));
        float accept=(1.-smoothstep(.12,.49,chroma/max(.065,max(base.r,max(base.g,base.b)))))*smoothstep(.004,.048,base.g)*(1.-smoothstep(.1,.55,stroke));
        vec2 density=pooled(st,z);
        color*=1.-vec3(.46,.43,.38)*accept*density.x;
        ${look.fx.contact?'color*=1.-.24*accept*density.x;':''}
        ${look.fx.shafts?`
          float peak=max(base.r,max(base.g,base.b));
          vec3 eye=lightToWorld[3].xyz;
          vec3 ray=mat3(lightToWorld)*vec3((st-.5)*span,-1.);
          float cherry=1.-smoothstep(37.,48.,distance(eye,openings[6].xyz));
          // The King's crossing is open to the sky. Keep canopy projection
          // on the banks and let the flanking walls cut the light instead.
          float crossing=1.-smoothstep(9.,17.,distance(eye,vec3(23.,8.,-146.)));
          // Keep the distant stone courses clear behind the pink sprays.
          float wall=cherry*smoothstep(11.,19.,z)*smoothstep(-2.,0.,ray.y*z)
            *(1.-smoothstep(.14,.35,chroma/max(.025,peak)));
          float lightColumn=density.y*accept*.22*(1.-smoothstep(50.,155.,z))*(1.-smoothstep(.75,1.,z/planes.y));
          if(lightColumn>0.) lightColumn*=(1.-.96*wall)*(1.-crossing);
          color*=1.+.92*min(0.,lightColumn);
          color*=1.+1.38*max(0.,lightColumn)*(1.-smoothstep(.38,.84,peak));
          vec3 pos=eye+ray*z;
          vec2 canopy=textureLod(crowns,standUV(pos),0.).rg;
          float strength=(lightStrength-3.)*.5;
          float quiet=1.-smoothstep(.15,.44,chroma);
          float clearInk=(1.-.46*smoothstep(.16,.83,stroke))*quiet;
          float winter=canopyMood.y==3.?canopyMood.z:0.;
          vec3 paper=mix(vec3(1.,1.,.995),vec3(.84,.94,1.),winter);
          float rangeFade=1.-smoothstep(28.,53.,z);
          // Receiver lighting, without projecting through a cliff or
          // brightening distant sky. A depth slope masks rising surfaces.
          vec2 slope=vec2(abs(r-z)<abs(z-l)?r-z:z-l,abs(t-z)<abs(z-b)?t-z:z-b);
          vec2 tilt=slope/max(width,vec2(.00001));
          vec3 face=normalize(cross(lightToWorld[0].xyz+ray*tilt.x,lightToWorld[1].xyz+ray*tilt.y));
          float ground=smoothstep(.44,.84,face.y)*smoothstep(.006,.07,peak);
          float receiver=canopy.r*ground*rangeFade*(1.-winter);
          float gate=crossing*(1.-smoothstep(7.,13.,distance(pos,vec3(20.,6.,-145.))));
          receiver*=1.-gate;
          receiver*=1.-smoothstep(.68,.9,chroma/max(.01,peak));
          float gapSun=textureLod(apertures,openingUV(pos),0.).r;
          vec2 plane=44.*openingUV(pos);
          vec3 hole=sunHole(plane);
          float footprint=1.-smoothstep(hole.z,hole.z+.34,length(plane-hole.xy));
          float openAir,maplePool;
          float brush=brushLight(eye,ray,z,strength,openAir,maplePool);
          float pool=max(max(maplePool,smoothstep(.16,.71,gapSun)),step(.1,hole.z)*footprint)*(1.-canopy.g);
          float shade=(1.-pool)*receiver;
          color*=mix(vec3(1.),mix(vec3(.41,.49,.59),vec3(.19,.25,.35),strength),shade);
          color*=1.-.69*canopy.g*receiver;
          // Scale all pigment channels together and stop before clipping.
          float headroom=max(0.,.94/max(.01,max(color.r,max(color.g,color.b)))-1.);
          color*=1.+pool*receiver*min(headroom,mix(.48,.82,strength));
          // The exposed strip runs between the two gate cheeks.
          if(gate>0.){
            float cut=1.-smoothstep(1.15,1.52,abs(pos.z+145.+.18*(pos.x-20.)));
            float deck=gate*ground*smoothstep(4.7,5.9,pos.y)*(1.-smoothstep(6.4,7.,pos.y));
            color*=mix(vec3(1.),mix(vec3(.52,.61,.75),vec3(1.),cut),deck*mix(.68,1.,strength));
          }
          // Scattering adds light to dark backdrops. Retain the outline
          // and reject the near silhouette, held warnings and snow.
          // Neutral .5 rounds up to byte 128 in the half-size target.
          float sunAir=max(0.,density.y-.002)*smoothstep(3.,8.,z)*(1.-smoothstep(70.,155.,z));
          float column=sunAir*(1.-.64*daylight.y)*clearInk*(1.-smoothstep(.48,.94,peak))*(1.-crossing);
          // Even dark moss and petals can be strongly coloured relative
          // to their peak. Keep the composed light off those pigments.
          float pigmentGuard=smoothstep(.12,.42,chroma/max(.025,peak));
          float inkMask=quiet*(1.-mix(.42,.94,cherry)*pigmentGuard)*(1.-.23*stroke)
            *(1.-smoothstep(.48,.95,peak));
          brush*=inkMask;
          column=max(column,brush*mix(.39,.46,strength));
          paper=mix(paper,vec3(1.,.955,.84),smoothstep(.01,.22,brush)*(1.-winter));
          // Two fixed depths per cell. Fade the nearest motes before
          // moving to the next sheet so they stay put during a run.
          float nearZ=mod(-eye.z*sign(ray.z),6.);
          float mote=0.;
          for(int i=0;i<2;i++){
            float d=(nearZ+6.*float(i))/max(.001,abs(ray.z));
            vec3 speck=eye+ray*d;
            float focus=smoothstep(1.,4.,d)*(1.-smoothstep(7.,12.,d))*smoothstep(0.,1.,z-d);
            mote+=textureLod(apertures,speck.xy*.19+speck.z*.27,0.).g*focus;
          }
          float dust=smoothstep(.08,.42,mote)*smoothstep(.025,.19,column);
          float scatter=clamp(column*mix(1.72,2.35,strength)+dust*.48,0.,.96);
          // Limit all three sources together, including dust and the
          // half-size lattice. A bright bleed tap must not lift a black
          // seam. Red lacquer also protects the dark cuts through it.
          float value=dot(base,vec3(.28,.59,.13));
          float lacquer=smoothstep(.014,.085,bleed.r-1.65*max(bleed.g,bleed.b));
          float saturated=smoothstep(.55,.86,chroma/max(.01,peak));
          float transmission=(1.-.98*max(lacquer,saturated))*smoothstep(.004,.035,value);
          float allowance=value*mix(.42,3.6,smoothstep(5.,16.,z));
          float airLight=min(scatter,allowance)*transmission*(1.-.96*wall);
          // Air in front of distant foliage catches light independently
          // of the pigment behind it. Keep the surface response intact.
          if(openAir>0.){
            float shaft=openAir*inkMask*(1.-max(lacquer,saturated));
            float leaf=smoothstep(.005,.045,base.g-max(base.r,base.b));
            float glint=smoothstep(.045,.38,mote)*(.32+.21*leaf);
            float airborne=shaft*mix(.45,.72,strength)+glint*smoothstep(.04,.25,shaft);
            airLight=max(airLight,min(.72,airborne));
          }
          // Dust on lit flagstones carries amber along the low shafts.
          // Reject shadow, ink contours, luminous white cores and chromatic VFX.
          float rake=daylight.z*ground*rangeFade*(1.-line)*(1.-saturated)*(1.-flare);
          rake*=smoothstep(.076,.28,value)*quiet;
          color*=1.+vec3(.8,.147,-.56)*rake;
          paper=mix(paper,vec3(1.,.69,.295),daylight.z);
          // Close dark bark must read through the maple shafts. Preserve
          // the warm dye in the scattered light instead of adding grey.
          float grove=1.-smoothstep(18.,34.,distance(eye,openings[20].xyz));
          float bark=grove*(1.-smoothstep(13.,21.,z))*(1.-smoothstep(.05,.19,value));
          vec3 stain=clamp(color/max(.015,value),0.,1.5);
          color+=max(vec3(0.),paper-color)*airLight*mix(vec3(1.),.22*stain,bark);
          if(daylight.x>0.){
            float spr=daylight.x;
            float safe=spr*smoothstep(.004,.047,base.g)*(1.-smoothstep(.4,.84,peak))*(1.-smoothstep(.12,.31,max(base.r-base.g,base.b-base.g)));
            float hills=smoothstep(11.,48.,z)*(1.-smoothstep(65.,101.,z));
            float flute=eye.x*.82+eye.z*.42+.74*eye.y;
            float wave=ray.x*.82+ray.z*.42+.74*ray.y;
            float reeds=.5+.5*sin(flute+wave*12.+.18*sin(stormTime*1.9));
            vec2 slit=vec2(reeds,sin(flute*2.+wave*24.+.4));
            float lightGate=smoothstep(.63,1.,slit.x)*(.7+.3*slit.y)*smoothstep(5.,17.,z)*(.26+.74*smoothstep(-.14,.18,ray.y));
              color+=safe*(vec3(.233,.175,.018)*lightGate+vec3(.077,.079,.009)*hills);
              color=mix(color,color*vec3(1.13,1.01,.81),spr*smoothstep(100.,160.,z));
          }
          color=mix(color,beforeLight,flare);
          if(daylight.x>0.) {
            // Mountains, not the dome, occupy most of the low sky behind the maze.
            float horizon=smoothstep(96.,215.,z)*(1.-smoothstep(.86,1.,z/planes.y));
            vec3 hazeTint=mix(vec3(1.04,.55,.315),vec3(.41,.65,.91),smoothstep(.24,.68,normalize(ray).y));
            float veil=daylight.x*horizon*smoothstep(.11,.65,value)*(1.-line);
            color=mix(color,hazeTint*(.38+.71*color),veil*.72);
          }
          // Carry the new sky into the paper of the distant hills, not
          // through the canopy, signals or paper cutouts of the near pass.
          if(daylight.y+daylight.z>0. && z>62.) {
            float h=normalize(ray).y;
            float veil=smoothstep(62.,145.,z)*(1.-smoothstep(.86,1.,z/planes.y));
            veil*=smoothstep(.06,.55,value)*(1.-line)*(1.-saturated);
            vec3 blue=mix(vec3(.52,.77,.94),vec3(.095,.44,.88),smoothstep(.05,.57,h));
            vec3 gold=mix(vec3(1.,.631,.278),vec3(.94,.297,.108),smoothstep(.07,.46,h));
            gold=mix(gold,vec3(.71,.265,.248),smoothstep(.34,.64,h));
            color+=veil*.88*(daylight.y*(blue*(.32+.77*color)-color)+daylight.z*(gold*(.39+.74*color)-color));
          }`:''}\n        }`);
    }
    if(look.fx.fog){
      u.eyeHeight={value:new T.Vector3()};
      material.fragmentShader='uniform vec3 eyeHeight;\n'+material.fragmentShader.replace('color=mix(color,vec3(.93,.91,.86),haze*(.19+grain*.9));',`
        if(!newLook || keepPaper || keepRed){
          color=mix(color,vec3(.93,.91,.86),haze*(.19+grain*.9));
        }else{
        // Integrate a low bank of mist along the view ray. Three broad
        // altitude samples keep the near ridge distinct from the far peaks.
        float dy=dot(vec3((st-.5)*span,-1.),eyeHeight)*min(z,170.);
        float bank=dot(exp(-abs(vec3(2.)+dy*vec3(.16,.5,.84))*.095),vec3(.333));
        float air=(1.-exp(-max(z-9.,0.)*(.004+.012*bank)))*(1.-smoothstep(.82,1.,z/planes.y));
        float signal=max(base.r,max(base.g,base.b))-min(base.r,min(base.g,base.b));
        vec3 mist=mix(vec3(.39,.44,.54),vec3(.875,.89,.92),smoothstep(-8.,13.,dy));
        ${look.fx.shafts?`mist=mix(mist,mix(vec3(.50,.48,.31),vec3(1.,.64,.41),smoothstep(-8.,13.,dy)),daylight.x);`:''}
        ${look.fx.shafts?`mist+=(vec3(.35,.696,1.)-mist)*daylight.y+(vec3(.975,.478,.228)-mist)*daylight.z;`:''}
        float neutral=1.-smoothstep(.085,.39,signal/max(.055,max(base.r,max(base.g,base.b))));
        color=mix(color,mist,air*.48*smoothstep(22.,62.,z)*neutral*(1.-line));
        float depthWash=smoothstep(26.,76.,z)*(1.-smoothstep(.7,.94,z/planes.y));
        color=mix(color,${look.fx.shafts?'mix(vec3(.59,.72,.86),vec3(.986,.59,.35),daylight.x)':'vec3(.59,.72,.86)'},depthWash*neutral*(1.-line)*.34);
        color*=1.-.19*(1.-smoothstep(2.,11.,z))*neutral*smoothstep(.025,.15,base.g);\n        }`);
      this.height=u.eyeHeight.value;
    }
    if(look.fx.sss){
      // Mark the upper thread only. Add light after neighbour bleed, so a
      // bright edge cannot tint the red wash or feed into the black outline.
      material.fragmentShader=material.fragmentShader.replace('float code=floor(mid.a*255.+.5);',`$&
        float hem=(newLook && code>=240. && code<=243. && z<10. && base.r>.08 && base.r>7.*max(base.g,base.b))?(244.-code)*.25:0.;
        if(hem>0.) {
          mid.a=1.;
          hem*=smoothstep(.012,.08,max(max(l,r),max(b,t))-z);
        }`)
        .replace('float nib=z<=front',`// Only repair a filtered tap that contains the marked thread.
          // The four neighbouring pigment taps are along one axis each.
          if(newLook && front<z && front<10.) {
            vec4 tap=front==l?left:front==r?right:front==b?down:up;
            if(tap.a<.99999 && tap.r>.04 && tap.r>4.*max(tap.g,tap.b)) {
              vec2 dir=front==l? -x :front==r? x :front==b? -y :y;
              vec2 a=dir/pixel;
              vec4 lo=texture2D(pigment,st+floor(a)*pixel);
              vec4 hi=texture2D(pigment,st+ceil(a)*pixel);
              vec2 codes=floor(vec2(lo.a,hi.a)*255.+.5);
              if(codes.x>=240. && codes.x<=243. && lo.r>7.*max(lo.g,lo.b)) lo.a=1.;
              if(codes.y>=240. && codes.y<=243. && hi.r>7.*max(hi.g,hi.b)) hi.a=1.;
              float repaired=mix(lo.a,hi.a,fract(a.x+a.y));
              if(front==l) left.a=repaired; else if(front==r) right.a=repaired;
              else if(front==b) down.a=repaired; else up.a=repaired;
            }
          }
          $&`)
        .replace('color*=pressureFade*pressureFade;',`$&
          // Stay below the dye, on the black border of the hem.
          color+=vec3(.95,.18,.041)*hem*pressureFade*(1.-smoothstep(.055,.09,color.r));`);
    }
    if(look.lut){
      u.grave=look.grave;
      u.film={value:look.lut};u.season={value:look.mood};
      material.fragmentShader=grade+material.fragmentShader.replace('color=mix(color,vec3(.001',`
        if(newLook && !keepPaper && !keepRed) color=mix(graded(color),color,protectSignal(base));
        color=mix(color,vec3(.001`);
    }
    this.bankFrame=reflectBanks(material,look);
    if(look.emitters) this.bloom=new Bloom(look,quad);
  }
  resize(w:number,h:number){
    this.bloom?.resize(w,h);
    this.extra?.target.setSize(Math.ceil(w/2),Math.ceil(h/2));
  }
  private height?:T.Vector3;
  track(camera:T.PerspectiveCamera){this.look.track(camera.position);}
  render(renderer:T.WebGLRenderer,camera:T.PerspectiveCamera,ortho:T.Camera){
    if(!this.look.enabled.value) return;
    this.bankFrame?.copy(camera.matrixWorld);
    const m=camera.matrixWorld.elements;
    this.height?.set(m[1],m[5],m[9]);
    this.bloom?.render(renderer,camera,ortho);
    if(!this.extra) return;
    const shadow=this.look.light?.shadow;
    if(this.look.fx.shafts && shadow?.map){
      const u=this.extra.scene.material.uniforms;
      u.shadeMap.value=shadow.map.depthTexture;
      u.eyeToSun.value.multiplyMatrices(shadow.matrix,camera.matrixWorld);
      u.lightToWorld.value.copy(camera.matrixWorld);
      const canopy=this.look.canopy;
      if(canopy){
        u.crowns.value=canopy.floor;
        u.apertures.value=canopy.holes;
        u.canopyBox.value=canopy.bounds;
        u.sunAcross.value=canopy.cross;
        // The sun climbs in the same vertical plane. Tilt the whole shaft
        // field around the fixed lateral axis, including the ground pools.
        if(this.look.daylight.weights.value.y+this.look.daylight.weights.value.z>0)
          u.sunUp.value.crossVectors(this.look.skyKey,canopy.cross);
        else u.sunUp.value.copy(canopy.up);
      }
      const grove=this.look.grove;
      u.groveRange.value=0;
      if(grove && grove.bounds.containsPoint(camera.position)){
        u.groveShade.value=grove.texture;
        u.groveRange.value=grove.range;
        u.eyeToGrove.value.multiplyMatrices(grove.projection,camera.matrixWorld);
      }
    }
    this.direction.copy(this.look.fx.shafts?this.look.skyKey:this.look.sun).transformDirection(camera.matrixWorldInverse);
    renderer.setRenderTarget(this.extra.target);
    renderer.render(this.extra.scene,ortho);
  }
  dispose(){
    this.bloom?.dispose();
    this.extra?.target.dispose();
    this.extra?.scene.material.dispose();
    this.look.dispose();
  }
}
