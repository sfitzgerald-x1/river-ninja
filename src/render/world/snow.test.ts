import * as T from 'three';
import { expect, it } from 'vitest';
import { snowAt } from '../../core/snow';
import { snowStudy } from '../../poc/world-art/snow';
import { Forms } from './forms';
import { Grove } from './grove';
import { washMaterial } from './pigment';

it('samples the trail, lintel and crown separately as the pass rises',()=>{
  for(const [height,amount] of [[27,0],[54,.5],[63,1]]) {
    const level=snowStudy(height);
    expect(snowAt(level,height)).toBe(amount);
    for(const terrain of [true,false]) {
      const field=new T.Texture(), mat=washMaterial(field,level.backdrop,terrain);
      const band=mat.uniforms.snowBand.value as T.Vector2;
      for(const y of [height,height+5,height+9])
        expect(T.MathUtils.clamp((y-band.x)*band.y,0,1)).toBeCloseTo(snowAt(level,y));
      mat.dispose();field.dispose();
    }
  }
});

it('marks only upper lips without moving a single roof, wall, lantern or torii vertex',()=>{
  const level=snowStudy(54);
  for(const part of [level.decor[0],...level.solids.filter(s=>['toro','temple-wall','temple-hall'].includes(s.tag!))]) {
    const [dry,wet]=[false,true].map(winter=>{
      const f=new Forms(winter);
      if('kind' in part) f.decor(part); else f.solid(part);
      return f.geometry();
    });
    expect(wet.index!.count).toBe(dry.index!.count);
    const {position,color}=wet.attributes;
    expect(position.array).toEqual(dry.attributes.position.array);
    let top=-Infinity,lowest=Infinity;
    for(let i=0;i<position.count;i++) {
      const code=Math.round(color.getW(i)*255);
      if(code&16) {
        top=Math.max(top,position.getY(i)); lowest=Math.min(lowest,position.getY(i));
      }
      if((code&15)!==Math.round(dry.attributes.color.getW(i)*255)) throw Error('changed base wash');
    }
    expect(top).toBeGreaterThan(55.8);
    expect(lowest).toBeGreaterThan(55.8);
    wet.dispose();dry.dispose();
  }
});

it('keeps both evergreen LODs and horizon in the snow band without tinting grass or adding draws',()=>{
  const level=snowStudy(54), winter=new Grove(level);
  delete level.backdrop.snow;
  const dry=new Grove(level);
  expect(winter.meshes.map(m=>m.name)).toEqual(dry.meshes.map(m=>m.name));
  for(const grove of [winter,dry]) {
    const names=new Set<string>(), stamps=new Set<T.Texture>();
    for(const mesh of grove.meshes) {
      const material=mesh.material as T.MeshLambertMaterial;
      if(material.defines?.FROST) names.add(mesh.name);
      if(material.map) stamps.add(material.map);
      mesh.dispose();
    }
    expect(stamps.size).toBe(1);
    expect([...names].sort()).toEqual(grove===dry ? [] : ['bamboo-3-far','bamboo-3-near','bamboo-horizon','pine-3-far','pine-3-near','pine-horizon']);
    for(const g of new Set(grove.meshes.map(m=>m.geometry))) g.dispose();
    for(const m of new Set(grove.meshes.map(m=>m.material as T.Material))) m.dispose();
  }
});
