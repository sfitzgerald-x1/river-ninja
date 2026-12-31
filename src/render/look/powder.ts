import type { ShaderMaterial } from 'three';
import {look} from './state';
import {withNib} from '../ink/nib';

// Only the pigment attachment carries nib pressure. Keep the centre sample
// within one byte of a solid or feathered nib so filtered edge taps retain
// their pressure. The curtain uses a third code beside its .21 nib.
const reservedPaper=`
  float reservePaper(float nib){
    if(nib<.04) return 1./255.;
    if(nib>.96) return 254./255.;
    return nib;
  }
`;

export function reserveSurface(mat:ShaderMaterial,kind:'river'|'fall'|'lip'){
  if(!look) return;
  mat.uniforms.newLook=look.enabled;
  const spray=kind==='fall' && look.fx.palette;
  if(spray) mat.uniforms.lightStrength=look.strength;
  const uniform=mat.fragmentShader.includes('uniform bool newLook;')?'':'uniform bool newLook;\n';
  mat.fragmentShader=uniform+(spray?'uniform float lightStrength;\n':'')+reservedPaper+mat.fragmentShader.replace('#include <fog_fragment>',`
    ${spray?`
    if(newLook){
      // Catch only the broken white strands on the autumn drop.
      float reach=1.-smoothstep(9.,19.,distance(world,vec2(52.,274.)));
      float slash=abs(flow.z-34.-.46*(world.x-52.)+.33*strand);
      float glint=reach*(1.-smoothstep(.28,1.4,slash))*smoothstep(.39,.86,white);
      gl_FragColor.rgb+=(1.-gl_FragColor.rgb)*vec3(.067,.085,.094)*lightStrength*glint;
    }`:''}
    if(newLook && inkPass){
      ${kind==='fall'?'gl_FragColor.a=gl_FragColor.a>.12?53./255.:1./255.;':'gl_FragColor.a=reservePaper(gl_FragColor.a);'}
      ${kind==='river' && look.banks?'if(gl_FragColor.a==254./255.) gl_FragColor.a=250./255.;':''}
    }
    #include <fog_fragment>
    ${kind==='lip'?'':`
    if(newLook){
      ${kind==='river' && (look.fx.env || (look.fx.palette && !look.fx.shafts))?`
      // Deepen only the blue strokes, leaving white foam alone.
      float blueStroke=smoothstep(.035,.24,gl_FragColor.b-gl_FragColor.r);
      gl_FragColor.rg*=1.-blueStroke*vec2(.09,.025);`:''}
      // Bright foam and reflected sunlight can lift to white, never cream.
      float light=smoothstep(.32,.78,gl_FragColor.g);
      gl_FragColor.b=mix(gl_FragColor.b,max(gl_FragColor.b,max(gl_FragColor.r,gl_FragColor.g)),light);
    }`}`);
}

