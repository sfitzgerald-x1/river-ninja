import { Vector3 } from 'three';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { GARDEN_PLAN as garden } from '../../world/journey/palace/gardenPlan';
import { gardenWeight, type GardenSeasons } from './gardenSeasons';
import { gardenPaths } from '../../world/journey/palace/gardenPartsData';
import type { WalkingPaths } from './paths';
import { Strokes } from './trees';
import { sealPaving } from './gardenPath';
import { MAPLE_HALL as hall } from '../../world/journey/palace/mapleHallData';

/** Low broken bands of grass in the existing detail batch. Leave bare earth
 * on the paths, both stairs, the pagoda, and the shores planted with reeds. */
export function gardenGrass(field:GardenSeasons,terrain:Heightfield,paths:WalkingPaths) {
  const r=new Rng(48215), brush=new Strokes(true,r);
  const {bounds:b,open,duel,pagoda,terrace,stream,berserkerGate:gate}=garden;
  const ponds=[garden.lake,garden.shallow,stream.basin];
  function nearStream(x:number,z:number) {
    for(let i=1;i<stream.line.length;i++) {
      const [a,b]=stream.line[i-1],[u,v]=stream.line[i],dx=u-a,dz=v-b;
      const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz||1)));
      if((x-a-t*dx)**2+(z-b-t*dz)**2<(stream.wide/2+.45)**2) return true;
    }
    return false;
  }
  // The garden's flags are painted separately from level.paths. Its curves
  // are sampled every half metre; leave room for the reach of a bent blade.
  const paving=gardenPaths();
  function paved(x:number,z:number) {
    for(const {points,width} of paving) {
      const clearance=(width*.5+.4)**2;
      for(const p of points) if((p[0]-x)**2+(p[1]-z)**2<clearance) return true;
    }
    return false;
  }
  const summer=['#345131','#547332','#899648'],spring=['#719343','#9ab448','#bac874'],autumn=['#987030','#af8638','#937431'];
  const throughPetals=['#596136','#70713f','#84774d'],drift=new Rng(1763);
  // Keep the same tuft density when the garden plan grows.
  const clumps=Math.round((b.x1-b.x0)*(b.z1-b.z0)/6.5);
  for(let i=0;i<clumps;i++) {
    const cx=r.range(b.x0+1,b.x1-1),cz=r.range(b.z0+1,b.z1-1);
    if(gardenWeight(field,cx,cz,3)>.24 || Math.abs(cx-pagoda[0])<9.8 && Math.abs(cz-pagoda[1])<8.5) continue;
    if(ponds.some(p=>Math.hypot((cx-p.x)/p.rx,(cz-p.z)/p.rz)<1.4)) continue;
    if(cx>=gate.x-1 && cx<=gate.back+1 && cz>=gate.front.z0-1 && cz<=gate.front.z1+1) continue;
    if(cx>terrace.floor.x0-1 && cx<terrace.floor.x1+1 && cz<terrace.down.z1+1) continue;
    const short=[open,duel].some(p=>cx>=p.x0-1 && cx<=p.x1+1 && cz>=p.z0-1 && cz<=p.z1+1);
    const tones=gardenWeight(field,cx,cz,2)>.5?spring:gardenWeight(field,cx,cz,1)>.5?autumn:summer;
    for(let tuft=0;tuft<(short?2:5);tuft++) {
      const x=cx+r.range(-.7,.7),z=cz+r.range(-.36,.36);
      if(sealPaving(x,z)>-.16) continue;
      if(gardenWeight(field,x,z,3)>.24 || paths.overlaps(x,z,.35) || nearStream(x,z) || paved(x,z) || terrain.normal(x,z).y<.94) continue;
      const root=new Vector3(x,terrain.height(x,z)-.017,z),h=short?r.range(.064,.102):r.range(.12,.29);
      // The drift smothers about half the shoots, leaving muted tips.
      // Consume the same placements outside it, even when a tuft is hidden.
      const petals=x<gate.x && x>gate.x-12 && Math.abs(z-gate.z)<7-.2*(gate.x-x);
      const hidden=(petals&&drift.chance(.5)) || (x>hall.x0-.4 && x<hall.x1+.4 && z>hall.z0-.4 && z<hall.z1+.4);
      for(let j=0;j<5;j++) {
        const a=j*2.4+x, tip=root.clone().add(new Vector3(.43+.66*Math.cos(a),r.range(.5,1),.66*Math.sin(a)).multiplyScalar(h));
        const tone=r.pick(petals?throughPetals:tones);
        if(!hidden) brush.blade(root,tip,a,h*.15,tone);
      }
    }
  }
  return brush.finish();
}
