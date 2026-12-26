import * as T from 'three';
import { expect, it } from 'vitest';
import type { River, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { cobbleBridges } from './cobbleBridge';

// Two independent crossings at different heights and lengths, with no journey build record.
function span(group:number,n:number,x:number,water:number) {
  const parts:Solid[]=[];
  const add=(tag:string,l:number,r:number,z:number,end:number,y:number,h:number)=>parts.push({
    id:1000*group+parts.length,group,tag,material:'stone',box:box3(x+l,water+y,z,x+r,water+h,end),
  });
  const half=n*.2;
  for(let i=0;i<n;i++) {
    const z=i*.4-half, top=1+.08*n/Math.PI*Math.sin((i+.5)/n*Math.PI);
    const s=(z+.2)/(half*.7), bottom=Math.abs(s)<1?(1-s*s)*(.08*n/Math.PI+.4):-.9;
    add('pond-slab',-1.5,1.5,z,z+.4,bottom,top);
    for(const l of [-1.85,1.5]) add('pond-parapet',l,l+.35,z,z+.4,bottom,top+.55);
  }
  for(const z of [-half,half-.5]) for(const l of [-2,1.5]) add('pond-post',l,l+.5,z,z+.5,-.9,1.9);
  const river:River={points:[{x:x-3,y:0},{x:x+3,y:0}],widths:[12,12],flow:0,surfaceY:[water,water]};
  return {parts,river,x,water};
}

it('follows both vaults and both slopes within 15 cm without walling off the water',()=>{
  const samples=[span(73,40,-30,20),span(81,28,44,6)];
  const solids=samples.flatMap(s=>s.parts).reverse();
  const {parts,spans}=cobbleBridges(solids,samples.map(s=>s.river));
  expect(parts).toEqual(new Set(solids));
  expect(spans).toHaveLength(2);
  for(const {anchor,draw} of spans) {
    const sample=samples.find(s=>s.parts.includes(anchor))!;
    const {x,water}=sample;
    const g=draw(), mesh=new T.Mesh(g,new T.MeshBasicMaterial());
    expect(g.attributes.color.count).toBe(g.attributes.position.count);
    expect(g.index!.count/3).toBeLessThan(18000);
    const again=draw();
    for(const name of ['position','color']) {
      const copy=again.attributes[name].array;
      expect(g.attributes[name].array.every((v,i)=>Number.isFinite(v) && v===copy[i])).toBe(true);
    }
    again.dispose();
    const ray=new T.Raycaster(), up=new T.Vector3(0,1,0), down=new T.Vector3(0,-1,0);
    let error=0;
    for(const {box:{min:a,max:b}} of sample.parts.filter(s=>s.tag==='pond-slab')) {
      for(const t of [.002,.5,.998]) for(const dx of [-1.42,-.49,0,.82,1.42]) {
        const z=a.z+(b.z-a.z)*t;
        ray.set(new T.Vector3(x+dx,b.y+.2,z),down);
        const top=ray.intersectObject(mesh)[0].point.y;
        ray.set(new T.Vector3(x+dx,a.y-.2,z),up);
        const bottom=ray.intersectObject(mesh)[0].point.y;
        error=Math.max(error,Math.abs(top-b.y),Math.abs(bottom-a.y));
      }
    }
    expect(error).toBeLessThan(.15);
    ray.set(new T.Vector3(x-4,water+.8,0),new T.Vector3(1,0,0));
    expect(ray.intersectObject(mesh)).toHaveLength(0);
    for(const dx of [-1,1]) {
      ray.set(new T.Vector3(x+dx*4,water+1.8,0),new T.Vector3(-dx,0,0));
      expect(Math.abs(Math.abs(ray.intersectObject(mesh)[0].point.x-x)-1.85)).toBeLessThan(.15);
    }
    g.dispose(); mesh.material.dispose();
  }
});

it('leaves the old flat span and an incomplete group to the ordinary renderer',()=>{
  const {parts}=span(7,28,0,0);
  for(const list of [parts.slice(1),parts.filter(s=>s.tag==='pond-slab'),parts.slice(0,-1)]) {
    const result=cobbleBridges(list,[]);
    expect(result.spans).toHaveLength(0);
    expect(result.parts.size).toBe(0);
  }
});

// (a brown patch came and went on the corner posts: the bridge's dark core ended in the plane of their faces)
it('draws nothing twice in the plane where the bridge and its corner posts end, and leaves no hole there',()=>{
  for(const sample of [span(73,40,-30,20),span(81,28,44,6)]) {
    const {spans}=cobbleBridges(sample.parts,[sample.river]), g=spans[0].draw();
    const p=g.attributes.position, index=g.index!;
    for(const sign of [-1,1]) {
      const posts=sample.parts.filter(s=>s.tag==='pond-post' && Math.sign(s.box.min.z+.25)===sign).map(s=>s.box);
      const end=sign<0?posts[0].min.z:posts[0].max.z, flat:number[][]=[];
      for(let i=0;i<index.count;i+=3) {
        const v=[0,1,2].map(k=>index.getX(i+k));
        if(v.every(k=>Math.abs(p.getZ(k)-end)<.001)) flat.push(v.flatMap(k=>[p.getX(k),p.getY(k)]));
      }
      const cover=(x:number,y:number)=>flat.filter(([a,b,c,d,e,f])=>{
        const s=(a-x)*(d-y)-(c-x)*(b-y), t=(c-x)*(f-y)-(e-x)*(d-y), u=(e-x)*(b-y)-(a-x)*(f-y);
        return s>0===t>0 && t>0===u>0;
      }).length;
      let twice=0, bare=0;
      for(const {min:a,max:b} of posts) for(let x=a.x+.0113;x<b.x;x+=.02) for(let y=a.y+.0127;y<b.y-.2;y+=.02) {
        const n=cover(x,y);
        if(n>1) twice+=.0004;
        if(!n) bare+=.0004;
      }
      expect([twice.toFixed(3),bare.toFixed(3)],`end ${sign}, m2 drawn twice and not at all`).toEqual(['0.000','0.000']);
      // between the posts the end is still closed
      expect(cover(sample.x+.0113,sample.water+.5)).toBe(1);
    }
    g.dispose();
  }
});
