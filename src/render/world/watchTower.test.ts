import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { WATCH_V2, watchV2Pieces, watchV2Walk } from '../../world/journey/watchV2';
import { watchCliff, watchTower } from './watchTower';

const solids:Solid[]=watchV2Pieces().map((p,i)=>({...p,id:WATCH_V2.firstId-i,group:WATCH_V2.group}));
const tower=watchTower(solids)!;
const {near,far}=tower.mesh(new T.MeshBasicMaterial());

// The real cylinder, not its enclosing square or the motor's hidden boxes.
function onBuilding(x:number,y:number,z:number) {
  return solids.some(({box:{min,max},shape,tag})=>{
    if(tag==='watch-footing'||tag==='watch-cliff'||y>max.y+.15||y<min.y-.15||x<min.x-.15||x>max.x+.15||z<min.z-.15||z>max.z+.15) return false;
    const dy=Math.max(0,min.y-y,y-max.y);
    if(shape==='cylinder') {
      const dr=Math.max(0,Math.hypot(x-(min.x+max.x)/2,z-(min.z+max.z)/2)-(max.x-min.x)/2);
      return dy*dy+dr*dr<=.15**2;
    }
    const dx=Math.max(0,min.x-x,x-max.x),dz=Math.max(0,min.z-z,z-max.z);
    return dx*dx+dy*dy+dz*dz<=.15**2;
  });
}

