import * as T from 'three';
import type { Solid } from '../../core/contract';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { ARROW_WALK } from '../../world/journey/palace/courtData';
import { AUTUMN_WIDER as autumn, AUTUMN_WIDER_ON } from '../../world/journey/palace/autumnWider';
import { courtStone as masonry, limestone, limewash, warm } from './courtPigments';
import { GardenEdgeKit } from './gardenEdgeArt';
import { deckMaples } from './gardenAutumn';

const ink='#23232b', beam='#4e3832', cedar='#83604a', red='#aa3022', gold='#d9a052',
  plaster='#f4eadd', tile='#414e5e', slate='#516276', amber='#ffcc82', honey='#eaa061';
const pane=new T.PlaneGeometry();
const shade=new T.SphereGeometry(.5,10,7);

/** These are faces of the court solids, not extra buildings. Stay in the
 * ordinary spatial ink batches, including the lamps, frost and door trim. */
export class TempleKit extends GardenEdgeKit {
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
      this.box(beam,0,(h+.25)/2,0,w,h-.25,d);
      this.box(red,0,.105,0,w+.14,.21,d+.36);
      this.box(gold,0,.23,0,w+.14,.04,d+.36);
      const drop=a.y>this.gardenFloor+5?3:a.y-this.gardenFloor;
      for(const side of [-1,1]) {
        const z=side*(d/2+.09);
        // Face strips, not a second return flush with the open jamb.
        for(const face of [-1,1]) {
          this.yaw=face*Math.PI/2;
          this.add(pane,red,-face*z,-drop/2,w/2+.03,.18,drop,1);
        }
        this.yaw=0;
        this.box(honey,w/2+.045,-drop/2,z,.03,drop-.04,.032);
        if(a.y<this.gardenFloor+5) this.paperLamp(w/2+.005,-.65,side*(d/2+.34));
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
    const deck=this.gardenFloor+4.765;
    const floor=a.y<deck && b.y>this.gardenFloor+8 ? deck-a.y : 0;
    if(floor) {
      this.box(cedar,0,floor/2,0,w,floor,d);
      if(w>d) for(const [x,y] of [[4.1,3.66],[.7,5.7],[-2.8,7.82]])
        this.paperLamp(plan.pagoda[0]+x-this.origin.x,this.gardenFloor+y-a.y,-d/2-.112);
    }
    const length=Math.max(w,d),depth=Math.min(w,d),n=Math.ceil(length/2.46),pitch=(length-.18)/n;
    const foot=Math.max(floor,this.gardenFloor-a.y),lower=foot+1.48,upper=h-1.05;
    if(d>w) this.yaw=Math.PI/2;
    const strip=(color:string,x:number,width:number,y:number,top:number)=>
      this.box(color,x,(y+top)/2,0,width,top-y,depth);
    strip(beam,0,length,floor,foot+.17);
    strip(beam,0,length,lower,lower+.13);
    strip(beam,0,length,upper,upper+.13);
    strip(ink,0,length,h-.24,h);
    const mid=(lower+.13+upper)/2;
    strip(beam,0,length,mid-.022,mid+.022);
    const bands=[[foot+.17,lower],[lower+.13,mid-.022],[mid+.022,upper],[upper+.13,h-.24]];
    for(let i=0;i<=n;i++) {
      for(const [y,top] of bands) strip(beam,(i-n/2)*pitch,.18,y,top);
      if(i===n) break;
      const x=(i+.5-n/2)*pitch,cell=(pitch-.18)/4;
      strip(plaster,x,pitch-.18,foot+.17,lower);
      strip(plaster,x,pitch-.18,upper+.13,h-.24);
      for(let j=0;j<4;j++) {
        const u=x+(j-1.5)*cell;
        for(const [color,y,top] of [[j%3?amber:honey,lower+.13,mid-.022],[i%3?honey:amber,mid+.022,upper]] as const) {
          strip(color,u-.016,cell-.032,y,top);
          strip(beam,u+cell/2-.016,.032,y,top);
        }
      }
    }
    this.yaw=0;
    if(w>d && b.z<plan.pagoda[1]-3) for(const t of [-.32,.32]) this.paperLamp(w*t,h-.82,d/2+.008);
  }

