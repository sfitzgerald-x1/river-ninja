import { expect, it } from 'vitest';
import * as T from 'three';
import type { Level } from '../../core/contract';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { WalkingPaths } from './paths';
import { canopy, gateWood, plantBanks, snowSeams, windowBank, type Copse } from './hillsideWood';
import { hillsideCull, hillsideEnd, mountainside, woodsMode } from './mountainside';

it('loads the light slopes on touch, preserving the meter and off switches',()=>{
  expect(woodsMode('',true)).toBe('light');
  expect(woodsMode('',false)).toBe('full');
  expect(woodsMode('?woods=1',true)).toBe('full');
  expect(woodsMode('?woods=0',false)).toBe('off');
});

it('keeps rooted, individually shaded cherry trees in one light draw per bank',()=>{
  const terrain=new Heightfield(terrainFromFn(-110,-100,2,111,21,(x,z)=>
    z< -98||z> -62?0:Math.max(0,Math.abs(x)-68)*2));
  const level={paths:[{id:'sakura-maze'}],spawns:{enemies:[]},solids:[],zones:[],forts:[],decor:[]} as unknown as Level;
  const paths=new WalkingPaths();
  const light=mountainside(level,terrain,paths,true),full=mountainside(level,terrain,paths);
  expect(light).toHaveLength(2);
  const camera=new T.PerspectiveCamera(70,1,.1,500);
  for(const bank of light) {
    const g=bank.geometry;
    // An empty bank must not be submitted. Turning back restores every
    // matching strip, including after the first render of a second bank.
    expect(bank.selectWindow).toBeDefined();
    camera.position.set(0,45,-80);
    const sign=Math.sign(g.attributes.position.getX(0));
    camera.lookAt(-80*sign,45,-80);camera.updateMatrixWorld();
    expect(bank.selectWindow!(camera)).toBe(false);
    expect(g.drawRange.count).toBe(0);
    camera.lookAt(80*sign,45,-80);camera.updateMatrixWorld();
    expect(bank.selectWindow!(camera)).toBe(true);
    expect(g.drawRange.count).toBeGreaterThan(0);
    const {position,color,fanWash}=g.attributes;
    let roots=0,rose=0,shade=0;
    for(let i=0;i<position.count;i++) {
      if(fanWash.getX(i)===1&&position.getY(i)<terrain.height(position.getX(i),position.getZ(i)))roots++;
      if(fanWash.getX(i)>3&&color.getX(i)>.58&&color.getZ(i)>.22) {
        if(fanWash.getX(i)>155)rose++;
        if(fanWash.getX(i)<85)shade++;
      }
    }
    expect(Math.min(roots,rose,shade)).toBeGreaterThan(0);
    expect(g.index!.array.every(i=>i<position.count)).toBe(true);
  }
  const faces=(bank:typeof light)=>bank.reduce((n,m)=>n+m.geometry.index!.count/3,0);
  expect(faces(light)).toBeLessThan(faces(full));
  for(const bank of [full,light]) {
    for(const m of bank)m.geometry.dispose();
    bank[0].material.dispose();
  }
});

it.each([false,true])('shares the three collar edges with the Watch forks, including both overhangs (light %s)',light=>{
  const terrain=new Heightfield(terrainFromFn(120,490,1,26,40,x=>63+2*(x-130)));
  const level={paths:[{id:'sakura-maze'}],spawns:{enemies:[]},solids:[],zones:[],forts:[],decor:[]} as unknown as Level;
  const slopes=mountainside(level,terrain,new WalkingPaths(),light);
  let forks=0,hanging=0;
  for(const {geometry:g} of slopes) {
    const {position:p,fanWash}=g.attributes,index=g.index!;
    // A trunk and its sprig leader now form one indexed strip of nine
    // triangular rings. Draw windows may reorder the faces, not the vertices.
    const edges=new Set<number>();
    for(let i=0;i<index.count;i+=3)for(let j=0;j<3;j++) {
      const a=index.getX(i+j),b=index.getX(i+(j+1)%3);
      if(fanWash.getX(a)===1)edges.add(a*p.count+b);
    }
    const segment=(i:number)=>edges.has(i*p.count+i+3);
    for(let i=0;i+26<p.count;i++) {
      if(!segment(i)||segment(i-3))continue;
      let end=i;
      while(segment(end))end+=3;
      if(end-i!==24)continue;
      for(let j=0;j<3;j++) {
        const a=i+6+j,b=i+6+(j+1)%3;
        expect(edges.has(a*p.count+b)&&edges.has(b*p.count+a)).toBe(true);
      }
      forks++;
      // The overhanging leaders grow west instead of up. Follow the
      // full leader, not the first segment which can lean either way.
      if(p.getX(i+6)-p.getX(end)>Math.abs(p.getY(end)-p.getY(i+6)))hanging++;
      i+=26;
    }
    g.dispose();
  }
  slopes[0].material.dispose();
  expect(forks).toBeGreaterThan(2);
  expect(hanging).toBe(2);
});

