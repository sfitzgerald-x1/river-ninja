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

it('carries the sacred tree’s fluted foot through both bends and the fork on shared rims',()=>{
  const field=new Heightfield(terrainFromFn(-4,-4,1,9,9,()=>0));
  for(const r of [.707,.371,.241]) {
    const brush=new Brush(field);
    sacredTree(brush,box3(-r,-.2,-r,r,1.8,r),0,0);
    const g=brush.finish(), sides=24, rings=profile(g,sides,13);
    expect(rings[1].r).toBeGreaterThan(r+.035);
    expect(rings[3].y).toBeCloseTo(1,5);
    expect(rings[3].r).toBeCloseTo(r,5);
    for(const ring of rings.slice(0,5)) expect(ring.reach).toBeLessThan(r+.15);
    for(let i=4;i<rings.length;i++) expect(rings[i].r).toBeLessThan(rings[i-1].r);
    const edges=new Map<number,number>();
    for(let j=0;j<g.index!.count;j+=3) {
      const face=[0,1,2].map(i=>g.index!.getX(j+i));
      if(face.some(i=>i>=rings.length*sides)) continue;
      const rim=face.map(i=>Math.floor(i/sides));
      if(rim[0]!==rings.length-1 && rim.every(i=>i===rim[0])) throw Error('flat lid across the trunk');
      for(let i=0;i<3;i++) {
        const a=face[i],b=face[(i+1)%3];
        if(rim[i]!==rim[(i+1)%3]) continue;
        const delta=Math.abs(a-b);
        if(delta!==1 && delta!==sides-1) continue;
        const edge=delta===1?Math.min(a,b):Math.max(a,b);
        edges.set(edge,(edges.get(edge)??0)+1);
      }
    }
    for(let i=sides;i<rings.length*sides;i++) expect(edges.get(i)).toBe(2);
    // Finish 5 uses byte-quantised linear colour; excess red lights
    // lanterns in the desktop pass. Only the binding can be gold here.
    const tint=g.attributes.color;
    for(let j=0;j<tint.count;j++) {
      if(r>.6 && j>=13*sides && j<13*sides+480) continue;
      if(Math.round(tint.getX(j)*255)>1.5*Math.round(tint.getY(j)*255)) throw Error('amber bark');
    }
    g.dispose();
  }
});

it('plants six rounded buttresses and a parting spur within the old ankle footprint',()=>{
  const field=new Heightfield(terrainFromFn(-4,-4,1,9,9,(x,z)=>x*.035-z*.055));
  for(const [r,k] of [[.707,1],[.371,.58],[.241,.39]]) {
    const brush=new Brush(field);
    sacredTree(brush,box3(-r,-.2,-r,r,1.8,r),0,0);
    const g=brush.finish(),p=g.attributes.position,c=g.attributes.color;
    const height=(i:number)=>p.getY(i)-field.height(p.getX(i),p.getZ(i));
    const reach=(i:number)=>Math.hypot(p.getX(i),p.getZ(i));
    const tips:number[]=[];
    let i=p.count-9*(6*9+5),frost=0;
    for(let j=0;j<7;j++) {
      const spur=j===(k===.58?6:5),end=i+(spur?5:9)*9;
      if(!spur) {
        expect(reach(i+4)).toBeLessThan(r);
        expect(height(i+4)).toBeGreaterThan(.5);
        tips.push(reach(end-5));
      }
      expect(height(end-5)).toBeLessThan(0);
      expect(height(end-23)).toBeGreaterThan(.025);
      expect(height(end-27)).toBeLessThan(0);
      // High shoulder and low run each stay wholly within their limit,
      // including the shared rim at which the two meet.
      const knee=spur?i:i+27;
      for(;i<end;i++) {
        if(reach(i)>2.24*k) throw Error('longer than the old blades');
        if(i<knee+9 && !spur && reach(i)>r+.15) throw Error('standing obstruction');
        if(i>=knee && height(i)>.25) throw Error('root above ankle');
        if(c.getZ(i)>.25) frost++;
      }
    }
    expect(Math.max(...tips)-Math.min(...tips)).toBeGreaterThan(.4*k);
    expect(frost).toBeGreaterThan(0);
    g.dispose();
  }
});

it('does not swell as the cemetery elder leaves its collision sleeve',()=>{
  const tree=winterTree({x:0,y:0,z:0},new Texture());
  const rings=profile(tree.mesh.geometry,36,33).filter(({y})=>y>=2&&y<=4.6);
  expect(rings.length).toBeGreaterThan(3);
  for(let i=1;i<rings.length;i++)expect(rings[i].r).toBeLessThanOrEqual(rings[i-1].r+.001);
});

it('preserves the snow line without pressing the wood flat at the elder’s take-off clearance',()=>{
  const {mesh}=winterTree({x:0,y:0,z:0},new Texture());
  const {position:p,color:c}=mesh.geometry.attributes,idx=mesh.geometry.index!;
  let snow=0,flatWood=0,reach=0;
  for(let i=0;i<p.count;i++) {
    if(p.getY(i)>.4 && p.getY(i)<8) reach=Math.max(reach,Math.hypot(p.getX(i),p.getZ(i)));
  }
  for(let i=0;i<idx.count;i+=3) {
    const a=idx.getX(i),b=idx.getX(i+1),d=idx.getX(i+2);
    if(Math.abs(p.getY(a)-8.02)>1e-5 || Math.abs(p.getY(b)-8.02)>1e-5 || Math.abs(p.getY(d)-8.02)>1e-5) continue;
    if(Math.min(c.getX(a),c.getX(b),c.getX(d))<.1) flatWood++;
    else snow++;
  }
  expect(reach).toBeLessThanOrEqual(1.32001);
  expect(snow).toBeGreaterThan(0);
  expect(flatWood).toBe(0);
  mesh.geometry.dispose();mesh.material.dispose();
});
