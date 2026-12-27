import * as T from 'three';
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { Forms } from './forms';
import * as garden from './gardenBundle';

it('keeps the maple stand flush with its collision deck, with no rail or phantom foothold',()=>{
  const {solids}=buildJourney(1), {x0,z0}=garden.GARDEN_PLAN.bowStand;
  const stand=solids.find(s=>s.tag==='court-platform' && s.box.min.x===x0 && s.box.min.z===z0)!;
  const batch=new Forms();
  batch.dressTempleCourt(solids,garden);
  batch.solid(stand);
  const g=batch.geometry(), {min,max}=stand.box;
  g.computeBoundingBox();
  const b=g.boundingBox!;
  // Only the curl of the fallen leaves may rise above the boards.
  expect(b.max.y).toBeLessThan(max.y+.04);
  for(const axis of ['x','z'] as const) {
    expect(b.min[axis]).toBeGreaterThanOrEqual(min[axis]-.15);
    expect(b.max[axis]).toBeLessThanOrEqual(max[axis]+.15);
  }
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial());
  const ray=new T.Raycaster();
  for(const x of [min.x+.01,max.x-.01]) for(const z of [min.z+.01,max.z-.01]) {
    ray.set(new T.Vector3(x,max.y+1,z),new T.Vector3(0,-1,0));
    expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(max.y,4);
  }
  g.dispose();mesh.material.dispose();
});
