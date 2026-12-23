import * as T from 'three';
import type { Level, Solid } from '../../core/contract';
import type { Heightfield } from '../../core/terrain';
import type { Vec3 } from '../../core/math';
import type { WalkingPaths } from './paths';
import { Rng } from '../../core/math';
import { Strokes } from './trees';

const V=T.Vector3;
const culms=['#243737','#566144','#475547','#354c45','#374a43','#6d7859'];

/** Stagger the otherwise identical (scale 1, yaw 0) loop crowns. Keep the
 * authored feet, the live cane springs and the dirt corridor intact. */
export function loopGrove(level:Level, terrain:Heightfield, paths:WalkingPaths,
  plant:(kind:'bamboo'|'sasa'|'thicket',p:Vec3,scale:number,yaw:number,seed:number)=>void) {
  const r=new Rng(0x54ce), shelf:Vec3[]=[];
  const tuft=(x:number,z:number,scale:number)=>plant('sasa',{x,y:terrain.height(x,z),z},scale,r.range(0,6.28),r.int(0,65535));
  // The shelf reaches beyond the outside row on the southwest hairpin.
  // These are yielding shoots like the verges, never extra trunk solids.
  for(const d of level.decor) if(d.kind==='bamboo' && d.pos.x<-48 && d.pos.z<610 && d.pos.z>592) shelf.push(d.pos);
  for(let i=0;i<140;i++) {
    const x=r.range(-62,-50),z=r.range(594,608),y=terrain.height(x,z);
    if(terrain.normal(x,z).y<.88 || paths.overlaps(x,z,1.15) || shelf.some(p=>Math.hypot(x-p.x,z-p.z)<1.35)) continue;
    const p={x,y,z}; shelf.push(p);
    plant('bamboo',p,r.range(1,1.53),r.range(0,6.28),r.int(0,65535));
    tuft(x,z,r.range(.53,1.37));
  }
  // Use each real hide, not a nominal fight centre. Two flanks and a
  // denser screen towards the trigger, on the hide's own level ground.
  for(const e of level.spawns.enemies) if(e.leg===4 && e.ambush && e.ambush.at.x<0 && e.ambush.at.z>607) {
    const {x,y,z}=e.pos, a=Math.atan2(e.ambush.at.x-x,e.ambush.at.z-z);
    for(let k=-1;k<=1;k++) {
      const angle=a+k*.99, px=x+Math.sin(angle),pz=z+Math.cos(angle),py=terrain.height(px,pz);
      if(Math.abs(py-y)<.55) {
        // Heavies wait in plain sight. Keep their seed draws so later hides and grass don't move.
        const seed=r.int(0,65535);
        if(e.class!=='heavy') plant('thicket',{x:px,y:py,z:pz},2.25,angle,seed);
      }
    }
  }
  for(const d of level.decor) if(d.tag==='cane forest' && d.leg===4 && d.pos.x<0 && d.pos.z>590) {
    const {x,z}=d.pos;
    const weight=Math.sin(x*.68+z*.36)+Math.cos(z*1.23-x*.38);
    if(weight>.15) tuft(x,z,r.range(.65,1.03)+.23*weight);
  }
  for(const {tag,box:{min,max}} of level.solids) if(tag==='forest-palisade') {
    for(let x=min.x;x<max.x;x+=r.range(.24,.61)) for(const side of [-1,1])
      tuft(x,(side<0?min.z:max.z)+side*r.range(.16,.49),r.range(.52,1.46));
  }
}

/** A living barrier, not boards or a flat cap. The three staggered ranks of
 * heartwood overlap through the lip. Only the wild shoots and snow-heavy
 * crowns splay outwards. No ordinary grove spring can part the solid. */
export function caneBarrier(s:Solid) {
  const {min,max}=s.box, r=new Rng(Math.round(min.x*100)^0x3715);
  const brush=new Strokes(true,new Rng(Math.round(max.x*100)^0xa3d5));
  const n=Math.ceil((max.x-min.x)/.204), pitch=(max.x-min.x)/n;
  const base=min.y-.1;
  for(let row=0;row<3;row++) for(let i=0;i<n;i++) {
    const x=min.x+(i+.5)*pitch+r.range(-.009,.009);
    const z=T.MathUtils.lerp(min.z,max.z,(row+.5)/3)+r.range(-.012,.012);
    const heart=row===1, height=max.y+r.range(.04,heart?1.6:.95);
    const root=new V(x,base,z), node=new V(x,height,z);
    const color=heart?'#263535':r.pick(['#304438','#253a32','#3a4940','#485041']);
    brush.stem(root,node,r.range(.161,.177),.16,color,8);
    if(heart && i%3) continue;
    const side=row===0?-1:1;
    const tip=node.clone().add(new V(r.range(-.94,.94),r.range(.78,3.6),side*r.range(.08,1.08)));
    brush.stem(node,tip,.116,.012,color,5);
    // Clusters emerge at different heights; let the snow settle on one
    // broad blade above the dark hooked leaves of the spray.
    for(let j=0;j<5;j++) {
      const p=j<2 ? root.clone().lerp(node,r.range(.24,.96)) : node.clone().lerp(tip,(j-2)*.34);
      const a=side*r.range(.2,2.94), span=r.range(.49,1.2)*(j===4?.64:1);
      const end=p.clone().add(new V(span*Math.cos(a),r.range(-.08,.35),span*Math.sin(a)));
      brush.stem(p,end,.023,.008,'#415343',3);
      for(let k=-2;k<=2;k++) {
        const angle=a+k*.55, reach=r.range(.34,.73);
        const b=end.clone().add(new V(reach*Math.cos(angle),-reach*r.range(.21,.98),reach*Math.sin(angle)));
        brush.blade(end,b,angle,.061,r.pick(culms));
      }
      if(r.next()<.72) brush.blade(p,end,a,.19,'#becfda');
    }
  }
  // Independent shoots, knots and pale sheaths break the straight edge at
  // eye height. Keep the feet tight to the two faces of the collider.
  for(const side of [-1,1]) for(let i=0;i<n;i++) {
    const x=min.x+(i+r.range(.12,.88))*pitch;
    const z=(side<0?min.z:max.z)+side*r.range(.04,.14);
    const foot=new V(x,base,z), radius=r.range(.052,.109);
    const tip=foot.clone().add(new V(r.range(-.64,.64),r.range(2.7,8),side*r.range(.12,.72)));
    brush.stem(foot,tip,radius,.035,r.pick(['#668060','#758451','#587757','#82936b']));
    const step=r.range(.65,1.14),length=tip.y-foot.y;
    for(let h=r.range(.46,1.1);h<length;h+=step) {
      const p=foot.clone().lerp(tip,h/length), w=T.MathUtils.lerp(radius,.035,h/length)+.01;
      brush.stem(p,p.clone().add(new V(0,.002,0)),w,w*.95,'#9aab85',5);
      if(r.next()<.35) for(let k=-1;k<=1;k++) {
        const a=side*(1.5+.97*k), d=r.range(.23,.67);
        brush.blade(p,p.clone().add(new V(d*Math.cos(a),r.range(-.24,.12),d*Math.sin(a))),a,.046,r.pick(culms));
      }
    }
  }
  return brush.finish();
}
