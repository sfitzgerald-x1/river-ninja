import * as T from 'three';
import {expect,it} from 'vitest';
import type {LevelPath, Solid} from '../../core/contract';
import {makeTestLevel} from '../../core/testLevel';
import {box3} from '../../core/math';
import {Heightfield,terrainFromFn} from '../../core/terrain';
import {buildAscent} from '../../world/ascent/build';
import {campfires} from './campfire';
import {Forms} from './forms';
import {Grove} from './grove';
import {mapleLeaves} from './leaves';
import {trail,WalkingPaths} from './paths';
import {ground} from './ground';

const terrain=terrainFromFn(-18,-10,2,20,23,(x,z)=>x*.17+z*.12);
const p=(x:number,z:number)=>({x,y:x*.17+z*.12,z});
const earth:LevelPath={id:'road',width:4,points:[p(-5,-8),p(-5,4),p(3,12),p(3,16)],surface:'earth',main:true};
const stone:LevelPath={id:'court',width:8,points:[p(3,16),p(3,23)],surface:'stone',main:true};

it('samples the authored bends at half-metre spacing and settles the edging on the same verge',()=>{
  const points=trail(earth), field=new Heightfield(terrain), paths=new WalkingPaths([earth]);
  for(const a of earth.points) expect(points.some(b=>a.x===b.x && a.z===b.z)).toBe(true);
  expect(points.some(b=>b.x< -5.01)).toBe(true);
  for(let i=1;i<points.length;i++) expect(points[i].distanceTo(points[i-1])).toBeLessThanOrEqual(.500001);
  const stones=[];
  for(let i=0;i<48;i++) {
    const stone=paths.edging({kind:'rock',tag:'path-edge',id:i,seed:7919*i,pos:p(-7,-7+i*.23),yaw:0,scale:.6},field);
    if(!stone) continue;
    const {x,y,z}=stone.pos;
    expect(paths.overlaps(x,z,.04)).toBe(false);
    expect(paths.overlaps(x,z,.65)).toBe(true);
    expect(field.height(x,z)).toBe(y);
    stones.push(x);
  }
  expect(stones).toHaveLength(48); // no second random thinning of authored rows
  expect(Math.max(...stones)-Math.min(...stones)).toBeGreaterThan(.3);
});

it('darkens the low bank, not a high shelf or a distant lowland',()=>{
  const data=terrainFromFn(-10,-2,1,21,5,x=>x===2?5:0);
  const m=new T.MeshBasicMaterial();
  const g=ground(data,m,[],[{points:[{x:0,y:-2},{x:0,y:2}],widths:[4,4],surfaceY:[0,0],flow:1}]).geometry;
  const damp=g.attributes.damp;
  expect(damp.count).toBe(g.attributes.position.count);
  expect(damp.getX(8)).toBe(1);
  expect(damp.getX(12)).toBe(0);
  expect(damp.getX(0)).toBe(0);
  expect(damp.getX(5)).toBeGreaterThan(.5);
  g.dispose();m.dispose();
});

it('keeps earth and flagstone independent across bends, unequal widths and overlapping joins',()=>{
  const paths=new WalkingPaths([earth,stone]);
  const map=paths.texture(terrain)!;
  const {width,height}=map.image, data=map.image.data!;
  const read=(x:number,z:number,k=0)=>data[2*(Math.floor((x+18)*width/38)+Math.floor((z+10)*height/44)*width)+k];
  expect(read(-5,0)).toBeGreaterThan(240);
  expect(read(-3.6,0)).toBeGreaterThan(165);
  expect(read(-3.6,0)).toBeLessThan(210);
  expect(read(-2.45,0)).toBe(0);
  expect(read(-1,8)).toBeGreaterThan(240);
  expect(read(-6,5)).toBeGreaterThan(150);
  expect(read(3,16)).toBeGreaterThan(110);
  expect(read(3,16,1)).toBeGreaterThan(110);
  expect(read(6,18)).toBe(0);
  expect(read(6,18,1)).toBeGreaterThan(160);
  const reverse=new WalkingPaths([stone,earth]).texture(terrain)!;
  expect(data.every((v,i)=>v===reverse.image.data![i])).toBe(true);
  expect(paths.overlaps(-2.45,0,.45)).toBe(false);
  expect(paths.overlaps(-2.45,0,.56)).toBe(true);
  map.dispose(); reverse.dispose();
});

