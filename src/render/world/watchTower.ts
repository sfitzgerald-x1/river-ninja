import * as T from 'three';
import type { Solid } from '../../core/contract';
import { WatchBrush, type Point, edge, gold, lacquer, oak, sumi, turn } from './watchBrush';
import { watchStone } from './watchStone';
import { boost, brokenRail, joist, rubble, wallWalk } from './watchBreak';

const cx=({box:{min,max}}:Solid)=>(max.x+min.x)/2;
const cz=({box:{min,max}}:Solid)=>(max.z+min.z)/2;
const radius=(s:Solid)=>s.box.max.x-cx(s);
const bottomFirst=(a:Solid,b:Solid)=>a.box.min.y-b.box.min.y;
const tags=new Set(['watch-shaft','watch-stair','watch-landing','watch-bay','watch-bay-cover','watch-bracket',
  'watch-beam','watch-gallery','watch-parapet','watch-post','watch-roof','watch-footing','watch-cliff','watch-band','watch-ledge',
  'watch-axle','watch-wheel-frame','watch-broken','watch-break-walk','watch-break-rail','watch-break-rubble','watch-break-sill']);
const boards=['#ad7444','#996038','#915331','#a7693b','#925b39'];
const slate=['#414951','#4b5663','#3e444d','#49515b'];

/** The fall's back wall is part of the snowy ridge, not tower masonry. Use
 * the ground wash, including the same world-space seams and powder drifts.
 * The lip is 30 cm in front: cut the rock back into the solid, never out
 * across the water. Keep the combined crest and face offset under 15 cm. */
export function watchCliff({box:{min,max}}:Solid,wash:T.Material) {
  const w=max.x-min.x,h=max.y-min.y,d=max.z-min.z;
  const g=new T.BoxGeometry(w,h,d,Math.ceil(w/.94),Math.ceil(h/2.45),2);
  const p=g.attributes.position,stone=new T.Color('#84919c');
  const colors=new T.Float32BufferAttribute(new Float32Array(p.count*3),3);
  const paint=new T.Uint8BufferAttribute(new Uint8Array(p.count*4),4,true);
  for(let i=0;i<p.count;i++) {
    // The six grids meet at repeated vertices. Deform by position alone
    // so a fracture continues over the crest without opening a seam.
    const x=min.x+w/2+p.getX(i),y=min.y+h/2+p.getY(i),z=p.getZ(i);
    const bed=Math.sin(.91*x-.34*y),chip=Math.sin(4.1*x+.68*y)*Math.sin(2.7*y-.31*x);
    const inset=.068+.031*bed+.024*chip;
    const crest=.062*Math.sin(2.4*x+.8*z)+.02*Math.sin(5.7*x-3*z);
    const u=x+.17*chip*Math.min(1,x-min.x,max.x-x);
    const v=y+(.24*bed+.1*chip)*Math.min(1,y-min.y,max.y-y)+crest*Math.max(0,1+y-max.y);
    p.setXYZ(i,u,v,min.z+d/2+z*(1-2*inset/d));
    colors.setXYZ(i,stone.r,stone.g,stone.b);
    paint.setZ(i,1);
  }
  g.computeVertexNormals();
  g.setAttribute('color',colors);
  g.setAttribute('paintMix',paint);
  g.setAttribute('canopy',new T.Uint8BufferAttribute(new Uint8Array(p.count*4),4,true));
  g.setAttribute('ice',new T.Uint8BufferAttribute(new Uint8Array(p.count*2),2,true));
  g.setAttribute('damp',new T.Uint8BufferAttribute(new Uint8Array(p.count),1,true));
  const cliff=new T.Mesh(g,wash);
  cliff.name='Watch · rock behind the falls';
  cliff.receiveShadow=true;
  return cliff;
}

/** The mantle footings duplicate horizontal surfaces. The cliff is drawn
 * separately with the ridge, not as part of the tower's two detail levels. */
