import * as T from 'three';
import type { Fort, Level } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { GHOST_LAYER } from '../ink/sight';
import type { SwingGate } from './gate';
import type { Grove } from './grove';
import type { StemBatches } from './stems';
import type { Village } from './village';

/** One closed hall, as the level's data describe it. */
export interface Room { fort:Fort; box:T.Box3; court:Box3; floor:number; ceiling:number }
type Hall=Room & { gate:SwingGate; outside:T.Object3D[] };

// A lens nearer to a wall than its near plane's corner looks through it, into
// the valley: 0.16 m at 16:9, 0.33 m across three such screens in a row.
const CLEAR=.4;

const covers=(over:Box3,under:Box3)=>over.min.x<=under.min.x && over.max.x>=under.max.x &&
  over.min.z<=under.min.z && over.max.z>=under.max.z;

/** A fort whose gate is the only way in or out, its whole court under one
 * roof slab. Wards and seals mean open sides, however large the roof. */
export function sealedRooms({forts,solids}:Pick<Level,'forts'|'solids'>):Room[] {
  const rooms:Room[]=[];
  for(const fort of forts) {
    const {gate,wards,seal,entrances,bounds,courtyard:court}=fort;
    if(!gate || wards?.length || seal?.length || entrances.length!==1) continue;
    let roof:Box3|undefined;
    for(const {material,box} of solids) if(material==='roof' && box.min.y>=court.max.y && covers(box,court) &&
      (!roof || box.min.y<roof.min.y)) roof=box;
    if(!roof) continue;
    const box=new T.Box3(new T.Vector3().copy(bounds.min),new T.Vector3().copy(bounds.max));
    box.max.y=Math.min(box.max.y,roof.max.y);
    // The court's box starts below the paving. The gate stands on it.
    rooms.push({fort,box,court,floor:Math.max(court.min.y,gate.min.y),ceiling:roof.min.y});
  }
  return rooms;
}

/** Those who refill their batches while the camera moves. */
export interface Planted { sky?:T.Object3D; grove?:Grove; stems?:StemBatches; village?:Village }

/** Batches that can never show anything in the room. Ask the planting
 * lists, not the instances: those are only what the last camera needed. */
function clearOf(room:T.Box3,{grove,stems,village}:Planted) {
  const clear=new Set<T.Object3D>(), ball=new T.Sphere();
  // A metre for bending canes, brushed cover and the turning wheel.
  const near=(s:T.Sphere)=>room.distanceToPoint(s.center)<=s.radius+1;
  const free=(mesh:T.Mesh,rows:readonly T.Matrix4[],shape:T.BufferGeometry=mesh.geometry)=>{
    if(!rows.some(m=>near(ball.copy(shape.boundingSphere!).applyMatrix4(m)))) clear.add(mesh);
  };
  if(grove) {
    // Bamboo crowns, ground cover, thickets and the fallback trees.
    for(const range of [grove['bambooStands'],grove['undergrowth'],grove['activeStands']]) for(const stand of range.groups)
      for(const mesh of [stand['near'],stand['far']]) free(mesh,stand['transforms']);
    // All tiers of a species share its rows. Only the near shape's sphere
    // also holds the opened crown of the farther ones.
    for(const {rows,near:full,mid,far} of grove['forest']?.['batches']??[]) {
      const planted=rows.map(row=>row.matrix);
      for(const tier of [full,mid,far]) tier?.meshes.forEach((mesh,i)=>free(mesh,planted,full.meshes[i].geometry));
    }
    // Trunks and horizon cards: a stem's sphere holds its crown as well.
    if(!grove.stems.some(stem=>near(stem.bounds)))
      for(const mesh of [...grove['horizonMeshes'],...stems?.meshes??[]]) clear.add(mesh);
    // Planted at least 20 m from the bounds of every fort (crest.ts).
    if(grove.crestMesh) clear.add(grove.crestMesh);
  }
  if(village) {
    const inside=new Set<string>();
    for(const column of village['range']['columns'].values()) for(const cell of column.values())
      for(const {key,bound} of cell) if(near(bound)) inside.add(key);
    for(const [key,mesh] of village['batches']) if(!inside.has(key)) clear.add(mesh);
  }
  return clear;
}

