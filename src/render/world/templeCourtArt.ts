import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { TollKit } from './toll';

const ink='#23232b', beam='#4e3832', cedar='#83604a', red='#aa3022', gold='#d9a052',
  plaster='#f4eadd', tile='#414e5e', slate='#516276', paper='#dfc9aa', amber='#ffcc82', honey='#eaa061';
export const glaze='#93afc1', masonry='#757984';
const shade=new T.SphereGeometry(.5,10,7), tooth=new T.ConeGeometry(.5,1,5).rotateZ(Math.PI);

/** These are faces of the court solids, not extra buildings. Stay in the
 * ordinary spatial ink batches, including the lamps, frost and door trim. */
export abstract class TempleKit extends TollKit {
  private paperLamp(x:number,y:number,z:number) {
    this.add(shade,'#ffd898',x,y,z,.28,.67,.28);
    for(const sign of [-1,1]) {
      this.box(ink,x,y+sign*.31,z,.21,.062,.21);
      this.box(red,x,y+sign*.257,z,.23,.029,.23);
    }
    this.box(red,x,y-.45,z,.04,.21,.04);
    this.box(ink,x,y+.45,z,.032,.22,.032);
  }

  // Build through the wall thickness, so the room sees the reverse of
  // the same screens. The lintel alone owns the two narrow red jambs.
  private room(s:Solid,w:number,h:number,d:number) {
    const {min:a,max:b}=s.box;
    if(h<2) {
      this.box(beam,0,h/2,0,w,h,d);
      this.box(red,0,.107,0,w+.11,.214,d+.36);
      this.box(gold,0,.225,0,w+.13,.027,d+.38);
      const drop=a.y>73?3:a.y-68;
      for(const side of [-1,1]) {
        const z=side*(d/2+.09);
        this.box(red,0,-drop/2,z,w+.1,drop,.18);
        this.box(honey,w/2+.056,-drop/2,z,.02,drop,.032);
        if(a.y<73) this.paperLamp(w/2+.005,-.65,side*(d/2+.34));
      }
      return;
    }
    if(Math.min(w,d)>.31 || Math.max(w,d)<.6) {
      // Solid cheek behind the stair and short returns in the jambs.
      this.box(cedar,0,h/2,0,w,h,d);
      return;
    }
    // The north wall and the bay above the doorway now run through the
    // deck. Keep their screens level with the other upper bays.
    const floor=a.y<72.765 && b.y>76 ? 72.765-a.y : 0;
    if(floor) {
      this.box(cedar,0,floor/2,0,w,floor,d);
      if(w>d) for(const [x,y] of [[-12.4,71.66],[-15.8,73.7],[-19.3,75.82]])
        this.paperLamp(x-this.origin.x,y-a.y,-d/2-.112);
    }
    const length=Math.max(w,d),depth=Math.min(w,d),n=Math.ceil(length/2.46),pitch=length/n;
    const foot=Math.max(floor,68-a.y),lower=foot+1.48,upper=h-1.05;
    if(d>w) this.yaw=Math.PI/2;
    const strip=(color:string,x:number,width:number,y:number,top:number)=>
      this.box(color,x,(y+top)/2,0,width,top-y,depth);
    strip(beam,0,length,floor,foot+.17);
    strip(beam,0,length,lower,lower+.13);
    strip(beam,0,length,upper,upper+.13);
    strip(ink,0,length,h-.24,h);
    const mid=(lower+.13+upper)/2;
    strip(beam,0,length,mid-.022,mid+.022);
    for(let i=0;i<n;i++) {
      const x=(i+.5)*pitch-length/2,cell=(pitch-.18)/4;
      for(const y of [[foot+.17,lower],[upper+.13,h-.24]]) strip(plaster,x,pitch,y[0],y[1]);
      this.box(beam,x-pitch/2+.09,mid,0,.034,upper-lower-.13,depth+.008);
      for(let j=0;j<4;j++) {
        const u=x+(j-1.5)*cell;
        strip(j%3?amber:honey,u,cell-.032,lower+.13,mid-.022);
        strip(i%3?honey:amber,u,cell-.032,mid+.022,upper);
        this.box(beam,u+cell/2,mid,0,.034,upper-lower-.13,depth+.008);
      }
    }
    for(let i=0;i<=n;i++) this.box(beam,(i-n/2)*pitch,h/2,0,.19,h,depth+.025);
    this.yaw=0;
    if(w>d && b.z<847) for(const t of [-.32,.32]) this.paperLamp(w*t,h-.82,d/2+.008);
  }