export function watchTower(walls:readonly Solid[]) {
  const shaft=walls.find(s=>s.tag==='watch-shaft');
  if(!shaft) return;
  const x=cx(shaft),z=cz(shaft);
  const all=walls.filter(s=>s.group===shaft.group&&tags.has(s.tag??''));
  const parts=(tag:string)=>all.filter(s=>s.tag===tag).sort(bottomFirst);
  const stairs=parts('watch-stair'),drums=parts('watch-shaft'),gallery=parts('watch-gallery')[0];
  const parapet=parts('watch-parapet'),tiles=parts('watch-roof');
  function draw(near:boolean) {
    const b=new WatchBrush(near);
    const walk=parts('watch-break-walk');
    watchStone(b,x,z,drums,stairs,parts('watch-bay'));
    wallWalk(b,walk,x,z);
    flights(b,stairs,parts('watch-landing'));
    const debris=parts('watch-break-rubble');
    if(debris.length) rubble(b,debris);
    for(const s of all) switch(s.tag) {
      case 'watch-landing': planking(b,s);break;
      case 'watch-bay': planking(b,s,Math.sign(cx(s)-x||cz(s)-z));break;
      case 'watch-band': hold(b,s);break;
      case 'watch-ledge': joist(b,s,x,z);break;
      case 'watch-break-rail': brokenRail(b,s);break;
      case 'watch-break-sill': boost(b,s);break;
      case 'watch-broken': {
        if(s.material==='stone') hold(b,s);
        else {
          const {min,max}=s.box;
          b.beam(oak,[cx(s),min.y+.1,cz(s)],[cx(s),max.y,cz(s)],.28);
          if(b.near) for(const dz of [-.09,0,.09]) {
            b.beam(edge,[cx(s),min.y+.12,cz(s)+dz],[cx(s)-.04,min.y+dz,cz(s)+dz],.074);
          }
        }
        break;
      }
      case 'watch-beam': case 'watch-bracket': timber(b,s);break;
      case 'watch-bay-cover': bayRail(b,s);break;
      case 'watch-post': pillar(b,s);break;
      case 'watch-axle': case 'watch-wheel-frame': trestle(b,s);break;
    }
    if(gallery) crown(b,gallery,parapet);
    tiles.forEach((tile,i)=>roof(b,tile,tiles[i+1],i===0));
    return b.geometry();
  }
  return {handled:new Set(all),cliffs:parts('watch-cliff'),mesh(material:T.Material) {
    const near=new T.Mesh(draw(true),material),far=new T.Mesh(draw(false),material);
    near.name='Watch · stair';far.name='Watch · across the river';
    near.castShadow=near.receiveShadow=true;far.visible=false;
    near.renderOrder=far.renderOrder=-1;
    near.geometry.computeBoundingBox();
    return {near,far,bounds:near.geometry.boundingBox!};
  }};
}

// A continuous timber soffit below the actual treads. Follow the changing
// centreline out to the last bay, restarting at every break for a landing.
function flights(b:WatchBrush,stairs:Solid[],landings:Solid[]) {
  let previous:Point[]|undefined;
  for(let i=0;i<stairs.length;i++) {
    const s=stairs[i],next=stairs[i+1];
    const a=previous?stairs[i-1]:s;
    const d=next&&Math.hypot(cx(s)-cx(next),cz(s)-cz(next))<radius(s)+radius(next)?next:s;
    const landing=!previous?landings.find(q=>Math.abs(q.box.max.y-s.box.max.y)<.001):undefined;
    if(b.near) tread(b,s,d,landing);
    if(!previous||d===s) {
      // Stop the rounded end at the plane of the stringer. Its top
      // belongs to the tread up close and the ramp in the distance.
      const other=previous?a:d,angle=Math.atan2(cx(s)-cx(other),cz(s)-cz(other));
      const sides=b.near?6:4;
      const cap=Array.from({length:sides+1},(_,i):Point=>{
        const t=angle+Math.PI*(i/sides-.5);
        return [cx(s)+radius(s)*Math.sin(t),s.box.max.y-(b.near?.121:0),cz(s)+radius(s)*Math.cos(t)];
      });
      const rim=cutLanding(cap,s,landing);
      b.prism(oak,rim.map(([x,,z])=>[x,s.box.min.y,z]),rim,1,b.near?'base':'both');
    }
    if(a===d) continue;
    const dx=cx(d)-cx(a),dz=cz(d)-cz(a),k=radius(s)/Math.hypot(dx,dz);
    const p=(sign:number,y:number):Point=>[cx(s)+sign*k*dz,y,cz(s)-sign*k*dx];
    const {min,max}=s.box,high=max.y-(b.near?.121:0),low=min.y-(b.near?.075:0);
    const rim=[p(-1,low),p(1,low),p(1,high),p(-1,high)];
    if(previous) {
      b.prism(max.y-min.y>1?'#716c63':oak,previous,rim,1,'none');
      if(b.near && max.y-min.y<1) {
        // Deep skirt and a thin catching edge read as a stringer, not a
        // line of overlapping round stair blocks viewed from underneath.
        const lip=(section:Point[],side:number,h:number):Point=>{
          const q=section[side],opposite=section[1-side];
          return [q[0]+.01*(q[0]-opposite[0]),q[1]+h,q[2]+.01*(q[2]-opposite[2])];
        };
        b.face(edge,1,lip(previous,0,.065),lip(rim,0,.065),lip(rim,0,.137),lip(previous,0,.137));
        b.face(edge,1,lip(rim,1,.065),lip(previous,1,.065),lip(previous,1,.137),lip(rim,1,.137));
      }
    }
    previous=d===s?undefined:rim;
  }
}

