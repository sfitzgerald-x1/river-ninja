import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { stemSurface } from '../../poc/world-art/stemSurface';
import { barkWash } from './barkWash';
import { bole, Stem } from './stems';

it('paints a continuous seam around the trunk, with lichen only at its foot',()=>{
  const bark=new T.Color('#573d39');
  function sample(u:number,h:number) {
    const rgb:number[]=[];
    barkWash(rgb,bark,u,h,1);
    return rgb;
  }
  for(const h of [0,1,2,5]) {
    const a=sample(0,h), b=sample(2*Math.PI,h);
    a.forEach((value,i)=>expect(value).toBeCloseTo(b[i],6));
  }
  const [r,g]=sample(0,0), [r2,g2]=sample(0,3);
  expect(g/r).toBeGreaterThan(bark.g/bark.r);
  expect(g2/r2).toBeCloseTo(bark.g/bark.r,6);
});

it('grows the 2.2 m sightline cherries to the fork and keeps their broad contact up the whole post',()=>{
  const template=bole(true), material=new T.MeshBasicMaterial({side:T.DoubleSide});
  const ray=new T.Raycaster(), dir=new T.Vector3();
  const make=(height:number,climbable=false,bark=2)=>{
    const stem=new Stem({id:1,tag:'trunk',material:'wood',shape:'cylinder',climbable,
      box:box3(-.45,-.6,-.45,.45,height,.45)},true);
    stem.bark=bark;
    stem.fork(.58);
    return stem;
  };
  for(const seed of [292875056,971920878,148183706,33464471,464450448]) {
    const stem=make(2.2);
    stem.grow(seed,0,.58,1.1,seed%2 ? 'sakura-trail' : 'sakura-wall');
    expect(stem.sightline).toBe(true);
    expect(stem.profile).toBeGreaterThan(0);
    expect(stem.top).toBeGreaterThan(2.5);
    const mesh=new T.Mesh(stemSurface(template,stem),material);
    for(const h of [.5,1.5,2.19]) for(let i=0;i<32;i++) {
      dir.set(Math.cos(i*Math.PI/16),0,Math.sin(i*Math.PI/16));
      ray.set(dir.clone().negate().setY(h),dir);
      const hit=ray.intersectObject(mesh)[0];
      expect(hit.distance).toBeGreaterThan(.5499);
      expect(hit.distance).toBeLessThan(.57);
    }
    mesh.geometry.dispose();
  }
  template.dispose(); material.dispose();
  for(const stem of [make(2.2,true),make(2.2,false,1),make(2.3)]) {
    stem.grow(1,0,.58,1.1,'sakura-wall');
    expect(stem.profile).toBe(0);
  }
  for(const height of [2,2.2]) {
    const stem=make(height);
    stem.grow(1,0,.58,1.1);
    expect(stem.profile).toBe(0);
    expect(stem.top).toBeCloseTo(height,4);
  }
});
