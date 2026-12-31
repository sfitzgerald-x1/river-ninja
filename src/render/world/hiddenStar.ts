import * as T from 'three';
import type { Decor, Find, GameEvents, Level, Solid } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { Vec3 } from '../../core/math';
import { Forms } from './forms';

// Two brass rims, a silver bevel and a blue-black face (pale steel against
// Sakura’s dark hedge). The lower point bites into the support below the knot.
class FindForms extends Forms {
  blade(sakura=false) {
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
    const p=bevel.attributes.position, light=new T.Color('#e4f7ff'), steel=new T.Color(sakura?'#accfe1':'#263144');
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

  // The clearing is first seen from across the guard's circle. Carry a
  // broad vermilion fold over the near lip so it reads even between flashes.
  sash() {
    const rows=[ // centre x, height, depth, half-width
      [0,.012,-.18,.139],[0,.018,.12,.178],[.018,.006,.235,.17],[.032,-.068,.264,.16],
      [.018,-.22,.258,.151],[-.042,-.375,.272,.133],
    ];
    const g=new T.PlaneGeometry(1,1,4,rows.length-1), p=g.attributes.position;
    const tint=new T.BufferAttribute(new Float32Array(p.count*3),3);
    for(let i=0;i<p.count;i++) {
      const j=Math.floor(i/5), k=i%5, u=k/2-1;
      const [x,y,z,w]=rows[j], fold=[0,.019,-.003,.012,0][k];
      p.setXYZ(i,x+w*u,y+(j<3?fold:0)+(j===rows.length-1?.065*u:0),z+(j>=3?fold:0));
      const c=new T.Color(['#a30e15','#ff4322','#ed1611','#ff381b','#b51418'][k]);
      tint.setXYZ(i,c.r,c.g,c.b);
    }
    g.setAttribute('patina',tint);
    this.add(g,'#ff3820',0,0,0,1,1,1);
    g.dispose();
    this.box('#ae1411',-.01,.059,.038,.24,.077,.113,-.18);
    this.box('#ff4527',-.042,.077,.044,.085,.103,.14,.12);
    return this.geometry();
  }

  // Folded ends lie flat on the support, not suspended from the metal.
  cloth() {
    // Keep the low corners of both tilted folds above the beam.
    this.box('#9b1920',-.035,.032,0,.12,.042,.083,-.16);
    this.box('#ff4527',-.046,.038,0,.043,.058,.092,.18);
    this.yaw=-.36;
    this.box('#d42118',-.116,.012,0,.158,.019,.064);
    this.yaw=.64;
    this.box('#eb301a',-.121,.015,.012,.147,.017,.048);
    return this.geometry();
  }
}

const clearing=(s:Solid)=>s.leg===1 && s.tag==='find-stone';

// The visible front of the winter shelf is only the last 60 cm. Run the
// stone right back into the cliff but centre the cloth on that front part.
function support(s:Solid) {
  const {min:a,max:b}=s.box, winter=s.leg===4;
  const pos={x:winter?b.x-.3:(a.x+b.x)/2,y:b.y,z:(a.z+b.z)/2};
  if(clearing(s)) return {pos,yaw:0,sakura:true};
  const yaw=winter?Math.PI/2:s.tag==='cave-stone'?Math.atan2(-1.5,-1.8):Math.atan2(-10,-5);
  return {pos,yaw};
}

// Five flaking beds, tapering back into the hillside. Only the small patch
// beneath the knot stays flat; the east face splays out near the snow.
function winterShelf(s:Solid) {
  const {min:a,max:b}=s.box, {pos}=support(s);
  const g=new T.CylinderGeometry(1,1,1,13,5), p=g.attributes.position;
  const c=new T.Color(), colors=new T.BufferAttribute(new Float32Array(p.count*3),3);
  const stone=['#a4a39f','#797b80','#636772','#484c55','#767981','#54555e'];
  for(let i=0;i<p.count;i++) {
    const j=Math.round((.5-p.getY(i))*5), u=p.getX(i), v=p.getZ(i);
    const chip=Math.sin(7*u+4*v+j)*Math.cos(3*v-2*j);
    const r=[.188,.246,.268,.248,.332,.347][j]+.022*chip;
    const x=pos.x+u*(u<0?pos.x-a.x:r)+.017*v;
    const z=pos.z+v*(r-.026*u)+.018*u*Math.sin(j*3);
    const drop=[0,.056,.155,.264,.425,b.y-a.y][j];
    const y=b.y-drop+(j===0||j===5?0:.031*chip+.021*v);
    p.setXYZ(i,x,y,z);
    c.set(stone[j]).multiplyScalar(.94+.23*chip);
    colors.setXYZ(i,c.r,c.g,c.b);
  }
  g.setAttribute('patina',colors);
  return g;
}

// One uninterrupted profile: a lotus finial, five weathered eaves with
// chipped mossy lips and deep undercuts, then a plinth sunk into the path.
function gardenPagoda(d:Decor) {
  const profile:[height:number,radius:number,colour:string][]=[
    [1.67,.012,'#9e9b86'],[1.57,.058,'#706d60'],[1.54,.035,'#504f4c'],
    [1.49,.095,'#98937f'],[1.44,.055,'#686654'],
  ];
  for(let i=0;i<5;i++) {
    const y=1.425-.233*i, r=.22+.041*i;
    profile.push([y,r*.41,'#777565'],[y-.08,r*.8,'#818069'],[y-.089,r,'#727545'],
      [y-.129,r*.97,'#616254'],[y-.145,r*.45,'#343738'],[y-.23,r*.48,'#77766d']);
  }
  profile.push([.245,.265,'#999585'],[.19,.281,'#696957'],[.15,.229,'#474a43'],[.09,.306,'#7f805c'],[-.08,.334,'#585951']);
  const last=profile.length-1, g=new T.CylinderGeometry(1,1,1,8,last,false,Math.PI/8);
  const p=g.attributes.position,c=new T.Color(),colors=new T.BufferAttribute(new Float32Array(p.count*3),3);
  for(let i=0;i<p.count;i++) {
    const j=Math.round((.5-p.getY(i))*last), [y,r,colour]=profile[j];
    const x=p.getX(i),z=p.getZ(i), wear=Math.sin(4*x-2*z+j*1.4);
    const scale=r*(1+.027*wear);
    p.setXYZ(i,x*scale,y+.017*wear*r,z*scale);
    c.set(colour).multiplyScalar(1+.2*wear);
    colors.setXYZ(i,c.r,c.g,c.b);
  }
  g.setAttribute('patina',colors);
  const k=d.scale/.085;
  return g.scale(k,k,k).rotateY(d.yaw).translate(d.pos.x,d.pos.y,d.pos.z);
}

// Broad, chipped shoulders with moss spilling from the top down one side.
// Keep the blade seat level and the buried foot inside the collision box.
function clearingStone({box:{min:a,max:b}}:Solid) {
  const g=new T.CylinderGeometry(1,1,1,20,6), p=g.attributes.position;
  const tint=new T.BufferAttribute(new Float32Array(p.count*3),3);
  const moss=new T.Color('#b1bb50'), c=new T.Color();
  for(let i=0;i<p.count;i++) {
    const j=Math.round((.5-p.getY(i))*6), u=p.getX(i), v=p.getZ(i);
    const wear=Math.sin(7*u+11*v+j)*Math.cos(5*v-j);
    const radius=[.77,.94,.99,.88,.98,.9,.8][j]*(.96+.04*wear);
    const r=radius/Math.max(.8,Math.abs(u),Math.abs(v));
    const drop=[0,.06,.116,.178,.32,.47,b.y-a.y][j];
    p.setXYZ(i,(a.x+b.x+u*r*(b.x-a.x))/2,b.y-drop+(j&&j<6?.024*wear:0),(a.z+b.z+v*r*(b.z-a.z))/2);
    c.set(['#ddd5b5','#bfbda1','#918983','#655f59','#96978c','#736f61','#56504c'][j]);
    c.lerp(moss,T.MathUtils.clamp(.8+.76*u-.28*j+.64*wear,0,1)).multiplyScalar(.83+.27*wear);
    tint.setXYZ(i,c.r,c.g,c.b);
  }
  g.setAttribute('patina',tint);
  return g;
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

function flashShape(width = 1) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([
    0,1,0,-.066*width,0,0,0,-1,0,.066*width,0,0,
    -.7,0,0,0,-.085*width,0,.7,0,0,0,.085*width,0,
  ],3));
  g.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]);
  return g;
}

