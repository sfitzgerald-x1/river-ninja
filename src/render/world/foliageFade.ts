import { MathUtils, MeshDepthMaterial, Quaternion, Vector3, Vector4, type BufferGeometry, type Material, type Matrix4, type Object3D, type PerspectiveCamera, type Sphere } from 'three';
import type { CharacterView } from '../../core/contract';
import { caneFlex } from './bamboo';
import type { Stem } from './stems';
import { forestReach, Range } from './range';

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

// Broadleaf and conifer canopies can open locally. A slender cane cannot:
// a single protected patch would leave a detached section of the shaft.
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

// Both tiers use the same screen-door rank. Work on the actual bent leaf,
// not its root: one hedge spans several metres on either side of the trail.
const hedgeSight=screenDoor+`
  uniform vec4 groveChest;
  uniform float hedgeFeather;
  float hedgeCoverage(vec3 ray) {
    vec3 target=groveChest.xyz-cameraPosition;
    float reach2=dot(target,target);
    float depth=dot(ray,target);
    float d2=dot(ray,ray);
    if (d2<4.) return 0.;
    if (depth<=0. || reach2<.001 || d2>reach2+4.) return 1.;
    float t=depth/reach2;
    vec3 gap=ray-t*target;
    gap.y*=.57;
    float width=.58*t;
    float dist=length(gap);
    float body=1.-smoothstep(width,width+.18*t,dist);
    float edge=1.-smoothstep(width,width+.48,dist);
    float lens=1.-smoothstep(4.,5.76,d2);
    float stop=1.-smoothstep(.0,.24,(t-1.)*sqrt(reach2));
    return 1.-max(hedgeFeather*lens,mix(body,edge,hedgeFeather)*stop);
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

// A near-lens cane can be the only thing concealing an ambusher. Test the
// entire cane against the cone to the rig, not individual screen fragments.
// At depth t the cone is a ball of radius t*r around t*centre, 0 <= t <= 1.
// Bound t with the horizontal distance to the cylinder, then reject if the
// cone misses it in height or in plan. All coordinates relative to the eye.
function screensRig(rig:Vector4,x:number,z:number,radius:number,bottom:number,top:number) {
  const d2=rig.x*rig.x+rig.z*rig.z, d=Math.sqrt(d2), r=rig.w;
  const range=Math.sqrt(x*x+z*z);
  const lo=Math.max(0,(range-radius)/(d+r)), hi=d>r ? Math.min(1,(range+radius)/(d-r)) : 1;
  if(lo>hi || Math.max(lo*(rig.y+r),hi*(rig.y+r))<bottom || Math.min(lo*(rig.y-r),hi*(rig.y-r))>top) return false;
  const t=d2 ? MathUtils.clamp((x*rig.x+z*rig.z)/d2,lo,hi) : 0;
  return (x-t*rig.x)**2+(z-t*rig.z)**2 <= (radius+hi*r)**2;
}

// Evaluate the bent centre at sightline height once per stalk. Keep the
// player corridor slightly wider than the two independent strike corridors.
function opening(eye:Vector3,target:Vector4,m:Matrix4['elements'],width:number) {
  const dx=target.x-eye.x,dz=target.z-eye.z,d2=dx*dx+dz*dz;
  if(d2<.001) return 0;
  const x=m[12]-eye.x,z=m[14]-eye.z;
  const t=(x*dx+z*dz)/d2;
  if(t<-.25 || t>1.25) return 0;
  const y=eye.y+t*(target.y-eye.y)-m[13]-.6;
  if(y< -1 || y>m[5]+1) return 0;
  const bend=caneFlex(m[5],y), bx=x+m[4]*bend,bz=z+m[6]*bend;
  const along=(bx*dx+bz*dz)/d2;
  if(along>=1 || along<0) return 0;
  const edge=Math.sqrt((bx-along*dx)**2+(bz-along*dz)**2);
  return (1-MathUtils.smoothstep(edge,width-.14,width))*MathUtils.smoothstep((1-along)*Math.sqrt(d2),0,.27);
}

const screens=64, openings=32, lensFirst=[true,false] as const;
export class CaneScreens {
  readonly count={value:0};
  private readonly rigs=Array.from({length:screens},()=>new Vector4());
  protects(x:number,z:number,radius:number,bottom:number,top:number) {
    if(this.count.value<0) return true;
    for(let i=0;i<this.count.value;i++) if(screensRig(this.rigs[i],x,z,radius,bottom,top)) return true;
    return false;
  }
  private readonly canes=new Range<{shaft:Matrix4; crown?:Matrix4; snow:boolean}>(20);
  private sprays?:BufferGeometry;
  private flags=new Uint8Array(0);
  setSprays(near:BufferGeometry) {
    this.sprays=near;
    this.flags=new Uint8Array(near.attributes.position.count);
  }
  // A crown's outer bound can contain the camera even with all its leaves
  // overhead. Clip actual triangles against the sight corridor, or against
  // a square cone enclosing a waiting rig. Reject only on a shared plane.
  private sprayCovers(rig:Vector4,eye:Vector3,c:Matrix4['elements'],snow:boolean,padding=0) {
    const g=this.sprays;
    if(!g) return true;
    const p=snow && g.attributes.loadedTip || g.attributes.position;
    const {x,y,z,w:r}=rig, side=Math.hypot(x,z), d=Math.sqrt(side*side+y*y);
    if(side<.001) return !padding;
    const slope=padding ? 0 : r/Math.sqrt(d*d-r*r), f=this.flags;
    for(let i=0;i<p.count;i++) {
      const u=p.getX(i),v=p.getY(i),w=p.getZ(i);
      const a=c[0]*u+c[4]*v+c[8]*w+c[12]-eye.x,b=c[5]*v+c[13]-eye.y,
        h=c[2]*u+c[6]*v+c[10]*w+c[14]-eye.z;
      const along=(a*x+h*z)/side, depth=(along*side+b*y)/d;
      const right=(a*z-h*x)/side, up=(b*side-along*y)/d, width=padding || depth*slope+.002;
      f[i]=(right>width?1:0)|(right< -width?2:0)|(up>width?4:0)|(up< -width?8:0)|(depth<0?16:0)|(depth>d+r?32:0);
    }
    const ix=g.index!.array;
    for(let i=0;i<ix.length;i+=3) if(!(f[ix[i]]&f[ix[i+1]]&f[ix[i+2]])) return true;
    return false;
  }
  private readonly ray=new Vector4();
  private cut(eye:Vector3,target:Vector4,m:Matrix4['elements'],c:Matrix4['elements']|undefined,snow:boolean,width:number) {
    const shaft=opening(eye,target,m,width);
    // A leaf can cross the sightline well away from its parent. Check the
    // spray only when its lowest blades reach the eye-to-chest corridor.
    if(!c || shaft===1 || c[13]+3*c[5]>Math.max(eye.y,target.y)+width) return shaft;
    const x=target.x-eye.x,z=target.z-eye.z;
    const t=MathUtils.clamp(((m[12]-eye.x)*x+(m[14]-eye.z)*z)/Math.max(.001,x*x+z*z),0,1);
    if((m[12]-eye.x-t*x)**2+(m[14]-eye.z-t*z)**2>6**2) return shaft;
    const ray=this.ray.set(x,target.y-eye.y,z,0);
    return this.sprayCovers(ray,eye,c,snow,width) ? 1 : shaft;
  }
  readonly openCount={value:0};
  readonly roots={value:Array.from({length:openings},()=>new Vector4())};
  readonly tips={value:Array.from({length:openings},()=>new Vector4())};
  plant(shaft:Matrix4,crown?:Matrix4,snow=false) {
    this.canes.add({shaft,crown,snow},shaft.elements[12],shaft.elements[14]);
  }
  private readonly local=new Vector3();
  private readonly inverse=new Quaternion();
  readonly strikes={value:[new Vector4(0,0,0,0),new Vector4(0,0,0,0)]};
  private readonly owners:(number|undefined)[]=[undefined,undefined];
  resetStrikes() {
    this.openCount.value=0;
    for(let i=0;i<2;i++) {
      this.owners[i]=undefined;
      this.strikes.value[i].w=0;
    }
  }
  update(camera:PerspectiveCamera, actors:readonly CharacterView[], dt=0, chest?:Vector4) {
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
      // Bow reach from the player, not the 300 m character draw distance.
      if(player && (a.pos.x-player.pos.x)**2+(a.pos.z-player.pos.z)**2>40**2) continue;
      const x=a.pos.x-eye.x, y=a.pos.y+a.height*.5-eye.y, z=a.pos.z-eye.z;
      // Enclose the idle rig, including both blades, scarf and ink outline.
      const d2=x*x+y*y+z*z, r=a.height;
      const p=this.local.set(x,y,z).applyQuaternion(this.inverse);
      if(p.z>r || (Math.abs(p.x)-r)*sx>r-p.z || (Math.abs(p.y)-r)*sy>r-p.z) continue;
      if(d2<=r*r || n===screens) { n=-1; break; } // lens in cover / overflow: keep cover solid
      this.rigs[n++].set(x,y,z,r);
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
    this.openCount.value=0;
    if(!chest || !chest.w) return;
    const canes=this.canes;
    canes.pick(eye);
    // Keep lens and body openings ahead of strike-only slots so a full
    // list of attackers' canes can never crowd the player out.
    let protectedCount=0;
    for(const atLens of lensFirst) stalk: for(let i=0;i<canes.count;i++) {
      const {shaft,crown,snow}=canes.nearby[i], m=shaft.elements;
      const x=m[12]-eye.x,z=m[14]-eye.z;
      const range2=x*x+z*z;
      if(range2>(atLens ? 4 : 20**2)) continue;
      const c=crown?.elements;
      // At the lens a single intact stalk can fill a third of the view.
      // Within 2 m of its vertical span it always clears, even over a post.
      const dy=Math.max(0,m[13]-eye.y,eye.y-m[13]-Math.max(m[5],3.725));
      const lens=range2+dy*dy<4;
      if(lens!==atLens) continue;
      const body=lens ? 1 : this.cut(eye,chest,m,c,snow,.36);
      let cut=body;
      // A saturated guard list suppresses strikes, never the player's view.
      for(let j=0;n>=0 && j<2;j++) {
        const s=this.strikes.value[j];
        if(s.w>0 && cut<1) cut=Math.max(cut,MathUtils.smoothstep(s.w,0,1)*this.cut(eye,s,m,c,snow,.31));
      }
      if(!cut) continue;
      // Protect an ambush against a strike opening, never against the
      // player's own sightline. A striker must not widen its feather either.
      for(let j=0;cut>body && j<n;j++) {
        const rig=this.rigs[j];
        // Enclose the full bent sleeve and the independently raked sprays,
        // including the lowest snow-loaded blades. Either veto holds both.
        const height=Math.max(m[5],3.725);
        const radius=.5*Math.hypot(m[0],m[10])+Math.hypot(m[4],m[6])*caneFlex(m[5],height-.6);
        if(screensRig(rig,x,z,radius,m[13]-eye.y,m[13]+height-eye.y) ||
          (c && screensRig(rig,c[12]+5.5*c[4]-eye.x,c[14]+5.5*c[6]-eye.z,
          2.1*Math.hypot(c[0],c[2])+3*Math.hypot(c[4],c[6]),c[13]+3*c[5]-eye.y,c[13]+8.5*c[5]-eye.y) &&
          this.sprayCovers(rig,eye,c,snow))) {
          if(!body) continue stalk;
          cut=body;
        }
      }
      const end=this.openCount.value;
      if(!body && end===openings) continue;
      const k=body ? protectedCount++ : end;
      if(end<openings) {
        if(k<end) {
          this.roots.value[end].copy(this.roots.value[k]);
          this.tips.value[end].copy(this.tips.value[k]);
        }
        this.openCount.value++;
      }
      this.roots.value[k].set(m[12],m[13],m[14],1-cut);
      const tip=this.tips.value[k];
      if(c) tip.set(c[12],c[13],c[14],1-cut);
      else tip.set(0,0,0,1);
      if(protectedCount===openings) return;
    }
  }
}

// Compaction may reorder stems and crowns separately. Look up the same
// coverage by their respective matrix translations (both uploaded as f32).
const caneSight = `
  uniform int openCount;
  uniform vec4 openCane[${openings}];
  flat varying float vCaneCoverage;
  float caneCoverage(vec3 root) {
    vec2 d=root.xz-cameraPosition.xz;
    if(dot(d,d)<24.*24.) for(int i=0;i<openCount;i++) {
      if(all(equal(root,openCane[i].xyz))) return openCane[i].w;
    }
    return 1.;
  }`;

// Only the low maze cherries have a single graft. Match its actual matrix
// and the separate bark matrix after each draw has compacted its own slots.
const cherrySlots=16;
class CherryScreens {
  readonly count={value:0};
  readonly roots={value:Array.from({length:cherrySlots},()=>new Vector4())};
  readonly forks={value:Array.from({length:cherrySlots},()=>new Vector4())};
  private readonly trees=new Range<{stem:Stem; graft:Matrix4}>(20);
  plant(stem:Stem,graft:Matrix4) {
    const m=stem.transform.elements;
    this.trees.add({stem,graft},m[12],m[14]);
  }
  private readonly secret=new Vector4();
  update(eye:Vector3,chest:Vector4,guards:CaneScreens,clearing?:Sphere) {
    this.count.value=0;
    const trees=this.trees;
    if(!trees.nearby.length || guards.count.value<0) return;
    const dx=chest.x-eye.x,dy=chest.y-eye.y,dz=chest.z-eye.z;
    const d2=dx*dx+dz*dz, side=Math.sqrt(d2);
    if(side<.001) return;
    let screen=1;
    if(clearing) {
      const c=clearing.center;
      this.secret.set(c.x-eye.x,c.y-eye.y,c.z-eye.z,clearing.radius);
      // Preserve cover within bow range of the entire disk. A distant
      // clearing entering the frustum must not snap a foreground tree shut.
      screen=MathUtils.smoothstep(Math.hypot(c.x-chest.x,c.z-chest.z)-clearing.radius,40,45);
    }
    trees.pick(eye);
    for(let i=0;i<trees.count;i++) {
      const {stem,graft}=trees.nearby[i],m=stem.transform.elements,g=graft.elements;
      const x=m[12]-eye.x,z=m[14]-eye.z,t=(x*dx+z*dz)/d2;
      // Fade across the chase segment, never simply by proximity to a fork.
      // The feather crosses the lens but stops at the runner's ground plane.
      if(t*side< -1 || t>=1) continue;
      const y=t*dy+eye.y, above=Math.max(0,y-stem.top,m[13]-y);
      const radius=(stem.box.max.x-stem.box.min.x)*.5;
      const edge=Math.sqrt((x-t*dx)**2+(z-t*dz)**2+above*above)-radius;
      let cut=(1-MathUtils.smoothstep(edge,.74,1.34))*MathUtils.smoothstep(t*side,-1,0)*MathUtils.smoothstep((1-t)*side,0,.45);
      if(!cut) continue;
      const {center:c,radius:r}=stem.bounds;
      // Keep the entire tree when even its outer petals could screen the find.
      if(screen<1 && screensRig(this.secret,c.x-eye.x,c.z-eye.z,r,c.y-eye.y-r,c.y-eye.y+r)) cut*=screen;
      if(!cut) continue;
      if(guards.count.value) {
        // Never widen the existing player hole across a waiting rig. Keep
        // the full bend and fork inside the veto, not just the solid column.
        const reach=stem.elbow.length()+radius*1.6;
        if(guards.protects(x,z,reach,m[13]-eye.y,stem.top-eye.y)) continue;
        if(guards.protects(c.x-eye.x,c.z-eye.z,r,c.y-eye.y-r,c.y-eye.y+r)) {
          // The former crown fade already exposed this much, but no more.
          const span=Math.hypot(g[0],g[2]);
          const range=Math.hypot(x+stem.elbow.x,stem.top-.08-eye.y,z+stem.elbow.z);
          cut=Math.min(cut,1-MathUtils.smoothstep(range,.26*span,.37*span));
        }
      }
      if(!cut) continue;
      const k=this.count.value++;
      this.roots.value[k].set(m[12],m[13],m[14],1-cut);
      this.forks.value[k].set(g[12],g[13],g[14],1-cut);
      if(this.count.value===cherrySlots) break;
    }
  }
}

const cherrySight=`
  uniform int cherryCount;
  uniform vec4 openCherry[${cherrySlots}];
  float cherryCoverage(vec3 root) {
    vec2 d=root.xz-cameraPosition.xz;
    if(dot(d,d)<24.*24.) for(int i=0;i<cherryCount;i++) {
      if(all(equal(root,openCherry[i].xyz))) return openCherry[i].w;
    }
    return 1.;
  }`;

/** Attach once at build time. No instance uploads for the fade.
 * Detail uses the stand's 3D radius; the outer forest uses the CPU's XZ cylinder.
 * Survey cameras keep the full forest, but still transition to silhouette cards. */
export class FoliageFade {
  readonly survey = { value: false };
  readonly screens = new CaneScreens();
  readonly cherries = new CherryScreens();
  readonly chest = { value: new Vector4(0,0,0,0) };
  // cameraPosition in the depth pass is the light, not the viewer.
  private readonly brushEye = { value: new Vector3() };
  readonly beforeBrushShadow: Object3D['onBeforeShadow'] = (_renderer, _scene, view) => {
    this.brushEye.value.setFromMatrixPosition(view.matrixWorld);
  };
  constructor(readonly horizon: number = HORIZON.ascent) {}

  readonly hedgeFeather={value:0};
  updateHedge(actors:readonly CharacterView[],clearing?:Sphere) {
    const p=this.chest.value;
    // The disk includes a metre of crown margin. Keep the outside screen
    // even after the guard leaves. Only feather while inside the clearing.
    let edge=clearing ? 1-MathUtils.smoothstep(Math.hypot(p.x-clearing.center.x,p.z-clearing.center.z),
      clearing.radius-1.7,clearing.radius-1) : 1;
    // Never widen the player/lens cut for a waiting rig. Veto the whole
    // fringe, including any weapon or trailing scarf, not just the torso.
    for(let i=0;edge && i<actors.length;i++) {
      const a=actors[i];
      if(a.kind==='player' || a.hp<=0 || a.presence===0 || a.awareness==='alert') continue;
      edge=Math.min(edge,MathUtils.smoothstep((a.pos.x-p.x)**2+(a.pos.z-p.z)**2,40**2,42**2));
    }
    this.hedgeFeather.value=edge;
  }
  bindHedge(material:Material) {
    material.defines={...material.defines,INK_HEDGE:1};
    this.bind(material,BRUSH.far,false,true);
  }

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
      const cherry=tree && (material.defines?.WELDED || material.defines?.INK_SAKURA);
      if(cherry) {
        shader.uniforms.cherryCount=this.cherries.count;
        shader.uniforms.openCherry=material.defines?.WELDED ? this.cherries.roots : this.cherries.forks;
      }
      shader.vertexShader = `
        ${cherry ? cherrySight : ''}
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
            ${cherry ? `
              // Preserve the player opening even if a guard vetoes a wider cut.
              #ifdef INK_SAKURA
                if(cherryCount>0) vGroveBand.x=min(vGroveBand.x,cherryCoverage(instanceMatrix[3].xyz));
              #elif defined(USE_COLOR_ALPHA) && defined(USE_INSTANCING_COLOR)
                if(cherryCount>0 && instanceColor.r==2. && abs(color.a*255.-6.)<.5)
                  vGroveBand.x=min(vGroveBand.x,cherryCoverage(instanceMatrix[3].xyz));
              #endif` : ''}
          #endif`);
      if(brush) {
        // Only the base casts. Keep that full frond in shadow while colour
        // trades the fine pinnae (+1) for the wide rim (-1) at 21–30 m.
        shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',depth ? `$&
          transformed=mix(brushDetail.xyz,transformed,vGroveBand.x);` : `$&
          float blend=smoothstep(${BRUSH.start}.,${BRUSH.end}.,length(groveDelta));
          float span=brushDetail.w>.5 ? 1.-blend : brushDetail.w<-.5 ? mix(.07,1.,blend) : 1.;
          transformed=mix(brushDetail.xyz,transformed,span*vGroveBand.x);`);
        if(!depth && material.defines?.INK_HEDGE) {
          shader.uniforms.groveChest=this.chest;
          shader.uniforms.hedgeFeather=this.hedgeFeather;
          shader.fragmentShader=hedgeSight+'\n'+shader.fragmentShader.replace(shaderMain,`$&
            if(groveChest.w>0. && hedgeCoverage(-vViewPosition*mat3(viewMatrix))<groveThreshold()) discard;`);
          return;
        }
        // Tall maple scrub uses the same folded geometry, but its colour
        // still needs the sight opening. Never cut its shadow or fold twice.
        if(depth || !material.defines?.INK_TREE_DOOR) return;
      }
      if(tree) shader.uniforms.groveChest=this.chest;
      const cane=tree && (material.defines?.WELDED || material.defines?.INK_CANE_TIPS);
      if(cane) {
        shader.uniforms.openCount=this.screens.openCount;
        shader.uniforms.openCane=material.defines?.WELDED ? this.screens.roots : this.screens.tips;
        shader.vertexShader=caneSight+shader.vertexShader.replace(shaderMain,`$&
          vCaneCoverage=1.;
          #ifdef USE_INSTANCING
            vCaneCoverage=caneCoverage(instanceMatrix[3].xyz);
          #endif`);
      }
      shader.fragmentShader = 'flat varying vec2 vGroveBand;\n' + (tree ? treeSight : screenDoor) + (cane ? 'flat varying float vCaneCoverage;' : '') + '\n' + shader.fragmentShader.replace(shaderMain, `$&
        #ifdef INK_TREE_DOOR
          // Finish 6 is wood, 7 bamboo, 7.25 a snow-loaded cane.
          // p includes the spring bend. Never cut other welded props.
          #ifdef WELDED
            if (groveChest.w>0. && abs(finish-6.5)<1. &&
              (finish>6.5 ? vCaneCoverage : treeCoverage(p-cameraPosition))<groveThreshold()) discard;
          #elif defined(INK_CANE_TIPS)
            if (groveChest.w>0. && vCaneCoverage<groveThreshold()) discard;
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
