import { ShaderMaterial, type IUniform } from 'three';
import {withNib} from '../ink/nib';
import {look} from './state';

// Attach to existing programs. Surface IDs travel with pigment in the welded
// batch, so changing from wall to slate never changes the program key.
type Shader={uniforms:Record<string,IUniform>;fragmentShader:string;vertexShader:string};
export function lightWash(shader:Shader,kind:'world'|'forest'|'cast'|'canes'|'gate',bark=false){
  if(!look) return;
  const thin=look.fx.sss && kind==='forest' && !bark;
  if(kind==='world' && look.banks && shader instanceof ShaderMaterial){
    // Only the pigment pass may carry a receiver ID. Leave broken nibs,
    // road paint, snow and all other render targets alone.
    const snow=shader.defines.FROST;
    if(!shader.uniforms.inkPass) withNib(shader);
    shader.uniforms.bankPass=look.enabled;
    shader.uniforms.bankShore={value:look.banks.shore};
    shader.uniforms.bankBounds={value:look.banks.bounds};
    shader.fragmentShader=`
      uniform bool bankPass;
      uniform sampler2D bankShore;
      uniform vec4 bankBounds;
      bool onBank(vec3 point){
        vec4 edge=textureLod(bankShore,(point.xz-bankBounds.xy)*bankBounds.zw,0.);
        float y=dot(edge.rg,vec2(255.,255./256.))/max(.001,edge.a)-64.;
        return edge.b>.001 && abs(point.y-y)<.72;
      }
      ${!snow?`
      #if !defined(GORGE) && !defined(CANE_FLOOR)
        uniform bool inkPass;
      #endif`:''}
    `+shader.fragmentShader.replace('#include <fog_fragment>',`
      if(bankPass && inkPass && gl_FragColor.a==1. && N.y>.79){
        #ifdef TERRAIN
          #ifdef WALKING_PATHS
            if(max(track.r,track.g)<.08)
          #endif
          if((surfaceMix.b>.5 || dot(surfaceMix.rgb,vec3(1.))<.5) && onBank(p)) gl_FragColor.a=249./255.;
        #else
          if((finish<-.5 || (finish>8.5 && finish<13.5)) && onBank(p)) gl_FragColor.a=249./255.;
          ${look.sky||look.maps||look.field?'if(masonry && onBank(p)) gl_FragColor.a=248./255.;':
            'if(abs(finish)<.5 && distance(tint,vec3(.243,.278,.329))<.009 && onBank(p)) gl_FragColor.a=249./255.;'}
        #endif
      }
      #include <fog_fragment>`);
  }
  if(kind==='cast'){
    // Keep shafts off opaque costumes. Rival red retains its own edge code.
    // The separate scarf and warning materials never receive this tag.
    if(shader instanceof ShaderMaterial){
      withNib(shader);
      shader.fragmentShader='uniform bool inkPass;\n'+shader.fragmentShader.replace(
        /(gl_FragColor.a = 1\. - \.87 \* ghost;\s*#endif)/,`$1
        if(newLook && inkPass && ghost==0.) gl_FragColor.a=252./255.;
        #ifdef RIVAL
          if(newLook && inkPass && ghost==0. && charge==0. && impact==0. &&
             pigment.r>3.*max(pigment.g,pigment.b)) gl_FragColor.a=253./255.;
        #endif`);
    }
    // HEARTH is enabled after construction on some coats. Preserve the
    // original expression for Today even in a post-only preview.
    shader.uniforms.newLook=look.enabled;
    shader.fragmentShader=shader.fragmentShader.replace('pigment+=vec3(.57,.253,.063)*warmth;', 'if(!newLook) $&');
    if(!look.sky && !(look.fx.lights && look.field)){
      shader.fragmentShader='uniform bool newLook;\n'+shader.fragmentShader;
      return;
    }
  }
  const timed=look.fx.palette && (kind==='world'||kind==='forest');
  if(!(look.sky||look.maps||look.field||thin||timed)) return;
  const sky=kind!=='cast' && look.sky, maps=kind!=='cast' && kind!=='canes' && (kind!=='forest'||bark) && look.maps;
  if(!sky && kind==='canes' && !look.fx.lights) return;
  const field=look.field && (kind==='world'||look.fx.lights);
  const u=shader.uniforms;
  if(field) Object.assign(u,{localField:{value:look.field},fieldBox:{value:look.bounds},soles:{value:look.feet}});
  if(sky) Object.assign(u,{skyWash:{value:sky},season:{value:look.mood}});
  if(maps) u.substrate={value:maps};
  u.newLook=look.enabled;
  if(timed) u.skyHours=look.daylight.weights;
  u.washSun={value:look.sun};
  if(look.sky) u.lightStrength=look.strength;
  const header=`
    uniform bool newLook;
    uniform vec3 washSun;
    ${timed?'uniform vec4 skyHours;':''}
    ${thin?`
    float throughWash(vec3 face,vec3 eye,float thickness){
      float incidence=dot(-face,washSun);
      float forward=smoothstep(-.28,.91,dot(-eye,washSun));
      float travel=thickness/max(.26,abs(incidence));
      return smoothstep(-.21,.72,incidence)*(.13+.87*forward)*exp2(-2.4*travel);
    }`:''}
    ${look.sky?`
    uniform float lightStrength;
    float sunRim(vec3 face,vec3 eye){
      float lip=1.-smoothstep(${kind==='cast'?'.02,.21':'.012,.125'},abs(dot(face,eye)));
      return lightStrength*lip*smoothstep(.08,.76,dot(-eye,washSun))
        *smoothstep(-.19,.23,dot(face,washSun));
    }`:''}
    ${field?`
    uniform sampler2D localField;
    uniform vec4 fieldBox,soles[4];
    vec4 fieldAt(vec3 p){return texture(localField,(p.xz-fieldBox.xy)*fieldBox.zw);}
    vec2 lampSlope(vec3 p){
      vec2 uv=(p.xz-fieldBox.xy)*fieldBox.zw;
      return vec2(textureLodOffset(localField,uv,0.,ivec2(1,0)).b-
                      textureLodOffset(localField,uv,0.,ivec2(-1,0)).b,
                      textureLodOffset(localField,uv,0.,ivec2(0,1)).b-
                      textureLodOffset(localField,uv,0.,ivec2(0,-1)).b);
    }
    vec3 hearthGain(vec3 p,vec3 n,vec4 f){
      if(f.b<.003) return vec3(0.);
      // Positive below the flame. Block upward-facing caps above the
      // emitter, retain the underside and a softer trace on vertical posts.
      float dy=127.5*f.a-10.-p.y;
      if(dy<0. && n.y>.2) return vec3(0.);
      float visible=smoothstep(-.14,.3,dy*n.y);
      float vertical=1.-smoothstep(.08,.72,abs(n.y));
      float spill=visible;
      if(vertical>0.){
        // Flux increases toward the lamp. Its gradient separates the
        // lit and unlit sides without a per-lamp draw or another atlas.
        vec2 slope=lampSlope(p);
        float facing=smoothstep(-.028,.04,dot(slope,n.xz));
        spill=mix(visible,facing*(.25+.3*smoothstep(.84,1.,f.b)),vertical);
      }
      float reach=1.-smoothstep(1.,3.7,abs(dy));
      return vec3(1.55,.53,.095)*f.b*reach*spill;
    }`:''}
    ${sky?`
    uniform highp sampler2DArray skyWash;
    uniform vec3 season;
    vec3 skyLoad(vec3 d,float layer){
      // Broad hemisphere bounce from the prefiltered meridian.
      vec2 uv=vec2(.52+.23*d.z,.5-.45*d.y);
      return mix(texture(skyWash,vec3(uv,3.*season.x+layer)).rgb,
                 texture(skyWash,vec3(uv,3.*season.y+layer)).rgb,season.z);
    }`:''}
    ${maps?`
    uniform highp sampler2DArray substrate;
    vec4 relief(vec3 p,vec3 n,float id,out vec3 tilt){
      vec3 w=n*n; w*=w; w/=dot(w,vec3(1.));
      vec3 q=p*(id==7.?.62:.32);
      vec4 x=texture(substrate,vec3(q.zy,id));
      vec4 y=texture(substrate,vec3(q.xz,id));
      vec4 z=texture(substrate,vec3(q.xy,id));
      tilt=w.x*vec3(0.,x.g-.5,x.r-.5)+w.y*vec3(y.r-.5,0.,y.g-.5)+w.z*vec3(z.r-.5,z.g-.5,0.);
      return w.x*x+w.y*y+w.z*z;
    }`:''}
    vec3 washLight(vec3 p,vec3 n,vec3 eye,float id,float metal,float grain){
      float rough=.85-.46*metal;
      vec3 gain=vec3(1.);
      ${sky && kind!=='canes'?'vec3 surfaceNormal=n;':''}
      ${maps?`
      vec3 tilt;
      vec4 m=relief(p,n,max(0.,id),tilt);
      float amount=step(-.5,id)*(1.-smoothstep(id==0.?32.:14.,id==0.?51.:44.,distance(p,cameraPosition)))*(1.-metal);
      rough=mix(rough,m.b,amount);
      vec3 perturbed=normalize(n+tilt*amount*1.85);
      float cut=dot(perturbed-n,washSun);
      gain+=1.03*cut-amount*(1.-m.a)*vec3(.48,.45,.4);
      gain+=.17*smoothstep(.055,.26,cut)*smoothstep(-.14,.16,grain);
      n=perturbed;`:''}
      float dry=clamp(.49+grain*2.,0.,1.);
      float sheen=(1.-rough)*dry*(.085+.19*metal);
      ${sky?`
      vec3 diffuseSky=skyLoad(n,0.);
      float key=smoothstep(-.24,.67,dot(n,washSun)+.18*grain);
      gain*=mix(vec3(.68,.71,.79),vec3(1.31),key);
      vec3 bounce=clamp(diffuseSky-1.,vec3(-.7),vec3(1.));
      gain+=.21*dot(bounce,vec3(.28,.59,.13));
      ${kind!=='canes'?`
      // Use the broad surface normal for the sunward lip so fine relief
      // cannot turn a camera move into a shower of glints.
      float grazingLight=1.-smoothstep(.04,.36,abs(dot(surfaceNormal,eye)));
      float backlight=smoothstep(.05,.78,dot(-eye,washSun));
      float edgeLight=grazingLight*backlight*smoothstep(-.04,.42,dot(surfaceNormal,washSun));
      gain+=.68*edgeLight;
      ${kind==='gate'||bark?`
      float direct=smoothstep(.02,.42,dot(surfaceNormal,washSun));
      gain*=mix(.72,1.19,direct);`:''}`:''}
      gain+=sheen*smoothstep(.54,.97,dot(reflect(-eye,n),washSun));`:`
      ${look.maps?'gain+=sheen*smoothstep(.52,.95,dot(reflect(-eye,n),washSun));':''}`}
      return clamp(gain,.25,1.96);
    }
    // Give coloured washes some fill in shade and roll off the key
    // before clipping one channel can bleach the original hue.
    vec3 litDye(vec3 dye,vec3 gain){
      float peak=max(dye.r,max(dye.g,dye.b));
      float spread=peak-min(dye.r,min(dye.g,dye.b));
      float accent=smoothstep(.11,.43,spread/max(.055,peak));
      float light=dot(gain,vec3(.28,.59,.13));
      float fill=mix(light,1.,.42*(1.-smoothstep(.55,1.,light)));
      float headroom=max(1.,1./max(.01,peak));
      vec3 lit=dye*mix(gain,vec3(min(fill,headroom)),accent);
      ${sky && (kind==='world'||kind==='gate'||bark)?`
      float high=max(lit.r,max(lit.g,lit.b));
      // Roll the whole triplet into the remaining paper range together.
      float excess=max(0.,high-.92);
      lit*=1.-excess*excess/((.08+excess)*max(.001,high));`:''}
      return lit;
    }
  `;
  let source=shader.fragmentShader;
  const lights=field && look.fx.lights;
  const lamp=(p:string,n:string)=>lights?'hearthGain('+p+','+n+',fieldAt('+p+'))':'vec3(0.)';
  if(kind==='canes'){
    source=source.replace('gl_FragColor=vec4(mix(col',`
      if(newLook){
      vec3 eyeDir=normalize(-caneRay);
      vec3 caneGain=washLight(cameraPosition+caneRay,normalize(eyeDir+vec3(0.,.6,0.)),eyeDir,-1.,0.,ink.x*.23);
      ${sky?`
      #ifndef LEAF
        // Only green culms. Spare the blue joints and snow on the sprays.
        float green=smoothstep(.04,.23,(col.g-col.r)/max(.014,col.g));
        caneGain=mix(caneGain,vec3(max(.95,caneGain.g)),green);
        col*=mix(vec3(1.),vec3(.86,1.14,.81),green);
        // The ribbon's transverse coordinate spans the round culm.
        vec2 front=eyeDir.xz/max(.001,length(eyeDir.xz));
        vec2 radial=front*sqrt(max(0.,1.-ink.x*ink.x))+vec2(-front.y,front.x)*ink.x;
        float incidence=dot(radial,washSun.xz);
        // A narrow sun-facing glint. Use the projected light direction
        // at grazing angles where a round stalk nearly hides its lit side.
        float sideSun=dot(vec2(-front.y,front.x),washSun.xz)*ink.x;
        float lip=smoothstep(.57,.91,abs(ink.x))*smoothstep(.015,.36,max(incidence,sideSun));
        float jointShade=.78+.22*smoothstep(.06,.38,fract(ink.y));
        caneGain*=mix(.56,1.12,smoothstep(-.12,.68,incidence))+2.65*lip*jointShade;
        caneGain=min(caneGain,vec3(.94/max(.01,max(col.r,max(col.g,col.b)))));
      #endif`:''}
      col=litDye(col,caneGain);
      col+=.13*${lamp('cameraPosition+caneRay','eyeDir')}; }\n      gl_FragColor=vec4(mix(col`);
  } else if(kind==='gate'){
    const varying='varying vec3 gatePoint;\n';
    shader.vertexShader=varying+shader.vertexShader.replace('#include <fog_vertex>','gatePoint=world;\n#include <fog_vertex>');
    source=varying+source.replace(/(vec3 rgb\s*=.*;)/,`$1
      if(newLook){\n      vec3 face=normalize(cross(dFdx(gatePoint),dFdy(gatePoint)));
      rgb=litDye(rgb,washLight(gatePoint,face,normalize(cameraPosition-gatePoint),2.,0.,rgb.r-.2)); rgb+=.12*${lamp("gatePoint","face")}; }`);
  } else if(kind==='world'){
    // Forms packs wall stone and both mortar colours in linear RGB8.
    // Keep the original distance wash on these faces and their joints.
    if(shader instanceof ShaderMaterial && shader.defines?.WELDED && !shader.defines.FROST && !shader.uniforms.inkPass){
      withNib(shader);
      source='uniform bool inkPass;\n'+source;
    }
    source=source.replace('float level=clamp',`
      vec3 washGain=vec3(1.),picked=vec3(0.);
      #ifdef WELDED
        vec3 swatch=floor(tint*255.+.5);
        bool masonry=newLook && abs(finish)<.5 &&
          (all(equal(swatch,vec3(62,71,84))) || all(equal(swatch,vec3(20,26,33))) ||
           all(equal(swatch,vec3(22,25,31))));
      #endif
      if(newLook){
      float substrateId=0., metalLoad=0.;
      #ifdef TERRAIN
        substrateId=slope>.48?1.:5.;
        #ifdef WALKING_PATHS
          if(track.g>.28) substrateId=6.;
        #endif
      #else
        if(finish<-.5 || (finish>8.5 && finish<13.5)) substrateId=1.;
        else if(abs(finish-3.)<.5) substrateId=2.;
        else if(abs(finish-4.)<.5) substrateId=3.;
        else if(finish>5.5 && finish<7.5) substrateId=7.;
        else if(finish>4.5) substrateId=-1.;
        #ifdef FROST
          if(plank>.5) substrateId=2.;
        #endif
        // Bronze bell, iron lamp frames, brass pins. Match quantized linear swatches.
        if(${look.maps?'true':'false'} && abs(finish)<.5 && (distance(tint,vec3(.041,.1,.08))<.007 ||
          distance(tint,vec3(.017,.017,.024))<.005 || distance(tint,vec3(.462,.292,.089))<.01 ||
          distance(tint,vec3(.188,.067,.028))<.008)) metalLoad=.87;
      #endif
      #ifdef FROST
        if(snowAt(p.y)*smoothstep(.3,.83,N.y)>.45) substrateId=4.;
      #endif
      washGain=washLight(p,N,normalize(cameraPosition-p),substrateId,metalLoad,grain);
      ${sky||timed?`
        float exposed=smoothstep(.54,.99,shadow.g);
        washGain*=mix(vec3(.73,.77,.83),vec3(1.),exposed);
        float direct=exposed*smoothstep(.01,.4,dot(N,washSun));
        float signalRed=smoothstep(.02,.11,col.r-2.5*max(col.g,col.b));
        ${sky?`#ifndef TERRAIN
          float rimLoad=mix(.08,1.,smoothstep(.015,.12,max(col.g,col.b)));
          picked+=vec3(.065)*sunRim(N,normalize(cameraPosition-p))*exposed*(1.-signalRed)*rimLoad;
        #endif`:''}
        washGain*=mix(mix(.63,1.2,direct),1.,signalRed);
        // Preserve detail in deep recesses even when key and PCF agree.
        washGain=max(washGain,vec3(.34));
        ${timed?`
        // Cool skylight fills noon shade. Gold follows the existing direct light.
        vec3 noon=mix(vec3(.26,.39,.52),vec3(.012,.095,.099),direct);
        vec3 gold=mix(vec3(.09,.01,.18),vec3(.52,.07,-.37),direct);
        washGain*=1.+(1.-signalRed)*(skyHours.y*noon+skyHours.z*gold);`:''}`:''}

      ${field?`
        vec4 localInk=fieldAt(p);
        ${look.fx.contact?`
        #ifdef TERRAIN
          float poolWeight=max(localInk.r*.94,localInk.g*.81)*smoothstep(.38,.83,N.y);
          washGain*=1.-vec3(.83,.77,.685)*poolWeight*smoothstep(.23,.81,ground.r);
        #endif
        float footPool=0.;
        for(int fId=0;fId<4;fId++){
          vec3 delta=p-soles[fId].xyz;
          vec2 trail=delta.xz+washSun.xz*clamp(-dot(delta.xz,washSun.xz),0.,2.8);
          float shape=max(1.-smoothstep(.16,.71,length(delta.xz)),
            .71*(1.-smoothstep(.06,.5,length(trail)))*(1.-smoothstep(.5,3.,length(delta.xz))));
          footPool=max(footPool,soles[fId].w*shape*(1.-smoothstep(.04,.37,abs(delta.y))));
        }
        washGain*=1.-vec3(.81,.78,.73)*footPool*smoothstep(.35,.87,N.y);`:''}
        ${look.fx.lights?`picked+=hearthGain(p,N,localInk)*(.19+.52*col);`:''}
      `:''}
      ${maps?`
        float dampStone=metalLoad;
        ${field?`if(substrateId<1.5 && substrateId>=0. && localInk.b<.002)
          dampStone=max(dampStone,smoothstep(.035,.42,localInk.a));`:''}
        #ifdef TERRAIN
          dampStone=max(dampStone,clamp(finish,0.,1.));
          #ifdef LAKE_ICE
            dampStone=max(dampStone,step(.5,freeze.x)*step(.78,N.y));
          #endif
        #else
          dampStone*=mix(smoothstep(.008,.12,min(col.g,col.b)),1.,metalLoad);
        #endif
        float gleam=dot(reflect(normalize(p-cameraPosition),N),washSun);
        picked+=vec3(.71,.75,.8)*dampStone*smoothstep(.89,.99,gleam+.14*grain)*smoothstep(.01,.23,grain);`:''}
      #ifdef WELDED
        if(masonry){
          washGain=min(washGain,vec3(1.02));
          picked=min(picked,.07*col);
        }
        // Finish 5 also carries the cherry walk's warm timbers. This dye
        // and the paper glow need neither an environment map nor probes.
        if(abs(finish-5.)<.5 && tint.r>tint.g*1.5){
          washGain=vec3(1.);
          picked=${sky||timed?'vec3(.12,.035,0.)':'vec3(0.)'};
        }
      #endif
      }\n      float level=clamp`).replace('vec3 paperInk=loadInk(p*.155,col','if(newLook) level=clamp(level+.32*(washGain.g-1.),0.,1.); vec3 paperInk=loadInk(p*.155,col')
      .replace('paperInk=tint*(.93+grain);',sky||timed?'paperInk=tint*(.93+grain)*(newLook && tint.r>tint.g*1.5 ? vec3(1.14,1.,.58) : vec3(1.));':'$&')
      .replace('max(col*mix(vec3(1.),shadow','max((newLook?litDye(col,washGain)+picked:col)*mix(vec3(1.),shadow')
      .replace('#include <fog_fragment>',`
        #ifdef WELDED
          if(masonry && inkPass && gl_FragColor.a==1.) gl_FragColor.a=251./255.;
        #endif
        #include <fog_fragment>`);
  } else if(kind==='forest'){
    source=source.replace('#include <opaque_fragment>',`
      if(newLook){
      vec3 worldEye=normalize(vViewPosition*mat3(viewMatrix));
      float layerId=-1.;
      #ifdef INK_BARK
        layerId=7.;
      #endif
      vec3 leafGain=washLight(cameraPosition-vViewPosition*mat3(viewMatrix),
        normalize(normal*mat3(viewMatrix)),worldEye,layerId,0.,fract(inkPos.y*.37)-.5);
      ${sky||timed?`
      #ifdef INK_BLOOM
        // Read the painted spray before lighting. Its pale tips have both
        // green and blue in the wash, even on a back-facing card.
        float paleTip=smoothstep(.25,.46,min(outgoingLight.g,outgoingLight.b));
        leafGain=mix(leafGain,max(leafGain,vec3(1.035)),paleTip);
      #elif defined(INK_MAPLE)
        float ember=smoothstep(.05,.24,outgoingLight.r-outgoingLight.g);
        leafGain=mix(leafGain,max(leafGain,vec3(1.02)),ember);
        outgoingLight*=mix(vec3(1.),vec3(1.16,.89,.69),ember);
      #endif`:''}
      outgoingLight=litDye(outgoingLight,leafGain);
      ${timed?`
      #if defined(INK_SUMMER) || defined(INK_MAPLE) || defined(INK_GROVE)
        float summerLeaf=smoothstep(.005,.12,outgoingLight.g-outgoingLight.b);
        float mapleLeaf=smoothstep(.01,.25,outgoingLight.r-outgoingLight.g);
        outgoingLight*=1.+skyHours.y*summerLeaf*vec3(-.044,.37,-.21);
        outgoingLight+=skyHours.z*mapleLeaf*vec3(.36,.127,.014)*(1.-min(outgoingLight,vec3(1.)));
      #endif`:''}
      ${thin?`
      #if defined(INK_BLOOM) || defined(INK_MAPLE) || defined(INK_SUMMER) || defined(INK_NEEDLE) || defined(INK_GROVE)
        // Existing fan coverage and brush density stand in for the
        // thickness of the overlapping petals at the base of a spray.
        #if defined(INK_BLOOM) || defined(INK_MAPLE) || defined(INK_SUMMER) || defined(INK_NEEDLE)
          float thickness=mix(.63,.085,i);
        #else
          float thickness=.09+.31*diffuseColor.a;
        #endif
        float transmitted=throughWash(normalize(normal*mat3(viewMatrix)),worldEye,thickness);
        vec3 dyeLight=vec3(.15,.44,.04);
        #ifdef INK_BLOOM
          dyeLight=vec3(.58,.095,.048);
        #elif defined(INK_MAPLE)
          dyeLight=vec3(.52,.15,.024);
        #elif defined(INK_GROVE)
          if(outgoingLight.r>outgoingLight.g) dyeLight=vec3(.57,.103,.04);
          #ifdef USE_MAP
            transmitted*=step(.15,vMapUv.x);
          #endif
        #endif
        outgoingLight+=transmitted*dyeLight*min(outgoingLight,vec3(1.)-min(outgoingLight,vec3(1.)));
      #endif`:''}
      ${sky?`
      outgoingLight+=vec3(.058)*sunRim(normalize(normal*mat3(viewMatrix)),worldEye);
      #if defined(INK_BLOOM) || defined(INK_MAPLE) || defined(INK_SUMMER) || defined(INK_GROVE)
        // Keep pigment in pale petals and bright tips even where the
        // dominant channel is already at the limit of the attachment.
        float tipPeak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
        float gap=tipPeak-min(outgoingLight.r,min(outgoingLight.g,outgoingLight.b));
        outgoingLight*=1.-.17*smoothstep(.045,.21,gap)*(tipPeak-outgoingLight);
      #endif`:''}
      outgoingLight+=.088*${lamp('cameraPosition-vViewPosition*mat3(viewMatrix)','normalize(normal*mat3(viewMatrix))')};
      }
      #include <opaque_fragment>`);
  } else {
    shader.vertexShader='varying vec3 castPoint;\n'+shader.vertexShader.replace('n=mat3(modelMatrix)*norm;', 'castPoint=(modelMatrix*vec4(p,1.)).xyz; n=mat3(modelMatrix)*norm;');
    source='varying vec3 dye,n,castPoint;\n'+source.replace('varying vec3 dye,n;','').replace('void finishInk(vec3 pigment){',`
      void finishInk(vec3 pigment){
        // Leave the body wash and saturated dyes alone. The flux gradient
        // points toward the emitter, even when the camera crosses it.
        float peak=max(pigment.r,max(pigment.g,pigment.b));
        ${look.sky?`
        if(newLook && ghost==0. && charge==0. && impact==0. && grazing<.17 &&
           peak<.48 && peak-min(pigment.r,min(pigment.g,pigment.b))<.12){
          pigment+=vec3(.22)*sunRim(normalize(n),normalize(cameraPosition-castPoint))
            *(1.-smoothstep(.045,.17,grazing));
        }`:''}
        ${lights?`
        if(newLook && charge==0. && impact==0. && grazing<.15 &&
           peak<.48 && peak-min(pigment.r,min(pigment.g,pigment.b))<.12){
          vec4 lamp=textureLod(localField,(castPoint.xz-fieldBox.xy)*fieldBox.zw,0.);
          if(lamp.b>.01){
            float dy=127.5*lamp.a-10.-castPoint.y;
            vec2 slope=lampSlope(castPoint);
            float facing=smoothstep(.01,.11,dot(normalize(n),vec3(slope.x,.07*dy,slope.y)));
            float rim=1.-smoothstep(.015,.15,grazing);
            pigment+=vec3(.46,.23,.065)*facing*rim*lamp.b*(1.-smoothstep(1.,3.7,abs(dy)));
          }
        }`:''}`);
  }
  shader.fragmentShader=header+source;
}

// The ribbon already paints a narrow paper thread on the upper hem.
// Transmit sunlight there only. Share one shader across non-mantle scarves;
// neither the vermilion wash nor the silhouette/discard code is replaced.
export function lightHem(mat:ShaderMaterial,player:boolean){
  if(!look?.fx.sss || mat.defines.MANTLE) return;
  if(player) withNib(mat);
  else mat.uniforms.inkPass={value:false};
  mat.uniforms.hemLight=look.enabled;
  mat.uniforms.playerHem={value:player};
  mat.uniforms.hemSun={value:look.sun};
  mat.vertexShader='varying float backlit; uniform vec3 hemSun;\n'+mat.vertexShader.replace('st=uv;',`$&
    vec3 ray=normalize(mvPosition.xyz);
    backlit=smoothstep(.03,.89,dot(ray,mat3(viewMatrix)*hemSun));`);
  mat.fragmentShader='varying float backlit; uniform bool playerHem,hemLight,inkPass;\n'+mat.fragmentShader.replace(
    'finishInk(silk+.082*step(.87,st.y)+.088*(tooth-.5));', `$&
    if(playerHem && hemLight && st.y>.77 && inkPass && ghost==0. && charge==0. && impact==0.
       && stealth==0. && spectral==0. && presence==1.){
      float fiber=smoothstep(.77,.90,st.y)*backlit*(.72+.28*tooth);
      if(fiber>.12) gl_FragColor.a=(244.-ceil(4.*fiber))/255.;
    }`);
}
