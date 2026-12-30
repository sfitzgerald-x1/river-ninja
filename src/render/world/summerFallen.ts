import type { Solid } from '../../core/contract';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { TOWER_PARTS } from '../../world/journey/palace/gardenTower';
import { WatchBrush, type Point, turn } from './watchBrush';
import { fern, growth } from './summerGrowth';
import { cloud } from './summerTree';

export const fallenTag=TOWER_PARTS.collapse;
const stone=['#aaa791','#b6af98','#919487','#a09c8d','#8c8d82'];
const moss=['#657832','#86933c','#758638','#8b9a45'];

// Lift changes only y. Match by footprint, not by order in a streamed cell.
export function fallenPart({box:{min,max}}:Solid) {
  return GARDEN_PLAN.tower.collapsed.find(({rect:q})=>q.x0===min.x && q.z0===min.z && q.x1===max.x && q.z1===max.z)!;
}

// u goes along the lip; d goes outwards from the wall.
function shelf(s:Solid) {
  const {box:{min,max}}=s,part=fallenPart(s);
  const w=max.x-min.x,l=max.z-min.z,west=part.flank==='west';
  const x=(min.x+max.x)/2,z=(min.z+max.z)/2;
  const point=(u:number,y:number,d:number):Point=>west?[x-d,y,z+u]:[x+u,y,z+d];
  const depth=(west?w:l)/2;
  // The last two front lips share a plane with their low steps. The archers
  // enter just outside it: leave the chisel marks, but shallow the bevels.
  const masonry=part.tier===2 && (part.kind==='landing'||part.top-part.base<1)
    ? (u:number,y:number,d:number)=>point(u,y,d>depth?depth+(d-depth)*.14:d)
    : point;
  return {point,masonry,west,part,half:(west?l:w)/2,depth,top:max.y,foot:min.y};
}
type Shelf=ReturnType<typeof shelf>;

// A low first step is a pair of fallen voussoirs, not a course of the wall.
// Their fracture runs obliquely across a flat plane shared by both halves.
function firstStep(b:WatchBrush,t:Shelf,angle:number) {
  const {masonry:point,half:w,depth:d,foot,top}=t;
  const joint=angle*w*.53;
  for(const side of [-1,1]) {
    const profile=(y:number,pull:number,level=false)=>{
      const a=side<0?-w:joint,c=side<0?joint:w;
      return [[a,-d+.11],[a,d-.11],[a+.13,d],[c-.12,d],[c,d-.082],[c,-d+.126],[c-.154,-d],[a+.127,-d]]
        .map(([u,v],j)=>{
          const inside=(j<3||j===7)===(side>0);
          const shear=inside?angle*.52*v/d:0;
          const cut=level?0:angle*.27*u/w+.044*Math.sin(j*2);
          const depth=pull*(.62+.37*Math.sin(5*u+side))*v/d;
          return point(u+shear+(inside?-1:1)*side*pull*.35,y+cut,v+depth);
        });
    };
    const lip=profile(top-.224,.112),seat=profile(foot+.18,.084);
    const color=side*angle<0?'#a3a08d':'#88877a';
    b.prism('#756e62',profile(foot,-.024,true),seat,.79,'base');
    b.prism(color,seat,lip,.96,'none');
    b.prism(side<0?'#aba999':'#c0b596',lip,profile(top,0,true),1.08,'top');
  }
}

// Only the bedding twists: the cap has exactly the plan's footprint, with
// clipped corners on the boxes and a polygon inscribed in each round rock.
function shoulder(b:WatchBrush,t:Shelf) {
  const {point,half:w,depth:d,foot,top,part}=t;
  const turn=part.turn-(t.west?0:Math.PI/2),height=top-foot;
  const round=part.shape==='cylinder',rows=round?1:height>2?3:2;
  if(!round && height<1.15) return firstStep(b,t,turn);
  const rim=round?Array.from({length:12},(_,i)=>[Math.sin(i*Math.PI/6+turn),Math.cos(i*Math.PI/6+turn)]):
    [[-1,-.76],[-1,.67],[-.74,1],[.04,1],[.82,1],[1,.74],[1,-.68],[.72,-1],[-.59,-1]];
  for(let j=0;j<rows;j++) {
    const k=turn*(j%2?-.17:.21),last=j===rows-1;
    const profile=(h:number,inset:number,skew:number,level:boolean)=>rim.map(([u,v],i)=>{
      const chip=Math.sin(i*5+turn*28+j)*.033;
      const bevel=level?Math.abs(chip):inset+chip;
      const tilt=level?0:(.39*turn*u+.045*v)*Math.sin(Math.PI*(h-foot)/height);
      // Keep the shoulders clear of the take-off and archer marks, even
      // where the skew and an outward chip coincide on the same corner.
      const x=u*(w-bevel)+skew*v,z=v*(d-bevel)-skew*u;
      return point(Math.max(-w-.04,Math.min(w+.04,x)),h+tilt,Math.max(-d-.08,Math.min(d+.08,z)));
    });
    const low=foot+height*j/rows,high=foot+height*(j+1)/rows;
    const heel=profile(low,.025,-k*.6,false),side=profile(low+.08,-.025,-k*.6,false);
    const lip=profile(high-.135,-.017,k,false),face=profile(high,.028,0,last);
    const c=stone[Math.abs(Math.round(turn*17)+j)%stone.length];
    b.prism(c,heel,side,.56,'base');
    b.prism(c,side,lip,.82+.06*j,'none');
    b.prism(last?'#b5ac92':j%2||turn<0?'#79775e':'#7e854e',lip,face,last?1:.79,'top');
  }
}