// Clip the hidden half of each disc at its chord with the next one.
// Past the chord the entire top lies under the next tread, and a round
// riser there would poke through the sloping underside of the stringer.
function tread(b:WatchBrush,s:Solid,next:Solid,landing?:Solid) {
  const {max}=s.box,r=radius(s),x=cx(s),z=cz(s);
  const color=b.random.pick(['#a4927e','#a79883','#958a7c','#8c8276']);
  const dx=cx(next)-x,dz=cz(next)-z,run=Math.hypot(dx,dz);
  if(run===0) return b.disc(x,z,r,max.y-.265,max.y,color,10,'top');
  const half=Math.acos(-Math.min(1,run/(2*r))),back=Math.atan2(-dx,-dz);
  const ring=(y:number):Point[]=>Array.from({length:8},(_,i)=>{
    const t=back+half*(2*i/7-1);
    return [x+r*Math.sin(t),y,z+r*Math.cos(t)];
  });
  b.prism(color,cutLanding(ring(max.y-.265),s,landing),cutLanding(ring(max.y),s,landing),1,'top');
}

// Step zero is level with the previous landing. Physics overlaps its
// disc into that box to support the runner; the stone stops at the edge.
function cutLanding(points:Point[],step:Solid,landing?:Solid) {
  if(!landing) return points;
  const {min,max}=landing.box;
  const axis=cx(step)<min.x||cx(step)>max.x?0:2;
  const lo=axis===0?min.x:min.z,hi=axis===0?max.x:max.z;
  const side=(axis===0?cx(step):cz(step))>(lo+hi)/2?1:-1;
  const line=side>0?hi:lo,out:Point[]=[];
  const inside=(q:Point)=>side*(q[axis]-line)>=0;
  let a=points[points.length-1];
  for(const b of points) {
    if(inside(a)!==inside(b)) {
      const t=(line-a[axis])/(b[axis]-a[axis]);
      out.push([a[0]+t*(b[0]-a[0]),a[1],a[2]+t*(b[2]-a[2])]);
    }
    if(inside(b)) out.push(b);
    a=b;
  }
  return out;
}

/** Build in the box's longer direction, regardless of which quarter of
 * the spiral it sits on. Dimensions are full sizes, not half-extents. */