it('centres both washes through the palace lintel, without straightening the next turn',()=>{
  const line={...earth,id:'thousand-gates',width:2.6,points:[p(-8,-8),p(-1,-5),p(0,-4),p(0,1),p(0,3),p(5,10),p(5,25)]};
  const flags={...line,surface:'stone' as const,id:'thousand-gates-paving'};
  const gate:Solid={tag:'seal-lintel',material:'wood',id:220,box:box3(-4,10,-2.5,4,11,.99)};
  const map=new WalkingPaths([line,flags],[gate]).texture(terrain)!;
  const {width,height,data}=map.image;
  let outside=0;
  for(let j=0;j<height;j++) {
    const z=(j+.5)*44/height-10;
    let centre=0,mass=0,diff=0;
    for(let i=0;i<width;i++) {
      const k=2*(j*width+i);
      diff+=Math.abs(data![k]-data![k+1]);
      mass+=data![k]; centre+=data![k]*((i+.5)*38/width-18);
    }
    if(z>=-2.5 && z<=.99) {
      expect(diff).toBe(0);
      expect(Math.abs(centre/mass)).toBeLessThan(.06);
    } else if(z>8) outside+=diff;
  }
  expect(outside).toBeGreaterThan(0);
  map.dispose();
});

it('keeps the fallback valley A2-floor stone wash centred on its authored strip',{timeout:60_000},()=>{
  const {paths,terrain,solids,rivers}=buildAscent(1);
  const floors=paths!.filter(p=>p.id==='A2-floor');
  expect(floors).toHaveLength(1);
  const [floor]=floors;
  expect(floor.surface).toBe('stone');
  const map=new WalkingPaths(floors,solids).texture(terrain,solids,rivers);
  expect(map,'fallback paving is baked').toBeDefined();
  try {
    const {width,height,data}=map!.image;
    const dx=(terrain.cols-1)*terrain.cellSize/width;
    const dz=(terrain.rows-1)*terrain.cellSize/height;
    const read=(x:number,z:number)=>{
      const col=Math.floor((x-terrain.originX)/dx), row=Math.floor((z-terrain.originZ)/dz);
      expect(col>=0 && col<width && row>=0 && row<height,'sample on the fallback map').toBe(true);
      return data![2*(row*width+col)+1];
    };
    const segments=floor.points.slice(1).map((b,i)=>{
      const a=floor.points[i], x=b.x-a.x, z=b.z-a.z;
      return {a,x,z,length:Math.hypot(x,z)};
    }).filter(({length})=>length>0);
    const radius=floor.width/2, total=segments.reduce((sum,{length})=>sum+length,0);
    const extent=radius+.35+Math.hypot(dx,dz)/2; // feather and half a texel of rounding
    expect(total).toBeGreaterThan(2*radius);
    let walked=0, sections=0;
    // Sample the strip finer than a texel, omitting just the tapered caps.
    for(const {a,x,z,length} of segments) {
      const steps=Math.ceil(length*2/Math.min(dx,dz));
      for(let i=0;i<steps;i++) {
        const f=(i+.5)/steps, along=walked+f*length;
        if(along<radius || along>total-radius) continue;
        sections++;
        const cx=a.x+x*f, cz=a.z+z*f;
        const ink=(d:number)=>read(cx+d*z/length,cz-d*x/length);
        const at=`at ${cx.toFixed(1)}, ${cz.toFixed(1)}`;
        expect(Math.min(ink(-radius/2),ink(0),ink(radius/2)),`visible paving ${at}`).toBeGreaterThan(100);
        let mass=0,moment=0;
        for(let j=-12;j<=12;j++) {
          const d=j*extent/12, weight=ink(d);
          mass+=weight; moment+=d*weight;
        }
        expect(Math.abs(moment/mass),`centred stone wash ${at}`).toBeLessThan(Math.max(dx,dz));
      }
      walked+=length;
    }
    expect(sections).toBeGreaterThan(0);
    // An isolated stroke has no stone outside the authored path's envelope, including at bends.
    for(let row=0;row<height;row++) for(let col=0;col<width;col++) {
      if(!data![2*(row*width+col)+1]) continue;
      const px=terrain.originX+(col+.5)*dx, pz=terrain.originZ+(row+.5)*dz;
      const near=segments.some(({a,x,z,length})=>{
        const f=Math.max(0,Math.min(1,((px-a.x)*x+(pz-a.z)*z)/(length*length)));
        return Math.hypot(px-a.x-f*x,pz-a.z-f*z)<=extent;
      });
      expect(near,`no stone wash off the strip at ${px.toFixed(1)}, ${pz.toFixed(1)}`).toBe(true);
    }
  } finally {
    map!.dispose();
  }
});

