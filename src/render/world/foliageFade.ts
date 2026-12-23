import { MeshDepthMaterial, Quaternion, Vector3, Vector4, type Material, type Object3D, type PerspectiveCamera } from 'three';
import type { CharacterView } from '../../core/contract';
import { CHARACTER_DRAW_DISTANCE } from '../characters';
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

// Blades and heavies publish a tell then the swing pose, but no attackPhase.
// A lock alone (or a feint) is not a warning. In battles the target can be another enemy.
function striking(a:CharacterView, player:CharacterView) {
  if(a.kind==='player' || a.targetId!==player.id || a.awareness!=='alert' ||
    a.hp<=0 || a.presence===0 || a.shadow || a.feint) return false;
  if(a.attackPhase) return a.attackPhase!=='recovery';
  switch(a.anim) {
    case 'attack': case 'shove': case 'sweep': case 'slam': case 'thrust':
    case 'rush': case 'leapStrike': case 'throw': case 'bowRelease': case 'cast': return true;
    default: return !!a.telegraph;
  }
}

// A cane can be the only thing concealing a waiting enemy of any class.
// Protect the entire angular silhouette, not just canes near his feet: a
// stalk right at the lens can cover a distant post too. No per-cane work.
const screens = 64;
export class CaneScreens {
  readonly count = { value: 0 };
  readonly cones = { value: Array.from({length:screens},()=>new Vector4()) };
  private readonly local=new Vector3();
  private readonly inverse=new Quaternion();
  readonly strikes={value:[new Vector4(0,0,0,0),new Vector4(0,0,0,0)]};
  private readonly owners:(number|undefined)[]=[undefined,undefined];
  resetStrikes() {
    for(let i=0;i<2;i++) {
      this.owners[i]=undefined;
      this.strikes.value[i].w=0;
    }
  }
  update(camera:PerspectiveCamera, actors:readonly CharacterView[], dt=0) {
    const eye=camera.position, player=actors.find(a=>a.kind==='player');
    // The game has one unparented chase camera; it may turn before the frustum rebuilds.
    const sx=camera.projectionMatrix.elements[0], sy=camera.projectionMatrix.elements[5];
    this.inverse.copy(camera.quaternion).invert();
    let n=0, near:CharacterView|undefined, next:CharacterView|undefined, dNear=Infinity, dNext=Infinity;
    for(let i=0;i<actors.length;i++) {
      const a=actors[i];
      if(player && striking(a,player)) {
        const d=(a.pos.x-player.pos.x)**2+(a.pos.y-player.pos.y)**2+(a.pos.z-player.pos.z)**2;
        if(d<dNear) { next=near; dNext=dNear; near=a; dNear=d; }
        else if(d<dNext) { next=a; dNext=d; }
        continue;
      }
      // A waiting blade can still be idle before its first crouch frame.
      // FOUND ambushers also remain unaware. The player is always unaware.
      if(a.kind==='player' || a.awareness!=='unaware' || a.hp<=0 || a.presence===0 ||
        (a.anim!=='crouch' && a.vel.x*a.vel.x+a.vel.z*a.vel.z>.01)) continue;
      // The sim includes the entire map. Don't spend cones on quiet rigs that
      // ActorInk.cadence has faded out. Keep both sides of a lock and all tells.
      if(player && (a.anim==='idle' || a.anim==='crouch' || a.anim==='sit') &&
        a.targetId==null && player.targetId!==a.id && !a.aim && !a.telegraph && !a.telegraphCommitted &&
        !a.attackPhase && !a.feint && !a.charge &&
        (a.pos.x-player.pos.x)**2+(a.pos.z-player.pos.z)**2>=CHARACTER_DRAW_DISTANCE**2) continue;
      const x=a.pos.x-eye.x, y=a.pos.y+a.height*.5-eye.y, z=a.pos.z-eye.z;
      // Enclose the idle rig, including both blades, scarf and ink outline.
      const d2=x*x+y*y+z*z, r=a.height;
      const p=this.local.set(x,y,z).applyQuaternion(this.inverse);
      if(p.z>r || (Math.abs(p.x)-r)*sx>r-p.z || (Math.abs(p.y)-r)*sy>r-p.z) continue;
      if(d2<=r*r || n===screens) { n=-1; break; } // lens in cover / overflow: keep cover solid
      const k=1/Math.sqrt(d2);
      this.cones.value[n++].set(x*k,y*k,z*k,Math.sqrt(1-r*r/d2));
    }
    this.count.value=n;
    // Keep each opening attached to its own striker when distances swap.
    // Close a displaced slot in place before reusing it; never sweep across a third rig.
    for(let i=0;i<2;i++) {
      const slot=this.strikes.value[i], id=this.owners[i];
      let a:CharacterView|undefined;
      if(slot.w>0) {
        if(near?.id===id) a=near;
        else if(next?.id===id) a=next;
      } else if(near && this.owners[1-i]!==near.id) a=near;
      else if(next && this.owners[1-i]!==next.id) a=next;
      if(a) {
        this.owners[i]=a.id;
        slot.set(a.pos.x,a.pos.y+a.height*.52,a.pos.z,Math.min(1,slot.w+dt/.1));
      } else {
        slot.w=Math.max(0,slot.w-dt/.14);
        if(!slot.w) this.owners[i]=undefined;
      }
    }
  }
}

