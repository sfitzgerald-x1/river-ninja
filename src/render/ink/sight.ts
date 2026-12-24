import * as T from 'three';
import type { CharacterView } from '../../core/contract';

// Choose once at page load: no program change when a player enters cover.
const rimCell = new URLSearchParams(globalThis.location?.search).get('rim') === 'coarse' ? 7 : 3;

// Test actual bent surfaces, not placement bounds. A pitched camera can
// see a low bough on the near side in plan but beyond the runner in depth.
// Both limits feather on the camera side; neither extends the opening.
export const bodySight=`
  #ifndef INK_BODY_SIGHT
  #define INK_BODY_SIGHT
  // One screen-locked rank through every layer. Neither the world-space
  // wind nor an instance's seed moves the pattern across the screen.
  float sightPixel(float cut) {
    const mat4 ranks=mat4(0.,12.,3.,15., 8.,4.,11.,7., 2.,14.,1.,13., 10.,6.,9.,5.);
    ivec2 cell=ivec2(gl_FragCoord.xy/${rimCell}.)&3;
    return step((ranks[cell.x][cell.y]+.5)/16.,cut);
  }
  float sightNib=1.;
  float sightCoverage(float cut) {
    sightNib*=1.-smoothstep(0.,.5/16.,cut);
    return 1.-sightPixel(cut);
  }
  float sightGap(vec3 ray, vec3 chest) {
    float span=dot(chest.xz,chest.xz);
    float along=dot(ray.xz,chest.xz);
    if(along<=0. || span<.0001) return -1.;
    float lead=(mat3(viewMatrix)*(ray-chest)).z;
    return min(lead,(span-along)/sqrt(span));
  }
  float sightLead(vec3 ray, vec3 chest) {
    return smoothstep(0.,.13,sightGap(ray,chest));
  }
  // Original round opening: perpendicular distance from the chest to
  // this viewing ray. Moving a branch along the ray cannot resize it.
  float roundOpening(vec3 ray, vec3 chest, float fringe) {
    float d2=dot(ray,ray), depth=dot(ray,chest);
    if(depth<=0.) return 0.;
    float offset2=max(0.,dot(chest,chest)-depth*depth/d2);
    // Even with a sentry nearby, never fall back to a narrow vertical
    // slot. Stop shrinking at the old mandatory foot clearance (.74 m
    // below the chest + .30 m radius), keeping the same soft rim.
    float inset=min(2.4*(1.-fringe),1.55-(.74+.30));
    float r=sqrt(offset2)+inset;
    // The largest ink tap reaches 3.8 pixels beyond a hole. Lift only
    // the pen there, not coverage: a solid neighbour isn't a silhouette.
    float pad=4.*fwidth(r);
    sightNib=smoothstep(2.4+pad,2.4+pad+max(.001,pad),r);
    return 1.-smoothstep(1.55,2.4,r);
  }
  #endif`;

// Only the nearest ghost contributes, even behind a dozen overlapping cards.
// Pass 0 = ordinary render (reflections, previews without post), 1 = world,
// 2 = foreground pigment on its own depth attachment. Shadows are unchanged.
export const GHOST_LAYER=29;
export const sightVertex=`
  #ifdef INK_SIGHT
    uniform float sightPass;
    varying float vGhost;
    #if defined(WELDED) && !defined(USE_INSTANCING_COLOR)
      attribute float sightFade;
    #endif
    void selectSurface() {
      vGhost=0.;
      #ifdef USE_INSTANCING_COLOR
        vGhost=max(0.,instanceColor.g); // negative green encodes trunk shape, not a fade
      #elif defined(WELDED)
        vGhost=sightFade;
      #endif
      // A candidate can straddle the player. Retain it in both draws;
      // the fragment selects exactly one, or neither for vanished stone.
      if(sightPass>1.5 && vGhost==0.) gl_Position=vec4(2.,2.,2.,1.);
    }
  #endif`;
export const sightSelect=`
  #ifdef INK_SIGHT
    selectSurface();
  #endif`;
export const sightFragment=`
  #ifdef INK_SIGHT
    ${bodySight}
    uniform float sightPass;
    uniform vec4 sightBody;
    varying float vGhost;
  #endif`;