it('keeps the palace floor wash centred through the front doors before turning toward the fight',()=>{
  const approach:LevelPath={...earth,id:'court-approach',leg:2,width:2.6,points:[p(-4,-8),p(-4,2)]};
  const floor={...earth,id:'A2-floor',width:3,points:[p(-4,1),p(-2,11),p(1,21)]};
  const lintel:Solid={tag:'gatehouse-lintel',material:'stone',id:32,box:box3(-6,4,1.6,-2,12,2.5)};
  const map=new WalkingPaths([floor,approach],[lintel]).texture(terrain)!;
  const {width,height,data}=map.image;
  for(const z of [1.5,2,2.5,11]) {
    const row=Math.floor((z+10)*height/44);
    let mass=0,moment=0;
    for(let i=0;i<width;i++) {
      const ink=data![2*(row*width+i)];
      mass+=ink;moment+=ink*((i+.5)*38/width-18);
    }
    expect(moment/mass).toBeCloseTo(z===11?-2:-4,1);
  }
  expect(floor.points[1]).toEqual(p(-2,11));
  map.dispose();
});

it('meets built ends without painting over decks, ignores degenerate input and gives main routes priority',()=>{
  const stairs:LevelPath={...earth,surface:'stairs',points:[p(3,16),p(3,20)]};
  const boards:LevelPath={...earth,surface:'boards',points:[p(3,20),p(3,30)]};
  const empty:LevelPath={...earth,points:[p(5,5),p(5,5)]};
  expect(new WalkingPaths().texture(terrain)).toBeUndefined();
  expect(new WalkingPaths([stairs,boards,empty]).texture(terrain)).toBeUndefined();
  const fine={...earth,points:[...earth.points.slice(0,-1),p(3,15.88),p(3,16)]};
  const mixed=new WalkingPaths([fine,stairs,boards]);
  expect(mixed.overlaps(3,24,0)).toBe(true);
  const main=mixed.texture(terrain)!, side=new WalkingPaths([{...earth,main:false}]).texture(terrain)!;
  const {width}=main.image, data=main.image.data!;
  expect(data.subarray(2*width*27*6).some(v=>v!==0)).toBe(false);
  expect(data.some((v,i)=>v>side.image.data![i]+45)).toBe(true);
  main.dispose();side.dispose();
});

it('runs worn snow a short way under both brook landings, but not under unrelated bridges',()=>{
  const way:LevelPath={...earth,id:'over-brook',surface:'boards',points:[p(0,-8),p(0,8)]};
  for(const group of [9632,9630]) {
    const span:Solid={id:1,tag:'bridge',leg:4,group,material:'wood',box:box3(-1.25,-.2,-4,1.25,0,4)};
    const map=new WalkingPaths([way],[span],{trails:[way.id]}).texture(terrain,[span])!;
    const {data,width}=map.image;
    const at=(z:number)=>data![4*(108+Math.floor((z+10)*6)*width)+2];
    for(const side of [-1,1]) {
      expect(at(4.1*side)).toBeGreaterThan(240);
      expect(at(3.8*side)).toBe(group===9632?255:0);
      expect(at(3.3*side)).toBe(0);
    }
    map.dispose();
  }
});

it('cuts worn trail paint exactly at a partial span without a boards path',()=>{
  const span:Solid={id:1,tag:'bridge-span',material:'wood',box:box3(-3,-.47,-2,3,0,2)};
  const paths=new WalkingPaths([{...earth,points:[p(-8,0),p(8,0)]}],[span]);
  const map=paths.texture(terrain,[span])!, {width,data}=map.image;
  const read=(x:number)=>data![2*(Math.floor((x+18)*6)+60*width)];
  for(const side of [-1,1]) {
    expect(read(side*2.95)).toBe(0);
    expect(read(side*3.05)).toBeGreaterThan(140);
  }
  map.dispose();
});

