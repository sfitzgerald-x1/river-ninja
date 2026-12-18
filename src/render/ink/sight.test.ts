import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { Forms } from '../world/forms';
import { Sight } from './sight';

const actor={kind:'player',pos:{x:3,y:0,z:4}} as CharacterView;

it('tracks the interpolated chest, not camera forward or the first enemy, without replacing uniform storage',()=>{
  const camera=new T.PerspectiveCamera(), sight=new Sight(), v=sight.uniform.value;
  camera.position.y=1.17;
  sight.update(camera,0,[{...actor,kind:'ninja',pos:{x:-2,y:0,z:3}},actor]);
  expect(v[3]).toBe(1);
  expect(v[4]).toBeCloseTo(.6); expect(v[6]).toBeCloseTo(.8); expect(v[7]).toBeCloseTo(5);
  camera.position.x=2;
  sight.update(camera,.01,[actor]);
  expect(v[0]).toBe(2); expect(v[8]).toBe(0); expect(v[11]).toBeCloseTo(.95);
  for(let i=0;i<10;i++) sight.update(camera,.01,[actor]);
  expect(v[11]).toBeCloseTo(.45);
  for(let i=0;i<11;i++) sight.update(camera,.01,[actor]);
  for(let i=8;i<v.length;i+=8) if(v[i+3]>0) expect(v[i]).toBe(2);
  expect(sight.uniform.value).toBe(v);
});

it('does not leak the chase mask to an overview, missing player, long survey or new level',()=>{
  const camera=new T.PerspectiveCamera(), sight=new Sight();
  for(const reason of ['overview','missing','survey','reset']) {
    camera.position.z=0;camera.userData.overview=false;
    sight.update(camera,.05,[actor]);sight.update(camera,.05,[actor]);
    expect(sight.lines[3]).toBe(1);
    if(reason==='reset') sight.clear();
    else {
      camera.userData.overview=reason==='overview';
      if(reason==='survey') camera.position.z=72;
      sight.update(camera,.016,reason==='missing'?[]:[actor]);
    }
    expect(sight.lines.every(n=>n===0)).toBe(true);
  }
});

it('keeps the small-prop mask separate from the cap and pigment bits in a welded building draw',()=>{
  const forms=new Forms(true);
  forms.door(3,4,.25);
  forms.markProp(()=>forms.door(3,4,.25));
  forms.door(3,4,.25);
  const g=forms.geometry(), c=g.attributes.color, n=c.count/3;
  let differences=0;
  for(let i=0;i<n;i++) {
    const finish=Math.round(c.getW(i)*255);
    if(finish>=32||Math.round(c.getW(i+n)*255)!==finish+32||c.getW(i)!==c.getW(i+2*n)) differences++;
  }
  expect(n).toBeGreaterThan(0);expect(differences).toBe(0);g.dispose();
});
