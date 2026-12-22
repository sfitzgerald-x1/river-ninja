import * as T from 'three';
import type { Find, GameEvents, Level, Solid } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { Vec3 } from '../../core/math';
import { Forms } from './forms';

// Keep the eye open: two fine brass rims, a blue-black face and a silver
// bevel. The lower point bites into the stone (or timber) below the knot.
class FindForms extends Forms {
  blade() {
    const face=new T.Shape();
    for(let i=0;i<4;i++) {
      const a=i*Math.PI/2,c=Math.cos(a),s=Math.sin(a);
      if(!i) face.moveTo(.29,0); else face.lineTo(.29*c,.29*s);
      face.lineTo(.106*c-.042*s,.106*s+.042*c);
      face.lineTo(.069*c-.095*s,.069*s+.095*c);
    }
    face.closePath();
    face.holes.push(new T.Path().absarc(0,0,.037,0,Math.PI*2,true));
    const bevel=new T.ExtrudeGeometry(face,{depth:.013,bevelSegments:1,bevelSize:.014,bevelThickness:.007,curveSegments:7});
    const p=bevel.attributes.position, light=new T.Color('#e4f7ff'), steel=new T.Color('#263144');
    const wash=new T.BufferAttribute(new Float32Array(p.count*3),3);
    for(let i=0;i<p.count;i++) {
      const c=Math.abs(p.getZ(i)-.0065)>.012?steel:light;
      wash.setXYZ(i,c.r,c.g,c.b);
    }
    bevel.setAttribute('patina',wash);
    this.add(bevel,'#263144',0,.203,-.0065,1,1,1,-.19);
    bevel.dispose();
    const eye=new T.TorusGeometry(.042,.007,4,16);
    for(const side of [-1,1]) this.add(eye,'#deb372',0,.203,side*.015,1,1,1);
    eye.dispose();
    return this.geometry();
  }

  // Folded ends lie flat on the support, not suspended from the metal.
  cloth() {
    this.box('#9b1920',-.035,.027,0,.12,.042,.083,-.16);
    this.box('#ff4527',-.046,.033,0,.043,.058,.092,.18);
    this.yaw=-.36;
    this.box('#d42118',-.116,.012,0,.158,.019,.064);
    this.yaw=.64;
    this.box('#eb301a',-.121,.015,.012,.147,.017,.048);
    return this.geometry();
  }
}

// The visible front of the winter shelf is only the last 60 cm. Run the
// stone right back into the cliff but centre the cloth on that front part.
function support(s:Solid) {
  const {min:a,max:b}=s.box, winter=s.leg===4;
  const pos={x:winter?b.x-.3:(a.x+b.x)/2,y:b.y,z:(a.z+b.z)/2};
  const yaw=winter?Math.PI/2:s.tag==='cave-stone'?Math.atan2(-1.5,-1.8):Math.atan2(-10,-5);
  return {pos,yaw};
}

function stone({box:{min:a,max:b}}:Solid) {
  const g=new T.CylinderGeometry(1,1,1,8,3), p=g.attributes.position;
  const c=new T.Color(), colors=new T.BufferAttribute(new Float32Array(p.count*3),3);
  for(let i=0;i<p.count;i++) {
    const j=Math.round((.5-p.getY(i))*3), u=p.getX(i), v=p.getZ(i);
    const inset=[.84,1,.98,.88][j];
    const x=Math.sign(u)*Math.min(1,Math.abs(u)*1.04)*inset;
    const z=Math.sign(v)*Math.min(1,Math.abs(v)*.93)*inset;
    const y=[b.y,b.y-.077+.019*u,b.y-.18-.024*v,a.y][j];
    p.setXYZ(i,(a.x+b.x+x*(b.x-a.x))/2,y,(a.z+b.z+z*(b.z-a.z))/2);
    c.set(['#baa888','#807664','#4b4946','#685748'][j]);
    colors.setXYZ(i,c.r,c.g,c.b);
  }
  g.setAttribute('patina',colors);
  return g;
}