it('clips the whole bent approach at the deck and the reversed exit at the wider stair',()=>{
  const approach:LevelPath={...earth,points:[p(-8,0),p(0,0),p(0,.6)]};
  const deck:LevelPath={...earth,id:'deck',surface:'boards',points:[p(0,.6),p(0,6)]};
  const stair:LevelPath={...earth,id:'step',surface:'stairs',points:[p(0,6),p(0,7)]};
  const exit:LevelPath={...stone,width:4,points:[p(0,7),p(0,7.6),p(8,7.6)]};
  const solids:Solid[]=[
    {id:1,tag:'bridge',material:'wood',box:box3(-2,-.2,.6,2,.2,6)},
    {id:2,tag:'temple-step',material:'stone',box:box3(-3,-.2,6,3,.38,7)},
  ];
  for(const parts of [[approach,deck,stair,exit],[exit,stair,deck,approach]]) {
    const paths=new WalkingPaths(parts);
    for(const built of [[],solids]) {
      const map=paths.texture(terrain,built)!;
      const {width,data}=map.image;
      const read=(x:number,z:number,k=0)=>data![2*(Math.floor((x+18)*6)+Math.floor((z+10)*6)*width)+k];
      expect(read(0,1.5)).toBe(0); // Was 186 from the penultimate, perpendicular stroke.
      expect(read(0,.46)).toBeGreaterThan(140);
      expect(read(0,7.11,1)).toBeGreaterThan(140);
      expect(read(-3,1.5)).toBeGreaterThan(100); // Do not cut the approach beside the opening.
      expect(read(3.5,6.5,1)).toBeGreaterThan(100);
      for(const {box:{min,max}} of built) {
        for(let j=Math.ceil((min.z+10)*6-.5);j<(max.z+10)*6-.5;j++) {
          const start=2*(j*width+(min.x+18)*6),end=2*(j*width+(max.x+18)*6);
          expect(data!.subarray(start,end).some(v=>v!==0)).toBe(false);
        }
      }
      map.dispose();
    }
  }
});

it('clears even overhanging grass, fern, bush, reeds and cover but keeps the verge',()=>{
  const level=makeTestLevel(); level.solids=[];level.paths=[earth];
  level.zones=[{id:5,kind:'grass',box:box3(-6,0,0,-4,1.2,2)}];
  level.decor=['grass','fern','bush','shrub','reeds','grass'].map((tag,i)=>({
    id:i,kind:tag==='reeds'?'reeds':'grass',tag,pos:{x:i===5?0:-2.8,y:0,z:1},scale:1,yaw:i,seed:i,
  }));
  const grove=new Grove(level);
  grove.update(new T.Vector3(0,1,0));
  const visible=grove.meshes.filter(m=>m.count>0);
  expect(visible.map(m=>m.name)).toEqual(['grass-0-near']);
  expect(visible[0].count).toBe(1);
  for(const m of grove.meshes){m.dispose();m.geometry.dispose();(m.material as T.Material).dispose()}
});

it('sweeps the petal carpet but keeps airborne leaves and off-path seed positions',()=>{
  const level=makeTestLevel();level.terrain=terrain;
  level.decor=[{kind:'blossom',seed:77,id:7,scale:2,pos:p(-5,0),yaw:0}];
  const paths=new WalkingPaths([earth]);
  const view=(mask:WalkingPaths)=>{
    const {mesh,update}=mapleLeaves(level,mask); update(new T.Vector3(0,1,0),0);
    const result=[];
    for(let i=0;i<mesh.count;i++) {
      const m=new T.Matrix4();mesh.getMatrixAt(i,m);
      const e=m.elements;
      result.push({air:e[1]>0,x:e[12],z:e[14],radius:e[0]});
    }
    mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();return result;
  };
  const before=view(new WalkingPaths()),after=view(paths);
  expect(after.filter(a=>a.air)).toHaveLength(180);
  expect(after.length).toBeLessThan(before.length);
  expect(after).toEqual(before.filter(a=>a.air || !paths.overlaps(a.x,a.z,a.radius)));
});

it('seats rounded edging stones in sloping ground, with a buried foot and raised crown',()=>{
  const ground=new Heightfield(terrain),forms=new Forms();
  for(let i=0;i<20;i++) forms.decor({kind:'rock',id:i,seed:i,pos:p(0,i),scale:.6,tag:'path-edge',yaw:i},ground);
  const g=forms.geometry(),pos=g.attributes.position;
  expect(pos.count).toBe(20*34);
  const peaks=[];
  for(let i=0;i<20;i++) {
    const offsets=[];
    for(let j=i*34;j<(i+1)*34;j++) offsets.push(pos.getY(j)-ground.height(pos.getX(j),pos.getZ(j)));
    expect(Math.min(...offsets)).toBeLessThan(0);
    expect(Math.max(...offsets)).toBeGreaterThan(.27);
    expect(Math.max(...offsets)).toBeLessThan(.4);
    peaks.push(Math.max(...offsets).toFixed(3));
  }
  expect(new Set(peaks).size).toBeGreaterThan(8);
  g.dispose();
});

