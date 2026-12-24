import { MathUtils, MeshDepthMaterial, Vector3, Vector4, type Material, type Object3D, type Sphere } from 'three';
import type { CharacterView } from '../../core/contract';
import { bodySight } from '../ink/sight';
import { guardRadius } from './looseCover';
import { forestReach } from './range';

// Metres from the camera, not from the player or the centre of a tile.
export const COVER_NEAR = 42, COVER_FAR = 128, TREE_NEAR = 63, TREE_FAR = 285;
export const HORIZON = { journey: TREE_FAR, ascent: 195 } as const;
export const FADE_START = .85;
export const BRUSH = { start: 21, end: 30, far: 96 } as const;

// Centred thresholds keep the two endpoints fully solid / fully absent.
// A card takes exactly the screen samples that its detailed crown gives up.
const shaderMain = /void main\s*\(\s*\)\s*\{/;
export const screenDoor = `
  float groveThreshold() {
    const mat4 ranks = mat4(0.,12.,3.,15., 8.,4.,11.,7., 2.,14.,1.,13., 10.,6.,9.,5.);
    ivec2 pixel = ivec2(gl_FragCoord.xy) & 3;
    return (ranks[pixel.x][pixel.y]+.5)/16.;
  }`;

// Shared by trunks, their separately streamed crowns, brush and red gates.
// Height is zero outside chase view. Never promote a partial cut to an
// instance fade: even the far side of the same branch may be behind him.
export const treeSight = screenDoor + bodySight + `
  uniform vec4 groveChest;
  uniform float groveFringe;
  #ifdef INK_SAKURA
    uniform vec4 cherryScreen;
  #endif
  float treeCoverage(vec3 ray) {
    vec3 chest=groveChest.xyz-cameraPosition;
    float gap=sightGap(ray,chest);
    // A sloping card can cross the depth stop within one stroke. Lift
    // the nib across those taps only; coverage still stops at gap zero.
    if(gap <= -min(.13,4.*fwidth(gap))) return 1.;
    float lead=smoothstep(0.,.13,gap);
    float d2=dot(ray,ray);
    float lens=1.-smoothstep(4.,9.,d2);
    float cut=max(lens,roundOpening(ray,chest,groveFringe));
    if(d2<9.) sightNib=0.;
    #ifdef INK_SAKURA
      // The maze fence can press the eye into its cherry screen. Keep
      // the shorter pre-802 clearance on rays into that disk alone.
      if(cherryScreen.w>0. && d2<9.) {
        float t=max(1.,dot(ray.xz,cherryScreen.xy)/max(.00001,dot(ray.xz,ray.xz)));
        float mask=clamp(cherryScreen.z-length(t*ray.xz-cherryScreen.xy),0.,1.);
        float left=dot(chest-ray,chest)/length(chest);
        float close=(1.-smoothstep(.72,1.35,sqrt(d2)))*smoothstep(0.,.32,left);
        cut=mix(cut,min(cut,close),mask*cherryScreen.w*lens);
      }
    #endif
    return sightCoverage(lead*cut);
  }`;

/** Attach once at build time. No instance uploads for the fade.
 * Detail uses the stand's 3D radius; the outer forest uses the CPU's XZ cylinder.
 * Survey cameras keep the full forest, but still transition to silhouette cards. */
export class FoliageFade {
  readonly survey = { value: false };
  readonly chest = { value: new Vector4(0,0,0,0) };
  readonly fringe = { value: 0 };
  readonly cherryScreen = { value: new Vector4(0,0,0,0) };
  updateFringe(eye:Vector3,actors:readonly CharacterView[],clearing?:Sphere) {
    // Bound the optional opening by the nearest ray touching a waiting rig,
    // including scarf and weapon. A sentry behind the lens needn't narrow it.
    const p=this.chest.value, dx=p.x-eye.x,dy=p.y-eye.y,dz=p.z-eye.z;
    const reach=Math.hypot(dx,dy,dz);
    // The stone's clearing is screened even after its guard leaves. Its
    // bounding sphere includes one extra metre around the authored disk.
    let edge=1;
    if(clearing) {
      const d=Math.hypot(p.x-clearing.center.x,p.z-clearing.center.z)-clearing.radius;
      edge=1-MathUtils.smoothstep(d,-1.7,-1)+MathUtils.smoothstep(d,40,45);
      this.cherryScreen.value.set(clearing.center.x-eye.x,clearing.center.z-eye.z,clearing.radius,1-edge);
    } else this.cherryScreen.value.w=0;
    for(let i=0;edge && i<actors.length;i++) {
      const a=actors[i];
      if(a.kind==='player' || a.hp<=0 || a.presence===0 || a.awareness==='alert') continue;
      const range=(a.pos.x-p.x)**2+(a.pos.z-p.z)**2;
      if(range>=42**2) continue;
      const x=a.pos.x-eye.x,y=a.pos.y+a.height*.5-eye.y,z=a.pos.z-eye.z;
      const r=guardRadius(a), d2=x*x+y*y+z*z;
      const along=(x*dx+y*dy+z*dz)/Math.max(.001,reach);
      if(along<=-r) continue;
      // Distance from chest to the tangent ray of the guard's sphere.
      const side2=Math.max(0,d2-along*along);
      const gap=d2<=r*r ? 0 : reach*(Math.sqrt(side2*(d2-r*r))-along*r)/d2;
      edge=Math.min(edge,Math.max(gap/2.4,MathUtils.smoothstep(range,40**2,42**2)));
    }
    this.fringe.value=edge;
  }
  // cameraPosition in the depth pass is the light, not the viewer.
  private readonly brushEye = { value: new Vector3() };
  readonly beforeBrushShadow: Object3D['onBeforeShadow'] = (_renderer, _scene, view) => {
    this.brushEye.value.setFromMatrixPosition(view.matrixWorld);
  };
  constructor(readonly horizon: number = HORIZON.ascent) {}

  bindTree(material: Material, far = forestReach, scrub = false) {
    material.defines = { ...material.defines, INK_TREE_DOOR: 1 };
    this.bind(material,far,false,scrub);
  }

  bind(material: Material, far = forestReach, card = false, brush = false) {
    const compile = material.onBeforeCompile;
    const depth = brush && material instanceof MeshDepthMaterial;
    material.defines = { ...material.defines, INK_FOLIAGE_FADE: 1 };
    if (card) material.defines.INK_HORIZON_CARD = 1;
    if (brush) material.defines.INK_BRUSH_LOD = 1;
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      shader.uniforms.groveFar = { value: far };
      shader.uniforms.groveSurvey = this.survey;
      if (depth) shader.uniforms.brushEye = this.brushEye;
      const tree=material.defines?.INK_TREE_DOOR;
      shader.vertexShader = `
        #ifdef INK_BRUSH_LOD
          attribute vec4 brushDetail;
          ${depth ? 'uniform vec3 brushEye;' : ''}
        #endif
        uniform float groveFar;
        uniform bool groveSurvey;
        flat varying vec2 vGroveBand;
        float groveCoverage(float d, float radius) {
          return 1.-smoothstep(${FADE_START}*radius,radius,d);
        }\n` + shader.vertexShader.replace(shaderMain, `$&
          vGroveBand = vec2(1.);
          #ifdef USE_INSTANCING
            vec3 groveDelta = instanceMatrix[3].xyz-${depth ? 'brushEye' : 'cameraPosition'};
            float outerBand = groveSurvey ? 1. : groveCoverage(length(groveDelta.xz),${forestReach}.);
            #ifndef WELDED
              vGroveBand.x = groveFar == ${forestReach}. ? outerBand : groveCoverage(length(groveDelta),groveFar);
              vGroveBand.y = outerBand;
            #elif defined(USE_COLOR_ALPHA)
              // The welded wash also paints village props. Only finishes 6/7
              // (trunks/canes, as in pigment.ts) belong to the forest.
              if (abs(color.a*255.-6.5) < 1.) vGroveBand.x = outerBand;
            #endif
          #endif`);
      if(brush) {
        // Only the base casts. Keep that full frond in shadow while colour
        // trades the fine pinnae (+1) for the wide rim (-1) at 21–30 m.
        shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',depth ? `$&
          transformed=mix(brushDetail.xyz,transformed,vGroveBand.x);` : `$&
          float blend=smoothstep(${BRUSH.start}.,${BRUSH.end}.,length(groveDelta));
          float span=brushDetail.w>.5 ? 1.-blend : brushDetail.w<-.5 ? mix(.07,1.,blend) : 1.;
          transformed=mix(brushDetail.xyz,transformed,span*vGroveBand.x);`);
        // Tall maple scrub uses the same folded geometry, but its colour
        // still needs the sight opening. Never cut its shadow or fold twice.
        if(depth || !material.defines?.INK_TREE_DOOR) return;
      }
      if(tree) {
        shader.uniforms.groveChest=this.chest;
        shader.uniforms.groveFringe=this.fringe;
        if(material.defines?.INK_SAKURA) shader.uniforms.cherryScreen=this.cherryScreen;
        shader.fragmentShader=shader.fragmentShader.replace('#include <colorspace_fragment>',
          'gl_FragColor.a*=sightNib;\n#include <colorspace_fragment>');
      }
      shader.fragmentShader = 'flat varying vec2 vGroveBand;\n' + (tree ? treeSight : screenDoor) + '\n' + shader.fragmentShader.replace(shaderMain, `$&
        #ifdef INK_TREE_DOOR
          // Finish 6 is wood, 7 bamboo, 7.25 a snow-loaded cane.
          // p includes the spring bend. Never cut other welded props.
          #ifdef WELDED
            if (groveChest.w>0. && abs(finish-6.5)<1. && treeCoverage(p-cameraPosition)<groveThreshold()) discard;
          #else
            if (groveChest.w>0. && treeCoverage(-vViewPosition*mat3(viewMatrix))<groveThreshold()) discard;
          #endif
        #endif
        #ifdef INK_HORIZON_CARD
          float rank = groveThreshold();
          if (rank <= vGroveBand.x || rank > vGroveBand.y) discard;
        #elif !defined(INK_BRUSH_LOD)
          if (vGroveBand.x < 1. && groveThreshold() > vGroveBand.x) discard;
        #endif`);
    };
  }
}
