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
  function stamp(g:T.BufferGeometry,c:string,X:number,Y:number,Z:number,W:number,H:number,D:number,tilt=0) {
    const start=xyz.length/3, cos=Math.cos(tilt),sin=Math.sin(tilt);
    tint.set(c);
    for(let i=0;i<g.attributes.position.count;i++) {
      p.fromBufferAttribute(g.attributes.position,i);
      const u=p.x*W, v=p.y*H;
      xyz.push(X+cos*u-sin*v,Y+sin*u+cos*v,Z+p.z*D);
      rgb.push(tint.r,tint.g,tint.b);
    }
    for(const i of g.index!.array) indices.push(start+i);
  }
  const board=(c:string,X:number,Y:number,Z:number,W:number,H:number,D:number,tilt=0)=>
    stamp(cube,c,X,Y,Z,W,H,D,tilt);
  const wood=()=>rng.pick(timber);

  switch(s.tag) {
    case 'camp-watch-run':
    case 'camp-watch-cap': {
      // Both halves use the footprint alone for spacing: each point seats
      // on its own shaft, even where the next panel steps down the hill.
      const alongX=w>d, length=Math.max(w,d), count=Math.round(length/.46);
      // Interlock the octagons at the turn and where the curve runs in.
      const pitch=length/count, span=pitch+.22, thick=Math.min(w,d)+.06;
      for(let i=0;i<count;i++) {
        const X=alongX?a.x+(i+.5)*pitch:x, Z=alongX?z:a.z+(i+.5)*pitch;
        const W=alongX?span:thick, D=alongX?thick:span;
        if(s.tag==='camp-watch-cap') stamp(point,rng.pick(split),X,y,Z,W,h,D);
        else {
          stamp(log,wood(),X,y,Z,W,h,D);
          if(i===1 && s.id%3!==0) stamp(log,straw,X,b.y-.5,Z,W+.032,.09,D+.032);
        }
      }
      break;
    }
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
    case 'camp-watch-beam': {
      board(wood(),x,y,z,w,h,d);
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
    case 'camp-watch-steps': {
      // The return climbs beside the archer, not through the shooting bay.
      // Run boards from the common east edge so the two solids at the
      // turn share grain and seams as a single L-shaped deck.
      const tread=w<.6, n=tread?1:Math.round(w/.28), pitch=tread?w:.28;
      const top=b.y-.052, mid=y-.052, depth=h-.104;
      board(tar,x,mid,z,w-.056,depth,d-.056);
      for(let i=0;i<n;i++) {
        const right=b.x-i*pitch, left=i===n-1?a.x:right-pitch;
        const gap=i===n-1?0:.014, span=right-left, u=right-span/2;
        const tone=tread?wood():timber[(Math.round(right*100)+i)%timber.length];
        board(tone,u+gap/2,top,z,span-gap,.104,d);
        if(gap) board(tar,left+gap/2,top,z,gap,.104,d);
        for(const sign of [-1,1]) {
          board(wood(),u,mid,z+sign*(d/2-.025),span-.012,depth,.032);
          board(iron,u,top,z+sign*(d/2-.006),.064,.041,.012);
        }
      }
      // Brace the tall outside wall without crossing the collision face.
      // The last, deeper piece turns back behind the steps.
      if(d<1.5) {
        if(!tread || s.id%3===0) for(const at of tread?[x]:[a.x+.12,b.x-.12]) {
          board(tar,at,mid,b.z-.012,.163,depth,.019);
          for(const drop of [.28,1.97]) if(drop<h-.08)
            board(iron,at,b.y-drop,b.z-.005,.19,.14,.01);
        }
        if(!tread) {
          const run=w-.25, rise=Math.min(1.7,h-.72);
          board('#a2704b',x,b.y-.3-rise/2,b.z-.007,Math.hypot(run,rise),.16,.012,Math.atan2(rise,run));
          for(const drop of [.28,.3+rise]) board(tar,x,b.y-drop,b.z-.015,w-.02,.136,.019);
        }
      }
      // Close the ends with upright boards and a pair of recessed straps.
      const count=Math.round(d/.26);
      for(const side of [-1,1]) {
        for(let j=0;j<count;j++) board(wood(),x+side*(w/2-.023),mid,a.z+(j+.5)*d/count,.026,depth,d/count-.012);
        for(const drop of [.22,.9]) if(drop+.04<h) board(iron,x+side*(w/2-.007),b.y-drop,z,.014,.08,d-.04);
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
      // Crossbeams sit directly on the posts. Even the bindings stay
      // inside the slab, clear of the archer's two metres of headroom.
      const skin=.075, beam=h-skin, cy=a.y+beam/2;
      for(const at of [a.z+.15,z,b.z-.15]) {
        board(tar,x,cy,at,w,beam,.23);
        for(const side of [-1,1]) {
          const end=x+side*(w/2-.17);
          board(iron,end,cy,at,.14,beam-.004,.242);
          for(const off of [-.032,.032]) board(straw,end+off,cy,at,.026,beam-.01,.255);
        }
      }
      // Weathered boards run across the beams. Inlay the shadow of each
      // split flush with the top: no holes underfoot or raised edge trim.
      const count=Math.round(w/.27), top=b.y-skin/2;
      let left=a.x;
      for(let i=1;i<=count;i++) {
        const gap=i===count?0:rng.range(.011,.019);
        const right=i===count?b.x:a.x+w*i/count+rng.range(-.035,.035);
        const width=right-left-gap, tone=rng.pick(split);
        const length=i%4===2?d/2-.009:d;
        board(tone,left+width/2,top,a.z+length/2,width,skin,length);
        if(length<d) {
          board(iron,left+width/2,top,z,width,skin,.018);
          board(rng.pick(split),left+width/2,top,b.z-length/2,width,skin,length);
        }
        if(gap) board(iron,right-gap/2,top,z,gap,skin,d);
        left=right;
      }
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
