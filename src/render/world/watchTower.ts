import * as T from 'three';
import type { Solid } from '../../core/contract';
import { WatchBrush, type Point, edge, gold, lacquer, oak, sumi, turn } from './watchBrush';
import { hangingIvy, watchStone } from './watchStone';
import { boost, brokenRail, joist, rubble, wallWalk } from './watchBreak';

const cx=({box:{min,max}}:Solid)=>(max.x+min.x)/2;
const cz=({box:{min,max}}:Solid)=>(max.z+min.z)/2;
const radius=(s:Solid)=>s.box.max.x-cx(s);
const bottomFirst=(a:Solid,b:Solid)=>a.box.min.y-b.box.min.y;
const tags=new Set(['watch-shaft','watch-rail','watch-guard','watch-bay-roof','watch-stair','watch-landing','watch-bay','watch-bay-cover','watch-bracket',
  'watch-beam','watch-gallery','watch-parapet','watch-post','watch-roof','watch-footing','watch-cliff','watch-band','watch-ledge',
  'watch-axle','watch-wheel-frame','watch-broken','watch-break-walk','watch-break-rail','watch-break-rubble','watch-break-sill']);
const boards=['#866d58','#957d6c','#745f51','#887460','#766456'];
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
    b.finish=29;
    // The thin collision cores sit inside existing lookout covers and
    // parapets. Consume those tags too, but only trace the 8 cm stair
    // stakes and landing ends, in the builder's order along each run.
    const guards=all.filter(({tag,box:{min,max}})=>tag==='watch-guard'&&Math.min(max.x-min.x,max.z-min.z)>.06);
    flights(b,stairs,parts('watch-landing'),parts('watch-rail'),x,z,guards.length===0);
    if(guards.length)guardRails(b,guards,parts('watch-rail'));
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
      case 'watch-bay-roof': canopy(b,s);break;
      case 'watch-post': pillar(b,s);break;
      case 'watch-axle': case 'watch-wheel-frame': trestle(b,s);break;
    }
    if(gallery) {
      crown(b,gallery,parapet);
      hangingIvy(b,gallery);
    }
    tiles.forEach((tile,i)=>roof(b,tile,tiles[i+1],i===0));
    return b.geometry();
  }
  return {handled:new Set(all),cliffs:parts('watch-cliff'),mesh(material:T.Material) {
    if(material instanceof T.ShaderMaterial)material.defines.WATCH_DYE=1;
    const near=new T.Mesh(draw(true),material),far=new T.Mesh(draw(false),material);
    near.name='Watch · stair';far.name='Watch · across the river';
    near.castShadow=near.receiveShadow=true;far.visible=false;
    near.renderOrder=far.renderOrder=-1;
    near.geometry.computeBoundingBox();
    return {near,far,bounds:near.geometry.boundingBox!};
  }};
}