it('preserves the full diameter and buries the base across a sharp fold',()=>{
  const field=new Heightfield(terrainFromFn(-2,-2,1,5,5,x=>-.9*Math.abs(x)));
  for(const scale of [.32,.55,.7]) {
    const f=new Forms();
    f.decor({kind:'rock',tag:'path-edge',id:1,pos:{x:0,y:0,z:0},scale,yaw:.47,seed:432},field);
    const g=f.geometry(),a=g.attributes.position;
    let radius=0,hi=-Infinity,lo=Infinity;
    for(let i=0;i<a.count;i++) {
      const x=a.getX(i),z=a.getZ(i),h=a.getY(i)-field.height(x,z);
      radius=Math.max(radius,Math.hypot(x,z));hi=Math.max(hi,h);lo=Math.min(lo,h);
    }
    expect(radius*2).toBeCloseTo(scale,5);
    expect(hi).toBeGreaterThan(.149);expect(hi).toBeLessThan(.4);expect(lo).toBeLessThan(-.05);
    g.dispose();
  }
});

it('raises only the great sakura smoke above the canopy at 90 m',()=>{
  const field=new T.Texture();
  const fire={kind:'campfire' as const,id:1,seed:3,pos:p(0,0),scale:1,yaw:0};
  const {mesh,update}=campfires([fire,{...fire,id:2,tag:'brazier'},
    {...fire,id:3,pos:p(19,0)},{...fire,kind:'blossom',id:4,pos:p(-4,0),scale:2}],field)!;
  update(new T.Vector3(0,1,-90),0);
  expect(mesh.count).toBe(3);
  expect(mesh.instanceMatrix.getComponent(0,5)).toBeGreaterThan(20);
  expect(mesh.instanceMatrix.getComponent(1,5)).toBeCloseTo(4.2);
  expect(mesh.instanceMatrix.getComponent(2,5)).toBeCloseTo(10.7);
  update(new T.Vector3(0,1,-155),1);
  expect(mesh.count).toBe(1);
  expect(mesh.instanceMatrix.getComponent(0,5)).toBeGreaterThan(20);
  update(new T.Vector3(0,1,-196),2);
  expect(mesh.visible).toBe(false);
  field.dispose();mesh.dispose();mesh.material.dispose();mesh.geometry.dispose();
});

// Every small plant asks `overlaps` once while the level loads. It looks only in the plant's own 8 m square of strokes:
// the answer must be the whole list's, and the work must not be plants x strokes again.
it('asks only the strokes near a plant, and answers as if it had asked them all',()=>{
  const level=buildAscent(1),paths=new WalkingPaths(level.paths,level.solids);
  type S={minX:number;maxX:number;minZ:number;maxZ:number;inset(x:number,z:number):number};
  const own=paths as unknown as {strokes:S[];near(x:number,z:number,pad:number):readonly S[]};
  const all=(x:number,z:number,pad:number)=>paths.overlaps(x,z,pad,own.strokes as never);
  let yes=0,asked=0,n=0;
  const same=(x:number,z:number,pad:number)=>{
    const want=all(x,z,pad); if(paths.overlaps(x,z,pad)!==want) throw new Error(`${x}, ${z}, pad ${pad}: ${!want}, the whole list says ${want}`);
    if(want) yes++; if(pad<=4) {asked+=own.near(x,z,pad).length;n++;}
  };
  for(const s of own.strokes) for(const pad of [0,.32,1.5,2.7,4,4.01,12]) {
    const x=(s.minX+s.maxX)/2,z=(s.minZ+s.maxZ)/2;
    // on the grown box's own edges and corners, and either side of them
    for(const e of [-1e-6,0,1e-6,.4]) {
      same(s.minX-pad-e,z,pad); same(s.maxX+pad+e,z,pad); same(x,s.minZ-pad-e,pad); same(x,s.maxZ+pad+e,pad);
      same(s.minX-pad-e,s.minZ-pad-e,pad); same(s.maxX+pad+e,s.maxZ+pad+e,pad);
    }
    // on the squares' own seams beside the stroke
    for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) same((Math.round(x/8)+i)*8,(Math.round(z/8)+j)*8,pad);
  }
  for(const x of [NaN,Infinity,-1e6,1e6]) for(const pad of [0,1,9]) same(x,0,pad);
  expect(yes).toBeGreaterThan(1000);
  // beside the paths themselves, the busiest squares there are
  expect(asked/n).toBeLessThan(own.strokes.length/6);
});
