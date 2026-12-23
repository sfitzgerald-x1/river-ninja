import * as T from 'three';
import type { Decor, Level } from '../../core/contract';
import type { Strokes } from './trees';

// Only the authored crescents in the ambush patches. Ordinary shrubs
// still use the small-plant LOD and conservative road clearance.
export function screenPlant(level: Level,d: Decor) {
  return d.kind==='grass' && d.tag==='shrub' && d.scale>=2 && level.spawns.enemies.some(e=>
    e.ambush && Math.hypot(e.pos.x-d.pos.x,e.pos.z-d.pos.z)<2);
}

/** Dark wet centres under fans and pointed cane leaves. The opaque
 * centres share the same silhouette at both LODs. */
export function ambushScreen(s: Strokes) {
  const r=s.detail, palette=['#57684e','#778250','#46604c','#849464','#668362'];
  for(let j=0;j<10;j++) {
    const a=j*2.4, y=.05+j*.095;
    // The authored yaw points toward the road. Let the back leaves
    // lean into the crescent so grazing views can't see past the ends.
    const center=new T.Vector3(.024*Math.sin(a),y,.024*Math.cos(a)-.136);
    s.pad(center,.372,.277,.385,'#384e3a',10);
  }
  for(let k=0;k<(s.near?57:25);k++) {
    const t=k*2.4, radius=r.range(.264,.396), y=r.range(.04,1);
    const p=new T.Vector3(radius*Math.sin(t),y,radius*Math.cos(t)-.107);
    s.fan(p,r.range(.112,.21),r.pick(palette),-t,r.range(.45,1.52));
    if(!s.near) continue;
    for(let i=-2;i<=2;i++) {
      const b=t+i*.51, len=r.range(.094,.25);
      const tip=p.clone().add(new T.Vector3(len*Math.sin(b),r.range(-.15,.056),len*Math.cos(b)));
      s.blade(p,tip,Math.PI/2-b,r.range(.015,.033),r.pick(palette));
    }
  }
}