  private rail(w:number,h:number,d:number) {
    if(w<.25 && d<.25) {
      this.box(red,0,(h-.08)/2,0,w,h-.08,d);
      this.box(ink,0,h-.078,0,w+.06,.048,d+.06);
      this.box(gold,0,h-.027,0,w-.035,.054,d-.035);
      return;
    }
    const span=Math.max(w,d),thick=Math.min(w,d);
    if(w<d) this.yaw=Math.PI/2;
    if(h<.2) {
      this.box(red,0,(h-.025)/2,0,span,h-.025,thick);
      this.box(ink,0,h-.0125,0,span,.025,thick+.016);
    } else {
      const well=h>.7, count=Math.ceil(span/(well?1.85:2.8));
      const base=well?h-.9:0;
      this.box(beam,0,(base+.16)/2,0,span,base+.16,thick);
      this.box(red,0,base+.188,0,span,.056,thick-.014);
      this.box(red,0,h-.057,0,span,.114,thick);
      const post=well?.68:.48;
      for(let j=well?0:1;j<(well?count+1:count);j++)
        this.box(red,(j/count-.5)*(span-.1),base+.16+post/2,0,.094,post,thick-.035);
    }
    this.yaw=0;
  }

  private frozenFace(s:Solid,w:number,h:number,d:number) {
    this.box(glaze,0,h/2,0,w,h,d);
    // Only the exposed coping, never the seam below a lintel.
    if(s.box.max.y<80) return;
    const rand=new Rng(s.id),span=Math.max(w,d);
    if(w>d) this.yaw=Math.PI;
    else this.yaw=Math.PI/2;
    this.box('#c1d2d6',0,h-.114,.27,span,.22,.058);
    for(let x=-span/2+.1;x<span/2-.1;x+=rand.range(.13,.31)) {
      const len=.23+rand.next()**3*1.45;
      this.add(tooth,'#c8e3ed',x,h-.145-len/2,.3,rand.range(.08,.19),len,.13);
    }
    this.yaw=0;
  }

  private courtFacade(w:number,h:number,d:number,barracks:boolean) {
    this.box(plaster,0,h/2,0,w,h,d);
    if(h<2) {this.box(beam,0,.14,0,w+.04,.28,d+.06);return;}
    const sill=Math.max(0,68-this.origin.y);
    this.box(masonry,0,sill/2+.3,0,w+.055,sill+.6,d+.055);
    for(let f=0;f<4;f++) {
      const span=f%2?d:w,z=(f%2?w:d)/2;
      if(span<.5) continue;
      this.yaw=f*Math.PI/2;
      const n=Math.ceil(span/2.65), pitch=span/n;
      for(const y of [sill+.69,h-1.97,h-.53,h-.13])
        this.box(beam,0,y,z,span,.145,.11);
      for(let i=0;i<=n;i++) this.box(beam,(i-n/2)*(span-.155)/n,h/2,z,.155,h,.15);
      for(let i=0;i<n;i++) if(!barracks||i%3!==1) {
        const x=(i+.5-n/2)*pitch;
        this.box(ink,x,h-1.25,z+.024,pitch*.69,1.32,.068);
        this.box(paper,x,h-1.25,z+.062,pitch*.59,1.15,.028);
      }
    }
    this.yaw=0;
  }

