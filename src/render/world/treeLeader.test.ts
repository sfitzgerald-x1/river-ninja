import { BufferGeometry, Float32BufferAttribute, Texture, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { Brush } from './cemetery/brush';
import { sacredTree } from './cemetery/sacredTree';
import { bigTrees, bigTrunkRadius } from '../../world/journey/palace/gardenLayouts';
import { gardenBole } from './gardenSpecimens';
import { gardenHeight, nearCrown } from './gardenCrowns';
import { gardenTreeLod } from './gardenTreeLod';
import { winterTree } from './cemetery/winterTree';
import { tuckPine } from './treeLeader';

// Measure perpendicular to the leader, not the vector from a leaning trunk to its root.
function profile(g:BufferGeometry, sides:number, rings:number) {
  const p=g.attributes.position;
  return Array.from({length:rings},(_,j)=>{
    const rim=Array.from({length:sides},(_,i)=>new Vector3().fromBufferAttribute(p,j*sides+i));
    const centre=rim.reduce((sum,v)=>sum.add(v),new Vector3()).divideScalar(sides);
    return {y:centre.y,r:rim.reduce((sum,v)=>sum+v.distanceTo(centre),0)/sides,
      reach:Math.max(...rim.map(v=>Math.hypot(v.x,v.z)))};
  });
}

it('carries the actual garden conifers and snow forks through the former cut on one narrowing sleeve',()=>{
  const counts=new Map<string,number>();
  for(const t of bigTrees()) {
    const {kind}=t;
    if(t.season!=='winter' && kind!=='cedar')continue;
    const n=counts.get(kind)??0;
    counts.set(kind,n+1);
    const radius=bigTrunkRadius(t);
    const wood=kind==='pine'||kind==='giantPine' ? gardenBole(t.seed,radius,2.2,new Vector3(),true,gardenHeight(t)*.92)
      : nearCrown(t,{variants:new Map(),dispose(){}},n%3).wood;
    const rings=profile(wood,16,10);
    expect(rings[4].y).toBeCloseTo(2.2,5);
    expect(rings[9].y).toBeGreaterThan(5);
    for(const ring of rings.slice(0,5))expect(ring.reach).toBeLessThan(radius+.15);
    for(let i=1;i<rings.length;i++)expect(rings[i].r).toBeLessThan(rings[i-1].r);
    for(const tier of ['mid','far'] as const) {
      const proxy=gardenTreeLod(kind,n%3,tier,t.width,radius);
      const chain=profile(proxy,tier==='mid'?7:3,6);
      for(let i=1;i<chain.length;i++)expect(chain[i].r).toBeLessThan(chain[i-1].r);
      proxy.dispose();
    }
    wood.dispose();
  }
  expect(counts.get('giantPine')).toBeGreaterThan(0);
  expect(counts.get('pine')).toBeGreaterThan(0);
});

it('tucks the insertion peg under bark without moving bough tips or adding faces',()=>{
  const g=new BufferGeometry().setIndex([0,1,2,1,3,2]);
  g.setAttribute('position',new Float32BufferAttribute([.01,.31,0, .025,.45,0, .15,.52,.12, 0,.96,.04],3));
  const p=g.attributes.position,before=p.array.slice();
  tuckPine(g);
  expect(p.getX(1)).toBeLessThan(.002);
  expect(p.getY(0)).toBe(before[1]);
  expect(p.array.slice(6)).toEqual(before.slice(6));
  expect(g.index!.count).toBe(6);
});

it('continues each sacred tree through its first two bends without a cap at the joint',()=>{
  const field=new Heightfield(terrainFromFn(-4,-4,1,9,9,()=>0));
  for(const r of [.707,.371,.241]) {
    const brush=new Brush(field);
    sacredTree(brush,box3(-r,-.2,-r,r,1.8,r),0,0);
    const g=brush.finish(), rings=profile(g,8,4);
    expect(rings[1].r).toBeCloseTo(r,5);
    expect(rings[2].r).toBeLessThan(rings[1].r);
    expect(rings[3].r).toBeLessThan(rings[2].r);
    for(let j=0;j<g.index!.count;j+=3) {
      const face=[0,1,2].map(i=>g.index!.getX(j+i));
      if(face.every(i=>i>=8&&i<16))throw Error('flat top across the trunk');
    }
    g.dispose();
  }
});

it('does not swell as the cemetery elder leaves its collision sleeve',()=>{
  const tree=winterTree({x:0,y:0,z:0},new Texture());
  const rings=profile(tree.mesh.geometry,36,33).filter(({y})=>y>=2&&y<=4.6);
  expect(rings.length).toBeGreaterThan(3);
  for(let i=1;i<rings.length;i++)expect(rings[i].r).toBeLessThanOrEqual(rings[i-1].r+.001);
});
