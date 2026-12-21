import * as T from 'three';
import type { BarredGate, GameEvents } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { Box3 } from '../../core/math';
import { barMaterial } from './barredInk';

// Local X along the opening; local +Z faces the clearing court. Keep world
// positions in the buffer too, so culling & load-time warm-up see the wall.
const timber = new T.BoxGeometry(), spike = new T.ConeGeometry(.5,1,5);
const badge = new T.PlaneGeometry(), stud = new T.OctahedronGeometry(.5);
const ink='#211c25', steel='#48515b', iron='#30323e', cedar='#863b28',
  red='#c0311d', gold='#d49344', umber='#512924', wood='#ab6640';
const sides=[-1,1];

export function barFrame({min,max}:Box3, court:Box3) {
  const dx=max.x-min.x, dz=max.z-min.z, x=(max.x+min.x)/2, z=(max.z+min.z)/2;
  const axis=dx>=dz?'z':'x';
  const sign=court.min[axis]+court.max[axis]<min[axis]+max[axis]?-1:1;
  return { x,y:min.y,z, nx:axis==='x'?sign:0, nz:axis==='z'?sign:0,
    w:Math.max(dx,dz), h:max.y-min.y, d:Math.min(dx,dz) };
}

// One indexed batch. The moving parts carry their own local coordinates;
// the only upload when a court clears is that gate's interval in the clock.
class Bars {
  positions:number[]=[];
  private colors:number[]=[];
  private frame:number[]=[];
  private local:number[]=[];
  private indices:number[]=[];
  readonly bounds=new T.Box3();
  private f!:ReturnType<typeof barFrame>;
  private mode=0;

  private part(shape:T.BufferGeometry, color:string, x:number,y:number,z:number,
               w:number,h:number,d:number, tilt=0) {
    const {nx,nz,x:cx,y:cy,z:cz,w:width,h:height,d:depth}=this.f;
    const c=new T.Color(color), a=shape.attributes.position, n=shape.attributes.normal;
    const base=this.positions.length/3, u=Math.cos(tilt), v=Math.sin(tilt);
    for(let i=0;i<a.count;i++) {
      const px=a.getX(i)*w, py=a.getY(i)*h;
      const X=x+px*u-py*v, Y=y+px*v+py*u, Z=z+a.getZ(i)*d;
      this.positions.push(cx+nz*X+nx*Z,cy+Y,cz-nx*X+nz*Z);
      this.local.push(X,Y,Z,this.mode);
      this.frame.push(width,height,depth,nx+2*nz);
      const k=shape===spike && this.mode===6 ? .83+.6*a.getY(i) :
        .8+.32*(n.getY(i)*u+n.getX(i)*v)+.18*(n.getX(i)*u-n.getY(i)*v);
      this.colors.push(c.r*k,c.g*k,c.b*k);
    }
    const idx=shape.index;
    for(let i=0;i<(idx?.count??a.count);i++) this.indices.push(base+(idx?idx.getX(i):i));
  }

  private beam(c:string,x:number,y:number,z:number,w:number,h:number,d:number,angle=0) {
    this.part(timber,c,x,y,z,w,h,d,angle);
  }

  private grille() {
    this.mode=1;
    const {w,h,d}=this.f, bars=Math.max(5,Math.round(w/.34));
    for(let i=0;i<bars;i++) {
      const x=w*((i+.5)/bars-.5);
      this.beam(i%3?steel:iron,x,h*.5+.15,0,.097,h-.3,d*.46);
      this.part(spike,ink,x,.25,0,.21,.5,.25,Math.PI);
    }
    for(const y of [.15,.43,.69,.91]) {
      this.beam(ink,0,h*y,0,w,.16,d*.65);
      for(const s of sides) for(let i=0;i<bars;i+=2)
        this.part(stud,gold,w*((i+.5)/bars-.5),h*y,d*s*.33,.10,.10,.056);
    }
    for(const s of sides) {
      const angle=Math.atan2(h*.46,w*.94);
      for(const dir of sides) this.beam(cedar,0,h*.44,s*d*(.385+.018*dir),Math.hypot(w*.94,h*.46),.18,d*.1,angle*dir);
      this.beam(red,0,h*.44,s*d*.46,w,.25,d*.08);
    }
  }

  private doors() {
    const {w,h,d}=this.f, count=Math.max(3,Math.ceil(w/.62));
    for(const s of sides) {
      this.mode=s<0?2:3;
      const x=s*w*.25;
      this.beam(ink,x,h/2,0,w*.5,h,d*.42);
      for(let j=0;j<count;j++) this.beam(j%2?cedar:'#763324',s*w*(j+.5)/(2*count),h/2,0,w/(2*count)-.018,h,d*.53);
      for(const side of sides) {
        for(const offset of [.035,.465]) this.beam(umber,w*s*offset,h/2,d*.29*side,.13,h,d*.10);
        for(const y of [.1,.31,.65,.9]) {
          this.beam(iron,x,h*y,d*.34*side,w*.48,.12,d*.10);
          for(let j=0;j<4;j++) this.part(stud,gold,w*s*(j+.55)/8,h*y,d*.40*side,.086,.086,.046);
        }
        this.beam(ink,x,h*.46,d*.39*side,w*.5,.43,d*.16);
        this.beam(wood,x,h*.46,d*.47*side,w*.5,.35,d*.06);
        for(const offset of [.15,.41]) {
          this.beam(iron,s*w*offset,h*.46,d*.50*side,.14,.55,.045);
          this.part(stud,gold,s*w*offset,h*.46,d*.525*side,.1,.1,.06);
        }
      }
    }
  }

