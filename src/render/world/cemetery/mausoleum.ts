import { Vector3 } from 'three';
import type { Solid } from '../../../core/contract';
import type { Box3 } from '../../../core/math';
import type { Heightfield } from '../../../core/terrain';
import type { Forms } from '../forms';
import { Brush, moss, slate, tau } from './brush';

const ink='#242630', stone='#555e65', frost='#e2eaed', bronze='#be9b59';
const center=({min,max}:Box3)=>({x:(min.x+max.x)/2,z:(min.z+max.z)/2,w:max.x-min.x,d:max.z-min.z});

// The roof really has four separate heights. Keep the risers dark under
// rolled tile ends, and turn up the last few tiles instead of adding tips
// beyond the solid. The shallow porch has its own matching eave.
function tiles(p:Brush,b:Box3,porch=false) {
  const {x,z,w,d}=center(b),y=b.max.y,front=b.min.z,r=p.random;
  const n=Math.round(w/.32),pitch=w/n;
  p.block(x,z,w+.12,d+.12,y-.33,y-.09,ink);
  for(let i=0;i<n;i++) {
    const X=b.min.x+pitch*(i+.5),edge=Math.min(i,n-1-i);
    const top=y+.075*Math.max(0,1-edge/4)**2;
    const shade=r.pick(['#394453','#445261','#4d5760']);
    p.block(X,z,pitch-.008,d+.16,y-.25,top-.045,shade);
    p.stem(new Vector3(X,top-.046,front-.093),new Vector3(X,top-.046,b.max.z-.035),.082,.074,stone,7);
    p.stroke(X,top-.05,front-.124,.13,.13,ink,Math.PI/4);
    p.stroke(X,top-.05,front-.127,.069,.069,'#899099',Math.PI/4);
    if(r.chance(.92)) {
      // A patchy lip of snow catches the light even from below the eaves.
      const depth=d+(Math.sin(i*.66+y)+r.range(-.65,.65)>.15?-r.range(.15,.62):.103);
      p.block(X,b.max.z-depth*.5,pitch-.003,depth,top-.045,top+r.range(.038,.068),frost);
    }
    if(!porch && i%2===0) p.block(X,z,.14,d+.18,y-.42,y-.275,'#4f4441');
  }
}

// A weathered double door, split chrysanthemum seal and a straw rope.
function doorway(p:Brush,x:number,z:number,y:number,top:number) {
  const h=top-y,cy=y+h*.56;
  p.block(x,z-.047,3.35,.13,y,top,ink);
  for(let j=0;j<12;j++) p.block(x+(j-5.5)*.21,z-.098,.2,.048,y+.08,top-.08,
    p.random.pick(['#463838','#352d32','#423637']));
  for(const s of [-1,1]) {
    p.block(x+1.46*s,z-.09,.32,.092,y,top,stone);
    for(const H of [y+.42,top-.55]) {
      p.stroke(x+.94*s,H,z-.127,.65,.102,ink);
      for(const u of [.73,1.14]) p.stroke(x+s*u,H,z-.13,.046,.046,bronze,.75);
    }
    p.stroke(x+.17*s,cy-.85,z-.13,.119,.16,bronze,.78);
    p.stroke(x+.17*s,cy-.85,z-.132,.071,.077,ink,.78);
  }
  for(let i=0;i<36;i++) {
    const a=tau*i/36,c=Math.cos(a),s=Math.sin(a);
    p.stroke(x+.595*c,cy+.595*s,z-.13,.042,.11,bronze,a);
    if(i%3===0) {
      p.stroke(x+.29*c,cy+.29*s,z-.129,.334,.18,bronze,a);
      p.stroke(x+.38*c,cy+.38*s,z-.131,.17,.085,ink,a);
    }
  }
  p.stroke(x,cy,z-.135,.16,.16,bronze,.785);
  p.stroke(x,cy,z-.139,.024,1.38,ink);
  const knot=(u:number)=>new Vector3(x+1.91*u,top-.36+.3*u*u,z-.108);
  for(let j=-8;j<8;j++) {
    const q=knot(j/8);
    p.stem(q,knot((j+1)/8),.032,.032,'#b49b6e');
    if(Math.abs(j)%4===2) for(let k=0;k<3;k++)
      p.stroke(q.x+(k%2)*.05,q.y-.071-k*.094,z-.123,.084,.131,'#e2d7bd',k%2?.49:-.49);
  }
}

