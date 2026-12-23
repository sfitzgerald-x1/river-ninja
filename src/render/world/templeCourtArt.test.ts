import { expect, it } from 'vitest';
import { Box3, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Texture, Vector3 } from 'three';
import type { BarredGate, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { CourtBars } from './palaceGates';
import { Waymarks } from './waymarks';

const gate:Solid={id:1,tag:'temple-gatehouse',material:'stone',box:box3(-9,67,895,-5,79,900)};
const eave:Solid={id:2,tag:'pagoda',material:'roof',box:box3(23,72,878,39,72.49,892)};
const storey:Solid={id:3,tag:'pagoda',material:'wood',box:box3(25.8,72.49,881,36.2,77,889)};
const step:Solid={id:4,tag:'court-stair',material:'stone',box:box3(-8,67,900,8,68.29,912.3)};

it('restores the court alone, with warm screens and four lamps below the intact roof',()=>{
  const kit=new Waymarks(true), walls=[gate,eave,storey,step], before=structuredClone(walls);
  const draw=(s:Solid)=>{kit.solid(s);return kit.geometry();};
  const old=draw(storey), roof=draw(eave);
  kit.dressTempleCourt(walls);
  const lit=draw(storey), hung=draw(eave), stairs=draw(step);
  const count=(g:typeof old)=>Array.from(g.attributes.color.array).filter((v,i)=>i%4===3 && v===5).length;
  expect(count(old)).toBe(0);
  expect(count(lit)).toBeGreaterThan(0);
  expect(count(stairs)).toBeGreaterThan(0);
  expect(hung.index!.count).toBeGreaterThan(roof.index!.count);
  hung.computeBoundingBox();
  expect(hung.boundingBox!.max.y).toBeCloseTo(eave.box.max.y);
  expect(hung.boundingBox!.min.y).toBeLessThan(eave.box.min.y-1);
  kit.dressTempleCourt([eave,storey]);
  const again=draw(storey);
  expect(again.attributes.position.array).toEqual(old.attributes.position.array);
  expect(walls).toEqual(before);
  for(const g of [old,roof,lit,hung,stairs,again]) g.dispose();
});

it('leaves both openings clear, the flight on its treads and the well open beneath covering eaves',()=>{
  const cover:Box3[]=[], kit=new Waymarks(true,cover);
  const draw=(s:Solid)=>{kit.solid(s);return kit.geometry();};
  kit.dressTempleCourt([gate]);
  const wood=(tag:string,box:Solid['box'])=>({id:25,material:'wood' as const,tag,box});
  const mat=new MeshBasicMaterial({side:DoubleSide});
  const down=new Vector3(0,-1,0),west=new Vector3(-1,0,0);
  for(const [x,z0,z1,head,top] of [[-10.58,851.4,853.94,71.4,72.27],[-11.32,846.4,849,75.765,77.39]]) {
    const door=new Mesh(draw(wood('pagoda-wall',box3(x-.3,head,z0,x,top,z1))),mat);
    for(const z of [z0+.06,(z0+z1)/2,z1-.06]) for(const y of [head-2.8,head-1,head-.05])
      expect(new Raycaster(new Vector3(x+1,y,z),west).intersectObject(door)).toHaveLength(0);
    expect(new Raycaster(new Vector3(x+1,head+.08,z0+.1),west).intersectObject(door).length).toBeGreaterThan(0);
    door.geometry.dispose();
  }
  for(let i=0;i<17;i++) {
    const x=-13-i*.4,y=68+4.765*(i+1)/17;
    kit.solid(wood('pagoda-stair',box3(-19.8,67.4,851.4,x,y,853.94)));
  }
  const flight=new Mesh(kit.geometry(),mat);
  for(let i=0;i<17;i++) {
    const hit=new Raycaster(new Vector3(-13.2-i*.4,75,852.6),down).intersectObject(flight)[0];
    expect(hit.point.y).toBeCloseTo(68+4.765*(i+1)/17,4);
    expect(flight.geometry.attributes.color.array[4*hit.face!.a+3]).toBe(8); // cedar plank, not a stone tread
  }
  for(const [x0,z0,x1,z1] of [[-25.9,842,-7.1,851.4],[-25.9,853.94,-7.1,858],[-25.9,851.4,-19.8,853.94],[-11.62,851.4,-7.1,853.94]])
    kit.solid(wood('pagoda-floor',box3(x0,72.27,z0,x1,72.765,z1)));
  const balcony=new Mesh(kit.geometry(),mat),well=new Vector3(-15.25,74,852.75);
  expect(new Raycaster(well,down).intersectObject(balcony)).toHaveLength(0);
  expect(new Raycaster(new Vector3(-9,74,852.75),down).intersectObject(balcony)[0].point.y).toBeCloseTo(72.765,4);
  const sheltered=()=>cover.some(box=>box.min.y>well.y && box.min.x<=well.x && box.max.x>=well.x && box.min.z<=well.z && box.max.z>=well.z);
  expect(sheltered()).toBe(false);
  draw({...eave,box:box3(-23,77.39,844,-10,77.89,856)}).dispose();
  expect(sheltered()).toBe(true);
  flight.geometry.dispose();balcony.geometry.dispose();mat.dispose();
});

it('continues the deck across the shed edges and keeps posts, sill and trim below the sightline',()=>{
  const kit=new Waymarks(true);
  kit.dressTempleCourt([gate]);
  const floor=72.765, height=.7;
  let previous:number[]|undefined;
  for(const [left,right,tag] of [[-11.32,-7.3,'pagoda-floor'],[-7.3,-7.1,'pagoda-edge']] as const) {
    kit.solid({...storey,tag,box:box3(left,72.272,842,right,floor,858)});
    const g=kit.geometry(),{position:p,color:c}=g.attributes;
    const edge:number[]=[];
    for(let i=0;i<p.count;i++) if(Math.abs(p.getX(i)+7.3)<.001 && Math.abs(p.getY(i)-floor)<.001) {
      expect(c.array[4*i+3]).toBe(8);
      edge.push(p.getZ(i));
    }
    expect(edge.length).toBeGreaterThan(0);
    edge.sort((a,b)=>a-b);
    if(previous) expect(edge).toEqual(previous);
    previous=edge;
    g.dispose();
  }
  for(const box of [box3(-7.3,floor,842,-7.1,floor+height,842.2),box3(-7.3,floor,842.2,-7.1,floor+.3,857.8),
    box3(-7.3,floor+.6,842.2,-7.1,floor+height,857.8),box3(-19.8,72.272,851.25,-13,floor+.9,851.4)]) {
    kit.solid({...storey,tag:'pagoda-rail',box});
    const g=kit.geometry();g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeLessThanOrEqual(floor+(box.min.y<floor ? .9 : height)+.00001);
    expect(g.boundingBox!.min.y).toBeCloseTo(box.min.y,4);
    g.dispose();
  }
});

it('glazes only the court-ice solids and keeps the stone lantern full width',()=>{
  const kit=new Waymarks(true);
  kit.dressTempleCourt([gate]);
  for(const box of [box3(-28.5,67,876,-28,85,897),box3(-31,67,866,-28.5,89.2,866.5)]) {
    kit.solid({...gate,tag:'court-ice',box});
    const g=kit.geometry(), {color,position}=g.attributes, bounds=new Box3();
    for(let i=0;i<position.count;i++) if(color.array[i*4+3]===37) bounds.expandByPoint(new Vector3().fromBufferAttribute(position,i));
    expect(bounds.min.toArray()).toEqual([box.min.x,box.min.y,box.min.z]);
    expect(bounds.max.y).toBeCloseTo(box.max.y,4);
    expect(bounds.max.x).toBe(box.max.x);expect(bounds.max.z).toBe(box.max.z);
    g.dispose();
  }
  kit.solid({...gate,tag:'court-lantern',box:box3(8,67.4,859.5,9,71,860.5)});
  const g=kit.geometry();g.computeBoundingBox();
  expect(g.boundingBox!.max.y).toBe(71);
  expect(g.boundingBox!.min.x).toBeCloseTo(7.91);
  expect(g.boundingBox!.max.x).toBeCloseTo(9.09);
  expect(g.attributes.color.array.filter((v,i)=>i%4===3 && v===37)).toHaveLength(0);
  g.dispose();
});

it('opens the sightline through the three chains without changing the bar or its lift',()=>{
  const court:BarredGate={id:4,look:'portcullis',keepers:true,only:[10,11,12],groups:[1,2,3],
    bar:[box3(-5,68,895.2,5,76.5,895.7)],court:box3(-30,67,840,40,75,895)};
  const before=structuredClone(court), field=new Texture(), bars=new CourtBars([court],field);
  const {anchor,part,fit}=bars.mesh.geometry.attributes;
  let pale=0,chains=0;
  for(let i=0;i<anchor.count;i++) {
    if(anchor.getW(i)===4) {chains++;expect(part.getW(i)).toBe(1);}
    if(fit.getY(i)>8) pale++;
  }
  expect(chains).toBe(3);
  expect(pale).toBe(11);
  expect(court).toEqual(before);
  bars.dispose(); field.dispose();
});