  protected courtPiece(s:Solid,w:number,h:number,d:number) {
    const {min:a,max:b}=s.box;
    switch(s.tag) {
      case 'pagoda-wall': this.room(s,w,h,d);break;
      case 'pagoda-edge':case 'pagoda-floor': {
        const start=this.indices.length;
        this.box(ink,0,(h-.035)/2,0,w,h-.035,d);
        // Aligned courses even where the stairwell splits one long board.
        for(let z=Math.floor(a.z*2)/2;z<b.z;z+=.5) {
          const l=Math.max(a.z,z), r=Math.min(b.z,z+.5);
          if(r-l<.02) continue;
          this.box(z%1?'#c1bbad':'#a69e97',0,h-.039,(l+r)/2-this.origin.z,w,.078,r-l-.013);
          this.box(beam,0,.025,l-this.origin.z,w,.085,.082);
        }
        this.recordRoof(start);
        for(const x of [a.x,b.x]) for(const z of [a.z,b.z]) if((x===-25.9||x===-7.1)&&(z===842||z===858))
          this.festivalLantern(x-this.origin.x+Math.sign(-16.5-x)*.65,z-this.origin.z+Math.sign(850-z)*.65);
        break;
      }
      case 'pagoda-stair':
        // Nested boxes end at the same wall. Trim only the exposed nose.
        this.box(cedar,0,(h-.03)/2,0,w,h-.03,d);
        // Finish 8: the same cedar wash as the two plank floors, not stone.
        this.box('#c1bbad',w/2-.185,h-.03,0,.425,.06,d);
        this.box(honey,w/2+.025,h-.062,0,.023,.031,d);
        break;
      case 'pagoda-rail':this.rail(w,h,d);break;
      case 'court-ice':this.frozenFace(s,w,h,d);break;
      case 'court-barracks':case 'covered-way-wall':this.courtFacade(w,h,d,s.tag==='court-barracks');break;
      case 'court-door':
        this.box(beam,0,h/2,0,w,h,d);
        for(let i=0;i<6;i++) this.box(cedar,(i-2.5)*w/6,h/2,-d/2,w/6-.018,h,.042);
        for(const y of [h-.3,h-1.62,h-2.71]) this.box(ink,0,y,-d/2,w,.12,.083);
        this.box(gold,Math.sign(29-this.origin.x)*(w/2-.19),h-1.62,-d/2-.06,.09,.22,.072);
        break;
      case 'court-roof': {
        const start=this.indices.length;
        this.capBox(tile,0,h/2,0,w,h,d);
        this.box(beam,0,.078,0,w+.072,.154,d+.038);
        for(const side of [-1,1]) this.box(slate,0,h-.073,d/2*side,w+.1,.15,.12);
        this.recordRoof(start);
        break;
      }
      case 'court-platform':
        this.box(masonry,0,h/2,0,w,h,d);
        this.capBox(slate,0,h-.09,0,w+.068,.183,d+.068);
        for(const side of [-1,1]) this.box(tile,side*(w/2-.24),h,0,.42,.04,d);
        break;
      case 'court-stair':
        this.box(masonry,0,h/2,0,w,h,d);
        if(a.z>=841) this.box(slate,0,h-.042,d/2,w,.084,.047);
        else this.box(slate,(a.x>0?1:-1)*w/2,h-.042,0,.047,.084,d);
        break;
      case 'temple-gatehouse':
        this.box(masonry,0,h/2,0,w,h,d);
        if(h>3) {
          const x=Math.sign(-this.origin.x)*(w/2-.265);
          this.box(beam,x,h/2,0,.54,h,d+.19);
          for(const y of [h-.88,h-2.3,h-6]) this.box(ink,x,y,0,.59,.19,d+.23);
        } else {
          this.box(beam,0,h/2,0,w,h,d+.16);
          this.box(red,0,h*.53,-d/2-.074,w,.36,.061);
          this.box(gold,0,h*.53,-d/2-.11,.48,.48,.039,Math.PI/4);
        }
        this.box(tile,0,h-.14,0,w,.28,d+.26);
        break;
      case 'court-wall':
        if(a.x!==42||w>d) return false;
        this.capBox(masonry,0,h/2,0,w,h,d);
        for(const y of [h-.24,h-.71,h-1.2]) this.box(tile,0,y,0,w+.15,.19,d);
        break;
      case 'court-lantern':
        this.box(masonry,0,(h-1.22)/2,0,w-.13,h-1.22,d-.13);
        for(const y of [h-2.83,h-2.58,h-1.35,h-.44]) this.box(tile,0,y,0,w,.2,d);
        this.box(amber,0,h-.90,0,.81,.75,.81);
        for(const x of [-.39,.39]) for(const z of [-.39,.39]) this.box(ink,x,h-.88,z,.105,.84,.105);
        this.capBox(slate,0,h-.27,0,1.18,.22,1.18);
        this.box(tile,0,h-.08,0,.64,.16,.64);
        break;
      default:return false;
    }
    return true;
  }
  protected abstract festivalLantern(x:number,z:number):void;
}
