import {look} from '../look/state';
import * as T from 'three';
import { lightWash } from '../look/wash';
import { protectPowder, reserveSurface } from '../look/powder';
import { sightAlpha, sightFragment, sightSelect, sightVertex } from '../ink/sight';
import { riverGeometry } from './river';
import { tributaryWash, type Junction } from './tributary';
import { riverWash, type Mouth } from './confluence';
import type { Crossing } from './toll';
import { capContact, crestWash, feeds, receives } from './falls';
import {clock,season,morning} from './dawn';
import { caneCurve } from './bamboo';
import { TRUNK_COLUMN_HEIGHT } from '../../world/trunks';
import { snowBand, snowGLSL } from './snow';
import { gardenGLSL } from './gardenSeasons';
import { iceWash } from './ice';
import { hallWash } from './courtFloor';
import { keepersWash } from './keepersWash';
import { inkUniforms, inkWash } from '../ink/material';
import { withNib } from '../ink/nib';
import type { Backdrop, Fall, River, Solid } from '../../core/contract';
import { riverSample } from '../../core/physics';
import { Rng } from '../../core/math';
import { brush, dab, pigment, sheet, wash } from '../ink/brush';

/** Registered fields: pooled ink, split bristles, close scuffs and stipple. */
export function inkField(seed: number) {
  const r = new Rng(seed), pool = pigment(seed), c = sheet(512, 512);
  c.fillStyle = '#808080'; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 98; i++) {
    const x = r.range(0, 512), y = r.range(0, 512), size = r.range(16, 128);
    const lean = r.range(-0.85, -0.09) * size, w = r.range(5, 33);
    const seed = r.int(1, 999999);
    for (const dx of [0, x < 220 ? 512 : -512]) for (const dy of [0, y < 220 ? 512 : -512]) {
      // Most wrapped copies miss the sheet. 16 px covers bleed, bend and width.
      if (x + dx + w + 16 < 0 || x + dx + lean - 16 > 512 || y + dy + size + 16 < 0 || y + dy - 16 > 512) continue;
      const q = new Rng(seed);
      c.save(); c.translate(x + dx, y + dy);
      wash(c, q, q.chance(.5) ? '#000' : '#fff', [[0, 0], [w, 4], [lean + w * .4, size], [lean, size]], 5, .28);
      for (let j = 0; j < 9; j++) {
        const d = q.range(-w * .25, w * .43), t = q.range(0, .45), end = t + q.range(.04, .49);
        brush(c, q, d < 0 ? '#000' : '#fff', lean * t + d, size * t, lean * end + d, size * end,
          q.range(.45, 4.5), 0, q.range(-1, 1), q.range(.25, .89));
      }
      c.restore();
    }
  }
  const image = c.getImageData(0, 0, 512, 512);
  c.fillStyle = '#000'; c.fillRect(0, 0, 512, 512);
  // Sideways, split strokes interspersed with clots of ink; wrap their tips.
  for (let i = 0; i < 112; i++) {
    const x = r.range(0, 512), z = r.range(0, 512), seed = r.int(1, 999999);
    for (const dx of [0, -512]) for (const dz of [0, z < 256 ? 512 : -512]) {
      const q = new Rng(seed), length = q.range(8, 93), lift = q.range(-.38, .27);
      const slope = lift * length;
      if (x + dx + Math.max(length, 30) + 5 < 0 || x + dx - 5 > 512
        || z + dz + Math.max(0, slope) + 16 < 0 || z + dz + Math.min(0, slope) - 16 > 512) continue;
      for (let j = 0; j < 7; j++) {
        const from = q.range(0, length * .5), to = q.range(.54, 1) * length, y = z + dz + q.range(-5, 5);
        brush(c, q, '#fff', x + dx + from, y + from * lift, x + dx + to, y + to * lift,
          q.range(.45, 3.7), 0, q.range(-1.2, 1.2), q.range(.25, 1));
      }
      for (let j = 0; j < 9; j++) dab(c, x + dx + q.range(4, 30), z + dz + q.range(-11, 11),
        q.range(.5, 3.8), q.range(.4, 2.1), '#fff', q.range(.5, 1), lift);
    }
  }
  const scuffs = c.getImageData(0, 0, 512, 512);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const i = (x + y * 512) * 4;
    image.data[i] = 128 + 77 * pool(x, y);
    image.data[i + 2] = scuffs.data[i];
  }
  c.putImageData(image, 0, 0);
  const tex = new T.CanvasTexture(c.canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

const uniforms = (field: T.Texture, b: Backdrop) => ({
  ...T.UniformsUtils.merge([T.UniformsLib.fog, T.UniformsLib.lights]), field: { value: field }, sun: { value: new T.Vector3().copy(b.sunDir).normalize() },
});

// The same directional PCF map grounds the river, walkable solids and heightfield.
const shadowVertex = `
  #include <common>
  #include <shadowmap_pars_vertex>`;
const cast = `
  vec4 worldPosition = vec4(p,1.);
  // Welded solids have fragment normals only. Offset the shadow lookup
  // toward the light and above the cap, without moving the visible geometry.
  #ifdef WELDED
    if (abs(finish-8.)<.5) {
      // Contact under the bridge rail needs a different depth offset from
      // vertical masonry. Keep the deck's ordinary, unglazed wash.
      worldPosition.xyz+=vec3(0.,.047,0.)-sun*.073;
      finish=0.;
    } else worldPosition.xyz+=sun*.024+vec3(0.,.014,0.);
  #endif
  vec3 transformedNormal = normalMatrix*normal;
  #include <shadowmap_vertex>`;
const shadowFragment = `
  #include <common>
  #include <packing>
  #include <shadowmap_pars_fragment>
  #include <lights_pars_begin>
  #include <shadowmask_pars_fragment>
  vec3 shadowTint() {
    float range=distance(cameraPosition,p);
    if (range>=32.) return vec3(1.);
    float strength=(1.-getShadowMask())*(1.-smoothstep(21.,32.,range));
    return mix(vec3(1.),vec3(.41,.52,.68),strength);
  }`;

/** Raised crumbs use the floor's paper, shadow map and pooled ink, not a decal atlas. */
export function snowLip(field:T.Texture,b:Backdrop) {
  const material=withNib(new T.ShaderMaterial({
    lights:true, fog:true, uniforms:uniforms(field,b),
    vertexShader:`
      #include <fog_pars_vertex>
      ${shadowVertex}
      attribute float rise;
      attribute vec4 coarse;
      varying float lip;
      varying vec3 p,n;
      void main() {
        float range=distance(coarse.xz,cameraPosition.xz);
        float lod=smoothstep(25.,45.,range);
        p=mix(position,coarse.xyz,lod);
        n=mix(normal,vec3(0.,1.,0.),lod);
        lip=mix(rise,coarse.w,lod);
        // Round off the spiky crumbs first; keep the shoulder continuous.
        float sink=.85*max(lip-.077,0.)*smoothstep(12.,23.,range);
        sink+=max(lip-sink,0.)*smoothstep(35.,80.,range)+.08*smoothstep(64.,80.,range);
        lip-=sink;
        p.y-=sink;
        ${cast}
        vec4 mvPosition=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`
      #include <fog_pars_fragment>
      varying float lip;
      varying vec3 p,n;
      uniform sampler2D field;
      uniform vec3 sun;
      uniform bool inkPass;
      ${shadowFragment}
      void main() {
        vec3 face=normalize(cross(dFdx(p),dFdy(p)));
        vec3 N=normalize(mix(n,face,.34));
        vec3 shadow=shadowTint();
        float grit=texture2D(field,p.xz*.48).g-.5;
        float top=smoothstep(-.04,.16,lip);
        float light=.04+.75*dot(sun,N)+.48*top+.87*grit-.64*(1.-shadow.g);
        vec3 powder=mix(vec3(.29,.413,.57),vec3(1.,.993,.95),smoothstep(.04,1.,light));
        // Feather the feet of the clumps into the snow, not a saw-tooth
        // outline. Small facets read as light and shade past arm's reach.
        float root=smoothstep(.0,.055,lip);
        vec3 chip=powder*(.64+.21*N.y+.22*top+.4*grit);
        gl_FragColor=vec4(mix(vec3(.96,.965,.95),chip,root)*mix(vec3(1.),shadow,.71),inkPass?0.:1.);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  reserveSurface(material,'lip');
  return material;
}

/** Vertex pigment is the base wash. Up-facing surfaces catch paper; the steepest surfaces
 * receive a second, much drier pass. All samples are world-anchored, even on merged props. */
export function washMaterial(field: T.Texture, b: Backdrop, terrain = false, spill?: Fall) {
  const paint=uniforms(field,b);
  if(morning()) Object.assign(paint,{reedLight:look!.enabled,reedClock:clock});
  const material = new T.ShaderMaterial({
    uniforms: paint, vertexColors: true, lights: true, fog: true, defines: terrain ? { TERRAIN: 1 } : { WELDED: 1 },
    vertexShader: `
      #include <fog_pars_vertex>
      ${shadowVertex}
      varying vec3 p,n,tint;
      uniform vec3 sun;
      varying float finish;
      ${sightVertex}
      #if defined(FROST) && defined(WELDED)
        varying float rimHeight,plank,fineEdge;
      #endif
      #ifdef TERRAIN
        #ifdef LAKE_ICE
          attribute vec2 ice;
          varying vec2 freeze;
        #endif
        attribute vec4 paintMix,canopy;
        varying vec4 grove;
        varying vec4 surfaceMix;
      #endif
      #ifdef WALKING_PATHS
        attribute float damp;
      #endif
      #ifdef USE_INSTANCING
        ${caneCurve}
        #if defined(USE_INSTANCING_COLOR) && defined(USE_COLOR_ALPHA)
          attribute vec3 straight;
          attribute vec4 forks;
        #endif
      #endif
      void main(){
        vec4 local=vec4(position,1.);
        tint=color.rgb;
        #ifdef TERRAIN
          surfaceMix=paintMix; grove=canopy;
          #ifdef LAKE_ICE
            freeze=ice;
          #endif
        #endif
        #ifdef USE_INSTANCING
          // Only trunks and canes store a random seed in blue. Moving
          // instance batches (paper charms) need their original pigment.
          #ifdef USE_COLOR_ALPHA
            if (color.a*255.>6.5 && color.a*255.<7.5) local.xyz = caneCurve();
            if (color.a*255.>5.5 && color.a*255.<7.5) tint.b=fract(tint.b+dot(instanceMatrix[3].xz,vec2(.212,.351)));
            #ifdef USE_INSTANCING_COLOR
              if(color.a*255.>5.5 && color.a*255.<6.5 && instanceColor.g<0.) {
                float shape=-instanceColor.g; // positive green is reserved for Sight
                vec2 stroke=shape<1.5 ? straight.xy : shape<2.5 ? forks.xy : forks.zw;
                local.xz=stroke;
                if(position.y>0. && position.y<=1.) {
                  float soil=instanceColor.b, height=instanceMatrix[1].y;
                  // Lift the full-width ring from 1.5 to 2.2 m on sightline
                  // cherries only. Leave the root flare and fork pinned.
                  float lift=soil<0. ? .7 : 0.;
                  if(soil<0.) soil=-1.-soil;
                  local.y=straight.z>=0. ? soil+(straight.z+step(1.5,straight.z)*lift)/height : mix(soil+(${TRUNK_COLUMN_HEIGHT.toFixed(3)}+lift)/height,1.,-straight.z);
                }
              }
              if(instanceColor.r>=1. && instanceColor.r<3.) tint.b=.99*position.y;
              tint.b+=instanceColor.r;
              // Blue on marked run faces is the banner's height above the
              // base in metres. The chalk keeps its size even on 20m cliffs.
              if(instanceColor.b>0. && abs(color.a*255.-15.)<.5 && color.b>.25) {
                float span=length(instanceMatrix[0].xz);
                float along=instanceMatrix[0].z<0. ? .5-position.x : position.x+.5;
                tint.r=along*max(1.,floor(span/3.6+.5))*.2;
                tint.g=.58+(position.y*instanceMatrix[1].y-instanceColor.b)/5.5;
              }
            #endif
          #endif
          local=instanceMatrix*local;
        #endif
        p=(modelMatrix*local).xyz;
        #ifdef TERRAIN
          n=normal;
        #else
          // Interpolate the offset before differentiating. At z=-330 m,
          // adjacent samples on a small stone can differ by only a handful
          // of float ULPs. Keep p in world space for the ink and snow.
          n=p-cameraPosition;
        #endif
        #ifdef USE_COLOR_ALPHA
          finish=color.a*255.;
          #ifdef USE_INSTANCING_COLOR
            if(abs(finish-15.)<.5 && instanceColor.b>0. && color.b>.25) finish=15.25;
            #ifdef DRIFT_LEDGE
              if(abs(finish-7.)<.5 && instanceColor.b>.5) finish=7.25;
            #endif
          #endif
          // Keep the near lamp colour. Far away, let the amber recede into
          // cool glass on the actual pane, still occluded by cane and stone.
          if(abs(finish-64.)<.5) {
            tint=mix(tint,vec3(.16,.18,.19),smoothstep(24.,68.,distance(p,cameraPosition)));
            finish=5.;
          } else if(finish>31.5) finish=31.-floor(finish+.5); // bank stone: mineral wash, dry nib, no roof rim
        #elif defined(WALKING_PATHS)
          finish=damp;
        #else
          finish=0.;
        #endif
        #if defined(FROST) && defined(WELDED)
          // Bit 6 selects a lighter nib without changing the cap's snow rim.
          fineEdge=step(63.5,finish)*step(finish,95.5);
          finish-=64.*fineEdge;
        #endif
        #ifdef USE_COLOR_ALPHA
          if(finish>31.5) finish=31.-floor(finish+.5); // bank stone: mineral wash, dry nib, no roof rim
        #endif
        #if defined(FROST) && defined(WELDED)
          rimHeight=step(15.5,finish);
          finish-=16.*rimHeight;
          // Record the deck before the shadow offset restores its ordinary wash.
          plank=abs(finish-8.)<.5 ? 1. : 0.;
        #endif
        vec4 mvPosition=modelViewMatrix*local;
        gl_Position=projectionMatrix*mvPosition;
        ${sightSelect}
        #include <fog_vertex>
        ${cast}
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      ${morning()?season+'uniform sampler2D reedRoots;':''}
      varying vec3 p,n,tint;
      varying float finish;
      ${sightFragment}
      uniform sampler2D field;
      uniform vec3 sun;
      #ifdef YARD_LAMPS
        uniform vec4 yardLamps; // midpoint on the gallery face, half-spacing
      #endif
      ${shadowFragment}
      ${inkWash}
      ${hallWash}
      #ifdef GARDEN_SEASONS
        ${gardenGLSL}
      #endif
      ${keepersWash}
      #ifdef FORTRESS_SNOW
        uniform sampler2D fortressCeiling;
        uniform vec4 fortressBounds;
      #endif
      #ifdef FROST
        ${snowGLSL}
        #ifdef WELDED
          varying float rimHeight,plank,fineEdge;
          uniform bool inkPass;
        #endif
      #endif
      #ifdef TERRAIN
        varying vec4 surfaceMix;
        varying vec4 grove;
        uniform sampler2D contactMap;
        #ifdef MOURNERS
          uniform vec4 wornOval;
          uniform vec2 cliffRows;
          uniform float cliffEdge[MOURNERS];
        #endif
        #ifdef VALLEY_RIM
          // Broad tilted beds and narrow downward fractures intersect. Use
          // the same pigment pores as the nearby rocks; turn the strokes
          // along the ridge rather than projecting them down from above.
          vec3 strata(vec3 base,vec3 pos,vec3 normal,float grain,float pool) {
            float reach=length(cameraPosition-pos);
            float rise=pos.y-clamp(14.+pos.z*.087,4.,75.);
            float side=smoothstep(55.,131.,abs(pos.x));
            float edge=smoothstep(10.,36.,rise)*smoothstep(20.,77.,reach);
            edge*=mix(.59,.94,side)*(1.-smoothstep(752.,864.,pos.z));
            if(edge<=0.) return base;
            float along=pos.z+.52*pos.x;
            float bed=pos.y+.38*along-3.*sin(.096*along);
            vec3 drag=texture2D(field,vec2(along-.22*pos.y+.28*grain,bed*.2)*.047).rgb;
            float crease=fract(.106*bed+.36*pool+.22*grain+.61*drag.r);
            float lightness=.53*dot(normal,sun)+.43*normal.y+.29*pool+.28*drag.g+.18*grain;
            vec3 value=mix(vec3(.025,.062,.098),vec3(.094,.168,.224),smoothstep(-.28,-.19,lightness));
            value=mix(value,vec3(.22,.32,.39),smoothstep(.22,.31,lightness));
            value=mix(value,vec3(.245,.349,.421),smoothstep(.52,.61,lightness));
            value*=.78+.33*drag.g+.3*grain-.38*drag.b-.32*smoothstep(.84,.99,crease)*drag.g;
            value+=vec3(.12)*smoothstep(.86,.99,crease)*smoothstep(.53,.78,drag.r);
            float cut=along*.27+.066*pos.y+1.08*drag.r+.83*sin(.31*along+.03*pos.y)
                     +.36*cos(.63*along)+.13*sin(pos.y*.25)+.1*grain;
            float tooth=abs(fract(cut*.56)-.6);
            float flake=fract(bed*.19+.14*floor(cut)+.2*grain+.22*drag.r);
            float mark=smoothstep(.43,.71,drag.g+.6*grain+.28*tooth);
            value*=mix(.64,1.07,smoothstep(.03,.22,tooth+.22*grain+.12*drag.g));
            value*=.87+.18*mark-.46*smoothstep(.81,.97,flake)*mark;
            value+=vec3(.052,.071,.086)*mark*step(.70,drag.r);
            // Keep dark tips, dissolve the feet of the same crags into paper.
            float vapor=1.-smoothstep(17.,62.,rise+15.*pool+6.*grain+7.*sin(along*.123));
            float air=1.-.989*exp(-.0000053*reach*reach);
            value=mix(value,vec3(.89,.915,.91),air+(.41*vapor+.07*side)*(1.-air));
            return mix(base,value,edge);
          }
        #endif
        ${iceWash}
        #if defined(GORGE) || defined(CANE_FLOOR)
          uniform bool inkPass;
        #endif
        #ifdef CANE_FLOOR
          uniform vec4 caneBounds;
          uniform sampler2D oldPrints;
        #endif
        #ifdef GORGE
          uniform vec3 gorge;
        #endif
        #ifdef SAKURA_MAZE
          uniform vec4 cherryWood;
        #endif
        #ifdef TOLL
          uniform vec2 toll;
        #endif
        #ifdef WALKING_PATHS
          uniform sampler2D pathMap;
          #ifdef GATE_BORDERS
            uniform vec4 bridgeAxis, bridgeEdges;
            uniform float bridgeY;
            // Four dressed blocks per verge. Paint straight on the existing
            // terrain triangles: the border cannot float or form a step.
            vec3 vergeStones(vec3 base,vec3 flags,vec3 point,float grain) {
              vec2 d=point.xz-bridgeAxis.xy, axis=bridgeAxis.zw;
              float along=dot(d,axis), run=abs(along)-bridgeEdges.x;
              float crossRoad=dot(d,vec2(axis.y,-axis.x));
              if(run< -1.45 || run>2. || abs(crossRoad)>2.) return base;
              // Where the high bank cuts diagonally through the sill,
              // return its granite joints along the actual contact line.
              float rise=point.y-bridgeY+.17*max(run,0.);
              if(abs(crossRoad)<bridgeEdges.y && run<1. && rise>=0.) {
                // Where the terrain stands higher still, continue the road
                // flags right up to the slant instead of exposing turf.
                base=mix(flags,base,smoothstep(.48,1.,run));
                float tile=.2-abs(mod(crossRoad+bridgeEdges.y,.4)-.2);
                float key=min(.15-rise,min(rise,tile));
                vec3 lip=mix(vec3(.078,.064,.05),vec3(.52,.49,.41)*(.85+.3*grain),smoothstep(.003,.014,key));
                base=mix(base,lip,1.-smoothstep(.14,.15,rise));
              }
              if(run<0.) return base;
              float bend=along<0.?bridgeEdges.z:bridgeEdges.w;
              float side=abs(crossRoad-bend*run*.5);
              float centre=mix(bridgeEdges.y-.15,1.23,run*.5);
              float edge=.15-abs(side-centre);
              float joint=.25-abs(mod(run,.5)-.25);
              float cut=min(edge,joint)+grain*.01;
              float light=smoothstep(.007,.026,cut)*(1.-smoothstep(.026,.047,cut));
              float shade=.77+.15*mod(floor(run*2.),2.)+.32*grain+.19*light;
              vec3 granite=mix(vec3(.074,.066,.061),vec3(.61,.575,.47)*shade,smoothstep(.006,.018,cut));
              return mix(base,granite,smoothstep(-.009,.0,edge));
            }
          #endif
        #endif
        #if defined(WALKING_PATHS) || defined(KEEPERS)
          // Staggered flags with chipped joints, a pale lip and diluted ink
          // in the recess. Fade the mortar before it becomes subpixel.
          vec3 flagstones(vec2 xz,vec2 tooth,float grain) {
            vec2 uv=xz*vec2(.82,1.45)+.072*(tooth-.5)+grain*.09;
            vec2 aa=fwidth(uv);
            uv.x+=floor(uv.y)*.47;
            vec2 id=floor(uv), q=fract(uv);
            float grey=fract(52.982*fract(dot(id,vec2(.06711,.00584))));
            vec2 cut=min(q,1.-q)*vec2(1.22,.69);
            float join=min(cut.x,cut.y)-.02*max(0.,tooth.g-.42);
            float lip=smoothstep(.01,.042,join)*(1.-smoothstep(.042,.082,join));
            float visible=1.-smoothstep(.085,.46,max(aa.x,aa.y));
            float shade=.91+visible*(.23*(grey-.5)+.21*lip-.69*(1.-smoothstep(.002,.035,join)));
            return vec3(.57,.57,.515)*shade;
          }
        #endif
        #ifdef DRAGON_COURT
          uniform vec3 courtCentre;
          uniform sampler2D courtSeal;
        #endif
        #ifdef WATCH_BASIN
          uniform sampler2D watchLitter;
        #endif
        #ifdef DEN_MAPLE
          uniform vec3 denRoot;
          uniform sampler2D denCarpet;
        #endif
        #ifdef CHERRY_FALL
          uniform sampler2D cherryCarpet;
          uniform vec3 cherryRoot;
        #endif
        #ifdef GLADE
          uniform vec4 glade;
        #endif
        #ifdef REAR_VALLEY
          uniform vec2 rearValley;
        #endif
        uniform bool rawContact;
        uniform vec4 bounds;
      #endif
      void main(){
        #ifdef TERRAIN
          // The averaged normals of a one-cell escarpment leak into the
          // road. Use the real triangle for the bank, preserving soft turf.
          vec3 plane=normalize(cross(dFdx(p),dFdy(p)));
          #ifdef AUTUMN_BANK
            // Soften the staircase in the wash on the far bank, but leave
            // enough of the face normal to show the drop at the lip.
            float shelf=.65*(1.-smoothstep(7.,13.,length(p.xz-vec2(70.,274.))));
            plane=normalize(mix(plane,normalize(n),shelf));
          #endif
          vec3 N=normalize(mix(plane,normalize(n),smoothstep(.38,.9,plane.y)));
        #else
          // The camera translation is constant across a primitive.
          vec3 N=normalize(cross(dFdx(n),dFdy(n)));
        #endif
        #ifdef GARDEN_SEASONS
          vec4 season=gardenAt(p.xz);
        #endif
        float slope=1.-smoothstep(.54,.91,N.y);
        vec2 f=texture2D(field,p.xz*.104).rg;
        #ifdef TERRAIN
          vec3 fine=texture2D(field,p.xz*.187).rgb;
          // An escarpment often joins two grass-painted shelves. Expose
          // bedrock between them without repainting the walkable edges.
          // A stair cut may have grass or snow at both ends like a fall.
          // Only the sheer intervening plane accepts the broken bedrock.
          float cutBank=grove.a*(1.-smoothstep(22.,49.,length(cameraPosition-p)));
          #ifdef DRAGON_COURT
            // Carry the valley's fractured slate and moss over the cuts at
            // the back gate. Masonry belongs to the actual ramparts only.
            vec3 hall=p-courtCentre;
            float rim=smoothstep(9.,15.,hall.z)*(1.-smoothstep(29.,38.,hall.z))
              *(1.-smoothstep(42.,52.,abs(hall.x)))*smoothstep(-.3,.8,hall.y);
            cutBank=max(cutBank,rim);
          #endif
          float cliff=max(surfaceMix.a,cutBank)*(1.-smoothstep(.31,.46,plane.y));
          #ifdef SAKURA_MAZE
            // Keep the sheer toe even where it meets grass. Follow the
            // rock paint up the folded shoulders (>45°), without turning
            // the equally steep, unpainted hills beside them to stone.
            bool cherryCliff=(plane.y<.258819 || (plane.y<.707107 && surfaceMix.b>.01))
              && p.x>=-4. && p.x<=116. && p.z>=-190. && p.z<=-74.;
            #ifdef WOODED_BANK
              // Feather the high shoulder with mineral grain instead of exposing triangle edges.
              float brushEdge=smoothstep(13.,23.,p.y);
              float outcrop=smoothstep(.025,.54,surfaceMix.b+.52*(f.g-.5)+.24*(fine.r-.5));
              if(cherryCliff) cliff=max(cliff,plane.y<.258819?1.:mix(1.,outcrop,brushEdge));
            #else
              if(cherryCliff) cliff=1.;
            #endif
          #endif
          #ifdef MOAT_BANKS
            // The hill eases to 40 degrees below its 4.35 m ledge. Include
            // that last slope and the rounded fort corners in the wet wash;
            // the 27 degree exits and horizontal crest still reject it.
            float wetFoot=1.-smoothstep(4.35,5.6,p.y);
            float moat=surfaceMix.a*(1.-smoothstep(.56,.66,plane.y-.23*wetFoot))
              *step(abs(p.x+6.),25.)*step(abs(p.z+144.),30.);
            N=normalize(mix(N,normalize(n),moat*wetFoot));
            cliff=max(cliff,moat);
            slope=max(slope,moat);
          #endif
          float mineralSlope=slope*max(surfaceMix.b,cliff);
        #else
          float cliff=1.-step(.5,abs(finish-13.));
          float mineralSlope=max(slope,cliff);
        #endif
        if(slope>0.) {
          vec3 weights=N*N; weights*=weights; weights/=dot(weights,vec3(1.));
          #ifdef TERRAIN
            fine=fine*weights.y+texture2D(field,p.zy*.187).rgb*weights.x+texture2D(field,p.xy*.187).rgb*weights.z;
          #endif
          f=f*weights.y+texture2D(field,p.zy*.104).rg*weights.x+texture2D(field,p.xy*.104).rg*weights.z;
        }
        float grain=f.r-.5;
        #ifdef TERRAIN
          vec4 ground=texture2D(contactMap,(p.xz-bounds.xy+grain*.72)/bounds.zw);
          // First frame only if the worker is still packing the mip-ready atlas.
          if(rawContact){
            ground.gb=smoothstep(vec2(.04,.12),vec2(.65,.75),ground.rr-ground.gb);
            ground.r=.27+.73*ground.r*ground.r;
            ground.a=texture2D(field,p.xz*.033+p.y*.014).r;
          }
          // Replace the flat atlas on steep faces with strokes in the
          // tangent planes; otherwise even shadow pools stretch vertically.
          float pool=mix(ground.a-.5,.62*grain+.38*(fine.g-.5),slope);
        #else
          float pool=texture2D(field,p.xz*.033+p.y*.014).r-.5;
        #endif
        float light=dot(N,sun)+grain*.34;
        float facing=abs(dot(N,normalize(cameraPosition-p)));
        vec3 col=tint;
        #ifdef TERRAIN
          // Authored paths replace the old guessed track through each torii.
          #ifdef WALKING_PATHS
            float road=0.;
          #else
            float road=ground.g;
          #endif
          float petals=ground.b;
          float stain=pool+.52*grain+.35*(fine.r-.5);
          float edge=smoothstep(.045,.12,stain);
          float puddle=smoothstep(.08,.34,stain);
          col=mix(col,vec3(.092,.145,.14),.18*edge+.47*puddle);
          col=mix(col,vec3(.89,.717,.5),road*.77);
          col+=max(-.052,-stain*.37);
          float marks=fine.b*(.68+edge*.53)+max(.0,.5-f.g)*.98;
          col=mix(col,vec3(.035,.045,.045),min(.92,marks));
          #ifdef SAKURA_MAZE
            // The old long red strokes are maple litter. In the cherry wood
            // use short pink dabs; reserve the path centre for the clay wash.
            bool cherries=all(greaterThanEqual(p.xz,cherryWood.xy)) && all(lessThanEqual(p.xz,cherryWood.zw));
            if(cherries) {
              vec3 blush=mix(vec3(.78,.24,.31),vec3(1.,.68,.64),fine.g);
              float fleck=smoothstep(.54,.78,fine.g+.46*grain)*smoothstep(.23,.46,f.r);
              col=mix(col,blush,.34*petals*fleck*(1.-slope));
            } else
          #endif
          col=mix(col,vec3(.83,.21,.18),petals*smoothstep(.42,.68,fine.b));
          // Keep the route pale. In the hollows the moss pools in broad,
          // torn islands, breaking into ochre scree at the base of a slope.
          float bank=smoothstep(.018,.19,1.-N.y);
          float lichen=smoothstep(.014,.224,pool-.67*grain+.17*bank+.27*(fine.g-.5));
          float shale=smoothstep(.36,.69,fine.b+.32*f.r);
          col=mix(col,vec3(.084,.156,.086),lichen*(.43+.26*bank)*(1.-road));
          col=mix(col,vec3(.43,.325,.202),bank*shale*.64*(1.-road));
          // The wall takes its material from the same paint as the floor.
          // On an incline wash the ochre and sage more deeply, without
          // replacing painted earth or grass with blue slate.
          vec3 soil=vec3(.376,.31,.215)*surfaceMix.r+vec3(.15,.205,.142)*surfaceMix.g;
          vec3 stone=mix(vec3(.105,.13,.148),vec3(.353,.311,.227),
            smoothstep(.21,.86,f.g+.71*grain+.29*pool));
          vec3 hillside=soil*(.88+.41*grain+.29*pool-.32*marks)+stone*surfaceMix.b;
          float painted=dot(surfaceMix.rgb,vec3(1.));
          col+=slope*(hillside-col*painted);
          // Damp pools of loam in the court, oak-ochre litter below
          // maples. Paint first so paving and powder remain authoritative.
          float apron=grove.a*(1.-slope)*(1.-surfaceMix.b);
          float leaf=grove.r;
          vec3 loam=mix(vec3(.45,.317,.167),vec3(.233,.283,.113),
            smoothstep(-.12,.23,stain+.29*grove.g-.2*leaf));
          loam*=.82+.54*grain+.23*fine.g-.51*marks;
          loam+=vec3(.133,.018,.0)*leaf;
          // A second dry brush at leaf scale, softened by the field mips.
          vec3 dry=texture2D(field,p.xz*vec2(1.61,2.7)+.061*grain).rgb;
          float flecks=smoothstep(.57,.81,dry.g+.44*stain+.25*grain);
          loam*=.73+.59*dry.r-.36*dry.b;
          loam=mix(loam,vec3(.89,.265,.041),flecks*leaf*.85);
          loam=mix(loam,vec3(.79,.421,.339),flecks*grove.b*.75);
          col=mix(col,loam,.77*apron);
          #ifdef GARDEN_SEASONS
            // Let paving, shadow, contact ink and frost all land over the
            // seasonal soil, retaining the fine tooth of the existing wash.
            if(season.a<1.) {
              float clump=smoothstep(-.12,.2,stain+.65*grain+.36*pool);
              float moss=smoothstep(.26,.68,clump+.37*(dry.g-dry.b)+.76*marks);
              vec3 turf=season.r*mix(vec3(.139,.223,.052),vec3(.044,.106,.047),moss)
                       +season.g*mix(vec3(.55,.234,.048),vec3(.214,.092,.038),moss)
                       +season.b*mix(vec3(.39,.525,.165),vec3(.169,.298,.117),moss);
              turf*=.68+.52*dry.r+.43*grain+.27*pool-.36*marks;
              // Break up the drifts with patches of open moss; leave the
              // larger, individually folded leaves to the moving tree batch.
              float dabs=texture2D(gardenStrokes,p.xz*.185+.024*fine.r).r;
              vec3 fallen=season.r*vec3(.53,.42,.079)+season.g*vec3(1.,.35,.014)+season.b*vec3(.95,.54,.59);
              turf+=fallen*(dabs*(1.18-.75*clump)+.23*flecks);
              col+=.94*(1.-slope)*(1.-road)*(turf-(1.-season.a)*col);
            }
          #endif
          #ifdef WATCH_BASIN
            // Wash only the walkable banks. Reuse the river's damp fringe,
            // contact pools and grain; leave the road, cliffs and water alone.
            vec2 insetWatch=vec2(24.,56.)-abs(p.xz-vec2(100.,474.));
            float bankWatch=0., firstSnow=0.;
            vec2 mapleUV=p.xz*.125;
            vec2 dxWatch=dFdx(mapleUV),dyWatch=dFdy(mapleUV);
            if(min(insetWatch.x,insetWatch.y)>0.) {
              // Only a few metres separate the west cliff from the water.
              // Don't let the two feathered edges eat that bank entirely.
              float side=insetWatch.x*(p.x<100.?2.6:1.);
              float bankEdge=smoothstep(0.,3.7,min(side,insetWatch.y)*(1.+.64*stain));
              bankWatch=bankEdge*(1.-slope)*(1.-smoothstep(.88,.99,finish));
              firstSnow=smoothstep(515.,530.,p.z+4.*stain);
              // Leave trampled ochre in camp and thin the drifts at the stair.
              float camp=smoothstep(2.,7.,distance(p.xz,vec2(104.,443.))+2.*stain);
              float stair=smoothstep(10.,16.,distance(p.xz,vec2(108.,514.))+2.*stain);
              float windrow=smoothstep(-.14,.19,pool+.54*grain+.33*(fine.g-.5));
              vec3 humus=mix(vec3(.48,.25,.078),vec3(.19,.083,.028),windrow);
              humus=mix(humus,vec3(.17,.185,.047),.63*lichen);
              humus*=.89+.38*dry.r-.32*dry.b-.41*marks;
              vec4 leaves=textureGrad(watchLitter,mapleUV,dxWatch,dyWatch);
              float gathered=mix(.13,1.,camp*stair)*(.23+.77*windrow);
              humus=mix(humus,leaves.rgb,leaves.a*gathered);
              col=mix(col,humus,.95*bankWatch*(1.-firstSnow));
            }
          #endif
          #ifdef WALKING_PATHS
            // A broad, lighter centre and two broken foot tracks. Perturb
            // pressure, not the lookup coordinates: keep mips stable when
            // the path is viewed almost edge-on through the grove.
            // RG paths sample a zero blue channel. Only the hunt's own
            // earth strokes acquire the grey-blue wash of compressed snow.
            vec4 track=texture2D(pathMap,(p.xz-bounds.xy)/bounds.zw);
            float furrowMask=smoothstep(.01,.28,track.r);
            track.r=max(track.r,track.b);
            float weight=max(track.r,track.g);
            float tooth=.63*grain+.42*(fine.r-.5)+.42*(f.g-.5);
            float verge=(1.-smoothstep(.46,.85,track.r))*smoothstep(.01,.3,track.r);
            float grass=verge*smoothstep(.04,.29,stain+.58*tooth+.41*fine.b);
            float mask=smoothstep(.04,.64,weight+tooth*verge-.48*grass);
            float wear=smoothstep(.69,.99,track.r);
            float tread=1.-smoothstep(.014,.056+fwidth(track.r),abs(track.r-.862+tooth*.046));
            #ifdef MOURNERS
              // The path ends inside an open snowfield. Lose the two ink
              // edges before the packed centre, not in a bar across the way.
              vec2 endDelta=p.xz-vec2(105.5,578.);
              float pathEnd=dot(endDelta,endDelta);
              tread*=smoothstep(4.,16.,pathEnd);
              mask*=smoothstep(.36,10.,pathEnd);
            #endif
            float water=clamp(finish+.36*pool+.21*grain,0.,1.);
            // Let the ochre wash skip over damp patches and broken leaf
            // shadows. Retain a worn spine without a continuous bright stripe.
            float scuff=smoothstep(.02,.24,stain+.51*tooth+.27*(fine.g-.5));
            vec3 clay=mix(vec3(.48,.289,.147),vec3(.785,.535,.304),wear*(1.-.62*scuff));
            clay*=.91+.17*tread-.33*fine.b+.41*tooth-.33*water-.3*scuff;
            clay=mix(clay,vec3(.118,.166,.053),grass*.84);
            // The snow road is a shallow bed in the powder, not the pair
            // of parallel earth ruts. Reserve the undisturbed snow below.
            float coldWay=smoothstep(.0,.12,track.b);
            mask*=1.-coldWay;
            vec3 flags=flagstones(p.xz,fine.rg,grain);
            float mortar=apron*(1.-smoothstep(.36,.81,track.g));
            flags*=1.-mortar*vec3(.23,.26,.41)*(.69+.72*stain);
            vec3 surface=mix(clay,flags,smoothstep(.04,.51,track.g));
            #ifdef DEN_WAY
              // Warm the existing turf, preserving its dappled shade and
              // letting green flecks break through the pressed centre.
              float bent=ground.g*(1.-slope)*(.73+.24*dry.r-.4*shale);
              col=mix(col,col*vec3(1.56,.88,.62)+vec3(.046,.014,.0),bent);
            #endif
            col=mix(col,surface,mask);
            #ifdef GATE_BORDERS
              col=vergeStones(col,flags,p,grain);
            #endif
            #ifdef TOLL
              // Keep the ochre line continuous through the dark reeds. Let
              // the track dissolve once more on the sunlit far bank.
              vec2 bend=(p.xz-toll)*vec2(.033,.041);
              float nearBank=(1.-smoothstep(.49,1.44,dot(bend,bend)))*smoothstep(.04,.46,bend.x);
              col*=1.-nearBank*(1.-mask)*vec3(.27,.23,.31)*(.91+.79*grain);
              col+=nearBank*vec3(.19,.078,.015)*mask*wear;
            #endif
            // Retain grounded rock contacts without blackening the road
            // under the long ambient shadows of the entire bamboo screen.
            col*=mix(ground.r,.72+.28*ground.r,mask);
          #else
            col*=ground.r;
          #endif
        #endif
        float nib=1.;
        vec3 shadow=shadowTint();
        float level=clamp(.67+light*.56-(1.-shadow.g)*.73,0.,1.);
        #ifdef TERRAIN
          vec3 paperInk=loadInk(p*.155,col,col*vec3(.52,.60,.74),level,(1.-facing)*slope);
          #ifdef DEN_MAPLE
            vec3 litter=p-denRoot;
            if(dot(litter,litter)<289.) {
              vec4 print=texture2D(denCarpet,.5+litter.xz/34.);
              float dry=1.-smoothstep(.12,.68,abs(litter.y));
              paperInk=mix(paperInk,print.rgb*(.62+.54*level+.32*grain),print.a*dry);
            }
          #endif
          #ifdef CHERRY_FALL
            vec3 fallen=p-cherryRoot;
            if(dot(fallen,fallen)<225.) {
              vec4 blossom=texture2D(cherryCarpet,.5+fallen.xz/30.);
              float floorPetals=1.-smoothstep(.16,.64,abs(fallen.y));
              paperInk=mix(paperInk,blossom.rgb*(.53+.58*level+.32*grain),blossom.a*floorPetals);
            }
          #endif
          #ifdef GLADE
            // A broken wash of spent petals; folds in the turf catch the
            // same long bands as the loose petals in the wind buffer.
            vec2 root=p.xz-glade.xy;
            if(dot(root,root)<96.) {
              float shade=1.-smoothstep(2.,9.7,length(root)+1.7*grain);
              float drift=root.y-.57*sin(root.x*1.25)+.36*root.x;
              float swath=smoothstep(.02,.66,cos(2.5*drift)*.41+grain+.73*(fine.g-.5)+.12);
              paperInk*=1.-shade*vec3(.19,.33,.17);
              paperInk=mix(paperInk,vec3(.77,.29,.32)*(.87+.44*grain),.68*shade*swath);
            }
            vec2 ash=p.xz-glade.zw;
            if(dot(ash,ash)<25.) {
              float r=length(ash)+.58*grain+.25*(fine.g-.5);
              float ring=smoothstep(1.27,1.68,r)*(1.-smoothstep(2.,2.48,r));
              float worn=1.-smoothstep(1.3,3.68,r);
              vec3 earth=mix(vec3(.064,.031,.029),vec3(.39,.208,.099),smoothstep(.49,1.78,r));
              float scuff=1.-smoothstep(.015,.1,abs(r-2.36+.09*fine.r));
              paperInk=mix(paperInk,earth*(.63+.92*grain+.45*pool+.52*ring),.91*worn);
              paperInk*=1.-.36*scuff*smoothstep(.34,.6,fine.g);
            }
          #endif
        #else
          if (finish>8.5) col.r=.165;
          float grey=dot(col,vec3(.27,.63,.10));
          if(col.r < col.g*3. || col.r < .18) col=mix(vec3(grey)*vec3(.94,.98,1.),col,.21);
          vec3 paperInk=loadInk(p*.32,col,col*vec3(.27,.34,.42),level,1.-facing);
          if(finish<.5 && N.y>.88) {
            // Broad horizontal landings need a lower-frequency mineral wash
            // than vertical faces, not high-contrast crosshatching at grazing angles.
            vec3 wet=col*(.81+.23*level+.34*pool+.24*grain);
            paperInk=mix(paperInk,wet,.68);
          }
          float streak=texture2D(field,p.xy*vec2(.64,.069)+p.zy*vec2(.6,.012)).g;
          paperInk*=1.-.89*smoothstep(.06,.25,.5-streak+.34*pool)*slope;
          float across=p.x+p.z;
          #ifdef KEEPERS
          if(finish< -7.5) {
            paperInk=stonePaving(p,N,grain,pool);
          } else if(finish< -6.5) {
            // The cover's baked patina follows the dipping beds and shaded
            // face. Ordinary bank and crossing stones keep their own wash.
            vec2 stain=texture2D(field,.32*p.xz+vec2(.19,-.23)*p.y).rg;
            float height=clamp((p.y-pagodaFoot.y)*.52,0.,1.);
            float moss=smoothstep(.52,.79,.49*N.y+.48*height+.84*(stain.g-.5)+.72*grain+.44*pool);
            float bed=1.;
            if(tint.b>.6) {
              moss=smoothstep(.46,.92,tint.g+.21*N.y+.63*(stain.g-.5)+.55*grain+.31*pool);
              bed=.38+1.12*tint.r;
            }
            vec3 rock=mix(vec3(.108,.117,.139)*bed,vec3(.144,.181,.044),moss);
            paperInk=rock*(.39+.47*stain.r+.53*level+.47*pool+.63*grain);
          } else if(finish< -5.5) {
            paperInk=blockFace(p-pagodaFoot,N,grain,pool);
            nib=.64;
          } else
          #endif
          if(finish<-.5) {
            // Tilted mineral bands across the bank, not vertical streaks
            // around each cylinder. Lift the dry nib at the pale crown.
            float wash=(finish< -4.5?.08+.6*tint.b:tint.g)+.22*pool+.27*grain;
            float crown=smoothstep(.27,.64,wash+.12*facing);
            float cheek=smoothstep(.18,.77,max(facing,N.y)+.32*pool+.21*grain);
            float bed=.84*p.y+.37*p.x-.41*p.z+.29*abs(fract(.8*across)-.5)+.32*pool+.07*grain;
            float seam=fract(bed),aa=min(.15,fwidth(bed));
            float lip=smoothstep(.43,.49+aa,seam)*(1.-smoothstep(.51,.67+aa,seam));
            float split=1.-smoothstep(.006,.032+aa,abs(seam-.44));
            float tone=(.13+.64*cheek+.23*crown)*(.48+.42*level+.3*grain+.23*seam);
            vec3 stone=mix(vec3(.043,.058,.067),vec3(.57,.595,.58),crown)*tone;
            vec2 strata=vec2(.52*p.x+.38*p.z-.19*p.y,bed*.64);
            vec3 patina=texture2D(field,strata*.36).rgb;
            float moss=smoothstep(.53,.79,patina.g+.41*grain+.12*cheek);
            paperInk=mix(stone,vec3(.14,.18,.081),.69*moss)*(.55+.69*patina.r+.58*grain);
            paperInk+=vec3(.19,.177,.132)*lip*smoothstep(.1,.73,wash);
            // Interlocking, dipping slabs. The same fracture crosses the
            // sloping cheek and the standing surface without a UV seam.
            float ledge=.74*p.y-.31*p.x+.42*p.z+.36*abs(fract(strata.x*.8)-.5)+.38*patina.g+.08*grain;
            float joint=fract(ledge), blur=min(.1,fwidth(ledge));
            float fissure=1.-smoothstep(.003,.023+blur,abs(joint-.46));
            float plate=smoothstep(.46,.52+blur,joint)*(1.-smoothstep(.51,.91,joint));
            float broken=smoothstep(.34,.67,patina.r+.54*grain+.13);
            paperInk*=.66+.48*joint+.38*plate;
            paperInk+=vec3(.13,.123,.097)*plate*broken;
            paperInk*=1.-.9*fissure*broken;
            paperInk*=1.-.83*split*smoothstep(-.22,.18,pool+grain);
            if(finish< -1.5) {
              // Weathered banks: a sloping split severs the pale rim and
              // continues through both cheeks. Keep the walking disc whole.
              float shear=.63*p.x+.83*p.z-.36*p.y+.27*patina.b+.19*abs(joint-.46);
              float cut=fract(shear),aw=min(.1,fwidth(shear));
              float crack=smoothstep(.002,.029+aw,abs(cut-.49));
              float face=fract(.71*floor(shear+.51)+.43*floor(ledge+.54));
              float ledgeLight=.24+.71*face+.34*smoothstep(.48,.8,joint);
              float undercut=smoothstep(.29,.54,joint)*smoothstep(.26,.7,patina.r);
              paperInk*= (.33+.67*crack)*(.28+.72*joint+.57*ledgeLight);
              paperInk=mix(paperInk,vec3(.051,.087,.031)*(.6+.6*face),undercut*.67);
              paperInk+=vec3(.26,.236,.197)*plate*ledgeLight*(1.-smoothstep(.54,.68,joint));
            }
            if(finish< -2.5) {
              // Single cleft continuing over the crown, then branching
              // through the mineral beds. Keep its dark centre at distance.
              float fault=tint.r-.56+.13*abs(tint.b-.62)+.128*abs(fract(2.8*tint.b+.13)-.5)+.052*(patina.b-.5)+.009*grain;
              float branch=fault+.46*(tint.b-.57)+.04*(patina.g-.5);
              float cut=min(abs(fault),abs(branch)*1.78+max(0.,.54-tint.b));
              float width=min(.016,fwidth(fault));
              float core=1.-smoothstep(.006,.014+width,cut);
              float rim=1.-smoothstep(.003,.012+width,abs(fault-.018));
              paperInk+=vec3(.27,.24,.19)*rim;
              paperInk*=1.-.985*core;
            }
            // Shrine stele: the cord crosses the slanted fault planes, with
            // green stain below and pale blue-grey mineral above.
            if(finish< -4.5) {
              float u=tint.g-.5, v=tint.b;
              float foot=1.-smoothstep(.33,.59,v+grain*.21+.35*(patina.r-.5));
              paperInk=mix(paperInk*vec3(.78,.94,1.13),vec3(.11,.153,.044)*(.8+grain),.71*foot);
              // The old shimenawa has sunk into the stone. Lay its twisted
              // straw strands and two paper streamers into the same surface.
              float cord=tint.b-.585-.078*u*u+.007*grain;
              float braid=fract(u*24.-cord*17.);
              vec3 straw=mix(vec3(.085,.048,.022),vec3(.57,.366,.135),braid);
              paperInk=mix(paperInk,straw,1.-smoothstep(.012,.018,abs(cord)));
              float ribbon=abs(abs(u)-.21+.034*step(.055,-cord)-.027*step(.091,-cord));
              if(cord<-.011 && cord>-.129 && ribbon<.024) paperInk=vec3(.87,.875,.79)*(.91+grain);
            }
            nib=mix(.89,.06+.38*split,smoothstep(.12,.4,wash+.36*(patina.g-.5)));
          } else if(finish>.5 && finish<1.5) {
            // Lime plaster: tea stains and thin runnels, not the mineral wash.
            float stain=smoothstep(.49,.76,streak+.5*pool+.21*grain);
            if(tint.r<.12) {
              // Sill: tint.g is local course height on each wall run.
              float ivy=1.-smoothstep(.24,.67,tint.g-.4*grain-.38*pool-.52*stain);
              float joint=fract(p.y*2.6+.09*grain);
              float cut=smoothstep(.014,.041+fwidth(p.y)*3.,joint);
              vec3 base=mix(vec3(.108,.103,.091),vec3(.347,.31,.224),streak);
              paperInk=mix(base,vec3(.111,.153,.044),ivy*.89)*(.36+.88*level+.56*grain)*(.48+.52*cut);
            } else if(tint.r<.42) {
              // Glazed barrel ends and the shadow below the round tiles.
              float u=across*3.35;
              vec2 end=vec2(fract(u)-.5,(tint.g-.53)*.76);
              float aa=min(.48,fwidth(u));
              float roll=1.-smoothstep(.26,.31+aa,length(end));
              float lip=1.-smoothstep(.014,.063+aa,abs(length(end)-.24));
              float light=.48+.46*tint.g+.23*grain+.17*level;
              float ridge=smoothstep(.78,.94,tint.g);
              paperInk=vec3(.07,.088,.096)*light*(.68+.46*roll+.41*lip+.34*ridge);
            } else if(tint.r<.84) {
              paperInk=mix(paperInk,vec3(.92,.81,.66),.54+grain*.36)*(1.-.48*stain);
              paperInk*=vec3(1.,.962,.87);
            } else paperInk=mix(paperInk,vec3(.92,.81,.66),.44+grain*.36)*(1.-.35*stain);
          } else if(finish>1.5 && finish<2.5) {
            vec2 panel=vec2(across*4.7,p.y*3.55);
            vec2 spacing=abs(fract(panel)-.5);
            vec2 rail=smoothstep(vec2(.042),vec2(.048)+fwidth(panel)*.67,spacing);
            paperInk=mix(vec3(.031,.024,.022),tint*(.84+grain),rail.x*rail.y);
          } else if(finish>2.5 && finish<3.5) {
            float fibers=texture2D(inkMap,vec2(p.y*.14,across*1.38)).g;
            paperInk=mix(paperInk,tint,.45)*(.35+1.14*fibers+.37*streak);
          } else if(finish>3.5 && finish<4.5) {
            float rib=abs(fract(p.x*2.71+.035*grain)-.5);
            float edge=1.-smoothstep(.02,.065+fwidth(p.x)*2.71,rib);
            float scuff=texture2D(field,p.zx*vec2(.11,.48)).b;
            paperInk*=1.26-.83*edge-.61*scuff;
            paperInk+=.09*smoothstep(.24,.58,streak)*scuff;
          } else if(finish>14.5) {
            if(tint.b<.25) {
              // Keep a little of the silhouette nib between rows, not a
              // heavy black outline around each blade of ripening rice.
              float gold=smoothstep(.56,1.1,tint.g+.22*tint.r+.24*grain);
              paperInk=mix(vec3(.067,.174,.035),vec3(.69,.59,.113),gold);
              paperInk*=.72+.27*shadow.g+.39*grain;
              nib=.18;
            } else {
              bool rock=tint.b<.75;
              vec3 wall=rock?vec3(.16,.196,.19):vec3(.46,.434,.352);
              float runnel=texture2D(field,vec2(across*.24,p.y*.071)).b;
              paperInk=wall*(.68+.42*level+.3*grain-.5*runnel+.43*pool);
              if(rock) {
                // Oblique shale beds, undercut shelves and a second family
                // of vertical breaks. The fractures continue over the top;
                // only the paint breaks, never the wall-run contact plane.
                vec2 bed=vec2(.33*across+.14*p.y,.69*p.y-.23*across);
                // Fault bands break and rejoin across the slot, rather than
                // running in a grid of equally sized, fully outlined blocks.
                float slot=step(15.125,finish);
                vec3 vein=texture2D(field,vec2(across*.052,p.y*.091)).rgb;
                bed+=slot*vec2(.83*vein.r+.25*vein.b,.91*vein.g-.46*vein.r);
                vec3 stain=texture2D(field,bed*.27).rgb;
                float dip=bed.y+.42*stain.g+.38*abs(fract(bed.x)-.5)+.09*grain;
                float seam=fract(dip), blur=min(.13,fwidth(dip));
                float lip=smoothstep(.43,.49+blur,seam)*(1.-smoothstep(.5,.73,seam));
                float joint=smoothstep(.003,.036+blur,abs(seam-.44));
                float strike=bed.x+.24*abs(fract(bed.y*.76)-.5)+.37*stain.r+.04*grain;
                float crack=smoothstep(.003,.029+min(.1,fwidth(strike)),abs(fract(strike)-.55));
                float flake=fract(floor(strike+.45)*.627+floor(dip+.56)*.393);
                float crest=(tint.b-.42)*3.23+.54*(stain.g-.5)+.36*(flake-.5);
                float shelf=smoothstep(.1,.65,crest)+.45*lip;
                vec3 slate=mix(vec3(.025,.032,.038),vec3(.31,.32,.30),.21+.43*flake+.26*seam+.27*shelf);
                float moss=smoothstep(.51,.77,stain.g+.27*pool+.31*grain+.26*lip+.16*shelf);
                paperInk=mix(slate,vec3(.078,.117,.036),moss*.87)*(.46+.61*level+.36*grain+.39*pool-.31*runnel);
                paperInk+=vec3(.17,.157,.12)*lip*(.36+.85*stain.r);
                float broken=slot*smoothstep(.3,.61,vein.b+.29*stain.r);
                paperInk*=mix(.19+.81*joint,1.,broken*.86)*mix(.3+.7*crack,1.,slot-broken)*(.55+.53*smoothstep(-.21,.12,crest));
                if(slot>.5) {
                  float damp=1.-smoothstep(-.15,1.4,tint.g+.49*vein.g);
                  paperInk=mix(paperInk,vec3(.032,.072,.079),damp*.68);
                  paperInk*=.74+.48*vein.g;
                }
              }
              // Load the brush at the heel; lift it to a split, dry point.
              // Coordinates follow either long face regardless of rotation.
              float u=tint.r*(rock?5.:3.);
              float seed=fract(floor(u)*.618+.13);
              float t=fract(u)+.028*grain;
              float h=tint.g-(rock?.58:.405)-.078*(seed-.5)-.044*t*t;
              float pressure=smoothstep(.035,.155,t)*(1.-smoothstep(.19,.91,t));
              float tooth=texture2D(field,vec2(across*.083,h*4.6)).r;
              float bristles=texture2D(field,vec2(across*.19,h*15.6)).g;
              float v=h+.023*grain+.017*(tooth-.5)-.014*sin(t*6.);
              float body=.049*pressure-abs(v);
              float split=.008*pressure-abs(v+.057-.033*t);
              float aa=min(.018,fwidth(h));
              float mark=smoothstep(.0,.006+aa,max(body,split));
              mark*=smoothstep(.16,.61,.37*tooth+bristles+.22*pressure-.29*t);
              paperInk=mix(paperInk,vec3(.95,.857,.624),mark);
            }
          } else if(finish>13.5) {
            // Split the run plane into tilted, interlocking plates. Project
            // through both walls and the cap, never restarting at a box seam.
            vec2 bed=vec2(.59*p.x+.68*p.z-.17*p.y,.34*p.y+.29*p.x-.31*p.z);
            vec3 stain=texture2D(field,bed*.099).rgb;
            vec2 q=bed+.43*stain.rg+.14*abs(fract(bed.yx*1.67)-.5);
            // Four jittered corners in parallel. Keep jitter small enough
            // that switching neighbourhoods cannot introduce a new winner.
            vec2 cell=floor(q), uv=fract(q);
            vec4 x=vec4(0.,1.,0.,1.), y=vec4(0.,0.,1.,1.);
            vec4 h=fract((cell.x+x)*.317+(cell.y+y)*.693);
            h=fract(h*(h+17.73));
            x+=.32*(h-.5)-uv.x;
            y+=.32*(fract(h*31.7)-.5)-uv.y;
            vec4 d=x*x+y*y;
            vec2 lo=min(d.xy,d.zw), hi=max(d.xy,d.zw);
            float first=min(lo.x,lo.y), second=min(max(lo.x,lo.y),min(hi.x,hi.y));
            vec4 nearest=step(d,vec4(first));
            vec2 facet=vec2(dot(x,nearest),dot(y,nearest));
            float value=dot(h,nearest);
            float joint=second-first, aa=min(.15,fwidth(joint));
            float lip=smoothstep(.012,.06+aa,joint)*(1.-smoothstep(.061,.22,joint));
            float crack=smoothstep(.004,.027+aa+.051*stain.b,joint);
            float lit=clamp(.39+facet.x*.37-facet.y*.64+.38*value+.46*grain,0.,1.);
            vec3 shale=mix(vec3(.045,.049,.054),vec3(.31,.25,.184),lit);
            float vein=texture2D(field,bed*vec2(.73,.21)+value*.21).b;
            paperInk=shale*(.83+.16*level+.78*pool+.53*stain.g-.44*vein)*(.16+.84*crack);
            paperInk+=vec3(.28,.229,.145)*lip*lit*(.26+.89*stain.r);
            // The thin, broken splinters follow a second family of faults.
            float score=bed.x*1.79+bed.y*.57+.22*abs(fract(bed.y*2.)-.46)+.57*value+.14*grain+.41*stain.g;
            float line=fract(score), width=min(.25,fwidth(score));
            float dry=smoothstep(.37,.77,stain.r+.37*vein+.26*grain);
            paperInk*=1.-.79*dry*(1.-smoothstep(.005,.042+width,line));
            paperInk+=vec3(.16,.136,.094)*dry*smoothstep(.91,.99,line)*(1.-4.*width);
            // Long dipping faults cut through several blocks at once.
            // No local UVs or face normals: the lip runs across the cap,
            // down a riser and out onto the next exposed surface.
            float strike=.28*p.x-.22*p.z+.31*p.y+.26*stain.r;
            float dip=.24*p.x+.17*p.z-.43*p.y+.51*abs(fract(strike)-.5)+.17*stain.g;
            float seam=fract(dip), blur=min(.12,fwidth(dip));
            float drag=smoothstep(.31,.69,stain.r+.24*grain+.16*value);
            float split=(1.-smoothstep(.003,.012+.018*drag+blur,abs(seam-.5)))*(.63+.36*drag);
            float chip=smoothstep(.51,.54+blur,seam)*(1.-smoothstep(.56,.68,seam));
            float crest=tint.b+.58*(value-.5)+.36*(stain.g-.5)+.29*(seam-.5)+.07*grain;
            float crown=smoothstep(.42,.52,crest);
            float cleave=smoothstep(.32,.89,tint.g+.37*grain);
            float flake=.35*tint.r+.26*grain+.4*stain.g+.38*value;
            paperInk*=mix(.36,1.24,smoothstep(.24,.65,flake))*(1.-.67*cleave);
            paperInk*=.39+.67*crown+.34*seam;
            float spall=smoothstep(.43,.47,crest)*(1.-smoothstep(.47,.58,crest));
            paperInk+=vec3(.23,.2,.15)*(chip*drag+.86*spall);
            paperInk*=1.-(.32+.51*drag)*(1.-smoothstep(.005,.037+blur,abs(crest-.415)));
            paperInk*=1.-.94*split;
            // Break the screen-space nib into world-locked strokes. Depth
            // and opacity are unchanged; the post pass reads this channel.
            nib=.77*smoothstep(.54,.76,stain.r+.36*grain+.4*(value-.5))+.22*split;
            shadow=mix(shadow,vec3(.78),.42);
          } else if(finish>12.5) {
            // The projecting rock and the face share the same ink below.
            paperInk=tint*(.41+.72*level+.41*grain);
          } else if(finish>11.5) {
            // Fracture a boulder across the grain, not in concentric rings.
            // Two oblique cuts give each plate a lit cheek and an ink seam.
            vec2 q=tint.gb*2.-1.;
            // A seam belongs to the whole bank. Continue it in world space
            // through overlapping crowns rather than wrapping each solid.
            vec2 bed=vec2(1.47*p.x+.69*p.z-.44*p.y,1.91*p.y+.57*p.x-.73*p.z);
            vec3 stone=texture2D(field,bed*vec2(.25,.38)).rgb;
            bed+=.51*(stone.rg-.5)+.11*grain;
            bed.x+=.92*abs(fract(bed.y*.51)-.5);
            bed.y+=.78*abs(fract(.68*bed.x)-.5)+.37*floor(bed.x);
            vec2 cut=fract(bed);
            float face=fract(dot(floor(bed),vec2(.723,.414))+.19);
            float bevel=step(.55,cut.x*.66+cut.y*.75);
            float seam=smoothstep(.003,.031+fwidth(bed.y),min(cut.x,cut.y));
            float value=.21+.61*face+.37*bevel+.58*tint.r+.31*grain;
            vec3 shade=mix(vec3(.032,.046,.062),vec3(.32,.355,.363),clamp(.35+grain+.51*tint.r,0.,1.));
            paperInk=shade*value*(.3+.7*seam)*(.48+.53*level);
            paperInk+=vec3(.23,.21,.16)*smoothstep(.83,1.,cut.y)*stone.g;
            float top=smoothstep(.28,.93,N.y);
            float shoulder=smoothstep(.38,.84,face+.24*grain-.32*q.y);
            float plate=smoothstep(.02,.54,tint.r+.21*grain+.17*stone.b+.23*cut.y);
            paperInk*=.26+.69*plate+top*(.33-.45*shoulder);
            float shelf=fract(bed.y*.72+.11*cut.x);
            paperInk*=.61+.43*smoothstep(.005,.07+fwidth(shelf),shelf)+.28*smoothstep(.82,.99,shelf);
            paperInk+=vec3(.21,.18,.14)*step(.78,cut.y)*stone.g*bevel*face;
            // A stain crosses the arris without changing its height.
            float wet=texture2D(field,.29*p.xz+vec2(.037,.29)*p.y).r+.21*grain+.17*stone.g+.12*top;
            paperInk=mix(paperInk,vec3(.116,.163,.063)*value*(.47+.6*plate),.85*smoothstep(.65,.8,wet));
            // Break up the pale, disc-like crown with an angled cleavage
            // plane. Carry the ink edge down the cheek and into its neighbour.
            float joint=.87*p.x+1.38*p.z-.53*p.y+.46*abs(fract(1.63*p.x-.7*p.z)-.5)+.15*stone.g;
            float split=fract(joint), aa=min(.096,.64*fwidth(joint));
            float edge=(1.-smoothstep(.006,.033+aa,abs(split-.5)))*smoothstep(.19,.49,stone.g+.52*grain);
            float lip=smoothstep(.5,.53+aa,split)*(1.-smoothstep(.53,.63,split));
            paperInk*=.55+.55*smoothstep(.36,.54,split)+.28*step(.52,tint.r);
            paperInk*=1.-.96*edge;
            paperInk+=vec3(.26,.231,.19)*lip*(.42+stone.r);
          } else if(finish>10.5) {
            // A flat kick or grab face cut through the surrounding cliff.
            vec3 rock=mix(vec3(.21,.245,.236),vec3(.15,.215,.257),slope);
            paperInk=loadInk(p*.155,rock,rock*vec3(.52,.60,.74),level,(1.-facing)*slope);
          } else if(finish>9.5) {
            float velvet=texture2D(field,p.xz*.48+.17*p.y).g;
            paperInk=mix(vec3(.021,.041,.017),vec3(.34,.42,.123),
              smoothstep(-.18,1.05,N.y*.5+velvet*.78+pool+grain))*(.63+.38*level);
          } else if(finish>8.5) {
            // Split slate: tilted bedding planes, pale fracture lips and a
            // broken edge of celadon where the cap collects moisture.
            vec2 bed=vec2(across*.42,p.y*1.43+p.x*.32-p.z*.23+grain*.55);
            vec3 seams=texture2D(field,bed).rgb;
            float split=smoothstep(.38,.68,seams.b+.19*seams.g);
            float moss=smoothstep(.45,.72,seams.r+.57*pool+.17*N.y);
            paperInk=vec3(.21,.26,.285)*(.66+.51*seams.g-.53*split);
            paperInk+=vec3(.31,.29,.24)*smoothstep(.61,.78,seams.g);
            paperInk=mix(paperInk,vec3(.115,.173,.104)*(.61+seams.g),moss*.57);
            paperInk*=.38+smoothstep(-.34,.51,N.y+.62*dot(N,sun));
            // Ink the rim as a succession of angled facets. Their mineral
            // highlights break over the shoulder, even on a flat landing.
            float value=tint.r+.22*(seams.g-.5)+.27*grain;
            float crown=smoothstep(.21,.47,value);
            float fissure=smoothstep(.042,.19,value);
            paperInk*=.56+.61*crown;
            paperInk+=vec3(.14,.17,.16)*smoothstep(.61,.99,N.y)*crown*(1.-split);
            paperInk+=vec3(.12,.14,.11)*smoothstep(.47,.77,value)*(1.-split);
            paperInk*=.19+.81*fissure;
            float verdigris=smoothstep(.49,.81,seams.g+.32*pool+.17*grain);
            paperInk=mix(paperInk,vec3(.13,.19,.084)*(.5+grain),verdigris*.83);
            // Bedding runs diagonally across the crown and down the outer
            // plates, with a soft elliptical shoulder cut by darker shelves.
            vec2 local=abs(tint.gb*2.-1.);
            vec2 slate=vec2(.62*p.x-.45*p.z,.37*p.x+.59*p.z+.44*p.y);
            vec3 fault=texture2D(field,slate*vec2(.12,.41)).rgb;
            float bedrock=.43*slate.y+.74*fault.r+.31*grain+.19*pool;
            float band=fract(bedrock);
            float shelf=smoothstep(.36,.52,band)*(1.-smoothstep(.52,.86,band));
            float shoulder=smoothstep(.55,1.22,length(local)+.25*(fault.g-.5)-.16*shelf);
            // Split the bedding along a second, steeper fault. Angled lips
            // cross the corners independently of the collider's four edges.
            vec2 cut=vec2(.94*slate.x+.24*slate.y,p.y*.49-.206*across);
            cut+=.24*abs(fract(cut.yx*.81)-.5)+.6*fault.gr+.12*grain;
            float ledge=fract(cut.y+.58*abs(fract(cut.x)-.5)+.19*floor(bedrock));
            float vein=abs(ledge-.52);
            float splitEdge=smoothstep(.003,.02+fwidth(cut.y),vein);
            float chip=step(.52,ledge)*(1.-smoothstep(.52,.75,ledge));
            vec3 mineral=mix(vec3(.066,.084,.104),vec3(.27,.285,.25),fault.g);
            mineral*=.52+.32*seams.r+.48*shelf+.32*ledge;
            mineral*=1.-.78*shoulder;
            mineral+=vec3(.11,.105,.079)*smoothstep(.84,.97,band)*fault.g;
            paperInk=mix(paperInk,mineral,smoothstep(.15,.73,N.y)*.83);
            paperInk*=.56+.34*shelf+.29*fault.g;
            paperInk+=vec3(.31,.295,.23)*chip*(.39+.7*shoulder)*seams.g;
            paperInk*=.27+.73*splitEdge;
            // Large undercut planes interrupt the silhouette; lichen
            // islands bridge adjacent planes, with a sunlit ochre edge.
            vec3 strata=texture2D(field,vec2(.203*across-.04*p.y,.21*p.y+.12*p.x)).rgb;
            float rift=fract(.71*across-.13*p.y+.59*strata.r+.14*abs(ledge-.52)+.08*grain);
            float fracture=.48+.42*rift+.19*floor(ledge*3.);
            paperInk*=fracture*(.46+.54*smoothstep(.01,.07+fwidth(rift),rift));
            float wet=strata.r+.32*(fault.g-.5)+.24*grain+.13*N.y+.07*seams.b;
            float ochre=smoothstep(.58,.74,wet);
            vec3 pad=mix(vec3(.051,.083,.033),vec3(.26,.33,.096),clamp(.41*N.y+.86*fault.g+.68*grain,.0,1.));
            paperInk=mix(paperInk,pad*(.46+.7*fracture),ochre*.9);
            paperInk+=vec3(.25,.23,.128)*smoothstep(.46,.82,strata.b)*shelf;
          } else if(finish>5.5) {
            // RG encodes the continuous radial normal, B a per-stem seed.
            vec3 radial=normalize(vec3(tint.r*2.-1.,N.y,tint.g*2.-1.));
            float wrap=smoothstep(-.7,.79,dot(radial,sun));
            float rim=abs(dot(radial,normalize(cameraPosition-p)));
            float phase=6.283*fract(tint.b);
            vec2 scar=texture2D(inkMap,vec2(p.y*.135,across*1.85+.085*streak+.048*sin(p.y*2.+phase))).rg;
            if(finish>6.5) {
              float node=p.y*(1.24+.39*tint.b)+.14*sin(p.y*2.21+phase)+phase+.095*grain;
              float line=fract(node)-.5, aa=min(.19,fwidth(node)*.6);
              float band=1.-smoothstep(.018,.052+aa,abs(line));
              float lip=1.-smoothstep(.01,.041+aa,abs(line-.058));
              vec3 jade=mix(vec3(.053,.091,.085),vec3(.17,.21,.088),tint.b);
              ${morning()?`              float beam=clamp(.56+.26*sin(p.z*.82+p.x*.46-p.y*.43+2.35*streak)+.39*cos(p.y*.58+p.z*.52+p.x*.54)+.23*gust(p),.0,1.);
              float newShoot=.25*tint.b+.55*beam+.2*wrap;
                vec3 stemDye=mix(vec3(.062,.237,.011),vec3(.57,.85,.052),newShoot*newShoot);
              jade=mix(jade,stemDye,bower(p)*.96);
`:''}
              paperInk=jade*(.71+.59*scar.g+.32*streak)*(1.-.79*band+.76*lip);
              #if defined(FROST) && defined(DRIFT_LEDGE)
                if(finish>7.125) {
                  // Rime catches the raised knuckles and streaks down one side.
                  float wind=smoothstep(.19,.87,dot(radial.xz,vec2(.58,-.81))+.46*(scar.g-.5));
                  float rime=lip*(.34+.48*wind)+.61*wind*smoothstep(.32,.77,scar.r+.22*grain);
                  paperInk=mix(paperInk,vec3(.66,.78,.87),snowAt(p.y)*min(.86,rime));
                }
              #endif
            } else {
              float split=dot(radial.xz,vec2(.61,.79))+.09*sin(p.y*1.5+phase+.45*scar.r);
              vec4 hair=texture2D(inkMap,vec2(p.y*.169+phase,split*.42+phase+.05*streak));
              float veins=smoothstep(.57,.76,hair.g)*scar.r;
              paperInk=vec3(.032,.027,.025)*(.26+1.42*smoothstep(.36,.68,hair.g)+.36*streak);
              paperInk*=.5+.77*smoothstep(.35,.64,scar.g);
              paperInk+=vec3(.12,.105,.09)*veins;
              if(tint.b>=3.) {
                // Long reddish sugi fibres peppered with blue-green moss.
                float fluting=texture2D(inkMap,vec2(.038*p.y,split*2.3)).g;
                paperInk+=vec3(.14,.057,.023)*fluting*fluting;
                paperInk=mix(paperInk,vec3(.09,.146,.052)*fluting,smoothstep(.53,.82,scar.g+.21*grain));
              } else if(tint.b>=1.) {
                // Follow the twist of the hardwood with long, split strokes.
                float flute=split+.095*sin(2.13*p.y+.28*phase)+.092*scar.g;
                vec2 fibre=texture2D(inkMap,vec2(.092*p.y,flute*1.79)).rg;
                vec3 bark=tint.b>=2. ? vec3(.135,.071,.057) : vec3(.114,.078,.042);
                paperInk=mix(paperInk,bark,.44)*(.24+1.25*smoothstep(.31,.7,fibre.g));
                paperInk+=vec3(.16,.124,.098)*smoothstep(.65,.84,fibre.g+.13*scar.r);
                paperInk*=.43+.57*smoothstep(.11,.42,abs(flute+.19));
                paperInk*=1.-.7*smoothstep(.66,.99,fract(tint.b));
              }
            }
            paperInk*=(.34+wrap*1.16)*(.31+.87*rim);
          } else if(finish>4.5) paperInk=tint*(.93+grain);
        #endif
        // Broken vertical mineral washes on steep terrain and built cliff faces.
        if(mineralSlope>.0 && (finish<.5 || abs(finish-11.)<.5 || cliff>0.)) {
          paperInk=mix(paperInk,vec3(.145,.162,.175)*(.51+.53*level+.66*grain+.32*pool),cliff*.69);
          vec2 axis=vec2(p.x+p.z,p.y);
          vec3 vein=texture2D(field,axis*vec2(.043,.008)+.017*grain).rgb;
          float runoff=vein.r+.18*(f.g-.5)+.23*(vein.g-.5)+grain*.19;
          float striation=texture2D(field,axis.yx*vec2(.055,.154)).b;
          float deep=smoothstep(.47,.72,runoff)+.6*striation;
          paperInk*=1.-mineralSlope*min(.85,deep*.73);
          float damp=smoothstep(.51,.72,vein.r+.41*pool+.38*grain);
          paperInk=mix(paperInk,vec3(.079,.14,.082)*(.52+vein.g),mineralSlope*damp*.51*smoothstep(.10,.22,tint.b));
          paperInk+=mineralSlope*max(.0,.37-runoff)*vec3(.31,.29,.25)*smoothstep(.08,.19,tint.b);
          #ifndef TERRAIN
          if(finish>10.5) {
          #endif
            // Dark clefts fork along near-vertical bedding. Break the
            // repeated 2 m terrain grid with much wider, skewed plates.
            #ifdef TERRAIN
              float sheer=max(cliff,surfaceMix.b*(1.-smoothstep(.29,.7,plane.y)));
            #else
              float sheer=1.;
            #endif
            // Use a second diagonal so oblique banks never collapse
            // into identical horizontal courses along x + z = constant.
            vec2 ledges=vec2(.181*p.x+.138*p.z+.043*p.y,.181*p.y-.059*p.x+.052*p.z);
            vec3 cleft=texture2D(field,ledges*.24).rgb;
            vec2 joints=ledges+vec2(.83*cleft.r,.79*vein.r+.51*cleft.g)+.095*grain;
            float slab=fract(joints.x+.26*abs(fract(joints.y)-.5));
            float ledge=fract(joints.y+.32*slab+.12*abs(fract(joints.x*3.)-.5));
            float parting=smoothstep(.36,.62,runoff+.17*grain);
            float crease=min(slab,.48*ledge+.08*(1.-parting));
            float lip=smoothstep(.78,.98,ledge)*smoothstep(.43,.63,cleft.g);
            float stepLight=.54+.24*floor(slab*3.)+.26*ledge;
            float gap=smoothstep(.003,.052+fwidth(joints.x),crease);
            vec3 face=paperInk*stepLight*(.31+.69*gap)+vec3(.17,.154,.113)*lip;
            float growth=smoothstep(.57,.77,damp*.23+cleft.r+.34*grain+.16*lip);
            face=mix(face,vec3(.077,.13,.058)*(.44+ledge+.37*gap),growth*.64);
            paperInk=mix(paperInk,face,sheer*.89);
          #ifdef TERRAIN
            // Dipping beds, sheared at widely spaced cross faults. Keep the
            // strokes in world space across crests and tile boundaries. The
            // dry edge skips over hollows; wet ink collects below the lip.
            float strike=.66*p.x-.32*p.z-.19*p.y+.71*cleft.g+.23*grain+.27*fine.r;
            float seam=fract(strike);
            float dip=1.24*p.y+.36*p.x+.27*p.z+.47*abs(seam-.38)
              +.41*floor(strike)+.29*fine.g+.21*grain+.22*abs(slab-.34);
            float bed=fract(dip);
            float blur=min(.5,fwidth(dip));
            float crack=min(min(seam,1.-seam)*1.65,min(bed,1.-bed));
            float broken=smoothstep(.24,.62,f.g+.56*grain+.38*(fine.r-.5));
            float line=(1.-smoothstep(.003,.014+.046*broken+blur,crack))*(1.-2.*blur);
            float flake=smoothstep(.72,.93,bed)*(1.-smoothstep(.93,1.,bed));
            vec3 plate=paperInk*(.52+.69*bed+.39*seam);
            plate+=vec3(.19,.165,.131)*flake*broken*(1.-2.*blur);
            plate*=1.-line*(.39+.59*broken);
            float moss=smoothstep(.44,.68,fine.g+.29*grain+.23*pool-.23*surfaceMix.b+.13*bed);
            plate=mix(plate,vec3(.123,.151,.061)*(.48+fine.r),moss*.84);
            // Ochre spalls and fine moss feather the transition to soil.
            float toe=4.*surfaceMix.b*(1.-surfaceMix.b);
            plate+=toe*vec3(.35,.245,.134)*smoothstep(.48,.69,grain+.74*fine.g+.18*seam);
            paperInk=mix(paperInk,plate,mineralSlope*(1.-.53*cliff));
          #else
            // Broken, dipping laminations instead of stacked block courses.
            float layer=p.y*1.27+.18*p.x-.15*p.z+.26*cleft.r+.08*grain;
            float aa=min(.5,fwidth(layer));
            float joint=fract(layer);
            paperInk*=.54+.46*smoothstep(.0,.09+aa,joint);
            paperInk+=vec3(.105,.098,.067)*smoothstep(.8,.98,joint)*cleft.g*(1.-aa*2.);
          #endif
            // Deep, forked faults travel through the heightfield and its
            // projecting shards alike. Leave the ochre cheek on one side.
            if(cliff>0.) {
              float strike=.31*p.x+.24*p.z-.093*p.y+.52*cleft.g+.19*grain;
              float split=fract(strike);
              float strata=.41*p.y+.096*p.x-.078*p.z+.41*floor(strike)+.33*abs(split-.28)+.32*cleft.r+.19*grain;
              float fault=fract(strata);
              float width=min(.21,fwidth(strata));
              float recess=smoothstep(.0,.078+width,min(fault,split));
              float rim=smoothstep(.84,.98,fault)*smoothstep(.12,.78,parting+.27*grain);
              #ifdef SAKURA_MAZE
                if(cherryCliff) rim*=1.-.67*smoothstep(.055,.125,gl_FragCoord.w);
              #endif
              paperInk*=1.+cliff*(recess*(.53+.61*split+.54*fault)-.84);
              paperInk+=cliff*rim*vec3(.25,.176,.093)*(1.-4.*width);
              // Celadon gathers in wet faults; the exposed cheek takes the
              // same warm wash as the valley boulders across both meshes.
              float fern=smoothstep(.49,.76,vein.g+.24*grain+.25*damp-.14*fault);
              vec3 moss=vec3(.125,.174,.061)*(.29+.53*level+.54*grain+.42*ledge);
              paperInk=mix(paperInk*mix(vec3(1.),vec3(1.24,1.08,.91),cliff),moss,cliff*fern*recess*.78);
              #ifdef SAKURA_MAZE
                // Let the blossom take the light. Hold back the ochre on
                // exposed facets without filling the recessed seams.
                if(cherryCliff) {
                  float luma=dot(paperInk,vec3(.28,.60,.12));
                  vec3 slate=luma*vec3(.81,.98,1.03);
                  paperInk=mix(paperInk,slate,cliff*(.65-.38*fern))/(1.+cliff*1.65*max(luma,0.));
                }
              #endif
              #ifdef MOAT_BANKS
                // Dark slate under the walls. Moss takes the broken lips;
                // capillary stains climb unevenly out of the water.
                float tide=1.-smoothstep(3.38,4.13,p.y+.44*(vein.g-.5)+.22*grain);
                vec3 slate=mix(vec3(.018,.027,.034),vec3(.119,.143,.142),recess*(.16+.48*split+.36*fault));
                slate*=.71+.47*grain+.39*cleft.r;
                slate+=vec3(.125,.109,.077)*rim*(1.-4.*width);
                float tuft=smoothstep(.55,.83,vein.g+.29*grain+.16*lip+.24*ledge-.22*fault);
                slate=mix(slate,moss,tuft*recess*.87);
                paperInk=mix(paperInk,(slate*.76+paperInk*.24)*(1.-.52*tide),moat);
              #endif
            }
          #ifndef TERRAIN
          }
          #endif
        }
        #ifdef DRAGON_COURT
          // No decal mesh: the lane, the pearl and the blocks under it all
          // share the original heightfield's contact, ink grain and shadows.
          vec2 extent=vec2(17.,15.)-abs(hall.xz);
          if(min(extent.x,extent.y)>-.15 && abs(hall.y)<.24) {
            vec2 stone=hall.xz/vec2(1.64,1.12);
            stone.x+=.5*mod(floor(stone.y),2.);
            vec2 edgeDist=.5-abs(fract(stone)-.5);
            float joint=min(edgeDist.x*1.64,edgeDist.y*1.12);
            float aa=min(.25,length(fwidth(hall.xz))*.4);
            float ash=fract(52.982*fract(dot(floor(stone),vec2(.06711,.005837))));
            float margin=min(extent.x,extent.y);
            float band=max(abs(hall.x),abs(hall.z));
            vec3 stoneInk=vec3(.414,.393,.353)*(.89+.17*ash);
            if(margin<1.24 || (band>5.94 && band<6.5)) stoneInk*=vec3(.49,.57,.64);
            float trim=min(abs(margin-1.19),abs(abs(band-6.22)-.2));
            stoneInk=mix(stoneInk,vec3(.56,.391,.189),1.-smoothstep(.023,.043+aa,trim));
            vec4 seal=texture2D(courtSeal,clamp(vec2(.5)+hall.xz*vec2(-1.,1.)/11.1,0.,1.));
            stoneInk=mix(stoneInk,seal.rgb,.87*seal.a);
            stoneInk*=.96+.33*grain+.16*(fine.g-.5)+.24*pool-.18*marks;
            stoneInk*=1.-.54*(1.-smoothstep(.004,.034+aa,joint))*(1.-aa*4.);
            stoneInk*=.45+.55*ground.r;
            paperInk=mix(paperInk,stoneInk*(.62+.55*level),smoothstep(-.15,.11,margin));
          }
        #endif
        #ifdef FROST
          // Reserve paper in broken islands first. Keep normal, grain and
          // altitude independent: neither wind nor ink can snow below the line.
          float snow=snowAt(p.y);
          #ifdef GARDEN_SEASONS
            snow*=season.a;
            paperInk*=vec3(1.)+season.r*vec3(.13,.036,-.074)+season.g*vec3(.092,.016,-.044)+season.b*vec3(.036,.018,.034);
          #endif
          #ifdef KEEPERS
            if(indoors(p-pagodaFoot) || underGateRoof(p)) snow=0.;
          #endif
          #ifdef WATCH_BASIN
            // Below the falls the meadow meets the snow along the river,
            // not at a constant elevation. Keep the normal powder shading.
            snow=mix(snow,firstSnow,bankWatch);
          #endif
          #ifdef SHOGUN_HALL
            if (sheltered(p)) snow=0.;
          #endif
          #ifdef FORTRESS_SNOW
            vec2 room=(p.xz-fortressBounds.xy)*fortressBounds.zw;
            if (all(greaterThanEqual(room,vec2(0.))) && all(lessThan(room,vec2(1.)))) {
              // Bilinear coverage softens one half-metre cell. Compare against
              // the *covered* height, not a height interpolated down to zero.
              vec2 roof=texture2D(fortressCeiling,room).rg;
              if (p.y*roof.g < roof.r) snow*=1.-smoothstep(.0,.72,roof.g);
            }
          #endif
          float fleck=grain+.56*pool+.35*(f.g-.5);
          float settle=smoothstep(.51,.93,N.y+.37*fleck);
          float drift=smoothstep(-.13,.21,fleck+.42*snow-.17);
          float depth=snow*settle*(.48+.49*drift);
          float sunlitRim=0.;
          #ifdef TERRAIN
            depth*=.68+.32*ground.r;
            // Shelves collect powder but the broken dark beds stay visible.
            depth*=1.-surfaceMix.b*(.12+.54*slope+.21*shale);
            #ifdef WALKING_PATHS
              float trampled=mask*min(1.,.49+.33*wear+.23*tread+.25*track.g);
              depth*=1.-.96*trampled;
              paperInk*=1.-snow*trampled*(.49-.22*tooth);
            #endif
          #else
            // A fine wet rim, even from below the torii. The dark fascia
            // underneath remains intact; this does not move a landing.
            float lip=smoothstep(.43,.72,rimHeight+.35*fleck-.23*(1.-snow));
            // The lantern's top ring also borders a downward-facing bevel.
            depth=max(depth,.97*snow*lip*step(0.,N.y));
            if(finish>8.5) depth*=.78+.16*drift;
            depth*=1.-.46*plank; // foot-worn planks
            if(inkPass) nib*=1.-.82*fineEdge;
            // Hot brazier grates and exposed fractures in the basalt deck.
            if(rimHeight>.5 && (abs(finish-5.)<.5 || abs(finish-12.)<.5)) depth=0.;
          #endif
          #ifdef DRIFT_LEDGE
          // Wind packs snow into the upturned edges of broken shale. Carry
          // the same dipping ledges from the slope onto projecting rock,
          // without whitening wood, plaster, flagstones or the route stroke.
          #ifdef TERRAIN
            float rockFace=slope;
            #ifdef WALKING_PATHS
              rockFace*=1.-mask;
            #endif
          #else
            float rockFace=(finish<-.5 || (finish>10.5 && finish<14.5))?slope:0.;
            #ifdef KEEPERS
              if(finish< -5.5) rockFace=0.; // laid stone, not a rock face
            #endif
            if(finish>15.125 && tint.b>.25 && tint.b<.75)
              rockFace=slope*smoothstep(.12,.37,abs(tint.g-.58));
          #endif
          if(snow>0. && rockFace>0. && N.y>-.08) {
            // A broad stain interrupts the ledges before they turn into
            // parallel courses on the far valley wall. Fade the fine edge
            // there, keeping the blue-grey wash on the distant ridge.
            vec2 wind=texture2D(field,vec2(p.x*.027+p.z*.019,p.y*.025-p.z*.006)).rg;
            float nearRock=1.-smoothstep(38.,115.,distance(p,cameraPosition));
            float driftLine=.39*p.y+.093*p.x-.079*p.z+.58*pool+.22*grain+1.84*wind.r;
            float fault=.31*p.x+.22*p.z-.09*p.y+.42*f.g+.76*wind.g;
            float seam=fract(driftLine+.34*abs(fract(fault)-.5)+.47*floor(fault));
            float shelf=smoothstep(.53,.78,seam)*(1.-smoothstep(.84,.99,seam));
            float catchment=smoothstep(.05,.38,fleck+.19*N.y+.12*shelf+.94*(wind.g-.5));
            float exposure=snow*rockFace*smoothstep(-.08,.015,N.y);
            vec3 slate=vec3(.64,.85,1.09)*dot(paperInk,vec3(.27,.63,.10));
            paperInk=mix(paperInk,slate,.69*exposure);
            paperInk*=1.-.57*exposure*nearRock*(1.-smoothstep(.01,.095,seam));
            depth=max(depth,exposure*catchment*(.17+.56*shelf*nearRock+.24*max(0.,N.y)));
            #ifdef WATCH_BASIN
              // The stepped east shoulder above the Watch reads as a tall
              // ink rectangle at grazing angles. Break its two strokes at
              // the same faults that carry the windblown snow. Keep the
              // ledges in the wash, flush with the collision heightfield.
              vec2 inset=vec2(8.,5.)-abs(p.xz-vec2(125.,531.));
              float shoulder=smoothstep(0.,2.,min(inset.x,inset.y))*smoothstep(72.,82.,p.y);
              if(shoulder>0.) {
                float chip=smoothstep(.34,.67,wind.g+.53*fleck+.18*abs(fract(fault)-.5));
                depth=max(depth,shoulder*exposure*chip*shelf*.91);
                if(inkPass) nib*=1.-shoulder*(1.-.38*chip*(1.-shelf));
              }
            #endif
          }
          #endif
          #if defined(GARDEN_SEASONS) && defined(TERRAIN) && defined(DRIFT_LEDGE)
            // The four-season garden has no lake retaining wall. Outside its
            // north, east and west walls the steep ground is natural slate.
            // Do not carry the old island's masonry or cornice onto it.
            vec2 courtUV=(p.xz-gardenBounds.xy)*gardenBounds.zw;
            // The outer spurs start just south of the terrace. Keep snow
            // on their flat tops, and break it where rock reaches the lip.
            if(p.z>820. && (courtUV.y>1. || courtUV.x<0. || courtUV.x>1.)) {
              float crag=rockFace*(1.-smoothstep(.62,.8,plane.y));
              // The recessed shoulders are mostly snow-painted, although
              // they lean toward the gorge. Carry faults across that lip
              // before the grade levels out, not across a flat snowfield.
              float lip=smoothstep(.51,.69,N.y)*max(surfaceMix.b,1.-smoothstep(.945,.99,plane.y));
              #ifdef WALKING_PATHS
                lip*=1.-mask;
              #endif
              // One oblique projection across all three sides: tilted beds
              // climb the flanks, then slip where they hit a cross fault.
              float along=p.x+.83*p.z;
              float dip=p.y+.41*p.x-.32*p.z;
              vec3 drag=texture2D(field,vec2(along-.21*p.y,dip*.55)*.013).rgb;
              float fold=along-.31*p.y+2.7*sin(.21*along+.041*p.y)+1.3*sin(.36*p.x-.18*p.z);
              float strike=.086*fold+.63*drag.r+.044*grain;
              float split=fract(strike);
              float scour=lip*smoothstep(.22,.56,drag.g+.32*sin(.75*fold)+.27*grain);
              crag=max(crag,scour)*smoothstep(820.,834.,p.z);
              float bed=.078*dip+.44*floor(strike)+.51*abs(split-.34)
                       +.32*sin(.113*along)+.78*drag.r+.074*pool;
              float seam=fract(bed);
              vec3 wash=texture2D(field,vec2(.034*fold,.026*dip)).rgb;
              float brush=wash.g+.35*grain+.22*pool;
              float joint=min(split,1.-split);
              float cleft=min(joint,.8*min(seam,1.-seam)+.12*(wash.r-.4));
              float dry=smoothstep(.32,.65,brush+.25*drag.b);
              float crack=1.-smoothstep(.002,.024+.054*dry,cleft);
              float side=smoothstep(.05,.33,split+.07*grain);
              float facet=.34*side+.29*seam+.35*level+.24*(drag.g-.5)+.16*grain;
              vec3 slate=mix(vec3(.016,.029,.044),vec3(.18,.242,.281),smoothstep(.33,.79,facet));
              slate*=.72+.29*dry+.21*wash.r-.52*wash.b;
              slate*=1.-.88*crack;
              paperInk=mix(paperInk,slate,crag);
              // Ledges take a torn white lip. The snow hangs farther down
              // the upturned facets and skips over the vertical fractures.
              float catchment=.36*plane.y+.63*drag.g+.35*wash.r+.13*grain;
              float ledge=smoothstep(.68,.84,seam+.19*dry)*(1.-smoothstep(.95,.995,seam));
              float rim=ledge*smoothstep(.46,.77,catchment)*smoothstep(.02,.13,joint);
              float dust=smoothstep(.81,1.05,catchment+.12*dry-.35*crack);
              depth=mix(depth,snow*max(.97*rim,.87*dust)*(1.-.93*scour),crag);
              sunlitRim=crag*rim*(1.-scour);
            }
          #elif defined(LAKE_ICE)
            // A negative scale is the temple's ridge datum, with no island.
            #ifdef GARDEN_SEASONS
              #define HAS_RIDGE winterCherry.z!=0.
            #else
              #define HAS_RIDGE winterCherry.z>0.
            #endif
            // The garden is cut into the temple terrace. Paint dry stone on
            // the steep faces around the lake, never over the walking grade.
            vec2 garden=p.xz-winterCherry.xy;
            float span=max(abs(garden.x),abs(garden.y));
            float wall=(1.-smoothstep(.25,.42,plane.y))*(1.-smoothstep(54.,66.,span));
            if(HAS_RIDGE && wall>0.) {
              float along=abs(plane.x)>abs(plane.z)?garden.y:garden.x;
              // Stagger the courses and break up the joints with chipped corners.
              float bed=(p.y-islandY.x)*.88+.18*pool+.08*grain;
              float row=floor(bed);
              float run=along*(.36+.14*fract(.618*row))+.47*row+.11*grain+.15*fract(bed);
              vec2 face=fract(vec2(run,bed));
              float block=fract(17.31*fract(.79*row+.273*floor(run)));
              vec2 lip=min(face,1.-face)*vec2(1.8,1.);
              float joint=min(min(lip.x,lip.y),.71*(lip.x+lip.y)-.09+.12*grain);
              float wash=clamp(.21+.53*block+.62*pool+.21*fine.b,.0,1.);
              vec3 stone=mix(vec3(.041,.057,.074),vec3(.28,.306,.32),wash);
              stone*=.28+.72*smoothstep(.005,.083,joint);
              stone*=.74+.38*face.y+.11*face.x;
              paperInk=mix(paperInk,stone,wall);
              float cap=smoothstep(.77,.94,face.y+.14*grain)*smoothstep(.07,.18,lip.x);
              float dust=cap*smoothstep(.27,.72,fine.g+.4*pool+.32*block);
              depth=mix(depth,snow*.89*dust,wall);
            }
            #ifdef DRIFT_LEDGE
              // The high shelf behind the temple is seen almost edge-on from
              // the lake. Carry the cornice down its face in broken fans of
              // snow, leaving dark flutes between them. Use the terrain's own
              // grain and depth: no detached snow surface over the cliff.
              float rise=p.y-islandY.x;
              float across=abs(garden.x-12.);
              if(HAS_RIDGE && garden.y>80. && rise>4. && across<53.) {
                // The dry side of the ice attribute measures the drop from
                // each peak, saddle and buttress, not a constant snow line.
                float drop=freeze.y*63.75;
                float ridge=smoothstep(80.,83.,garden.y)*smoothstep(11.,21.,rise)
                           *(1.-smoothstep(49.,53.,across));
                float run=p.x+.48*garden.y;
                float fold=run+.36*rise+1.6*sin(.34*run-.23*rise)+.74*fleck;
                float spine=abs(fract(.053*fold)-.5);
                float flake=abs(fract(.14*fold+.061*rise+.28*fine.g)-.5);
                float gully=.61*sin(.22*run+.27*rise)+.35*sin(.32*fold)+.28*grain;
                float fan=18.*(.29-spine)+6.*gully+2.*fleck;
                // Even a wind-scoured summit keeps a narrow cap. Fork into
                // longer drifts over the shaded spurs below it.
                float edge=max(1.8+1.9*fleck+.9*gully,4.8+fan)-drop;
                float cornice=smoothstep(-.6,1.2,edge);
                float shelf=smoothstep(.29,.52,flake+.16*fleck)*smoothstep(-13.,1.,edge);
                float slate=.035+.23*spine+.16*flake+.049*gully;
                paperInk=mix(paperInk,vec3(.75,.91,1.03)*slate,ridge*.78*slope);
                depth=max(depth,ridge*snow*max(.97*cornice,.83*shelf));
                sunlitRim=ridge*cornice*(1.-smoothstep(0.,6.,drop));
              }
            #endif
          #endif
          float sunlit=clamp(.84*level+.22*N.y+.36*fleck+.61*sunlitRim,0.,1.);
          vec3 powder=mix(vec3(.29,.413,.57),vec3(1.,.993,.95),sunlit);
          #if defined(KEEPERS) && defined(TERRAIN) && defined(RAKED_GRAVEL)
            rake(paperInk,depth,p.xz,grain,pool,ground.r);
          #endif
          paperInk=mix(paperInk,powder,depth);
          #if defined(CANE_FLOOR) && defined(WALKING_PATHS) && defined(TERRAIN)
            // Scallop the bank in world space. Wide, soft blue shadows on
            // the compressed side, white frost on the drifting outer lip.
            vec2 printUV=(p.xz-caneBounds.xy)/(caneBounds.zw-caneBounds.xy);
            float steps=texture2D(oldPrints,printUV).r-128./255.;
            float crust=.64*tooth+.39*(fine.g-.5)+.28*pool;
            float pressure=track.b+crust*.94;
            float driftEdge=smoothstep(.02,.55,pressure)*(1.-smoothstep(.38,.84,pressure));
            float bed=smoothstep(.22,.92,pressure);
            float hollow=smoothstep(.61,1.14,track.b-.53*crust);
            float grit=smoothstep(.12,.34,scuff*.18-grain*.37-.7*pool+.18*(fine.g-.5));
            float slush=grit*hollow*(.43+.57*smoothstep(.02,.28,fine.b));
            vec3 blueIce=mix(vec3(.59,.665,.74),vec3(.30,.35,.41),hollow);
            vec3 trod=mix(blueIce,vec3(.255,.167,.10),slush);
            trod*=mix(.48,1.08,level)*(.94+.33*grain+.49*tooth+.21*pool);
            vec3 packedWay=mix(paperInk,powder*1.12,.64*driftEdge);
            packedWay=mix(packedWay,trod,.91*bed);
            packedWay*=1.+min(0.,steps)*2.27;
            packedWay+=max(0.,steps)*vec3(1.35,1.39,1.41);
            float roadSnow=coldWay*snow*smoothstep(.52,.86,plane.y)*(1.-smoothstep(.01,.42,track.g));
            // The packed surface is the surrounding snow, not grey road ice.
            // Pressure adds cool shade only in the low spots, with a broken
            // white glint on the turned-up side of each dent.
            float distant=smoothstep(11.,24.,distance(cameraPosition.xz,p.xz));
            vec3 churn=powder*(1.-vec3(.86,.72,.51)*smoothstep(.0,.43,-steps)*(1.-.39*distant));
            churn+=vec3(.92,.96,1.)*(max(0.,steps)+.046*distant*abs(steps)*4.);
            paperInk=mix(paperInk,mix(packedWay,churn,furrowMask),roadSnow);
            paperInk*=1.-vec3(.53,.43,.31)*track.a*(.94+.35*grain);
            // At grazing angles a shallow fold in the snow can outline the
            // whole bank. Lift the nib on level powder, not rock or actors.
            if(inkPass) {
              vec2 inset=min(p.xz-caneBounds.xy,caneBounds.zw-p.xz);
              // Reach full relief at the first trail fork, not 3 m inside it.
              nib*=1.-snow*smoothstep(.71,.85,plane.y)*smoothstep(-3.,0.,min(inset.x,inset.y));
            }
          #endif
          #if defined(DRIFT_LEDGE) && !defined(TERRAIN)
            #ifdef KEEPERS
            if (finish < -3.5 && finish> -5.5) {
            #else
            if (finish < -3.5) {
            #endif
              // Split the white crest too, or a flat disc reads as masonry
              // from the road below. Blue is height within the outcrop.
              float fault=.19*(p.x-p.z)-.39*tint.b+.25*abs(tint.b-.66)+.054*pool+.034*grain;
              float cleft=abs(fract(fault)-.5);
              float crack=1.-smoothstep(.012,.032+min(.025,fwidth(fault)),cleft);
              float crest=tint.b+.09*grain+.10*pool+.13*(tint.g-.35)-.22*cleft;
              float cap=snow*smoothstep(.706,.781,crest);
              vec3 slate=vec3(.78,.93,1.07)*dot(paperInk,vec3(.3,.6,.1));
              paperInk=mix(slate,vec3(.89,.96,1.03),cap)*(1.-.97*crack);
            }
          #endif
        #endif
        #ifdef GORGE
          // Grazing depth jumps in the plunge gorge draw two long, rigid
          // arcs. Break the stroke with the existing world-space rock grain.
          if(inkPass) {
            float bank=1.-smoothstep(gorge.z,gorge.z+5.,distance(p.xz,gorge.xy));
            float dry=smoothstep(.42,.66,fine.g+grain*.64);
            nib*=1.-bank*slope*(1.-.31*dry);
          }
        #endif
        #ifdef LAKE_ICE
          float iceFootprint=length(fwidth(p.xz));
          if(freeze.x>0. || (winterCherry.z>0. && distance(p.xz,winterCherry.xy)<6.5))
            paperInk=lake(paperInk,p.xz,p.y,normalize(p-cameraPosition),pool,dry,grain,iceFootprint);
        #endif
        col=paperInk*(1.+grain*.5+pool*.36);
        col*=1.+(f.g-.5)*(.14+.92*slope);
        #ifndef TERRAIN
          if(finish>14.5) col=mix(paperInk,col,.21);
        #endif
        if(finish<5.5) col+=max(0.,f.g-.71)*slope*.48*smoothstep(.06,.23,tint.b);
        #ifdef REAR_VALLEY
          // Ink the two spurs behind the closed gate. Broken vertical washes
          // give way to brighter vapour towards the end of the heightfield.
          float behind=rearValley.y-p.z;
          float flank=abs(p.x-rearValley.x);
          if(behind>0. && flank<80.) {
            float veil=smoothstep(0.,5.,behind)*(1.-smoothstep(56.,80.,flank));
            float rake=.37*flank+.18*behind-.097*p.y+.33*pool;
            float flute=abs(fract(rake*.48+.052*sin(rake*3.))-.5);
            float seam=smoothstep(.04,.23,flute+.14*grain);
            float tone=clamp(.36+.39*seam+.31*grain+.6*pool+.21*N.y,0.,1.);
            vec3 crag=mix(vec3(.017,.032,.039),vec3(.163,.213,.201),tone*tone);
            float vapor=smoothstep(4.,29.,behind+5.*grain+3.*pool+.19*(44.-p.y));
            col=mix(col,mix(crag,vec3(.66,.755,.782),.32*vapor),veil*.82);
          }
        #endif
        #if defined(SHOGUN_HALL) && defined(TERRAIN)
          if (sheltered(p)) {
            if (all(lessThanEqual(abs(p.xz-hallCeiling.xz),hallHalf))) col=lacquer(p,ground.r,grain,pool);
            else col=vec3(.15,.143,.132)*(.86+.56*grain+.51*pool)*(.48+.52*ground.r);
          }
        #endif
        #ifdef MOURNERS
          if(abs(p.x-101.)<20. && abs(p.z-563.)<19.) {
            float worn=length((p.xz-wornOval.xy)/wornOval.zw);
            float row=(p.z-cliffRows.x)/cliffRows.y;
            int i=clamp(int(floor(row)),0,MOURNERS-2);
            float reach=mix(cliffEdge[i],cliffEdge[i+1],clamp(row-float(i),0.,1.));
            float endGap=max(-row,row-float(MOURNERS-1))*cliffRows.y;
            float recess=max(endGap,max(wornOval.x-p.x,p.x-reach));
            float scuffed=texture2D(field,p.xz*.27).g-.5;
            float edge=min(worn,1.+recess/wornOval.z)+.042*grain+.025*scuffed;
            float wear=1.-smoothstep(.955,1.039,edge);
            // Beneath the heavy branches the packed snow is in blue-grey
            // shade. Keep the white banks distinct even on a sunlit day.
            vec3 trodden=vec3(.246,.27,.297)*(.91+.37*grain+.12*pool+.36*scuffed);
            col=mix(col,trodden,wear*.86);
            col*=.88+.12*smoothstep(.006,.046,abs(edge-.981));
            col*=1.-.57*wear*smoothstep(104.,118.,p.x);
            // Match any exposed triangles of the sheer cut to the rock skirt.
            float steep=1.-smoothstep(.23,.72,abs(normalize(cross(dFdx(p),dFdy(p))).y));
            col=mix(col,vec3(.048,.053,.064)*(.9+.36*grain+.29*pool),steep*smoothstep(109.,112.,p.x));
          }
        #endif
        ${morning()?`#if defined(TERRAIN) && defined(WALKING_PATHS)
        if(p.z < -278.){
          float path=smoothstep(.03,.5,texture2D(pathMap,(p.xz-bounds.xy)/bounds.zw).r);
          float green=bower(p)*(1.-path);
          float flank=sin(.92*p.x-.54*p.z+.74*pool+.7*gust(p));
          float gaps=smoothstep(.28,.64,.35*flank+.25*cos(.9*p.z+.74*p.x+grain)+.35*pool+.34*grain);
            vec3 moss=mix(vec3(.046,.117,.009),vec3(.354,.537,.025),clamp(grain*.44+.54*gaps+.34*pool-.18,0.,1.));
            col=mix(col,moss*(.57+.62*grain+pool*.38),green*.83);
            col*=mix(vec3(1.),mix(vec3(.75,.71,.62),vec3(1.68,1.36,.82),gaps),bower(p));
          float tuft=texture2D(reedRoots,(p.xz-vec2(36.,-446.))/vec2(48.,192.)).r;
          col*=1.-green*.965*sqrt(tuft);
        }
#endif`:''}
        gl_FragColor=vec4(max(col*mix(vec3(1.),shadow,.71),vec3(.004)),nib);
        #ifdef KEEPERS
          vec3 tower=p-pagodaFoot;
          #ifdef TERRAIN
            vec2 gardenUV=(p.xz-gardenRect.xy)/gardenRect.zw;
            if(all(lessThan(abs(gardenUV-.5),vec2(.5))) && abs(tower.y)<.6) {
              vec3 plate=texture2D(gardenPaving,gardenUV).rgb;
              if(plate.b>.04) {
                float stepEdge=plate.b+.28*grain+.13*pool;
                vec3 stone=vec3(.31,.296,.251)*(.96+.36*pool+.49*grain);
                stone*=.46+.54*smoothstep(.45,.71,stepEdge);
                gl_FragColor.rgb=mix(gl_FragColor.rgb,stone*shadow*ground.r,smoothstep(.32,.51,stepEdge));
              }
              float edge=plate.r+.24*grain+.12*pool;
              float laid=smoothstep(.39,.61,edge);
              vec3 flags=flagstones(p.xz,fine.rg,grain);
              fitSeal(flags,p.xz,fine.g);
              flags*=vec3(.79,.72,.67);
              flags*=mix(.64,1.,smoothstep(.58,.76,edge))*(.9+.18*grain+.32*pool);
              gl_FragColor.rgb=mix(gl_FragColor.rgb,flags*shadow*ground.r,.92*laid);
              gl_FragColor.rgb+=vec3(.88,.34,.066)*plate.g;
            }
            if(indoors(tower)) gl_FragColor.rgb=cedarFloor(tower,grain);
          #elif defined(FROST) && defined(WELDED)
            if(plank>.5 && N.y>.9) {
              if(indoors(tower)) gl_FragColor.rgb=cedarFloor(tower,grain);
              else if(abs(tower.y-4.765)<.01 && abs(tower.x)<9.41 && abs(tower.z)<8.01) {
                float board=tower.z*2.;
                float width=max(.001,fwidth(board));
                float seam=1.-smoothstep(.0,.024+width,.5-abs(fract(board)-.5));
                gl_FragColor.rgb*=1.-.39*seam*.024/(.024+width);
              }
            }
          #endif
          gl_FragColor.rgb=curtainLight(gl_FragColor.rgb,tower,grain);
        #endif
        ${sightAlpha}
        #ifdef YARD_LAMPS
          // Static pools on the actual snow and wall, not billboards over
          // actors. Fold the pair together; no extra scene lights or passes.
          vec3 delta=p-yardLamps.xyz;
          if(yardLamps.w>0. && delta.z>=-.01 && delta.z<5.4 && delta.y<.95) {
            delta.x=abs(delta.x)-yardLamps.w;
            // The hood directs light out across the snow, less onto the masonry.
            float spill=mix(.46,1.14,smoothstep(.0,.75,delta.z));
            delta.z*=.83;
            float d2=dot(delta,delta);
            float falloff=max(0.,1.-d2/20.);
            float amber=falloff*falloff*(1.-smoothstep(.1,.95,delta.y))/(1.+.19*d2);
            gl_FragColor.rgb+=vec3(1.22,.54,.075)*amber*spill*(.95+.35*grain);
          }
        #endif
        #if NUM_POINT_LIGHTS > 0
          for(int j=0;j<NUM_POINT_LIGHTS;j++) {
            vec3 flame=pointLights[j].position-(viewMatrix*vec4(p,1.)).xyz;
            float warmth=1.-smoothstep(.0,pointLights[j].distance,length(flame));
            gl_FragColor.rgb+=pointLights[j].color*.057*warmth*warmth*max(.0,dot(N,normalize(flame*mat3(viewMatrix))));
          }
        #endif
        #include <fog_fragment>
        #ifdef VALLEY_RIM
          gl_FragColor.rgb=strata(gl_FragColor.rgb,p,normalize(n),grain,pool);
        #endif
        #include <colorspace_fragment>
      }`,
  });
  if(terrain && spill) {
    material.defines.GORGE=1;
    material.uniforms.gorge={value:new T.Vector3(spill.foot.x,spill.foot.z,spill.halfWidth+6)};
    withNib(material);
  }
  const band=snowBand(b);
  if(band) {
    if(!terrain) withNib(material);
    material.defines.FROST=1;
    material.uniforms.snowBand={value:band};
  }
  Object.assign(material.uniforms, inkUniforms(material, terrain ? .71 : 1.07));
  lightWash(material,'world');
  if(band) protectPowder(material);
  return material;
}

export { ground } from './ground';

/** Continuous lateral/length coordinates keep strokes flowing through polyline joints. */
export function riverMeshes(r: River, field: T.Texture, b: Backdrop, falls: readonly Fall[] = [], crossings:readonly Solid[] = [], toll?:Crossing, mouth?:Mouth|Mouth[], join?:Junction) {
  const wash=riverWash(!mouth?[]:Array.isArray(mouth)?mouth:[mouth]);
  const f=falls.find(drop=>receives(r,drop));
  const upper=falls.find(drop=>feeds(r,drop));
  const geo=riverGeometry(r,f,upper,join?.inlet);
  const site=toll?.river===r ? toll : undefined;
  const landing=site ? new T.Vector2(site.x,site.z) : null;
  const piles=site ? site.piers.map(({box:{min,max}})=>new T.Vector3((min.x+max.x)/2,(min.z+max.z)/2,(max.x-min.x)/2)) : [];
  // Pigment only on the flowing reach over the crossing. The stream
  // stays opaque and continuous, with its original sampled swim plane.
  // Put the deep wash on the actual moving water, not a false floor in
  // the gap. Only the reach flowing below the broken pair gets this shade.
  const lips=crossings.filter(s=>s.tag==='bridge-span' && s.leg===4 && s.group===9640);
  let gorge:T.Vector3|undefined;
  if(lips.length===2) {
    const [west,east]=lips.map(s=>s.box).sort((a,b)=>a.min.x-b.min.x);
    const x=(west.max.x+east.min.x)/2,z=(west.min.z+west.max.z)/2;
    const water=riverSample(r,x,z);
    if(water && water.dist<water.halfWidth && water.surfaceY<west.min.y)
      gorge=new T.Vector3(x,z,(east.min.x-west.max.x)/2);
  }
  let ford:T.Vector4|undefined;
  const stones:T.Vector3[]=[],bounds=new T.Box2();
  for(const {tag,box:{min,max}} of crossings) {
    const x=(min.x+max.x)/2,z=(min.z+max.z)/2,hit=riverSample(r,x,z);
    if(!hit || hit.dist>hit.halfWidth+.65 || Math.abs(hit.surfaceY-max.y)>.6) continue;
    if(tag==='ford-paving') ford=new T.Vector4(min.x,min.z,max.x,max.z);
    if(tag==='stepping-stone') {
      const radius=Math.min(max.x-min.x,max.z-min.z)*.5;
      stones.push(new T.Vector3(x,z,radius));
      bounds.expandByPoint(new T.Vector2(x,z));
    }
  }
  if(stones.length) bounds.expandByScalar(1.45);
  else bounds.set(new T.Vector2(),new T.Vector2());
  if(!geo.index!.count) return [];
  // Foam belongs to the wet pool surface. Never project a plane through the bank.
  const hit=f && capContact(r,false,f.halfWidth,0,f);
  const pool=hit && f ? new T.Vector4(hit.x,hit.z,f.dir.x,f.dir.z) : null;
  const end=r.points.at(-1)!;
  const lip=upper ? new T.Vector4(upper.lip.x,upper.lip.z,upper.dir.x,upper.dir.z) : null;
  const water=new T.Mesh(geo, new T.ShaderMaterial({
    // Still ponds own their reflection over a same-height outlet. Bias
    // only raster depth, never move the sampled swim plane.
    polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1,
    defines:{GORGE:!!gorge,TRIBUTARY:!!join,MOUTH:!!wash.uniforms,PLUNGE:!!f,CREST:!!upper,FORD:!!ford,STONE_COUNT:stones.length,TOLL:!!landing,PILE_COUNT:piles.length},
    uniforms: { ...wash.uniforms, ...uniforms(field, b), time: { value: 0 }, flow: { value: r.flow },
      gorge:{value:gorge}, jet:{value:join?.jet}, ford:{value:ford}, stones:{value:stones}, landing:{value:landing}, piles:{value:piles},
      stoneBounds:{value:new T.Vector4(bounds.min.x,bounds.min.y,bounds.max.x,bounds.max.y)},
      contact:{value:hit ? new T.Vector4(hit.tangentX,hit.tangentZ,hit.radius,hit.along) : null},
      pool:{value:pool}, span:{value:hit?.width??0}, lip:{value:lip}, width:{value:upper?.halfWidth??0},
      cap:{value:new T.Vector3(end.x,end.y,r.widths.at(-1)!*.5)} },
    fog: true, lights: true, side: T.DoubleSide,
    vertexShader: `
      #include <fog_pars_vertex>
      ${shadowVertex}
      attribute float run;
      varying vec2 river;
      varying vec3 p;
      void main(){
        river=vec2(uv.x,run); p=position;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
        ${cast}
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec2 river;
      varying vec3 p;
      ${shadowFragment}
      uniform sampler2D field;
      uniform float time, flow;
      uniform bool inkPass;
      ${crestWash}
      ${wash.shader}
      ${tributaryWash}
      #ifdef TOLL
        uniform vec2 landing;
        #if PILE_COUNT > 0
          uniform vec3 piles[PILE_COUNT];
        #endif
      #endif
      #ifdef FORD
        uniform vec4 ford;
      #endif
      #if STONE_COUNT > 0
        uniform vec3 stones[STONE_COUNT];
        uniform vec4 stoneBounds;
      #endif
      #ifdef CREST
        uniform float width;
        uniform vec3 cap;
        uniform vec4 lip;
      #endif
      #ifdef PLUNGE
      uniform vec4 pool, contact;
      uniform float span;
      #endif
      #ifdef GORGE
      uniform vec3 gorge;
      #endif
      // A broad translucent wash, a loaded edge and one stray bristle. Travel
      // downstream, but let the brush lift independently on each strand.
      float current(float center, float width, float phase, float period, float drift) {
        float s=river.y-time*flow*drift;
        float wave=s*.57+phase;
        float pulse=sin(s*6.283/period+phase)+.48*sin(wave*.69-phase);
        float load=smoothstep(-.18,1.29,pulse);
        float d=river.x-center+.134*sin(wave*.74)+.046*sin(wave*1.86)+.02*sin(s*1.73+phase);
        float aa=max(.001,fwidth(d)*.55), tip=width*load;
        float wash=1.-smoothstep(0.,tip*6.+aa,abs(d+1.8*tip));
        float edge=1.-smoothstep(.1*tip,tip+aa,abs(d));
        float hair=1.-smoothstep(0.,.27*tip+aa,abs(d-tip*(1.9+.71*sin(wave))));
        return load*(.26*wash+.64*edge+.4*hair);
      }
      void main(){
        float x=river.x, s=river.y-time*flow;
        float tooth=texture2D(field,vec2(x*.89,s*.073)).r-.5;
        float bloom=texture2D(field,vec2(x*.16,river.y*.012)+.07*tooth).r;
        float pools=smoothstep(.47,.7,bloom+.28*tooth+.068*sin(river.y*.66+x*3.));
        vec3 col=mix(vec3(.65,.79,.84),vec3(.145,.31,.43),.65*pools+.21*abs(x)+.26*tooth);
        float ink=current(-.69,.018,.29,7.4,.74)+current(-.37,.029,3.7,10.1,1.06)
          +current(.04,.013,1.57,5.6,1.24)+current(.32,.033,5.36,9.3,.93)+current(.65,.021,2.46,6.5,.81);
        // Bank eddies stay in place while the tips curl around them.
        float bend=river.y+step(0.,x)*3.7;
        vec2 q=vec2((abs(x)-.82)*6.,(fract(bend/8.3)-.5)*3.6);
        float r=length(q)+.15*tooth;
        float arc=.5+.5*sin(atan(q.y,q.x+.0001)+r*4.-time*.94);
        float eddy=(1.-smoothstep(.015,.067+fwidth(r),abs(r-.79)))*arc;
        ink+=.61*eddy+.22*(1.-smoothstep(0.,.58,r));
        ink+=.53*(1.-smoothstep(0.,.012+fwidth(x),abs(abs(x)-.966+.038*tooth)));
        #ifdef FORD
          // Stationary, staggered courses seen through moving water. Distort
          // the inner joints, never the two outer edges of the walkable strip.
          vec2 curb=min(p.xz-ford.xy,ford.zw-p.xz);
          float margin=min(curb.x,curb.y);
          if(margin>0.) {
            vec2 uv=(p.xz-ford.xy)/(ford.zw-ford.xy)*vec2(4.,14.);
            uv+=.097*vec2(tooth,sin(s*3.1+tooth*8.))+.051*(bloom-.5);
            uv.x+=mod(floor(uv.y),2.)*.5;
            vec2 bevel=.5-abs(fract(uv)-.5);
            float edge=min(bevel.x,bevel.y);
            float slab=fract(dot(floor(uv),vec2(.382,.719)));
            vec3 slate=mix(vec3(.18,.27,.23),vec3(.53,.51,.35),slab);
            slate*=.24+.92*smoothstep(.016,.093,edge);
            slate+=vec3(.19,.23,.21)*smoothstep(.86,.965,fract(uv.y));
            float caustic=smoothstep(.53,.75,bloom+.28*tooth);
            col=mix(col,slate*(.8+.48*bloom+.51*tooth),(.77-.29*caustic)*smoothstep(.0,.13,margin));
            col+=vec3(.16,.21,.19)*caustic*smoothstep(.0,.2,margin);
            // Short combs of white water where the current climbs the curb.
            float crest=curb.x+.075*tooth+.054*sin(6.*s+9.*x);
            float flick=1.-smoothstep(.016,.084,abs(crest-.17));
            col+=vec3(.64,.76,.78)*flick*smoothstep(.29,.87,bloom+.37*sin(2.4*s+14.*x));
          }
        #endif
        #if STONE_COUNT > 0
          if(all(greaterThan(p.xz,stoneBounds.xy)) && all(lessThan(p.xz,stoneBounds.zw))) {
            float bank=10.;
            for(int i=0;i<STONE_COUNT;i++) bank=min(bank,length(p.xz-stones[i].xy)-stones[i].z);
            float wave=bank+.089*tooth+.034*sin(s*4.+x*13.);
            float foam=1.-smoothstep(.015,.07,abs(wave-.096));
            float tail=1.-smoothstep(.012,.046,abs(wave-.32-.095*sin(7.*x+s)));
            float ripple=smoothstep(.26,.85,bloom+.63*tooth+.34*sin(2.37*s+16.*x));
            col*=.26+.74*smoothstep(.0,.4,bank);
            col+=vec3(.88,.97,.96)*(.89*foam+.61*tail*ripple)*ripple;
          }
        #endif
        #ifdef TOLL
        {
          // Carry the upstream wash through the crossing. A little grey
          // jade settles only in pools; reserve lifted paper for the piles.
          vec2 toBridge=p.xz-landing;
          float reach=1.-smoothstep(18.,53.,length(toBridge));
          float shore=smoothstep(.76,.99,abs(x)+.11*tooth);
          float shade=1.-smoothstep(.95,4.8,abs(toBridge.y+.46*tooth));
          col=mix(col,vec3(.19,.29,.275),.32*pools*reach);
          col*=1.-reach*(.13+.12*shore+.34*shade);
          #if PILE_COUNT > 0
            if(shade>0. && reach>0.) for(int j=0;j<PILE_COUNT;j++) {
              vec2 offset=p.xz-piles[j].xy;
              float wake=length(offset*vec2(1.,.81))-piles[j].z+.06*tooth;
              float lift=1.-smoothstep(.024,.15,abs(wake-.073));
              col=mix(col,vec3(.79,.84,.84),lift*(.4+.58*tooth));
            }
          #endif
        }
        #endif
        #ifdef GORGE
          vec2 under=abs(p.xz-gorge.xy);
          float shade=(1.-smoothstep(gorge.z,gorge.z+6.,under.x))*(1.-smoothstep(2.,7.,under.y+.7*tooth));
          col=mix(col,col*vec3(.066,.137,.19),shade);
          // Three submerged voussoirs. Paint their distorted shapes below
          // the moving strokes, never a ledge or a snow-white stepping stone.
          if(shade>.05 && under.x>gorge.z-5.) {
            vec2 v=p.xz-gorge.xy;
            v.x=abs(v.x)-gorge.z+2.8;
            v.y+=p.x>gorge.x?1.42:-1.23;
            v+=vec2(.21*tooth,.074*sin(4.*s+x));
            vec2 block=abs(mat2(.86,.51,-.51,.86)*v)-vec2(.62,.39);
            float stone=max(block.x,block.y);
            if(p.x>gorge.x) {
              vec2 chip=abs(mat2(.94,-.34,.34,.94)*(v-vec2(-1.12,1.13)))-vec2(.36,.57);
              stone=min(stone,max(chip.x,chip.y));
            }
            col=mix(col,vec3(.12,.19,.23)*(.75+tooth),.59*(1.-smoothstep(-.08,.12,stone)));
          }
        #endif
        col=mix(col,vec3(.03,.09,.15),clamp(ink,0.,.9));
        #ifdef PLUNGE
          vec2 delta=p.xz-pool.xy;
          vec2 hit=vec2(dot(delta,pool.wz*vec2(-1.,1.))/span,dot(delta,pool.zw)*.42);
          vec3 fleck=texture2D(field,p.xz*.27+time*.19).rgb;
          float radial=length(hit)+.24*tooth+.14*(fleck.r-.5);
          float lace=smoothstep(.54,.98,sin(21.*radial-time*4.7))*smoothstep(.19,.71,fleck.g);
          float foam=1.-smoothstep(.42,1.22,radial-.15*lace);
          col=mix(col,vec3(.045,.197,.23),.73*(1.-smoothstep(.7,2.6,radial)));
          col=mix(col,vec3(.96,.98,.92),clamp(foam*(.84+tooth)+.64*lace*(1.-smoothstep(.78,2.31,radial)),0.,1.));
        #endif
        #ifdef TRIBUTARY
          float weight=0.;
          col=blendJet(col,p.xz-jet.xy,weight);
          col*=mix(shadowTint(),vec3(1.),.85*weight);
        #else
          col*=shadowTint();
        #endif
        #ifdef CREST
          vec2 deltaCap=p.xz-cap.xy;
          float rim=length(deltaCap)/cap.z;
          float bank=abs(dot(p.xz-lip.xy,vec2(-lip.w,lip.z)));
          float head=smoothstep(.53,.93,rim)*smoothstep(-.06,.23,dot(deltaCap,lip.zw)/cap.z)
            *(1.-smoothstep(width,width+.53,bank));
          col=mix(col,crestWash(p.xz,lip,time,field),head);
        #endif
        float nib=1.;
        #ifdef TRIBUTARY
          nib*=1.-.95*weight;
        #endif
        #ifdef MOUTH
          col=confluence(col,p.xz,false,nib);
        #endif
        #ifdef PLUNGE
          // Retrace capContact in the receiving reach's frame, not the jet's.
          // At a straight foot contact.w is zero. Keep the bank beyond the
          // last strand and the downstream foam free to take the normal nib.
          float across=abs(dot(delta,vec2(-contact.y,contact.x)));
          float u=min(across,span)/contact.z;
          float sag=contact.w*(1.-sqrt(max(0.,1.-u*u)));
          float reach=abs(dot(delta,contact.xy)+sag);
          nib*=smoothstep(.42,1.15,max(reach,across-span));
        #endif
        gl_FragColor=vec4(max(col,vec3(.02)),inkPass?nib:1.);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  withNib(water.material);
  reserveSurface(water.material,'river');
  return [water];
}