function hall(p:Brush,b:Box3,floor:number,canopy:Box3) {
  const {min,max}=b,{x,z,w,d}=center(b),r=p.random;
  p.block(x,z,w,d,min.y,max.y-.18,'#343943');
  tiles(p,b);
  if(min.z!==canopy.max.z) return;
  const dz=min.z,height=(max.y-.45-floor)/7;
  for(let j=0;j<7;j++) {
    const y=floor+j*height;
    for(let a=min.x;a<max.x;) {
      const end=Math.min(max.x,a+r.range(.88,1.72));
      if(end-a>.025) p.block((a+end)/2,dz,end-a-.02,r.range(.085,.14),y+.011,y+height-.012,r.pick(slate));
      a=end;
    }
  }
  for(const s of [-1,1]) {
    p.block(x+s*(w/2-.27),dz,.44,.225,floor,max.y-.32,stone);
    for(let i=0;i<4;i++) {
      let X=x+s*r.range(2.85,5.33),Y=floor+r.range(.97,3.72);
      for(let j=0;j<5;j++) {
        const a=r.range(-.72,.72),h=r.range(.13,.29);
        p.stroke(X,Y,dz-.074,.029,h,ink,a);
        X+=h*Math.sin(a);Y-=h*Math.cos(a);
      }
    }
    for(let k=0;k<5;k++) p.block(x+s*r.range(2.54,5.61),dz-.056,.43,.08,floor,floor+r.range(.06,.19),r.pick(moss));
  }
  doorway(p,x,dz,floor,canopy.min.y);
}

function floorSlabs(p:Brush,b:Box3) {
  const {x,z,w,d}=center(b),n=Math.round(w/1.2),rows=Math.max(1,Math.round(d/.81));
  p.block(x,z,w,d,b.min.y,b.max.y-.028,stone);
  for(let i=0;i<n;i++) for(let j=0;j<rows;j++) {
    p.block(b.min.x+(i+.5)*w/n,b.min.z+(j+.5)*d/rows,w/n-.013,d/rows-.008,
      b.max.y-.078,b.max.y,p.random.pick(['#929492','#a8a398','#84898a','#9ea29f']));
  }
}

// Interpolate the lane from the actual gap between rear wall caps; the
// cove rises on the way to the stair, so each corner samples its own foot.
function approach(p:Brush,solids:readonly Solid[],stair:Box3) {
  const walls=solids.filter(s=>s.tag==='cemetery-wall').map(s=>s.box);
  const z=Math.max(...walls.map(b=>b.max.z));
  const rear=walls.filter(b=>b.max.z===z).sort((a,b)=>a.min.x-b.min.x);
  const {x}=center(stair);
  let left=-1,best=Infinity;
  for(let i=0;i+1<rear.length;i++) {
    const a=rear[i].max.x,b=rear[i+1].min.x,gap=Math.abs(x-(a+b)/2);
    if(b-a>2 && gap<best) {left=i;best=gap;}
  }
  if(left<0) return;
  const a=rear[left].max.x,b=rear[left+1].min.x,start=(a+b)/2;
  const n=Math.ceil((stair.min.z-z)/.66),step=(stair.min.z-z)/n;
  for(let j=0;j<n;j++) {
    const t=(j+.5)/n,X=start+(x-start)*t*t*(3-2*t),Z=z+(j+.5)*step;
    const width=Math.min(b-a-.06+2*t,3.4);
    for(let i=-1;i<=1;i++) p.block(X+i*width/3,Z,width/3-.016,step-.02,-.13,p.random.range(.036,.055),p.random.pick(slate),0,true);
    for(const s of [-1,1]) p.tuft(X+s*(width/2+p.random.range(.2,.59)),Z,p.random.range(.19,.45),p.random.pick(moss));
  }
}

