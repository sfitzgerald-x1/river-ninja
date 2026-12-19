import * as T from 'three';
import { Forms } from './forms';
import { cutRock } from './boulder';

const ink='#23232b', beam='#4e3832', wood='#83604a', red='#823e28', plaster='#f4eadd',
  shoji='#dfc9aa', stone='#757970', slate='#414e5e', bronze='#395950';
const shaft=new T.CylinderGeometry(.5,.5,1,12), bead=new T.SphereGeometry(.5,10,6);
const pin=shaft.clone().rotateX(Math.PI/2);
// Only the visible end of each tile, not a hidden cylinder through the roof.
const rondel=new T.CircleGeometry(.5,7);
const crest=new T.CircleGeometry(.5,12);
const sprig=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute([
  -.085,0,0, .085,0,0, -.095,.56,0, .15,.56,0, .08,.93,.06, .26,.92,.06, .49,1,.13,
],3)).setIndex([0,1,2,2,1,3,2,3,4,4,3,5,4,5,6]);
const bell=new T.LatheGeometry([[0,0],[.61,0],[.6,.065],[.51,.13],[.48,.88],[.42,1.02],[.24,1.15],[0,1.17]]
  .map(([x,y])=>new T.Vector2(x,y)),16);

export const homes=['farm-thatch','farm-tile','storehouse','teahouse','lodging','bell-tower'];

/** One reusable pattern per piece. Templates face +Z and are stamped into
 * the authored box. A roof is NOT a decorative pyramid on top of a landing:
 * every walkable course has its own full-width flat tread, at max.y. */
export class Hamlet extends Forms {
  private lanternAt(x:number,y:number,z:number,s:number) {
    this.add(bead,'#ffac52',x,y,z,.39*s,.58*s,.39*s);
    for(const sign of [-1,1]) {
      this.add(shaft,ink,x,y+sign*.267*s,z,.23*s,.07*s,.23*s);
      this.add(shaft,red,x,y+sign*.18*s,z,.334*s,.019*s,.334*s);
    }
    this.box(ink,x,y,z+.196*s,.075*s,.235*s,.026*s);
    this.box(ink,x,y+.05*s,z+.196*s,.161*s,.029*s,.021*s);
  }

  /** Dark cedar snow boards, lattice vents and a plaster family mark
   * on the three otherwise blank sides facing the mountain road. */
  private snowStore() {
    for(let side=1;side<=3;side++) {
      this.yaw=side*Math.PI/2;
      const end=side!==2,z=end?4:3,span=end?6:8;
      for(let i=0;i<span*3;i++) this.box(i%3?beam:wood,(i+.5)/3-span/2,.94,z+.016,.316,1.13,.045);
      for(const y of [.52,1.48,3.75]) this.capBox(beam,0,y,z+.026,span-.09,.11,.101);
      for(const sign of [-1,1]) {
        const x=sign*span*.32;
        this.box(beam,x,2.87,z+.021,1.3,.91,.074);
        this.box(ink,x,2.87,z+.063,1.1,.76,.037);
        for(let i=-2;i<=2;i++) this.box(plaster,x+i*.2,2.87,z+.088,.064,.8,.044);
        this.box(beam,sign*(span*.5-.09),2.61,z+.017,.14,2.01,.066);
      }
      this.box(ink,0,2.78,z+.02,.81,.81,.057,Math.PI/4);
      this.add(crest,'#d9af69',0,2.78,z+.065,.52,.52,1);
      this.box(ink,0,2.78,z+.079,.23,.23,.023,Math.PI/4);
    }
    this.yaw=0;
  }