function wipe(index:T.BufferAttribute,start:number,count:number) {
  index.array.fill(0,start,start+count);
  index.addUpdateRange(start,count);
  index.needsUpdate=true;
}

type Placement={pos:Vec3; yaw:number};
type Blade={find:Find; glint:T.Mesh; spur:boolean; hint?:T.Mesh; index?:T.BufferAttribute; casters?:T.BufferAttribute; start:number; count:number};
type Batch=(p:Vec3, draw:(f:Forms)=>void)=>void;

/** The level drops taken finds on reload. Read permanent cloth from the
 * supports, never from the presence of a live find or an ordinary torii. */
export class FindStones {
  private readonly rests:Array<Placement & {sakura?:boolean}>=[];
  private readonly stones:Solid[]=[];
  private readonly pagodas:Decor[]=[];
  private readonly live=new Map<number,Blade>();
  /** The same, for the look at every frame. */
  private readonly glints:Blade[]=[];
  private readonly pending:Blade[]=[];
  private readonly off?:()=>void;

  constructor(level:Pick<Level,'finds'|'solids'|'decor'|'paths'>,events?:EventBus<GameEvents>) {
    let winterSpur=false;
    for(const s of level.solids) {
      if(s.tag==='winter-cave-stone') winterSpur=true;
      if(s.tag==='find-stone') this.stones.push(s);
      if(s.tag==='find-stone'||s.tag==='cave-stone') this.rests.push(support(s));
    }
    for(const d of level.decor) {
      if(d.kind==='routeMarker'&&d.tag==='find-beam') this.rests.push(d);
      if(d.kind==='pagoda'&&d.tag==='garden-pagoda') this.pagodas.push(d);
    }
    if(!level.finds?.length) return;
    const flash=flashShape(), white=new T.MeshBasicMaterial({color:0xe5f7ff,depthWrite:false});
    for(const find of level.finds) {
      // Against the lantern catch a warmer, broader reflection in the
      // brass eye. Same shader and depth test; no through-wall hint.
      const spur=winterSpur && find.id===704;
      const glint=spur
        ? new T.Mesh(flashShape(2.25), new T.MeshBasicMaterial({color:0xffe794,depthWrite:false}))
        : new T.Mesh(flash,white);
      glint.visible=false; glint.renderOrder=1;
      const item:Blade={find,glint,spur,start:0,count:0};
      // The bend hides the blade from the fork. Echo just its flash,
      // never the blade, cloth, or a second pickup, on the inbound path.
      if(find.id===702) {
        const [a,b]=level.paths?.find(p=>p.id==='left-find')?.points??[];
        const span=a&&b?Math.hypot(b.x-a.x,b.z-a.z):0;
        if(span>0) {
          const hint=item.hint=new T.Mesh(flash,new T.MeshBasicMaterial({
            color:0xe5f7ff,transparent:true,opacity:.8,depthWrite:false,
          }));
          hint.visible=false; hint.renderOrder=1;
          hint.position.lerpVectors(a,b,Math.min(1,3.7/span)).y+=1.1;
        }
      }
      this.live.set(find.id,item);
      this.glints.push(item);
    }
    this.off=events?.on('findTaken',({id})=>{
      const item=this.live.get(id);
      if(!item) return;
      const {index,casters,start,count}=item;
      if(index) {
        wipe(index,start,count);
        // Both indices end in the same tail.
        if(casters) wipe(casters,start+casters.count-index.count,count);
      }
      item.glint.visible=false;
      if(item.hint) item.hint.visible=false;
      this.live.delete(id);
      this.glints.splice(this.glints.indexOf(item),1);
    });
  }

