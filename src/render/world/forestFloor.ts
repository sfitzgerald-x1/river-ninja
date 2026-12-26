import * as T from 'three';
import type { Hunt, Level } from '../../core/contract';
import { Rng, type Box3, type Vec3 } from '../../core/math';
import { riverSampleInto } from '../../core/physics';
import { beforeSources } from '../../world/riverTunnel';
import { Heightfield } from '../../core/terrain';
import type { WalkingPaths } from './paths';
import { forestStep } from './forestCliff';

// All records, including prebuilt levels, are already stretched.
type Disc = { pos: Vec3; radius: number; island?: number };
// Share one snow texture and one instanced stand, but never join polygons:
// a cutting between two hunts is open ground, not part of their union.
export type ForestFloor = Hunt | (Pick<Hunt,'trails'|'clearings'|'glades'> & {plots:Hunt[]});
export function huntFloor(level: Level):ForestFloor|undefined {
  const plots=level.hunts?.filter(h => h.bounds.length >= 3 && h.trails.length);
  if(!plots || plots.length<2) return plots?.[0];
  return {plots,trails:plots.flatMap(h=>h.trails),clearings:plots.flatMap(h=>h.clearings??[]),glades:plots.flatMap(h=>h.glades??[])};
}

/** Snow continues into the open stable yard, even if the hunters turn
 * back at the cliff. This extra polygon is NEVER used to plant canes. */
export function snowFloor(level:Level,hunt:ForestFloor):ForestFloor {
  const step=forestStep(level);
  if(!step?.gorge.length)return hunt;
  const plots='plots' in hunt?hunt.plots:[hunt];
  const west=Math.min(...plots.flatMap(h=>h.bounds.map(p=>p.x)));
  const east=Math.min(...step.gorge.map(box=>box.min.x));
  const z=step.z, end=749;
  const bounds=[{x:west,z},{x:east,z},{x:east,z:end},{x:west,z:end}];
  const upper=level.paths?.filter(p=>p.surface==='earth' && p.points.some(q=>
    q.z>=z && q.z<=end && q.x>=west && q.x<=east)).map(p=>p.id)??[];
  const trails=[...new Set([...hunt.trails,...upper])];
  return {plots:[...plots,{id:-1,bounds,trails:upper}],trails,clearings:hunt.clearings,glades:hunt.glades};
}

export function insideHunt(poly:Hunt['bounds'], x:number, z:number) {
  let hit = false;
  for (let i=0, j=poly.length-1; i<poly.length; j=i++) {
    const a=poly[i], b=poly[j];
    if ((a.z>z)!==(b.z>z) && x < a.x+(b.x-a.x)*(z-a.z)/(b.z-a.z)) hit=!hit;
  }
  return hit;
}

function limits({bounds}:Hunt) {
  const xs=bounds.map(p=>p.x), zs=bounds.map(p=>p.z);
  return {x0:Math.floor(Math.min(...xs)), x1:Math.ceil(Math.max(...xs)),
    z0:Math.floor(Math.min(...zs)), z1:Math.ceil(Math.max(...zs))};
}

/** Near eaves and bridges hand the whole flake volume back to the stock
 * roof-masked snow before it reaches cover. Keep the exchange gradual. */
