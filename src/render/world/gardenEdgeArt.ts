import * as T from 'three';
import type { Solid } from '../../core/contract';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { GardenKit, courtStone } from './gardenKit';

const ink='#23232b',tile='#414e5e',slate='#516276',plaster='#f4eadd',wood='#4e3832',
  seal='#ad3725',brass='#ce9143', face=new T.PlaneGeometry();

/** The garden boundary reads from either side: pale, low panels between a
 * dark stone foot and a run of rolled tiles. The lintel owns the entire
 * portal, so the two collision posts never show through the ring. */
export abstract class GardenEdgeKit extends GardenKit {
  private moon(span:number,depth:number,head:number,top:number) {
    const outer=span/2, r=plan.edge.gateWide/2, cy=head-r;
    // End the arc below grade so the ground cuts a broad, level threshold.
    const arc=(offset:number)=>Array.from({length:37},(_,i)=>{
      const a=-.72+i*(Math.PI+1.44)/36;
      return new T.Vector2((r+offset)*Math.cos(a),cy+(r+offset)*Math.sin(a));
    });
    const mould=(color:string,inside:number,outside:number|undefined,deep:number)=>{
      const points=arc(inside);
      if(outside===undefined) points.push(new T.Vector2(-outer,-.5),new T.Vector2(-outer,top),
        new T.Vector2(outer,top),new T.Vector2(outer,-.5));
      else points.push(...arc(outside).reverse());
      const g=new T.ExtrudeGeometry(new T.Shape(points),{depth:deep,bevelEnabled:false});
      this.add(g,color,0,0,-deep/2,1,1,1);g.dispose();
    };
    mould(ink,0,.075,depth+.16);
    mould(seal,.075,.19,depth+.11);
    mould(brass,.19,.218,depth+.075);
    mould(plaster,.218,undefined,depth);
    for(const sign of [-1,1]) {
      this.box(wood,sign*(outer-.062),top/2-.16,0,.164,top+.16,depth+.07);
      for(const side of [-1,1]) this.box(brass,sign*(r+.132),cy,side*(depth/2+.075),.078,.078,.04,Math.PI/4);
    }
  }

  private kawara(span:number,depth:number,h:number) {
    // The ridge is the collision top. Pitch both slopes into the same
    // strip, with a separate row of end tiles just proud of each fascia.
    const pitch=depth+.16;
    const g=new T.BoxGeometry(span,.107,pitch,1,1,2),p=g.attributes.position;
    for(let i=0;i<p.count;i++) p.setY(i,p.getY(i)-.19*Math.abs(p.getZ(i)));
    this.add(g,tile,0,h-.103,0,1,1,1);g.dispose();
    this.box(ink,0,h-.025,0,span,.05,.106);
    this.box(wood,0,h-.227,0,span-.08,.106,depth+.036);
    const count=Math.ceil(span/.32),step=span/count;
    for(let side=0;side<2;side++) {
      this.yaw+=Math.PI;
      for(let i=0;i<count;i++) this.add(face,i%4?slate:ink,(i+.5)*step-span/2,h-.158,pitch/2+.021,step-.032,.098,1);
    }
    this.yaw=0;
  }

  protected gardenEdge(s:Solid,w:number,h:number,d:number) {
    const span=Math.max(w,d),depth=Math.min(w,d),base=s.box.min.y-this.gardenFloor;
    if(d>w) this.yaw=-Math.PI/2;
    if(s.material==='roof') {
      if(base>plan.edge.high && d>w) {
        this.origin.y=this.gardenFloor;
        this.moon(span-.04,depth,base,base+h-.14);
        this.kawara(span,depth,base+h);
      } else {
        if(h>.28) this.box(plaster,0,(h-.28)/2,0,span,h-.28,depth-.036);
        this.kawara(span,depth,h);
      }
    } else {
      const foot=.43-base;
      this.box(courtStone,0,foot/2,0,span,foot,depth);
      this.box(wood,0,foot+.042,0,span,.084,depth);
      this.box(plaster,0,(h+foot+.084)/2,0,span,h-foot-.084,depth);
      const n=Math.ceil(span/3.8);
      for(let side=0;side<2;side++) {
        this.yaw+=Math.PI;
        for(let j=0;j<n;j++) this.add(face,wood,(j+.5)*span/n-span/2,(h+foot+.084)/2,depth/2+.023,.106,h-foot-.084,1);
      }
    }
    this.yaw=0;
  }

