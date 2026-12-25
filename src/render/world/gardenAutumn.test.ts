import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { autumnPlant } from './gardenAutumn';

const kinds = ['red','gold','fern','drift'] as const;
const budget = {red:680,gold:680,fern:210,drift:240};
const costs = {red:[970,600],gold:[1090,660],fern:[330,198],drift:[300,240]};

for (const kind of kinds) {
  it(`${kind} repeats exactly and varies with the seed`, () => {
    const a = autumnPlant(kind,42), b = autumnPlant(kind,42), c = autumnPlant(kind,43);
    for (const key of ['position','normal','color']) {
      expect(a.attributes[key].array).toEqual(b.attributes[key].array);
    }
    expect(a.index!.array).toEqual(b.index!.array);
    expect(a.attributes.position.array).not.toEqual(c.attributes.position.array);
    expect(a.attributes.color.array).not.toEqual(c.attributes.color.array);
  });

  it(`${kind} stays grounded and within its footprint and triangle budget`, () => {
    for (let seed=0;seed<64;seed++) {
      const g = autumnPlant(kind,seed);
      const {position:p,normal:n,color:c} = g.attributes;
      const index = g.index!;
      expect(index.count%3).toBe(0);
      expect(index.count/3).toBeLessThanOrEqual(budget[kind]);
      expect(index.array.every(i=>i<p.count)).toBe(true);
      for (const attr of [p,n,c]) {
        expect(attr.itemSize).toBe(3);
        expect(attr.count).toBe(p.count);
        expect(attr.array).toBeInstanceOf(Float32Array);
        expect(attr.array.every(Number.isFinite)).toBe(true);
      }
      expect(c.array.every(value=>value>=0 && value<=1)).toBe(true);
      let radius=0, dark=1, light=0, normalError=0;
      for (let i=0;i<p.count;i++) {
        radius=Math.max(radius,Math.hypot(p.getX(i),p.getZ(i)));
        dark=Math.min(dark,c.getX(i));
        light=Math.max(light,c.getX(i));
        normalError=Math.max(normalError,Math.abs(1-Math.hypot(n.getX(i),n.getY(i),n.getZ(i))));
      }
      expect(normalError).toBeLessThan(.0001);
      expect(dark).toBeGreaterThan(.08);
      expect(light-dark).toBeGreaterThan(.2);
      g.computeBoundingBox();
      const {min,max}=g.boundingBox!;
      if (kind==='drift') {
        expect(Math.max(-min.x,max.x)).toBeLessThanOrEqual(1.65);
        expect(Math.max(-min.z,max.z)).toBeLessThanOrEqual(.68);
        expect(max.x-min.x).toBeGreaterThan(2);
        expect(min.y).toBeGreaterThanOrEqual(.012);
        expect(max.y).toBeLessThanOrEqual(.095);
        expect(max.y-min.y).toBeGreaterThan(.02);
      } else {
        expect(radius).toBeLessThanOrEqual(kind==='fern'?.8:1);
        expect(min.y).toBeGreaterThanOrEqual(-.05);
        expect(min.y).toBeLessThanOrEqual(.01);
        expect(max.y).toBeGreaterThanOrEqual(kind==='fern'?.35:.48);
        expect(max.y).toBeLessThanOrEqual(kind==='fern'?.64:.85);
        if (kind!=='fern') {
          // Ground contact must extend beyond a central bunch of stalks.
          let skirt=0;
          for (let i=0;i<p.count;i++) {
            if (p.getY(i)<=.06 && Math.hypot(p.getX(i),p.getZ(i))>.45) skirt++;
          }
          expect(skirt).toBeGreaterThan(20);
        }
      }
      const vertex = (i:number)=>new Vector3().fromBufferAttribute(p,index.getX(i));
      let smallest=Infinity, upward=0;
      for (let i=0;i<index.count;i+=3) {
        const a=vertex(i), face=vertex(i+1).sub(a).cross(vertex(i+2).sub(a));
        smallest=Math.min(smallest,face.length());
        if (face.y>0) upward++;
      }
      expect(smallest).toBeGreaterThan(1e-7);
      expect(upward/(index.count/3)).toBeGreaterThan(kind==='drift'?.999:kind==='fern'?.9:.55);
      expect([p.count,index.count/3]).toEqual(costs[kind]);
    }
  });
}