export function huntWeather(hunt:ForestFloor, cover:readonly Box3[], level:Level):{weight:number;sample(player:Vec3|undefined,camera:T.Camera):number} {
  if('plots' in hunt) {
    const regions=hunt.plots.map(h=>huntWeather(h,cover,level));
    return {weight:0,sample(player,camera) {
      let weight=0;
      for(const region of regions) weight=Math.max(weight,region.sample(player,camera));
      return weight;
    }};
  }
  const {x0,x1,z0,z1}=limits(hunt), poly=hunt.bounds;
  const near=({min,max}:Box3)=>max.x>=x0-24 && min.x<=x1+24 && max.z>=z0-24 && min.z<=z1+24;
  const roofs=cover.filter(near);
  for(const s of level.solids) if(near(s.box)) roofs.push({min:s.box.min,max:{...s.box.max,y:s.box.min.y}});
  return {weight:0, sample(player:Vec3|undefined, camera:T.Camera) {
    const eye=camera.position, {x,z}=player ?? eye;
    if(x<x0 || x>x1 || z<z0 || z>z1 || !insideHunt(poly,x,z)) return 0;
    let margin=64;
    for(let i=0,j=poly.length-1;i<poly.length;j=i++) {
      const a=poly[i], b=poly[j], dx=b.x-a.x, dz=b.z-a.z;
      const t=T.MathUtils.clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1),0,1);
      margin=Math.min(margin,(x-a.x-dx*t)**2+(z-a.z-dz*t)**2);
    }
    let weight=T.MathUtils.smoothstep(Math.sqrt(margin),0,8);
    for(const {min,max} of roofs) {
      if(max.y<Math.min(eye.y,player?.y??eye.y)-1 || min.y>eye.y+36) continue;
      const dx=Math.max(min.x-eye.x,eye.x-max.x,0), dz=Math.max(min.z-eye.z,eye.z-max.z,0);
      weight=Math.min(weight,T.MathUtils.smoothstep(dx*dx+dz*dz,12**2,16**2));
      if(!weight) break;
    }
    return weight;
  }};
}

/** The tip's rest lean in plan, up to 1.1 m, from the cane's own random:
 * the shader's `lean` (forestCanes.ts). The shaft is straight at rest. */
export function restLean(r:number) {
  const fract=(v:number)=>v-Math.floor(v);
  return {x:(fract(97.1*r)-.5)*1.55, z:(fract(43.2*r)-.5)*1.55};
}

// Mirrored from the motor, checked against growth.ts as text in the test.
export const TRAIL_HALF=2.5, DENSE_FULL_DEPTH=2.5;

/** The motor measures the authored segments, not the curved pigment stroke.
 * Clip once per 8 m plot, then take the shallowest depth (never multiply
 * overlapping feathers at bends, junctions or the edge of a glade). */
function trailDensity(level:Level,hunt:Hunt) {
  const half=hunt.trailHalf??TRAIL_HALF, pad=half+DENSE_FULL_DEPTH;
  const segments:{a:Vec3;b:Vec3;dx:number;dz:number;len2:number}[]=[];
  for(const path of level.paths??[]) if(hunt.trails.includes(path.id)) {
    for(let i=1;i<path.points.length;i++) {
      const a=path.points[i-1], b=path.points[i], dx=b.x-a.x,dz=b.z-a.z;
      segments.push({a,b,dx,dz,len2:dx*dx+dz*dz||1});
    }
  }
  const discs=[...hunt.clearings??[],...hunt.glades??[]];
  return (x0:number,z0:number,x1:number,z1:number)=>{
    const near=segments.filter(({a,b})=>Math.min(a.x,b.x)<=x1+pad && Math.max(a.x,b.x)>=x0-pad &&
      Math.min(a.z,b.z)<=z1+pad && Math.max(a.z,b.z)>=z0-pad);
    const rims=discs.filter(({pos,radius})=>Math.max(x0-pos.x,pos.x-x1,z0-pos.z,pos.z-z1)<=radius+DENSE_FULL_DEPTH);
    return (x:number,z:number)=>{
      let depth=DENSE_FULL_DEPTH;
      for(const {a,dx,dz,len2} of near) {
        const u=x-a.x,v=z-a.z,t=T.MathUtils.clamp((u*dx+v*dz)/len2,0,1);
        depth=Math.min(depth,Math.hypot(u-t*dx,v-t*dz)-half);
      }
      for(const {pos,radius} of rims) depth=Math.min(depth,Math.hypot(x-pos.x,z-pos.z)-radius);
      return Math.max(0,depth/DENSE_FULL_DEPTH);
    };
  };
}