it('scatters snow trees among maples over 30 m at the pass',()=>{
  const maple=canopy(500,0),snow=canopy(560,1);
  expect(snow).not.toEqual(maple);
  expect(canopy(510,0)).toBe(maple);
  expect(canopy(525,.2)).toBe(snow);
  expect(canopy(525,.8)).toBe(maple);
  expect(canopy(541,1)).toBe(snow);
});

it('blends the spring growth across the pond exit without planting the bamboo approach',()=>{
  expect(canopy(-12,.3)).toBe(canopy(0,0));
  expect(canopy(-12,.7)).toBe(canopy(-40,1));
  expect(canopy(-12,.3)).not.toBe(canopy(-12,.7));
  const bare={height:()=>43,slopeDeg:()=>60} as unknown as Heightfield;
  const level={spawns:{enemies:[]}} as unknown as Level;
  const trees:Copse[]=[];
  plantBanks(level,bare,(_x,_y,z)=>z>-60,t=>trees.push(t));
  expect(trees.every(t=>t.z>-200&&(t.x< -58||t.x>67))).toBe(true);
  expect(trees.some(t=>t.ink>=0xd00000)).toBe(true);
  expect(trees.some(t=>t.ink<0xd00000)).toBe(true);
});

it('keeps raised spring roots outside the pond and mixes blossom with green shoots',()=>{
  const bank={height:()=>43,slopeDeg:()=>60} as unknown as Heightfield;
  const trees:Copse[]=[];
  plantBanks({spawns:{enemies:[]}} as unknown as Level,bank,(_x,_y,z)=>z>59,t=>trees.push(t),true);
  expect(trees.every(t=>t.height>0&&Math.abs(t.x)>19)).toBe(true);
  const share=(stand:Copse[])=>stand.filter(t=>t.ink>=0xd00000).length/stand.length;
  const peak=share(trees.filter(t=>t.z<4));
  expect(peak).toBeGreaterThan(.6);
  expect(peak).toBeLessThan(.8);
  expect(share(trees.filter(t=>t.z>4))).toBeLessThan(peak);
  expect(trees.some(t=>t.sapling&&t.ink<0xd00000)).toBe(true);
});

it('links the two gate hills without planting the maze, moat floor or protected openings',()=>{
  const slope={height:(x:number)=>x>110?9:27,slopeDeg:(x:number)=>x< -95?20:66} as unknown as Heightfield;
  const trees:Copse[]=[];
  gateWood(slope,(_x,_y,z)=>z< -215,t=>trees.push(t));
  expect(trees.every(t=>t.x>=-95&&t.x<=110&&t.z>=-215&&t.y===27)).toBe(true);
  for(const side of [-1,1]) {
    const hill=trees.filter(t=>side*t.x>50);
    const bloom=hill.filter(t=>t.ink>=0xd00000).length/hill.length;
    expect(bloom).toBeGreaterThan(.55);
    expect(bloom).toBeLessThan(.85);
  }
  const cliff=trees.filter(t=>t.x>=-47&&t.x<71);
  expect(cliff.length).toBeGreaterThan(0);
  expect(cliff.every(t=>t.z< -171&&t.z> -185&&t.height<4&&t.ink<0xd00000)).toBe(true);
});

it('keeps the ford and its bamboo floor clear below the summer woods',()=>{
  const trees:Copse[]=[];
  const level={spawns:{enemies:[]}} as unknown as Level;
  const banks={height:(x:number)=>x<0?52:32,slopeDeg:()=>60} as unknown as Heightfield;
  plantBanks(level,banks,(_x,_y,z)=>z<60||z>138,t=>trees.push(t));
  expect(trees.length).toBeGreaterThan(40);
  expect(trees.every(t=>t.x< -65&&t.ink<0x800000&&!t.snowy)).toBe(true);
  expect(canopy(245,.1)).not.toBe(canopy(245,.9));
  expect(canopy(245,.9)).toBe(canopy(70,0));
});

it('staggers summer canopy and understory on both walls, leaving the low benches alone',()=>{
  const terrain={height:(x:number)=>Math.abs(x)>76?52:32,slopeDeg:()=>60} as unknown as Heightfield;
  const level={spawns:{enemies:[]}} as unknown as Level;
  const trees:Copse[]=[];
  plantBanks(level,terrain,(_x,_y,z)=>z<60||z>229,t=>trees.push(t),true);
  expect(trees.every(t=>t.y>32&&t.ink<0x800000&&!t.snowy)).toBe(true);
  for(const side of [-1,1]) {
    const stand=trees.filter(t=>t.x*side>0);
    expect(stand.some(t=>t.sapling)).toBe(true);
    expect(stand.some(t=>t.pine)).toBe(true);
    expect(stand.some(t=>!t.pine&&t.height>9)).toBe(true);
  }
});

