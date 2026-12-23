import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

const timber = ['#754633', '#83523a', '#674234', '#916143', '#583629'];
const split = ['#b48659', '#b1774e', '#c89962', '#926440'];
const iron = '#272023', tar = '#412c28', straw = '#c69962';
const cube = new T.BoxGeometry();
const log = new T.CylinderGeometry(.5,.5,1,8,1,true);
const point = new T.ConeGeometry(.5,1,8,1,true);
const rim = new T.TorusGeometry(.41,.047,4,12);

/** One piece of the hollow's wooden lookout, in world space. The ordinary
 * wall bucket supplies the material, shadows, culling and disposal. */
export function sakuraWatch(s: Solid) {
  const {min:a,max:b}=s.box, w=b.x-a.x,h=b.y-a.y,d=b.z-a.z;
  const x=(a.x+b.x)/2,y=(a.y+b.y)/2,z=(a.z+b.z)/2;
  const rng=new Rng(s.id+5737), xyz:number[]=[], rgb:number[]=[], indices:number[]=[];
  const p=new T.Vector3(), tint=new T.Color();
  function stamp(g:T.BufferGeometry,c:string,X:number,Y:number,Z:number,W:number,H:number,D:number,tilt=0,slope=0) {
    const start=xyz.length/3, cos=Math.cos(tilt),sin=Math.sin(tilt);
    tint.set(c);
    for(let i=0;i<g.attributes.position.count;i++) {
      p.fromBufferAttribute(g.attributes.position,i);
      const u=p.x*W, v=p.y*H;
      xyz.push(X+cos*u-sin*v,Y+sin*u+cos*v+slope*u,Z+p.z*D);
      rgb.push(tint.r,tint.g,tint.b);
    }
    for(const i of g.index!.array) indices.push(start+i);
  }
  const board=(c:string,X:number,Y:number,Z:number,W:number,H:number,D:number,tilt=0,slope=0)=>
    stamp(cube,c,X,Y,Z,W,H,D,tilt,slope);
  const wood=()=>rng.pick(timber);

  switch(s.tag) {
    case 'camp-watch-palisade': {
      // Neighbouring boxes overlap by one post. Faceted trunks meet along
      // a line instead of putting two flat, flickering walls in the overlap.
      const tip=rng.range(.32,.56), shoulder=b.y-tip;
      stamp(log,wood(),x,(a.y+shoulder)/2,z,w,h-tip,d);
      stamp(point,rng.pick(split),x,b.y-tip/2,z,w,tip,d);
      if(s.id%3===0) for(const off of [.82,.90,1.01])
        stamp(log,off===.90?iron:straw,x,b.y-off,z,w+.032,.061,d+.032);
      break;
    }
    case 'camp-watch-post': {
      // Keep the whole two-metre shooting window open. No cross rails or
      // braces above the deck, just rope and black iron on the uprights.
      board(wood(),x,y,z,w-.014,h,d-.014);
      for(const off of [.19,1.79,2.52]) {
        board(iron,x,b.y-off,z,w+.012,.171,d+.012);
        for(const sign of [-1,1]) board(straw,x,b.y-off+sign*.052,z,w+.028,.034,d+.028);
      }
      break;
    }
    case 'camp-watch-stair':
      board(tar,x,y-.052,z,w,h-.104,d-.038);
      board(wood(),x,b.y-.052,z,w,.104,d);
      for(const side of [-1,1]) {
        board(wood(),x,y-.052,z+side*(d/2-.015),w-.023,h-.104,.034);
        board(iron,x,b.y-.055,z+side*(d/2+.009),.084,.048,.022);
      }
      break;
    case 'camp-watch-floor': {
      board(tar,x,y-.045,z,w,h-.09,d);
      for(let i=0;i<9;i++) {
        const start=a.z+i*d/9;
        board(rng.pick(split),x,b.y-.045,start+(d/9-.012)/2,w,.09,d/9-.012);
        board(tar,x,b.y-.045,start+d/9-.006,w,.09,.012);
      }
      // Fly the pennant east from the south-east post. Leave the entry's
      // sight line to the archer clear even from the far side of the stair.
      const pole=b.x-.11, centre=pole+.31, front=a.z-.11, top=b.y+1.83;
      board(iron,centre,top,front,.97,.069,.067);
      board(straw,pole,top,a.z-.055,.064,.113,.27);
      const tears=[.45,.68,.36,.12,.22,.03,.58,.39,.81];
      for(let i=0;i<tears.length;i++) {
        const len=1.58+tears[i], depth=front+.024*Math.sin(i*1.4);
        board(i%3?'#a42e20':'#83241e',centre+(i-4)*.098,top-len/2,depth,.098,len,.046);
      }
      board(iron,centre,top-.61,front-.072,.49,.49,.026,Math.PI/4);
      for(const i of [-1,0,1]) board(straw,centre+i*.105,top-.61-i*.046,front-.099,.045,.31,.018,-.32);
      break;
    }
    case 'camp-watch-base': {
      board(tar,x,y,z,w-.02,h,d-.065);
      for(let i=0;i<9;i++) board(wood(),a.x+(i+.5)*w/9,y,z,w/9-.014,h-.018,d);
      for(const side of [-1,1]) {
        const face=z+side*(d/2+.029);
        for(const off of [.23,2.31]) board(iron,x,b.y-off,face,w+.03,.135,.084);
        board('#996143',x,b.y-1.26,face+side*.046,Math.hypot(w-.18,2),.177,.068,side*.73);
      }
      break;
    }
    case 'camp-watch-roof': {
      // Both shallow slabs rise east, one board's thickness per half.
      // Cut the upper skin on the bias, keeping the soffit at the solid.
      const rise=.15, slope=rise/w, lip=h<.22?-.085:.085;
      board(tar,x,y,z,w,h,d);
      for(let i=0;i<9;i++) {
        const run=d/9, edge=rng.range(.19,.31);
        board(wood(),x+lip,b.y+rise/2+.028+slope*lip,a.z+(i+.5)*run,w+.17,.105,run-.01,0,slope);
        if(i===0 || i===8) board(iron,x+lip,b.y+rise/2-.039+slope*lip,i===0?a.z-edge/2:b.z+edge/2,w+.17,.154,edge,0,slope);
      }
      if(lip>0) board(tar,b.x+.092,b.y+rise+.066,z,.132,.153,d+.54);
      break;
    }
    case 'camp-watch-cart': {
      // Broken freight carts: solid bundled cargo above the wheels, not
      // a hollow wagon the player might expect to jump into.
      board(tar,x,b.y-.88,z,w,.22,d-.24);
      for(let i=0;i<4;i++) board(wood(),x,b.y-.68+i*.177,z,w-.022,.164,d-.26);
      for(const side of [-1,1]) {
        board(iron,x+side*w*.36,b.y-.47,z,.099,.94,d-.201);
        const wheel=z+side*(d/2-.045), axle=b.y-1.047;
        stamp(rim,iron,x,axle,wheel,1,1,1);
        for(let i=0;i<4;i++) board('#986241',x,axle,wheel,.82,.044,.054,i*Math.PI/4);
        board(iron,x,axle,wheel,.16,.16,.154);
      }
      board('#98734e',x,b.y-.077,z,w-.067,.154,d-.31);
      break;
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(rgb,3));
  g.setIndex(indices);
  return g;
}
