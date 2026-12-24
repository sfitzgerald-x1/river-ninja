import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { WATCH as W } from '../../world/journey/watchTower';
import { watchEaves } from './watchEaves';

const rad = Math.PI / 180;
const ash = ['#a6a49c','#9e9b99','#898685','#ada598','#99978d','#b9b0a4','#857e7a','#969998'];
const wet = ['#656e3f','#77774c','#524f36','#888764','#56622f'];
const ink = '#353637', slate = '#565958', chalk = '#c1b9a9';
const tags = new Set(['watch-body','watch-floor','watch-wall','watch-stump','watch-parapet',
  'watch-pillar','watch-step','watch-rail','watch-pier','watch-landing-wall','watch-walk']);
type Point = [number,number,number];
type Surface = (u:number, y:number, offset:number) => Point;
const cx = (s:Solid) => (s.box.min.x+s.box.max.x)/2;
const cz = (s:Solid) => (s.box.min.z+s.box.max.z)/2;
const radius = (s:Solid) => (s.box.max.x-s.box.min.x)/2;
const top = (s:Solid) => s.box.max.y;

/** One static wash in the river bank's existing bucket. The round solids are a
 * collision scaffold: only the exposed stair noses follow individual arcs. */
export function watchTower(solids:readonly Solid[]) {
  const body=solids.find(s=>s.tag==='watch-body'), floor=solids.find(s=>s.tag==='watch-floor');
  if(!body || !floor) return;
  const own=solids.filter(s=>tags.has(s.tag??''));
  const parts=(tag:string)=>own.filter(s=>s.tag===tag);
  const X=cx(body), Z=cz(body), low=top(body), high=top(floor), Y=low-W.floor.low;
  const rails=parts('watch-rail');
  const anchor={x:X,y:low,z:Z};
  // Bury the lowest course in the bank, clear of the river.
  const base=Math.min(...rails.map(s=>s.box.min.y))+W.sink*.6;
  const rng=new Rng(7263), tint=new T.Color();
  const xyz:number[]=[], rgb:number[]=[], faces:number[]=[];
  function paint(c:string,light:number,a:Point,b:Point,d:Point,e?:Point) {
    tint.set(c).multiplyScalar(light);
    const i=xyz.length/3;
    xyz.push(...a,...b,...d); faces.push(i,i+1,i+2);
    if(e) { xyz.push(...e); faces.push(i,i+2,i+3); }
    for(let j=0;j<(e?4:3);j++) rgb.push(tint.r,tint.g,tint.b);
  }
  // The joined wash is front-sided. Reverse the inward skin, returns and
  // any other strips parameterised opposite to increasing heading × up.
  function reverse(start:number) {
    for(let i=start;i<faces.length;i+=3) {
      const t=faces[i+1]; faces[i+1]=faces[i+2]; faces[i+2]=t;
    }
  }
  // All winding, including the overlap of the two flights, is measured
  // in the tower's local headings, not across the world atan2 seam.
  const turn=W.turn*rad;
  const at=(a:number,y:number,r:number):Point=>[X+r*Math.sin(a+turn),y,Z+r*Math.cos(a+turn)];
  const heading=(s:Solid)=>{
    const a=Math.atan2(cx(s)-X,cz(s)-Z)-turn;
    return Math.atan2(Math.sin(a),Math.cos(a));
  };
  const distance=(s:Solid)=>Math.hypot(cx(s)-X,cz(s)-Z);
  const divisions=(length:number)=>Math.max(1,Math.ceil(length/.81));

  // Fit each stone back into the same grid at its edges. The wavering bed
  // joints continue around corners. Only the chipped faces stand proud;
  // there's no second cylinder, even in the dark seams between courses.
  const beds=[-2.7,-1.79,-.97,-.19,.72,1.53,2.21,2.95,3.46,4,4.68,5.26,5.94,6.41,6.95,7.55,8,8.62,9.11,9.76,10.29,10.97,11.5,12.08,12.68];
  function bond(face:Surface, length:number, bottom:number, roof:number, light=1) {
    const n=divisions(length);
    const row=(y:number)=>Array.from({length:n+1},(_,i)=>{
      const p=face(length*i/n,y,0);
      if(y>bottom && y<roof) p[1]+=.038*Math.sin(p[0]*2.1+p[2]*1.45+y*7)+.017*Math.cos(p[2]*4.8-y);
      return p;
    });
    let lower=row(bottom);
    for(const t of [...beds.map(h=>Y+h).filter(h=>h>bottom+.17 && h<roof-.17),roof]) {
      const upper=row(t), damp=t<Y+2.5;
      for(let i=0,j;i<n;i=j) {
        j=Math.min(n,i+rng.int(1,damp?4:3));
        const c=rng.pick(damp||rng.chance(.11)?wet:ash), shade=light*rng.range(.73,1.15)*(damp?.76:1);
        // Chords on the concave face already project ~2 cm into the stair.
        const depth=rng.range(.008,.029), edge=()=>rng.range(.018,.067);
        // Fold the four outside edges in towards the course joints.
        const bevel=(k:number,upperEdge:boolean):Point=>{
          const h=upperEdge?upper:lower, sign=upperEdge?-1:1;
          const u=k===i?edge():k===j?-edge():0;
          return face(length*k/n+u,h[k][1]+sign*Math.min(edge(),(upper[k][1]-lower[k][1])*.22),depth);
        };
        let a=bevel(i,false),b=bevel(i,true);
        paint(slate,light*.63,lower[i],a,b,upper[i]);
        for(let k=i+1;k<=j;k++) {
          const d=bevel(k,false),e=bevel(k,true);
          paint(t<Y+1.8?'#414a25':ink,.78*light,lower[k-1],lower[k],d,a);
          paint(c,shade,a,d,e,b);
          paint(c,shade*1.32,b,e,upper[k],upper[k-1]);
          a=d;b=e;
        }
        paint(slate,light*.86,a,lower[j],upper[j],b);
      }
      lower=upper;
    }
  }

  // Both flanks of a wall run into a steep split slate ridge, not a
  // horizontal top that looks like another tread. Runs share their ends.
  function wall(face:Surface, length:number, half:number, bottom:number, roof:number,
                before:number, after:number, innerBottom=bottom) {
    const shoulder=roof-Math.min(.24,(roof-bottom)*.48,half*.67);
    for(const side of [-1,1]) {
      const from=faces.length;
      const skin:Surface=(u,y,d)=>face(u,y,(half+d)*side);
      bond(skin,length,side===1?bottom:innerBottom,shoulder,side===1?1:.86);
      const n=divisions(length);
      for(let i=0;i<n;i++) {
        const u=length*i/n,v=length*(i+1)/n;
        paint(rng.pick(wet),side===1?.95:1.21,skin(u,shoulder,0),skin(v,shoulder,0),face(v,roof,0),face(u,roof,0));
      }
      if(side<0) reverse(from);
    }
    for(const [u,adjacent] of [[0,before],[length,after]]) if(adjacent<roof) {
      const from=faces.length;
      const y=Math.max(bottom,adjacent-.25);
      if(shoulder>y) paint('#78736a',1,face(u,y,-half),face(u,y,half),face(u,shoulder,half),face(u,shoulder,-half));
      paint(slate,1,face(u,shoulder,-half),face(u,shoulder,half),face(u,roof,0));
      if(u>0) reverse(from);
    }
  }
  // Collapse neighbouring pieces of the same height into one stretch of
  // stone. Different spacing on the landing does not move the stair ends.
  function ring(pieces:Solid[],start:number,r:number,half:number,bottom:number,rail=false) {
    const angles=pieces.map(s=>({a:rail?flightAngle(s):heading(s),y:top(s),
      foot:rail && s.box.min.y>low?s.box.min.y:bottom}));
    if(!rail) for(const p of angles) if(p.a<start-.001) p.a+=Math.PI*2;
    angles.sort((a,b)=>a.a-b.a);
    const edge=(i:number)=>(angles[i-1].a+angles[i].a)*.5;
    // Only the lower parapet has a break in its run. Coarsening the outer
    // rail cylinders must not open slots in the skin beside the steps.
    const gap=(i:number)=>!rail && angles[i].a-angles[i-1].a>2*Math.asin(half/r)+.01;
    for(let i=0,j;i<angles.length;i=j) {
      const y=angles[i].y;
      j=i+1;
      while(j<angles.length && angles[j].y===y && !gap(j)) j++;
      const first=!i || gap(i), last=j===angles.length || gap(j);
      // Clip both open-side parapets to the closed wall's end planes.
      let a=first?angles[i].a-half/r:edge(i), b=last?angles[j-1].a+half/r:edge(j);
      let before=first?bottom:angles[i-1].y, after=last?bottom:angles[j].y;
      if(!rail && start===-Math.PI) {
        if(i===0) { a=(B.to-360)*rad+half/r; before=y; }
        if(j===angles.length) { b=B.from*rad-half/r; after=y; }
      }
      // Draw the landing into the two jambs: their narrower radius
      // otherwise leaves a slit where a full-width flight ends.
      if(rail && r===L.at) {
        if(first) a=S.two.from*rad;
        if(last) b=(S.one.to-(S.one.from-S.one.to)/(2*S.one.n))*rad;
      }
      const foot=angles[i].foot, face:Surface=(u,h,d)=>at(a+u/r,h,r+d);
      wall(face,(b-a)*r,half,foot,y,before,after,rail?Math.max(foot,y-R.over-1.1):foot);
      if(rail && foot>low) {
        const span=(b-a)*r, lower=last?foot:angles[j].foot;
        paint(ink,1,face(0,foot,-half),face(span,foot,-half),face(span,foot,half),face(0,foot,half));
        if(lower<foot) paint(slate,1,face(span,lower,-half),face(span,lower,half),face(span,foot,half),face(span,foot,-half));
      }
    }
  }

  const B=W.wall, R=W.rail, F=radius(body), S=W.stair, L=W.landingWall;
  // The landing and second flight fully enclose the other half of this
  // drum. Keep a stone of overlap, but don't draw a buried inner tower.
  const start=(S.one.to-8)*rad, finish=(S.hang.from+360+8)*rad;
  // In plan the two ends overlap. Only flight two wraps past −180°.
  const flightAngle=(s:Solid)=>heading(s)-(top(s)>low+R.over && heading(s)>0?2*Math.PI:0);
  bond((u,y,d)=>at(start+u/F,y,F+d),(finish-start)*F,body.box.min.y+W.sink*.6,low);
  // The closed wall seats on the body; one small splay closes the return.
  const parapets=parts('watch-parapet');
  ring([...parts('watch-wall'),...parts('watch-stump')],B.from*rad,B.at,B.r,low);
  ring(parapets.filter(s=>top(s)<high),-Math.PI,B.at,B.r,low);
  ring(parapets.filter(s=>top(s)>high),-Math.PI,B.at,B.r,high);
  for(let i=0;i<120;i++) {
    const a=i*Math.PI/60,b=(i+1)*Math.PI/60;
    paint(slate,1,[X,floor.box.min.y,Z],at(b,floor.box.min.y,F),at(a,floor.box.min.y,F));
    const foot=floor.box.min.y;
    // Across the open bay a pale belt reads as the floor of the lookout.
    // A dark soffit and narrow top line frame it without a projecting lip.
    const rim=(lo:number,hi:number,c:string)=>paint(c,1,at(a,lo,F),at(b,lo,F),at(b,hi,F),at(a,hi,F));
    if(a>=B.to*rad && a<(360+B.from)*rad) {
      const belt=foot+(high-foot)*.23;
      rim(foot,belt,ink);
      rim(belt,high-.07,i%5===0?'#aea494':chalk);
      // The merlons project 15 cm beyond the drum. Return the belt under
      // them, ending inside the masonry so its chord cuts cannot show sky.
      paint(slate,1,at(a,high-.07,F),at(b,high-.07,F),at(b,high,B.at+B.r+.012),at(a,high,B.at+B.r+.012));
      paint(ink,1,at(a,high,B.at+B.r+.012),at(b,high,B.at+B.r+.012),at(b,high+.04,B.at),at(a,high+.04,B.at));
    } else rim(foot,high,ink);
    if(a<B.to*rad || a>2*Math.PI+B.from*rad)
      paint(slate,1,at(a,low-.19,F-.01),at(b,low-.19,F-.01),at(b,low,B.at+B.r),at(a,low,B.at+B.r));
  }
  const end=rails.filter(s=>Math.abs(radius(s)-R.end.r)<.001);
  const sides=rails.filter(s=>!end.includes(s));
  for(const first of [true,false]) ring(sides.filter(s=>(top(s)<=low+R.over)===first),0,R.at,R.r,base,true);
  ring(parts('watch-landing-wall'),0,L.at,L.r,base,true);
  const endA=R.end.a*rad, er=R.end.r;
  const endFace:Surface=(u,y,d)=>{
    const p=at(endA,y,R.end.r0-er+u);
    return [p[0]-d*Math.cos(endA+turn),y,p[2]+d*Math.sin(endA+turn)];
  };
  const endFoot=end[0].box.min.y, span=R.end.r1-R.end.r0+2*er;
  wall(endFace,span,er,endFoot,top(end[0]),endFoot,endFoot);
  // The last tread continues to the wall centre, at the same depth.
  paint(ink,1,endFace(0,endFoot,0),endFace(span,endFoot,0),endFace(span,endFoot,er),endFace(0,endFoot,er));

  // Intersect each radial sample with the leading half of both round
  // solids. Take the union BEFORE triangulating: no coplanar discs, even
  // at the waist, and no phantom rectangular lips under the player's feet.
  const steps=parts('watch-step').filter(s=>Math.abs(radius(s)-S.r)<.001).sort((a,b)=>top(a)-top(b)||distance(a)-distance(b));
  const inner=S.at[0], outer=S.at[1], mid=(inner+outer)/2;
  const waist=Math.sqrt(S.r*S.r+inner*outer);
  const radii=[F,inner-.55,inner-.36,inner-.18,inner,inner+.18,inner+.36,mid,waist,outer-.36,outer-.18,outer,outer+.18,outer+.36,outer+.55,R.at-R.r];
  const fronts:number[][]=[];
  for(let i=0;i<steps.length;i+=2) {
    const pair=steps.slice(i,i+2);
    fronts.push(radii.map(r=>Math.max(...pair.map(s=>{
      const d=distance(s);
      return flightAngle(s)+Math.acos(Math.min(1,(d*d+r*r-radius(s)**2)/(2*d*r)));
    }))));
  }
  fronts.push(radii.map(()=>endA-2*Math.PI));
  for(let i=0;i<steps.length;i+=2) {
    const y=top(steps[i]), previous=i===0?base:top(steps[i-2]),row=i/2;
    const nose=fronts[row], back=fronts[row+1];
    const colour=rng.pick(ash);
    // The last tread of flight one and the wide landing are one level.
    const n=Math.ceil((nose[0]-back[0])/.1);
    if(y===low || y===high) {
      // The disk and landing meet on the SAME polygon edge. Independent
      // tessellations here would leave slivers of overlapping level stone.
      const sweep=nose[0]-back[0], rest=Math.PI*2-sweep;
      const cuts=Math.ceil(rest/.052);
      for(let k=0;k<n+cuts;k++) {
        const a=k<n?back[0]+k*sweep/n:nose[0]+(k-n)*rest/cuts;
        const b=a+(k<n?sweep/n:rest/cuts);
        paint('#aaa499',y===low?.81:1,[X,y,Z],at(a,y,F),at(b,y,F));
      }
    }
    if(y===low) {
      const a=nose.at(-1)!, b=back.at(-1)!;
      for(let j=0;j<n;j++) {
        const u=a+(b-a)*j/n, v=a+(b-a)*(j+1)/n;
        paint(colour,1.03,at(u,y,R.at-R.r),at(v,y,R.at-R.r),at(v,y,S.landing.at+S.landing.r),at(u,y,S.landing.at+S.landing.r));
      }
    }
    // The last arc is a bridge, not a solid masonry drum. Close the
    // soffit at each change of depth, and return it up to the rail.
    const under=steps[i].box.min.y;
    if(under>low) {
      const prev=steps[i-2].box.min.y;
      for(let j=1;j<radii.length;j++) {
        const a=(h:number)=>at(nose[j-1],h,radii[j-1]), b=(h:number)=>at(nose[j],h,radii[j]);
        paint(slate,.78,a(under),b(under),at(back[j],under,radii[j]),at(back[j-1],under,radii[j-1]));
        if(prev<under) paint(ink,1,a(prev),b(prev),b(under),a(under));
      }
      const r=R.at-R.r, u=back.at(-1)!,v=nose.at(-1)!;
      paint(slate,1,at(u,under,r),at(v,under,r),at(v,y,r),at(u,y,r));
      if(i===steps.length-2) paint(slate,1,at(u,under,F),at(u,under,r),at(u,y,r),at(u,y,F));
    }
    const tread=faces.length;
    for(let j=1;j<radii.length;j++) {
      const p=(k:number,h:number,t=0)=>at(nose[k]+(back[k]-nose[k])*t,h,radii[k]);
      const drop=rng.range(.026,.046);
      paint('#6e6960',1,p(j-1,previous),p(j,previous),p(j,y-drop),p(j-1,y-drop));
      paint(chalk,1,p(j-1,y-drop),p(j,y-drop),p(j,y),p(j-1,y));
      for(let m=0;m<n;m++) paint(colour,1.03,p(j-1,y,m/n),p(j,y,m/n),p(j,y,(m+1)/n),p(j-1,y,(m+1)/n));
    }
    reverse(tread);
  }

  // A single raised walk behind the three upper embrasures. Keep its
  // top flat, with a continuous pale edge on the side facing the room.
  const walk=parts('watch-walk');
  if(walk.length) {
    const inner=W.walk.at-W.walk.r, outer=B.at;
    const from=(B.to-360)*rad, to=B.from*rad, y=top(walk[0]);
    const n=divisions((to-from)*outer);
    // Adjacent slabs must share the exact moss endpoint on each spoke.
    // Separate lengths along the same ray leave a crack after Float32 rounding.
    const moss=(i:number)=>outer-.52-.13*Math.cos(i*2.6);
    for(let i=0;i<n;i++) {
      const a=from+(to-from)*i/n, b=from+(to-from)*(i+1)/n;
      const strip=(c:string,r:number,s:number,u=r,v=s)=>paint(c,1,at(a,y,r),at(a,y,s),at(b,y,v),at(b,y,u));
      strip(chalk,inner,inner+.065);
      strip(ash[i%ash.length],inner+.065,moss(i),inner+.065,moss(i+1));
      strip(['#6b7044','#777854','#61663c','#868366'][i%4],moss(i),outer,moss(i+1),outer);
      paint(slate,1,at(b,high,inner),at(a,high,inner),at(a,y,inner),at(b,y,inner));
    }
    for(const a of [from,to]) {
      const start=faces.length;
      paint(slate,1,at(a,high,inner),at(a,high,outer),at(a,y,outer),at(a,y,inner));
      if(a===to) reverse(start);
    }
  }

  function shaft(x:number,z:number,lo:number,hi:number,r:number,c:string,tip=0) {
    const p=(j:number,y:number):Point=>[x+r*Math.sin(j*Math.PI/6),y,z+r*Math.cos(j*Math.PI/6)];
    for(let i=0;i<12;i++) {
      paint(c,.9+.22*Math.sin(i*Math.PI/6),p(i,lo),p(i+1,lo),p(i+1,hi-tip),p(i,hi-tip));
      paint(c,.85,p(i,hi-tip),p(i+1,hi-tip),[x,hi,z]);
    }
  }
  for(const s of [...parts('watch-pillar'),...parts('watch-pier')]) {
    const x=cx(s),z=cz(s),r=radius(s),y=top(s),pier=s.tag==='watch-pier';
    shaft(x,z,pier?y-W.cheek.over:s.box.min.y,pier?y:y+.021,r,pier?slate:'#633c2b',pier?.29:0);
    for(const h of [y-.48,y-.37]) shaft(x,z,h,h+.066,r+.018,ink);
  }
  // Cords and the iron hook on the stump. The four actual lights are
  // village-lamp decor; Village already paints their silk and glow.
  for(const [deg,h] of W.lamps.hung) {
    const a=deg*rad, [x,y,z]=at(a,high+h,W.lamps.at), hook=y>high;
    shaft(x,z,y+.28,hook?y+.49:floor.box.min.y+.02,.022,ink);
    if(hook) {
      const f:Surface=(u,t,d)=>at(a-d/B.at,t,W.lamps.at-.04+u);
      wall(f,.46,.046,y+.43,y+.54,y+.43,y+.43);
    }
  }

  // Leave the foot unbroken: the only way in is up the stair.
  const footR=L.at+L.r;
  // Branching curtains of pointed, folded leaves. Keep the lintels and
  // the pale backing behind the sentries clear of this darker wash.
  function ivy(a:number,r:number,h:number,length:number,count:number) {
    const foliage=['#77351c','#b63916','#982117','#d44914','#cf3114','#ed7317','#972412','#b33616','#782c14','#827023'];
    for(let j=0;j<count;j++) {
      let x=rng.range(-.58,.58), y=h;
      const fall=length*rng.range(.47,1), lean=rng.range(-.13,.13);
      const dir=r<B.at?-1:1;
      const p=(u:number,t:number,d:number)=>at(a*rad+u/r,Y+t,r+dir*d);
      for(let k=0;k<fall;k+=.124) {
        const u=x+rng.range(-.064,.064)+lean*.124, v=y-.124;
        const stem=faces.length;
        paint('#443829',1,p(x,y,.026),p(x+.029,y,.026),p(u+.024,v,.026),p(u,v,.026));
        if(dir>0) reverse(stem);
        const side=rng.chance(.5)?1:-1, w=rng.range(.105,.26)*side, d=rng.range(.08,.24);
        const c=rng.pick(foliage), leaf=faces.length;
        const base=p(x,y,.04), tip=p(x+1.38*w,y-.25,d+.05);
        const lobe=p(x+.49*w,y-.175,d), curl=p(x+w,y-.07,d);
        paint(c,.9,base,p(x-.1*w,y-.19,d),lobe);
        paint(c,.74,base,lobe,tip);
        paint(c,1.17,base,tip,curl);
        paint(c,1.38,base,curl,p(x+1.4*w,y+.025,d));
        if(side!==dir) reverse(leaf);
        x=u; y=v;
      }
    }
  }
  const landing=W.floor.low;
  ivy(-68,footR,landing+.4,4.62,10); ivy(-59,footR,landing+.37,2.44,6);
  ivy(-103,R.at+R.r,landing+1,4.96,11); ivy(-114,R.at+R.r,landing+1.37,3.03,6);
  ivy(-104,B.at+B.r,W.floor.top+B.over-.29,3.9,10);
  ivy(-116,B.at+B.r,W.floor.top+B.over-.28,1.95,6);
  ivy(182,B.at-B.r,W.floor.top+B.over+1.25,1.84,5);

  // Folded maple leaves collect against the raised lip and in the two
  // outer corners. Vary the tilt and lift; no decal shares the floor plane.
  const litter=new Rng(993);
  function maple(angle:number,r:number,y:number) {
    const [x,,z]=at(angle*rad,y,r), spin=litter.range(0,2*Math.PI);
    const size=litter.range(.085,.16), colour=litter.pick(['#d63d13','#e39920','#ba3814','#ffb22a','#a52f15']);
    const centre:Point=[x,y+.027,z];
    const tip=(j:number):Point=>{
      const t=spin+j*Math.PI/5, d=size*(j%2?.42:1);
      return [x+d*Math.sin(t),y+.012+.009*Math.sin(j*2+spin),z+d*Math.cos(t)];
    };
    for(let j=0;j<10;j++) paint(colour,j%2?.79:1.16,centre,tip(j),tip((j+1)%10));
  }
  for(const [a,r,n] of [[-84,3.57,4],[-18,3.59,4],[-63,3.75,2],[-31,2.14,4],[-86,2.14,3],[-40,1.09,2],[-72,1.32,1]]) {
    for(let j=0;j<n;j++) maple(a+j*4+litter.range(-1,1),r+litter.range(-.18,.12),r>3?high+W.walk.h:high);
  }

  const geometry=new T.BufferGeometry();
  geometry.userData.autumn=true;
  const glass=watchEaves(at,paint,Y);
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('patina',new T.Float32BufferAttribute(rgb,3));
  geometry.setIndex(faces);
  return {anchor,geometry,glass,handled:new Set(own)};
}