function upright(p:Brush,b:Box3,lamp:boolean) {
  const {x,z,w,d}=center(b),y=b.max.y;
  if(lamp) {
    // Keep even the neck substantial: the entire cylinder stops missiles.
    const r=w/2;
    p.turned(x,z,[[b.min.y,r],[y-1.68,r],[y-1.56,r-.09],[y-.91,r-.13],[y-.82,r]],stone,12);
    p.turned(x,z,[[y-.84,r],[y-.73,r],[y-.71,r-.05]],ink,12);
    p.block(x,z,.59,.59,y-.72,y-.31,'#76eaff');
    for(const a of [-.295,.295]) for(const c of [-.295,.295]) p.block(x+a,z+c,.065,.065,y-.73,y-.28,ink);
    p.block(x,z,.61,.61,y-.55,y-.517,stone);
    p.turned(x,z,[[y-.32,r],[y-.24,r],[y-.067,.22]],ink,12);
    p.turned(x,z,[[y-.222,r],[y-.044,.25],[y,.09]],frost,12);
  } else {
    p.block(x,z,w-.08,d-.08,b.min.y,y,stone);
    for(const h of [b.min.y+.31,y-.42]) {
      p.block(x,z,w+.06,d+.06,h,h+.14,ink);
      p.block(x,z,w,d,h+.135,h+.25,'#858a87');
    }
    for(const s of [-1,1]) p.stroke(x+s*w*.3,(b.min.y+y)*.5,b.min.z+.035,.035,y-b.min.y-.95,ink);
  }
}

export function mausoleum(solids:readonly Solid[],field:Heightfield) {
  const pieces=solids.filter(s=>s.tag?.startsWith('mausoleum-'));
  const parts=new Set(pieces);
  if(!parts.size) return;
  const of=(tag:string)=>pieces.filter(s=>s.tag===`mausoleum-${tag}`).sort((a,b)=>a.box.min.z-b.box.min.z);
  const stair=of('stair')[0]?.box,terrace=of('terrace')[0]?.box,porch=of('porch')[0]?.box;
  if(!stair||!terrace||!porch) return;
  const p=new Brush(field);
  for(const s of of('body')) hall(p,s.box,terrace.max.y,porch);
  const {x,z,w,d}=center(porch);
  p.block(x,z,w,d,porch.min.y,porch.max.y-.13,stone);
  p.block(x,porch.min.z,w,.16,porch.min.y,porch.min.y+.21,ink);
  tiles(p,porch,true);
  floorSlabs(p,terrace);
  for(const side of [-1,1]) {
    const length=(center(terrace).w-center(stair).w)/2;
    for(let j=0;j<3;j++) for(let i=0;i<3;i++) {
      const X=x+side*(center(stair).w/2+length*(i+.5)/3),Y=terrace.max.y-.116-j*.39;
      p.block(X,terrace.min.z,length/3-.021,p.random.range(.068,.1),Y-.374,Y,p.random.pick(slate));
    }
  }
  for(const s of of('stair')) floorSlabs(p,s.box);
  for(const {box:b} of of('stone')) {
    const {x,z,w,d}=center(b),y=b.max.y;
    p.block(x,z,w+.1,d+.1,b.min.y,y-.67,stone);
    p.block(x,z,w,d,y-.71,y-.04,p.random.pick(slate));
    p.block(x,z,w+.018,d+.018,y-.046,y,frost);
    for(let j=0;j<4;j++) p.stroke(x,y-.17-j*.1,b.min.z-.004,.073,.041,ink,p.random.range(-.6,.6));
  }
  const masonry=p.finish();
  approach(p,solids,stair);
  const paving=p.finish();
  const props=[...of('pillar'),...of('lantern')].map(s=>{
    upright(p,s.box,s.tag==='mausoleum-lantern');
    return {solid:s,geometry:p.finish()};
  });
  // The whole cove shares a static cell. Only the four upright pieces
  // the camera can cross fade, each independently of the door and floor.
  function draw(f:Forms) {
    f.litter(masonry,true);
    f.litter(paving,true);
    for(const {solid,geometry} of props) {
      if(solid.cameraTag==='fades') f.markProp(()=>f.litter(geometry,true));
      else f.litter(geometry,true);
    }
  }
  return {parts,masonry,paving,props,draw,origin:terrace.min};
}