// Follow the pigment shader's final accumulation, including the windward
// edges, covered rooms, compressed trail, scoured court and frozen garden.
// Do not infer coverage from the camera mood or the colour of a pixel.
export function protectPowder(mat:ShaderMaterial){
  if(!look) return;
  const {env,pbr,contact,lights}=look.fx;
  // The base snow dye reads the existing coverage and shadow, not the
  // optional surface atlas or lamps. Without it the grade greys whole banks.
  const relight=env||pbr||contact||lights||(look.fx.palette && !look.fx.shafts);
  const lamp=lights&&look.field;
  const declaration=mat.uniforms.newLook?'':'uniform bool newLook;\n';
  mat.uniforms.newLook=look.enabled;
  if(!mat.uniforms.inkPass) withNib(mat);
  mat.fragmentShader=declaration+reservedPaper+`
    #if defined(TERRAIN) && !defined(GORGE) && !defined(CANE_FLOOR)
      uniform bool inkPass;
    #endif
  `+mat.fragmentShader
    .replace('float sunlit=clamp',`
      float powderCover=smoothstep(.065,.36,depth);
      float pressedShade=0.;
      float sunlit=clamp`)
    .replace('paperInk=mix(paperInk,mix(packedWay',`
      powderCover=max(powderCover,roadSnow);
      pressedShade=roadSnow*(.08*bed+.4*clamp(-steps*2.,0.,1.)+.16*track.a);
      paperInk=mix(paperInk,mix(packedWay`)
    .replace('paperInk=mix(slate,vec3(.89',`
      powderCover=cap;
      paperInk=mix(slate,vec3(.89`)
    .replace('vec3 lake(vec3 paper,','vec3 lake(inout float cover,vec3 paper,')
    .replace('paperInk=lake(paperInk,','paperInk=lake(powderCover,paperInk,')
    .replace('vec3 wash=mix(paper,glass,edge*(1.-(.88-.29*deep)*frost));',`
      float glassCover=edge*(1.-(.88-.29*deep)*frost);
      float shoreCover=cover;
      cover*=1.-glassCover;
      vec3 wash=mix(paper,glass,glassCover);`)
    .replace('wash=mix(wash,thin,lead);',`
      cover=mix(cover*(1.-lead),shoreCover*snow,bank*flank);
      wash=mix(wash,thin,lead);`)
    .replace('col=mix(col,trodden,wear*.86);',`
      pressedShade=max(pressedShade,wear*.26);
      col=mix(col,trodden,wear*.86);`)
    .replace('gl_FragColor.rgb+=vec3(1.22',`
      if(newLook) amber*=1.-powderCover*smoothstep(.7,2.,length(vec2(delta.x,delta.z/.83)));
      gl_FragColor.rgb+=vec3(1.22`)
    .replace('gl_FragColor.rgb+=pointLights',`
      if(newLook) warmth*=1.-powderCover*smoothstep(.8,2.,length((flame*mat3(viewMatrix)).xz));
      gl_FragColor.rgb+=pointLights`)
    .replace(/(gl_FragColor=vec4\(max\(.*?,nib\);)/,`$1
      if(newLook && powderCover>0.){
        ${relight?`
        // Broad drifts and cool PCF shade, independent of the earth lighting,
        // triplanar relief, wet reflection and projected root pools.
        float shade=clamp(1.65*(1.-shadow.g)+pressedShade+.23*(1.-max(0.,N.y)),0.,1.);
        vec3 fresh=mix(vec3(1.,.998,.994),vec3(.39,.53,.72),shade);
        fresh*=.985+.015*drift;
        ${lamp?`
        vec4 lamp=textureLod(localField,(p.xz-fieldBox.xy)*fieldBox.zw,0.);
        // Original lamp flux is .82 * (1 - r² / 3.6²)², about .39 at 2m.
        float spill=smoothstep(.40,.78,lamp.b);
        vec3 glow=hearthGain(p,N,lamp);
        fresh+=spill*glow*vec3(.32,.145,.04);
        fresh.b*=1.-.16*spill*smoothstep(.01,.25,glow.r);`:''}
        ${env?`
        #if defined(TERRAIN) && defined(CANE_FLOOR)
          // Wind-shaped hollows on the sunny banks. Fade through the
          // compressed trail and leave deep prints and lamp pools alone.
          vec2 margin=min(p.xz-caneBounds.xy,caneBounds.zw-p.xz);
          float driftWeight=smoothstep(-2.,1.,min(margin.x,margin.y))
            *(1.-smoothstep(.015,.32,shade))*(1.-smoothstep(16.,32.,distance(p,cameraPosition)));
          ${lamp?'driftWeight*=1.-spill;':''}
          if(driftWeight>0.){
            float bend=sin(dot(p.xz,vec2(1.37,-2.23)));
            float fold=sin(dot(p.xz,vec2(3.82,1.71))+1.4*bend)
                      +.65*sin(dot(p.xz,vec2(-2.17,4.83))+.72*bend);
            fresh-=vec3(.145,.115,.073)*driftWeight*smoothstep(-.65,1.35,fold);
          }
        #endif`:''}
        ${env && lamp?`
        #ifdef TERRAIN
          // Subtractive only. Preserve the white drift crests, prints and
          // existing lamp colour while cooling the sheltered snow.
          float cemetery=1.-smoothstep(16.,26.,distance(p.xz,vec2(106.,560.)));
          float court=1.-smoothstep(9.,17.,distance(p.xz,vec2(30.,793.)));
          float opening=1.-smoothstep(2.65,3.13,abs(p.x-28.-.13*(p.z-788.)));
          float shelter=max(cemetery*max(lamp.r,.79*lamp.g),court*(1.-opening)*.52);
          float canes=1.-smoothstep(14.,29.,distance(p.xz,vec2(18.,568.)));
          shelter=max(shelter,canes*lamp.g*.52);
          #if defined(CANE_FLOOR) && defined(WALKING_PATHS)
            // The path atlas includes the actual planted cane roots.
            shelter=max(shelter,canes*track.a*.69);
          #endif
          float weight=shelter*(1.-spill)*smoothstep(.48,.89,N.y)*(.55+.09*lightStrength);
          fresh=max(vec3(0.),fresh-weight*vec3(.29,.22,.115));
        #endif`:''}
        gl_FragColor.rgb=mix(gl_FragColor.rgb,fresh,powderCover);`:''}
        if(inkPass && powderCover>.35) gl_FragColor.a=reservePaper(nib);
      }`);
}
