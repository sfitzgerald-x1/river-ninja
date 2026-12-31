import * as T from 'three';
import { lightWash } from '../look/wash';
import { sightAlpha, sightFragment, sightSelect, sightVertex } from './sight';
import { Rng, clamp } from '../../core/math';
import {greenCanes,season,lightUniforms,morning} from '../world/dawn';
import { pigment } from './brush';

/** R = wet pools, G = combed hairs, B = pressure ramp across a frayed brush,
 * A = paper tooth. Generate once; use the same language for terrain and actors. */
function pressureMap() {
  const bytes = new Uint8Array(512 * 512 * 4), n = pigment(701), rng = new Rng(9501);
  const byte = (x: number) => Math.round(255 * clamp(x, 0, 1));
  for (let y = 0; y < 512; y++) {
    const load = .23 * n(16, y) + .22 * rng.range(-1, 1);
    for (let x = 0; x < 512; x++) {
      const i = (512 * y + x) * 4, grain = rng.range(-1, 1);
      const hairs = n(x >> 3, y * 3 + Math.round(3 * Math.sin(x * Math.PI / 128))) + grain * .21;
      bytes[i] = byte(.5 + n(x, y) * .48);
      bytes[i + 1] = byte(.5 + hairs * .46);
      bytes[i + 2] = byte(.5 + (x / 512 - .5) * 2.2 + load + .16 * n(x, y));
      bytes[i + 3] = byte(.5 + grain * .44);
    }
  }
  const tex = new T.DataTexture(bytes, 512, 512);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter; tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.needsUpdate = true;
  return tex;
}

let pressure: T.DataTexture | undefined, users = 0;
export function inkUniforms(owner: T.Material, strength = 1, bands = 3) {
  pressure ??= pressureMap();
  users++;
  const release = () => {
    owner.removeEventListener('dispose', release);
    if (--users === 0) { pressure?.dispose(); pressure = undefined; }
  };
  owner.addEventListener('dispose', release);
  return {
    inkMap: { value: pressure }, inkStrength: { value: strength },
    inkBands: { value: Math.max(2, Math.round(bands)) },
  };
}

/** Project in rest space, not screen space. The first pass settles into hollows;
 * the second catches the paper with a dry tip, most visibly along the terminator. */
export const inkWash = `
  uniform sampler2D inkMap;
  uniform float inkStrength, inkBands;
  vec3 loadInk(vec3 p, vec3 base, vec3 shade, float lit, float rim) {
    vec2 uv=vec2(p.y+.36*p.x-.19*p.z, p.x*.89+p.z*.67-.17*p.y);
    vec4 flow=texture2D(inkMap,uv*.29);
    uv+=vec2(flow.r-.5,flow.b-.5)*.085;
    vec4 marks=texture2D(inkMap,uv);
    vec4 other=texture2D(inkMap,vec2(uv.x*.59+uv.y*.35, p.z-.48*p.x+.11*p.y));
    float wet=(other.r+marks.r-1.)*.53;
    float dry=(marks.g-.5)*.81+(other.g-.5)*.45;
    float tooth=marks.a-.5;
    float pressure=clamp(lit+inkStrength*(wet*.38+dry*.44+tooth*.12),.0,1.);
    float stroke=texture2D(inkMap,vec2(.07+.86*pressure,uv.y+.06*wet)).b;
    float band=stroke*(inkBands-1.);
    float ramp=(floor(band)+smoothstep(.24,.76,fract(band)))/(inkBands-1.);
    float tone=mix(pressure,mix(stroke,ramp,.56),.72);
    vec3 color=mix(shade,base,tone);
    float edge=rim*rim*clamp(.87-dry*1.54+.37*wet,.16,1.);
    color*=max(.12,1.+inkStrength*(wet*.54+dry*.51+tooth*.19-edge*.81));
    float bristles=smoothstep(.27,.55,dry+tooth*.18+wet*.33);
    float flecks=smoothstep(.49,.66,tooth+.43*dry+.28*wet);
    vec3 paper=vec3(.98,.90,.79);
    return mix(color,paper,inkStrength*(bristles*.09+flecks*.15)*(.26+.74*tone));
  }`;