function plant(angle:number,fullCrowns=false) {
  const high={height:()=>83,slopeDeg:()=>angle} as unknown as Heightfield;
  const level={spawns:{enemies:[{pos:{x:130,z:480},patrol:[{x:130,z:430}]}]},
    checkpoints:[{shrine:true,pos:{x:130,z:460}}]} as unknown as Level;
  const out:Copse[]=[];
  plantBanks(level,high,(_x,_y,z)=>z<423||z>510,t=>out.push(t),fullCrowns);
  return out;
}

it('plants the watch slope, never the road, sheer wall, archers, patrol or shrine',()=>{
  for(const angle of [0,45,80,89])expect(plant(angle)).toHaveLength(0);
  const wood=plant(60);
  expect(wood.length).toBeGreaterThan(80);
  expect(wood.some(t=>t.pine)).toBe(true);
  expect(wood.some(t=>!t.pine)).toBe(true);
  expect(wood.every(t=>t.z>=423&&t.z<=510&&[430,460,480].every(z=>Math.hypot(t.x-130,t.z-z)>=12))).toBe(true);
  expect(plant(60)).toEqual(wood);
});

it('gives each watch crown its own root clear of the guard, shrine and patrol',()=>{
  const trees=plant(69,true).filter(t=>t.x>110);
  expect(trees.length).toBeGreaterThan(20);
  expect(trees.some(t=>t.pine)).toBe(true);
  expect(trees.some(t=>!t.pine)).toBe(true);
  for(const [i,t] of trees.entries()) {
    expect(t.height).toBeGreaterThan(0);
    expect([430,460,480].every(z=>Math.hypot(t.x-130,t.z-z)>=12)).toBe(true);
    const spacing=t.sapling?.49:.64;
    expect(trees.slice(0,i).every(p=>Math.hypot(t.x-p.x,t.y-p.y,t.z-p.z)>spacing*(t.w+p.w))).toBe(true);
  }
  expect(trees.some(t=>t.sapling&&t.height<5)).toBe(true);
  expect(plant(42,true)).toHaveLength(0);
  expect(plant(80,true)).toHaveLength(0);
});

it('keeps the winter seams on high rock and the gallery clear under the pines',()=>{
  const terrain={height:(x:number,z:number)=>z>700?x>0?87:104:81,slopeDeg:()=>82} as unknown as Heightfield;
  const trees:T.Vector3[]=[];
  snowSeams(terrain,x=>x<0,(x,y,z)=>trees.push(new T.Vector3(x,y,z)));
  expect(trees.some(p=>p.x<60&&p.z>702)).toBe(true);
  expect(trees.some(p=>p.x>90&&p.z<530)).toBe(true);
  expect(trees.every(p=>p.x>=0&&(p.z>540||p.x<=100||p.x>=116||p.y>=86))).toBe(true);
  snowSeams(terrain,()=>true,()=>{throw Error('planted in a keep-out');});
});

it.each([false,true])('only cuts fully faded reaches, even across strip boundaries (cross-cliff %s)',across=>{
  const g=new T.BufferGeometry(),mesh=new T.Mesh(g,new T.MeshBasicMaterial());
  g.setAttribute('position',new T.Float32BufferAttribute([
    -1,-1,-400,1,-1,-400,0,1,-400, -1,-1,-150,1,-1,-137,0,1,-137,
  ],3));g.setIndex([0,1,2,3,4,5]);
  if(across)g.rotateY(Math.PI/2);
  windowBank(mesh,hillsideCull,across);
  const camera=new T.PerspectiveCamera(60,1,.1,500);
  if(across)camera.rotateY(Math.PI/2);
  const draw=(z:number)=>{
    if(across)camera.position.x=z;else camera.position.z=z;
    camera.updateMatrixWorld();
    mesh.onBeforeRender({} as T.WebGLRenderer,new T.Scene(),camera,g,mesh.material,new T.Group());
    return Array.from(g.index!.array.slice(g.drawRange.start,g.drawRange.start+g.drawRange.count));
  };
  expect(hillsideCull).toBeGreaterThan(hillsideEnd);
  expect(draw(0)).toEqual([3,4,5]);
  expect(draw(-300)).toEqual([0,1,2]);
  expect(draw(50)).toEqual([]);
  expect(draw(0)).toEqual([3,4,5]);
});