  private rail(w:number,h:number,d:number) {
    if(w<.25 && d<.25) {
      this.box(red,0,(h-.08)/2,0,w,h-.08,d);
      this.box(ink,0,h-.067,0,w+.06,.026,d+.06);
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
      this.box(red,0,base+.184,0,span,.048,thick-.04);
      this.box(red,0,h-.044,0,span,.088,thick);
      const post=well?.604:.392;
      for(let j=well?0:1;j<(well?count+1:count);j++)
        this.box(red,(j/count-.5)*(span-.1),base+.208+post/2,0,.094,post,thick-.08);
    }
    this.yaw=0;
  }

  // One continuous walking surface. Stagger the joints in the wash, so
  // neither a cut through a stair nor an L-shaped landing restarts them.
  private paving(w:number,h:number,d:number,deck=false) {
    this.box(masonry,0,(h-.13)/2,0,w,h-.13,d);
    this.box(deck?warm:limestone,0,h-.065,0,w,.13,d);
  }

  // Moon-viewing platform. The same pale end grain as the beam hall towers
  // marks the catch on all four sides. No parapet above the firing deck.
  private bowStand(w:number,h:number,d:number) {
    const base=h-plan.bowStand.high+.57, head=h-.47, rise=head-base;
    this.box(masonry,0,(base-.12)/2,0,w,base-.12,d);
    this.box(warm,0,base-.06,0,w,.12,d);
    this.box(masonry,0,base+rise/2,0,w-.19,rise,d-.19);
    this.box('#ff2817',0,head+.12,0,w+.07,.24,d+.07);
    this.box(ink,0,h-.2,0,w+.13,.06,d+.13);
    this.box(amber,0,h-.105,0,w+.19,.13,d+.19);
    const pitch=(d+.19)/9;
    for(let i=0;i<9;i++) this.box(i%3===0?'#c78b51':'#deab6e',0,h-.02,(i-4)*pitch,w+.19,.04,pitch-.007);
    for(const x of [-1,1]) for(const z of [-1,1]) {
      const u=x*(w/2-.14),v=z*(d/2-.14);
      this.box(beam,u,base+rise/2,v,.32,rise,.32);
      for(const y of [base+.13,head-.13]) {
        this.box(ink,u,y,v,.34,.26,.34);
        this.box(honey,u,y,v,.354,.045,.354);
      }
    }
    for(let i=0;i<4;i++) {
      this.yaw=i*Math.PI/2;
      const span=i%2?d:w, front=(i%2?w:d)/2, run=span/2-.44;
      this.box(beam,0,base+.095,front-.035,span-.56,.19,.15);
      for(const sign of [-1,1]) {
        this.box(cedar,sign*(.16+run/2),base+rise/2,front-.025,
          .22,Math.hypot(run,rise),.12,sign*Math.atan2(run,rise));
        this.box(ink,sign*(span/2-.14),head+.12,front+.053,.27,.24,.058);
        this.box(honey,sign*(span/2-.14),head+.12,front+.087,.09,.09,.022,Math.PI/4);
      }
    }
    this.yaw=0;
    // Hang the paper lamp from the lake corner, below the lintel. Its
    // rounded shade is the furthest projection, 14 cm beyond the stone.
    this.paperLamp(w/2,head-.55,d/2-.44);
    const leaves=deckMaples();
    // Turn the drift and its offset together along the long edge of the deck.
    if(d>w) this.yaw=Math.PI/2;
    this.add(leaves,'#e29f42',.35,h,-.64,1,1,1);
    this.yaw=0;
    leaves.dispose();
  }

  private balustrade(w:number,h:number,d:number) {
    const span=Math.max(w,d), thick=Math.min(w,d), n=Math.ceil(span/2.2);
    if(d>w) this.yaw=Math.PI/2;
    this.box(red,0,.058,0,span,.116,thick);
    this.box(red,0,h-.182,0,span,.084,thick);
    this.box(ink,0,h-.124,0,span,.032,thick);
    this.box(red,0,.225,0,span,.064,thick*.55);
    for(let i=0;i<=n;i++) {
      const x=(i/n-.5)*(span-thick);
      this.box(red,x,(h-.12)/2,0,thick*.76,h-.12,thick*.84);
      this.box(ink,x,h-.088,0,thick,.04,thick);
      this.add(shade,gold,x,h-.067,0,.184,.134,.184);
    }
    this.yaw=0;
  }

