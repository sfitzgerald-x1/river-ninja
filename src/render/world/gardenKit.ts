import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { TollKit } from './toll';

const red='#c7301c', pitch='#291e25', cinnabar='#982418', gold='#e29f42', iron='#312730';
const bud=new T.SphereGeometry(.5,8,5), stud=new T.IcosahedronGeometry(.5);
export const courtStone='#757984', gardenRock='#606571';

/** Draw the eight outer corners of the intersecting cover boxes as one
 * broken stone. No pair of overlapping flat caps, even on level ground. */
function rockShell(a:Solid,b:Solid) {
  const low=a===b, r=new Rng(a.id), A=a.box,B=b.box;
  const [wide,deep]=A.max.x-A.min.x>B.max.x-B.min.x?[A,B]:[B,A];
  const x0=wide.min.x,x1=wide.max.x,z0=deep.min.z,z1=deep.max.z;
  const x=(x0+x1)/2,z=(z0+z1)/2,y=Math.min(A.min.y,B.min.y),h=Math.max(A.max.y,B.max.y)-y;
  const inset=low?.16:.09;
  const outline=[[x0,wide.min.z+inset],[deep.min.x+inset,z0],[deep.max.x-inset,z0],[x1,wide.min.z+inset],
    [x1,wide.max.z-inset],[deep.max.x-inset,z1],[deep.min.x+inset,z1],[x0,wide.max.z-inset]];
  const xyz:number[]=[],tri:number[]=[];
  // Lean the shoulders into a rounded crown. Broaden only the skirt of
  // cover stones, by less than 40 cm; the bank stones keep their footprint.
  const n=outline.length*2, lean=r.range(-.22,.22),tilt=r.range(-.17,.17);
  for(let i=0;i<n;i++) {
    const j=i>>1,[u,v]=outline[j],[u1,v1]=outline[(j+1)%outline.length];
    const dx=(i%2?(u+u1)/2:u)-x, dz=(i%2?(v+v1)/2:v)-z;
    const foot=1+(low?0:r.range(.24,.39)/Math.hypot(dx,dz));
    const shoulder=r.range(.75,.91), cut=r.range(.36,.49), shift=low?0:1;
    xyz.push(dx*foot,0,dz*foot,
      dx*(foot-.02),h*r.range(.29,.42),dz*(foot-.02),
      dx*shoulder+lean*.6*shift,h*r.range(.61,.78),dz*shoulder+tilt*.6*shift,
      dx*cut+lean*shift,h*r.range(.92,.985),dz*cut+tilt*shift);
    const k=i*4,l=(i+1)%n*4;
    for(let m=0;m<3;m++) tri.push(k+m,k+m+1,l+m,l+m,k+m+1,l+m+1);
    tri.push(k+3,n*4,l+3);
  }
  xyz.push(0,h,0);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  return {g:g.setIndex(tri),x,y,z};
}

export abstract class GardenKit extends TollKit {
  protected gardenFloor:number=plan.floor;
  private readonly rocks=new Map<Solid,Solid>();
  private deck?:Solid;
  private bridgeRail?:Solid;
  private springY=0;
  protected fitGarden(walls:readonly Solid[]) {
    this.rocks.clear();
    const rocks=walls.filter(s=>s.tag==='garden-rock');
    for(const a of rocks) {
      if(this.rocks.has(a)) continue;
      const {min,max}=a.box;
      const other=rocks.find(b=>b!==a && !this.rocks.has(b) && b.box.min.x<max.x && b.box.max.x>min.x && b.box.min.z<max.z && b.box.max.z>min.z);
      this.rocks.set(a,other??a);
      if(other) this.rocks.set(other,a);
    }
    const deck=walls.filter(s=>s.tag==='garden-bridge').sort((a,b)=>a.box.min.z-b.box.min.z);
    this.deck=deck[Math.floor(deck.length/2)];
    this.bridgeRail=walls.find(s=>s.tag==='garden-bridge-rail');
    this.springY=deck.length>1 ? deck[0].box.max.y : this.gardenFloor;
  }

  protected gardenPiece(s:Solid,w:number,h:number,d:number) {
    switch(s.tag) {
      case 'garden-little-bridge': this.littlePlank(w,h,d); break;
      case 'garden-step-stone': this.streamStone(w,h,d); break;
      case 'garden-bridge': if(s===this.deck) this.arch(); break;
      case 'garden-bridge-rail': case 'garden-lantern': break; // arch and stoneLantern decor own the skins
      case 'garden-rock': case 'garden-stone': {
        const other=this.rocks.get(s)??s;
        if(other.id<s.id) break;
        const {g,x,y,z}=rockShell(s,other);
        this.origin.set(x,y,z);
        this.add(g,gardenRock,0,0,0,1,1,1);
        g.dispose();
        break;
      }
      case 'berserker-gate': this.leaf(w,h,d); break;
      default: return false;
    }
    return true;
  }

