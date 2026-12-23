import { expect, it } from 'vitest';
import { Group, Mesh, MeshBasicMaterial } from 'three';
import { Sight, type Occluder } from '../ink/sight';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn, Heightfield } from '../../core/terrain';
import { GARDEN_PLAN as p, type Rect } from '../../world/journey/palace/gardenPlan';
import { gardenTrees, gardenPaths } from '../../world/journey/palace/gardenParts';
import { trunkBaseRadius } from '../../world/trunks';
import { plantCourt } from './gardenPlants';
import { gardenSeasons } from './gardenSeasons';

const floor=p.floor+12;
const terrain=terrainFromFn(-40,820,1,120,100,()=>floor), ground=new Heightfield(terrain);
const trees:Solid[]=gardenTrees().map(({season,x,z,scale,seed},id)=>{
  const r=trunkBaseRadius('blossom',scale,seed)!;
  return {tag:'garden-tree-'+season,id,material:'wood',shape:'cylinder',slideTop:true,
    box:box3(x-r,floor-.6,z-r,x+r,floor+p.trunk,z+r)};
});
const gate={...trees[0],tag:'temple-gatehouse',id:100};
const level=(solids:Solid[])=>({solids,terrain,decor:[]} as unknown as Level);

it('leaves the original level and a court without seasonal columns untouched',()=>{
  const ink=new MeshBasicMaterial(),root=new Group(),sight=new Sight();
  for(const solids of [[],[gate],trees]) plantCourt(level(solids),ground,ink,sight,root,[]);
  expect(root.children).toHaveLength(0);
  ink.dispose();sight.dispose();
});

it('fits the lifted trunks, keeps lanes free and shares two ink draws',()=>{
  const ink=new MeshBasicMaterial(),root=new Group(),sight=new Sight(),rubble:Mesh[]=[];
  const source=level([gate,...trees]),field=gardenSeasons(source)!;
  let rows:Occluder[]=[];
  sight.staticBatch=(mesh,props)=>{rows=props;Sight.prototype.staticBatch.call(sight,mesh,props);};
  plantCourt(source,ground,ink,sight,root,rubble,field);
  expect(source.solids).toHaveLength(trees.length+1);
  expect(source.decor).toHaveLength(0);
  expect(root.children).toHaveLength(2);
  const [tall,low]=root.children as Mesh[];
  expect(tall.material).toBe(ink);
  expect(tall.geometry.hasAttribute('sightFade')).toBe(true);
  expect(tall.castShadow).toBe(true);
  expect(low.castShadow).toBe(false);
  expect(rubble[0]).toBe(low);
  expect(low.geometry.boundingSphere).not.toBeNull();
  const cost=root.children.map(m=>(m as Mesh).geometry.index!.count/3);
  console.log('Tree and cane triangles, low beds:',cost,'fade groups:',rows.length);
  expect(cost[0]+cost[1]).toBeLessThan(350000);
  expect(rows.length).toBeGreaterThan(trees.length+60);
  const pos=tall.geometry.attributes.position,color=tall.geometry.attributes.color;
  for(const [i,s] of trees.entries()) {
    const {start,end,bounds}=rows[i],{min:a,max:b}=s.box;
    expect(bounds.min.y).toBeLessThan(floor);
    expect(bounds.max.y).toBeGreaterThan(floor+5);
    let white=0;
    for(let j=start;j<end;j++) {
      // Snow is blue-white; bright petal highlights have a warm tint.
      if(color.getZ(j)>.35&&color.getZ(j)>color.getX(j)+.08) white++;
    }
    expect(white>0,s.tag).toBe(s.tag==='garden-tree-winter');
    for(let j=start;j<start+24;j+=2) {
      const r=Math.hypot(pos.getX(j)-(a.x+b.x)/2,pos.getZ(j)-(a.z+b.z)/2);
      expect(r).toBeCloseTo((b.x-a.x)/2,3);
    }
  }
  const inside=(x:number,z:number,b:Rect)=>x>b.x0&&x<b.x1&&z>b.z0&&z<b.z1;
  const lanes=gardenPaths().flatMap(({points,width})=>points.slice(1).map(([x,z],i)=>{
    const [u,v]=points[i],dx=x-u,dz=z-v;
    return {u,v,dx,dz,r:width/2};
  }));
  const yard=p.berserkerGate;
  const crowded=[0,0];
  for(const mesh of [tall,low]) {
    const v=mesh.geometry.attributes.position;
    expect(v.array.every(Number.isFinite)).toBe(true);
    for(let j=0;j<v.count;j++) {
      const x=v.getX(j),z=v.getZ(j),h=v.getY(j)-floor;
      if(inside(x,z,p.open)&&h>.48) throw Error(`tall in fight at ${x},${z}`);
      for(const {at:[u,v],into} of p.descents) {
        const [d,w]=into==='-x'?[u-x,z-v]:[v-z,x-u];
        if(d<p.descentDeep&&Math.abs(w)<p.descentClear) throw Error(`on drop at ${x},${z}`);
      }
      if((x>yard.x-p.descentDeep&&Math.abs(z-yard.z)<yard.half)||
        (z>p.gate.z-8&&x>p.gate.x0&&x<p.gate.x1)) throw Error(`at gate ${x},${z}`);
      if(h>p.trunk||h<0) continue; // crowns can meet overhead; roots pass beneath
      if(inside(x,z,p.terrace.down)) throw Error(`on steps at ${x},${z}`);
      if(z>843&&z<852&&h>.7&&x>20&&x<46) crowded[+(x>32)]++;
      for(const {u,v,dx,dz,r} of lanes) {
        if(Math.abs(x-u)>r+Math.abs(dx)||Math.abs(z-v)>r+Math.abs(dz)) continue;
        const t=Math.min(1,Math.max(0,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz)));
        if(Math.hypot(x-u-t*dx,z-v-t*dz)<r) throw Error(`on walk at ${x},${z} height ${h}`);
      }
    }
  }
  expect(Math.min(...crowded)).toBeGreaterThan(1000);
  sight.dispose();tall.geometry.dispose();low.geometry.dispose();ink.dispose();field.texture.dispose();
},30000);