  // Keep the opening above this low wall clear for the archers. The gate
  // frame belongs to the parapet, not to either removable leaf.
  private archerParapet(w:number,h:number,d:number) {
    const gate=plan.berserkerGate, drop=this.origin.y-this.gardenFloor;
    this.box(warm,0,(h-.14)/2,0,w,h-.14,d);
    this.box(beam,0,h-.12,0,w,.04,d);
    this.box(limestone,0,h-.05,0,w,.1,d);
    // The short return beside the cherry walk shares the parapet tag,
    // not the portal. Only the span over the door carries its frame.
    if(Math.abs(gate.z-this.origin.z)>d/2) return;
    this.yaw=-Math.PI/2;
    const middle=gate.z-this.origin.z, span=gate.half*2;
    this.box(beam,middle,.21,w/2+.04,span+.51,.42,.08);
    this.box(warm,middle,.498,w/2+.055,span+.68,.156,.11);
    this.box(ink,middle,.65,w/2+.065,span+.85,.148,.13);
    this.box(gold,middle,.273,w/2+.105,.294,.294,.05,Math.PI/4);
    for(const side of [-1,1]) {
      const x=middle+side*(gate.half+.154);
      this.box(beam,x,-drop/2,w/2+.04,.251,drop,.08);
      this.box(red,x,-drop/2,w/2+.092,.128,drop,.024);
      this.paperLamp(x+side*.23,-.57,w/2+.18);
    }
    this.yaw=0;
  }

  // The crown is cut out of the existing top metre and a half. Neither the
  // tiled edge nor its snow raises the wall or adds a projecting ledge.
  private crown(span:number,h:number,depth:number) {
    this.box(masonry,0,(h-1.54)/2,0,span,h-1.54,depth);
    this.box(beam,0,h-1.491,0,span,.098,depth);
    this.box(limewash,0,h-.936,0,span,1.012,depth);
    this.box(beam,0,h-.36,0,span,.14,depth);
    this.box(ink,0,h-.205,0,span,.17,depth);
    this.capBox(tile,0,h-.06,0,span,.12,depth);
    const n=Math.ceil(span/.39),pitch=span/n;
    for(let i=0;i<n;i++) {
      const x=(i+.5)*pitch-span/2;
      this.add(pane,i%3?tile:slate,x,h-.207,depth/2+.022,pitch-.04,.132,1);
      if(i%5===2) this.add(pane,beam,x,h-.507,depth/2+.022,.157,.154,1);
    }
  }