function strip(b:WatchBrush,s:Solid) {
  const {min,max}=s.box,w=max.x-min.x,d=max.z-min.z;
  const length=Math.max(w,d),depth=Math.min(w,d);
  const p=(u:number,y:number,v=0):Point=>w>d?[cx(s)+u,y,cz(s)+v]:[cx(s)+v,y,cz(s)+u];
  const board=(c:string,y:number,h:number,width:number,v=0,span=length)=>b.beam(c,p(-span/2,y,v),p(span/2,y,v),width,h);
  return {p,board,length,depth,low:min.y,high:max.y};
}
// Fixed mill timber follows the actual trestles. The moving hub fits
// around the axle; the caps and iron collars stay outside the wheel.
function trestle(b:WatchBrush,s:Solid) {
  const {min:a,max:d}=s.box,x=cx(s),z=cz(s),y=(a.y+d.y)/2;
  const w=d.x-a.x,h=d.y-a.y;
  if(s.tag==='watch-axle') {
    const section=(u:number,r:number):Point[]=>Array.from({length:b.near?12:6},(_,i)=>{
      const t=turn*i/(b.near?12:6);
      return [u,y+r*Math.cos(t),z+r*Math.sin(t)];
    });
    b.prism(oak,section(a.x,h/2),section(d.x,h/2));
    if(b.near) for(const sign of [-1,1]) {
      const u=x+sign*w/2;
      b.prism(sumi,section(u-.072,h*.58),section(u+.072,h*.58));
      b.prism(gold,section(u-.09,h*.31),section(u+.09,h*.31));
    }
  } else if(h>w*2) {
    b.beam('#563728',[x,a.y,z],[x,d.y,z],w);
    if(b.near) for(const u of [d.y-.13,d.y-1.27,a.y+2.34]) {
      b.beam(sumi,[x,u-.077,z],[x,u+.077,z],w+.06);
      b.beam(edge,[x,u-.017,z],[x,u+.017,z],w+.078);
    }
  } else b.beam(oak,[x,y,a.z],[x,y,d.z],w,h);
}

function timber(b:WatchBrush,s:Solid) {
  const {p,board,depth,high,low,length}=strip(b,s);
  board('#583329',(high+low)/2,high-low,depth);
  if(b.near && length>1) {
    for(const sign of [-1,1]) {
      const mid=(high+low)/2;
      b.beam(edge,p(sign*(length/2-.06),mid),p(sign*(length/2+.075),mid),depth+.046,high-low+.043);
    }
  }
}
function planking(b:WatchBrush,s:Solid,outward=0) {
  const {p,high,low,depth,length}=strip(b,s);
  const stone=s.material==='stone',base=stone?'#69605a':oak;
  const u=length/2,v=depth/2;
  const corners=(y:number)=>{
    const {min:a,max:d}=s.box;
    return [[a.x,y,a.z],[a.x,y,d.z],[d.x,y,d.z],[d.x,y,a.z]] as Point[];
  };
  // Open box: the planks, narrow joints and inlaid sill tile its top
  // exactly once. No underlying slab or raised veneer, even at distance.
  b.prism(base,corners(low),corners(high),1,'base');
  const stripTop=(c:string,start:number,end:number)=>{
    const a=p(-u,high,start),d=p(-u,high,end),e=p(u,high,end),f=p(u,high,start);
    const alongX=a[0]!==f[0];
    b.face(c,1,a,alongX?d:f,e,alongX?f:d);
  };
  const left=-v+(outward>0?.18:0),right=v-(outward<0?.18:0);
  if(outward) stripTop('#523228',outward>0?-v:right,outward>0?left:v);
  const n=b.near?Math.ceil((right-left)/(stone?.72:.32)):1;
  for(let i=0;i<n;i++) {
    const a=left+(right-left)*i/n,d=left+(right-left)*(i+1)/n;
    if(i) stripTop(base,a,a+.014);
    stripTop(stone?'#a0947f':b.random.pick(boards),i?a+.014:a,d);
  }
}
/** A worn, light upper edge against the dark bed makes the real catch
 * points stand apart from the mortar lines, including on the shaded side. */
