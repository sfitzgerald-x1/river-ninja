import * as T from 'three';
import { lightWash } from '../look/wash';
import { smoothstep } from '../../core/math';
import { inkUniforms, inkWash } from '../ink';
import { joints as sockets } from './model';
import { lastSection, templeWash, plume, steel, stroke as templeStroke } from './shogun';
import { masterPointZ } from './dimensions';
import { wandererWash } from './wanderer';
import { blossomFur, gardenWash, troopWash } from './gardenInk';
import { shatter } from './fracture';
import { bendRobe, robePoints } from './robe';
import { maplePrint, peonyWash } from './peony';
import { bendDrape, drapePoints } from './peonyCloth';

// A seeded dry brush: broken parallel bristles over a mottled wash. Generated once for
// the entire cast, including the scarves. Coordinates follow each piece's sweep.
export function brushTexture() {
  let seed = 5021;
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  // R: split bristles (cloth, hulls and smears). G: two overlapping passes
  // across a light ramp, dragged by groups of bristles, B: broad water stains,
  // A: paper tooth. A single seeded texture is shared by all rigs and passes.
  const n = 512,
    data = new Uint8Array(4 * n * n);
  const row = Array.from({ length: n }, () => noise() - 0.5);
  for (let x = 0; x < n; x++) {
    const hair = noise() ** 3;
    let broken = noise();
    for (let y = 0; y < n; y++) {
      if (noise() < 0.07) broken = noise();
      const i = (x + n * y) * 4;
      data[i] = Math.min(
        255,
        22 + 90 * noise() + 135 * hair * broken + 50 * broken + 28 * Math.sin(x * 0.27 + y * 0.055),
      );
      const fibre = row[y] * 0.13 + row[y >> 2] * 0.095 + row[y >> 4] * 0.072;
      const value = x / n + fibre + 0.052 * Math.sin(y * 0.063 + x * 0.012) + 0.038 * noise();
      data[i + 1] = (value > 0.42 ? 105 : 0) + (value > 0.767 ? 111 : 0) + 35 * noise();
      data[i + 2] =
        117 +
        52 * Math.sin(y * 0.046 + Math.cos(x * 0.027)) +
        32 * Math.sin(x * 0.12 + y * 0.081) +
        36 * Math.sin(x * 0.031 + Math.sin(y * 0.01) * 3) +
        18 * noise();
      data[i + 3] = 255 * noise();
    }
  }
  const map = new T.DataTexture(data, n, n, T.RGBAFormat);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipMapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

// Keep animated scalars on their own numeric shape. Generic { value }
// uniforms also store textures and vectors and can box each intermediate
// double as a crowd crosses the taper.
export class StrokeWeight {
  value = 1;
}

export function washes(map: T.Texture) {
  return {
    ...T.UniformsUtils.clone(T.UniformsLib.fog),
    brush: { value: map },
    lineWeight: new StrokeWeight(),
    fade: { value: 1 },
    stealth: { value: 0 },
    ghost: { value: 0 },
    impact: new Impact(),
    charge: { value: 0 },
    tension: { value: 0 },
    fury: { value: 0 },
    phantom: { value: 0 },
    snowAssassin: { value: 0 },
    gardenDye: { value: 0 },
    snowArrival: { value: 0 },
    echo: { value: 0 },
    spectral: { value: 0 },
    secondHalf: { value: 0 },
    updraft: { value: new T.Vector2() },
    presence: { value: 1 },
    portal: { value: new T.Vector3() },
  };
}
export type Washes = ReturnType<typeof washes>;

// A numeric uniform shared by the actor's skin, costume, pelt and silk.
// Melee can tick health before the frame ends; projectiles hit afterwards.
// Use the same end-of-step timestamp for both. Views-only galleries use
// the 180 ms health countdown (18 ms peak, dry ink by 119 ms).
class Impact {
  value = 0;
  sample(age: number, remaining: number) {
    if (!Number.isFinite(age) || age < 0) age = (1 - remaining) * 0.18;
    this.value = age < 0.1188 ? 1 - smoothstep(0.018, 0.1188, age) : 0;
  }
}

// Collapse narrow, offset strips around the vertical cut. Use the same
// actor-relative coordinates on the skin, costume, outline and world-space silk.
export const peel = `
  uniform float presence,snowArrival;
  uniform vec3 portal;
  varying vec3 strip;
  varying float lead;
  vec4 dissolve(vec4 mv){
    strip=mv.xyz-(viewMatrix*vec4(portal,1.)).xyz;
    lead=0.;
    if(presence<1.){
      // Reveal the crouched shoulders first, not a compressed black column.
      // Measure along world up from the portal (1.05 m above the feet).
      if(snowArrival>0.) {
        lead=snowArrival*smoothstep(-.90,-.26,dot(strip,viewMatrix[1].xyz));
        #ifdef SILK
          // Keep the knot with the neck, not the full length of the tail.
          lead*=1.-smoothstep(.04,.36,uv.x);
        #endif
      }
      float phase=1.-(presence+lead);
      float turn=phase*(1.8+strip.y*2.7);
      float curl=sin(strip.y*13.+turn+strip.z*3.);
      vec2 radial=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*strip.xz;
      mv.xz+=mix(strip.xz,radial,phase)*(1.-phase*.79)-strip.xz;
      mv.x+=phase*strip.y*.16+phase*(1.-phase)*.22*curl;
      mv.y+=phase*(.034*curl-strip.y*.19);
    }
    return mv;
  }
`;

// Sample the same screen-space mask on every overlapping layer of ink.
export const orderedFade = `if (fade<1.0 && fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))))>fade) discard;`;

// Paint in display values; convert to linear for the shared compositor. Ordered
// coverage keeps fading characters translucent without exposing the inside hull.
export const common = `
  #include <fog_pars_fragment>
  uniform sampler2D brush;
  uniform float impact,fade,stealth,charge,presence,phantom,spectral,ghost,echo,snowAssassin;
  #ifndef SILK
    varying float grazing;
  #endif
  varying vec3 strip;
  varying float lead;
  varying vec2 st;
  #ifdef HEARTH
    varying float warmth;
  #endif
  void finishInk(vec3 pigment){
    #ifdef HEARTH
      pigment+=vec3(.57,.253,.063)*warmth;
    #endif
    if(presence<1.){
      vec2 uv=vec2(strip.x*.16+strip.z*.07,strip.y*.49-strip.x*.17);
      vec4 ink=texture2D(brush,uv,-1.4);
      float cut=.28*min(length(strip.xz),1.)+.16*abs(strip.y)+.39*ink.b+.21*ink.r+.18*ink.a;
      float formed=presence+lead;
      if(cut>formed) discard;
      pigment=mix(pigment,mix(vec3(.033,.012,.017),vec3(.455,.867,.965),spectral),smoothstep(0.,.36,1.-formed));
    }
    ${orderedFade}
    if (stealth>0.) {
      // Holes in the depth buffer get their own black outlines in the ink
      // pass. Thin the pigment instead, keeping one unbroken silhouette.
      #ifdef SILK
        vec3 silk=max(pigment*.90,vec3(.80,.044,.024)*(1.-smoothstep(.52,.88,abs(st.y))));
        pigment=mix(pigment,silk,stealth);
      #elif !defined(HULL)
        float rim=1.-smoothstep(.16,.62,grazing);
        float tooth=texture2D(brush,strip.xy*vec2(.92,2.7),-.4).b;
        // Neutral soot, with a sliver of paper inside the dark outline so
        // both edges read against bamboo without borrowing Phase's blue.
        float wash=.11+.08*tooth+.60*dot(pigment,vec3(.30,.59,.11));
        vec3 soot=mix(vec3(wash),vec3(.82,.81,.77),rim*(.76+.24*tooth));
        pigment=mix(pigment,soot,stealth);
      #endif
    }
    // Phase washes the layered body into cool ink, not the vermilion brush
    // stroke behind it. Keep the red tail distinct from the blue VFX wisp.
    #ifndef SILK
      if (ghost>0.) pigment=mix(pigment,vec3(.12,.31,.39)+.50*pigment,ghost*.84);
    #endif
    // Keep the outer brushstroke black. Rub vermilion just inside it,
    // picking up warm paper only on the thinnest edge of the wash.
    #ifndef HULL
      if (impact>0.) {
        #ifdef SILK
          float rim=smoothstep(.48,.98,abs(st.y));
        #else
          float rim=1.-smoothstep(.08,.73,grazing);
        #endif
        vec3 stain=mix(vec3(.97,.063,.025),vec3(1.,.71,.35),rim*rim*rim);
        // Red cloth and red ink share a hue. Lift lit threads toward
        // warm paper, without bleaching black seams or bright metal.
        float lit=smoothstep(.13,.60,max(max(pigment.r,pigment.g),pigment.b));
        pigment=mix(pigment,stain,impact*(.18+.62*rim));
        vec3 paper=max(vec3(1.,.78,.48)-pigment,vec3(0.));
        pigment+=min(.50*paper,vec3(.28,.34,.22))*impact*lit*(.85+.15*rim);
      }
    #endif
    gl_FragColor=sRGBTransferEOTF(vec4(clamp(pigment,0.,1.),1.));
    #include <colorspace_fragment>
    #include <fog_fragment>
    // A single ribbon is much thinner than the overlapping costume layers.
    #ifdef SILK
      gl_FragColor.a = 1. - .66 * ghost;
    #elif defined(HULL)
      gl_FragColor.a = 1. - .93 * ghost;
    #elif defined(BASE_SKIN)
      gl_FragColor.a = 1. - .77 * ghost;
    #else
      gl_FragColor.a = 1. - .87 * ghost;
    #endif
  }
`;

// The skin and batched accessories share pigments. Use Three's own four-weight
// skinning path for UAL and a smaller rigid socket palette for the armour.
export function paint(u: Washes, joints: T.Matrix4[], hull: boolean, redSkin = false) {
  const mat = new T.ShaderMaterial({
    uniforms: { ...u, sockets: { value: joints } },
    side: hull ? T.BackSide : T.FrontSide,
    defines: { ...(hull ? { HULL: 1 } : {}), SKIN_TINT: redSkin ? '1.0' : '0.0' },
    fog: true,
    vertexShader: `
      #include <fog_pars_vertex>
      #include <skinning_pars_vertex>
      ${peel}
      uniform mat4 sockets[${joints.length}];
      varying vec3 rest;
      uniform float charge, tension, fury, lineWeight, secondHalf;
      #ifdef TEMPLE
        attribute float shard;
        uniform float fractureTime;
        uniform vec3 omen;
      #endif
      #ifdef HEARTH
        uniform vec4 hearth;
        varying float warmth;
      #endif
      uniform vec2 updraft;
      #ifdef PLAYER_INK
        uniform float stride;
        // Guide a loose tip around its own leg when the pelvis twists over
        // a planted boot. Project outward across the limb, not along it.
        vec3 clearWrap(vec3 p, mat4 limb, vec3 outward, float radius) {
          vec3 axis=limb[1].xyz;
          float scale2=max(.0001,dot(axis,axis));
          float along=clamp(dot(p-limb[3].xyz,axis)/scale2,.05,.36);
          vec3 offset=p-limb[3].xyz-along*axis;
          vec3 side=outward-axis*(dot(outward,axis)/scale2);
          side*=inversesqrt(max(.0001,dot(side,side)));
          float lateral=dot(offset,side);
          vec3 across=offset-side*lateral;
          float room=radius*radius*scale2-dot(across,across);
          // A knee folded across the body must not drag the far side along.
          float contact=smoothstep(-.002,0.,room)*clamp((.18+lateral)/.15,0.,1.);
          return p+side*max(0.,sqrt(max(0.,room))-lateral)*contact;
        }
      #endif
      #ifdef SORCERER
        uniform vec3 pleat[${robePoints}];
        uniform vec4 staffPlane;
        attribute vec4 weave;
      #endif
      #ifdef PEONY
        uniform vec3 drape[${drapePoints}];
        attribute vec4 weave;
      #endif
      attribute vec3 swatch;
      varying vec3 dye,n;
      varying float grazing;
      varying vec2 st;
      void main(){
        rest=position;
        dye=swatch; st=uv;
        #ifdef USE_SKINNING
          #include <beginnormal_vertex>
          #include <skinbase_vertex>
          #include <skinnormal_vertex>
          #include <begin_vertex>
          #include <skinning_vertex>
          vec3 p=transformed;
          vec3 norm=normalize(objectNormal);
          dye.y=SKIN_TINT;
        #else
          mat4 joint=sockets[int(swatch.x)];
          // A fine stroke is swallowed by the compositor's edge pass. Widen
          // just the serving near the nock at full tension, not the limb tips.
          vec3 point=position;
          #ifdef TEMPLE
            // Buckle the bowl and its ribs together under the broken horn.
            if(swatch.x==${sockets.indexOf('hood')}. && point.y>.55 && point.z<.55) {
              float dent=1.-smoothstep(.06,.4,distance(point,vec3(.31,.87,.16)));
              point-=vec3(.087,.17,.054)*dent*smoothstep(.16,.34,fractureTime);
            }
            if(swatch.y==${plume}.) {
              float t=uv.y, beat=omen.x*(3.2+omen.z*2.)-t*7.+position.y*9.;
              point.x+=t*(.136*sin(beat)+sign(position.x)*omen.z*.5);
              point.y+=t*(.2*cos(beat)+.41*omen.z);
              point.z-=t*omen.z*.52;
            }
          #endif
          if(swatch.y==25. || swatch.y==37. || swatch.y==38. || swatch.y==74.) {
            float loose=smoothstep(.29,1.,uv.y);
            point.z+=loose*.049*sin(7.*position.x+2.7*updraft.y+position.z*5.);
            point.x+=loose*.03*cos(3.*updraft.y+position.y*8.);
          }
          if(swatch.y==26.) {
            float t=smoothstep(.1,1.26,-position.z);
            point.y+=t*(.102*sin(3.5*updraft.y+5.*position.z+position.x)+.46*(1.-presence));
            point.x+=t*.1*sin(2.9*updraft.y+3.*position.z);
            point.z-=.48*t*(1.-presence);
            // The nine haori strips unfurl behind the shoulder line. Leave
            // their roots sewn in and the entire blade side clear.
            if(secondHalf>0.) {
              float fly=uv.y*uv.y;
              point.x+=uv.y*(position.x*.86-.32+.13*sin(updraft.y*3.+position.z*5.));
              point.y+=fly*(.16*sin(position.x*6.+updraft.y*2.1)-.19)+.08*uv.y;
              point.z-=.44*uv.y;
            }
          }
          if(swatch.y>=27. && swatch.y<=29.) {
            float t=updraft.y*2.3+swatch.y*4.;
            point.y+=.115*sin(t)+.32*(1.-presence);
            point.x+=.081*cos(t)+.062*uv.y*sin(2.*t+6.*uv.y);
            point.z+=.137*sin(t*.8);
            point.y+=secondHalf*uv.y*(.19+.07*sin(t));
          }
          if(swatch.y>=30. && swatch.y<=34.){
            float t=uv.y, wind=updraft.x, beat=updraft.y;
            float wave=sin(beat*3.6-6.6*t+1.64*position.x);
            float drift=sin(beat*2.8-4.3*t+2.*position.x);
            if(swatch.y==30. || swatch.y==34.){
              float loose=t*smoothstep(.1,.75,-position.z);
              point.y+=loose*(.673*wind+.111*wave);
              point.x+=loose*(.17*drift+.12*wind);
            } else if(swatch.y==32.) {
              point.z-=t*(.51*wind+.126*drift);
              point.y+=t*t*(.72*wind+.079*wave);
            } else {
              point.x+=t*.11*drift;
              point.y+=t*(.51*wind+.095*wave);
            }
          }
          vec3 clothNormal = normal;
          #ifdef SORCERER
            if(swatch.x==${sockets.indexOf('topString')}.) {
              float t=smoothstep(.08,.69,-position.y);
              mat4 belt=sockets[${sockets.indexOf('hips')}];
              joint=belt*(1.-t)+joint*t;
            }
            ${bendRobe}
          #endif
          #ifdef PEONY
            // Sewn to the belt at the top, hanging free of the pelvis below.
            if(swatch.x==${sockets.indexOf('topString')}.) {
              float t=smoothstep(-.02,.28,-position.y);
              joint=sockets[${sockets.indexOf('hips')}]*(1.-t)+joint*t;
            }
            ${bendDrape}
          #endif
          // Lift only the trailing ends of the Empress's robe. Pin the sash
          // and let each gore catch the ascending current at a different time.
          if(updraft.x>0. && swatch.x==${sockets.indexOf('hips')}. && position.y<-.12 && swatch.y<60.){
            float lift=smoothstep(.12,.74,-position.y)*updraft.x;
            float wave=sin(7.*position.x+updraft.y*6.+3.*position.z);
            point.x+=lift*(position.x*.39+.062*wave);
            point.y+=lift*(.18+.124*wave);
            point.z-=lift*(.153-.085*wave);
          }
          // Ivory on the hood: reserve the outer ends for oblique views.
          // Compensate foreshortening along the mask surface, not in screen
          // space: the cut still pitches with the head and hides in profile.
          if(swatch.z<0.){
            vec3 eye=normalize(-(modelViewMatrix*joint)[3].xyz);
            float side=dot(eye,normalize(mat3(modelViewMatrix)*joint[0].xyz));
            float width=min(1.,.65*inversesqrt(max(.38,1.-side*side*1.16)));
            point.x*=width;
            point.z+=swatch.z*(point.x*point.x-position.x*position.x);
          }
          if(swatch.y==9. && swatch.z>0.) point.xy*=1.+tension*(1.-smoothstep(.19,.31,position.z))*3.4;
          vec3 p=(joint*vec4(point,1.)).xyz;
          #ifdef PLAYER_INK
            // Lift the torn hip tips into the wake, keeping the belt fixed.
            if(swatch.x==${sockets.indexOf('hips')}. && point.y<0.) {
              float wake=stride*smoothstep(0.,.35,-point.y);
              p.y+=.16*wake;
              p.z-=.17*wake;
              if(swatch.y==0. || swatch.y==72.) {
                bool left=point.x>0.;
                vec3 outward=sign(point.x)*joint[0].xyz-1.25*joint[2].xyz;
                p=clearWrap(p,left?sockets[${sockets.indexOf('thighL')}]:sockets[${sockets.indexOf('thighR')}],outward,.12);
                p=clearWrap(p,left?sockets[${sockets.indexOf('shinL')}]:sockets[${sockets.indexOf('shinR')}],outward,.078);
              }
            }
            // A pair of calligraphic tips on each sleeve and shin. Carry
            // roots on the animated bone; point the tuft along the wake
            // instead of flipping through the limb as a knee straightens.
            if(swatch.y==73.) {
              float anchor=swatch.x==${sockets.indexOf('shinR')}. || swatch.x==${sockets.indexOf('shinL')}. ? .154 : .068;
              vec3 root=(joint*vec4(0.,anchor,0.,1.)).xyz;
              float curl=.039*sin(3.14159*uv.y);
              p=root+stride*vec3(point.x,point.y-anchor+curl,point.z*2.);
            }
            // Only detached drops move in time. Grow them from the tail,
            // then draw them to a point before wrapping back to the hem.
            if(swatch.x==${sockets.indexOf('hips')}. && swatch.y>=80.) {
              float id=swatch.y-80.;
              float t=fract(3.1*updraft.y+.29*id);
              float side=mod(id,2.)*2.-1.;
              float size=stride*(1.35-.19*id)*smoothstep(.0,.12,t)*(1.-smoothstep(.44,.96,t));
              vec3 root=(joint*vec4(side*.17,-.14,-.17,1.)).xyz;
              p=root+size*point+vec3(side*(.03+.11*t),-.11+.17*id*t-.45*t*t,-.18-.8*t);
            }
            // The shoulders turn much farther than the lower spine in a cut.
            // Fit the yoke between the actual sleeve roots, then tuck the
            // collar under the wraps. Use only the hip origin during slides.
            if(swatch.x==${sockets.indexOf('chest')}.) {
              vec3 left=sockets[${sockets.indexOf('upperL')}][3].xyz;
              vec3 right=sockets[${sockets.indexOf('upperR')}][3].xyz;
              vec3 neck=sockets[${sockets.indexOf('neck')}][3].xyz;
              vec3 waist=sockets[${sockets.indexOf('hips')}][3].xyz;
              vec3 across=normalize(left-right);
              vec3 front=normalize(cross(across,joint[1].xyz));
              mat3 yoke=mat3(across,cross(front,across),front);
              vec3 centre=.5*(left+right);
              vec3 fit=centre+length(joint[1].xyz)*yoke*vec3(point.x,point.y-.38,point.z-.014);
              fit+=smoothstep(.38,.49,point.y)*(neck-centre-.085*yoke[1]);
              float turn=smoothstep(.06,.38,point.y);
              p=mix(p,fit,turn);
              clothNormal=mix(clothNormal,transpose(mat3(joint))*yoke*clothNormal,turn);
              p+=(1.-smoothstep(-.05,.19,point.y))*(waist-(joint*vec4(0.,-.118,.014,1.)).xyz);
            }
          #endif
          #ifdef SORCERER
            if(swatch.x==${sockets.indexOf('topString')}.) {
              p-=staffPlane.xyz*min(0.,dot(staffPlane,vec4(p,1.)));
            } else if(weave.w>0.) {
              // The falling arms fold against the ribs. Slide the loose
              // cuff over the torso without moving the wrist or the palm.
              vec3 hip=sockets[${sockets.indexOf('hips')}][3].xyz;
              vec3 spine=sockets[${sockets.indexOf('neck')}][3].xyz-hip;
              float h=clamp(dot(p-hip,spine)/max(.001,dot(spine,spine)),0.,1.);
              vec3 radial=p-(hip+h*spine);
              p+=radial*max(0.,.155/max(.001,length(radial))-1.);
            }
          #endif
          #ifdef TEMPLE
            if(swatch.y==${steel}. || swatch.y==${templeStroke}.) {
              mat4 blade=sockets[${sockets.indexOf('sword')}];
              mat4 edge=sockets[${sockets.indexOf('offhand')}];
              bool ink=swatch.y==${templeStroke}.;
              float span=length(edge[2].xyz);
              st.y=ink?position.z*span:(position.z-${masterPointZ})*length(blade[2].xyz);
              // Keep a full-width root. In the last few cm of retraction
              // slide it one ring back so the ink forms the resting point.
              // At zero span the last steel triangle takes over exactly.
              if(ink || uv.y==1.) {
                if(span>0.) {
                  float close=1.-smoothstep(0.,.09,span);
                  float t=ink?position.z:0.;
                  vec2 radius=position.xy*mix(vec2(1.),vec2(${lastSection.depth},${lastSection.width}),close);
                  vec3 inset=vec3(0.,${lastSection.y},${lastSection.z})*(close*(1.-t));
                  p=edge[3].xyz+edge[2].xyz*t+mat3(blade)*(inset+vec3(radius,0.));
                  st.y+=inset.z*length(blade[2].xyz);
                } else if(!ink) p=blade[3].xyz+blade[2].xyz*position.z;
              }
            }
          #endif
          vec3 norm=normalize(mat3(joint)*clothNormal);
          #ifdef TEMPLE
            ${shatter}
          #endif
        #endif
        n=mat3(modelMatrix)*norm;
        #ifdef HULL
          #ifdef PLAYER_INK
          if(swatch.x!=${sockets.indexOf('hood')}. && swatch.x!=${sockets.indexOf('neck')}. && swatch.x!=${sockets.indexOf('sword')}. && swatch.x!=${sockets.indexOf('sash')}.) {
            float taper=.54+.46*smoothstep(0.,.29,min(uv.y,1.-uv.y));
            #ifdef USE_SKINNING
              taper=.58-.44*smoothstep(1.14,1.35,position.y)*(1.-smoothstep(.26,.46,abs(position.x)));
            #else
              if(swatch.x==${sockets.indexOf('upperL')}. || swatch.x==${sockets.indexOf('upperR')}.)
                taper*=.14+.86*smoothstep(.025,.16,position.y);
              if(swatch.x==${sockets.indexOf('chest')}.)
                taper*=1.-.78*smoothstep(.13,.22,abs(position.x));
            #endif
            p+=norm*max(0.,swatch.z)*taper*(1.15-.48*n.y+.13*n.x)*lineWeight;
          } else
          #endif
          {
          float glow=(swatch.y==5. || swatch.y==6. || swatch.y==41. || swatch.y==44.)?charge:0.;
          float pressure=1.36-.65*n.y-.45*dot(n,vec3(-.67,.56,.49));
          float tip=smoothstep(0.,.18,min(fract(uv.y),1.-fract(uv.y)));
          float jitter=.92+.28*sin(position.y*137.+position.x*91.)+.2*sin(position.z*201.);
          // Vary pressure by orientation; split bristles only on trailing edges.
          float drag=smoothstep(-.1,.83,-n.y-.64*n.z);
          p+=norm*(max(0.,swatch.z)*(pressure*(.22+.78*tip)+.82*drag)+glow*.033)*jitter*lineWeight;
          }
        #endif
        vec4 mvPosition=dissolve(modelViewMatrix*vec4(p,1.));
        grazing=abs(dot(normalize(normalMatrix*norm),normalize(mvPosition.xyz)));
        #ifdef HEARTH
          vec3 incident=hearth.xyz-(modelMatrix*vec4(p,1.)).xyz;
          float light=dot(normalize(n),normalize(incident));
          float rim=1.-smoothstep(.05,.62,grazing);
          warmth=hearth.w*smoothstep(-.14,.7,light)*(.32+.91*rim);
        #endif
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:
      common +
      inkWash +
      `
      uniform float tension, fury, secondHalf, gardenDye;
      ${troopWash}
      #ifdef TEMPLE
        uniform float fractureTime;
        uniform vec3 omen;
      #endif
      varying vec3 rest;
      varying vec3 dye,n;
      #if defined(PEONY) && !defined(HULL)
        ${maplePrint}
      #endif
      #ifdef PELT
        uniform vec4 bases[8],axes[8];
      #endif
      void main(){
        #ifdef PLAYER_INK
          // The hood, neck wraps and scabbard share this draw with the garment.
          // Keep those and the blade on the original dry-brush path.
          float socketId=floor(dye.x+.5);
          // Leave the bow, string, arrow and their draw warning on the weapon pass.
          if(socketId<${sockets.indexOf('bow')}. && socketId!=${sockets.indexOf('hood')}. && socketId!=${sockets.indexOf('neck')}. && socketId!=${sockets.indexOf('sword')}. && socketId!=${sockets.indexOf('sash')}.) {
            #ifdef HULL
              if(dye.z<=0.) discard;
              finishInk(vec3(.023,.019,.026));
            #else
              float pigment=floor(dye.y+.5);
              // Body wash is anchored to the painted surface. Long groups
              // of bristles peel into light along the outer sweep; leave the
              // centre of the stroke loaded with almost undiluted ink.
              float sweep=st.x+.038*sin(3.7*st.y)+.03*rest.y;
              vec4 brushInk=texture2D(brush,vec2(sweep*.83,.35*st.y));
              float hair=texture2D(brush,vec2(sweep*4.8,.29*st.y),.35).r;
              float dry=.7*brushInk.r+.3*hair;
              float split=smoothstep(.34,.62,dry+.12*(brushInk.b-.45));
              float value=.021+.035*brushInk.b+.027*dry;
              float rim=1.-smoothstep(.045,.49,grazing);
              float curl=.5+.5*sin(12.57*sweep+3.2*rest.z);
              float fibre=smoothstep(.42,.87,curl+.38*(brushInk.b-.5));
              float lift=rim*(.068+.17*fibre+(.27+.54*fibre)*split);
              #ifdef BASE_SKIN
                // The mannequin shows through in the bends. Limit its rim
                // near the shoulder blades to keep the back continuous.
                float back=smoothstep(1.,1.2,rest.y)*(1.-smoothstep(.21,.37,abs(rest.x)));
                value+=lift*(1.-.94*back);
                if(rest.y<.12) {
                  float toe=abs(abs(rest.x)-.076-.05*rest.z);
                  value+=smoothstep(.095,.166,rest.z)*(.047-.098*(1.-smoothstep(.003,.009,toe)));
                }
              #else
                float tip=smoothstep(.01,.18,st.y)*(1.-smoothstep(.81,.99,st.y));
                float rake=1.-smoothstep(.017,.13,abs(fract(sweep*2.+.24)-.5)+.11*st.y-.08*split);
                value+=lift*(.32+.68*tip)+rake*tip*(.025+.2*split);
                if(pigment==8.) {
                  float wrap=abs(fract(2.21*st.y+st.x)-.5);
                  value+=tip*(1.-smoothstep(.008,.078,wrap))*(.065+.19*split);
                }
                if(pigment==70.) value=.049+.076*dry+.18*split*tip;
                if(pigment==71.) value=.022+.14*dry*(1.-smoothstep(.01,.065,abs(st.y-.57)));
                if(pigment>=80.) value=.018+.04*dry;
              #endif
              vec3 wash=vec3(.984,.97,1.)*value;
              #ifdef RIVAL
                // Load the jacket, not its bindings. Dark shins and cuffs keep
                // the silhouette legible against red leaves and paper snow.
                float grain=brushInk.b-.5;
                float base=clamp(.54+.23*n.y-.19*n.x+.24*grain+.42*(dry-.34),0.,1.);
                #if RIVAL == 2
                  vec3 silk=mix(vec3(.21,.035,.023),vec3(.80,.22,.056),base);
                  vec3 trim=vec3(.66,.356,.107)+.6*value;
                #else
                  vec3 silk=mix(vec3(.33,.012,.039),vec3(1.,.115,.045),base);
                  vec3 trim=vec3(.067,.021,.043)+value*vec3(.73,.19,.18);
                  if(phantom>0.) silk*=vec3(.55,.32,.6);
                  if(echo>0.) silk=mix(vec3(.09,.072,.076),vec3(.79,.68,.45),base);
                  if(snowAssassin>0.) {
                    silk=mix(vec3(.45,.575,.71),vec3(1.,.997,.96),clamp(base+.18,0.,1.));
                    trim=vec3(.07,.124,.20)+.72*value;
                  }
                #endif
                if(gardenDye<0.) troopWash(base,silk,trim);
                #ifdef BASE_SKIN
                  if(rest.y>.57 && rest.y<1.48 && abs(rest.x)<.32) wash=silk;
                #else
                  if(pigment==0. || pigment==72. || pigment==73.) {
                    wash=mix(silk,vec3(.036,.018,.03),smoothstep(.55,.95,rim+.38*grain-.24*split));
                    wash+=.19*value+.11*split*tip;
                    if(snowAssassin>0. && (socketId==${sockets.indexOf('upperL')}. || socketId==${sockets.indexOf('upperR')}.)) {
                      float cuff=abs(rest.y+.31*rest.z-.14+.009*grain);
                      wash=mix(vec3(.028,.036,.064),wash,smoothstep(.009,.016,abs(cuff-.024)));
                    }
                  }
                  if(pigment==70.) wash=trim;
                  if(pigment==8.) {
                    wash+=.08*split+vec3(.054,.045,.054);
                    // White windings over dark undercloth, never a white hood like the assassin's.
                    if(gardenDye==-4.) {
                      float turn=abs(fract(st.y*4.5+st.x)-.5);
                      wash=mix(wash,trim,tip*(1.-smoothstep(.24,.37,turn)));
                    }
                  }
                #endif
              #endif
              finishInk(wash);
            #endif
            return;
          }
        #endif
        #ifdef PELT
          // Exact actor-space cutouts, including triangle interiors at a
          // full-speed swing. Only the King's loose fur pays for this.
          for(int i=0;i<8;i++){
            vec3 d=rest-bases[i].xyz;
            d-=axes[i].xyz*clamp(dot(d,axes[i].xyz)*axes[i].w,0.,1.);
            float seam=dot(d,d)-bases[i].w;
            if(seam<0.) discard;
            if(seam<.029 && i<6){
              float ends=texture2D(brush,st*vec2(2.8,.47),-1.3).r;
              if(seam<.029*(1.-smoothstep(.19,.52,ends))) discard;
            }
          }
        #endif
        // Hollow Ronin: let paper through at tangencies on both passes.
        // Ordered coverage keeps the layers depth-tested in one opaque batch.
        float veil = spectral*(1.-smoothstep(.01,.46,grazing));
        if(veil>0. && fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))))<.72*veil) discard;
        if(dye.y==26.) {
          // Ordered alpha on both passes, preserving depth against the robe.
          float smoke=texture2D(brush,st*vec2(2.5,.74),-.4).b;
          float drift=smoothstep(.27+.36*secondHalf,1.,st.y+.19*(.5-smoke)+.22*(1.-presence));
          if(fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))))<drift) discard;
        }
        #ifdef HULL
          vec4 broken=texture2D(brush,st*vec2(.88,.44),-1.4);
          float glow=(abs(dye.y-5.5)<.6 || dye.y==41. || dye.y==44.)?charge:0.;
          if(dye.z<=0. || (glow<.15 && broken.r+.17*broken.a>.421-.066*n.y)) discard;
          finishInk(mix(mix(vec3(.035,.023,.026),vec3(.42,.78,.92),spectral),vec3(1.,.55,.08),glow));
        #else
          float k=floor(dye.y+.5);
          if(k==99.) {
            if(gardenDye!=1.) discard;
            finishInk(mix(vec3(1.,.58,.66),vec3(1.,.953,.85),smoothstep(0.,.74,st.y)));
            return;
          }
          vec3 N=normalize(n);
          #ifdef TEMPLE
            ${templeWash}
          #endif
          // Bronze gets a broad dark reflection band with a small copper
          // glint, not the linework used for woven fabrics.
          if(k==11. || k==24.) {
            float light=dot(N,normalize(vec3(-.52,.68,.51)));
            float tarnish=texture2D(brush,rest.xy*.42+rest.z*.17).b-.5;
            float bevel=smoothstep(.78,.995,light+.29*tarnish);
            float glint=smoothstep(.89,1.,light-.18*tarnish);
            float edge=k==24.?1.:1.-smoothstep(.04,.21,grazing);
            vec3 metal=mix(vec3(.107,.057,.056),vec3(.366,.185,.113),smoothstep(-.24,.91,light+.58*tarnish));
            metal=mix(metal,vec3(.791,.441,.217),.49*bevel+.27*glint);
            metal=mix(metal,vec3(.99,.681,.371),edge*(.38+.58*bevel));
            finishInk(metal+.158*tarnish+.104*glint);
            return;
          }
          if(k==20. || k==22. || k==23.) {
            // Register irregular islands of dry ink to the simulated locks.
            // No lighting ramp, continuous fibre channel or specular rim.
            vec2 uv=vec2(st.x*.63,st.y*.79);
            vec4 clump=texture2D(brush,uv,-.3);
            vec4 fleck=texture2D(brush,vec2(uv.y*.81,uv.x*2.31+.05*clump.b),-.6);
            float tips=st.y+.19*(clump.b-.5)+.15*(fleck.b-.5);
            float split=.73*clump.b+.27*fleck.b+.136*(fleck.a-.5);
            if(split<.049+.34*smoothstep(.52,1.,st.y)+.18*(1.-smoothstep(0.,.38,grazing))) discard;
            float sun=.042*N.y+.142*(k==23.?1.:k==22.?-.52:0.);
            float patches=smoothstep(.36,.54,split+.066*N.y);
            vec3 tuft=mix(vec3(.153,.077,.059),vec3(.619,.334,.194),clamp(.116+.24*patches+.31*tips+sun+.22*(split-.46),0.,1.));
            float flick=smoothstep(.56,.89,tips)*smoothstep(.59,.83,fleck.b+.143*clump.a+.15*sun);
            ${blossomFur}
            finishInk(mix(tuft,vec3(.933,.642,.328),.71*flick)+.072*(clump.a-.5));
            return;
          }
          // The bristles follow the loft. Cross-grain paper and the broader
          // pool disturb the striations so the stroke breaks rather than shines.
          float tooth=texture2D(brush,st*vec2(.97,.5),-1.75).a-.5;
          vec2 drag=vec2(st.x+.028*sin(5.7*st.y+st.x*4.)+.091*st.y,st.y);
          vec4 mark=texture2D(brush,drag*vec2(1.1,.51),-1.35);
          // Long oblique sweeps across several adjacent muscle groups. The
          // map is registered to the garment before the skeleton moves it.
          vec2 paperUV=vec2(rest.y-.24*rest.x,.8*rest.x+.42*rest.z+.31*rest.y);
          float poolA=texture2D(brush,paperUV*vec2(.127,.42)).b;
          float poolB=texture2D(brush,vec2(paperUV.y-.24*poolA,paperUV.x)*vec2(.18,.076)).b;
          float stain=.74*poolA+.51*poolB-.617;
          float fibre=(mark.r-.39)*.57;
          float grain=.49*tooth+.13*(mark.a-.5);
          float l=.414+.264*dot(N,normalize(vec3(-.56,.78,.42)))+.87*stain+.26*fibre;
          float ramp=texture2D(brush,vec2(clamp(l,.02,.98),drag.x),-3.65).g;
          float v=clamp(ramp*.77+.23*l+.49*fibre+.11*grain,0.,1.);
          float pool=1.-smoothstep(.03,.43, grazing+.14*fibre+.073*grain);
          vec3 paper=vec3(1.,.965,.894), carbon=vec3(.037,.033,.041);
          vec3 ink=carbon+vec3(.117,.114,.113)*v*v+grain*(.052+.075*v);
          vec3 col=ink;
          if(k==1.) col=mix(vec3(.35,.017,.023),vec3(.973,.14,.084),v)+stain*.095;
          if(k==2. || k==6.) col=mix(vec3(.45,.239,.044),vec3(.989,.772,.308),v)+stain*.137;
          if(k==5.) col=mix(vec3(.206,.201,.19),paper,v);
          if(k==8.) col=ink*.61;
          if(k==10.) col=mix(vec3(.025,.106,.323),vec3(.162,.515,.933),v)+stain*.15;
          if(k==12.) col=mix(vec3(.136,.137,.161),vec3(.525,.535,.55),v);
          if(k==13.) col=mix(vec3(.25,.236,.254),vec3(.827,.784,.68),v)+.16*fibre;
          if(k==15.) col=mix(vec3(.93,.188,.018),vec3(1.,.728,.18),v);
          if(k==30.||k==34.) col=vec3(.041,.031,.043)+(k==34.?.41:.17)*vec3(v)+.27*fibre;
          if(k==31. || k==32.) col=mix(vec3(.29,.008,.029),vec3(1.,.086,.048),v+.18*st.y);
          if(k==33.) col=mix(vec3(.61,.26,.049),vec3(1.,.819,.355),v);
          if(k==16.) col=mix(vec3(.248,.012,.055),vec3(.777,.053,.12),v);
          if(k==17.) col=mix(vec3(.181,.324,.467),vec3(.615,.803,.878),v);
          if(k==19.) col=mix(vec3(.068,.094,.16),vec3(.297,.431,.528),v);
          if(k==21.) col=mix(vec3(.47,.26,.111),vec3(.99,.803,.56),v);
          #ifdef SORCERER
            vec3 deep=vec3(.042,.035,.059), silk=vec3(.242,.223,.27);
            float fold=clamp(.21+.74*v+.22*stain+.24*fibre,0.,1.);
            if(k==60.) col=mix(deep,silk,fold);
            if(k==61.) col=mix(vec3(.24,.077,.38),vec3(.61,.306,.84),fold);
            if(k==62.) col=mix(deep*.48,silk,.63*fold);
            if(k==90.) {
              // Four-sided staff blade: worn gilt on the two outer ridges.
              float ridge=abs(fract(st.x*2.+.5)-.5);
              float gilt=1.-smoothstep(.028,.068,ridge+.09*fibre+.05*grain);
              vec3 iron=vec3(.063,.059,.082)+vec3(.21,.202,.23)*fold+.14*fibre;
              vec3 metal=mix(iron,vec3(.71,.51,.24)+.19*fibre,gilt);
              float core=1.-smoothstep(.28,1.,length((rest.xy-vec2(.03,.62))/vec2(.043,.169))+.12*fibre);
              vec3 violet=mix(vec3(.53,.19,1.),vec3(1.,.975,1.),core*smoothstep(.42,1.,charge));
              float heat=smoothstep(.0,.82,charge)*smoothstep(.41,.54,rest.y);
              finishInk(mix(metal,violet,heat));
              return;
            }
            if(k==63.) {
              vec3 wood=mix(vec3(.14,.075,.066),vec3(.54,.34,.20),fold);
              vec3 violet=mix(vec3(.15,.04,.61),vec3(.63,.31,1.),1.-smoothstep(.04,.65,grazing));
              col=mix(wood,violet,charge*smoothstep(.31,.58,rest.y));
            }
            if(k==64.) col=mix(vec3(.91,.72,.42),paper,.31+.53*fold);
            if(k==65.) {
              float core=1.-smoothstep(.18,.48,abs(st.y-.46));
              finishInk(mix(vec3(.62,.31,1.),vec3(1.,.96,1.),core));
              return;
            }
          #endif
          #ifdef PEONY
            ${peonyWash}
          #endif
          #ifdef WANDERER
            ${wandererWash}
          #endif
          if(k==66.) col=mix(vec3(.175,.062,.045),vec3(.612,.232,.119),v);
          if(k==67.) col=mix(vec3(.314,.091,.038),vec3(.791,.333,.15),v);
          if(k==68.) col=mix(vec3(.641,.152,.032),vec3(1.,.468,.106),v);
          if(k==69.) col=mix(vec3(.234,.069,.038),vec3(.614,.278,.119),v);
          #ifdef RIVAL
            // The blade's hood and the archer's hat binding share vermilion, as do the bow and fletching.
            if(gardenDye<0. && k==1. && socketId==${sockets.indexOf('hood')}.) {
              vec3 trim;
              troopWash(.24+.76*v,col,trim);
            }
          #endif
          ${gardenWash(sockets)}
          // Second, broken pass of a nearly dry brush. Reserve paper on the
          // leading edge and leave tiny islands in the dark half-tones.
          float dragline=smoothstep(.445,.61,mark.b+.36*fibre+.127*grain);
          float reserve=smoothstep(.033,.32,fibre+grain*.3)*(.29+.71*dragline);
          vec3 sharedWash=loadInk(rest*1.52,sRGBTransferEOTF(vec4(col,1.)).rgb,sRGBTransferEOTF(vec4(.32*col,1.)).rgb,l,pool);
          col=mix(col,sRGBTransferOETF(vec4(sharedWash,1.)).rgb,.58);
          col=mix(col,paper,reserve*(.17+.83*v)*(k==0.? .18:.28));
          if(pool>.79 && grain+.55*fibre>.24 && n.y<.2) discard;
          col=mix(col,carbon,smoothstep(.215,.48,-fibre-.29*grain)*(.25+.49*dragline));
          col=mix(col,carbon,pool*(k==1.?.63:.85));
          // Larger, irregular flooded regions group individual muscles into
          // one connected ink silhouette instead of a lit mannequin.
          if(k==0.){
            float bloom=smoothstep(.02,.25,stain+.27*fibre+.07*grain);
            col=mix(carbon,col,.28+.63*bloom);
            col+=vec3(.084,.082,.079)*bloom*(.24+.76*v)*(1.-pool);
          }
          float joint=floor(dye.x+.5);
          if(k==1.) {
            // The hood has already taken its seasonal wash. Keep the phantom tint on weapon details.
            if(gardenDye>=0. || joint!=${sockets.indexOf('hood')}.) col*=mix(vec3(1.),vec3(.55,.32,.6),phantom);
            if(echo>0.) col=mix(vec3(.09,.072,.076),vec3(.79,.68,.45),v*.8+.18*fibre)*(1.-.71*pool);
          }
          // Snow silk: cold shadows under a paper-white wash. Keep the
          // black mask, belt, wraps, split cowl and blade dyes untouched.
          if(snowAssassin>0. && (k==1. || (k==0. && (joint==${sockets.indexOf('hood')}. || joint==${sockets.indexOf('neck')}.)))) {
            float light=clamp(.38+.63*v+.24*stain+.31*fibre,0.,1.);
            col=mix(vec3(.42,.51,.60),vec3(1.,.995,.963),light)+.09*grain;
            // A pair of slanted ink bars on each upper sleeve. These
            // use the sleeve's own rest space, never the weapon or skin.
            if(joint==${sockets.indexOf('upperL')}. || joint==${sockets.indexOf('upperR')}.) {
              float cuff=abs(rest.y+.31*rest.z-.14+.009*fibre);
              col=mix(ink,col,smoothstep(.009,.016,abs(cuff-.024)));
            }
            // Leave a dark inner contour even when the distance LOD
            // removes the outer hull. Preserve the broken bristle edge.
            col=mix(col,carbon,smoothstep(.37,.85,pool+.21*fibre));
          }
          if(k==3.) col=vec3(.024,.017,.024)+grain*.014;
          if(k==4.) col=mix(paper,vec3(1.,.83,.44),echo);
          if(k==9.) col=mix(carbon,vec3(.98,.68,.23)+.09*grain,tension*(1.-smoothstep(.21,.46,rest.z)));
          if(k==5. || k==6.) col=mix(col,vec3(1.,.94,.61),charge);
          if(k==7.) col=vec3(.13,.0,.0)+vec3(.64,.034,.015)*exp(-abs(st.y-.48)*10.);
          if(k==14.) col=mix(paper,vec3(1.,.036,.012)+vec3(.2,.41,.19)*pow(1.-abs(st.y*2.-1.),5.),fury);
          if(k==18.) col=vec3(.72,.979,1.);
          if(k==36.||k==38.) col=vec3(.045,.039,.046)+.02*fibre;
          if(k==37.) col=vec3(.094,.084,.095)+.065*fibre;
          if(k==25.||k==37.||k==38.) {
            if(st.y>.91+.17*(mark.b-.41)+.09*sin(st.x*21.+rest.x*13.)) discard;
          }
          if(k==35.) col=vec3(.071,.06,.071)+vec3(.196,.184,.19)*(.126+.69*v+.37*fibre+.22*mark.b);
          if(k==25.||k==26.) {
            col=mix(vec3(.52,.49,.45),paper,clamp(.28+.79*v+.17*fibre,0.,1.));
            if(k==26.) {
              float w=smoothstep(.23,.71,st.y+.16*fibre+.55*(1.-presence));
              col=mix(col,vec3(.455,.867,.965),w);
              if(w>.61 && mark.b+.13*fibre<.26+.62*(1.-presence)) discard;
            }
          }
          if(k>=27. && k<=29.) col=mix(vec3(.225,.65,.896),vec3(.87,.981,1.),grazing*(1.-smoothstep(.18,.56,st.y+.32*fibre)));
          if(k==40. || k==43.) col=vec3(.04,.032,.038)+vec3(.119,.115,.123)*(.28+.45*v+fibre*.44+stain*.5);
          if(k==43.){
            // Thin seams in the lacquer, one broad sweep of leaf up the
            // inside edge, broken by the same paper tooth as the gilt lip.
            float flutes=sin(26.*st.x+.094*fibre);
            col+=vec3(.031,.029,.031)*(.41+.74*flutes+.53*fibre);
            if(st.x+.026*fibre+.011*grain<.164 && st.y>.195 && st.y<.812) k=44.;
          }
          if(k==41. || k==44.) col=mix(vec3(.77,.431,.091),vec3(1.,.794,.3),.39+.44*v+.29*fibre+stain*.51);
          if(k==41.||k==44.||k==2.) col=mix(col,vec3(1.14,.91,.49)+vec3(.28,.24,.32)*fibre,charge);
          if(k==42.) col=mix(vec3(.817,.701,.549),paper,.24+.64*v+.34*fibre);
          // Hollow Ronin after the crossing: frost collects on the split
          // reeds above a broken ink band. Reverse the pale shoulder wash,
          // keeping paper for the eyes, steel and tips of the trailing silk.
          if(secondHalf>0.) {
            vec3 ice=vec3(.46,.86,1.);
            if(k==35. || k==36.) {
              float band=length(rest.xz)+.08*stain+.035*fibre;
              float frost=1.-smoothstep(.72,.79,band)+smoothstep(.91,.97,band);
              vec3 reed=mix(vec3(.29,.45,.54),vec3(.92,.99,1.),.28+.72*v+.44*fibre);
              col=mix(ink,reed,frost*(k==35.?1.:.4));
            }
            if(k==25. || k==26.) {
              float tip=smoothstep(.47,.87,st.y+.33*fibre+.13*stain);
              col=mix(vec3(.023,.04,.094)+vec3(.06,.13,.21)*v,ice,tip*(k==26.?1.:.46));
            }
            #ifdef BASE_SKIN
              // The UAL bind pose lays both hands along the X axis. Lift
              // the knuckles out of the dark mantle without tinting the arms.
              col+=smoothstep(.68,.76,abs(rest.x))*vec3(.22,.37,.43)*(.39+.61*v)*(1.-pool);
            #endif
            if(k==5.) col=mix(vec3(.08,.36,.54),ice,.28+.72*v);
            if(k==12.) col=mix(col,ice,.46);
            if(k==4.) col=vec3(.79,1.,1.);
          }
          col=mix(col,vec3(.58,.872,1.),.45*veil);
          finishInk(col);
        #endif
      }`,
  });
  Object.assign(mat.uniforms, inkUniforms(mat, 0.9, 3));
  if(!hull) lightWash(mat,'cast');
  return mat;
}
