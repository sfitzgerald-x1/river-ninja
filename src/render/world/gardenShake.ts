import type { BufferAttribute, BufferGeometry } from 'three';
import type { GameEvents } from '../../core/contract';
import type { Vec3 } from '../../core/math';

type Sign = GameEvents['hidingSign'];
type Gathering = { sign:Sign; start:number; end:number; strength:number };
type Plant = {
  root:Vec3; start:number; end:number;
  // A crown's geometry is already merged. The two beds aren't welded until all plants are in.
  batch:BufferGeometry|'cane'|'bush'; height:number;
};
const tail=.44, radius2=3.6**2, turn=2*Math.PI;
const unit=(n:number)=>Math.min(1,Math.max(0,n));

// Three clears these after upload, not after a frame. Don't pile up duplicate
// ranges if the camera looks away or lose a pending contact deformation.
function dirty(p:BufferAttribute,start:number,count:number) {
  if(!p.updateRanges.some(r=>r.start<=start && r.start+r.count>=start+count)) p.addUpdateRange(start,count);
  p.needsUpdate=true;
}

/** The gust is a temporary layer over the actual contact pose, never an
 * impulse into the spring solver. The latter remains free to open a lane. */
export class GardenShake {
  private readonly plants:Plant[]=[];
  private readonly live=new Map<string,Gathering>();
  private readonly moving=new Map<Plant,{pos:BufferAttribute; rest:Float32Array; applied:boolean}>();
  private changed=false;
  private now=0;
  cane?:BufferGeometry;
  bush?:BufferGeometry;

  add(root:Vec3,start:number,end:number,batch:Plant['batch'],height=1) {
    this.plants.push({root,start,end,batch,height});
    this.changed=true;
  }

  push(sign:Sign,time=this.now) {
    if((sign.sign!=='wood' && sign.sign!=='bamboo') || sign.seconds<=0) return;
    const old=this.live.get(sign.hideId);
    if(old && time<old.end+tail) old.end=Math.max(old.end,time+sign.seconds);
    else {
      this.live.set(sign.hideId,{sign,start:time,end:time+sign.seconds,strength:0});
      this.changed=true;
    }
  }

  reset() {
    this.live.clear();
    this.restore();
    this.moving.clear();
  }

  // Restore exactly, before CaneMotion tests for changed shafts. This is
  // also the last write on expiry, even when the simulation skips the tail.
  restore() {
    if(!this.moving.size) return;
    for(const [{start},layer] of this.moving) if(layer.applied) {
      const {pos,rest}=layer;
      pos.array.set(rest,3*start);
      dirty(pos,3*start,rest.length);
      layer.applied=false;
    }
  }

  // Select only when the set of hides changes (or the forest loads late).
  // Keep scratch space through the gaps between bursts, not between tides.
  private select() {
    this.changed=false;
    for(const plant of this.plants) {
      const {root,batch,start,end}=plant;
      let near=false;
      for(const {sign:{at}} of this.live.values()) {
        if((root.x-at.x)**2+(root.z-at.z)**2<radius2) { near=true; break; }
      }
      if(!near) { this.moving.delete(plant); continue; }
      if(this.moving.has(plant)) continue;
      const geometry=typeof batch==='string'?this[batch]:batch;
      if(!geometry) continue;
      const pos=geometry.attributes.position as BufferAttribute;
      this.moving.set(plant,{pos,rest:new Float32Array(3*(end-start)),applied:false});
    }
  }

  update(time:number) {
    this.now=time;
    if(!this.live.size) return;
    for(const [key,g] of this.live) {
      if(time>=g.end+tail) { this.live.delete(key); this.changed=true; continue; }
      g.strength=Math.max(g.strength,unit((time-g.start)/(g.end-g.start)));
    }
    if(!this.live.size) { this.moving.clear(); return; }
    if(this.changed) this.select();
    for(const [plant,layer] of this.moving) {
      const {root,start,end,batch,height}=plant;
      let x=0,z=0;
      for(const {sign:{at,exit},start:birth,end:release,strength} of this.live.values()) {
        const d2=(root.x-at.x)**2+(root.z-at.z)**2;
        if(d2>=radius2) continue;
        const age=time-birth,left=release-time;
        // A shove across the exit line, recoil, a gap, then another shove.
        // Each root lags a little. A prolongation never rewinds the beat.
        const seed=Math.sin(root.x*17+root.z*5);
        const beat=age*1.74+.045*seed;
        const pulse=Math.max(unit((strength-.65)*5),unit(.57+1.18*Math.sin(turn*beat)));
        const power=(.48+.52*strength)*unit(age*10)*unit(1+left/tail)**2*unit((radius2-d2)/6);
        const phase=beat*turn*(batch==='cane'?3:2);
        const angle=Math.atan2(exit.z-at.z,exit.x-at.x)+Math.PI/2+.48*seed;
        const kick=pulse*power*Math.sin(phase),cross=pulse*power*.36*Math.sin(phase*.5);
        x+=kick*Math.cos(angle)-cross*Math.sin(angle);
        z+=kick*Math.sin(angle)+cross*Math.cos(angle);
      }
      if(!x&&!z) continue;
      const {pos,rest}=layer;
      layer.applied=true;
      const atlas=typeof batch!=='string' && batch.attributes.forkHeight ? batch.attributes.uv : undefined;
      rest.set(pos.array.subarray(3*start,3*end));
      for(let i=start,j=0;i<end;i++,j+=3) {
        const rise=Math.max(0,rest[j+1]-root.y);
        // Rigid pivot from the foot, not the bowed profile for body contact.
        // The offline stand shares one atlas with wood: only move its fans.
        const weight=batch==='cane'?rise*Math.min(.19,1.18/height):batch==='bush'?Math.min(.48,.63*rise):
          atlas && atlas.getX(i)<=.15?0:.34+.47*unit(rise/9);
        pos.setX(i,rest[j]+x*weight);pos.setZ(i,rest[j+2]+z*weight);
      }
      dirty(pos,3*start,rest.length);
    }
  }
}