  private homestead(kind:string) {
    // 8 × 4 × 6. Slightly inset the panelling between the structural
    // uprights. The long storehouse cheeks are uninterrupted lime wash.
    const inn=kind==='lodging', tea=kind==='teahouse', kura=kind==='storehouse';
    const tie=tea?red:beam;
    this.box(stone,0,.22,0,8,.44,6);
    this.box(kura||inn?plaster:'#b09979',0,2.22,0,kura?8:7.66,3.56,kura?6:5.66);
    if(kura) {
      this.box(ink,0,1.66,3.014,2.36,2.69,.028);
      for(let i=-5;i<=5;i++) this.box(i%2?beam:wood,i*.19,1.64,3.034,.179,2.34,.04);
      for(const y of [.71,2.37]) this.box(ink,0,y,3.057,2.09,.096,.03);
      for(const x of [-2.6,2.6]) {
        this.box(stone,x,2.98,3.012,1.48,1.12,.044);
        this.box(ink,x,2.98,3.04,1.25,.91,.028);
        for(let i=-2;i<=2;i++) this.box(plaster,x+.21*i,2.98,3.065,.064,.94,.033);
      }
      return;
    }
    for(let face=0;face<4;face++) {
      this.yaw=face*Math.PI/2;
      const end=face%2!==0, z=end?3.89:2.89, span=end?6:8;
      for(const y of [.49,2.85,3.82]) this.box(tie,0,y,z-.053,span-.09,.15,.135);
      for(let i=0;i<=span;i+=2) this.box(tie,.97*(i-span/2),2.25,z-.062,.16,3.46,.16);
      for(let i=0;i<span;i+=2) {
        const x=i+1-span/2, door=!face&&Math.abs(x)<1.5;
        const panel=tea||inn||(!end&&i===2);
        this.box(ink,x,1.67,z-.018,1.82,2.2,.064);
        if(panel) {
          this.box(shoji,x,1.91,z+.016,1.79,1.59,.022);
          for(const dx of [-.44,0,.44]) this.box(tie,x+dx,1.92,z+.033,.041,1.64,.024);
          for(const dy of [-.49,.47]) this.box(tie,x,1.92+dy,z+.046,1.8,.053,.02);
        }
        for(let k=0;k<8;k++) this.box((i+k+face)%3?beam:wood,x+(k-3.5)*.222,panel?.84:1.66,z+.026,.205,panel?.49:2.13,.048);
        if(inn) {
          this.box(shoji,x,3.32,z+.004,1.81,.64,.07);
          for(let j=-3;j<4;j++) this.box(beam,x+.23*j,3.32,z+.047,.054,.68,.045);
        } else this.box(tie,x,3.32,z-.033,1.52,.102,.094);
        if(door&&(tea||inn)) {
          // Split noren, a reserved roundel and a short hanging hem.
          for(let j=0;j<3;j++) {
            const a=x+(j-1)*.6, h=.71+.063*Math.cos(j*4+x);
            this.box(tea?'#2b545c':'#a32f1d',a,2.86-h*.5,z+.083,.565,h,.029,.015*Math.sin(j+x));
            this.add(pin,'#e4d7b7',a,2.54,z+.103,.22,.22,.016);
            this.box('#dab782',a,2.86-h+.064,z+.103,.54,.033,.009);
          }
        }
      }
    }
    this.yaw=0;
    if(tea||inn) {
      for(const x of [-3.08,3.08]) {
        this.box(ink,x,3,3.24,.094,.093,.66);
        this.lanternAt(x,2.62,3.46,1.12);
      }
    } else {
      // A forgotten rake and wicker basket beside the shuttered porch.
      this.yaw=Math.PI;
      this.box(wood,2.33,1.21,3.14,.07,2.29,.066,-.22);
      this.box(beam,2.55,.19,3.14,.65,.107,.12);
      for(let i=-3;i<=3;i++) this.box(wood,2.55+i*.093,.095,3.16,.04,.18,.072);
      this.add(shaft,'#aa7e46',-2.51,.31,3.37,.64,.61,.64);
      for(const y of [.09,.26,.51]) this.add(shaft,beam,-2.51,y,3.37,.68,.036,.68);
      this.add(shaft,ink,-2.51,.624,3.37,.54,.024,.54);
      this.yaw=0;
    }
  }

