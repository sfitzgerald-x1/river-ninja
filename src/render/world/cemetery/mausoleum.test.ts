import * as T from 'three';
import { expect, it } from 'vitest';
import { cameraPasses } from '../../../core/camera';
import { Heightfield } from '../../../core/terrain';
import { parsePrebuilt, prebuiltJson } from '../../../game/prebuiltLevel';
import { buildJourney } from '../../../world/ascent/journey';
import { Forms } from '../forms';
import { mausoleum } from './mausoleum';

const material=new T.MeshBasicMaterial({side:T.DoubleSide});
const down=new T.Vector3(0,-1,0);

it.each([1,2,3])('fits the cove, steps, and camera-passable props on seed %i',seed=>{
  const live=buildJourney(seed);
  const {solids,terrain}=seed===1?parsePrebuilt(prebuiltJson(live)):live;
  const field=new Heightfield(terrain);
  const tomb=mausoleum(solids,field)!;
  expect(tomb.parts.size).toBe(20);
  expect(mausoleum(solids.filter(s=>!tomb.parts.has(s)),field)).toBeUndefined();
  expect(tomb.props.map(a=>a.solid)).toEqual([...tomb.parts].filter(cameraPasses));
  const masonry=new T.Mesh(tomb.masonry,material);
  const floor=new T.Mesh(tomb.paving,material);
  let triangles=(tomb.masonry.index!.count+tomb.paving.index!.count)/3;
  for(const {geometry} of tomb.props) triangles+=geometry.index!.count/3;
  expect(triangles).toBeLessThan(13000);
  const ray=new T.Raycaster();
  let worst=0,probes=0;
  for(const s of tomb.parts) {
    const {min,max}=s.box,prop=tomb.props.find(a=>a.solid===s);
    const mesh=prop?new T.Mesh(prop.geometry,material):masonry;
    // Sample the exposed surfaces, not the portion of a stair under the next riser.
    for(const u of [.1,.5,.9]) for(const v of [.21,.5,.79]) {
      if(s.shape==='cylinder' && (u!==.5||v!==.5)) continue;
      const x=min.x+u*(max.x-min.x),z=min.z+v*(max.z-min.z);
      ray.set(new T.Vector3(x,max.y+.35,z),down);
      const hits=ray.intersectObject(mesh);
      expect(hits.length,s.tag).toBeGreaterThan(0);
      const error=Math.abs(hits[0].point.y-max.y);
      expect(error,s.tag).toBeLessThan(s.slideTop?.15:.035);
      worst=Math.max(worst,error);probes++;
    }
  }
  // At the authored fight anchor there must be floor and nothing overhead.
  ray.set(new T.Vector3(-9,65,533.8),down);
  expect(ray.intersectObject(masonry)[0].point.y).toBeCloseTo([...tomb.parts].find(s=>s.tag==='mausoleum-terrace')!.box.max.y,4);
  let paved=0;
  for(let i=0;i<40;i++) {
    const t=(i+.5)/40,x=-6.3-2.7*t*t*(3-2*t),z=521.93+8.41*t;
    ray.set(new T.Vector3(x,60,z),down);
    const hit=ray.intersectObject(floor)[0];
    if(!hit) continue;
    const height=hit.point.y-field.height(x,z);
    expect(height).toBeLessThan(.15);
    if(height>0) paved++;
  }
  expect(paved).toBeGreaterThan(34);
  const cell=new Forms();
  tomb.draw(cell);
  expect(cell.props).toHaveLength(4);
  for(const [i,prop] of cell.props.entries()) {
    const eye=prop.bounds.getCenter(new T.Vector3());
    eye.z-=2;
    const delta=new T.Vector3(0,0,4);
    expect(cell.props.filter(o=>o.step(eye,delta,.1,i+1)>0)).toEqual([prop]);
  }
  console.log(`Tomb ${seed}: ${triangles} triangles, ${probes} caps, worst ${worst.toFixed(3)} m, paving ${paved}/40`);
},90000);
