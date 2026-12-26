import * as T from 'three';
import type { Box3 } from '../../core/math';
import type { Solid } from '../../core/contract';
import { Joinery, cedar, oak, root, iron, red, gold } from './keepJoinery';
import { Finish, Room } from './keepWash';

const pi=Math.PI;
export function size({min:a,max:b}: Box3) {
  return { x:(a.x+b.x)/2, y:(a.y+b.y)/2, z:(a.z+b.z)/2, w:b.x-a.x, h:b.y-a.y, d:b.z-a.z };
}

function pillar(j:Joinery,box:Box3) {
  const {x,y,z,w,h,d}=size(box), bottom=box.min.y, cold=j.room===Room.Knights;
  j.box(x,y,z,w,h,d,cold?0x797281:0x795653,cold?Finish.Stone:Finish.Timber);
  for(const [dy,r,rise,c] of [[.12,.114,.24,0x958895],[.29,.065,.095,iron],[.36,.045,.028,gold],
      [h-.61,.057,.14,root],[h-.4,.093,.28,cedar],[h-.13,.14,.26,root]]) {
    j.box(x,bottom+dy,z,w+2*r,rise,d+2*r,c,c===gold?Finish.Metal:Finish.Timber);
  }
  for(const sign of [-1,1]) {
    const angle=sign===1?0:pi, front=z+sign*d/2;
    j.standard(x,bottom+2.94,front,angle,cold);
    const side=j.face(x+sign*w/2,z,sign*pi/2);
    for(const u of [-1,1])side(u*(d/2-.06),y,.014,.067,h-.7,.055,root);
    for(const v of [.54,h-.86])for(const u of [-1,1])side(u*.37,bottom+v,.051,.068,.068,.034,gold,Finish.Metal);
  }
}

// A closed timber base, not scaffolding the player could pass under. All
// joinery hangs below the walkable plane, including the pale grasping edge.
function archerStand(j:Joinery,box:Box3,room:Box3) {
  const {x,z,w,h,d}=size(box), foot=box.min.y, top=box.max.y;
  j.box(x,foot+(h-.42)/2,z,w-.12,h-.42,d-.12,root);
  j.box(x,top-.33,z,w+.068,.26,d+.068,cedar);
  j.box(x,top-.2,z,w+.13,.064,d+.13,root);
  j.box(x,top-.106,z,w+.19,.132,d+.19,0xf5d299,Finish.Ledge);
  j.box(x,top-.02,z,w+.19,.04,d+.19,0xd4a878,Finish.Boards);
  for(const u of [-1,1])for(const v of [-1,1]) {
    const X=x+u*(w/2-.135), Z=z+v*(d/2-.135);
    j.box(X,foot+(h-.44)/2,Z,.356,h-.44,.356,oak);
    j.box(X,foot+.16,Z,.414,.32,.414,iron,Finish.Metal);
    j.box(X,top-.53,Z,.448,.194,.448,red);
  }
  // The stand by the arch has a third exposed face. Brace every side
  // open to the room, but don't build a layer buried against a wall.
  for(const sign of [-1,1])for(const alongX of [true,false]) {
    const axis=alongX?'z':'x', edge=sign>0?'max':'min';
    if(Math.abs(room[edge][axis]-box[edge][axis])<.01)continue;
    const width=alongX?w:d, front=(alongX?d:w)/2;
    const b=j.face(x,z,alongX?(sign>0?0:pi):sign*pi/2);
    const pitch=(width-.59)/6;
    for(let i=0;i<6;i++)b((i-2.5)*pitch,foot+(h-.18)/2,front-.057,pitch-.012,h-.65,.065,0x5e3730);
    b(0,foot+.23,front-.012,width-.46,.24,.106,cedar);
    b(0,top-.48,front+.038,.56,.18,.117,oak);
    const run=width/2-.43, rise=h-.94;
    for(const end of [-1,1]) {
      const post=end*(width/2-.135);
      const length=Math.hypot(run,rise), angle=end*Math.atan2(run,rise);
      b(end*(.15+run/2),top-.46-rise/2,front-.006,.21,length+.095,.132,0xb07851,Finish.Timber,angle);
      b(post,top-.34,front+.055,.259,.217,.075,iron,Finish.Metal);
      b(post,top-.34,front+.106,.082,.082,.042,gold,Finish.Metal,pi/4);
    }
  }
}