  // An iron screen, not a door. Keep the back dark even where the stream
  // dips below the wall; nothing is added in the water in front of it.
  protected waterGrille(w:number,h:number,d:number) {
    this.box('#171922',0,h/2,-.05,w-.316,h,d-.1);
    const n=Math.ceil(w/.24);
    for(let i=1;i<n;i++) this.box('#45454b',w*(i/n-.5),(h-.192)/2,d/2-.067,.059,h-.192,.066);
    for(const side of [-1,1]) this.box(courtStone,side*(w/2-.079),h/2,0,.158,h,d);
    this.box(courtStone,0,h-.096,d/2-.05,w-.316,.192,.10);
    this.box(ink,0,h-.328,d/2-.017,w-.316,.105,.034);
    for(const side of [-1,1]) this.box(brass,side*(w/2-.27),h-.328,d/2+.013,.054,.054,.026,Math.PI/4);
  }

  /** Continuous ashlar foot, white upper storey with dark corner timbers.
   * The outside pier and inner pier are masonry all the way up. */
  protected yardWall(s:Solid,w:number,h:number,d:number) {
    const {min:a,max:b}=s.box, gate=plan.berserkerGate;
    const upper=Math.max(0,b.y-this.gardenFloor-(gate.head-plan.floor));
    if(!upper || a.x===gate.back) {this.box(courtStone,0,h/2,0,w,h,d);return;}
    const y=h-upper;
    if(y>.001) this.box(courtStone,0,y/2,0,w,y,d);
    this.box(wood,0,y+.18,0,w,.36,d);
    this.box(plaster,0,y+(upper+.17)/2,0,w,upper-.55,d);
    this.box(ink,0,h-.095,0,w,.19,d);
    // Stay clear of the walk's open front. Place the stiles just on
    // exposed faces; there is no second wall or filled-in yard behind it.
    const studs=(length:number,depth:number)=>{
      const n=Math.ceil(length/2.8);
      for(let j=0;j<=n;j++) {
        if(this.yaw===Math.PI/2 && 2*j===n) continue; // exterior pier
        this.add(face,wood,(j/n-.5)*(length-.18),y+upper/2,depth/2+.032,.18,upper,1);
      }
    };
    if(a.z===gate.front.z0) {this.yaw=Math.PI;studs(w,d);}
    if(b.z===gate.front.z1) {this.yaw=0;studs(w,d);}
    if(b.x===gate.back) {this.yaw=Math.PI/2;studs(d,w);}
    if(a.x===gate.x || a.x===gate.walk.x1) {
      this.yaw=-Math.PI/2;
      studs(a.x===gate.x ? d : gate.walk.z1-gate.walk.z0,w);
    }
    this.yaw=0;
  }

  protected yardRoof(s:Solid,w:number,h:number,d:number) {
    const start=this.indices.length;
    this.box(wood,0,(h-.175)/2,0,w,h-.175,d+.22);
    // Slatted vents beneath the high side of the shed roof.
    if(s.box.max.x===plan.berserkerGate.back) {
      this.yaw=Math.PI/2;
      for(const side of [-1,1]) {
        const width=d*.365,u=side*d*.226;
        this.box(ink,u,h*.49,w/2+.024,width,h*.45,.048);
        for(let i=0;i<5;i++) this.box('#83604a',u,h*(.31+i*.09),w/2+.074,width-.12,h*.049,.052);
      }
      this.yaw=0;
    }
    const front=s.box.min.x===plan.berserkerGate.x ? .26 : 0, back=s.box.max.x===plan.berserkerGate.back ? .19 : 0;
    this.box(ink,(back-front)/2,h-.143,0,w+front+back,.064,d+.43);
    const n=Math.ceil(d/.41),step=(d+.45)/n;
    for(let i=0;i<n;i++) this.capBox(i%4?tile:slate,(back-front)/2,h-.0555,(i+.5-n/2)*step,w+front+back,.111,step);
    this.recordRoof(start);
  }
}