  /** Queue last, so only the metal occupies the tail of each wall cell. */
  queue(batch:Batch,root:T.Group) {
    for(const s of this.stones) batch(s.box.min,f=>f.litter(clearing(s)?clearingStone(s):s.leg===4?winterShelf(s):stone(s)));
    for(const d of this.pagodas) batch(d.pos,f=>f.litter(gardenPagoda(d)));
    for(const {pos,yaw,sakura} of this.rests) batch(pos,f=>{
      const folds=new FindForms();
      f.litter((sakura?folds.sash():folds.cloth()).rotateY(yaw).translate(pos.x,pos.y,pos.z),true);
    });
    for(const item of this.live.values()) {
      const {find:{pos},glint,spur}=item;
      const rest=this.rests.find(({pos:p})=>Math.hypot(p.x-pos.x,p.y-pos.y,p.z-pos.z)<.02);
      // Face the eastern road and bring the flash just clear of the bevel.
      // The old winter shelf and other supports retain their original pose.
      const yaw = spur ? 1.28 : rest?.yaw ?? .65, scale = spur || rest?.sakura ? 1.45 : 1;
      if(spur) glint.position.set(0,.23,.048);
      else glint.position.set(.052,.475,.018);
      glint.position.multiplyScalar(scale).applyAxisAngle(new T.Vector3(0,1,0),yaw).add(pos);
      root.add(glint);
      if(item.hint) root.add(item.hint);
      batch(pos,f=>{
        const g=new FindForms().blade(rest?.sakura).scale(scale,scale,scale).rotateY(yaw).translate(pos.x,pos.y,pos.z);
        item.count=g.index!.count;
        this.pending.push(item);
        f.litter(g,true);
      });
    }
  }