function hold(b:WatchBrush,s:Solid) {
  const {min,max}=s.box;
  if(s.material==='wood') {
    planking(b,s);
    if(b.near && s.tag==='watch-band') {
      const {board,low,high,depth}=strip(b,s);
      for(const y of [low+.18,high-.2]) board('#453133',y,.075,depth+.033);
    }
    return;
  }
  if(!b.near) {
    const {board,depth,high,low}=strip(b,s);
    board('#827c73',(high+low)/2,high-low,depth);
    return;
  }
  const ring=(y:number,inset:number):Point[]=>{
    const a=min.x+inset,c=max.x-inset,d=min.z+inset,e=max.z-inset;
    return [[a,y,d+.074],[a,y,e-.05],[a+.074,y,e],[c-.099,y,e],
      [c,y,e-.1],[c,y,d+.049],[c-.049,y,d],[a+.078,y,d]];
  };
  const foot=ring(min.y,.038),edge=ring(max.y-.088,0),cap=ring(max.y,.028);
  b.prism('#5b554d',foot,edge,1,'base');
  b.prism('#b8a388',edge,cap,1,'top');
}
function bayRail(b:WatchBrush,s:Solid) {
  const {p,board,high,low,length,depth}=strip(b,s);
  // The long, outward face is her firing rest. Leave the two roof
  // supports at full height, but drop the rail between them and keep
  // daylight beneath it even in the distant mesh, seen from the trail.
  if(length>3) {
    const rest=high-.24, end=length/2-depth/2;
    board(oak,low+.065,.13,depth);
    board(lacquer,rest-.045,.09,.14,0,2*end);
    for(const sign of [-1,1]) {
      const u=sign*end, [x,,z]=p(u,0);
      b.beam(sumi,p(u,low+.13),p(u,high),.2);
      b.beam(sumi,p(u/2,low+.13),p(u/2,rest-.09),.08);
      lamp(b,x,z,high-.42,depth*.47);
    }
    return;
  }
  if(!b.near) {
    board(oak,(low+high)/2,high-low,depth);
    return;
  }
  board(lacquer,high-.063,.126,depth);
  board(oak,low+.12,.24,depth);
  board(edge,high-.145,.044,depth-.05);
  board(oak,low+.44,.075,.128);
  const n=Math.ceil(length/.65);
  for(let i=0;i<=n;i++) {
    const u=(length-.23)*(i/n-.5);
    b.beam(sumi,p(u,low+.2),p(u,high-.08),.155);
  }
}
function lamp(b:WatchBrush,x:number,z:number,y:number,r:number) {
  b.disc(x,z,r,y-1.25*r,y+1.25*r,'#ffca53',b.near?8:4,'none');
  if(!b.near) return;
  for(const sign of [-1,1]) {
    const h=y+sign*1.22*r;
    b.disc(x,z,r*.95,h-r*.16,h+r*.16,sumi,8,sign<0?'base':'top');
    b.disc(x,z,r*1.035,y+sign*.54*r-.014,y+sign*.54*r+.014,'#d87524',8,'none');
  }
}
function pillar(b:WatchBrush,s:Solid) {
  const {min,max}=s.box,r=radius(s),x=cx(s),z=cz(s);
  // The slim square posts on the lookout roofs already stand over the
  // rail lamps. Only the round pavilion columns carry another lantern.
  if(s.shape!=='cylinder') {
    b.beam(sumi,[x,min.y,z],[x,max.y,z],2*r);
    return;
  }
  b.disc(x,z,r,min.y,max.y,lacquer,b.near?10:4,'none');
  if(b.near) for(const y of [min.y+.16,max.y-.21]) {
    b.disc(x,z,r+.075,y-.145,y+.145,sumi,10);
    b.disc(x,z,r+.089,y-.004,y+.04,gold,10,'none');
  }
  lamp(b,x,z,max.y-.98,r+.1);
}

