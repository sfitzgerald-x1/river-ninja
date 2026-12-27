import * as T from 'three';
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { Sight } from '../ink/sight';
import { RoofMask } from '../vfx/snow';
import { gardenTunnel } from './gardenTunnel';

it('lines the full yard passage in one draw, with dry, flush steps and six individually fading lanterns',()=>{
  const level=buildJourney(1), sight=new Sight();
  const {mesh,parts,cover,lamps,occluders}=gardenTunnel(level.solids,level.decor,sight)!;
  expect(mesh.material.lights).toBe(false);
  expect(mesh.castShadow || mesh.receiveShadow).toBe(false);
  expect(mesh.geometry.groups).toHaveLength(0);
  expect(mesh.geometry.index!.count/3).toBeLessThan(6000);
  expect(lamps.size).toBe(6);
  expect(occluders.filter(o=>o.vanish)).toHaveLength(6);
  sight.staticBatch(mesh,occluders);
  expect(mesh.geometry.getAttribute('sightFade').count).toBe(mesh.geometry.attributes.position.count);
  const mask=new RoofMask();
  mask.setCover([cover]);
  const floor=level.solids.find(s=>s.tag==='tunnel-floor')!.box;
  const y=floor.max.y, x=(floor.min.x+floor.max.x)/2;
  mask.build(undefined,x,y+2,floor.min.z+9);
  for(const edge of [floor.min.x,x,floor.max.x]) {
    for(let z=floor.min.z;z<=floor.min.z+18;z+=.25)expect(mask.covered(edge,cover.min.y-.01,z)).toBe(1);
    expect(mask.covered(edge,y+2,floor.min.z-1)).toBe(0);
    expect(mask.covered(edge,y+2,floor.min.z+19)).toBe(0);
  }
  const ray=new T.Raycaster();
  expect(parts.size).toBe(8); // foot, six treads and the covered landing, not the outdoor terrace
  for(const {box:{min,max}} of parts) {
    // Treads overlap like shingles: sample the exposed part past the nosing.
    const z=min.z+.15;
    ray.set(new T.Vector3(x,y+3,z),new T.Vector3(0,-1,0));
    expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(max.y,4);
    ray.ray.direction.y=1;
    expect(ray.intersectObject(mesh)[0].point.y).toBeGreaterThanOrEqual(cover.min.y-.15);
  }
  // The only geometry that projects further than a lining into the lane
  // must be backed by a lantern's actual cylinder, not its bounding box.
  const bodies=level.solids.filter(s=>s.box.max.z>=floor.min.z && s.box.min.z<=floor.min.z+18 &&
    s.box.max.x>=floor.min.x && s.box.min.x<=floor.max.x &&
    (s.tag?.startsWith('tunnel-') || s.tag==='lintel' || s.tag==='stone-lantern' || parts.has(s)));
  const position=mesh.geometry.attributes.position;
  let worst=0;
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    let nearest=Infinity;
    for(const {box:{min:a,max:b},shape} of bodies) {
      const dy=Math.max(0,a.y-y,y-b.y);
      const dr=shape==='cylinder' ? Math.max(0,Math.hypot(x-(a.x+b.x)/2,z-(a.z+b.z)/2)-(b.x-a.x)/2)
        : Math.hypot(Math.max(0,a.x-x,x-b.x),Math.max(0,a.z-z,z-b.z));
      nearest=Math.min(nearest,Math.hypot(dy,dr));
    }
    worst=Math.max(worst,nearest);
  }
  expect(worst).toBeLessThanOrEqual(.15);
  mask.dispose(); sight.dispose(); mesh.geometry.dispose(); mesh.material.dispose();
},120_000);