  private belfry(watch:boolean) {
    this.box(stone,0,.43,0,4,.86,4);
    this.box(beam,0,2.31,0,3.94,2.9,3.94);
    this.box(ink,0,3.83,0,4,.14,4);
    this.box(ink,0,5.22,0,1.53,2.66,1.53);
    for(let side=0;side<4;side++) {
      this.yaw=side*Math.PI/2;
      for(let k=-6;k<=6;k++) this.box(k%2?wood:beam,k*.265,2.25,1.976,.235,2.63,.048);
      this.box(red,1.8,3.94,1.8,.36,6.12,.36);
      for(const y of [1.1,3.44,4.12,4.68,6.49,6.91]) this.box(y<4?beam:red,0,y,1.84,3.84,.16,.25);
      for(let k=-4;k<=4;k++) this.box(beam,k*.34,4.36,1.84,.086,.49,.094);
      this.box(wood,0,5.87,1.33,.14,1.04,.14);
      this.add(bell,bronze,0,4.65,1.33,1,1,1);
      for(const y of [4.74,5.36,5.49]) this.add(shaft,'#be8a41',0,y,1.33,y<5?1.16:1.02,.047,y<5?1.16:1.02);
      for(const sign of [-1,1]) this.box(red,sign*1.35,6.16,1.84,.17,1.15,.19,-sign*.81);
      if(watch) {
        // A pair of split, ochre-edged clan pennants on each face. Keep
        // the crossbeam, bell and the archer's whole roof line clear.
        for(const sign of [-1,1]) {
          const x=sign*1.28;
          this.box('#a62418',x,3.03,2.022,.7,2.53,.038);
          this.add(crest,'#e9c989',x,3.57,2.053,.49,.49,1);
          this.add(crest,'#962416',x,3.61,2.065,.32,.31,1);
          for(const dx of [-.31,.31]) this.box('#dab782',x+dx,3.04,2.046,.027,2.47,.016);
          for(let j=-1;j<=1;j++) this.box('#a62418',x+.23*j,1.69,2.024,.22,.4-.17*Math.abs(j),.031,.035*j);
        }
        this.box(ink,0,6.84,1.97,.081,.079,.54);
        this.lanternAt(0,6.42,2.21,1.28);
      }
    }
    this.yaw=0;
  }

  private course(straw:boolean) {
    this.box(straw?'#69452d':ink,0,.1,0,9,.2,7);
    const n=straw?38:24, step=9/n;
    for(let i=0;i<n;i++) {
      const x=-4.5+(i+.5)*step;
      this.capBox(straw?['#ae8242','#987047','#b6894a','#9b6938'][i%4]:i%3?slate:'#516276',x,.28,0,step,.16,7);
      for(const sign of [-1,1]) {
        if(straw) {
          const h=.14+.055*Math.cos(i*21);
          this.box(i%3?'#bc924a':'#8a5f2d',x,.2-h*.5,sign*3.49,step*.93,h-.006,.047);
        } else this.add(rondel,slate,x,.213,sign*3.509,.215,.215,1);
      }
    }
    for(const side of [-1,1]) {
      this.box(straw?'#cfaa64':ink,side*4.487,.174,0,.044,.125,6.98);
      this.box(straw?'#dab773':beam,0,.102,side*3.507,8.94,.047,.028);
    }
  }

  private wheel() {
    this.add(pin,ink,0,1.5,0,.36,.36,.8);
    for(let j=0;j<16;j++) {
      const a=j*Math.PI/8, x=Math.cos(a),y=Math.sin(a);
      this.box(wood,x*1.413,1.5+y*1.413,0,.16,.2,.767,a);
      for(const side of [-1,1]) {
        const z=side*.314;
        this.box(beam,x*1.265,1.5+y*1.265,z,.17,.54,.1,a);
        if(j%2===0) this.box(wood,x*.685,1.5+y*.685,z,1.29,.124,.108,a);
        this.add(pin,'#afb0a6',x*1.265,1.5+y*1.265,side*.374,.068,.068,.042);
      }
    }
  }

  private wellHead() {
    this.add(shaft,stone,0,.44,0,2,.88,2);
    for(const y of [.2,.46,.72,.94]) this.add(shaft,'#57585b',0,y,0,2.02,y>.9?.12:.025,2.02);
    this.add(shaft,'#27434c',0,1,0,1.51,.01,1.51);
    for(const sign of [-1,1]) this.box(beam,sign*.807,1.6,0,.143,1.46,.147);
    this.box(wood,0,2.35,0,1.94,.23,.23);
    this.add(shaft,ink,0,1.95,0,.22,1.9,.22,Math.PI/2);
    for(let i=-3;i<=3;i++) this.add(shaft,'#bea472',i*.061,1.95,0,.317,.051,.317,Math.PI/2);
    this.box('#bea472',0,1.43,.15,.034,.88,.032);
    this.add(shaft,wood,0,1.2,.3,.37,.37,.37);
    this.capBox(slate,0,2.45,0,2,.1,2);
  }