  // Shear the boards along the stream bank, rather than turning each
  // box: adjacent edges meet and every tread keeps its collision height.
  private littlePlank(w:number,h:number,d:number) {
    const {from,to}=plan.littleBridge, grade=(to[1]-from[1])/(to[0]-from[0]);
    const plank=(color:string,z:number,y:number,width:number,thick:number,depth:number)=>{
      const g=new T.BoxGeometry(width,thick,depth),p=g.attributes.position;
      for(let i=0;i<p.count;i++) p.setZ(i,p.getZ(i)+grade*p.getX(i));
      this.add(g,color,0,y,z,1,1,1);g.dispose();
    };
    plank(pitch,0,h-.104,w,.092,d-.344);
    plank('#956347',0,h-.029,w-.018,.058,d);
    for(const sign of [-1,1]) {
      plank(cinnabar,sign*(d/2-.112),h-.103,w,.09,.12);
      this.add(stud,iron,0,h,sign*(d/2-.112),.055,.012,.055);
    }
  }

  // Broad flat footing almost to the edge, with a broken bevel down to
  // the water. No sloped or pointed crown under a running character.
  private streamStone(w:number,h:number,d:number) {
    const g=new T.CylinderGeometry(.45,.51,1,9,2,false,this.origin.x*3),p=g.attributes.position;
    for(let i=0;i<p.count;i++) if(p.getY(i)===0) p.setY(i,.5-.068/h);
    this.add(g,gardenRock,0,h/2,0,w,h,d);
    g.dispose();
  }

  /** Bend each longitudinal timber as a single strip. The parabola passes
   * through the tread centres; the two half planks beyond them lie flat. */
  private arch() {
    const {x0,x1,z0,z1,crown}=plan.bridge, run=z1-z0, width=x1-x0;
    const {min,max}=this.deck!.box, step=max.z-min.z, thick=max.y-min.y;
    const rail=this.bridgeRail?.box, wide=rail?rail.max.x-rail.min.x:.2, high=rail?rail.max.y-rail.min.y:.7;
    const rise=this.gardenFloor+crown-this.springY;
    this.origin.set((x0+x1)/2,this.gardenFloor,(z0+z1)/2);
    const height=(z:number)=>crown-rise*Math.min(1,(2*z/(run-step))**2);
    const curve=(color:string,x:number,y:number,w:number,h:number)=>{
      const g=new T.BoxGeometry(w,h,run,1,1,Math.round(run/step)*2),p=g.attributes.position;
      for(let i=0;i<p.count;i++) p.setY(i,p.getY(i)+height(p.getZ(i)));
      this.add(g,color,x,y,0,1,1,1);g.dispose();
    };
    curve(pitch,0,-thick*.68,width,thick*.64);
    const n=Math.round(run/step)*2;
    for(let i=0;i<n;i++) {
      const a=run*(i/n-.5),b=a+run/n;
      const plank=new T.BoxGeometry(width,thick*.36,run/n),p=plank.attributes.position;
      for(let j=0;j<p.count;j++) p.setY(j,p.getY(j)+height(p.getZ(j)>0?b:a));
      this.add(plank,i%3?'#924137':'#a74b32',0,-thick*.18,(a+b)/2,1,1,1);plank.dispose();
    }
    for(const side of [-1,1]) {
      const x=side*(width-wide)/2;
      curve(cinnabar,x,.071,wide,.142);
      curve(red,x,.31,wide*.52,.07);
      curve(red,x,high-.088,wide*.78,.116);
      curve(pitch,x,high-.015,wide,.03);
      const count=Math.ceil(run/2.1);
      for(let i=0;i<=count;i++) {
        const z=(run-.35)*(i/count-.5),y=height(z);
        // Mortise the uprights into the rails. Keep both end faces inside
        // the timbers on the steepest incline; fit each cap to that incline.
        this.box(red,x,y+high*.5,z,wide+.038,high-.154,.18);
        const cap=(color:string,base:number,w:number,h:number)=>{
          const g=new T.BoxGeometry(w,h,w),p=g.attributes.position;
          for(let j=0;j<p.count;j++) p.setY(j,p.getY(j)+height(z+p.getZ(j)));
          this.add(g,color,x,high+base,z,1,1,1);g.dispose();
        };
        cap(iron,.029,wide+.06,.058);
        cap('#76563d',.07,wide+.06,.024);
        this.add(bud,gold,x,y+high+.159,z,.163,.187,.163);
      }
    }
  }

  // Each leaf carries its own straps, bosses and half of the centre seam.
  // Its removal opens exactly that half of the built recess.
  private leaf(w:number,h:number,d:number) {
    this.yaw=-Math.PI/2;
    const side=Math.sign(this.origin.z-plan.berserkerGate.z), front=w/2;
    this.box(pitch,0,h/2,-.019,d,h,w-.038);
    for(let i=0;i<7;i++) this.box(i%2?'#69352b':'#703528',(i-3)*d/7,h/2,front-.019,d/7-.014,h,.038);
    this.box(cinnabar,-side*(d/2-.103),h/2,front+.02,.112,h,.04);
    for(const y of [h-.38,h-1.1,h-2.46,h-3.55]) {
      this.box(iron,0,y,front+.047,d-.035,.175,.075);
      for(let i=1;i<=5;i++) this.add(stud,gold,(i-3)*d/5,y,front+.094,.084,.084,.055);
    }
    const x=-side*(d/2-.43);
    this.box(iron,x,h-2.03,front+.065,.42,.42,.072,Math.PI/4);
    this.add(bud,gold,x,h-2.03,front+.119,.205,.205,.115);
    this.yaw=0;
  }
}
