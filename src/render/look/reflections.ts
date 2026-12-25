import * as T from 'three';
import type {Look} from './state';

// Insert after distanceAt so the march uses the same near/far convention
// as InkPost. The source is always the unreflected, pre-HUD pigment pass.
const trace=`
  vec4 reflectedHit(vec3 origin,vec3 dir){
    float front=0.;
    for(int k=0;k<10;k++){
      float t=.17+.19*float(k)+.24*float(k*k);
      vec3 q=origin+dir*t;
      if(q.z>=-planes.x) break;
      vec2 uv=.5-q.xy/(span*q.z);
      vec2 margin=min(uv,1.-uv);
      if(min(margin.x,margin.y)<.003) break;
      float dz=-q.z-distanceAt(uv);
      if(dz<0.){front=t;continue;}
      if(front==0.) break;
      // Refine a crossing, then reject depth jumps and single-pixel hits.
      float back=t;
      for(int j=0;j<4;j++){
        float midT=.5*(front+back);
        q=origin+dir*midT;
        uv=.5-q.xy/(span*q.z);
        if(-q.z<distanceAt(uv)) front=midT; else back=midT;
      }
      q=origin+dir*back;
      uv=.5-q.xy/(span*q.z);
      float hit=distanceAt(uv);
      float error=abs(hit+q.z);
      float tolerance=.11+.009*hit;
      if(error>tolerance || back<.38) break;
      float jump=max(abs(distanceAt(uv+vec2(pixel.x,0.))-hit),
                     abs(distanceAt(uv-vec2(pixel.x,0.))-hit));
      jump=max(jump,abs(distanceAt(uv+vec2(0.,pixel.y))-hit));
      jump=max(jump,abs(distanceAt(uv-vec2(0.,pixel.y))-hit));
      vec4 sampleInk=texelFetch(pigment,ivec2(uv*vec2(textureSize(pigment,0))),0);
      float id=floor(sampleInk.a*255.+.5);
      if((id>=250. && id<=254.) || id==1. || id==53.) break;
      // A hit at water level may be another pool, including a planar pond.
      float rise=(mat3(eyeToWorld)*dir).y*back;
      if(rise<.14) break;
      vec3 c=sampleInk.rgb;
      // Do not echo a scarlet slash or a bright emissive warning.
      if(c.r>1.45*max(c.g,c.b) || max(c.r,max(c.g,c.b))>.91 ||
         (c.g>.46 && max(c.r,c.b)>2.4*min(c.r,c.b))) break;
      margin=min(uv,1.-uv);
      float trust=smoothstep(.008,.085,min(margin.x,margin.y))*(1.-smoothstep(13.,22.,back))
        *(1.-smoothstep(.018,tolerance,error))*(1.-smoothstep(.08,.42+.018*hit,jump));
      return vec4(c,trust*smoothstep(.14,.38,rise));
    }
    return vec4(0.);
  }
`;

const panorama=`
  uniform sampler2D bankViews;
  uniform float gridStep;
  vec4 nearbyView(vec3 p,vec3 dir){
    vec2 node=(p.xz-shoreBounds.xy)/gridStep;
    vec2 f=fract(node);
    vec2 size=vec2(textureSize(bankViews,0));
    vec2 local=vec2(1.5+40.*fract(atan(dir.z,dir.x)/6.2831853),
                    clamp(12.*dir.y/max(.01,length(dir.xz)),.5,11.5));
    vec4 sum=vec4(0.);
    for(int i=0;i<4;i++){
      vec2 offset=vec2(i%2,i/2);
      vec2 w=1.-abs(f-offset);
      vec2 uv=((floor(node)+offset)*vec2(42.,12.)+local)/size;
      sum+=textureLod(bankViews,uv,0.)*w.x*w.y;
    }
    return vec4(sum.rgb/max(.001,sum.a),sum.a);
  }
`;