/** One root per density-weighted square metre in plan. Quadrature and quota use
 * the same cells. A running fractional remainder crosses plot boundaries,
 * so a ragged verge isn't rounded down on every row. The most two adjacent
 * candidates can approach each other is 1 - 2*.33 = .34 m. */
export function plantFloor(level:Level, hunt:ForestFloor, terrain:Heightfield, paths:WalkingPaths, elder?:Vec3):{area:number;roots:Float32Array} {
  const was=beforeSources(level);
  if(!was) return scatterFloor(level,hunt,terrain,paths,elder);
  // The brook's new head may only take the canes in its way, not shift every one after it.
  const stand=scatterFloor({...level,...was},hunt,new Heightfield(was.terrain),paths,elder), kept:number[]=[];
  const boxes=level.solids.filter(s=>s.tag==='river-tunnel').map(s=>s.box), sample={dist:0,halfWidth:0,surfaceY:0,along:0};
  for(let i=0;i<stand.roots.length;i+=4) {
    const x=stand.roots[i], z=stand.roots[i+2], y=terrain.height(x,z);
    if(level.rivers.some(r=>{ const hit=riverSampleInto(r,x,z,sample); return hit && hit.dist<=hit.halfWidth+.15 && y<hit.surfaceY+.08; })) continue;
    if(boxes.some(({min,max})=>x>=min.x-.15 && x<=max.x+.15 && z>=min.z-.15 && z<=max.z+.15)) continue;
    kept.push(x,y,z,stand.roots[i+3]);
  }
  return {area:stand.area-(stand.roots.length-kept.length)/4,roots:new Float32Array(kept)};
}
function scatterFloor(level:Level, hunt:ForestFloor, terrain:Heightfield, paths:WalkingPaths, elder?:Vec3):{area:number;roots:Float32Array} {
  if('plots' in hunt) {
    const stands=hunt.plots.map(h=>scatterFloor(level,h,terrain,paths,elder));
    const roots=new Float32Array(stands.reduce((n,s)=>n+s.roots.length,0));
    let area=0,offset=0;
    for(const stand of stands) {
      roots.set(stand.roots,offset); offset+=stand.roots.length; area+=stand.area;
    }
    return {area,roots};
  }
  const {x0,x1,z0,z1}=limits(hunt), bounds=hunt.bounds, rng=new Rng(30517);
  const rows:number[]=[], trail=paths.localMask(.15);
  // No shaft (half width .115) leans over the way. Keep the root, and turn
  // the few that would: density and every other cane are untouched.
  const verge=paths.localMask(1.25), way=paths.localMask(.12);
  function upright(x:number,z:number,r:number) {
    if(!verge(x,z)) return r;
    for(let n=0,q=r;n<64;n++,q=(q+.6180339887)%1) {
      const {x:u,z:v}=restLean(Math.fround(q));
      let clear=true;
      for(let k=1;k<=12 && clear;k++) clear=!way(x+u*k/12,z+v*k/12);
      if(clear) return q;
    }
    return r;
  }
  const discs:Disc[]=[...hunt.clearings??[],...hunt.glades??[]];
  // The maze outline extends up the cliff. Even a flat ledge a full
  // cane above its highest clearing is bare rock. Ignore trail nodes
  // beyond the climb; the separate east rim has no clearing of its own.
  const floors=discs.filter(({pos})=>insideHunt(bounds,pos.x,pos.z));
  const ceiling=floors.length ? Math.max(...floors.map(({pos})=>pos.y))+8 : Infinity;
  for(const d of level.decor) {
    if(d.kind==='stoneLantern' || d.kind==='bamboo') discs.push({pos:d.pos,radius:d.kind==='bamboo'?.52:.65*d.scale+.2});
  }
  for(const p of level.pickups??[]) discs.push({pos:p.pos,radius:1});
  const water=level.rivers.map(r=>{
    const xs=r.points.map(p=>p.x), zs=r.points.map(p=>p.y), pad=Math.max(...r.widths)/2+.15;
    return {r, left:Math.min(...xs)-pad, right:Math.max(...xs)+pad, south:Math.min(...zs)-pad, north:Math.max(...zs)+pad};
  });
  const sample={dist:0,halfWidth:0,surfaceY:0,along:0}, normal={x:0,y:0,z:0};
  const minNormal=Math.cos(35*Math.PI/180);
  const densityAt=trailDensity(level,hunt);
  // Screen the warm hillside on the south and river-side rim without
  // changing the placement sequence for the existing forest.
  const screen=elder?new Rng(52495):undefined,extra:number[]|undefined=elder?[]:undefined;
  let quarters=0, omitted=0;
  for(let pz=z0;pz<z1;pz+=8) for(let px=x0;px<x1;px+=8) {
    const endX=Math.min(px+8,x1), endZ=Math.min(pz+8,z1);
    const solid=level.solids.filter(({box:{min,max}})=>min.x<=endX+.15 && max.x>=px-.15 && min.z<=endZ+.15 && max.z>=pz-.15);
    const clear=discs.filter(({pos,radius})=>pos.x+radius>=px && pos.x-radius<=endX && pos.z+radius>=pz && pos.z-radius<=endZ);
    const rivers=water.filter(b=>b.right>=px && b.left<=endX && b.north>=pz && b.south<=endZ);
    const density=densityAt(px,pz,endX,endZ);
    function weight(x:number,z:number) {
      if(!insideHunt(bounds,x,z) || !terrain.inside(x,z)) return 0;
      let island=false;
      for(const {pos,radius,island:r} of clear) {
        const d=(pos.x-x)**2+(pos.z-z)**2;
        if(d>radius*radius) continue;
        if(!r || d>r*r) return 0;
        island=true;
      }
      if(!island && trail(x,z)) return 0;
      for(const {box:{min,max}} of solid) if(x>=min.x-.15 && x<=max.x+.15 && z>=min.z-.15 && z<=max.z+.15) return 0;
      for(const {r} of rivers) {
        const hit=riverSampleInto(r,x,z,sample);
        if(hit && hit.dist<=hit.halfWidth+.15 && terrain.height(x,z)<hit.surfaceY+.08) return 0;
      }
      if(terrain.normalInto(x,z,normal).y<minNormal) return 0;
      return island?1:density(Math.fround(x),Math.fround(z));
    }
    for(let z=pz;z<endZ;z++) for(let x=px;x<endX;x++) {
      let bestX=0,bestZ=0, count=0;
      for(let j=0;j<4;j++) {
        const u=x+.25+(j&1)*.5, v=z+.25+(j>>1)*.5;
        const w=weight(u,v);
        if(!w) continue;
        count+=w;
        if(rng.next()*count<w) { bestX=u; bestZ=v; }
      }
      quarters+=count;
      if(Math.round(quarters/4)<=rows.length/4+omitted) continue;
      const u=x+rng.range(.17,.83), v=z+rng.range(.17,.83);
      if(weight(u,v)) { bestX=u; bestZ=v; }
      const y=terrain.height(bestX,bestZ), seed=rng.next();
      // Spend the same seed and whole-root quota even on a ledge, so
      // neither the fractional remainder nor any later cane moves.
      if(y>ceiling) { omitted++; continue; }
      rows.push(bestX,y,bestZ,upright(bestX,bestZ,seed));
      if(elder && screen && extra && x>elder.x-18 && x<elder.x+14 && z>=elder.z-18 && z<elder.z+15 &&
        (z<elder.z-8 || x<elder.x-10)) {
        for(const a of [x+.22,x+.78]) {
          const b=z+(bestZ>z+.5?.19:.81);
          if(Math.hypot(a-bestX,b-bestZ)<.36 || weight(a,b)<1)continue;
          const h=terrain.height(a,b);
          if(h<=ceiling) extra.push(a,h,b,upright(a,b,screen.next()));
        }
      }
    }
  }
  return {area:(quarters+(extra?.length??0))/4-omitted, roots:new Float32Array(extra?.length?rows.concat(extra):rows)};
}
