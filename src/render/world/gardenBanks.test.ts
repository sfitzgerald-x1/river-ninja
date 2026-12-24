import { expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { GARDEN_PLAN as p, type P2, type Rect } from '../../world/journey/palace/gardenPlan';
import { gardenPaths } from '../../world/journey/palace/gardenParts';
import { bigTrees, bigTrunkRadius } from '../../world/journey/palace/gardenLayouts';
import { templeCourtHeight } from '../../world/palaceGround';
import { Forms } from './forms';
import { plantBanks } from './gardenBanks';
import { gardenSeasons } from './gardenSeasons';

function court(lift:number) {
  const {x0,x1,z0,z1}=p.bounds;
  const terrain=terrainFromFn(Math.floor(x0)-2,Math.floor(z0)-2,1,Math.ceil(x1-x0)+6,Math.ceil(z1-z0)+6,(x,z)=>(templeCourtHeight(x,z,0)??p.floor)+lift);
  const ground=new Heightfield(terrain),solids:Solid[]=[];
  const add=(x:number,z:number,tag:string,r:number)=>{
    const h=ground.height(x,z);
    solids.push({id:solids.length,tag,material:'stone',box:box3(x-r,h-.6,z-r,x+r,h+.3,z+r)});
  };
  for(const t of bigTrees()) add(t.x,t.z,'garden-tree-'+t.season,bigTrunkRadius(t));
  for(const [x,z] of p.stones) add(x,z,'garden-stone',.55);
  for(const [x,z] of p.rocks) add(x,z,'garden-rock',1.3);
  add(0,p.gate.z,'temple-gatehouse',1);
  const level={terrain,solids,decor:[]} as unknown as Level;
  return {level,ground,field:gardenSeasons(level)!};
}

it('adds nothing without a season field, and samples the lifted ground without editing the level',()=>{
  const low=new Forms(),a=court(0),b=court(12);
  const before=JSON.stringify(a.level);
  plantBanks(a.level,a.ground,low);
  expect(low.geometry().attributes.position.count).toBe(0);
  const draw=(v:typeof a)=>{
    plantBanks(v.level,v.ground,low,v.field);
    v.field.texture.dispose();
    return low.geometry().attributes.position;
  };
  const first=draw(a),second=draw(b);
  expect(second.count).toBe(first.count);
  let error=0;
  for(let i=0;i<first.count;i++) error=Math.max(error,Math.abs(second.getY(i)-first.getY(i)-12));
  expect(error).toBeLessThan(.0001);
  expect(JSON.stringify(a.level)).toBe(before);
});

it('frames both lakes below the player, leaving every landing, walk, wisp and open fight clear',()=>{
  const {level,ground,field}=court(12),low=new Forms(),tall=new Forms();
  plantBanks(level,ground,low,field,tall);
  const geometry=low.geometry(),screen=tall.geometry();
  expect(tall.props.length).toBeGreaterThan(0);
  expect(tall.props.at(-1)!.end).toBe(screen.attributes.position.count);
  const paths=gardenPaths().map(({points,width,main})=>({points,width,main}));
  const extra:{littleBridge?:{from:P2;to:P2;wide:number};gravel?:Rect;avenue?:Rect}=p;
  if(extra.littleBridge) {
    const {from,to,wide}=extra.littleBridge;
    paths.push({points:[from,to],width:wide,main:false});
  }
  const walks=paths.flatMap(({points,width})=>points.slice(1).map(([x,z],i)=>{
    const [u,w]=points[i];return {u,w,dx:x-u,dz:z-w,r:width/2};
  }));
  let spring=0,winter=0,high=0;
  for(const v of [geometry.attributes.position,screen.attributes.position]) for(let i=0;i<v.count;i++) {
    const x=v.getX(i),z=v.getZ(i),h=v.getY(i)-ground.height(x,z);
    if(v===geometry.attributes.position) high=Math.max(high,h);
    const bank=(o:typeof p.shallow|typeof p.lake)=>Math.hypot((x-o.x)/o.rx,(z-o.z)/o.rz);
    if(h>.3&&Math.abs(bank(p.shallow)-.92)<.17) spring++;
    if(h>.3&&Math.abs(bank(p.lake)-.86)<.13) winter++;
    for(const zone of [p.open,p.duel,extra.gravel,extra.avenue]) if(zone&&x>zone.x0&&x<zone.x1&&z>zone.z0&&z<zone.z1) throw Error(`in fight or on gravel ${x},${z}`);
    for(const {at:[u,v],into} of p.descents as readonly {at:P2;into:string}[]) {
      const [d,w]=into==='-x'?[u-x,z-v]:[into==='-z'?v-z:z-v,x-u];
      if(d>=0&&d<p.descentDeep&&Math.abs(w)<p.descentClear) throw Error(`on drop ${x},${z}`);
    }
    if(p.wispsRise.some(([u,v])=>Math.hypot(u-x,v-z)<1)) throw Error(`on wisp ${x},${z}`);
    for(const {u,w,dx,dz,r} of walks) {
      if(Math.abs(x-u)>r+Math.abs(dx)||Math.abs(z-w)>r+Math.abs(dz)) continue;
      const t=Math.max(0,Math.min(1,((x-u)*dx+(z-w)*dz)/(dx*dx+dz*dz)));
      if(Math.hypot(x-u-t*dx,z-w-t*dz)<r) throw Error(`on path ${x},${z}`);
    }
  }
  const triangles=(geometry.index!.count+screen.index!.count)/3;
  console.log('Bank + screen triangles, high mark (m), spring and winter tips:',triangles,high,spring,winter);
  expect(triangles).toBeLessThan(70000);
  expect(high).toBeLessThan(1.2);
  expect(Math.min(spring,winter)).toBeGreaterThan(200);
  field.texture.dispose();geometry.dispose();screen.dispose();
});