export function reflectBanks(mat:T.ShaderMaterial,look:Look){
  const bank=look.banks;
  if(!bank) return;
  const u=mat.uniforms;
  u.shoreMap={value:bank.shore};
  u.shoreBounds={value:bank.bounds};
  if(bank.atlas){
    u.bankViews={value:bank.atlas};
    u.gridStep={value:bank.spacing};
  }
  const shader=`
    uniform sampler2D shoreMap;
    uniform vec4 shoreBounds;
    ${bank.atlas?panorama:''}
    ${look.fx.ssr?trace:''}
    // A translucent stroke can also leave one of the marker bytes. Check
    // the reconstructed waterline before interpreting it as opaque ink.
    float atWaterline(float z,bool river){
      vec3 p=(eyeToWorld*vec4(vec3((st-.5)*span,-1.)*z,1.)).xyz;
      vec2 uv=(p.xz-shoreBounds.xy)*shoreBounds.zw;
      if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.)))) return 0.;
      vec4 shore=textureLod(shoreMap,uv,0.);
      float height=dot(shore.rg,vec2(255.,255./256.))/max(.001,shore.a)-64.;
      float rise=abs(p.y-height);
      return shore.b*(1.-smoothstep(.14,river?.46:.72,rise));
    }
    vec3 wetInk(vec3 color,float z,bool river,float stroke,float wet){
      if(z>62. || stroke>.62 || color.g>=.87 || color.g<=.013) return color;
      mat3 rotation=mat3(eyeToWorld);
      vec3 origin=vec3((st-.5)*span,-1.)*z;
      vec3 p=eyeToWorld[3].xyz+rotation*origin;
      vec3 view=normalize(rotation*origin);
      if(view.y>=-.012) return color;
      float glance=1.+view.y;
      if(!river && glance<.42) return color;
      // Bend the reflection across fixed world-space brush marks. Existing
      // river ink supplies the moving breakup, without frame noise.
      vec2 brush=textureLod(paper,p.xz*vec2(.011,.064),0.).rg-.5;
      float ripple=sin(p.z*11.+p.x*1.6+brush.x*3.);
      vec3 n=normalize(vec3(brush.x*.014,1.,.012*brush.y+.012*ripple));
      vec3 dir=reflect(view,n);
      if(dir.y<.01) return color;
      vec4 reflected=${bank.atlas?'nearbyView(p,dir)':'vec4(0.)'};
      ${look.fx.ssr?`
      vec4 hit=reflectedHit(origin,transpose(rotation)*dir);
      reflected.rgb=mix(reflected.rgb,hit.rgb,hit.a);
      reflected.a=mix(reflected.a,1.,hit.a);`:''}
      float light=dot(reflected.rgb,vec3(.27,.6,.13));
      vec3 echo=mix(reflected.rgb,light*vec3(.71,.92,1.08),.68);
      float amount=wet*reflected.a*(1.-smoothstep(32.,62.,z))*(1.-smoothstep(.1,.62,stroke));
      amount*=river?(.24+.42*glance):.29*smoothstep(.42,.91,glance);
      amount*=clamp(.82+.32*brush.y+.14*ripple,.46,1.);
      amount*=smoothstep(.013,.075,color.g)*(1.-smoothstep(.49,.87,color.g));
      // Keep the blue-grey wash in the reflected light. Carry its dye
      // through the dark banks instead of clipping one channel to black.
      if(river){
        vec3 dye=color/max(.025,dot(color,vec3(.27,.6,.13)));
        echo=mix(light*dye,echo,.34);
        echo.b+=.25*max(0.,color.b-color.r);
      }
      vec3 result=mix(color,echo,amount);
      return max(result,vec3(0.));
    }
  `;
  mat.fragmentShader=mat.fragmentShader
    .replace('void main() {',shader+'\nvoid main() {')
    .replace('bool keepPaper=newLook',`
      float damp=0.;
      if(newLook && code>=248. && code<=250.) damp=atWaterline(z,code==250.);
      bool riverHit=damp>.001 && code==250.;
      bool bankHit=damp>.001 && !riverHit;
      if(riverHit || bankHit) mid.a=1.;
      bool keepPaper=newLook`)
    .replace('if(keepPaper) mid.a=', 'if(riverHit || (bankHit && code==248.)) keepPaper=true; else if(keepPaper) mid.a=')
    .replace('vec3 color=mix(base,bleed,wet);',`$&
      if((riverHit || bankHit) && !keepRed && base.r<.74 && base.r<1.42*max(base.g,base.b))
        color=wetInk(color,z,riverHit,stroke,damp);`)
    .replace('if(gorge.z>0. && nib<1.',`
      if(damp>.001 && nib*255.>247.99 && nib*255.<250.01) nib=1.;
      if(gorge.z>0. && nib<1.`);
  return u.eyeToWorld.value as T.Matrix4;
}
