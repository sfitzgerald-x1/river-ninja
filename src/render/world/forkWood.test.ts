import {it, expect} from 'vitest';
import * as T from 'three';
import { forkWood, cherryWood } from './forkWood';
import { sakura } from './sakura';

it('welds every spoke of all six cherry fans while retaining the original tips and reduced handoff',()=>{
  for(const wall of [false,true]) for(let i=1;i<=3;i++) {
    const {branch}=sakura(791+i,wall);
    reduceCrown(branch,false,{fullCherry:true});
    const {geometry,far}=cherryWood(branch,[],wall);
    const {section,position,crownTarget}=geometry.attributes;
    const arms=wall?10:8;
    for(const idx of [geometry.index!.array,far]) {
      const edges=new Map<number,number>(), n=section.count;
      for(let j=0;j<idx.length;j+=3) for(let k=0;k<3;k++) {
        const a=idx[j+k],b=idx[j+(k+1)%3];
        if(section.getZ(a)!==13 || section.getZ(b)!==13) continue;
        const key=a*n+b;
        edges.set(key,(edges.get(key)??0)+1);
      }
      expect(edges.size).toBe((14+2*(arms-1))*2);
      for(const [key,v] of edges) {
        expect(v).toBe(1);
        expect(edges.get(key%n*n+Math.floor(key/n))).toBe(1);
      }
    }
    expect(far.length).toBeLessThan(geometry.index!.count/3);
    for(const a of [position,crownTarget,geometry.attributes.normal]) expect([...a.array].every(Number.isFinite)).toBe(true);
  }
});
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
