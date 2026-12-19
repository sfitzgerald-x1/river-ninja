import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Backdrop, Level, River, Zone } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { riverSample } from '../../core/physics';
import { riverMeshes } from './pigment';
import { riverGeometry } from './river';

/** Water comes from physics; a marker only requests rows of rice in that reach.
 * The plots share a river wash instead of allocating one reflection per terrace. */
export function paddies(level:Level) {
  const plots=new Set<River>();
  for(const d of level.decor) if(d.kind==='reeds'&&d.tag==='paddy') {
    for(const r of level.rivers) {
      if(r.flow!==0||d.leg!==r.leg) continue;
      const hit=riverSample(r,d.pos.x,d.pos.z);
      if(hit&&hit.dist<=hit.halfWidth&&Math.abs(d.pos.y-hit.surfaceY)<.65) plots.add(r);
    }
  }
  return plots;
}

/** Every point in a cell is at most .425 m from its centre. Skip its grass
 * only for a tall rice clump within .55 m of that centre (<1 m combined).
 * Mark neighbours at planting time, never scan a whole terrace per cell. */
export class RiceCover {
  private readonly cols:number;
  private readonly rows:number;
  private readonly filled:Uint8Array;
  private readonly dx:number;
  private readonly dz:number;
  constructor(private readonly zone:Zone) {
    const {min,max}=zone.box;
    this.cols=Math.ceil((max.x-min.x)/.6);this.rows=Math.ceil((max.z-min.z)/.6);
    this.dx=(max.x-min.x)/this.cols;this.dz=(max.z-min.z)/this.rows;
    this.filled=new Uint8Array(this.cols*this.rows);
  }
  mark(x:number,z:number) {
    const {min}=this.zone.box;
    const col=Math.floor((x-min.x)/this.dx),row=Math.floor((z-min.z)/this.dz);
    for(let i=Math.max(0,col-2);i<=Math.min(this.cols-1,col+2);i++) {
      for(let j=Math.max(0,row-2);j<=Math.min(this.rows-1,row+2);j++) {
        const d2=(min.x+(i+.5)*this.dx-x)**2+(min.z+(j+.5)*this.dz-z)**2;
        if(d2<=.55**2) this.filled[j*this.cols+i]=1;
      }
    }
  }
  gaps(plant:(x:number,z:number)=>void) {
    const {min}=this.zone.box;
    for(let j=0;j<this.rows;j++) for(let i=0;i<this.cols;i++) if(!this.filled[j*this.cols+i])
      plant(min.x+(i+.5)*this.dx,min.z+(j+.5)*this.dz);
  }
}

export function terraceWash(plots:Set<River>,field:T.Texture,b:Backdrop) {
  const rows=Array.from(plots);
  const [mesh]=riverMeshes(rows[0],field,b);
  if(!mesh) return;
  if(rows.length>1) {
    const pieces=[mesh.geometry,...rows.slice(1).map(r=>riverGeometry(r))];
    mesh.geometry=mergeGeometries(pieces);
    for(const piece of pieces) piece.dispose();
  }
  mesh.name='village-paddies';
  return mesh;
}

export function plantRice(level:Level,plots=paddies(level)) {
  const stamps:T.Matrix4[]=[], cover=new Map<Zone,RiceCover>();
  const terrain=new Heightfield(level.terrain);
  for(const r of plots) {
    const zones=level.zones.filter(z=>z.kind==='grass'&&z.tag==='paddy'&&z.leg===r.leg);
    const bounds=new T.Box2();
    for(const p of r.points) bounds.expandByPoint(p);
    bounds.expandByScalar(Math.max(...r.widths)/2);
    for(let x=bounds.min.x+.45;x<bounds.max.x;x+=.72) for(let z=bounds.min.y+.4;z<bounds.max.y;z+=.56) {
      const hit=riverSample(r,x,z);
      if(!hit||hit.dist>hit.halfWidth-.2) continue;
      const h=terrain.height(x,z),depth=hit.surfaceY-h;
      if(depth<.015||depth>.58) continue;
      const zone=zones.find(({box:{min,max}})=>x>=min.x&&x<=max.x&&z>=min.z&&z<=max.z&&
        hit.surfaceY>=min.y&&hit.surfaceY<max.y);
      // Keep the short shoots outside the hiding volume. The tallest blade
      // in a clump comes to approximately one template unit above its root.
      const t=Math.sin(33*x+41*z);
      const height=zone?(zone.box.max.y-h+.02)*(.955+.025*t):depth+.34+.12*t;
      stamps.push(new T.Matrix4().makeRotationY(t).scale(new T.Vector3(.34,height,.34)).setPosition(x,h-.02,z));
      if(zone) {
        if(!cover.has(zone)) cover.set(zone,new RiceCover(zone));
        cover.get(zone)!.mark(x,z);
      }
    }
  }
  return {stamps,cover};
}