function crown(b:WatchBrush,s:Solid,rail:Solid[]) {
  const {min,max}=s.box,r=radius(s),x=cx(s),z=cz(s),h=max.y;
  // The fascia and the board ends use the very same rim. Neither
  // cylinder has a lid beneath the planking.
  const rows=b.near?56:16,n=rows*2;
  b.disc(x,z,r,min.y,h-.086,oak,n,'base');
  b.disc(x,z,r,h-.086,h,lacquer,n,'none');
  const joint=(i:number)=>-r*Math.cos(Math.PI*i/rows);
  for(let i=0;i<rows;i++) {
    const u=joint(i),v=joint(i+1);
    const end=(w:number,k:number):Point=>[x+w,h,z+k*Math.sqrt(Math.max(0,r*r-w*w))];
    if(!i) b.face(boards[1],1,end(u,1),end(v,1),end(v,-1));
    else if(i===rows-1) b.face(boards[2],1,end(u,1),end(v,1),end(u,-1));
    else b.face(b.random.pick(boards),1,end(u,1),end(v,1),end(v,-1),end(u,-1));
  }
  if(!rail.length) return;
  const top=rail[0].box.max.y;
  // Read the break in the rail from the actual post spacing. Keep that
  // opening all the way down to the last landing, including at distance.
  const angle=(s:Solid)=>Math.atan2(cx(s)-x,cz(s)-z);
  rail.sort((a,b)=>angle(a)-angle(b));
  // Longer straight stretches are each a single block, so centre
  // spacing alone would mistake them for the stair opening.
  const gap=rail.findIndex(({box:a},i)=>{
    const {box:b}=rail[(i+1)%rail.length];
    return Math.hypot(Math.max(0,a.min.x-b.max.x,b.min.x-a.max.x),
      Math.max(0,a.min.z-b.max.z,b.min.z-a.max.z))>.45;
  });
  const p=(i:number,y:number):Point=>{
    const q=rail[(gap+1+i)%rail.length];
    return [cx(q),y,cz(q)];
  };
  // The square collision blocks follow a circle. Span three at a time
  // with one board; pin a post to both lips of the stair opening.
  const end=gap<0?rail.length:rail.length-1;
  for(let i=0;i<end;) {
    const j=Math.min(end,i+(b.near?3:5));
    b.beam(lacquer,p(i,top-.063),p(j,top-.063),.37,.126);
    if(b.near) b.beam(edge,p(i,h+.106),p(j,h+.106),.21,.108);
    b.beam(oak,p(i,h),p(i,top+.044),.226);
    i=j;
  }
  if(gap>=0) b.beam(oak,p(end,h),p(end,top+.044),.226);
}

/** Softly upturned tile rolls on each *solid* ring. Never interpolate a
 * continuous cone through the player's steps or invent a raised hip. */
function roof(b:WatchBrush,s:Solid,next:Solid|undefined,eaves:boolean) {
  const {min,max}=s.box,x=cx(s),z=cz(s),r=radius(s),h=max.y;
  const k=next?radius(next)-(b.near?.035:.11):0,n=8*Math.max(2,Math.round(turn*r/(b.near?4.4:15)));
  // The underside sweeps up at eight hip ends. Cut into the eave rather
  // than projecting raised corners above the climbable lip.
  const point=(i:number,d:number,y:number):Point=>{
    const a=turn*i/n,hip=(.5+.5*Math.cos(8*a))**3;
    const lift=eaves?hip*(d/r)**3*(y<=min.y+.22?Math.min(.31,(h-min.y)*.71):.03):0;
    return [x+d*Math.sin(a),y+lift,z+d*Math.cos(a)];
  };
  for(let i=0;i<n;i++) {
    const j=i+1,c=slate[i%4],y=min.y;
    // The eaves carry the rafters and red fascia, upper courses a slate lip.
    b.face(eaves?oak:'#30313b',1,point(i,r,y),point(j,r,y),point(j,r,h),point(i,r,h));
    if(eaves) b.face(sumi,1,[x,y,z],point(j,r,y),point(i,r,y));
    if(!k) b.face(c,1,point(i,r,h),point(j,r,h),[x,h,z]);
    else if(!b.near) b.face(c,1,point(i,r,h),point(j,r,h),point(j,k,h),point(i,k,h));
    else {
      const peak=point(i+.5,r+.07,h+.084),valley=point(i+.5,k,h+.043);
      b.face(c,1.32,point(i,r,h),peak,valley,point(i,k,h));
      b.face(c,.79,peak,point(j,r,h),point(j,k,h),valley);
      b.face('#737d85',1,point(i,r,h),point(j,r,h),peak);
    }
    if(!eaves) continue;
    const stripe=(u:number,v:number)=>{
      const base=point(u,r+.03,y);
      base[1]+=(h-base[1])*v;
      return base;
    };
    b.face(i%(n/8)===0?gold:lacquer,1,stripe(i,.18),stripe(j,.18),stripe(j,.63),stripe(i,.63));
    if(b.near&&i%2===0) b.beam(edge,point(i,1,y-.038),point(i,r+.045,y-.038),.128,.14);
  }
}
