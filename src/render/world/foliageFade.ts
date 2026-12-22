import { MeshDepthMaterial, Vector3, Vector4, type Material, type Object3D } from 'three';
import { forestReach } from './range';

// Metres from the camera, not from the player or the centre of a tile.
export const COVER_NEAR = 42, COVER_FAR = 128, TREE_NEAR = 63, TREE_FAR = 285;
export const HORIZON = { journey: TREE_FAR, ascent: 195 } as const;
export const FADE_START = .85;
export const BRUSH = { start: 21, end: 30, far: 96 } as const;

// Centred thresholds keep the two endpoints fully solid / fully absent.
// A card takes exactly the screen samples that its detailed crown gives up.
const shaderMain = /void main\s*\(\s*\)\s*\{/;
const screenDoor = `
  float groveThreshold() {
    const mat4 ranks = mat4(0.,12.,3.,15., 8.,4.,11.,7., 2.,14.,1.,13., 10.,6.,9.,5.);
    ivec2 pixel = ivec2(gl_FragCoord.xy) & 3;
    return (ranks[pixel.x][pixel.y]+.5)/16.;
  }`;

// Shared by the grove and custom cane shaders. Use the position after
// bending or morphing, so just the obstructing part of a stem opens.
// No CPU occlusion checks, extra passes or per-instance fade stream.
export const treeSight = screenDoor + `
  uniform vec4 groveChest;
  float treeCoverage(vec3 ray) {
    vec3 toBody=groveChest.xyz-cameraPosition;
    float reach2=dot(toBody,toBody);
    float forward=dot(ray,toBody);
    if (forward>=reach2 || reach2<.001) return 1.;
    float t=clamp(forward/reach2,0.,1.);
    vec3 gap=ray-t*toBody;
    // Open from the lens towards shoulders and a fighter at arm's length.
    // Stop at the player's ground plane, even looking steeply downhill.
    float side=length(toBody.xz);
    float left=(reach2-forward)*inversesqrt(reach2);
    if (side>.1) left=min(left,side-dot(ray.xz,toBody.xz)/side);
    float width=mix(.44,1.22,t);
    gap.y*=.77;
    float cut=1.-smoothstep(width,width+.48,length(gap));
    float lens=1.-smoothstep(.72,1.35,length(ray));
    return 1.-max(lens,cut)*smoothstep(0.,min(.32,.38*sqrt(reach2)),left);
  }`;

/** Attach once at build time. No instance uploads for the fade.
 * Detail uses the stand's 3D radius; the outer forest uses the CPU's XZ cylinder.
 * Survey cameras keep the full forest, but still transition to silhouette cards. */
export class FoliageFade {
  readonly survey = { value: false };
  readonly chest = { value: new Vector4(0,0,0,0) };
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
      const tree=material.defines?.INK_TREE_DOOR;
      if(tree) shader.uniforms.groveChest=this.chest;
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