// Joints run at an angle across the lip. Split the cap along them, without
// a gap or a ridge on the shared walking plane.
export function fallenStone(b:WatchBrush,s:Solid) {
  const t=shelf(s);
  if(t.part.kind==='rubble') return shoulder(b,t);
  const {masonry:p,half:w,depth:d,foot,top,west}=t,r=b.random;
  const height=top-foot,hand=west?1:-1;
  // The broken joins slope into the wall; never tilt the top surface.
  const seam=hand*.226*Math.sin(top*2.6),phase=hand*Math.sin(foot*7.2);
  for(let row=0;row<3;row++) {
    const low=foot+height*[0,.34,.67][row],high=foot+height*[.38,.71,1][row];
    const joint=hand*(row===0?.38:-.46),ends=row===2?[-w,-.71+phase*.23,.55+phase*.23,w]:[-w,joint,w];
    for(let i=1;i<ends.length;i++) {
      const a=ends[i-1],c=ends[i],cap=row===2;
      const lean=hand*[.047,-.045,.025][row],shift=cap?0:r.range(-.03,.032);
      const profile=(h:number,inset:number,slant:number,tilt:number)=>{
        const x=a+inset,z=c-inset,t=d-inset,k=cap?.065:.187;
        return [[x,-t+k],[x,t-k],[x+k,t],[z-k,t],[z,t-k],[z,-t+k],[z-k,-t],[x+k,-t]]
          .map(([u,v],j)=>{
            const joint=j<3||j===7?a:c;
            const diagonal=cap && Math.abs(joint)<w?.17*joint*hand*v/d:0;
            const chip=cap && (j===2||j===3)?.061*Math.sin(3*i+phase+1.5*j):0;
            const fall=cap && h<top && v>0?.083*Math.sin(4*i+u*3+phase):0;
            return p(u+slant*v/d+diagonal,h+tilt*u/w+fall,v+shift-slant*u/w+chip);
          });
      };
      const lower=[0,seam,-seam*.66][row],upper=[seam,-seam*.66,0][row];
      const heel=profile(low,.054,-lean,lower),side=profile(low+.084,-.036,-lean,lower);
      const lip=profile(high-(cap?.163:.112),cap?-.026:-.045,lean,upper);
      const face=profile(high,cap?-.009:.055,cap?0:lean,upper);
      const c0=r.pick(stone);
      b.prism(c0,heel,side,.52,'base');
      b.prism(c0,side,lip,row===0?.75:.94,'none');
      b.prism(cap?['#b3ac96','#d1c398','#bcb197'][i-1]:(row===0||i===1?r.pick(moss):r.pick(stone)),lip,face,cap?1.08:.93,'top');
    }
  }
}

// Wind-bent pines root on the shoulders, not the walking surfaces.
function pine(b:WatchBrush,t:Shelf,size:number,side:number) {
  const {point,top,depth}=t;
  // Root the N2 pine toward the wall, clear of the exposed guard perch.
  const root=t.part.id==='N2c'?-.34:.33;
  const path=(x:number,y:number,z=0)=>point(side*x*size,top+y*size,depth*root+z*size);
  const stem=[path(0,-.075),path(.36,.44,.09),path(-.02,.88,.05),path(.55,1.3),path(.43,1.64,-.07)];
  // One six-flute stroke through all four knees, no separate beam ends.
  // Use the same knots as the pad stems, with roots on the masonry side.
  const taper=(points:Point[],radii:number[])=>b.block('#493528',put=>{
    points.forEach(([x,y,z],j)=>{
      const a=points[Math.max(0,j-1)],c=points[Math.min(j+1,points.length-1)];
      const dx=c[0]-a[0],dz=c[2]-a[2],rise=Math.max(c[1]-a[1],1.5*Math.hypot(dx,dz));
      for(let i=0;i<6;i++) {
        const t=i*turn/6+.11*j,w=size*radii[j]*(1+.075*Math.cos(3*t));
        const u=w*Math.sin(t),v=w*Math.cos(t);
        put([x+u,y-(u*dx+v*dz)/rise,z+v],i%2?.78:1.17);
      }
    });
  });
  taper(stem,[.125,.079,.067,.052,.019]);
  for(const [k,x,y,z,w] of [[1,1.03,.86,.03,.72],[2,-.26,1.11,.08,.63],[3,.86,1.46,-.18,.53],[3,.26,1.81,0,.59]]) {
    const o=path(x,y,z);
    taper([stem[k],o],[.043,.015]);
    cloud(b,o,[0,0,0,w*size],8);
    for(const dx of [-1,1]) {
      cloud(b,path(x+dx*w*.62,y+.06,z+.13),[0,0,0,w*size*.68],6);
      cloud(b,path(x+dx*w*.36,y+w*.37,z-.09),[0,0,0,w*size*.53],6);
    }
  }
}