/** Can a box taken once prove that this mesh stays out of the room? */
function beyond(mesh:T.Mesh,room:T.Box3) {
  const g:T.BufferGeometry=mesh.geometry, box=new T.Box3();
  // Its own maker doesn't trust its bounds: tracks, fog, sky wash, gate dust.
  if(!mesh.frustumCulled) return false;
  if(g instanceof T.InstancedBufferGeometry) {
    // `position` is one blade or plank. Cane forest and court bars set the
    // bounds of the whole batch themselves.
    if(g.boundingBox) box.copy(g.boundingBox);
    else if(g.boundingSphere) g.boundingSphere.getBoundingBox(box);
  } else {
    if(!g.boundingBox) g.computeBoundingBox();
    box.copy(g.boundingBox!);
  }
  if(box.isEmpty()) return false;
  if(!(mesh instanceof T.InstancedMesh)) return !box.applyMatrix4(mesh.matrixWorld).intersectsBox(room);
  // Embers, wind-blown leaves, ambush sprays and broken seals go anywhere.
  // The mist is placed once: ask each cloud, not the box round the valley.
  if(mesh.instanceMatrix.usage!==T.StaticDrawUsage) return false;
  const m=new T.Matrix4(), cloud=new T.Box3();
  for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,m);
    if(cloud.copy(box).applyMatrix4(m.premultiply(mesh.matrixWorld)).intersectsBox(room)) return false;
  }
  return true;
}

/** While the camera is in a closed hall, leave the valley behind its walls
 * out of the picture. Only layer 0 changes hands: `visible` belongs to the
 * forest and the vines, the other layers to Sight, the post and the sun. */
export class SealedRooms {
  private rooms:Hall[]=[];
  private active?:Hall;

  constructor(level:Pick<Level,'forts'|'solids'>,gates:ReadonlyMap<number,SwingGate>) {
    for(const room of sealedRooms(level)) {
      const gate=gates.get(room.fort.id);
      if(gate) this.rooms.push({...room,gate,outside:[]});
    }
  }

  /** Once, when everything has loaded. Whatever comes later stays drawn. */
  list(root:T.Object3D,planted:Planted={}) {
    if(!this.rooms.length) return;
    this.show(); // the next update leaves the new list out
    root.updateWorldMatrix(true,true);
    for(const room of this.rooms) {
      const clear=clearOf(room.box,planted);
      room.outside=[];
      root.traverse(o=>{
        // The shadow proxies never had layer 0. The sky follows the camera.
        if(!(o instanceof T.Mesh) || !o.layers.isEnabled(0) || o===planted.sky) return;
        if(clear.has(o) || beyond(o,room.box)) room.outside.push(o);
      });
    }
  }

  /** Is the camera in a closed hall? */
  get inside() { return !!this.active; }

  /** After the gates' and Sight's own update, before anything of this frame is drawn. */
  update(camera:T.Camera) {
    let now:Hall|undefined;
    if(!camera.userData.overview) for(let i=0;i<this.rooms.length;i++) if(this.closed(this.rooms[i],camera.position)) {
      now=this.rooms[i];
      break;
    }
    if(now===this.active) return;
    this.show();
    this.active=now;
    if(now) for(const mesh of now.outside) mesh.layers.disable(0);
  }

  private closed({court:{min,max},floor,ceiling,gate}:Hall,{x,y,z}:T.Vector3) {
    if(!(x>=min.x+CLEAR && x<=max.x-CLEAR && z>=min.z+CLEAR && z<=max.z-CLEAR &&
      y>=floor+CLEAR && y<=ceiling-CLEAR && gate.shut)) return false;
    // A lens back from beyond the gate still looks through the wood for
    // the quarter second in which Sight lets the panel recover.
    for(let i=0;i<gate.leaves.length;i++) if(gate.leaves[i].layers.isEnabled(GHOST_LAYER)) return false;
    return true;
  }

  private show() {
    if(this.active) for(const mesh of this.active.outside) mesh.layers.enable(0);
    this.active=undefined;
  }

  dispose() { this.show(); this.rooms=[]; }
}
