import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { TollKit } from './toll';
import { cherryBinding, craneFan, springCherry } from './cherryBinding';
import { gardenCover } from './gardenCover';
import { mapleTransom, mapleHall, mapleLeaf } from './maplePassage';
import { basaltLeaf } from './basaltLeaf';
import { frozenArch } from './rollingSeal';
import { fallenBole, springRock } from './gardenBorder';
import { gardenLeaf, leafGroup } from './gardenLeaves';

const red='#c7301c', pitch='#291e25', cinnabar='#982418', gold='#e29f42', iron='#312730';
const bud=new T.SphereGeometry(.5,8,5), stud=new T.IcosahedronGeometry(.5);
// Paired plank colours, meeting stile, boss and studs, in battle order.
const leafColours=[
  ['#b45531','#a74728',cinnabar,gold],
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
  protected abstract markProp(draw:()=>void):void;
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
      case 'garden-door-shutter': {
        // Inside the solid: a continuous dark backing, red-black lacquer
        // boards, recessed iron bindings and brass pins. Local +Z is west.
        this.yaw=-Math.PI/2;
        const face=w/2,step=d/13;
        this.box(pitch,0,h/2,-.056,d,h,w-.112);
        for(let j=-6;j<=6;j++) {
          const u=j*step;
          this.box(j%2?'#682b26':'#7f3529',u,h/2,face-.09,step-.018,h-.02,.048);
          this.box('#9f4830',u-step*.43,h/2,face-.064,.016,h-.07,.006);
        }
        for(const sign of [-1,1]) {
          this.box(iron,sign*(d/2-.115),h/2,face-.062,.23,h,.082);
          this.box(iron,0,h/2+sign*(h/2-.135),face-.051,d-.04,.23,.078);
          for(let j=-4;j<=4;j++) this.add(stud,'#d19347',j*(d-.35)/8,h/2+sign*(h/2-.135),face-.014,.087,.087,.026);
          for(let j=-1;j<=1;j++) this.add(stud,'#d19347',sign*(d/2-.115),h/2+j*.77,face-.022,.1,.1,.037);
        }
        const fan=craneFan();
        this.add(fan,gold,0,h/2,face-.046,1,1,1);
        fan.dispose();
        this.yaw=0;
        break;
      }
      case 'garden-door-house': case 'garden-door-niche': {
        const stone=s.box.min.x>plan.bounds.x1?'#4a322e':s.box.max.x<plan.bounds.x0?'#364456':'#203330';
        this.box(stone,0,h/2,0,w,h,d);break;
      }
      case 'garden-ledge': {
        if(s.material!=='wood'||s.box.max.x!==plan.berserkerGate.x) return false;
        this.yaw=-Math.PI/2;
        this.box('#69231e',0,h/2,0,d,h,w);
        this.box('#a74728',0,h/2,w/2+.009,d-.09,h-.075,.018);
        for(const k of [-1,1]) this.box(iron,k*(d/2-.073),h/2,0,.052,h+.012,w+.035);
        this.yaw=0;break;
      }
      case 'spring-door-tree': {
        const g=springCherry(Math.sign(this.origin.z-plan.berserkerGate.z));
        this.yaw=-Math.PI/2;
        this.markProp(()=>this.add(g,gold,0,h-4.5,0,1,1,1));
        this.yaw=0;
        g.dispose();
        break;
      }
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

  protected springLintel({box:{min:a,max:b}}:Solid) {
    const {x,z,half}=plan.berserkerGate;
    return a.x===x && a.z===z-half && b.z===z+half && Math.abs(a.y-this.gardenFloor-plan.doors.high)<.001;
  }

  // Attach each surround to the single span of outer wall across its
  // opening, never a loose gatehouse or a removable enemy door panel.
  protected gateTrim(s:Solid) {
    const {min:a,max:b}=s.box,{stone:q,high,half,places}=plan.doors;
    const {x,z,back}=plan.berserkerGate;
    const fall=a.y-this.gardenFloor;
    if(this.springLintel(s)) {
      this.yaw=-Math.PI/2;
      this.origin.set(x,this.gardenFloor,z);
      const frame='#69231e';
      for(const side of [-1,1]) {
        const u=side*(half+.61);
        for(let i=0;i<8;i++) this.box(i%2?'#67382b':'#452622',u+(i-3.5)*.15,high/2,.016,.144,high,.036);
        for(const k of [-1,1]) this.box(frame,u+k*.524,high/2,.043,.172,high,.086);
        this.box(cinnabar,u-side*.51,high/2,.099,.077,high,.033);
        this.box(iron,u,2.394,.083,.047,.39,.104);
        this.add(bud,'#ffac52',u,1.98,.081,.46,.53,.133);
        this.add(bud,'#fff1bd',u,1.98,.115,.29,.397,.064);
        this.box('#ffac52',u,1.98,.146,.196,.3,.006);
        for(const k of [-1,1]) {
          this.box(iron,u+k*.119,1.98,.076,.022,.45,.147);
          this.box(iron,u,1.98+k*.228,.073,.31,.048,.146);
        }
      }
      // The lintel itself is the beam: both tenons end inside the opening.
      // Thin inlaid chevrons replace the former projecting climbing blocks.
      this.box(frame,0,high+.55,-.056,2*half,1.1,.035);
      for(const side of [-1,1]) {
        this.box(iron,side*(half-.14),high+.55,-.033,.28,1.1,.026);
        this.box(cinnabar,0,high+.55+side*.421,-.03,2*half-.57,.086,.029);
        for(let i=0;i<5;i++) this.box('#b55b33',side*(.5+i*.43),high+.55,-.029,.086,.57,.026,-side*.64);
        this.box(gold,side*(half-.14),high+.55,-.012,.135,.135,.016,Math.PI/4);
      }
      this.box(iron,0,high+.55,-.027,.48,.48,.023,Math.PI/4);
      this.box(gold,0,high+.55,-.011,.211,.211,.017,Math.PI/4);
      for(let i=-3;i<=3;i++) this.box(frame,i*.92,high/2,x-back+.015,.085,high,.03);
      this.box(iron,0,high*.32,x-back+.038,2*half,.15,.021);
      this.yaw=0;
      return;
    }
    const maple=places.find(p=>p.group===3)!;
    const [mx,mz]=maple.at;
    if(Math.abs(fall-high)<.001 && b.z===mz && a.x===mx-half && b.x===mx+half) {
      this.origin.set(mx,this.gardenFloor,mz);
      const gable=mapleTransom(8),hall=mapleHall(maple.room,half*2,high,-maple.leaf);
      this.add(gable,gold,0,high,0,1,1,1);
      this.add(hall,gold,0,0,-maple.room/2,1,1,1);
      for(const side of [-1,1]) {
        this.box(pitch,side*(half+.27),high/2,.043,.55,high,.086);
        this.box('#9b3924',side*(half+.27),high/2,.092,.44,high,.025);
        this.box(gold,side*(half+.08),high/2,.115,.027,high,.022);
      }
      gable.dispose();hall.dispose();
      return;
    }
    const winter=places.find(p=>p.group===4)!,[wx,mid]=winter.at;
    if(Math.abs(fall-q.axle-q.mouth)>.001 || b.x!==wx || a.z!==mid-q.mouth || b.z!==mid+q.mouth) return;
    this.origin.set(wx,this.gardenFloor,mid);
    this.yaw=Math.PI/2;
    // A shallow carved band remains behind the moving stone in its 5 cm slot.
    const ring=frozenArch(q.mouth),track=mid-q.to,run=track+2*q.r;
    this.add(ring,gold,0,q.axle,.018,1,1,.17);
    ring.dispose();
    this.box('#1b2330',track/2,.009,q.gap+q.thick/2,run,.019,q.thick+.13);
    for(const lip of [-.06,q.thick+.06]) this.box('#94afc2',track/2,.025,q.gap+lip,run,.021,.065);
    for(const u of [-q.mouth-.7,track+q.r+.585]) {
      this.box(iron,u,1.84,.064,.5,.84,.121);
      this.box(gold,u,1.84,.126,.365,.62,.033);
      for(const k of [-1,1]) this.box(iron,u+k*.099,1.84,.144,.024,.639,.012);
      this.box(iron,u,2.244,.061,.74,.122,.136);
      this.box('#ddedf3',u,2.32,.065,.72,.071,.129);
    }
    this.yaw=0;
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
    if(group===2) {
      const basalt=basaltLeaf(side,d,h,w);
      this.add(basalt,gold,0,0,0,1,1,1);
      basalt.dispose();this.yaw=0;
      return;
    }
    const [a,b,seam,metal]=leafColours[group-1];
    this.box(pitch,0,h/2,-.019,d,h,w-.038);
    for(let i=0;i<7;i++) {
      const u=(i-3)*d/7;
      this.box(i%2?a:b,u,h/2,front-.019,d/7-.014,h,.038);
      if(group===1) {
        this.box('#df8542',u+d/14-.018,h/2,front+.003,.021,h,.008);
        this.box('#80341d',u+.074*Math.sin(i),h*.58,front+.003,.016,h*.74,.006);
      }
    }
    // Spring folds against the passage wall. Keep the full plank thickness
    // but cut the relief shallow enough that even the roots clear the player.
    const relief=group===1?.32:1;
    this.box(seam,-side*(d/2-.103),h/2,front+.02*relief,.112,h,.04*relief);
    for(const y of [h-.38,h-1.1,h-2.46,h-3.55]) {
      this.box(iron,0,y,front+.047*relief,d-.035,.175,.075*relief);
      for(let i=1;i<=5;i++) this.add(stud,metal,(i-3)*d/5,y,front+.094*relief,.084,.084,.055*relief);
    }
    if(group===1||group===3) {
      const carving=group===1?cherryBinding(side):mapleLeaf(side);
      this.add(carving,gold,-side*d/2,h-plan.doors.high,front,1,1,relief);
      carving.dispose();
      this.yaw=0;
      return;
    }
    const x=-side*(d/2-.43);
    this.box(iron,x,h-2.03,front+.065,.42,.42,.072,Math.PI/4);
    this.add(bud,metal,x,h-2.03,front+.119,.205,.205,.115);
    this.yaw=0;
  }
}