// The step centres are the spine of the winding timber. Keep each run
// separate: a landing spans the interval to the next one, never the gap.
const cedar='#584a42',heart='#382f2f',rub='#af9572',cord='#947f63';
function flights(b:WatchBrush,stairs:Solid[],landings:Solid[],posts:Solid[],x:number,z:number,legacy:boolean) {
  const run:Solid[][]=[];
  for(const s of stairs) {
    const last=run.at(-1)?.at(-1);
    if(!last||Math.hypot(cx(s)-cx(last),cz(s)-cz(last))>radius(s)+radius(last))run.push([]);
    run.at(-1)!.push(s);
  }
  const fine=b.near&&!globalThis.matchMedia?.('(pointer: coarse)').matches;
  for(const flight of run) {
    const end=flight.length-1;
    const edgeAt=(i:number,d:number,h:number,advance=0):Point=>{
      const s=flight[i],dx=cx(s)-x,dz=cz(s)-z,m=Math.hypot(dx,dz);
      return [cx(s)+(d*dx-advance*dz)/m,s.box.max.y+h,cz(s)+(d*dz+advance*dx)/m];
    };
    // The outer cheek and soffit meet the same arrises at every turn.
    const section=(i:number):Point[]=>{
      const s=flight[i],low=s.box.min.y-s.box.max.y-.09,w=radius(s);
      return [edgeAt(i,-w,low),edgeAt(i,w,low),edgeAt(i,w,-.135),edgeAt(i,-w,-.135)];
    };
    const landing=(y:number)=>landings.find(q=>Math.abs(q.box.max.y-y)<.02);
    const foot=landing(flight[0].box.max.y),head=landing(flight[end].box.max.y+.25);
    for(let i=0;i<=end;i++) {
      const s=flight[i],next=flight[i+1]??s,w=radius(s),base=s.box.min.y-s.box.max.y;
      const tone=boards[(i*3+Math.floor(i/3))%boards.length];
      if(b.near)tread(b,s,next,tone,fine,i===0?foot:undefined);
      if(!i||i===end) {
        const cap=Array.from({length:7},(_,k)=>edgeAt(i,w*Math.cos(k*Math.PI/6),-.135,(i?1:-1)*w*Math.sin(k*Math.PI/6)));
        if(i)cap.reverse();
        const rim=cutLanding(cap,s,i===0?foot:undefined);
        b.prism(foot?cedar:'#403d43',rim.map(([u,,v])=>[u,s.box.min.y,v]),rim,1,'base');
        if(!foot&&b.near)for(let y=s.box.min.y;y<s.box.max.y-.49;y+=.53) {
          const high=Math.min(y+.502,s.box.max.y-.48);
          const p=(k:number,h:number):Point=>[cx(s)+1.009*(rim[k][0]-cx(s)),h,cz(s)+1.009*(rim[k][2]-cz(s))];
          for(let k=0;k+1<rim.length;k++)b.face(k%3?'#827c70':'#747472',.84,p(k,y),p(k+1,y),p(k+1,high),p(k,high));
        }
      }
      if(!i)continue;
      b.prism(!foot?'#555258':heart,section(i-1),section(i),.84,'none');
      if(!foot&&b.near) {
        const far=w+.014;
        for(let y=s.box.min.y;y<s.box.max.y-.49;y+=.54) {
          const hi=Math.min(y+.513,s.box.max.y-.48),lo=y+.018;
          const point=(k:number,h:number)=>edgeAt(k,far,h-flight[k].box.max.y);
          b.face(i%3?'#797571':'#6f7278',.98,point(i,lo),point(i-1,lo),point(i-1,hi),point(i,hi));
        }
        if(i%4===2)b.beam(cedar,edgeAt(i,far,base),edgeAt(i,far,-.26),.164);
      } else if(foot&&b.near) {
        const soffit=(k:number,d:number)=>edgeAt(k,d,-.552);
        b.face(boards[(i+2)%5],.54,soffit(i-1,-w),soffit(i-1,w),soffit(i,w),soffit(i,-w));
        if(fine)for(const d of [-1.04,1.04])b.beam(cedar,edgeAt(i-1,d,-.612),edgeAt(i,d,-.612),.154,.139);
      }
      if(b.near) {
        const outer=(u:number,y:number)=>edgeAt(u,w+.024,y);
        b.face(heart,1,outer(i,-.49),outer(i-1,-.49),outer(i-1,-.19),outer(i,-.19));
        b.face(rub,.83,outer(i,-.19),outer(i-1,-.19),outer(i-1,-.145),outer(i,-.145));
      } else {
        const rise=s.box.max.y-flight[i-1].box.max.y;
        const p=(d:number,y:number)=>edgeAt(i,d,y),q=(d:number,y:number)=>edgeAt(i-1,d,y);
        b.face(tone,1,q(-w,0),p(-w,-rise),p(w,-rise),q(w,0));
        b.face(rub,.8,p(w,-rise),p(-w,-rise),p(-w,0),p(w,0));
        b.face(tone,1.23,p(w,-rise-.18),q(w,-.18),q(w,0),p(w,-rise));
      }
      if(base>-.8&&i%5===3){
        b.beam(cedar,edgeAt(i,-1.64,-.66),edgeAt(i,1.62,-.66),.25,.25);
        b.beam(cedar,edgeAt(i,-1.58,-1.94),edgeAt(i,1.03,-.74),.21,.24);
        if(b.near)b.beam(rub,edgeAt(i,1.47,-.66),edgeAt(i,1.61,-.66),.28,.28);
      }
      if(fine&&i%3===0) {
        for(let j=0;j<4;j++){
          const l=1.22-j*.102,u=.06*(j%2);
          b.face(j===2?'#ad5830':'#913e29',1,edgeAt(i,l,-.241,-.17+u),edgeAt(i,l+.09,-.229,-.24+u),edgeAt(i,l+.2,-.235,-.16+u),edgeAt(i,l+.07,-.242,-.1+u));
        }
      }
    }
    if(!legacy)continue;
    // Older levels have only the visible posts. Follow the outer edge of
    // their treads, and return across the exposed end of the landing.
    const crest=flight.map((_,i)=>edgeAt(i,1.42,.973+Math.min(.39,(end-i+1)*.15)));
    handrail(b,crest,posts);
    for(const [i,deck] of [[0,foot],[end,head]] as const) {
      if(!deck)continue;
      const {min,max}=deck.box,[u,,v]=crest[i];
      const corner:Point=[u>cx(deck)?max.x:min.x,max.y+.973,v>cz(deck)?max.z:min.z];
      handrail(b,[crest[i],corner],posts,true);
    }
  }
}