describe('the Watch below the falls',()=>{
  it('only replaces its own solids and separates the waterfall cliff from the tower',()=>{
    expect(watchTower(solids.filter(p=>p.tag!=='watch-shaft'))).toBeUndefined();
    const foreign={...solids[0],group:99};
    expect(watchTower([...solids,foreign])!.handled.has(foreign)).toBe(false);
    expect(solids.filter(s=>s.tag==='watch-bay')).toHaveLength(6);
    expect(solids.filter(s=>s.tag==='watch-footing').every(s=>tower.handled.has(s))).toBe(true);
    const cliffs=solids.filter(s=>s.tag==='watch-cliff');
    expect(cliffs).toHaveLength(1);
    expect(tower.handled.has(cliffs[0])).toBe(true);
    expect(tower.cliffs).toEqual(cliffs);
    expect(solids.filter(s=>s.tag==='watch-well').some(s=>tower.handled.has(s))).toBe(false);
  });

  it('closes the gap with fractured terrain within 15 cm on both sides and across the crest',()=>{
    const [solid]=tower.cliffs,{min,max}=solid.box;
    const wash=new T.MeshBasicMaterial(),cliff=watchCliff(solid,wash);
    expect(cliff.geometry.index!.count/3).toBeLessThan(3000);
    const {position:p,paintMix}=cliff.geometry.attributes;
    let maxGap=0;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      const gap=Math.hypot(Math.max(min.x-x,0,x-max.x),Math.max(min.y-y,0,y-max.y),Math.max(min.z-z,0,z-max.z));
      maxGap=Math.max(maxGap,gap,Math.min(x-min.x,max.x-x,y-min.y,max.y-y,z-min.z,max.z-z));
      if(paintMix.getZ(i)!==1) throw Error('Missing terrain rock paint');
    }
    expect(maxGap).toBeLessThan(.15);
    const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(),0,.3);
    const sample=()=>ray.intersectObject(cliff)[0].distance-.15;
    const crest:number[]=[];
    for(let x=min.x+.25;x<max.x;x+=.75) {
      for(const y of [min.y+.3,53,62,77,86,max.y-.2]) {
        ray.ray.origin.set(x,y,min.z-.15);ray.ray.direction.set(0,0,1);
        const front=sample();
        expect(front).toBeGreaterThan(0); // rock stays behind the lip
        expect(front).toBeLessThan(.15);
        ray.ray.origin.set(x,y,max.z+.15);ray.ray.direction.set(0,0,-1);
        expect(Math.abs(sample())).toBeLessThan(.15);
      }
      ray.ray.origin.set(x,max.y+.15,(min.z+max.z)/2);ray.ray.direction.set(0,-1,0);
      crest.push(sample());
    }
    expect(Math.max(...crest.map(Math.abs))).toBeLessThan(.15);
    expect(Math.max(...crest)-Math.min(...crest)).toBeGreaterThan(.07);
    cliff.geometry.dispose();wash.dispose();
  });

  it('owns the whole collapse and follows the exposed course to its one boost sill',()=>{
    const broken=solids.filter(s=>s.tag?.startsWith('watch-break'));
    expect(broken.length).toBeGreaterThan(0);
    expect(broken.every(s=>tower.handled.has(s))).toBe(true);
    const sill=broken.find(s=>s.tag==='watch-break-sill')!.box;
    const {x,z,broken:{walk:{line}}}=WATCH_V2;
    const steps=watchV2Walk().steps;
    const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0),0,.42);
    for(const mesh of [near,far]) {
      // Each collision sample has a slab underfoot and a worn edge. A
      // chipped corner can dip below the slab but must stay within 15 cm.
      for(const {x:u,y,z:v} of steps) {
        const angle=Math.atan2(x-u,v-z)-.037;
        for(const r of [line,line+.28]) {
          ray.ray.origin.set(x-r*Math.sin(angle),y+.25,z+r*Math.cos(angle));
          const hit=ray.intersectObject(mesh)[0];
          expect(Math.abs(hit?.point.y-y)).toBeLessThan(r===line?.05:.15);
        }
      }
      // Between the sample centres there are no visible risers. Check
      // the sloping tops against the actual upper envelope of all discs.
      const {a0,a1,disc}=WATCH_V2.broken.walk;
      for(let i=0;i<=200;i++) {
        const angle=(a0+(a1-a0)*i/200)*Math.PI/180;
        const X=x-line*Math.sin(angle),Z=z+line*Math.cos(angle);
        const height=Math.max(...steps.filter(s=>Math.hypot(s.x-X,s.z-Z)<=disc).map(s=>s.y));
        ray.ray.origin.set(X,height+.21,Z);
        const hits=ray.intersectObject(mesh);
        const top=hits[0]?.point.y;
        expect(Math.abs(top-height)).toBeLessThan(.15);
        // Adjacent triangles share an edge; no second layer under them.
        expect(hits.some(hit=>top-hit.point.y>1e-5 && top-hit.point.y<.03)).toBe(false);
      }
      ray.ray.origin.set((sill.min.x+sill.max.x)/2,sill.max.y+.25,(sill.min.z+sill.max.z)/2);
      expect(ray.intersectObject(mesh)[0]?.point.y).toBeCloseTo(sill.max.y,3);
    }
  });

  it('keeps both silhouettes within 15 cm and one indexed draw per distance',()=>{
    for(const mesh of [near,far]) {
      const g=mesh.geometry,p=g.attributes.position;
      expect(g.groups).toHaveLength(0);
      expect(g.attributes.color.itemSize).toBe(4);
      expect(g.attributes.color.count).toBe(p.count);
      expect(g.index!.count/3).toBeLessThan(mesh===near?37000:6500);
      expect(g.index!.array.every(i=>i<p.count)).toBe(true);
      for(let i=0;i<p.count;i++) {
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
        if(!onBuilding(x,y,z)) throw new Error(`${mesh.name}: stray point ${x}, ${y}, ${z}`);
      }
    }
    expect(far.visible).toBe(false);
    expect(far.castShadow).toBe(false);
  });

  it('leaves the landing entrance clear through the gallery railing at both distances',()=>{
    const gallery=solids.find(s=>s.tag==='watch-gallery')!.box;
    const landing=solids.filter(s=>s.tag==='watch-landing').sort((a,b)=>b.box.max.y-a.box.max.y)[0].box;
    const center=(b:typeof gallery)=>new T.Vector3((b.min.x+b.max.x)/2,gallery.max.y+.5,(b.min.z+b.max.z)/2);
    const inward=center(gallery).sub(center(landing)).normalize();
    const edge=center(gallery).addScaledVector(inward,-(gallery.max.x-gallery.min.x)/2);
    for(const mesh of [near,far]) for(const offset of [-.8,0,.8]) {
      const from=edge.clone().addScaledVector(inward,-.6).add(new T.Vector3(-inward.z*offset,0,inward.x*offset));
      expect(new T.Raycaster(from,inward,0,1.5).intersectObject(mesh)).toHaveLength(0);
    }
  });

  it('runs an unbroken timber underside from step to step on the suspended flights',()=>{
    const steps=solids.filter(s=>s.tag==='watch-stair' && s.box.max.y-s.box.min.y<1);
    const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,1,0),0,.33);
    const foot=({box:{min,max}}:Solid)=>new T.Vector3((min.x+max.x)/2,min.y,(min.z+max.z)/2);
    let spans=0;
    for(let i=1;i<steps.length;i++) {
      const a=foot(steps[i-1]),d=foot(steps[i]);
      if(a.distanceTo(d)>2) continue; // break for a landing
      ray.ray.origin.lerpVectors(a,d,.5);
      ray.ray.origin.y-=.22;
      for(const mesh of [near,far]) expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
      spans++;
    }
    expect(spans).toBeGreaterThan(50);
  });

  it('puts the walking surface underfoot at every exposed step, landing, bay and roof ring',()=>{
    const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0),0,.29);
    for(const {box:{min,max},tag} of solids) {
      if(!['watch-stair','watch-landing','watch-bay','watch-band','watch-ledge','watch-roof'].includes(tag!)) continue;
      const x=(min.x+max.x)/2,z=(min.z+max.z)/2;
      // Sample the exposed course. Several upper rings are narrower
      // than 45 cm; a fixed inset can land inside the next cylinder.
      const inner=tag==='watch-roof'?Math.max(x,...solids.filter(q=>q.tag===tag && q.box.max.y>max.y).map(q=>q.box.max.x)):x;
      ray.ray.origin.set(tag==='watch-roof'?(max.x+inner)/2:x,max.y+.15,z);
      // Adjacent round steps overlap; there must be a tread at this exact
      // height even when the one above it covers the centre of the disc.
      const hits=ray.intersectObject(near);
      if(!hits.some(h=>Math.abs(h.point.y-max.y)<.1)) throw new Error(`${tag}: missing top at ${x}, ${max.y}, ${z}`);
    }
  });
});
