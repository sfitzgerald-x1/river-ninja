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
      expect(near.geometry.index!.count/3).toBeLessThan(34357+(touch?16000:40000));
      expect(far.geometry.index!.count/3).toBeLessThan(14000);
      for(const mesh of [near,far]) {
        const {geometry:g}=mesh,positions=g.attributes.position,indices=g.index!;
        expect(mesh.material).toBe(material);
        expect(g.groups).toHaveLength(0);
        expect(indices.array).toBeInstanceOf(Uint16Array);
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
