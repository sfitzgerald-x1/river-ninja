import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { TollKit } from './toll';
import { gardenCover } from './gardenCover';
import { fallenBole, springRock } from './gardenBorder';
import { gardenLeaf, leafGroup } from './gardenLeaves';

const red='#c7301c', pitch='#291e25', cinnabar='#982418', gold='#e29f42', iron='#312730';
const bud=new T.SphereGeometry(.5,8,5), stud=new T.IcosahedronGeometry(.5);
// Only the two swept faces and end of each roll show; the roof bed and
// next course close the underside and back. Local depth runs down to +Z.
const roll=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute([
  -.5,0,0, 0,1,0, .5,0,0, -.5,0,1, 0,1,1, .5,0,1,
],3)).setIndex([0,3,4,0,4,1,1,4,5,1,5,2,3,5,4]);
// Paired plank colours, meeting stile, boss and studs, in battle order.
const leafColours=[
  ['#69352b','#703528',cinnabar,gold],
  ['#304440','#394e47','#675c42','#b8b88d'],
  ['#6b422e','#82543c','#a84025','#e2ad60'],
  ['#303a49','#384654','#202a35','#c5d3df'],
];
export const courtStone='#757984', gardenRock='#606571';

function bankStone(s:Solid) {
  const r=new Rng(s.id),{min,max}=s.box;
  const x0=min.x,x1=max.x,z0=min.z,z1=max.z;
  const x=(x0+x1)/2,z=(z0+z1)/2,y=min.y,h=max.y-y;
  const inset=.16;
  const outline=[[x0,z0+inset],[x0+inset,z0],[x1-inset,z0],[x1,z0+inset],
    [x1,z1-inset],[x1-inset,z1],[x0+inset,z1],[x0,z1-inset]];
  const xyz:number[]=[],tri:number[]=[];
  // Small shoreline stones keep their compact footprint and rounded tops.
  const n=outline.length*2;
  for(let i=0;i<n;i++) {
    const j=i>>1,[u,v]=outline[j],[u1,v1]=outline[(j+1)%outline.length];
    const dx=(i%2?(u+u1)/2:u)-x, dz=(i%2?(v+v1)/2:v)-z;
    const shoulder=r.range(.75,.91), cut=r.range(.36,.49);
    xyz.push(dx,0,dz,
      dx*.98,h*r.range(.29,.42),dz*.98,
      dx*shoulder,h*r.range(.61,.78),dz*shoulder,
      dx*cut,h*r.range(.92,.985),dz*cut);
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
  private borderDeck?:Solid;
  private borderRail?:Solid;
  private borderY=0;
  private borderTree?:Solid;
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
    const border=walls.filter(s=>s.tag==='border-bridge').sort((a,b)=>a.box.min.z-b.box.min.z);
    this.borderDeck=border[Math.floor(border.length/2)];
    this.borderRail=walls.find(s=>s.tag==='border-bridge-rail' && this.borderDeck &&
      Math.abs(s.box.min.z-this.borderDeck.box.min.z)<.002);
    this.borderY=border[0]?.box.max.y??this.gardenFloor;
    this.borderTree=walls.find(s=>s.tag==='border-trunk');
  }

  protected gardenPiece(s:Solid,w:number,h:number,d:number) {
    switch(s.tag) {
      case 'garden-door-house': case 'garden-ledge': return this.doorHouse(s,w,h,d);
      case 'garden-little-bridge': this.littlePlank(w,h,d); break;
      case 'garden-step-stone': this.streamStone(w,h,d); break;
      case 'garden-bridge': if(s===this.deck) this.arch(s,plan.bridge,this.springY,this.bridgeRail); break;
      case 'border-bridge': if(s===this.borderDeck) this.arch(s,plan.border.bridge,this.borderY,this.borderRail,true); break;
      case 'border-bridge-rail': break;
      case 'border-trunk': case 'border-cascade': {
        if(s.tag==='border-trunk'&&s!==this.borderTree) break;
        const g=s.tag==='border-trunk'?fallenBole(s.box.max.y):springRock(s);
        g.setAttribute('patina',g.attributes.color);
        this.origin.set(0,0,0);
        this.add(g,gold,0,0,0,1,1,1);g.dispose();break;
      }
      case 'garden-bridge-rail': case 'garden-lantern': break; // arch and stoneLantern decor own the skins
      case 'garden-rock': case 'garden-stone': {
        const other=this.rocks.get(s)??s;
        if(other.id<s.id) break;
        const {g,x,y,z}=s===other?bankStone(s):gardenCover(s,other);
        this.origin.set(x,y,z);
        this.add(g,gardenRock,0,0,0,1,1,1);
        g.dispose();
        break;
      }
      default: {
        const group=leafGroup(s.tag);
        if(!group) return false;
        const {side,yaw}=gardenLeaf(s,group);
        this.yaw=yaw;
        this.leaf(Math.min(w,d),h,Math.max(w,d),side,group);
        break;
      }
    }
    return true;
  }

  // Work in the same frame as the moving panels. Associate only the two
  // catch beams touching this front; the cherry walk has ledges of its own.
  private doorHouse(s:Solid,w:number,h:number,d:number) {
    const ledge=s.tag==='garden-ledge';
    if(ledge && s.material!=='wood') return false;
    const {min,max}=s.box;
    // Spring faces west: the back edge of each beam is its maximum X.
    const spring={group:1,into:'-x',at:[plan.berserkerGate.x,plan.berserkerGate.z]} as const;
    const house=[spring,...plan.doors.places].find(({into,at:[x,z]})=>{
      const u=into==='+z'?this.origin.x-x:this.origin.z-z;
      const depth=into==='+z'?z-min.z:into==='+x'?x-min.x:max.x-x;
      return Math.abs(u)<plan.doors.wide/2 && (ledge?Math.abs(depth)<.001:
        depth>0 && depth<=plan.doors.deep+.001);
    });
    if(!house) return false;
    const {group,into,at:[x,z]}=house;
    if(into!=='+z') {this.yaw=into==='+x'?Math.PI/2:-Math.PI/2;[w,d]=[d,w];}
    const side=Math.sign(into==='+z'?this.origin.x-x:into==='+x'?z-this.origin.z:this.origin.z-z);
    const [,wood,trim,metal]=leafColours[group-1];
    const frame=group===1?'#69231e':group===2?'#23403b':group===3?'#9b3924':'#263244';
    const front=d*.5;
    if(ledge) {
      this.box(frame,0,h/2,0,w,h,d);
      this.box(wood,0,h/2,front+.009,w-.09,h-.075,.018);
      this.box(metal,0,h-.018,front+.023,w,.036,.026);
      for(const side of [-1,1]) this.box(iron,side*(w/2-.073),h*.5,.004,.052,h+.012,d+.035);
    } else if(s.material==='roof') {
      const start=this.indices.length;
      const pitch=plan.doors.deep/3;
      // Only the exposed breadth carries the fluted tile ends. The next
      // course sits on the plain backing, never on a second roof mesh.
      this.box('#303a42',0,h/2-.035,0,w,h-.07,d);
      this.box('#192332',0,h-.094,front+.039,w+.14,.106,.078);
      this.box('#40515e',0,h-.035,front-pitch/2+.045,w,.07,pitch+.09);
      const n=Math.ceil(w/.36),step=w/n;
      for(let j=0;j<n;j++) {
        const u=(j+.5)*step-w/2;
        const end=Math.min(j,n-j-1);
        this.add(roll,j%3?'#526573':'#465967',u,h-.014,front-pitch,.11,.061,pitch+.112);
        if(end<3) this.box('#354653',u,h+.012,front-pitch/2+.027,step,.045*(3-end),pitch+.081);
      }
      this.recordRoof(start);
    } else if(s.material==='wood') {
      this.box(pitch,0,h/2,0,w,h,d);
      this.box(frame,0,.23,front+.045,w-.21,.42,.09);
      this.box(trim,0,.475,front+.066,w-.1,.09,.132);
      for(let i=-8;i<=8;i++) this.box(wood,i*.507,.648,front+.06,.16,.17,.12);
      this.box(iron,0,.268,front+.107,.33,.33,.035,Math.PI/4);
      this.box(metal,0,.268,front+.133,.147,.147,.027,Math.PI/4);
      // A lined recess behind the open leaves, with a battened timber
      // screen against the existing rear wall and a flush threshold.
      const high=plan.doors.high,span=plan.doors.half*2;
      this.box('#44332f',0,-high/2,-front+.04,span,high,.08);
      for(let i=-3;i<=3;i++) this.box(frame,i*.92,-high/2,-front+.096,.085,high,.045);
      this.box(iron,0,-high*.68,-front+.122,span,.15,.05);
      this.box('#737674',0,-high+.008,0,span,.024,d);
    } else {
      const foot=h-plan.doors.high+.86;
      this.box(courtStone,0,foot/2,0,w,foot,d);
      this.box('#d2c9b4',0,(h+foot)/2,0,w,h-foot,d);
      for(const sign of [-1,1]) this.box(frame,sign*(w*.5-.094),h/2,front+.04,.188,h,.08);
      this.box(trim,-side*(w/2-.096),h/2,front+.09,.077,h,.033);
      // Paper lanterns below the catch beam, away from its landing face.
      const u=side*.04,y=h-plan.doors.high+1.98;
      this.box(iron,u,y+.414,front+.083,.047,.39,.104);
      this.box('#ffcf7f',u,y,front+.071,.218,.425,.126);
      for(const sign of [-1,1]) {
        this.box(iron,u+sign*.119,y,front+.076,.022,.45,.147);
        this.box(iron,u,y+sign*.228,front+.073,.31,.048,.146);
      }
    }
    this.yaw=0;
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
    // The low crossing has only 10 cm of timber above the water.
    plank(pitch,0,h-.07,w,.06,d-.344);
    plank('#956347',0,h-.02,w-.018,.04,d);
    for(const sign of [-1,1]) {
      plank(cinnabar,sign*(d/2-.112),h-.069,w,.058,.12);
      this.add(stud,iron,0,h,sign*(d/2-.112),.055,.012,.055);
    }
  }

  // Broad flat footing almost to the edge, with a broken bevel down to
  // the water. No sloped or pointed crown under a running character.
  private streamStone(w:number,h:number,d:number) {
    const g=new T.CylinderGeometry(.45,.51,1,9,2,false,this.origin.x*3),p=g.attributes.position;
    // A sun-bleached tread, with a cooler, dark waterline beneath it.
    const stone=new T.Color(),wash=[];
    for(let i=0;i<p.count;i++) {
      const y=p.getY(i);
      if(y===0) p.setY(i,.5-.068/h);
      stone.set(y>0?'#c3c1ac':y===0?'#746f64':'#515755');
      stone.multiplyScalar(.93+.13*Math.sin(7*p.getX(i)+9*p.getZ(i)+this.origin.z));
      wash.push(stone.r,stone.g,stone.b);
    }
    g.setAttribute('patina',new T.Float32BufferAttribute(wash,3));
    // Finish five preserves these baked tints; the cover-rock wash would
    // overwrite the light top with the same dark ink as the vertical rim.
    this.add(g,gold,0,h/2,0,w,h,d);
    g.dispose();
  }

  /** Bend each longitudinal timber as a single strip. The parabola passes
   * through the tread centres; the two half planks beyond them lie flat. */
  private arch(deck:Solid,shape:{x0:number;x1:number;z0:number;z1:number;crown:number},foot:number,railSolid?:Solid,border=false) {
    const {x0,x1,z0,z1,crown}=shape, run=z1-z0, width=x1-x0;
    const {min,max}=deck.box, step=max.z-min.z, thick=max.y-min.y;
    // The brook rails stand beside the deck from the second tread, with
    // their boxes extending down to the underside. The lake rails sit on it.
    const rail=railSolid?.box, wide=rail?rail.max.x-rail.min.x:.2;
    const high=rail?rail.max.y-(border?max.y:rail.min.y):.7, span=border?run-2*step:run;
    const rise=this.gardenFloor+crown-foot;
    this.origin.set((x0+x1)/2,this.gardenFloor,(z0+z1)/2);
    const height=(z:number)=>crown-rise*Math.min(1,(2*z/(run-step))**2);
    const curve=(color:string,x:number,y:number,w:number,h:number)=>{
      const length=x===0?run:span;
      const g=new T.BoxGeometry(w,h,length,1,1,Math.round(length/step)*2),p=g.attributes.position;
      for(let i=0;i<p.count;i++) p.setY(i,p.getY(i)+height(p.getZ(i)));
      this.add(g,color,x,y,0,1,1,1);g.dispose();
    };
    curve(pitch,0,-thick*.68,width,thick*.64);
    const n=Math.round(run/step)*2;
    for(let i=0;i<n;i++) {
      const a=run*(i/n-.5),b=a+run/n;
      const plank=new T.BoxGeometry(width,thick*.36,run/n),p=plank.attributes.position;
      for(let j=0;j<p.count;j++) p.setY(j,p.getY(j)+height(p.getZ(j)>0?b:a));
      if(border) {
        // Shade the lip rather than striping the whole bridge at regular intervals.
        const wood=new T.Color('#d99458'), tone=.89+.14*Math.sin(i*2.34), grain=[];
        for(let j=0;j<p.count;j++) {
          const value=tone*(p.getZ(j)>0?1:.71)*(p.getX(j)>0?1:.94);
          grain.push(value*wood.r,value*wood.g,value*wood.b);
        }
        plank.setAttribute('patina',new T.Float32BufferAttribute(grain,3));
      }
      const colour=border?gold:(i%3?'#924137':'#a74b32');
      this.add(plank,colour,0,-thick*.18,(a+b)/2,1,1,1);plank.dispose();
    }
    for(const side of [-1,1]) {
      const x=side*(width+(border?wide:-wide))/2;
      if(border) curve(cinnabar,x,-thick/2,wide,thick);
      curve(cinnabar,x,.071,wide,.142);
      const lacquer=border?'#ff5028':red;
      curve(lacquer,x,border?.24:.31,wide*.52,.07);
      curve(lacquer,x,high-.088,wide*.78,.116);
      curve(border?'#fc7233':pitch,x,high-.015,wide,.03);
      const count=Math.ceil(span/(border?1.45:2.1));
      for(let i=0;i<=count;i++) {
        const z=(span-.35)*(i/count-.5),y=height(z);
        // Mortise the uprights into the rails. Keep both end faces inside
        // the timbers on the steepest incline; fit each cap to that incline.
        this.box(lacquer,x,y+high*.5,z,wide+.038,high-.154,.18);
        const cap=(color:string,base:number,w:number,h:number)=>{
          const g=new T.BoxGeometry(w,h,w),p=g.attributes.position;
          for(let j=0;j<p.count;j++) p.setY(j,p.getY(j)+height(z+p.getZ(j)));
          this.add(g,color,x,high+base,z,1,1,1);g.dispose();
        };
        if(border) {
          cap(iron,.003,wide+.04,.035);
          this.add(bud,gold,x,y+high+.053,z,.144,.092,.144);
        } else {
          cap(iron,.029,wide+.06,.058);
          cap('#76563d',.07,wide+.06,.024);
          this.add(bud,gold,x,y+high+.159,z,.163,.187,.163);
        }
      }
    }
  }

  // Each leaf carries its own straps, bosses and half of the centre seam.
  // Its removal opens exactly that half of the built recess.
  private leaf(w:number,h:number,d:number,side:number,group:number) {
    const front=w/2;
    const [a,b,seam,metal]=leafColours[group-1];
    this.box(pitch,0,h/2,-.019,d,h,w-.038);
    for(let i=0;i<7;i++) this.box(i%2?a:b,(i-3)*d/7,h/2,front-.019,d/7-.014,h,.038);
    this.box(seam,-side*(d/2-.103),h/2,front+.02,.112,h,.04);
    for(const y of [h-.38,h-1.1,h-2.46,h-3.55]) {
      this.box(iron,0,y,front+.047,d-.035,.175,.075);
      for(let i=1;i<=5;i++) this.add(stud,metal,(i-3)*d/5,y,front+.094,.084,.084,.055);
    }
    const x=-side*(d/2-.43);
    this.box(iron,x,h-2.03,front+.065,.42,.42,.072,Math.PI/4);
    this.add(bud,metal,x,h-2.03,front+.119,.205,.205,.115);
    this.yaw=0;
  }
}
