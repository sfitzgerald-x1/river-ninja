import { BODY_SIZE, type Solid } from '../../core/contract';
import type { PhysicsWorld } from '../../core/physics';
import { Forms } from '../../render/world/forms';

/** Probe the final baked vertices, including the hips, rolled seams and fascia.
 * For an axis-aligned box the player's supported XZ region is convex: if all
 * three corners of a tile triangle land, its edges and interior land too. */
export function palaceDrops(s:Solid, physics:PhysicsWorld) {
  class Rings extends Forms {
    rings:number[][]=[];
    protected override recordRoof(start:number) {
      this.rings.push(this.indices.slice(start));
    }
  }
  const forms=new Rings();
  forms.palaceCourt=true;
  forms.solid(s);
  const geo=forms.geometry(), p=geo.attributes.position;
  const {min,max}=s.box;
  // HEAD 1 Journey court y=30. Movement's maximum standing height of
  // 35 m + 6.61 m kit gain + 0.8 m margin, rounded to 42.4.
  const ceiling=42.4;
  const extent=(x:number,z:number)=>Math.max(x-max.x,min.x-x,z-max.z,min.z-z,0);
  let reachableTrim=0;
  for(let i=0;i<p.count;i++) if(p.getY(i)<=ceiling)
    reachableTrim=Math.max(reachableTrim,extent(p.getX(i),p.getZ(i)));
  const rings=forms.rings.map(indices=>{
    const sites=new Map<string,{x:number;y:number;z:number}>();
    let reach=0,lowest=Infinity;
    for(const i of indices) {
      const x=p.getX(i),z=p.getZ(i),y=p.getY(i),key=`${x},${z}`;
      reach=Math.max(reach,extent(x,z));lowest=Math.min(lowest,y);
      if((sites.get(key)?.y??Infinity)>y) sites.set(key,{x,y,z});
    }
    let landed=0,unreachable=0,misses=0;
    for(const {x,z} of sites.values()) {
      const body={...BODY_SIZE.player,pos:{x,y:max.y+.15,z},vel:{x:0,y:-18,z:0}};
      const hit=physics.moveAndCollide(body,1/60);
      if(hit.grounded && hit.groundSolid===s && body.pos.y>=max.y-.001) landed++;
      // Only exempt a whole tier above the ceiling, never the higher end
      // of an inclined tile which crosses it.
      else if(lowest>ceiling) unreachable++;
      else misses++;
    }
    return {reach,lowest,drops:sites.size,landed,unreachable,misses};
  });
  geo.dispose();
  return {reachableTrim,rings};
}