export const caneSight = `
  uniform int screenCount;
  uniform vec4 screenCone[${screens}];
  uniform vec4 strikeChest[2];
  float caneCut(vec3 ray, vec3 chest, float width) {
    float d2=dot(chest,chest), along=dot(ray,chest);
    if(d2<.01 || along>=d2) return 0.;
    float t=clamp(along/d2,0.,1.);
    vec3 gap=ray-t*chest;
    // The old Sight box entered at .36 m padding; never use its wider
    // release band. Only the actual fragment on the bent cane can open.
    float edge=max(length(gap.xz),abs(gap.y)/3.);
    if(edge>=width) return 0.;
    float left=(d2-along)*inversesqrt(d2);
    float side=length(chest.xz);
    if(side>.1) left=min(left,side-dot(ray.xz,chest.xz)/side);
    return (1.-smoothstep(width-.14,width,edge))*smoothstep(0.,.27,left);
  }
  float caneCoverage(vec3 ray) {
    if(screenCount<0) return 1.;
    float cut=caneCut(ray,groveChest.xyz-cameraPosition,.36), blow=0.;
    for(int i=0;i<2;i++) {
      vec4 strike=strikeChest[i];
      if(strike.w>0.) {
        vec3 chest=strike.xyz-cameraPosition;
        if(dot(ray,chest)>0.) blow=max(blow,smoothstep(0.,1.,strike.w)*caneCut(ray,chest,.31));
      }
    }
    if(max(cut,blow)<=0.) return 1.;
    // An ambusher's silhouette takes precedence even over an overlapping strike.
    if(screenCount>0) {
      vec3 dir=normalize(ray);
      for(int i=0; i<screenCount; i++) {
        vec4 cone=screenCone[i];
        float margin=cone.w-dot(cone.xyz,dir);
        cut*=smoothstep(0.,.002,margin);
        // Feather a strike outside the protected cone, not a hard notch below the ambusher.
        blow*=smoothstep(0.,.045,margin);
      }
    }
    return 1.-max(cut,blow);
  }`;

/** Attach once at build time. No instance uploads for the fade.
 * Detail uses the stand's 3D radius; the outer forest uses the CPU's XZ cylinder.
 * Survey cameras keep the full forest, but still transition to silhouette cards. */
export class FoliageFade {
  readonly survey = { value: false };
  readonly screens = new CaneScreens();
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
      const cane=tree && (material.defines?.WELDED || material.defines?.INK_CANE_TIPS);
      if(cane) {
        shader.uniforms.strikeChest=this.screens.strikes;
        shader.uniforms.screenCount=this.screens.count;
        shader.uniforms.screenCone=this.screens.cones;
      }
      shader.fragmentShader = 'flat varying vec2 vGroveBand;\n' + (tree ? treeSight : screenDoor) + (cane ? caneSight : '') + '\n' + shader.fragmentShader.replace(shaderMain, `$&
        #ifdef INK_TREE_DOOR
          // Finish 6 is wood, 7 bamboo, 7.25 a snow-loaded cane.
          // p includes the spring bend. Never cut other welded props.
          #ifdef WELDED
            if (groveChest.w>0. && abs(finish-6.5)<1. &&
              (finish>6.5 ? caneCoverage(p-cameraPosition) : treeCoverage(p-cameraPosition))<groveThreshold()) discard;
          #elif defined(INK_CANE_TIPS)
            if (groveChest.w>0. && caneCoverage(-vViewPosition*mat3(viewMatrix))<groveThreshold()) discard;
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
