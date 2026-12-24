import { expect, it } from 'vitest';
import type { Decor } from '../../core/contract';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { denWay, pressedGrass } from './denWay';
import { paint } from './paint';
import { WalkingPaths } from './paths';

function stone(id:number,x:number,z:number):Decor {
  return {kind:'rock',tag:'den-way-stone',pos:{x,y:0,z},scale:.8,seed:42,yaw:1,id};
}

it('follows serialized stone groups, ignoring unrelated rocks and single markers',()=>{
  const rocks=[stone(9,4,1),{...stone(6,1,18),tag:'path-edge'},stone(5,0,0),stone(7,1,.2)];
  expect(denWay(rocks.slice(0,2))).toBeUndefined();
  const way=denWay(JSON.parse(JSON.stringify(rocks)))!;
  expect(way.map(p=>p.x)).toEqual([0,1.25,4]);
  expect(way[1].z).toBeCloseTo(.275);
  expect(rocks[3].pos.x).toBe(1);
});

it.each([true,false])('feathers only the pressure channel in metre space (preview: %s)',preview=>{
  const level=makeTestLevel(), widths:number[]=[], points:number[][]=[];
  const c={canvas:{width:512,height:512},scale(){},translate(){},fillRect(){},beginPath(){},
    lineTo(x:number,z:number){points.push([x,z]);},lineWidth:0,strokeStyle:'',globalCompositeOperation:'',
    stroke(){widths.push(this.lineWidth);}};
  const way=denWay([stone(1,30,214),stone(2,36,220)]);
  paint(c as unknown as CanvasRenderingContext2D,{...level,decor:[],solids:[],denWay:way},preview);
  expect(points).toEqual([[30,214],[36,220]]);
  expect([c.globalCompositeOperation,c.strokeStyle]).toEqual(['multiply','#f0f']);
  expect(widths[0]).toBeGreaterThan(1.8);
  expect(widths.at(-1)).toBeLessThan(1);
  expect(widths.every((w,i)=>!i||widths[i-1]>w)).toBe(true);
});

it('does not grow blades on existing roads',()=>{
  const ground=new Heightfield(terrainFromFn(-4,-4,1,22,10,()=>0));
  const a=stone(1,0,0).pos,b=stone(2,12,0).pos;
  const paths=new WalkingPaths([{id:'road',surface:'earth',width:4,points:[a,b]}]);
  const g=pressedGrass(a,b,ground,paths);
  expect(g.attributes.position.count).toBe(0);
  g.dispose();
});

it('keeps the centre blades below the green margins on sloping land',()=>{
  const ground=new Heightfield(terrainFromFn(-4,-4,1,22,10,(x,z)=>.14*x+.03*z));
  const g=pressedGrass(stone(1,0,0).pos,stone(2,12,0).pos,ground,new WalkingPaths());
  const p=g.attributes.position, centre:number[]=[], edge:number[]=[];
  for(let i=0;i<p.count;i+=4) {
    const x=p.getX(i),z=p.getZ(i),y=ground.height(x,z);
    expect(p.getY(i)).toBeCloseTo(y-.015);
    const h=p.getY(i+3)-y;
    expect(g.attributes.normal.getY(i)).toBeGreaterThan(0);
    if(Math.abs(z)<.33) centre.push(h);
    if(Math.abs(z)>1.1) edge.push(h);
  }
  expect(centre.length).toBeGreaterThan(0);
  expect(edge.length).toBeGreaterThan(0);
  expect(Math.max(...centre)).toBeLessThan(.06);
  expect(Math.min(...edge)).toBeGreaterThan(.06);
  g.dispose();
});