  private washing() {
    for(const x of [-1.48,1.48]) this.box(wood,x,.95,0,.095,1.9,.097);
    this.box(beam,0,1.77,0,3.2,.087,.087);
    for(let i=0;i<4;i++) {
      const x=(i-1.5)*.65, h=[.81,1.16,1.04,.73][i];
      for(let j=-2;j<=2;j++) {
        const z=.062*Math.sin(j*1.45+i);
        this.box(['#496992','#f5eed9','#b24729','#dfc9aa'][i],x+j*.114,1.77-h*.5,z,.117,h+.04*Math.cos(j*4+i),.068);
        this.box('#332e33',x+j*.114,1.86-h,z+.004,.104,.032,.083);
      }
      for(const k of [-1,1]) this.box(wood,x+k*.18,1.78,.047,.04,.15,.066);
    }
  }

  private traverse(rock:boolean) {
    if(rock) {
      // A single cleft shell, including the ends and top. Preserve the fault
      // lines in B; R/G below carry the continuous local brush coordinates.
      const face=cutRock(17,9,1.4,61);
      this.add(face,'#718390',0,0,0,1/17,1/9,1/1.4);
      face.dispose();
      return;
    }
    this.box(plaster,0,.535,0,1,.79,1);
    this.box(stone,0,.07,0,1,.14,1);
    this.box(ink,0,.95,0,1,.04,1);
    // Coping joints are flush, not extra colliders or a lip in the run line.
    for(let j=0;j<36;j++) this.capBox(j%3?slate:'#516276',(j-17.5)/36,.985,0,1/36,.03,1);
  }

  /** The deep ungrouped porch under a washed-out span is a pier, not a
   * house deck stretched vertically. Keep its cap exactly under the stub. */
  private abutment() {
    this.box(ink,0,.389,0,.972,.778,.91);
    for(let j=0;j<6;j++) {
      const n=j%2?4:3;
      for(let i=0;i<n;i++) {
        const wear=Math.sin(i*5.4+j*2.6);
        this.box(j<2?'#454c4c':wear<0?'#696e68':'#898577',
          (i+.5)/n-.5,.13*j+.065,0,1/n-.006,.124,.972+.025*wear);
      }
    }
    this.box(beam,0,.887,0,.93,.226,.78);
    for(const x of [-.41,-.22,.2,.405]) {
      this.box(wood,x,.84,0,.087,.27,.93);
      this.box(ink,x,.891,0,.094,.033,.99);
    }
    this.box(beam,0,.963,0,1,.074,1);
  }

  /** The parted lashings follow the old span, then drop under its splintered
   * edge. Model in metres and normalize to the post, not the trailing rope. */
  brokenPost(height:number,edge:number,hand:number) {
    this.box(wood,0,height/2,0,.3,height,.3);
    this.box(ink,0,height-.08,0,.316,.054,.316);
    const cord='#d7b379',knot=height-.25;
    for(let i=0;i<4;i++) {
      // Pull the binding around all four corners of the square timber.
      const ring=new T.TorusGeometry(.17,.024,5,16).rotateX(Math.PI/2);
      const p=ring.attributes.position;
      for(let j=0;j<p.count;j++) {
        const x=p.getX(j),z=p.getZ(j),fit=Math.hypot(x,z)/Math.max(Math.abs(x),Math.abs(z));
        p.setXYZ(j,x*fit,p.getY(j)+x*.05,z*fit);
      }
      ring.computeVertexNormals();
      this.add(ring,i%2?cord:'#ab8751',0,knot-.09+.044*i,0,1,1,1);
      ring.dispose();
    }
    const rope=(path:number[][],radius:number)=>{
      const spline=new T.CatmullRomCurve3(path.map(([x,y,z])=>new T.Vector3(x,y,z)));
      const g=new T.TubeGeometry(spline,4*path.length,radius,6,false);
      this.add(g,cord,0,0,0,1,1,1); g.dispose();
    };
    const tail=-.91+.29*hand;
    rope([[0,knot,.15],[.08*hand,knot-.07,.34],[.11*hand,.53,edge*.68],[-.04,.49,edge],
      [-.06,.42,edge+.13],[.003,-.12,edge+.24],[.06,tail+.19,edge+.17],[.03,tail,edge+.09]],.035);
    for(const i of [-1,0,1]) rope([[.03,tail+.02,edge+.09],[.03+.034*i,tail-.08,edge+.07],
      [.02+.078*i,tail-.18+.063*i,edge+.07+.04*i]],.013);
    return this.geometry().scale(1/.3,1/height,1/.3);
  }

  /** The outer post hangs over the falling bank. Tie it back along the
   * joist, strictly inside the post width. No false plank at the lip. */
  bridgeSill(width:number) {
    for(const sign of [-1,1]) {
      const x=sign*(width*.5-.15);
      this.box(wood,x,-.336,-.044,.213,.174,.95);
      this.box(ink,x,-.342,-.47,.232,.188,.063);
    }
    return this.geometry();
  }

