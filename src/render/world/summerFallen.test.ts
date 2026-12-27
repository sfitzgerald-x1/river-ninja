import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView } from '../../core/contract';
import { buildJourney } from '../../world/ascent/journey';
import { GHOST_LAYER, Sight } from '../ink/sight';
import { Forms } from './forms';
import * as garden from './gardenBundle';
import { fallenGrowth, fallenStone } from './summerFallen';
import { WatchBrush } from './watchBrush';

it('fits the lifted spill, with a clear, flat jump to each of its six terraces',()=>{
  const {solids}=buildJourney(1);
  const mass=solids.filter(s=>s.tag===garden.fallenTag);
  const {tower}=garden.GARDEN_PLAN;
  expect(new Set(mass.map(garden.fallenPart))).toEqual(new Set(tower.collapsed));
  expect(mass).toHaveLength(tower.collapsed.length);
  const actors=[...tower.archers,...tower.leaps.flatMap(({from,to,reds},i)=>[
    {at:from,top:tower.collapsed.find(p=>p.tier===i)!.base},
    ...[to,...reds].map(at=>({at,top:tower.platforms[i].top})),
  ])];
  // Archers start 1.8 m around the rim from their posts (gardenGroups).
  for(const {at:[x,z],top} of tower.archers) {
    const {at:[cx,cz],r}=tower.platforms.find(p=>p.top===top)!;
    const a=Math.atan2(z-cz,x-cx)+1.8/r,d=Math.hypot(x-cx,z-cz);
    actors.push({at:[cx+d*Math.cos(a),cz+d*Math.sin(a)],top});
  }
  const shelves=mass.filter(s=>garden.fallenPart(s).kind==='landing');
  expect(shelves).toHaveLength(6);
  const forms=new Forms(),detail=new Forms();
  forms.dressTempleCourt(solids,garden);
  const ray=new T.Raycaster(),mat=new T.MeshBasicMaterial();
  const cells=new Set<string>();
  for(const s of mass){
    const {min,max}=s.box,part=garden.fallenPart(s),west=part.flank==='west';
    const b=new WatchBrush(true);
    fallenStone(b,s);
    const stone=new T.Mesh(b.geometry(),mat),pos=stone.geometry.attributes.position;
    const bounds=new T.Box3(new T.Vector3().copy(min),new T.Vector3().copy(max));
    let worst=0;
    const point=new T.Vector3(),center=bounds.getCenter(new T.Vector3());
    for(let i=0;i<pos.count;i++) {
      point.fromBufferAttribute(pos,i);
      worst=Math.max(worst,bounds.distanceToPoint(point));
      if(s.shape==='cylinder') worst=Math.max(worst,Math.hypot(point.x-center.x,point.z-center.z)-(max.x-min.x)/2);
    }
    expect(worst).toBeLessThan(.15);
    const inset=part.kind==='landing'?.085:s.shape==='cylinder'?.38:Math.min(.23,.3*(max.x-min.x),.3*(max.z-min.z));
    for(const x of [min.x+inset,center.x,max.x-inset]) for(const z of [min.z+inset,center.z,max.z-inset]) {
      ray.set(new T.Vector3(x,max.y+3,z),new T.Vector3(0,-1,0));
      expect(ray.intersectObject(stone)[0].point.y).toBeCloseTo(max.y,4);
    }
    // Test whole faces: even a long edge between clear vertices can nick
    // a warning mark. Include trailing vines, branches, ferns and stone.
    fallenGrowth(b,s);
    const painted=b.geometry(),vertices=painted.attributes.position,index=painted.index!;
    const lift=max.y-part.top,tri=new T.Triangle(),mark=new T.Vector3();
    let reach=Infinity;
    for(const {at:[x,z],top} of actors) {
      mark.set(x,0,z);
      for(let i=0;i<index.count;i+=3) {
        tri.setFromAttributeAndIndices(vertices,index.getX(i),index.getX(i+1),index.getX(i+2));
        const {a,b,c}=tri;
        if(Math.max(a.y,b.y,c.y)<top+lift+.12 || Math.min(a.y,b.y,c.y)>top+lift+2.2) continue;
        a.y=b.y=c.y=0;
        reach=Math.min(reach,tri.closestPointToPoint(mark,point).distanceTo(mark));
      }
    }
    expect(reach,part.id).toBeGreaterThanOrEqual(.6);
    painted.dispose();stone.geometry.dispose();
    cells.add(`${Math.floor(min.x/64)},${Math.floor(min.z/64)}`);
    forms.solid(s);
    if(part.kind!=='landing') continue;
    const shelf=new T.Mesh(garden.summerTower(s,solids,0)!,mat);
    for(const u of [-.72,0,.72]) {
      const x=west?min.x+.15:(min.x+max.x)/2+u,z=west?(min.z+max.z)/2+u:max.z-.15;
      ray.set(new T.Vector3(x,max.y+3,z),new T.Vector3(0,-1,0));
      expect(ray.intersectObject(shelf)[0].point.y).toBeCloseTo(max.y,4);
    }
    shelf.geometry.dispose();
    detail.markProp(()=>detail.litter(garden.fallenDetail(s),true));
  }
  // Same 64 m cell as the pine and its near-only sprays. No separate material.
  const trunk=solids.find(s=>s.tag==='summer-tower-tree')!.box.min;
  expect(cells).toEqual(new Set([`${Math.floor(trunk.x/64)},${Math.floor(trunk.z/64)}`]));
  const sight=new Sight(),camera=new T.PerspectiveCamera();
  const {min,max}=shelves[0].box;
  const center=new T.Vector3().addVectors(min,max).multiplyScalar(.5);
  camera.position.copy(center).x-=3;
  const player={kind:'player',height:1.8,pos:{x:center.x+3,y:center.y-1.08,z:center.z}} as CharacterView;
  const meshes=[forms,detail].map(f=>{
    expect(f.props).toHaveLength(f===forms?mass.length:shelves.length);
    const mesh=f.mesh(mat);
    sight.staticBatch(mesh,f.props);
    return mesh;
  });
  sight.update(camera,1/60,[player]);
  for(const mesh of meshes) {
    expect(mesh.layers.isEnabled(GHOST_LAYER)).toBe(true);
    expect(mesh.geometry.attributes.sightFade.getX(0)).toBe(1);
    mesh.geometry.dispose();
  }
  mat.dispose();sight.dispose();
});
