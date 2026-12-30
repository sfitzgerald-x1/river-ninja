import {it, expect} from 'vitest';
import * as T from 'three';
import { forkWood } from './forkWood';
import { sprig } from './sprig';
import { hardwood } from './treeFit';
import { reduceCrown, thinMaple } from './crown';

it('shares the entire trunk rim and both fork chords, even in the reduced index',()=>{
  for(const [base,count,cherry,summer] of [[267,6,false,false],[731,5,true,false],[267,2,false,true]] as const) {
    for(let i=1;i<=count;i++) {
      const {branch}=sprig(base+i,cherry,summer);
      const reduced=reduceCrown(branch,false,{summer});
      thinMaple(branch,reduced,false);
      const {limbs}=hardwood([{geometry:branch}],cherry);
      const {geometry,far}=forkWood(branch,limbs);
      const section=geometry.attributes.section;
      const rim=Array.from({length:section.count},(_,j)=>j).filter(j=>section.getZ(j)===13);
      expect(rim).toHaveLength(14);
      for(const idx of [geometry.index!.array,far]) {
        const edges=new Map<string,number>();
        for(let j=0;j<idx.length;j+=3) for(let k=0;k<3;k++) {
          const a=idx[j+k],b=idx[j+(k+1)%3];
          if(!rim.includes(a)||!rim.includes(b)) continue;
          const edge=`${a},${b}`;
          edges.set(edge,(edges.get(edge)??0)+1);
        }
        // Each outer edge and the two internal chords occur in both directions.
        expect(edges.size).toBe(32);
        for(const [edge,n] of edges) {
          expect(n).toBe(1);
          expect(edges.get(edge.split(',').reverse().join(','))).toBe(1);
        }
      }
      expect([...geometry.attributes.normal.array].every(Number.isFinite)).toBe(true);
      expect(new T.Vector3().fromBufferAttribute(geometry.attributes.normal,14).z).toBeGreaterThan(0);
    }
  }
});
