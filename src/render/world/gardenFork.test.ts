import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { bigTrees } from '../../world/journey/palace/gardenLayouts';
import { nearCrown, type GardenForest } from './gardenCrowns';
import { GardenShake } from './gardenShake';
import { springCherry } from './cherryBinding';

it('joins all sixteen rim edges in both directions and keeps the first side shoots rooted',()=>{
  // These brush-grown species do not read a kit asset.
  const kit={variants:new Map()} as GardenForest;
  for(const kind of ['summer','summerWood','den','red','gold','wall','trail','weeping','ginkgo'] as const) {
    const tree=bigTrees().find(t=>t.kind===kind)!;
    for(let variant=0;variant<3;variant++) {
      const {wood}=nearCrown(tree,kit,variant),p=wood.attributes.position;
      const idx=wood.index!.array,edges=new Map<number,number>();
      const rim=16*9,first=rim+16;
      for(let j=0;j<idx.length;j++) {
        const a=idx[j],b=idx[j%3===2?j-2:j+1];
        if(a<rim||a>=first||b<rim||b>=first) continue;
        edges.set(a*p.count+b,(edges.get(a*p.count+b)??0)+1);
      }
      for(let j=0;j<16;j++) {
        const a=rim+j,b=rim+(j+1)%16;
        expect(edges.get(a*p.count+b),kind).toBe(1);
        expect(edges.get(b*p.count+a),kind).toBe(1);
      }
      if(tree.season==='summer'||kind==='den'||kind==='red'||kind==='gold') {
        const center=(i:number)=>{
          const sum=new Vector3();
          for(let j=0;j<6;j++) sum.add(new Vector3().fromBufferAttribute(p,i+j));
          return sum.divideScalar(6);
        };
        const stride=(p.count-first)/3;
        for(let i=first;i<p.count;i+=stride) {
          const elbow=center(i+6);
          for(const k of [i+42,i+42+(stride-42)/5])
            expect(elbow.distanceTo(center(k)),kind).toBeLessThan(.00001);
        }
      }
    }
  }
});

it('carries both gate trunks through the old cap into the high spray',()=>{
  for(const side of [-1,1]) {
    const g=springCherry(side),p=g.attributes.position,idx=g.index!.array;
    let crossing=0;
    for(let i=0;i<idx.length;i+=3) {
      const y=[0,1,2].map(j=>p.getY(idx[i+j]));
      if(Math.min(...y)>4.44 && Math.max(...y)>4.58 && Math.min(...y)<4.56) crossing++;
    }
    expect(crossing).toBeGreaterThanOrEqual(34);
  }
});

it('moves high forks and pond tips with the leaves, fixes the shaft and restores the batch exactly',()=>{
  const shake=new GardenShake(),at={x:0,y:0,z:0};
  const rest=new Float32Array([0,0,0, 0,2.2,0, 1,5,0, 4,1,0]);
  const wood=new BufferGeometry().setAttribute('position',new BufferAttribute(rest.slice(),3))
    .setAttribute('forkHeight',new BufferAttribute(new Float32Array([-2.2,0,2.8,-1.2]),1));
  const leaf=new BufferGeometry().setAttribute('position',new BufferAttribute(rest.slice(),3));
  shake.add(at,0,4,wood,1,true);shake.add(at,0,4,leaf);
  shake.push({sign:'wood',hideId:'test',at,exit:{...at,x:4},count:1,seconds:.4});
  shake.update(.365);
  const p=wood.attributes.position.array;
  expect(p.slice(0,6)).toEqual(rest.slice(0,6));
  expect(p.slice(6)).not.toEqual(rest.slice(6));
  expect(p.slice(6)).toEqual(leaf.attributes.position.array.slice(6));
  shake.restore();shake.update(1);
  expect(p).toEqual(rest);
});