export interface InkOptions {
  color: T.ColorRepresentation;
  shadowColor?: T.ColorRepresentation;
  bands?: number;
  strength?: number;
  scale?: number;
  side?: T.Side;
  vertexColors?: boolean;
  flatShading?: boolean;
  /** Internal fan-brush atlas: the blank gutter carries wood, the rest is foliage. */
  foliage?: boolean;
  /** Neutral Quaternius albedo, with artist cutouts kept in alpha. */
  nature?: 'bloom' | 'needle' | 'bark' | 'maple' | 'summer';
}

/** Three handles skinning, instancing, lights, shadow maps, fog and output conversion.
 * Keep the bristles registered to the original model even as a bone bends or rotates. */
export function createInkMaterial({ color, shadowColor, bands = 3, strength = 1, scale = 1.35,
  vertexColors = false, flatShading = false, side = T.FrontSide, foliage = false, nature }: InkOptions) {
  const material = new T.MeshLambertMaterial({ color, vertexColors, side, flatShading });
  if (foliage) material.defines = { ...material.defines, INK_GROVE: 1 };
  if (nature) material.defines = { ...material.defines, [`INK_${nature.toUpperCase()}`]: 1 };
  const uniforms = inkUniforms(material, strength, bands);
  const shade = new T.Color(shadowColor ?? 0).clone();
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms, {
      inkShade: { value: shade }, inkCustom: { value: shadowColor !== undefined }, inkScale: { value: scale },
    });
    const spray=nature==='bloom'||nature==='summer'||nature==='maple' ? 'varying float vSpray;' : '';
    const fan=foliage?'varying float vFanWash;':'';
    const canes=morning() || (!!material.defines?.INK_CANE_TIPS && greenCanes());
    if(canes) Object.assign(shader.uniforms,lightUniforms());
    shader.vertexShader = `${morning()?season:''}${spray}
      ${spray?'attribute float sprayLight;':''}
      ${fan}
      #ifdef INK_GROVE
        attribute float fanWash;
      #endif
      #ifdef INK_CROWN_END
        attribute vec3 crownTarget;
      #endif
      varying vec3 inkPos;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `
      inkPos = position;
      #ifdef INK_GROVE
        vFanWash=fanWash;
      #endif
      ${spray?'vSpray=sprayLight;':''}
      #include <begin_vertex>
      ${morning()?`#if defined(INK_CANE_TIPS) && defined(USE_INSTANCING)
        vec3 foot=instanceMatrix[3].xyz;
        float stemWind=bower(foot)*smoothstep(4.2,8.5,position.y);
        vec2 breeze=vec2(.18,.25);
        vec2 sway=breeze*stemWind*(gust(foot)*1.85-.66+.28*sin(4.7*reedClock+position.y*4.+foot.x));
        transformed.xz+=(sway*mat2(instanceMatrix[0].xz,instanceMatrix[2].xz));
#endif`:''}
      #if defined(INK_CROWN_END) && defined(USE_INSTANCING)
        // Continuous, camera-relative detail reduction, not alpha dithering.
        // Keep the original rest-space wash and full-sized landmark trees.
        float reach=max(1.,length(instanceMatrix[0].xyz)/float(INK_CROWN_WIDTH));
        float range=distance(cameraPosition,instanceMatrix[3].xyz)/reach;
        transformed=mix(transformed,crownTarget,smoothstep(.55*float(INK_CROWN_END),float(INK_CROWN_END),range));
      #endif`);
    if(material.userData.sight) {
      shader.uniforms.sightPass=material.userData.sight;
      shader.uniforms.sightBody=material.userData.sightBody;
      // Instance green is coverage, not a tint. Retain the authored vertex colour.
      shader.vertexShader=sightVertex+'\n'+shader.vertexShader
        .replace('#include <color_vertex>', T.ShaderChunk.color_vertex.replace('vColor.rgb *= instanceColor.rgb;', ''))
        .replace('#include <project_vertex>',`#include <project_vertex>\n${sightSelect}`);
    }
    shader.fragmentShader = `${inkWash}
      ${sightFragment}
      ${fan}
      ${spray}
      varying vec3 inkPos;
      uniform vec3 inkShade;
      uniform float inkScale;
      uniform bool inkCustom;
      ${canes?season:''}${shader.fragmentShader}`.replace('#include <opaque_fragment>', `
      float facing = abs(dot(normalize(vViewPosition),normal));
      vec3 key = outgoingLight/max(diffuseColor.rgb,vec3(.003));
      float intensity = dot(key,vec3(.29,.59,.12));
      #if NUM_DIR_LIGHTS == 0 && NUM_POINT_LIGHTS == 0 && NUM_HEMI_LIGHTS == 0
        intensity = .68+.55*dot(normal,normalize(vec3(-.42,.82,.4)));
      #endif
      vec3 deep = inkCustom ? inkShade : diffuseColor.rgb*vec3(.29,.34,.43);
      vec3 tint = loadInk(inkPos*inkScale,diffuseColor.rgb,deep,(intensity-.23)*1.16,1.-facing);
      outgoingLight=mix(outgoingLight,tint,.87)+totalEmissiveRadiance*.87;
      #if defined(INK_BLOOM) || defined(INK_NEEDLE) || defined(INK_MAPLE) || defined(INK_SUMMER)
        // One continuous mass of wash across a spray, not a hard crease at
        // every change in the orientation of a leaf card.
        vec2 pos = inkPos.xz * 2.8 + vec2(inkPos.y*1.42,inkPos.y*.46);
        vec4 wet = texture2D(inkMap,pos);
        #ifdef INK_NEEDLE
          float i=clamp(.26 + .42*inkPos.y + (wet.r-.5)*1.36 + (wet.g-.5)*.52,0.,1.);
        #else
          float i=smoothstep(-.12,1.08,vSpray+.59*(wet.r-.5)+.43*(wet.g-.5)+.23*(inkPos.y-.74));
        #endif
        #ifdef INK_SUMMER
          vec3 green=mix(vec3(.013,.048,.039),vec3(.24,.394,.098),i*i);
          outgoingLight=mix(green,outgoingLight,.22)+vec3(.12,.084,.014)*smoothstep(.52,.88,wet.b)*i;
        #elif defined(INK_MAPLE)
          vec3 red = mix(vec3(.16,.009,.008),vec3(1.,.087,.024),i);
          vec3 gold = mix(vec3(.27,.033,.003),vec3(1.,.447,.054),i);
          float tip = smoothstep(.22,.79,wet.b+diffuse.g-.18);
          outgoingLight = mix(mix(red,gold,tip),outgoingLight,.2);
          #ifdef INK_WINTER_VEIL
            float veil=(1.-smoothstep(26.,44.,distance(cameraPosition,vec3(98.,63.,563.))))
              *smoothstep(16.,28.,length(vViewPosition));
            outgoingLight=mix(outgoingLight,vec3(.53,.57,.6)*(.82+.18*i),veil);
          #endif
        #elif defined(INK_BLOOM)
          vec3 rose=mix(vec3(.31,.052,.096),vec3(1.,.48,.47),smoothstep(.02,.68,i));
          vec3 petals=mix(rose,vec3(1.,.917,.826),smoothstep(.54,.97,i));
          outgoingLight=mix(petals,outgoingLight,.15);
        #else
          outgoingLight = mix(vec3(.009,.014,.019),vec3(.098,.147,.14),i*i)*.71 + .42*outgoingLight;
        #endif
      #endif
      #ifdef INK_BARK
        vec2 grainUV = vec2(inkPos.y*1.7, (inkPos.x-inkPos.z)*11.);
        float bristle = texture2D(inkMap,grainUV).g;
        outgoingLight = .004 + (.65 + bristle*1.22)*outgoingLight;
        #ifdef INK_CROWN_END
          outgoingLight+=vec3(.036,.018,.009)*bristle;
        #endif
      #endif
      #if defined(INK_GROVE) && defined(USE_MAP)
        #ifdef INK_CANE_TIPS
          // A dilute, distant stroke rather than a solid fringe over the ridge.
          float haze=smoothstep(12.,76.,length(vViewPosition));
          ${canes?`            vec3 frond=cameraPosition-vViewPosition*mat3(viewMatrix);
            float tipLight=.42+.38*sin(1.1*frond.z+.59*frond.x-.65*frond.y)+.19*gust(frond);
              vec3 fresh=mix(vec3(.055,.228,.006),vec3(.75,1.06,.077),tipLight*tipLight);
            diffuseColor.rgb=mix(diffuseColor.rgb,fresh,.94*bower(frond));
`:''}
          outgoingLight=mix(mix(outgoingLight,diffuseColor.rgb,.58),vec3(.66,.68,.63),.59*haze);
          ${canes?`            float vein=.72+.21*facing+.43*(texture2D(inkMap,inkPos.xz*.47+inkPos.y*.77).g-.4);
            outgoingLight=mix(outgoingLight,fresh*vein, .89*bower(frond));
`:''}
        #else
        if(vMapUv.x > .15) {
          // Opposing faces share one wet bloom, not a faceted normal response.
          float bloom = texture2D(inkMap,inkPos.xz*.32+inkPos.y*.19).r;
          vec3 wet = diffuseColor.rgb*(.26+.84*bloom);
          outgoingLight=mix(wet,outgoingLight,.25);
          #ifdef USE_COLOR
          if(vFanWash>.5 && vFanWash<1.5) {
            vec3 rose=mix(vec3(.49,.055,.045),vec3(1.,.71,.61),clamp(diffuseColor.g*1.22+bloom*.48,.0,1.));
            outgoingLight=mix(rose,diffuseColor.rgb,.18);
          } else if(vFanWash>1.5) {
            // Red ochre in the hollow of the spray, gold along sunlit tips.
            vec3 autumn=mix(vec3(.21,.013,.004),vColor.rgb,clamp(.24+diffuseColor.r*.66+bloom*.57,0.,1.));
            outgoingLight=mix(autumn,outgoingLight,.23);
          }
          #endif
          outgoingLight+=vec3(.031,.036,.041)*pow(1.-diffuseColor.a,2.);
        } else {
          vec2 flowUV=vec2(inkPos.y*.12,(inkPos.x+.57*inkPos.z)*.61);
          vec4 hair=texture2D(inkMap,flowUV);
          outgoingLight*=.38+smoothstep(.33,.68,hair.g)*1.25;
          outgoingLight+=vec3(.071,.077,.086)*smoothstep(.67,.88,hair.g)*hair.r;
        }
        #endif
      #endif
      ${morning()?`#if defined(INK_GROUND_COVER)
        vec3 mossPoint=cameraPosition-vViewPosition*mat3(viewMatrix);
        float fern=smoothstep(.01,.56,inkPos.y+vColor.g*.26+.14*sin(inkPos.y*8.+mossPoint.x*4.));
        vec2 fibre=texture2D(inkMap,inkPos.xz*.86+inkPos.y*vec2(.41,1.73)).rg;
        float rib=smoothstep(.16,.85,.56*facing+.74*fibre.g+.21*vColor.g);
        float tip=fern*(.32+.57*rib+.21*gust(mossPoint));
        vec3 olive=mix(vec3(.021,.052,.009),vec3(.405,.514,.044),tip*tip);
        olive*=.52+.7*gust(mossPoint)+.33*(fibre.r-.5);
        outgoingLight=mix(outgoingLight,olive,.84*bower(mossPoint));
#endif`:''}
      #include <opaque_fragment>
      ${canes?`#if (defined(INK_CANE_TIPS) || defined(INK_GROUND_COVER))
        #ifdef INK_GROUND_COVER
          gl_FragColor.a=mix(gl_FragColor.a,.64-.36*tip,bower(mossPoint));
        #else
          gl_FragColor.a=mix(gl_FragColor.a,.27,bower(cameraPosition-vViewPosition*mat3(viewMatrix)));
        #endif
#endif`:''}
      // Nib pressure only: the depth-writing cutouts stay fully opaque.
      #if defined(INK_BLOOM) || defined(INK_MAPLE) || defined(INK_SUMMER)
        gl_FragColor.a=.17+.18*(1.-i);
      #elif defined(INK_BARK) && defined(INK_CROWN_END)
        gl_FragColor.a=.62;
      #endif
      ${sightAlpha}`);
    lightWash(shader,'forest',nature==='bark');
  };
  return material;
}
