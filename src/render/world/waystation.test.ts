import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { Parts } from '../../world/journey/kit';
import { addWaystationSquareProps } from '../../world/journey/waystationSquare';
import { Forms } from './forms';

it('fits each Waystation load to its solid and the doorway goods to their decor footprints',()=>{
  const terrain=terrainFromFn(20,350,2,31,31,(x,z)=>43.5+.02*(x-40)+.01*(z-384));
  const p=new Parts(terrain,3,1),field=new Heightfield(terrain);
  addWaystationSquareProps(p,(x,z)=>field.height(x,z));
  const pieces=[...p.out.solids,...p.out.decor].filter(s=>s.tag?.startsWith('waystation-'));
  expect(pieces).toHaveLength(6);
  const ink=new MeshBasicMaterial(),ray=new Raycaster(new Vector3(),new Vector3(0,-1,0));
  let cost=0;
  for(const [i,s] of pieces.entries()) {
    const f=new Forms(),id=-2500-i;
    if('box' in s) f.solid({...s,id},field); else f.decor({...s,id},field);
    const g=f.geometry();
    expect(g.index!.count).toBeGreaterThan(150);
    cost+=g.index!.count/3;
    expect(g.attributes.position.array.every(Number.isFinite)).toBe(true);
    g.computeBoundingBox();
    const {min,max}=g.boundingBox!;
    if('box' in s) {
      const {min:a,max:b}=s.box,mesh=new Mesh(g,ink);
      for(const key of ['x','z'] as const) {
        expect(Math.abs(min[key]-a[key])).toBeLessThan(.1);
        expect(Math.abs(max[key]-b[key])).toBeLessThan(.1);
      }
      expect(min.y).toBeLessThan(a.y+.05);
      expect(Math.abs(max.y-b.y)).toBeLessThan(.1);
      for(const u of [.1,.25,.5,.75,.9]) for(const v of [.1,.25,.5,.75,.9]) {
        ray.ray.origin.set(a.x+(b.x-a.x)*u,b.y+.2,a.z+(b.z-a.z)*v);
        const y=ray.intersectObject(mesh)[0]?.point.y;
        expect(y).toBeGreaterThan(b.y-.15);
        expect(y).toBeLessThan(b.y+.15);
      }
    } else {
      for(const axis of ['x','z'] as const) {
        expect(min[axis]).toBeGreaterThanOrEqual(s.pos[axis]-.86*s.scale);
        expect(max[axis]).toBeLessThanOrEqual(s.pos[axis]+.86*s.scale);
      }
      expect(min.y).toBeLessThan(s.pos.y);
      expect(max.y-s.pos.y).toBeLessThan(.42);
    }
    g.dispose();
  }
  expect(cost).toBeLessThan(6000);
  ink.dispose();
});
