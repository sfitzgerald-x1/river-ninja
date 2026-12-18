import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Backdrop, Level, River, Zone } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { riverSample } from '../../core/physics';
import { riverMeshes } from './pigment';
import { riverGeometry } from './river';

/** Water comes from physics; a marker only requests rows of rice in that reach.
 * The plots share a river wash instead of allocating one reflection per terrace. */
export function paddies(level:Level) {
  const plots=new Set<River>();
  for(const d of level.decor) if(d.kind==='reeds'&&d.tag==='paddy') {
    for(const r of level.rivers) {
      if(r.flow!==0||d.leg!==r.leg) continue;
      const hit=riverSample(r,d.pos.x,d.pos.z);
      if(hit&&hit.dist<=hit.halfWidth&&Math.abs(d.pos.y-hit.surfaceY)<.65) plots.add(r);
    }
  }
  return plots;
}

/** Suppress fallback grass only for a zone inside a marked, plantable bed.
 * A misplaced marker or a streamed-out neighbour must not create invisible cover. */
export function riceZones(level:Level,plots=paddies(level)) {
  const zones=new Map<Zone,River>();
  if(!plots.size) return zones;
  const ground=new Heightfield(level.terrain);
  for(const zone of level.zones) if(zone.kind==='grass'&&zone.tag==='paddy') {
    const {min,max}=zone.box;
    for(const r of plots) {
      if(r.leg!==zone.leg) continue;
      const covered=(x:number,z:number)=>{
        const hit=riverSample(r,x,z);
        if(!hit||hit.dist>hit.halfWidth||hit.surfaceY<min.y||hit.surfaceY>=max.y) return false;
        const depth=hit.surfaceY-ground.height(x,z);
        return depth>=.015&&depth<=.58;
      };
      if(covered((min.x+max.x)/2,(min.z+max.z)/2)&&covered(min.x,min.z)&&covered(max.x,min.z)&&
          covered(min.x,max.z)&&covered(max.x,max.z)) {
        zones.set(zone,r);
        break;
      }
    }
  }
  return zones;
}

export function terraceWash(plots:Set<River>,field:T.Texture,b:Backdrop) {
  const rows=Array.from(plots);
  const [mesh]=riverMeshes(rows[0],field,b);
  if(!mesh) return;
  if(rows.length>1) {
    const pieces=[mesh.geometry,...rows.slice(1).map(r=>riverGeometry(r))];
    mesh.geometry=mergeGeometries(pieces);
    for(const piece of pieces) piece.dispose();
  }
  mesh.name='village-paddies';
  return mesh;
}

export function plantRice(plots:Set<River>,level:Level,plant:(m:T.Matrix4)=>void) {
  const terrain=new Heightfield(level.terrain);
  const zones=riceZones(level,plots);
  for(const r of plots) {
    const cover=Array.from(zones.keys()).filter(z=>zones.get(z)===r);
    const bounds=new T.Box2();
    for(const p of r.points) bounds.expandByPoint(p);
    bounds.expandByScalar(Math.max(...r.widths)/2);
    for(let x=bounds.min.x+.45;x<bounds.max.x;x+=.72) for(let z=bounds.min.y+.4;z<bounds.max.y;z+=.56) {
      const hit=riverSample(r,x,z);
      if(!hit||hit.dist>hit.halfWidth-.2) continue;
      const h=terrain.height(x,z),depth=hit.surfaceY-h;
      if(depth<.015||depth>.58) continue;
      const zone=cover.find(({box:{min,max}})=>x>=min.x&&x<=max.x&&z>=min.z&&z<=max.z);
      // Keep the short shoots outside the hiding volume. The tallest blade
      // in a clump comes to approximately one template unit above its root.
      const t=Math.sin(33*x+41*z);
      const height=zone?(zone.box.max.y-h+.02)*(.955+.025*t):depth+.34+.12*t;
      plant(new T.Matrix4().makeRotationY(t).scale(new T.Vector3(.34,height,.34)).setPosition(x,h-.02,z));
    }
  }
}
