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

it('rejects the marked overhang seen from below the high-pass lantern',()=>{
  const level=snowStudy(63), lamp=level.solids.find(s=>s.tag==='toro')!;
  const forms=new Forms(true); forms.solid(lamp);
  const g=forms.geometry(), field=new T.Texture(), mat=washMaterial(field,level.backdrop);
  const {min,max}=lamp.box;
  // Shoot up through the outer 3 cm of the shade, just inside the top ring.
  // A purely height-based lip override would put snow here at full coverage.
  const eye=new T.Vector3((min.x+max.x)/2,max.y-1,(min.z+max.z)/2+.666);
  const ray=new T.Raycaster(eye,new T.Vector3(0,1,0));
  const hit=ray.intersectObject(new T.Mesh(g,mat))[0];
  expect(hit.face!.normal.y).toBeLessThan(-.1);
  const {a,b,c}=hit.face!, {position,color}=g.attributes;
  const tri=new T.Triangle().setFromAttributeAndIndices(position,a,b,c);
  const bary=tri.getBarycoord(hit.point,new T.Vector3())!;
  const rim=(i:number)=>(Math.round(color.getW(i)*255)&16)/16;
  expect(bary.dot(new T.Vector3(rim(a),rim(b),rim(c)))).toBeGreaterThan(.72);
  expect(mat.fragmentShader).toContain('depth=max(depth,.97*snow*lip*step(0.,N.y))');
  g.dispose();mat.dispose();field.dispose();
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