// Guard boxes sample a continuous rail. No box is a visible baluster.
// Keep each contiguous line independent, including inner returns, and
// treat transverse landing strips as short rails in their own right.
function guardRails(b:WatchBrush,guards:Solid[],posts:Solid[]) {
  let run:Point[]=[];
  const flush=()=>{
    if(!run.length)return;
    // Smooth the quarter-metre rise without cutting across the turns.
    const line=run.map(([x,y,z],i):Point=>[x,((run[i-1]?.[1]??y)+2*y+(run[i+1]?.[1]??y))/4,z]);
    handrail(b,line,posts);
    run=[];
  };
  for(const s of guards) {
    const {min,max}=s.box,x=cx(s),y=max.y,z=cz(s);
    const last=run.at(-1);
    if(last&&Math.hypot(x-last[0],y-last[1],z-last[2])>.82)flush();
    if(Math.max(max.x-min.x,max.z-min.z)>.12) {
      flush();
      const strip:Point[]=max.x-min.x>max.z-min.z?[[min.x,y,z],[max.x,y,z]]:[[x,y,min.z],[x,y,max.z]];
      handrail(b,strip,posts);
    } else run.push([x,y,z]);
  }
  flush();
}

function handrail(b:WatchBrush,line:Point[],posts:Solid[],join=false) {
  const end=line.length-1;
  const at=(i:number,h:number):Point=>[line[i][0],line[i][1]+h,line[i][2]];
  const supports=new Set([0,end]);
  for(const post of posts) {
    let best=-1,dist=.67;
    for(const [i,[x,y,z]] of line.entries()) {
      if(Math.abs(post.box.max.y-y)>.94)continue;
      const d=Math.hypot(cx(post)-x,cz(post)-z);
      if(d<dist){best=i;dist=d;}
    }
    if(best>1&&best<end-1)supports.add(best);
  }
  // Where no old posts exist (an inner run), space new ones along it.
  let prev=0;
  for(let i=0;i<=end;i++) {
    // Don't double up with a fixed post a step or two ahead.
    if(!supports.has(i)&&(i-prev<6||supports.has(i+1)||supports.has(i+2)))continue;
    if(!join||i) {
      const terminal=!i||i===end;
      b.beam(heart,at(i,join?-1:-1.64),at(i,terminal?.012:-.07),terminal?.154:.135);
      if(b.near) {
        b.beam(rub,at(i,-.17),at(i,-.114),.167);
        if(terminal)b.beam(cedar,at(i,.01),at(i,.052),.182);
      }
    }
    if(i) {
      const mid=Math.floor((i+prev)/2);
      if(b.near&&mid>prev) {
        b.beam(cord,at(prev,-.47),at(mid,-.53),.047);
        b.beam(cord,at(mid,-.53),at(i,-.47),.047);
      } else b.face(cord,1,at(prev,-.52),at(i,-.52),at(i,-.47),at(prev,-.47));
    }
    prev=i;
  }
  if(!end)return;
  const fine=b.near&&!globalThis.matchMedia?.('(pointer: coarse)').matches;
  // Mitred shoulders share the same cross-section either side of a turn.
  const profile=(i:number)=>{
    const [x,y,z]=line[i],a=line[Math.max(0,i-1)],d=line[Math.min(end,i+1)];
    const u=d[2]-a[2],v=a[0]-d[0],r=Math.hypot(u,v)||1;
    const q=(w:number,h:number):Point=>[x+w*u/r,y+h,z+w*v/r];
    return [q(-.066,-.123),q(.066,-.123),q(.066,-.03),q(.041,0),q(-.041,0),q(-.066,-.03)];
  };
  let left=profile(0);
  for(let i=0;i<end;) {
    i=Math.min(end,i+(fine?1:2));
    const right=profile(i);
    const face=(f:number,n:number,c:string)=>b.face(c,1,left[f],left[n],right[n],right[f]);
    if(fine)for(let f=0;f<6;f++)face(f,(f+1)%6,f===3?rub:f===2||f===4?cord:cedar);
    else {
      face(1,3,cedar);face(3,4,rub);face(4,0,cedar);
      if(b.near)face(0,1,heart);
    }
    left=right;
  }
}

