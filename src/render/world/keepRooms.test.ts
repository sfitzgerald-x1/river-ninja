import { describe, expect, it } from 'vitest';
import * as T from 'three';
import type { CharacterView, Solid } from '../../core/contract';
import { box3, type Box3 } from '../../core/math';
import { keepRooms } from './keepRooms';

function rooms(floor:number) {
  const solids:Solid[]=[];
  function add(tag:string,box:Box3,material:Solid['material']='stone') {
    solids.push({id:solids.length+1,box,tag,material});
  }
  add('maze-table',box3(46,floor,757.5,53,floor+.85,760.5),'wood');
  add('maze-ceiling',box3(36,floor+6.5,753,61,floor+7,770));
  add('maze-ceiling',box3(36,floor+5.5,771,53,floor+6,786));
  add('maze-wall',box3(36,floor-1,770,39,floor+7,771));
  add('maze-lintel',box3(39,floor+4.2,770,43,floor+7,771));
  add('maze-wall',box3(43,floor-1,770,61,floor+7,771));
  add('maze-crate',box3(40.5,floor,774.5,41.5,floor+.85,775.5),'wood');
  add('maze-shelf',box3(39,floor,785,44,floor+2.6,786),'wood');
  add('maze-lamp',box3(44.3,floor+2.7,779.9,44.9,floor+3.68,780.5),'wood');
  for(const x of [47.4,51.6])add('maze-lamp',box3(x-.3,floor+3,758.7,x+.3,floor+3.96,759.3),'wood');
  return solids;
}

describe('indoor keep',()=>{
  it('leaves old maps and other doors to their original renderers',()=>{
    const other:Solid={id:99,material:'wood',tag:'maze-door',box:box3(39,78,770,43,82,771)};
    expect(keepRooms([other])).toBeUndefined();
    const solids=rooms(78), before=structuredClone(solids), keep=keepRooms([...solids,other])!;
    expect([...keep.parts]).toEqual(before);
    expect(solids).toEqual(before);
    expect(keep.cover).toHaveLength(3);
    expect(keep.meshes.length).toBeLessThanOrEqual(5);
    expect(keep.meshes.every(m=>!m.castShadow && !m.receiveShadow)).toBe(true);
  });

  it.each([66,78])('leaves the full opening clear, from either side of the wall at %i m',floor=>{
    const keep=keepRooms(rooms(floor))!;
    const ray=new T.Raycaster();
    for(const side of [-1,1])for(const y of [.15,2,4])for(const x of [39.16,41,42.84,44]) {
      ray.set(new T.Vector3(x,floor+y,770.5-side*1.5),new T.Vector3(0,0,side));
      ray.far=3;
      expect(ray.intersectObjects(keep.meshes.filter(m=>!(m.material as T.Material).transparent)).length>0).toBe(x===44);
    }
    const point=new T.Vector3(41,floor+1.5,769);
    keep.update(point);
    const interiors=keep.meshes.filter(m=>m.name.startsWith('keep-interior'));
    expect(interiors.filter(m=>m.visible)).toHaveLength(2);
    keep.update(new T.Vector3(0,0,0));
    expect(keep.meshes.filter(m=>m.visible)).toHaveLength(1);
    for(const m of interiors)expect(m.geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
  });

  it('keeps the contact envelopes of the table, lanterns, screens and storage within 15 cm',()=>{
    const solids=rooms(78), keep=keepRooms(solids)!;
    let largest=0;
    for(const m of keep.meshes) {
      if((m.material as T.Material).transparent)continue;
      const p=m.geometry.attributes.position;
      for(let i=0;i<p.count;i++) {
        const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
        let margin=Math.abs(y-78); // floor finish on terrain
        for(const {box:{min:a,max:b}} of solids)
          margin=Math.min(margin,Math.max(0,a.x-x,x-b.x,a.y-y,y-b.y,a.z-z,z-b.z));
        largest=Math.max(largest,margin);
      }
    }
    expect(largest).toBeLessThanOrEqual(.15);
  });

  it('culls a room only when a solid wall spans the entire view to it',()=>{
    const solids=rooms(78);
    const eye=new T.Vector3(41,79.6,765);
    const count=(keep:NonNullable<ReturnType<typeof keepRooms>>)=>{
      keep.update(eye);
      return keep.meshes.filter(m=>m.name.startsWith('keep-interior') && m.visible).length;
    };
    expect(count(keepRooms(solids)!)).toBe(2);
    solids.push({id:40,tag:'maze-wall',material:'stone',box:box3(35,76,770,62,85,771)});
    expect(count(keepRooms(solids)!)).toBe(1);
  });

  it('adds no tell for a hidden fighter or a vanishing phantom',()=>{
    const keep=keepRooms(rooms(78))!, eye=new T.Vector3(42,80,776);
    const shadow=keep.meshes.find(m=>m.geometry.hasAttribute('wash'))!.geometry;
    const actor={pos:{x:43,y:78,z:776},grounded:true,hp:1} as CharacterView;
    const base=shadow.drawRange.count;
    keep.update(eye,[actor]);expect(shadow.drawRange.count).toBe(base+6);
    keep.update(eye,[{...actor,hidden:true},{...actor,presence:.5},{...actor,shadow:true},{...actor,grounded:false}]);
    expect(shadow.drawRange.count).toBe(base);
  });
});
