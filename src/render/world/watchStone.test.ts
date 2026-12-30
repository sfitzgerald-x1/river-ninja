import { MeshBasicMaterial, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { WATCH_V2 as watch, watchV2Pieces } from '../../world/journey/watchV2';
import { WatchBrush } from './watchBrush';
import { watchTower } from './watchTower';

const solids=watchV2Pieces().map((p,id)=>({...p,id,group:watch.group}));
const radii=solids.filter(s=>s.tag==='watch-shaft').map(s=>(s.box.max.x-s.box.min.x)/2);

it('closes every staggered course on the same cylinder at both distances and on touch screens',()=>{
  const material=new MeshBasicMaterial();
  const cuts:number[][]=[];
  const block=WatchBrush.prototype.block;
  const spy=vi.spyOn(WatchBrush.prototype,'block').mockImplementation(function(this:WatchBrush,color,draw){
    const first=this.vertexCount;
    block.call(this,color,draw);
    cuts.push([first,this.vertexCount]);
  });
  try {
    const patterns:number[][]=[];
    for(const touch of [false,true]) {
      vi.stubGlobal('matchMedia',()=>({matches:touch}));
      cuts.length=0;
      const {near,far}=watchTower(solids)!.mesh(material);
      // Whole-tower budget: the courses, timber stair, lanterns and ivy.
      expect(near.geometry.index!.count/3).toBeLessThan(touch?84500:156000);
      expect(far.geometry.index!.count/3).toBeLessThan(19900);
      for(const mesh of [near,far]) {
        const {geometry:g}=mesh,positions=g.attributes.position,indices=g.index!;
        expect(mesh.material).toBe(material);
        expect(g.groups).toHaveLength(0);
        expect(indices.array).toBeInstanceOf(mesh===near&&positions.count>65535?Uint32Array:Uint16Array);
        expect(indices.array.every(i=>i<positions.count)).toBe(true);
        const runs=cuts.slice(mesh===near?0:cuts.length/2,mesh===near?cuts.length/2:cuts.length);
        const pattern:number[]=[],joints=new Map<string,number>();
        const wall=new Set<number>();
        let reach=0;
        for(const [start,end] of runs) {
          for(let j=start;j<end;j++) {
            wall.add(j);
            const x=positions.getX(j)-watch.x,z=positions.getZ(j)-watch.z;
            const r=Math.hypot(x,z);
            reach=Math.max(reach,Math.min(...radii.map(radius=>Math.abs(r-radius))));
            if(j>=start+6)continue;
            const key=`${x}:${positions.getY(j)}:${z}`;
            pattern.push(x/r,positions.getY(j),z/r);
            // Endpoints on either side must coincide; the middle of a bed
            // meets the vertical joint in the next course, not another midpoint.
            joints.set(key,(joints.get(key)??0)+((j-start)%3===1?4:1));
          }
        }
        expect(reach).toBeLessThan(.15);
        expect(new Set(joints.values())).toEqual(new Set([2,4,6]));
        patterns.push(pattern);
        const a=new Vector3(),b=new Vector3(),c=new Vector3();
        let flipped=0;
        for(let i=0;i<indices.count;i+=3) if(wall.has(indices.getX(i))) {
          a.fromBufferAttribute(positions,indices.getX(i));
          b.fromBufferAttribute(positions,indices.getX(i+1)).sub(a);
          c.fromBufferAttribute(positions,indices.getX(i+2)).sub(a);
          b.cross(c);
          if(b.x*(a.x-watch.x)+b.z*(a.z-watch.z)<=0)flipped++;
        }
        expect(flipped).toBe(0);
        g.dispose();
      }
    }
    // Compare direction, not depth. The recessed joint and the simplified
    // face are at different radii; both have Float32 world coordinates.
    for(const p of patterns.slice(1)) {
      expect(p).toHaveLength(patterns[0].length);
      const error=p.reduce((max,v,i)=>Math.max(max,Math.abs(v-patterns[0][i])),0);
      expect(error).toBeLessThan(1e-5);
    }
  } finally {
    spy.mockRestore();vi.unstubAllGlobals();material.dispose();
  }
});

it('caps both ends of independent guard runs without drawing the collision stakes',()=>{
  const guard=(x:number,z:number)=>({
    ...solids[0],tag:'watch-guard',box:{min:{x:x-.04,y:73,z:z-.04},max:{x:x+.04,y:75,z:z+.04}},
  });
  const guards=[502,505].flatMap(z=>[102,102.5,103,103.5,104].map(x=>guard(x,z)));
  // The thinner collision core inside a lookout cover is not a rail.
  const core=guard(103,503.5);
  core.box.min.x=102;core.box.max.x=104;
  core.box.max.z=core.box.min.z+.045;
  const tower=watchTower([...solids.filter(s=>s.tag!=='watch-guard'),...guards,core])!;
  expect(tower.handled.has(core)).toBe(true);
  for(const s of guards)expect(tower.handled.has(s)).toBe(true);
  const material=new MeshBasicMaterial();
  const {near,far}=tower.mesh(material);
  try {
    const p=near.geometry.attributes.position;
    for(const z of [502,503.5,505]) {
      const caps=new Set<number>();
      for(let i=0;i<p.count;i++) {
        if(Math.abs(p.getY(i)-75.052)<.001&&Math.abs(p.getZ(i)-z)<.1)caps.add(Math.round(2*p.getX(i))/2);
      }
      expect(caps).toEqual(new Set(z===503.5?[]:[102,104]));
    }
  } finally {near.geometry.dispose();far.geometry.dispose();material.dispose();}
});