  private bridge() {
    this.mode=4;
    const {w,h,d}=this.f, count=Math.ceil(h/.34);
    for(let i=0;i<count;i++) this.beam([wood,'#935333','#864628'][i%3],0,h*(i+.5)/count,0,w,h/count-.019,d*.46);
    for(const side of sides) {
      for(const x of [-.42,.42]) {
        this.beam(iron,x*w,h/2,side*d*.27,.25,h,d*.12);
        for(let i=0;i<count;i+=2) this.part(stud,gold,x*w,h*(i+.5)/count,side*d*.36,.12,.12,.085);
      }
      for(const y of [.05,.95]) this.beam(ink,0,h*y,side*d*.37,w,.21,d*.09);
      for(const s of sides) this.beam(umber,s*w*.19,h*.50,side*d*.37,Math.hypot(.39*w,.77*h),.25,d*.15,
        -s*Math.atan2(.77*h,.39*w));
    }
  }

  private stakes() {
    const {w,h,d}=this.f, count=Math.ceil(w/.38);
    this.mode=5;
    for(let i=0;i<count;i++) {
      const x=w*((i+.5)/count-.5), height=h*(.63+.26*(.5+.5*Math.sin(i*26))), tilt=.085*Math.sin(i*12.1);
      this.beam(i%3?umber:'#39292b',x,height/2,0,.28,height,d*.51,tilt);
      this.part(spike,wood,x-Math.sin(tilt)*height*.5,height+.17,0,.34,.41,d*.53,tilt);
    }
    for(const side of sides) {
      for(const i of sides) this.beam('#4e2e26',0,h*.43,d*(.33+.027*i)*side,w*.98,.29,d*.14,i*.31);
      for(const y of [.16,.44,.6]) this.beam(ink,0,h*y,d*.43*side,w,.17,d*.095);
      for(const i of sides) {
        const x=i*w*.35;
        this.beam(steel,x,h*.63,d*.42*side,.55,.19,d*.15);
        this.beam(gold,x,h*.65,d*.44*side,.59,.045,d*.14);
      }
    }
    // Confine the moving ochre tips to the iron cups above the runners.
    this.mode=6;
    for(const s of sides) for(const i of sides) for(let k=-2;k<=2;k++) {
      const size=(.23-.045*Math.abs(k))*h;
      this.part(spike,k%2?'#ffd05b':'#ff5214',i*w*.35+k*.084,h*.65+size/2,s*d*.47,.22,size,.13,k*.11);
    }
  }

  add(gate:BarredGate) {
    for(const box of gate.bar) {
      this.f=barFrame(box,gate.court);
      const {x,y,z,w,h,d}=this.f;
      const r=Math.max(w,h)+d+1;
      this.bounds.expandByPoint(new T.Vector3(x-r,y-1,z-r));
      this.bounds.expandByPoint(new T.Vector3(x+r,y+h+1,z+r));
      switch(gate.look) {
        case 'doors': this.doors(); break;
        case 'drawbridge': this.bridge(); break;
        case 'barricade': this.stakes(); break;
        default: this.grille();
      }
      const size=Math.min(w*.61,h*.53,2.17);
      for(const s of sides) {
        this.mode=7;
        this.part(badge,ink,0,h*.46,s*(d*.55+.11),size,size,1);
      }
    }
  }

  mesh(clock:T.BufferAttribute, field:T.Texture) {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));
    g.setAttribute('wash',new T.Float32BufferAttribute(this.colors,3));
    g.setAttribute('frame',new T.Float32BufferAttribute(this.frame,4));
    g.setAttribute('part',new T.Float32BufferAttribute(this.local,4));
    g.setAttribute('clock',clock);
    g.setIndex(this.indices);
    g.boundingBox=this.bounds;
    g.boundingSphere=this.bounds.getBoundingSphere(new T.Sphere());
    const mesh=new T.Mesh(g,barMaterial(field));
    mesh.name='Court bars';
    return mesh;
  }
}

export class CourtBars {
  readonly mesh;
  private readonly unbind:(()=>void)[]=[];
  constructor(gates:readonly BarredGate[],field:T.Texture,events?:EventBus<GameEvents>,eventTime?:()=>number) {
    const kit=new Bars(), spans=new Map<number,{start:number; end:number; opened:boolean}>();
    for(const gate of gates) {
      const start=kit.positions.length/3;
      kit.add(gate);
      spans.set(gate.id,{start,end:kit.positions.length/3,opened:false});
    }
    // (0,0) locked; (start,duration) lifting; (0,-1) restored.
    const clock=new T.BufferAttribute(new Float32Array(2*kit.positions.length/3),2).setUsage(T.DynamicDrawUsage);
    this.mesh=kit.mesh(clock,field);
    if(events) this.unbind.push(events.on('barredGate',({gateId,liftIn,restored})=>{
      const span=spans.get(gateId);
      if(!span || (span.opened&&!restored)) return;
      span.opened=true;
      const live=!restored&&liftIn>0;
      const start=live?(eventTime?.()??this.mesh.material.uniforms.now.value):0;
      for(let i=span.start;i<span.end;i++) clock.setXY(i,start,live?liftIn:-1);
      clock.addUpdateRange(span.start*2,2*(span.end-span.start));
      clock.needsUpdate=true;
    }),events.on('runStart',()=>{
      for(const span of spans.values()) span.opened=false;
      // Replay may restore only some gates before the next render. Keep the
      // full reset dirty even when a snapshot adds a smaller update range.
      clock.array.fill(0); clock.clearUpdateRanges();
      clock.addUpdateRange(0,clock.array.length); clock.needsUpdate=true;
    }));
  }
  update(time:number) { this.mesh.material.uniforms.now.value=time; }
  // InkWorldRenderer releases the shared batch along with the other opaque meshes.
  dispose() { for(const off of this.unbind) off(); }
}