function ceilingBeam(j:Joinery,box:Box3) {
  const {x,y,z,w:length,h,d:span}=size(box),lo=box.min.y, b=j.face(x,z,0);
  b(0,y,0,length,h,span,cedar);
  for(const sign of [-1,1]) {
    b(0,lo,sign*(span/2-.056),length,.165,.179,root);
    b(0,lo+.081,sign*(span/2+.028),length,.028,.027,red);
  }
  const count=Math.ceil(length/3.8);
  for(let i=0;i<count;i++) {
    const u=((i+.5)/count-.5)*length;
    b(u,y,0,.156,h+.065,span+.093,iron,Finish.Metal);
    for(const sign of [-1,1])b(u,y,sign*(span/2+.059),.068,.068,.031,gold,Finish.Metal);
  }
}

// Horizontal scabbards on the low rests. Keep the rush lane clear: all
// hilts, wedges and cross-pieces stay within the footprint of the rack.
function armour(j:Joinery,box:Box3) {
  const {x,z,w,d,h}=size(box),floor=box.min.y, b=j.face(x,z,0);
  b(0,floor+.094,0,w,.188,d,root);
  b(0,floor+.158,0,w+.04,.052,d+.04,red);
  const bays=Math.max(1,Math.round(w/2)),pitch=w/bays;
  for(let k=0;k<bays;k++) {
    const u=pitch*((k+.5)-bays/2);
    for(const sign of [-1,1]) {
      b(u+sign*pitch*.27,floor+h/2,0,.113,h,.147,oak);
      b(u+sign*pitch*.27,floor+.26,0,.175,.13,d*.86,cedar);
    }
    for(let i=0;i<3;i++) {
      const y=floor+.354+i*(h-.41)/2,t=.14;
      b(u,y,t,pitch*.88,.074,.073,i===2?0xc7d7df:iron,Finish.Metal);
      b(u-pitch*.25,y,t,.037,.191,.13,gold,Finish.Metal);
      for(let n=0;n<6;n++)b(u+pitch*(-.41+n*.027),y,t,.02,.086,.085,red,Finish.Cloth,.38);
    }
  }
}

// The circular end of a bale faces into the aisle. Brass-bound casks and
// woven rice bundles use the same low-sided lathe, not individual meshes.
function shelf(j:Joinery,box:Box3,room:Box3) {
  const {x,z,w,d,h}=size(box),base=box.min.y,centre=size(room);
  const angle=w>d?(z>centre.z?pi:0):(x>centre.x?-pi/2:pi/2);
  const b=j.face(x,z,angle),length=Math.max(w,d),depth=Math.min(w,d);
  const bays=Math.max(1,Math.round(length/2.36)), pitch=length/bays, rise=(h-.16)/3;
  for(let i=0;i<=bays;i++)for(const sign of [-1,1])
    b((i/bays-.5)*(length-.1),base+h/2,sign*(depth/2-.06),.107,h,.115,oak);
  for(let i=0;i<4;i++) {
    const y=base+.086+i*rise;
    b(0,y,0,length,.1,depth,oak);
    b(0,y-.054,depth/2-.036,length,.066,.096,root);
    if(i===3)break;
    const count=Math.max(1,Math.floor((pitch-.15)/.65)),space=(pitch-.15)/count;
    const r=Math.min(space*.45,rise*.41);
    for(let bay=0;bay<bays;bay++)for(let k=0;k<count;k++) {
      const u=(bay+.5)*pitch-length/2+(k+.5-count/2)*space;
      const X=x+u*Math.cos(angle),Z=z-u*Math.sin(angle),Y=y+.052+r;
      const straw=(i+bay)%2===0;
      const hoop=(offset:number,radius:number,len:number,color:number,finish:Finish)=> {
        j.put(new T.CylinderGeometry(radius,radius,len,10,1,offset!==0),X+offset*Math.sin(angle),Y,Z+offset*Math.cos(angle),color,finish,1,1,1,angle+pi/2,pi/2);
      };
      hoop(0,r,depth*.92,straw?0xe7ae66:0xab6242,straw?Finish.Straw:Finish.Timber);
      for(const t of [-.3,.31])hoop(t*depth,r+.016,.042,straw?root:iron,Finish.Metal);
      for(const sign of [-1,1])b(u+sign*r*.36,Y,depth*.46,.027,r*1.78,.026,root);
      b(u,Y,depth*.46+.012,r*1.89,.028,.025,root);
    }
  }
}

export function fixture(j:Joinery,s:Solid,room:Box3) {
  switch(s.tag) {
    case 'maze-pillar':return pillar(j,s.box);
    case 'maze-beam':return ceilingBeam(j,s.box);
    case 'maze-tower':return archerStand(j,s.box,room);
    case 'maze-rack':return armour(j,s.box);
    case 'maze-shelf':return shelf(j,s.box,room);
  }
}
