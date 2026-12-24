import * as T from 'three';
import type { CharacterView, GameEvents, ProjectileView, River, Solid } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { Rng, type Vec3 } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { moatStrip } from './confluence';
import { koiInk } from './koiInk';
import { Shoal, swimLane } from './shoal';

function spawn(r:River,terrain:Heightfield,solids:readonly Solid[]) {
  const lane=swimLane(r,terrain,solids);
  if(!lane.homes.length) return;
  const {x0,z0,x1,z1,y}=lane;
  const bounds=new T.Box3(new T.Vector3(x0,y,z0),new T.Vector3(x1,y,z1));
  const rng=new Rng(137);
  const groups=lane.homes.map(point=>new Shoal(lane,point,rng));
  const ink=koiInk(bounds,groups.reduce((n,s)=>n+s.fish.length,0));
  return {lane,bounds,groups,...ink};
}

/** Purely visual. The world's normal root disposal owns the mesh and ink. */
export class Koi {
  readonly pools:NonNullable<ReturnType<typeof spawn>>[]=[];
  private readonly vp=new T.Matrix4();
  private readonly frustum=new T.Frustum();
  private readonly offEvents:(()=>void)[]=[];
  private readonly shots=new Map<number,Vec3>();
  constructor(root:T.Group,rivers:readonly River[],terrain:Heightfield,solids:readonly Solid[],events?:EventBus<GameEvents>) {
    for(const r of rivers) {
      if(moatStrip(r,'east')||moatStrip(r,'ring')) continue;
      const pool=spawn(r,terrain,solids);
      if(pool) { this.pools.push(pool); root.add(pool.mesh); }
    }
    if(events&&this.pools.length) this.offEvents.push(
      events.on('splash',({pos})=>{
        for(const {lane,groups} of this.pools) if(Math.abs(pos.y-lane.y)<.5)
          for(const s of groups) s.scare(pos.x,pos.z,6);
      }),
      events.on('throw',({kind,projectileId,pos})=>{
        if(!kind||kind==='shuriken'||kind==='arrow') this.shots.set(projectileId,{...pos});
      }),
      events.on('projectileImpact',({projectileId,pos})=>{
        this.crossing(this.shots.get(projectileId),pos);
        this.shots.delete(projectileId);
      }),
    );
  }
  off() { for(const fn of this.offEvents) fn(); this.shots.clear(); }
  // The impact is often on the bed metres beyond entry. Intersect the last
  // visible flight segment, including a throw and hit in the same frame.
  private crossing(from:Vec3|undefined,to:Vec3) {
    for(const {lane,groups} of this.pools) {
      if(to.y>lane.y+.01||from&&from.y<=lane.y) continue;
      const t=from&&from.y>to.y ? Math.min(1,(from.y-lane.y)/(from.y-to.y)):1;
      const x=from?from.x+(to.x-from.x)*t:to.x,z=from?from.z+(to.z-from.z)*t:to.z;
      if(lane.open(x,z)) for(const s of groups) s.scare(x,z,5);
    }
  }
  update(camera:T.PerspectiveCamera,dt:number,actors?:readonly CharacterView[],projectiles?:readonly ProjectileView[]) {
    if(!this.pools.length) return;
    if(projectiles?.length||this.shots.size) {
      for(const p of projectiles??[]) if(!p.stuck&&(p.kind==='arrow'||p.kind==='shuriken')) {
        const last=this.shots.get(p.id);
        this.crossing(last,p.pos);
        if(last) {last.x=p.pos.x;last.y=p.pos.y;last.z=p.pos.z;}
        else this.shots.set(p.id,{...p.pos});
      }
      for(const id of this.shots.keys()) if(!projectiles?.some(p=>p.id===id&&!p.stuck)) this.shots.delete(id);
    }
    const eye=camera.position;
    let checked=false;
    for(const {mesh,groups,bounds,lane,strokes} of this.pools) {
      mesh.visible=false;
      if(eye.y<=lane.y||bounds.distanceToPoint(eye)>24) continue;
      if(!checked) {
        this.frustum.setFromProjectionMatrix(this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
        checked=true;
      }
      if(!this.frustum.intersectsBox(bounds)) continue;
      let i=0;
      for(const s of groups) {
        if(!s.near(eye.x,eye.z,29)) continue;
        if(dt>0) {
          if(actors) for(const a of actors) {
            if(a.hp<=0||a.presence===0||Math.abs(a.pos.y-lane.y)>3.5) continue;
            s.scare(a.pos.x,a.pos.z,a.pos.y<lane.y+.08?5.5:4);
          }
          s.swim(Math.min(dt,.04));
        }
        for(const f of s.fish) {
          if((eye.x-f.x)**2+(eye.z-f.z)**2+(eye.y-lane.y)**2>24*24) continue;
          const a=strokes.array,k=i*12;
          a[k]=f.x; a[k+1]=f.z; a[k+2]=Math.cos(f.angle); a[k+3]=Math.sin(f.angle);
          a[k+4]=f.size; a[k+5]=f.phase; a[k+6]=f.pigment; a[k+7]=s.rush;
          a[k+8]=f.rx; a[k+9]=f.rz; a[k+10]=f.ring; a[k+11]=.17+.055*(1-f.ring);
          i++;
        }
      }
      mesh.geometry.instanceCount=i;
      if(i>0) { mesh.visible=true; strokes.needsUpdate=true; }
    }
  }
}