// A stair disc is hidden beyond its chord with the next one. Keep the
// exposed round lip exactly at the runner's catch, then brush fibres
// along the exposed arc. Colour the narrow end grain separately.
function tread(b:WatchBrush,s:Solid,next:Solid,color:string,fine:boolean,landing?:Solid) {
  const {max}=s.box,r=radius(s),x=cx(s),z=cz(s);
  const dx=cx(next)-x,dz=cz(next)-z,run=Math.hypot(dx,dz);
  if(run===0)return b.disc(x,z,r,max.y-.265,max.y,color,12,'top');
  const half=Math.acos(-Math.min(1,run/(2*r))),back=Math.atan2(-dx,-dz);
  const point=(t:number,y:number,offset=0):Point=>[x+(r-offset)*Math.sin(t),max.y+y,z+(r-offset)*Math.cos(t)];
  const n=fine?10:7;
  const ring=(y:number,u=0)=>Array.from({length:n+1},(_,i)=>point(back+half*(2*i/n-1),y,u));
  if(landing)return b.prism(color,cutLanding(ring(-.26),s,landing),cutLanding(ring(0),s,landing),1,'top');
  // Each annular plank ends on the next one's edge. Thin recessed
  // seams, an ink undercut and a worn lip keep the catch unmistakable.
  const strips:[string,number,number][]=[
    [cedar,-.271,.009],[heart,-.084,.009],[sumi,-.057,0],[rub,-.042,0],
    [rub,0,.016],[color,0,.045],[color,0,.212],[sumi,-.006,.221],
    [cord,0,.237],[cord,0,.419],[heart,-.006,.433],[color,0,.446],
  ];
  if(!fine){strips.splice(9,3);strips.splice(1,1);}
  b.bands(strips.map(([c,y,u])=>[c,ring(y,u)]));
  const rng=b.random;
  for(let j=0;j<(fine?14:4);j++) {
    const a=back+rng.range(-.99,.64),u=rng.range(.068,.18)+(j%2)*.205,length=rng.range(.058,.36);
    const h=.003+j*.0002;
    b.face(j%3?heart:rub,1,point(a,h,u),point(a+length*.55,h,u-.01),point(a+length,h,u),point(a+length*.48,h,u+.008));
  }
  if(fine)for(const sign of [-1,1]) {
    const a=back+sign*.69;
    b.face(sumi,1,point(a-.019,.006,.11),point(a,.006,.082),point(a+.019,.006,.11),point(a,.006,.139));
    b.face(heart,1,point(a-.04,.006,.017),point(a-.024,.006,.017),point(a+.02,.006,.14));
  }
}