function flashShape() {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([
    0,1,0,-.066,0,0,0,-1,0,.066,0,0,
    -.7,0,0,0,-.085,0,.7,0,0,0,.085,0,
  ],3));
  g.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]);
  return g;
}

type Placement={pos:Vec3; yaw:number};
type Blade={find:Find; glint:T.Mesh; index?:T.BufferAttribute; start:number; count:number};
type Batch=(p:Vec3, draw:(f:Forms)=>void)=>void;

/** The level drops taken finds on reload. Read permanent cloth from the
 * supports, never from the presence of a live find or an ordinary torii. */
export class FindStones {
  private readonly rests:Placement[]=[];
  private readonly stones:Solid[]=[];
  private readonly live=new Map<number,Blade>();
  private readonly pending:Blade[]=[];
  private readonly off?:()=>void;

  constructor(level:Pick<Level,'finds'|'solids'|'decor'>,events?:EventBus<GameEvents>) {
    for(const s of level.solids) {
      if(s.tag==='find-stone') this.stones.push(s);
      if(s.tag==='find-stone'||s.tag==='cave-stone') this.rests.push(support(s));
    }
    for(const d of level.decor) if(d.kind==='routeMarker'&&d.tag==='find-beam') this.rests.push(d);
    if(!level.finds?.length) return;
    const flash=flashShape(), white=new T.MeshBasicMaterial({color:0xe5f7ff,depthWrite:false});
    for(const find of level.finds) {
      const glint=new T.Mesh(flash,white);
      glint.visible=false; glint.renderOrder=1;
      this.live.set(find.id,{find,glint,start:0,count:0});
    }
    this.off=events?.on('findTaken',({id})=>{
      const item=this.live.get(id);
      if(!item) return;
      const {index,start,count}=item;
      if(index) {
        index.array.fill(0,start,start+count);
        index.addUpdateRange(start,count);
        index.needsUpdate=true;
      }
      item.glint.visible=false;
      this.live.delete(id);
    });
  }

  /** Queue last, so only the metal occupies the tail of each wall cell. */
  queue(batch:Batch,root:T.Group) {
    for(const s of this.stones) batch(s.box.min,f=>f.litter(stone(s)));
    for(const {pos,yaw} of this.rests) batch(pos,f=>{
      f.litter(new FindForms().cloth().rotateY(yaw).translate(pos.x,pos.y,pos.z),true);
    });
    for(const item of this.live.values()) {
      const {find:{pos},glint}=item;
      const rest=this.rests.find(({pos:p})=>Math.hypot(p.x-pos.x,p.y-pos.y,p.z-pos.z)<.02);
      const yaw=rest?.yaw??.65;
      glint.position.set(.052,.475,.018).applyAxisAngle(new T.Vector3(0,1,0),yaw).add(pos);
      root.add(glint);
      batch(pos,f=>{
        const g=new FindForms().blade().rotateY(yaw).translate(pos.x,pos.y,pos.z);
        item.count=g.index!.count;
        this.pending.push(item);
        f.litter(g,true);
      });
    }
  }

  bind(g:T.BufferGeometry) {
    let end=g.index!.count;
    while(this.pending.length) {
      const item=this.pending.pop()!;
      item.index=g.index!;
      item.start=end-=item.count;
    }
  }

  update(camera:T.Camera,time:number) {
    for(const [id,{glint}] of this.live) {
      const phase=(time+id*.37)%5.7, d2=camera.position.distanceToSquared(glint.position);
      glint.visible=d2<38*38 && phase<.32;
      if(!glint.visible) continue;
      const s=phase/.32;
      glint.scale.setScalar((.104+.006*Math.sqrt(d2))*4*s*(1-s));
      glint.quaternion.copy(camera.quaternion);
    }
  }

  // The renderer disposes the glints with the rest of its root meshes.
  dispose() { this.off?.(); this.live.clear(); }
}