  /** How many indices at the tail are the blades'. */
  bind(g:T.BufferGeometry) {
    const all=g.index!.count;
    let end=all;
    while(this.pending.length) {
      const item=this.pending.pop()!;
      item.index=g.index!.setUsage(T.DynamicDrawUsage); // (rewritten when the find is taken)
      item.start=end-=item.count;
    }
    return all-end;
  }

  /** The cell casts its shadow with an index of its own: a blade that is taken leaves both. */
  shade(g:T.BufferGeometry,casters:T.BufferAttribute) {
    for(const item of this.live.values()) if(item.index===g.index) item.casters=casters.setUsage(T.DynamicDrawUsage);
  }

  /** Is a find left? If not, `update` need not be called. */
  get any() { return this.glints.length>0; }

  update(camera:T.Camera,time:number) {
    for(let i=0;i<this.glints.length;i++) {
      const {find:{id},glint,hint,spur}=this.glints[i];
      const phase=(time+id*.37)%(spur ? 2.85 : 5.7);
      this.flash(camera,glint,phase,id===702?48:38,id===702);
      if(spur && glint.visible) glint.scale.multiplyScalar(1.85);
      // The camera can be another 12 m back from the fork. Cull the two
      // glints independently: the blade can be out of range at the split.
      if(hint) this.flash(camera,hint,phase,22,false);
    }
  }

  private flash(camera:T.Camera,glint:T.Mesh,phase:number,range:number,enlarge:boolean) {
    const d2=camera.position.distanceToSquared(glint.position);
    glint.visible=phase<.32 && d2<range*range;
    if(!glint.visible) return;
    const s=phase/.32, distance=Math.sqrt(d2);
    const reach=enlarge?1+T.MathUtils.smoothstep(distance,15,35):1;
    glint.scale.setScalar((.104+.006*distance)*4*s*(1-s)*reach);
    glint.quaternion.copy(camera.quaternion);
  }

  // The renderer disposes the glints with the rest of its root meshes.
  dispose() { this.off?.(); this.live.clear(); this.glints.length=0; }
}