// The little canopies share the gallery's dark tile, red pin stripe and
// fanned-out rafter ends. Keep the roof plane on the climbable box.
function canopy(b:WatchBrush,s:Solid) {
  const {p,board,length,depth,low,high}=strip(b,s),end=length/2,j=depth/2;
  board(heart,low+.061,.122,depth);
  board('#434049',high-.062,.124,depth+.09,0,length+.072);
  board('#935337',low+.098,.038,depth+.107,0,length+.09);
  for(const side of [-1,1]) {
    const u=side*(end-.26);
    b.beam(cedar,p(u,low-.115,-j-.1),p(u,low-.115,j+.1),.198,.23);
    for(const sign of [-1,1]) {
      if(b.near)b.beam('#ac7744',p(u,low-.122,sign*(j-.036)),p(u,low-.122,sign*(j+.115)),.218,.17);
      if(b.near)b.beam(heart,p(u,low-.125,sign*(j+.116)),p(u,low-.125,sign*(j+.13)),.114,.089);
    }
  }
  if(b.near)for(let i=-6;i<=6;i++) {
    const u=i*.277;
    b.beam(i%2?'#636574':'#575968',p(u,high+.005,-j-.05),p(u,high+.005,j+.05),.108,.054);
  }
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
  const stone=s.material==='stone',base=stone?'#665e56':heart;
  const u=length/2,v=depth/2;
  const corners=(y:number)=>{
    const {min:a,max:d}=s.box;
    return [[a.x,y,a.z],[a.x,y,d.z],[d.x,y,d.z],[d.x,y,a.z]] as Point[];
  };
  // Open box: the planks, narrow joints and inlaid sill tile its top
  // exactly once. No underlying slab or raised veneer, even at distance.
  b.prism(base,corners(low),corners(high),.8,'base');
  if(b.near) {
    const n=Math.ceil(depth/.37),y=low-.009;
    for(let i=0;i<n;i++) {
      const a=-v+i*depth/n,d=a+depth/n-.024;
      b.face(boards[i%boards.length],.52,p(-u,y,a),p(u,y,a),p(u,y,d),p(-u,y,d));
    }
    for(const i of [-1,0,1])b.beam(cedar,p(i*u*.87,y-.064,-v),p(i*u*.87,y-.064,v),.146,.13);
    for(const sign of [-1,1])b.beam(cedar,p(-u,high-.103,sign*v),p(u,high-.103,sign*v),.071,.15);
  }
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
    board(cedar,low+.065,.13,depth);
    board(lacquer,rest-.045,.09,.14,0,2*end);
    for(const sign of [-1,1]) {
      const u=sign*end, [x,,z]=p(u,0);
      b.beam(sumi,p(u,low+.13),p(u,high),.2);
      b.beam(sumi,p(u/2,low+.13),p(u/2,rest-.09),.08);
      lamp(b,x,z,high+1.97,.216);
      b.beam(cedar,p(u,high+2.22),p(u,high+2.58),.064);
    }
    return;
  }

  board(lacquer,high-.063,.126,depth);
  board(oak,low+.12,.24,depth);
  if(b.near) board(edge,high-.145,.044,depth-.05);
  board(oak,low+.44,.075,.128);
  const n=Math.ceil(length/.65);
  for(let i=0;i<=n;i++) {
    const u=(length-.23)*(i/n-.5);
    b.beam(sumi,p(u,low+.2),p(u,high-.08),.155);
  }
}
function lamp(b:WatchBrush,x:number,z:number,y:number,r:number) {
  b.finish=21;
  b.disc(x,z,r,y-1.25*r,y+1.25*r,'#ffca53',b.near?8:4,'none');
  b.finish=29;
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
  b.disc(x,z,r,min.y,h-.086,'#382822',n,'base');
  if(b.near)for(let i=0;i<n;i+=4){
    const post=(j:number,d:number,y:number):Point=>[x+d*Math.sin(turn*j/n),y,z+d*Math.cos(turn*j/n)];
    const y=min.y-.025;
    b.face(i%8?'#553827':'#432d26',.87,post(i,r-.03,y),post(i,7.46,y),post(i+4,7.46,y),post(i+4,r-.03,y));
    if(i%8)b.beam('#825435',post(i,7.46,y-.049),post(i,r-.05,y-.049),.147,.127);
  }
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
    if(eaves) b.face(i%4<2?'#503326':'#3e2822',.75,[x,y,z],point(j,r,y),point(i,r,y));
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
    if(i%2===0) b.beam('#885934',point(i,1,y-.038),point(i,r+.045,y-.038),.128,.14);
  }
}