  private boundary(s:Solid,w:number,h:number,d:number) {
    const {min:a,max:b}=s.box, {x0,x1,z0,z1}=plan.bounds, piers=plan.buttresses;
    const {x:hallX,z:hallZ}=plan.hallCorner, wide=AUTUMN_WIDER_ON.on;
    // The hall has moved inside the expanded boundary. Recess its side
    // walls behind the cedar trim instead of drawing over the roof edges.
    if(!wide && a.z>=z0 && b.z<=hallZ && (b.x===hallX-.5 || (a.x===-42 && b.x===-41))) {
      this.box(masonry,b.x===hallX-.5?.015:-.015,h/2,0,w-.03,h,d);
      return true;
    }
    const west=b.x===x0 && a.z>=(wide?autumn.z0:z0) && b.z<=z1, east=a.x===x1 && a.z>=z0 && b.z<=z1+1;
    const north=a.z===z1 && b.z<=z1+1 && a.x>=x0 && b.x<=x1;
    const step=plan.doors.places.find(p=>p.group===3)!;
    const stepped=step.forward && b.z===step.at[1] && a.x>=step.forward.x0 && b.x<=step.forward.x1;
    // The west span and its gate lintel now share the drill yard's rampart.
    const rampart=wide && b.z===autumn.z0 && a.x>=autumn.west.x0 && b.x<=autumn.x1;
    const south=rampart||(b.z===z0 && b.x>x0 && b.x<=x1)||stepped;
    const left=a.x===x0 && b.x===x0+piers.deep && piers.west.includes(a.z);
    const pier=left || (b.x===x1 && a.x===x1-piers.deep && piers.east.includes(a.z));
    if(west||east||north||south||pier) {
      this.yaw=west||left?Math.PI/2:east||pier?-Math.PI/2:north?Math.PI:0;
      if(east && s.tag==='court-wall' && this.springLintel(s)) {
        // Reserve the outer 7 cm for the flush lacquer face drawn by gateTrim.
        this.box(masonry,0,h/2,-.035,d,h,w-.07);
      } else if(!wide && south && a.x>=-42 && b.x<=hallX) {
        this.box(masonry,0,h/2,-.03,w,h,d-.06);
      } else if(!wide && south && a.x<x0) {
        // This single solid continues through the audience hall. Only the
        // garden span gets tiles; recess the rest behind the hall's trim.
        this.box(masonry,(x0-b.x)/2,h/2,-.03,x0-a.x,h,d-.06);
        this.origin.x=(x0+b.x)/2;
        this.crown(b.x-x0,h,d);
      } else if(b.y>this.gardenFloor+10 && h>1.54) this.crown(west||east||pier?d:w,h,west||east||pier?w:d);
      else this.box(masonry,0,h/2,0,west||east?d:w,h,west||east?w:d);
      this.yaw=0;
      if(s.tag==='court-wall') this.gateTrim(s);
    } else if((a.z===z1 && b.x===x0) || (a.x>=x1 && a.z>=z0 && b.z<=z1 && w>d) ||
      (a.x===x1 && b.z===z0) || (b.z===z0-1.5 && a.x>plan.wayIn[0] && b.x<x1 && w<d)) {
      // Butt the perpendicular continuations against the crowned walls;
      // a generic overhanging stone cap would lie flat on their snow.
      this.box(masonry,0,h/2,0,w,h,d);
    } else if(s.tag==='court-ice'||(s.tag==='stair-tower' && a.z===866.5)) {
      // The tower's south edge, split for movement, not for painting.
      const inset=b.x===-37?-.065:a.x===-32?.065:0;
      this.box(masonry,inset/2,h/2,0,w-Math.abs(inset),h,d);
    } else if(a.z>=z1 && b.z<=916 && a.x>=x0 && b.x<=x1) {
      const lip=a.z===903.6?.04:0;
      this.box(masonry,0,(h-lip)/2,0,w-2*lip,h-lip,d);
    } else return false;
    return true;
  }

