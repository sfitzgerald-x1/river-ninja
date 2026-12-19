import { expect, it } from 'vitest';
import * as T from 'three';
import type { Decor, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Forms } from './forms';

it('fits each hot grate inside its solid and draws only one basket per flame', () => {
  for(const [y,z,sink] of [[72,248,.6],[78,625,0]]) {
    const s:Solid={id:7,material:'stone',tag:'brazier',box:box3(14.6,y-sink,z-.4,15.4,y+1,z+.4)};
    const d:Decor={id:8,pos:{x:15,y:y+.885,z},yaw:.3,scale:1,seed:42,kind:'campfire',tag:'brazier'};
    const forms=new Forms(true);
    forms.solid(s);
    const g=forms.geometry();
    g.computeBoundingBox();
    for(const key of ['min','max'] as const) expect(g.boundingBox![key].distanceTo(s.box[key])).toBeLessThan(.00005);
    const mesh=new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide}));
    const ray=new T.Raycaster(); ray.ray.direction.set(0,-1,0);
    const offsets=[-.39,-.322,-.3,-.06,0,.06,.3,.322,.39];
    for(const x of offsets) for(const dz of offsets) {
      ray.ray.origin.set(15+x,y+2,z+dz);
      const hit=ray.intersectObject(mesh)[0];
      expect(hit.point.y).toBeGreaterThan(y+.96);
      expect(g.attributes.color.getW(hit.face!.a)*255).toBeCloseTo(21);
    }
    forms.decor(d,undefined,[s]);
    expect(forms.geometry().attributes.position.count).toBe(0);
    forms.decor({...d,pos:{...d.pos,z:z+3}},undefined,[s]);
    expect(forms.geometry().attributes.position.count).toBeGreaterThan(0);
    mesh.material.dispose();g.dispose();
  }
});
