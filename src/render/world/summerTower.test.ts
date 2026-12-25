import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn } from '../../core/terrain';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { gardenTower, TOWER_PARTS as K } from '../../world/journey/palace/gardenTower';
import { PalaceBuilder } from '../../world/journey/palace/kit';
import { Waymarks } from './waymarks';
import * as gardenArt from './gardenBundle';
import { summerTower } from './summerTower';

const level=makeTestLevel();
level.terrain=terrainFromFn(-70,820,2,100,50,()=>plan.floor);
const b=new PalaceBuilder(level);
gardenTower({level,b,changed:[],removed:[],stairs:[],coped:new Set()});
const walls=b.added;
const platforms=walls.filter(s=>s.tag===K.platform);

it('fits all three fieldstone drums, worn lips, footholds and parapet to within 15 cm',()=>{
  expect(platforms).toHaveLength(3);
  expect(walls.filter(s=>s.tag==='garden-ledge')).toHaveLength(3);
  const mat=new MeshBasicMaterial({side:DoubleSide});
  for(const s of walls) {
    const g=summerTower(s,walls,plan.floor)!,p=g.attributes.position,{min:a,max:d}=s.box;
    const ray=new Raycaster(new Vector3((a.x+d.x)/2,d.y+.25,(a.z+d.z)/2),new Vector3(0,-1,0),0,.34);
    expect(ray.intersectObject(new Mesh(g,mat)).length,s.tag).toBeGreaterThan(0);
    let worst=0;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),z=p.getZ(i),y=p.getY(i);
      if(s.tag===K.tree&&y>d.y+.001) continue; // Crown above the solid stump.
      const delta=s.shape==='cylinder'?Math.max(0,Math.hypot(x-(a.x+d.x)/2,z-(a.z+d.z)/2)-(d.x-a.x)/2):
        Math.hypot(Math.max(0,a.x-x,x-d.x),Math.max(0,a.z-z,z-d.z));
      worst=Math.max(worst,Math.hypot(delta,Math.max(0,a.y-y,y-d.y)));
    }
    expect(worst,`${s.tag} at ${a.x},${a.z}`).toBeLessThan(.15);
    g.dispose();
  }
  mat.dispose();
});

it('supports the lip and meets the circular face on every bearing, with no double-painted cap',()=>{
  for(const s of platforms) {
    const g=summerTower(s,walls,plan.floor)!,mesh=new Mesh(g,new MeshBasicMaterial({side:DoubleSide}));
    const {min,max}=s.box,r=(max.x-min.x)/2,x=min.x+r,z=min.z+r;
    for(let j=0;j<73;j++) {
      const a=(j+.32)*Math.PI*2/73,u=Math.sin(a),v=Math.cos(a);
      const ray=new Raycaster(new Vector3(x+u*(r+.5),max.y-.1-j%11*.3,z+v*(r+.5)),new Vector3(-u,0,-v));
      expect(Math.abs(.5-ray.intersectObject(mesh)[0].distance)).toBeLessThan(.15);
      for(const w of [.46,1.4]) {
        ray.set(new Vector3(x+u*(r-w),max.y+.15,z+v*(r-w)),new Vector3(0,-1,0));
        ray.far=.18;
        expect(ray.intersectObject(mesh)).toHaveLength(1);
      }
    }
    g.dispose();mesh.material.dispose();
  }
});

it('keeps a clear twelve-metre fight and fades only the cedar beyond the breach',()=>{
  const f=new Waymarks(true),{at:[x,z],top}=plan.tower.platforms[2];
  f.dressTempleCourt(walls,gardenArt);
  for(const s of walls) f.solid(s);
  const g=f.geometry(),p=g.attributes.position;
  expect(f.props).toHaveLength(1);
  expect(f.props[0].bounds.max.y).toBeGreaterThan(top+4);
  for(let i=0;i<p.count;i++) {
    const y=p.getY(i);
    if(y>top+.012&&y<top+2.3&&Math.hypot(p.getX(i)-x,p.getZ(i)-z)<6) throw Error('over the open deck');
  }
  expect(g.groups).toHaveLength(0);
  expect(g.index!.count/3).toBeLessThan(42000);
  g.dispose();
});

it('the plan knows how far the great tree’s crown is drawn, to within 0.3 m: the sorcerer keeps out of it',()=>{
  const s=walls.find(w=>w.tag===K.tree)!,g=summerTower(s,walls,plan.floor)!,p=g.attributes.position,{rect:r,from,to}=plan.tower.crown;
  const m=[Infinity,Infinity,Infinity],M=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<p.count;i++) if(p.getY(i)>s.box.max.y+3.5) [p.getX(i),p.getY(i),p.getZ(i)].forEach((v,k)=>{m[k]=Math.min(m[k],v);M[k]=Math.max(M[k],v);});
  [[m[0],r.x0],[M[0],r.x1],[m[1],from],[M[1],to],[m[2],r.z0],[M[2],r.z1]].forEach(([is,says])=>expect(Math.abs(is-says)).toBeLessThan(.3));
  g.dispose();
});