export const sightAlpha=`
  #ifdef INK_SIGHT
    if(sightPass>0. && vGhost!=0.) {
      #ifdef WELDED
        vec3 sightRay=p-cameraPosition;
      #else
        vec3 sightRay=-vViewPosition*mat3(viewMatrix);
      #endif
      vec3 chest=sightBody.xyz-cameraPosition;
      float lead=sightLead(sightRay,chest);
      // Never split the depth attachments at the circle. The two ink
      // passes would both trace that seam as a real silhouette. Keep
      // the uninterrupted foreground and vary only its wash opacity.
      if((sightPass>1.5)!=(lead>0.)) discard;
      if(sightPass>1.5) {
        float fade=max(.82*vGhost,-vGhost)*lead*sightPixel(roundOpening(sightRay,chest,1.));
        if(fade>=1.) discard;
        gl_FragColor.a=1.-fade;
      }
    }
  #endif`;

/** Broad phase only. A placement may enter the envelope without any of
 * its pixels fading. A wider exit band prevents chatter as the camera moves;
 * sightLead still rejects every fragment at or past the runner. */
export class Occluder {
  private held=false;
  private amount=0;
  private releaseFrom=0;
  private last=0;
  constructor(readonly bounds:T.Box3,readonly start=0,readonly end=0,readonly vanish=false) {}

  step(eye:T.Vector3,delta:T.Vector3,dt:number,now:number,inPlaneOnly=false) {
    const b=this.bounds;
    // A culled row keeps its own envelope, not the new occupant of its slot.
    // Age it while it was out of range without visiting the entire forest.
    if(this.amount>0 && now-this.last>dt+1e-6) {
      this.amount=Math.max(0,this.amount-(now-this.last-dt)/.24);
      this.held=false;
    }
    this.last=now;
    if(!this.amount && (eye.x<b.min.x-17||eye.x>b.max.x+17||eye.z<b.min.z-17||eye.z>b.max.z+17)) return 0;
    const margin=this.held && !inPlaneOnly ? .54 : .36;
    // Segment/slab test. Avoid Ray/Raycaster hits and result allocations.
    let entry=0,exit=1;
    for(let i=0;i<3;i++) {
      const pad=inPlaneOnly && i===2 ? 0 : margin;
      const o=eye.getComponent(i), d=delta.getComponent(i);
      const lo=b.min.getComponent(i)-pad-o, hi=b.max.getComponent(i)+pad-o;
      if(Math.abs(d)<1e-6) {
        if(lo>0||hi<0) { exit=-1;break; }
      } else {
        entry=Math.max(entry,(d>0?lo:hi)/d);
        exit=Math.min(exit,(d>0?hi:lo)/d);
      }
    }
    this.held=entry<=exit;
    if(this.held) {
      this.amount=Math.min(1,this.amount+dt/.09);
      this.releaseFrom=this.amount;
    } else this.amount=Math.max(0,this.amount-this.releaseFrom*dt/.24);
    return this.amount*this.amount*(3-2*this.amount);
  }
  reset() { this.held=false;this.amount=0; }
}

interface Batch {
  mesh:T.Mesh;
  data:T.BufferAttribute;
  rows:Occluder[];
  slots?:Array<Occluder|undefined>;
}

// Matching a placement at pack time (not by a rounded position) also works
// for moving bamboo. The red channel remains reserved for bark variation.
const placements=new WeakMap<T.InstancedMesh,Map<T.Matrix4,Occluder>>();
export function pack(mesh:T.InstancedMesh,transform:T.Matrix4) {
  const slot=mesh.count++;
  mesh.setMatrixAt(slot,transform);
  const map=placements.get(mesh);
  if(!map) return;
  const row=map.get(transform);
  mesh.userData.sightSlots[slot]=row;
}

export const sceneSight=new WeakMap<T.Scene,Sight>();

export class Sight {
  readonly pass={ value:0 };
  readonly body={ value:new T.Vector4() };
  private batches:Batch[]=[];
  private readonly delta=new T.Vector3();
  private scene?:T.Scene;
  private first=true;
  private now=0;
  active=0;

  attach(scene:T.Scene) { this.scene=scene;sceneSight.set(scene,this); }

