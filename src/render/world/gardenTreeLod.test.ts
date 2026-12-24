import { expect, it } from 'vitest';
import { Vector3, type BufferGeometry } from 'three';
import type { GardenKind } from '../../world/journey/palace/gardenBig';
import { gardenTreeLod, gardenTreeTier, lowSpray } from './gardenTreeLod';

it('keeps hanging tips distinct below the first fork without flattening the skirt',()=>{
  const levels=[.1,.8,1.5,1.9,2,2.1,2.2,2.4,2.7,2.71,3,4.5];
  const tips=levels.map(y=>lowSpray(y,2.21));
  expect(tips[0]).toBeGreaterThan(2.2);
  expect(tips.every((y,i)=>!i||y>tips[i-1])).toBe(true);
  expect(tips.slice(-3)).toEqual(levels.slice(-3));
});

const sizes: Record<GardenKind, [number,number]> = {
  summerWood: [8.5,10.7], summer: [7.3,9], cedar: [9,12.1], red: [7.7,10],
  gold: [7.7,10], den: [11,10], ginkgo: [6,11.15], cherry: [7.2,8.6],
  trail: [6.4,7.8], wall: [7.2,8], great: [11,11.5], weeping: [9,7.25],
  pine: [6.4,9.3], giantPine: [8,12], bare: [6,9.42], elder: [10,13],
};

it('switches at 25 and 58 metres', () => {
  expect([0,24.999,25,57.999,58,100].map(gardenTreeTier))
    .toEqual(['near','near','mid','mid','far','far']);
});

function inspect(g: BufferGeometry, kind: GardenKind, w: number, h: number, r: number) {
  const {position:p,normal:n,color:c} = g.attributes;
  expect(g.groups).toEqual([]);
  expect(g.index!.array.every(i => i<p.count)).toBe(true);
  expect(g.index!.count%3).toBe(0);
  for (const attr of [p,n,c]) {
    expect(attr.itemSize).toBe(3);
    expect(attr.count).toBe(p.count);
    expect(attr.array).toBeInstanceOf(Float32Array);
    expect(attr.array.every(Number.isFinite)).toBe(true);
  }
  expect(c.array.every(v => v>=0 && v<=1)).toBe(true);
  expect(Math.max(...c.array)-Math.min(...c.array)).toBeGreaterThan(.22);
  g.computeBoundingBox();
  const {min,max} = g.boundingBox!;
  expect(min.y).toBe(0);
  expect(Math.abs(max.y/h-1)).toBeLessThan(.08);
  expect(Math.abs(Math.max(max.x-min.x,max.z-min.z)/w-1)).toBeLessThan(.07);
  const v = new Vector3();
  let clearance = 0, pink = false, hanging = false;
  const outline = Array(12).fill(0);
  const heights = [];
  for (let i=0; i<p.count; i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    if (y<=2.2) {
      if (kind==='weeping' && z>w*.5) hanging=true;
      else clearance=Math.max(clearance,Math.hypot(x,z));
    }
    if (c.getX(i)>.3 && c.getX(i)>c.getY(i)*1.2 && c.getZ(i)>.2) pink=true;
    if (v.fromBufferAttribute(n,i).length()<.99) throw Error('missing normal');
    heights.push(Math.round(y/h*100));
    for (let j=0; j<12; j++) {
      const a=j*Math.PI/6;
      outline[j]=Math.max(outline[j],(x*Math.cos(a)+z*Math.sin(a))/w);
    }
  }
  expect(clearance).toBeLessThanOrEqual(r+.1);
  if (kind==='weeping') {
    expect(max.z).toBeGreaterThan(.6*w);
    expect(hanging).toBe(true);
  }
  if (['bare','elder','pine','giantPine'].includes(kind)) {
    expect(pink).toBe(false);
    expect(Math.max(...c.array)).toBeGreaterThan(.86);
  }
  // Weight by surface area so tiny mid-tier sprays don't dominate the palette.
  const a=new Vector3(), b=new Vector3(), d=new Vector3(), mean=new Vector3();
  const indices=g.index!.array;
  let total=0;
  for (let i=0; i<indices.length; i+=3) {
    a.fromBufferAttribute(p,indices[i]);
    b.fromBufferAttribute(p,indices[i+1]).sub(a);
    d.fromBufferAttribute(p,indices[i+2]).sub(a);
    const area=b.cross(d).length();
    if (area===0) throw Error('degenerate triangle');
    for (let j=0; j<3; j++) mean.addScaledVector(v.fromBufferAttribute(c,indices[i+j]),area/3);
    total+=area;
  }
  return {outline, mean:mean.divideScalar(total), profile: heights.sort((a,b)=>a-b).join(',')};
}

for (const kind of Object.keys(sizes) as GardenKind[]) {
  const [w,h]=sizes[kind];
  it(kind+' has three distinct height profiles and stable tier outlines', () => {
    const profiles = {mid:new Set<string>(),far:new Set<string>()};
    for (const variant of [0,1,2]) {
      const [mid,far] = (['mid','far'] as const).map(tier => {
        const make = () => gardenTreeLod(kind,variant,tier,w,.3);
        const g=make(), repeat=make();
        expect(g.index!.count/3).toBeLessThanOrEqual(tier==='mid'?1200:240);
        expect(g.index!.array).toEqual(repeat.index!.array);
        for (const key of ['position','color','normal']) {
          expect(g.attributes[key].array).toEqual(repeat.attributes[key].array);
        }
        const result=inspect(g,kind,w,h,.3);
        profiles[tier].add(result.profile);
        for (const [scale,r] of [[.85,.18],[1.2,.45]]) {
          inspect(gardenTreeLod(kind,variant,tier,w*scale,r),kind,w*scale,h*scale,r);
        }
        return result;
      });
      expect(Math.max(...mid.outline.map((x,i)=>Math.abs(x-far.outline[i])))).toBeLessThan(.14);
      expect(mid.mean.distanceTo(far.mean)).toBeLessThan(.15);
    }
    expect(profiles.mid.size).toBe(3);
    expect(profiles.far.size).toBe(3);
  });
}