function chips(b:WatchBrush,t:Shelf,fine:boolean) {
  const {point,half,foot,depth}=t,r=b.random;
  // A fan of scree, rather than a straight seam where the front meets turf.
  for(const sign of [-1,1]) for(let i=0;i<(fine?23:16);i++) {
    const toe=i%3===0;
    const u=sign*(toe?r.range(.08,half+.6):half+r.range(.25,1.37));
    const d=toe?depth+r.range(1.06,1.81):r.range(depth-.18,depth+1.53);
    const w=fine?r.range(.044,.128):r.range(.16,toe?.36:.54),h=foot+.1;
    const ring=(scale:number,y:number)=>Array.from({length:6},(_,j)=>{
      const a=j*turn/6+.27,w0=scale*w*r.range(.78,1.1);
      return point(u+w0*Math.sin(a),y,d+w0*Math.cos(a));
    });
    b.prism(r.pick(i%5?stone:moss),ring(1,h-.048),ring(.63,h+Math.min(.128,w*.48)),.88,'top');
    if(!fine && !toe && i%4===0) fern(b,(x,y,z)=>point(u+x*.78,y*.71+foot+.08,d+z),0,0);
  }
}

export function fallenGrowth(b:WatchBrush,s:Solid) {
  const t=shelf(s),{point,half,top,depth,west,part}=t;
  if(part.kind==='rubble') {
    const h=part.top-part.base;
    if(h<1) return; // keep both step and loose boulder clear
    const side=part.id==='N2c'?-1:1;
    if(part.id==='W1d'||part.id==='N1d'||part.id==='N2c') pine(b,t,part.tier?.93:1.24,side);
    // Let vines fall past the angled joints and onto the block below.
    const wall=(u:number,y:number,d:number)=>part.id==='N2c'
      ? point(-half-d*.55,top+y-3,u*depth*.84)
      : point(u*half*.84,top+y-3,depth+d*.55);
    growth(b,wall,0,3.21,h*.96);
    if(h>2) fern(b,wall,side*.42,2.98);
    return;
  }
  if(!part.tier) chips(b,t,false);
  // Root ivy in the fractured side seams. No foliage over the broad, pale grab.
  for(const sign of [-1,1]) {
    const a=sign*(half-(sign>0?.44:.64));
    // Tuck the east trail around N3's outer corner, clear of the archer's entry.
    const wall=(u:number,y:number,d:number)=>part.id==='N3' && sign>0
      ? point(half-.16+u*.23,top+y-2,depth+d)
      : point(a+u*.46,top+y-2,depth+d);
    growth(b,wall,0,2.19,sign===(west?1:-1)?1.63:1.15);
    if(sign===(west?1:-1) && part.id!=='W2') growth(b,(u,y,d)=>point(sign*(half+d),top+y-2,.24-sign*u*.63),0,2.18,1.39);
    for(let i=0;i<8;i++) {
      const u=sign*Math.max(.98,Math.abs(a)+b.random.range(-.12,.24)),v=depth-b.random.range(.19,.66);
      const p=(x:number,z:number)=>point(u+x,top+.006+i*.001,v+z);
      b.face(b.random.pick(moss),1,p(-.16,-.13),p(-.1,.16),p(.15,.11),p(.12,-.16));
    }
  }
}

/** Only small flecks and gravel leave with the tower's existing near cell.
 * Blocks, moss, trailing ivy and the whole pine silhouette stay in both views. */
export function fallenDetail(s:Solid) {
  const b=new WatchBrush(true),t=shelf(s),{point,half,top,depth}=t;
  if(!t.part.tier) chips(b,t,true);
  for(const sign of [-1,1]) for(let i=0;i<26;i++) {
    const u=sign*Math.max(.86,half-b.random.range(.09,.62)),v=b.random.range(-.25,depth-.05);
    const p=(x:number,z:number)=>point(u+x,top+.016,v+z);
    b.face(b.random.pick(moss),1.21,p(-.052,0),p(.015,.039),p(.062,-.025));
  }
  return b.geometry();
}