  staticBatch(mesh:T.Mesh,rows:Occluder[]) {
    if(!rows.length) return;
    // One byte per vertex as before. Only cells containing a stone lantern
    // need the negative half for a fade all the way to transparent.
    const Bytes=rows.some(row=>row.vanish)?Int8Array:Uint8Array;
    const data=new T.BufferAttribute(new Bytes(mesh.geometry.attributes.position.count),1,true).setUsage(T.DynamicDrawUsage);
    mesh.geometry.setAttribute('sightFade',data);
    this.batches.push({mesh,data,rows});
  }

  instances(mesh:T.InstancedMesh,matrices:readonly T.Matrix4[]) {
    if(!matrices.length) return;
    const material=mesh.material;
    if(material instanceof T.MeshLambertMaterial) {
      material.userData.sight=this.pass;
      material.userData.sightBody=this.body;
      material.defines={...material.defines,INK_SIGHT:1};
    }
    const map=new Map<T.Matrix4,Occluder>(),rows:Occluder[]=[];
    const g=mesh.geometry;
    if(!g.boundingBox) g.computeBoundingBox();
    for(const m of matrices) {
      const row=new Occluder(g.boundingBox!.clone().applyMatrix4(m));
      map.set(m,row);rows.push(row);
    }
    placements.set(mesh,map);
    const slots=mesh.userData.sightSlots=new Array(mesh.instanceMatrix.count);
    const data=mesh.instanceColor??=new T.InstancedBufferAttribute(new Float32Array(slots.length*3),3).setUsage(T.DynamicDrawUsage);
    this.batches.push({mesh,data,rows,slots});
  }

  update(camera:T.PerspectiveCamera,dt:number,actors?:readonly CharacterView[]) {
    let player:CharacterView|undefined;
    if(actors) for(let i=0;i<actors.length;i++) if(actors[i].kind==='player') {player=actors[i];break;}
    const eye=camera.position,d=this.delta;
    if(player) d.copy(player.pos).sub(eye).y+=player.height*.60; // same chest point as targeting
    if(!player||camera.userData.overview||d.lengthSq()>256||d.lengthSq()<.01) {
      if(!this.first) this.clear();
      return;
    }
    this.body.value.set(eye.x+d.x,eye.y+d.y,eye.z+d.z,player.height);
    dt=this.first ? .1 : Math.min(.025,Math.max(0,dt));
    this.now+=dt;
    this.first=false;
    this.active=0;
    for(let i=0;i<this.batches.length;i++) {
      const {mesh,data,rows,slots}=this.batches[i];
      let active=false,dirty=false;
      if(slots) {
        const n=(mesh as T.InstancedMesh).count;
        for(let j=0;j<n;j++) {
          const row=slots[j];
          const value=row?Math.fround(row.step(eye,d,dt,this.now)):0;
          if(data.getY(j)!==value) {data.setY(j,value);dirty=true;}
          if(value) active=true;
        }
      } else {
        const scale=data.array instanceof Int8Array?127:255;
        for(let j=0;j<rows.length;j++) {
          const row=rows[j], amount=Math.round(row.step(eye,d,dt,this.now)*scale);
          const value=row.vanish?-amount:amount;
          if(data.array[row.start]!==value) {
            data.array.fill(value,row.start,row.end);dirty=true;
          }
          if(value) active=true;
        }
      }
      if(dirty) data.needsUpdate=true;
      if(active && mesh.visible) {mesh.layers.enable(GHOST_LAYER);this.active++;}
      else mesh.layers.disable(GHOST_LAYER);
    }
  }

  clear() {
    this.active=0;this.first=true;this.pass.value=0;this.body.value.w=0;
    for(let j=0;j<this.batches.length;j++) {
      const {rows,mesh,data,slots}=this.batches[j];
      for(let k=0;k<rows.length;k++) rows[k].reset();
      mesh.layers.disable(GHOST_LAYER);
      if(slots) for(let i=0;i<data.count;i++) data.setY(i,0);
      else data.array.fill(0);
      data.needsUpdate=true;
    }
  }
  dispose() {
    if(this.scene && sceneSight.get(this.scene)===this) sceneSight.delete(this.scene);
    this.scene=undefined;this.batches.length=0;this.active=0;this.first=true;
  }
}
