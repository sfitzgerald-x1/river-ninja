import * as T from 'three';
import { expect, it } from 'vitest';
import type { River, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { winterBridges } from './winterBridges';

// Serialized layout, deliberately renumbered and with a different landing height on each axis.
const terrain=new Heightfield(terrainFromFn(-5,-5,1,40,40,x=>x>=5 && x<=13 ? 1 : 1.7));
const river:River={points:[{x:9,y:-5},{x:9,y:10}],widths:[14,14],surfaceY:[1.4,1.4],flow:1};
const parts:Solid[]=[];
for(const turned of [true,false]) {
  const group=turned?41:42, y=turned?2:2.52;
  const add=(tag:string,x:number,z:number,w:number,d:number,bottom:number,top:number)=>{
    const box=turned?box3(z,bottom,x,z+d,top,x+w):box3(x,bottom,z,x+w,top,z+d);
    parts.push({id:parts.length,leg:4,material:'wood',group,tag,box});
  };
  const length=turned?8:18, width=turned?2.5:4, edge=turned?26:0;
  add('bridge',0,edge,length,width,y-(turned ? .2 : .32),y);
  for(const u of [.32,length-.32]) for(const v of [edge-.24,edge+width+.24])
    add('forest-bridge-post',u-.26,v-.18,.52,.36,y-.9,y+1.3);
}

it('only replaces decks with their own four lamp posts, independent of order',()=>{
  expect(winterBridges(parts.slice(0,4),terrain,[])).toBeUndefined();
  const reversed=parts.slice(1).reverse();
  expect(winterBridges(reversed,terrain,[])!.parts).toEqual(new Set(parts.slice(5)));
});

it('fits every cedar and paper vertex within 15 cm and keeps all eight lights in three draws',()=>{
  const {meshes,parts:handled}=winterBridges(parts,terrain,[river])!;
  expect(handled.size).toBe(10);
  expect(meshes.length).toBe(3);
  expect(meshes.reduce((sum,m)=>sum+m.geometry.index!.count/3,0)).toBeLessThan(15000);
  const [wood,paper,wash]=meshes;
  const boxes=parts.map(({box:b})=>new T.Box3(new T.Vector3().copy(b.min),new T.Vector3().copy(b.max)));
  const p=new T.Vector3();
  let max=0;
  for(const mesh of [wood,paper]) {
    const attr=mesh.geometry.attributes.position;
    for(let i=0;i<attr.count;i++) {
      p.fromBufferAttribute(attr,i);
      max=Math.max(max,Math.min(...boxes.map(b=>b.distanceToPoint(p))));
    }
  }
  expect(max).toBeLessThanOrEqual(.15);
  const glow=wash.geometry.attributes.wash;
  expect(Array.from({length:glow.count},(_,i)=>glow.getZ(i)).filter(a=>a<0)).toHaveLength(8*4);
  // On the wide crossing the first 4 m of the river ribbon are hidden by dry bank.
  const pos=wash.geometry.attributes.position;
  const reflections=[];
  for(let i=0;i<pos.count;i++) if(Math.abs(glow.getZ(i)-.32)<.001) reflections.push(i);
  expect(reflections).toHaveLength(4*4);
  for(let i=0;i<reflections.length;i+=4) {
    const centre=new T.Vector3();
    for(const j of reflections.slice(i,i+4)) centre.add(p.fromBufferAttribute(pos,j));
    centre.multiplyScalar(.25);
    expect(centre.y).toBeCloseTo(1.423,3);
    expect(terrain.height(centre.x,centre.z)).toBeLessThanOrEqual(1.35);
  }
  expect(wash.material.depthTest).toBe(true);
  expect(wash.material.depthWrite).toBe(false);
  // Each approach sees paper, never an empty post. Each footing reaches its buried solid.
  const ray=new T.Raycaster();
  for(const [i,s] of parts.entries()) if(s.tag==='forest-bridge-post') {
    const centre=boxes[i].getCenter(p), axis=s.group===41?'z':'x';
    for(const sign of [-1,1]) {
      const dir=new T.Vector3(); dir[axis]=sign;
      centre.y=s.box.max.y-.62;
      ray.set(centre.clone().addScaledVector(dir,-1),dir);
      expect(ray.intersectObject(paper)[0].distance).toBeLessThan(ray.intersectObject(wood)[0].distance);
      // A side-on shot must hit visible timber, even in the recess under the shade.
      const side=new T.Vector3(); side[axis==='z'?'x':'z']=sign;
      centre.y=s.box.max.y-1.00;
      ray.set(centre.clone().addScaledVector(dir,.166).addScaledVector(side,-1),side);
      expect(ray.intersectObject(wood)[0]?.distance).toBeCloseTo(.82,2);
    }
    ray.set(boxes[i].getCenter(p).setY(s.box.min.y-1),new T.Vector3(0,1,0));
    expect(ray.intersectObject(wood)[0].distance).toBeCloseTo(1,4);
  }
});