  /** Intact planks point along Z. Tile the entry deck with wood and flush pitch:
   * neither the seams nor the staggered splice ends make holes or steps. */
  firstSpan({x:w,y:h,z:d}:T.Vector3) {
    const n=Math.max(1,Math.round(w/.28)),pitch=w/n;
    const top=h-.07,base=h-.14;
    this.box(beam,0,(base+.05)/2,0,w-.016,base-.05,d-.06);
    for(const z of [-1,1]) this.box(wood,0,(base-.015)/2,z*(d/2-.117),w-.034,base-.015,.216);
    for(let i=0;i<n;i++) {
      const x=(i+.5)*pitch-w/2;
      const joint=Math.sin(2.43*i)*d*.23;
      const board=(lo:number,hi:number,tint:string)=>{
        this.box(tint,x,top,(lo+hi)/2,pitch-.014,.14,hi-lo);
      };
      board(-d/2,joint,wood);
      board(joint,joint+.014,ink);
      board(joint+.014,d/2,wood);
      if(i) this.box(ink,x-pitch/2,h-.05,0,.014,.1,d);
    }
    for(const sign of [-1,1]) {
      this.box(ink,sign*(w/2-.0035),h-.05,0,.007,.1,d);
    }
    const g=this.geometry(),{color:c,position:p}=g.attributes,index=g.index!;
    // Only encode the upward tread. Each box has separate face vertices.
    // R: across one board. G: distance from the broken lip.
    // B: board seed, zero for pitch. No extra UV stream.
    const pitchRed=Math.round(new T.Color(ink).r*255)/255;
    for(let i=0;i<index.count;i+=3) {
      const tri=[index.getX(i),index.getX(i+1),index.getX(i+2)];
      if(tri.some(v=>p.getY(v)<h-.001)) continue;
      for(const v of tri) {
        if(c.getW(v)===34/255) continue;
        const u=(p.getX(v)+w/2)/pitch,along=p.getZ(v)/d+.5;
        const seed=c.getX(v)===pitchRed?0:.55+.43*Math.sin(4.91*Math.floor(u)+.74);
        c.setXYZW(v,u-Math.floor(u),1-along,seed,34/255);
      }
    }
    return g.scale(1/w,1/h,1/d);
  }

  /** Interrupted bond over a recessed mortar core. The coping carries the
   * joists; keep the wet stones and their snow rims inside the pit face. */
  gorgePier({x:w,y:h,z:d}:T.Vector3,snow:boolean) {
    const rows=Math.max(2,Math.round(h/.57)),cols=Math.max(2,Math.round(w/.87));
    const rise=h/rows,pitch=w/cols;
    this.box('#393d41',0,h/2,0,w-.026,h-.06,d-.024);
    for(let j=0;j<rows;j++) {
      const offset=j%2*.5;
      for(let i=0;i<cols+offset;i++) {
        const x0=Math.max(0,i-offset)*pitch,x1=Math.min(cols,i+1-offset)*pitch;
        const wear=Math.sin(5.31*i+2.72*j);
        const color=j<2?'#414947':wear<-.35?'#656c66':wear>.4?'#939285':'#7c8078';
        const y0=j*rise+(j?.015:0),y1=(j+1)*rise-(j===rows-1?0:.012);
        const x=(x0+x1-w)/2,y=(y0+y1)/2,width=x1-x0-.016,depth=d-.008*(1+wear);
        if(snow) this.capBox(color,x,y,0,width,y1-y0,depth);
        else this.box(color,x,y,0,width,y1-y0,depth);
      }
    }
    return this.geometry().scale(1/w,1/h,1/d);
  }

  private brokenSpan() {
    for(const x of [-.39,0,.39]) this.box(beam,x,.27,0,.13,.54,1);
    // Planks and pitch seams tile one contact plane. The joists splinter
    // downwards; nothing intrudes into the leap or kick corridor.
    this.box(ink,0,.61,0,.989,.14,.998);
    for(let i=0;i<16;i++) {
      const z=(i-7.5)/16;
      this.box([wood,'#806955',beam,'#8c735e','#776153'][i%5],0,.837,z-.001,1,.326,.0605);
      this.box(ink,0,.97,z+.03025,1,.06,.002);
      for(const x of [-.392,.392]) this.add(shaft,ink,x,.998,z,.018,.013,.01);
    }
    for(const sign of [-1,1]) for(let i=0;i<13;i++) {
      const x=.07*i-.42,h=.23+.20*Math.sin(3.8*i+.41);
      this.box(i%2?wood:beam,x,.557-h*.5,sign*.431,.045,h,.117,-.113+.012*i);
    }
  }

