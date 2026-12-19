import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildAscent } from '../../world';
import { campfires, sakuraCamp } from './campfire';
import { Forms } from './forms';
import { mapleLeaves } from './leaves';
import { cultivar, Forest } from './nature';
import { Grove } from './grove';

describe('ascent sakura clearing',()=>{
  const level=buildAscent(1);
  const {tree,fire}=sakuraCamp(level.decor)!;
  const field=new Heightfield(level.terrain);
  const grove=new Grove(level,undefined,tree.pos,fire.pos);
  const planted=grove.trees.find(t=>t.glade)!;
  const {stem}=planted;
  const radius=(stem.box.max.x-stem.box.min.x)*.5;

  it('shares one named light with the seated bandits and leaves the island unlit',()=>{
    expect(tree.tag).toBe('great-tree');
    expect(sakuraCamp(level.decor.filter(d=>d!==tree))).toBeUndefined();
    const texture=new T.Texture();
    const {mesh,lamp,update}=campfires(level.decor,texture)!;
    update(fire.pos,0);
    expect(lamp.name).toBe('hearth-light');
    expect(lamp.distance).toBe(5);
    expect(lamp.position.x).toBe(fire.pos.x);
    expect(lamp.position.z).toBe(fire.pos.z);
    const first=lamp.intensity, v=mesh.instanceMatrix.version;
    update(fire.pos,.5);
    expect(lamp.intensity).not.toBe(first);
    expect(mesh.instanceMatrix.version).toBe(v);
    mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();texture.dispose();
  });

  it('seats all four sprays in the visible bole with headroom above the terrain',()=>{
    // Exercise the real planting path: never reconstruct the graft height
    // from the 1.8 m collision sleeve or grow a separate test-only stem.
    const key=cultivar('blossom',tree.seed,tree.scale*8.6);
    // The decoded bark begins partway up the asset; the cut varies by cultivar.
    const geometry=new T.CylinderGeometry(.002,.009,.58,12).translate(0,.71,0);
    geometry.computeBoundingSphere();
    const material=new T.MeshBasicMaterial();
    const forest=new Forest([planted],{
      variants:new Map([[key,[{geometry,material}]]]),dispose(){}},field);
    forest.update(new T.Vector3().copy(fire.pos),130);
    const batch=forest.meshes[0], pose=new T.Matrix4(), tips=[];
    expect(batch.count).toBe(4);
    for(let i=0;i<batch.count;i++) {
      batch.getMatrixAt(i,pose);
      const base=new T.Vector3(0,.42,0).applyMatrix4(pose);
      const local=base.clone().applyMatrix4(stem.transform.clone().invert());
      expect(Math.hypot(local.x,local.z)).toBeLessThan(.001);
      expect(base.y).toBeCloseTo(stem.top-.39,4);
      expect(base.y-field.height(base.x,base.z)).toBeGreaterThan(2.24);
      tips.push(new T.Vector3(0,1,0).applyMatrix4(pose));
    }
    expect(tips[0].y-tips[1].y).toBeGreaterThan(3);
    expect(tips[2].x-tips[1].x).toBeGreaterThan(8);
    for(const m of forest.meshes)m.dispose(); geometry.dispose();material.dispose();
  });

  it('keeps root strokes flush with the grass outside the trunk',()=>{
    const forms=new Forms();forms.cherry(tree,radius,field,true);
    const g=forms.geometry(), p=g.attributes.position;
    let high=0, reach=0;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),z=p.getZ(i),r=Math.hypot(x-tree.pos.x,z-tree.pos.z);
      if(r>radius+.05) high=Math.max(high,p.getY(i)-field.height(x,z));
      reach=Math.max(reach,r);
    }
    expect(reach).toBeGreaterThan(3);
    expect(high).toBeLessThan(.14);
    g.dispose();
  });

  it('carries petals to camp, seats drifts on grade and reuses the fixed wind buffer',()=>{
    const {mesh,update}=mapleLeaves(level);
    const eye=new T.Vector3().copy(fire.pos);
    update(eye,1);
    const data=mesh.instanceMatrix.array, version=mesh.instanceMatrix.version;
    let air=0,nearFire=0,ground=0,err=0;
    for(let j=0;j<mesh.count*16;j+=16) {
      if(!data[j+7]) continue;
      const x=data[j+12], y=data[j+13], z=data[j+14];
      if(data[j+1]) {
        air++;
        if(Math.hypot(x-fire.pos.x,z-fire.pos.z)<4)nearFire++;
      } else {
        ground++;
        err=Math.max(err,Math.abs(y-field.height(x,z)));
      }
    }
    expect(nearFire).toBeGreaterThan(20);
    expect(air).toBe(520);
    expect(ground).toBeGreaterThan(1200);
    expect(err).toBeLessThan(.03);
    update(eye,3);
    expect(mesh.instanceMatrix.array).toBe(data);
    expect(mesh.instanceMatrix.version).toBe(version);
    expect(mesh.count).toBeLessThanOrEqual(32*84);
    mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();
  });
});
