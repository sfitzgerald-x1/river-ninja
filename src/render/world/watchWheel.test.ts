import { MeshBasicMaterial, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { watchWheel } from './watchWheel';
import { WATCH_V2_WHEEL, watchV2Pieces } from '../../world/journey/watchV2';

it('turns downstream about the fixed X axle without changing phase at the distance switch or on pause',()=>{
  const material=new MeshBasicMaterial(),{center,r,paddleWidth}=WATCH_V2_WHEEL;
  const solids=watchV2Pieces(),axle=solids.find(p=>p.tag==='watch-axle')!;
  const pair=watchWheel({...axle,id:1},material);
  const before=new Vector3(0,-r,0);
  pair.update(1);
  expect(before.applyEuler(pair.near.rotation).z).toBeLessThan(0);
  const phase=pair.near.rotation.x;
  pair.near.visible=false;pair.far.visible=true;
  pair.update(1);
  expect(pair.far.rotation.x).toBe(phase);
  for(const mesh of [pair.near,pair.far]) {
    expect(mesh.position.toArray()).toEqual([center.x,center.y,center.z]);
    const g=mesh.geometry,p=g.attributes.position;
    for(const {box} of solids.filter(s=>s.tag==='watch-wheel-frame')) {
      expect(box.max.x<pair.bounds.min.x||box.min.x>pair.bounds.max.x).toBe(true);
    }
    expect(g.groups).toHaveLength(0);
    expect(g.index!.count/3).toBeLessThan(mesh===pair.near?3800:850);
    for(let i=0;i<p.count;i++) {
      if(Math.abs(p.getX(i))>paddleWidth/2+.15 || Math.hypot(p.getY(i),p.getZ(i))>r+.01)
        throw new Error(`paddle ${i} leaves its swept volume`);
    }
    g.dispose();
  }
  material.dispose();
});
