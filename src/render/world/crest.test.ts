import { expect, it } from 'vitest';
import * as T from 'three';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { inValleyEdgeMask, VALLEY_EDGE_MASK } from '../../world/relief';
import { jz, STRETCH_OF, unjz } from '../../world/stretch';
import { crestPines, crestStand } from './crest';
import { farShape, rimY } from './farRibs';

it('roots separate groves on the high rim or draw-only ground, never the road or summit', () => {
  const level=buildJourney(1);
  const rows=crestPines(level), cuts=STRETCH_OF.get(level)?.cuts;
  const rimEnd=jz(VALLEY_EDGE_MASK.z1,level), farEnd=jz(755,level);
  expect(crestPines({...level,farTerrain:undefined})).toEqual([]);
  expect(crestPines(level)).toEqual(rows);
  expect(new Set(rows.map(p=>`${p.x},${p.z}`)).size).toBe(rows.length);
  const main=new Heightfield(level.terrain), fields=farShape(level).map(data=>new Heightfield(data)); // as drawn: the far slope has ribs
  for(const {x,y,z} of rows) {
    const grid=[main,...fields].find(f=>x>=f.data.originX && x<=f.maxX && z>=f.data.originZ && z<=f.maxZ)!;
    const {originX,originZ,cellSize}=grid.data;
    const post=grid.vertex((x-originX)/cellSize,(z-originZ)/cellSize);
    expect(grid===main ? rimY(x,z,post) : post).toBe(y); // (the playable rim comes down with the far hills' flank)
    if(grid===main) {
      expect(Math.abs(x)).toBe(150);
      expect(inValleyEdgeMask(x,cuts?unjz(z,cuts):z), `unverified rim root: ${x}, ${z}`).toBe(true);
      expect(z).toBeLessThanOrEqual(rimEnd);
      expect(y-main.height(x-Math.sign(x)*12,z)).toBeGreaterThan(24);
    } else {
      expect(Math.abs(x)).toBeGreaterThanOrEqual(main.maxX+VALLEY_EDGE_MASK.farSetback);
      expect(z).toBeLessThanOrEqual(farEnd);
    }
    expect(y-main.height(0,z)).toBeGreaterThan(36);
    for(const {bounds:{min,max}} of level.forts) {
      expect(Math.max(min.x-x,x-max.x,min.z-z,z-max.z)).toBeGreaterThanOrEqual(20);
    }
  }
  if(cuts) {
    expect(rows.some(p=>Math.abs(p.x)===main.maxX && p.z>VALLEY_EDGE_MASK.z1)).toBe(true);
    expect(rows.some(p=>Math.abs(p.x)>main.maxX && p.z>755)).toBe(true);
  }
  for(const sign of [-1,1]) {
    expect(rows.some(p=>p.x===sign*main.maxX && p.z>=568 && p.z<=rimEnd)).toBe(true);
    const zs=rows.filter(p=>sign*p.x>0).map(p=>p.z).sort((a,b)=>a-b);
    const gaps=zs.slice(1).map((z,i)=>z-zs[i]);
    expect(gaps.filter(d=>d>18).length).toBeGreaterThan(5);
    expect(gaps.filter(d=>d<=6).length).toBeGreaterThan(15);
  }
},120_000);

it('extends the .33 graft to the soil; packs both kit parts without mutating the source',()=>{
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,.33,0,.1,.33,0,0,1,0],3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,1,1],2));
  const leaf=new T.MeshLambertMaterial({map:new T.Texture(),alphaTest:.33}),bark=new T.MeshLambertMaterial();
  const variants=new Map([['Pine_5',[{geometry,material:bark},{geometry,material:leaf}]]]);
  const stand=crestStand([{x:150,y:81,z:46,h:9,scale:7,yaw:1}],{variants,dispose(){}})!;
  stand.update(new T.Vector3(),undefined,false);
  const {mesh}=stand, matrix=new T.Matrix4();
  mesh.getMatrixAt(0,matrix);
  expect(mesh.count).toBe(1);
  expect(mesh.geometry.index!.count).toBe(6);
  expect(mesh.geometry.boundingSphere!.radius).toBeLessThan(1);
  expect(new T.Vector3().fromBufferAttribute(mesh.geometry.attributes.position,0).applyMatrix4(matrix).y).toBeLessThan(81);
  expect(geometry.attributes.position.getY(0)).toBeCloseTo(.33);
  stand.update(new T.Vector3(820,52,0),undefined,false);
  expect(mesh.count).toBe(0);
  mesh.dispose(); mesh.geometry.dispose(); mesh.material.dispose();
  bark.dispose(); leaf.map!.dispose(); leaf.dispose(); geometry.dispose();
});