  pattern(key:string) {
    let w=1,h=1,d=1;
    if(key==='bell-tower'||key==='watchtower') { this.belfry(key==='watchtower');w=d=4;h=7; }
    else if(key==='snow-store') { this.homestead('storehouse');this.snowStore();w=8;h=4;d=6; }
    else if(homes.includes(key)) { this.homestead(key);w=8;h=4;d=6; }
    else if(key==='straw'||key==='tiles') { this.course(key==='straw');w=9;h=.36;d=7; }
    else if(key==='waterwheel') { this.wheel();w=h=3;d=.8; }
    else if(key==='abutment') this.abutment();
    else if(key==='broken-bridge') this.brokenSpan();
    else if(key==='mill-frame') {
      this.box(beam,0,.974,0,1,.052,1);
      for(const s of [-1,1]) {
        this.box(wood,s*.458,.504,0,.065,.968,.83);
        this.box(ink,s*.458,.17,0,.082,.34,.91);
      }
    }
    else if(key==='well') { this.wellHead();w=d=2;h=2.5; }
    else if(key==='rice') {
      for(let i=-3;i<=3;i++) {
        this.yaw=i*2.41;
        this.add(sprig,i%2?'#c8be50':'#8fa63b',0,0,0,.82,.87+.13*Math.sin(2*i),1,-.31-.087*i);
      }
      this.yaw=0;
    }
    else if(key==='laundry') this.washing();
    else if(key==='village-lamp'||key==='snow-lamp') {
      this.lanternAt(0,0,0,1);
      if(key==='snow-lamp') {
        this.box(beam,.47,-.98,0,.108,3.15,.108);
        this.capBox(ink,.24,.41,0,.83,.103,.16);
        this.box(ink,0,.32,0,.033,.107,.033);
        for(const y of [.28,-1.96]) this.box(red,.47,y,0,.121,.076,.122);
      }
    }
    else if(key==='run-rock'||key==='run-plaster') this.traverse(key==='run-rock');
    else if(key==='village-fence') {
      for(let i=0;i<11;i++) this.box(i%2?wood:beam,(i-5)*.092,.473,0,.07,.946,.68);
      this.capBox(beam,0,.973,0,1,.054,1);
      for(const y of [.24,.79]) this.box(beam,0,y,0,1,.125,1);
    } else if(key==='broken-stair') {
      this.box(stone,0,.442,0,1,.884,1);
      for(let i=0;i<6;i++) {
        this.box(i%2?'#a69e97':'#c1bbad',(i-2.5)/6,.942,0,1/6,.116,1);
        if(i%3) this.box('#596474',(i-2.55)/6,.761,.502,.12,.19,.018,.12*i);
      }
    } else {
      for(const x of [-.39,.39]) this.box(beam,x,.29,0,.15,.58,1);
      for(let i=0;i<12;i++) this.box(i%3?wood:beam,0,.79,(i-5.5)/12,1,.42,1/12);
    }
    const g=this.geometry().scale(1/w,1/h,1/d);
    const {position:p,color:c}=g.attributes;
    // Finish 15 uses RGB as local brush coordinates. Blue distinguishes
    // rice blades, stone and lime plaster. No extra overlays or materials.
    if(key==='rice') {
      // plantRice scales one template unit to the concealment height.
      // Normalize after splaying the blades, not before their rotation.
      g.computeBoundingBox();
      g.scale(1,1/g.boundingBox!.max.y,1);
      for(let i=0;i<p.count;i++) c.setXYZW(i,c.getX(i),Math.min(1,p.getY(i)),0,15/255);
    } else if(key==='run-rock'||key==='run-plaster') {
      // Blue .26–.74 encodes the rock's crest and splits; white is plaster.
      const rock=key==='run-rock';
      for(let i=0;i<p.count;i++) if(rock||Math.round(c.getW(i)*255)===1) {
        const crest=c.getZ(i)-.48*c.getY(i);
        c.setXYZW(i,p.getX(i)+.5,p.getY(i),rock?.42+.31*crest:1,15/255);
      }
    }
    return g;
  }
}