  courtPiece(s:Solid,w:number,h:number,d:number) {
    const {min:a,max:b}=s.box;
    // The lane wall continues 1.5 m inside the new south wall. Its end
    // face and coping must stop at the back of that wall, not the front.
    if((s.tag==='court-wall'||s.tag==='court-coping') && b.z===plan.bounds.z0 &&
      a.x>plan.wayIn[0] && b.x<plan.bounds.x1 && d>1.5 && w<d) {
      if(s.tag==='court-coping') this.capBox(tile,0,h/2,-.75,w,h,d-1.5);
      else this.box(masonry,0,h/2,-.75,w,h,d-1.5);
      return true;
    }
    switch(s.tag) {
      case 'gatehouse': {
        // Gate 3 faces along the long axis of its jambs. The generic gate's
        // short ends are ink backing, so continue the lane wall around them.
        const {g3}=ARROW_WALK;
        if(a.z!==g3.z0 || b.z!==g3.z1 || (b.x!==g3.passage[0] && a.x!==g3.passage[1])) return false;
        this.box(masonry,0,h/2,0,w,h,d);
        break;
      }
      case 'garden-water-gate': this.waterGrille(w,h,d);break;
      case 'garden-edge': this.gardenEdge(s,w,h,d);break;
      case 'garden-edge-gate': break; // the lintel draws both posts
      case 'berserker-yard': this.yardWall(s,w,h,d);break;
      case 'court-roof':
        if(a.x<plan.berserkerGate.x || b.x>plan.berserkerGate.back) return false;
        this.yardRoof(s,w,h,d);break;
      case 'garden-terrace':this.paving(w,h,d);break;
      case 'garden-balustrade':this.balustrade(w,h,d);break;
      case 'archers-walk':this.paving(w,h,d,true);break;
      case 'archers-parapet':this.archerParapet(w,h,d);break;
      case 'pagoda-wall': this.room(s,w,h,d);break;
      case 'pagoda-edge':case 'pagoda-floor': {
        const start=this.indices.length;
        // One flush deck. The wash draws the joints in world space, so a
        // subpixel crack can never expose a second edge beneath the boards.
        this.box(ink,0,(h-.078)/2,0,w,h-.078,d);
        this.box('#c1bbad',0,h-.039,0,w,.078,d);
        for(let z=Math.ceil(a.z*2)/2;z<b.z;z+=.5)
          this.box(beam,0,-.033,z-this.origin.z,w,.066,.082);
        this.recordRoof(start);
        const [cx,cz]=plan.pagoda;
        for(const x of [a.x,b.x]) for(const z of [a.z,b.z])
          if(Math.abs(Math.abs(x-cx)-9.4)<.001 && Math.abs(Math.abs(z-cz)-8)<.001)
            this.festivalLantern(x-this.origin.x+Math.sign(cx-x)*.65,z-this.origin.z+Math.sign(cz-z)*.65);
        break;
      }
      case 'pagoda-stair':
        this.box(cedar,0,(h-.06)/2,0,w,h-.06,d);
        this.box('#c1bbad',0,h-.03,0,w,.06,d);
        this.box(honey,w/2+.015,h-.062,0,.03,.031,d-.08);
        break;
      case 'pagoda-rail':this.rail(w,h,d);break;
      case 'hall-edge':case 'door-sill':
        if(AUTUMN_WIDER_ON.on || b.x>plan.hallCorner.x || a.x<plan.hallCorner.x-2 || b.y>this.gardenFloor || a.z<plan.bounds.z0 || b.z>plan.hallCorner.z) return false;
        // Keep the threshold a finger above the snowy hall floor.
        if(s.tag==='door-sill') this.box(masonry,.025,(h+.04)/2,0,w+.05,h+.04,d);
        else this.box(masonry,0,h/2,0,w,h,d);
        break;
      case 'forecourt-floor':
        // The threshold bridges the terrain cut. Keep the lip clear of
        // the sloped terrain, without wrapping trim over the last step.
        this.capBox(slate,0,(h+.04)/2,0,w,h+.04,d);
        break;
      case 'court-platform':
        if(a.x===plan.bowStand.x0 && a.z===plan.bowStand.z0) {
          this.bowStand(w,h,d);
          break;
        }
        this.box(masonry,0,(h-.18)/2,0,w,h-.18,d);
        this.capBox(slate,0,h-.09,0,w,.18,d);
        break;
      case 'court-stair':
        this.paving(w,h,d,a.x>=plan.berserkerGate.stair.x0);
        break;
      case 'temple-gatehouse':
        if(h>3) {
          const sign=Math.sign(-this.origin.x),x=sign*(w/2-.27);
          this.box(masonry,-sign*.27,(h-.28)/2,0,w-.54,h-.28,d);
          this.box(beam,x,(h-.28)/2,0,.54,h-.28,d+.16);
          for(const y of [h-.88,h-2.3,h-6]) this.box(ink,x,y,0,.59,.19,d+.23);
        } else {
          this.box(beam,0,(h-.28)/2,0,w,h-.28,d+.16);
          this.box(red,0,h*.53,-d/2-.115,w,.36,.07);
          this.box(gold,0,h*.53,-d/2-.17,.48,.48,.04,Math.PI/4);
        }
        this.box(tile,0,h-.14,0,w,.28,d+.26);
        break;
      case 'court-coping':
        if(!AUTUMN_WIDER_ON.on && a.z>=plan.bounds.z0 && b.z<=plan.hallCorner.z && a.x>=-42 && b.x<=plan.hallCorner.x) {
          this.capBox(tile,0,h/2,0,w,h,d);
          break;
        }
        if(a.z<plan.gate.z || b.z>900 || a.x< -9 || b.x>9) return false;
        // Slide-off strips span all three gatehouse pieces. Butt them
        // together, without a projecting rim around each collision cut.
        this.capBox(tile,0,h/2,0,w,h,d);
        break;
      case 'court-ice': case 'court-wall': case 'stair-tower': case 'lintel':
        return this.boundary(s,w,h,d);
      default:return this.gardenPiece(s,w,h,d);
    }
    return true;
  }
}
