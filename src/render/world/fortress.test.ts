import { expect, it } from 'vitest';
import * as T from 'three';
import { box3 } from '../../core/math';
import { Forms } from './forms';

// Reachable faces are solid from either side. A bounding-box test alone
// would also pass for a hollow shutter, missing return or filled-in gate.
function draw(tag:string,w:number,h:number,d:number) {
  const forms=new Forms(true);
  const box=box3(-w/2,0,-d/2,w/2,h,d/2);
  forms.solid({id:362,material:'stone',tag,box});
  return forms.mesh(new T.MeshBasicMaterial());
}

// Probe the baked triangles, not just the solid bounds. At a lap there must
// be only one outward face within 8 mm of the first hit.
function exposed(mesh:T.Mesh, origin:T.Vector3, dir:T.Vector3) {
  const hits=new T.Raycaster(origin,dir).intersectObject(mesh);
  expect(hits.length).toBeGreaterThan(0);
  expect(hits.filter(h=>h.distance-hits[0].distance<.008)).toHaveLength(1);
  return hits[0].point;
}

it('keeps a random mortar joint off the sanmon and rotated granary end faces',()=>{
  // These IDs put a full-depth joint less than half a millimetre from the end.
  const forms=new Forms(true);
  forms.solid({id:70,material:'stone',tag:'lintel',box:box3(24.23,72.9,787.8,31.78,80,790.6)});
  forms.solid({id:736,material:'stone',tag:'granary',box:box3(-57,72,898,-51,80,910)});
  const mesh=forms.mesh(new T.MeshBasicMaterial());
  expect(exposed(mesh,new T.Vector3(33,75.02,789.48),new T.Vector3(-1,0,0)).x).toBeCloseTo(31.78,4);
  expect(exposed(mesh,new T.Vector3(-55.25,74.77,897),new T.Vector3(0,0,1)).z).toBeCloseTo(898,4);
});

it('separates the outer gatehouse facing from both posts on both sides and on top',()=>{
  const forms=new Forms(true);
  for(const x of [-3,3]) forms.solid({id:1,tag:'g0-gatehouse',material:'stone',box:box3(x-1,-7.5,-1.7,x+1,10.5,1.7)});
  forms.solid({id:2,tag:'g0-gatehouse-lintel',material:'stone',box:box3(-2,0,-1.7,2,10.5,1.7)});
  const mesh=forms.mesh(new T.MeshBasicMaterial());
  for(const side of [-1,1]) for(const face of [-1,1]) {
    const z=face*1.727;
    for(const y of [.31,5.1]) exposed(mesh,new T.Vector3(side*5,y,z),new T.Vector3(-side,0,0));
    exposed(mesh,new T.Vector3(side*3.77,10.7,z),new T.Vector3(0,-1,0));
  }
});

it('keeps the arrow walk jamb distinct from the wall and the lintel it laps',()=>{
  const forms=new Forms(true);
  forms.solid({id:1,tag:'court-wall',material:'stone',box:box3(24,67,831.5,28,86.2,833)});
  forms.solid({id:2,tag:'gatehouse',material:'stone',box:box3(28,67,831.5,30,86.8,836.5)});
  forms.solid({id:3,tag:'lintel',material:'stone',box:box3(30,72.5,831.5,34,86.8,836.5)});
  const mesh=forms.mesh(new T.MeshBasicMaterial());
  for(const x of [27.98,30.02]) exposed(mesh,new T.Vector3(x,79.09,830),new T.Vector3(0,0,1));
  exposed(mesh,new T.Vector3(30.02,72.54,837),new T.Vector3(0,0,-1));
  exposed(mesh,new T.Vector3(29.99,88,836.31),new T.Vector3(0,-1,0));
});

it.each([
  ['curtain',37,18,3],['curtain-tower',3.5,18,5.5],['barbican-wall',1,7,16.5],
  ['yard-wall',23,6,.8],['yard-wall',1,7,36.6],['g0-gatehouse',2,18,3.4],['g0-gatehouse-lintel',4,10.5,3.4],
] as const)('seals the %s across its full run and both returns (%s × %s × %s)',(tag,w,h,d)=>{
  const mesh=draw(tag,w,h,d), bounds=new T.Box3().setFromObject(mesh);
  if(tag==='barbican-wall') {
    expect(bounds.min.z).toBeCloseTo(-d/2,5);
    expect(bounds.max.z).toBeCloseTo(d/2,5);
  }
  if(tag==='g0-gatehouse') {
    expect(bounds.min.x).toBeCloseTo(-w/2,5);
    expect(bounds.max.x).toBeCloseTo(w/2,5);
  }
  if(tag==='curtain-tower'||tag==='g0-gatehouse-lintel') expect(bounds.max.y).toBeGreaterThan(h+3);
  const ray=new T.Raycaster();
  for(const sign of [-1,1]) for(const t of [-.499,-.23,.081,.37,.499]) for(const f of [.016,.265,.494,.781,.901]) {
    ray.set(new T.Vector3(sign*(w/2+4),f*h,t*d),new T.Vector3(-sign,0,0));
    expect(ray.intersectObject(mesh)[0]?.distance).toBeLessThan(4.001);
    ray.set(new T.Vector3(t*w,f*h,sign*(d/2+4)),new T.Vector3(0,0,-sign));
    expect(ray.intersectObject(mesh)[0]?.distance).toBeLessThan(4.001);
  }
});

it('keeps both portcullis faces at the solid, with narrow sightlines to the falls',()=>{
  const gate=draw('water-gate',12,20,3),ray=new T.Raycaster();
  for(const sign of [-1,1]) {
    let clear=0,run=0,longest=0;
    for(let i=0;i<600;i++) {
      ray.set(new T.Vector3(-5.99+i*.02,3.92,sign*6),new T.Vector3(0,0,-sign));
      const hit=ray.intersectObject(gate)[0];
      if(hit) {
        expect(hit.distance).toBeCloseTo(4.5,4);
        run=0;
      } else {
        clear++;
        longest=Math.max(longest,++run);
      }
    }
    expect(clear/600).toBeGreaterThan(.65);
    expect(longest*.02).toBeLessThan(.56);
  }
  // Rays through the projected waterfall at the bank's 37° viewing angle.
  let open=0;
  for(let i=0;i<100;i++) for(let j=0;j<10;j++) {
    ray.set(new T.Vector3(-4+i*.055,2+j*.35,-1.7),new T.Vector3(.75,0,1).normalize());
    if(!ray.intersectObject(gate).length) open++;
  }
  expect(open).toBeGreaterThan(420);
});
