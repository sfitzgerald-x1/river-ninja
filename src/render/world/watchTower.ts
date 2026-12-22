import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { WATCH as W } from '../../world/journey/watchTower';

const rad = Math.PI / 180;
const ash = ['#a6a49c','#9e9b99','#898685','#ada598','#99978d','#b9b0a4','#857e7a','#969998'];
const wet = ['#757665','#7b796b','#686b61','#8a8a78','#706f60'];
const ink = '#353637', slate = '#565958', chalk = '#c1b9a9';
const tags = new Set(['watch-body','watch-floor','watch-wall','watch-stump','watch-parapet',
  'watch-pillar','watch-step','watch-rail','watch-pier','watch-fence']);
type Point = [number,number,number];
type Surface = (u:number, y:number, offset:number) => Point;
const cx = (s:Solid) => (s.box.min.x+s.box.max.x)/2;
const cz = (s:Solid) => (s.box.min.z+s.box.max.z)/2;
const radius = (s:Solid) => (s.box.max.x-s.box.min.x)/2;
const top = (s:Solid) => s.box.max.y;

/** One static wash in the meadow's existing bucket. The round solids are a
 * collision scaffold: only the exposed stair noses follow individual arcs. */
export function watchTower(solids:readonly Solid[]) {
  const body=solids.find(s=>s.tag==='watch-body'), floor=solids.find(s=>s.tag==='watch-floor');
  if(!body || !floor) return;
  const own=solids.filter(s=>tags.has(s.tag??''));
  const parts=(tag:string)=>own.filter(s=>s.tag===tag);
  const X=cx(body), Z=cz(body), low=top(body), high=top(floor), Y=low-W.floor.low;
  const rails=parts('watch-rail');
  const anchor={x:X,y:low,z:Z};
  // Stop inside the ground. The downhill fence runs metres deeper; do not
  // carry its buried courses up the hill and all the way round the stair.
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
  const at=(a:number,y:number,r:number):Point=>[X+r*Math.sin(a),y,Z+r*Math.cos(a)];
  const heading=(s:Solid)=>Math.atan2(cx(s)-X,cz(s)-Z);
  const distance=(s:Solid)=>Math.hypot(cx(s)-X,cz(s)-Z);
  const course=.56;
  const divisions=(length:number)=>Math.max(1,Math.ceil(length/.55));

  // Keep a single skin, including the mortar. The point grid is shared at
  // course boundaries; only the colour and the short vertical joints move.
  function bond(face:Surface, length:number, bottom:number, roof:number, light=1) {
    const n=divisions(length);
    for(let y=bottom;y<roof-.001;) {
      const seam=Y+(Math.floor((y-Y)/course+.12)+1)*course;
      const t=seam>roof-.06?roof:seam, b=y+Math.min(.029,(t-y)*.16);
      // Offset alternate beds even on short stretches between two steps.
      let left=n>1 && Math.round((seam-Y)/course)%2 ? 1 : 0, shade=light, colour=ash[1];
      for(let i=0;i<n;i++) {
        const u=length*i/n, v=length*(i+1)/n;
        const joint=left--===0;
        if(joint) {
          left=rng.int(1,2);
          colour=rng.pick(y<Y+1.1 || rng.chance(.09)?wet:ash);
          shade=light*rng.range(.81,1.12);
          if(rng.chance(.029)) { colour=ink; shade=.75; } // lost facing stone
        }
        const a=face(u,b,0), z=face(v,b,0), k=joint?Math.min(.026/(v-u),.12):0;
        const j=(h:number):Point=>[a[0]+(z[0]-a[0])*k,h,a[2]+(z[2]-a[2])*k];
        paint(slate,.8*light,face(u,y,0),face(v,y,0),z,a);
        if(joint) paint(slate,light,a,j(b),j(t),face(u,t,0));
        paint(colour,shade,j(b),z,face(v,t,0),j(t));
      }
      y=t;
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
    const angles=pieces.map(s=>({a:heading(s),y:top(s)}));
    for(const p of angles) if(p.a<start-.001) p.a+=Math.PI*2;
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
      wall((u,h,d)=>at(a+u/r,h,r+d),(b-a)*r,half,bottom,y,before,after,
        rail?Math.max(bottom,y-W.rail.over-1.1):bottom);
    }
  }

  const B=W.wall, R=W.rail, F=radius(body), S=W.stair;
  // The landing and second flight fully enclose the other half of this
  // drum. Keep a stone of overlap, but don't draw a buried inner tower.
  const start=(S.one.to-8)*rad, finish=(S.two.to+360+8)*rad;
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
      rim(high-.07,high,slate);
    } else rim(foot,high,ink);
    if(a<B.to*rad || a>2*Math.PI+B.from*rad)
      paint(slate,1,at(a,low-.19,F-.01),at(b,low-.19,F-.01),at(b,low,B.at+B.r),at(a,low,B.at+B.r));
  }
  const end=rails.filter(s=>Math.abs(radius(s)-R.end.r)<.001);
  ring(rails.filter(s=>!end.includes(s)),R.end.a*rad,R.at,R.r,base,true);
  const endA=R.end.a*rad, er=R.end.r;
  const endFace:Surface=(u,y,d)=>{
    const p=at(endA,y,R.end.r0-er+u);
    return [p[0]-d*Math.cos(endA),y,p[2]+d*Math.sin(endA)];
  };
  wall(endFace,R.end.r1-R.end.r0+2*er,er,base,top(end[0]),base,base);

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
      const d=distance(s),a=heading(s);
      return (a>S.one.from*rad+.001?a-2*Math.PI:a)+Math.acos(Math.min(1,(d*d+r*r-radius(s)**2)/(2*d*r)));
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

  function shaft(x:number,z:number,lo:number,hi:number,r:number,c:string,tip=0) {
    const p=(j:number,y:number):Point=>[x+r*Math.sin(j*Math.PI/6),y,z+r*Math.cos(j*Math.PI/6)];
    for(let i=0;i<12;i++) {
      paint(c,.9+.22*Math.sin(i*Math.PI/6),p(i,lo),p(i+1,lo),p(i+1,hi-tip),p(i,hi-tip));
      paint(c,.85,p(i,hi-tip),p(i+1,hi-tip),[x,hi,z]);
    }
  }
  for(const s of [...parts('watch-pillar'),...parts('watch-pier')]) {
    const x=cx(s),z=cz(s),r=radius(s),y=top(s),pier=s.tag==='watch-pier';
    shaft(x,z,pier?y-1.65:s.box.min.y,pier?y:y+.021,r,pier?slate:'#633c2b',pier?.29:0);
    for(const h of [y-.48,y-.37]) shaft(x,z,h,h+.066,r+.018,ink);
  }
  // Cords and the iron hook on the stump. The four actual lights are
  // village-lamp decor; Village already paints their silk and glow.
  for(const [deg,h] of W.lamps.hung) {
    const a=deg*rad, [x,y,z]=at(a,Y+h,W.lamps.at), hook=y>high;
    shaft(x,z,y+.28,hook?y+.49:floor.box.min.y+.02,.022,ink);
    if(hook) {
      const f:Surface=(u,t,d)=>at(a-d/B.at,t,W.lamps.at-.04+u);
      wall(f,.46,.046,y+.43,y+.54,y+.43,y+.43);
    }
  }
  for(const s of parts('watch-fence')) {
    const {min:p,max:q}=s.box, along=q.x-p.x>q.z-p.z;
    const f:Surface=(u,y,d)=>along?[p.x+u,y,cz(s)+d]:[cx(s)-d,y,p.z+u];
    wall(f,along?q.x-p.x:q.z-p.z,W.stake.thick/2,p.y+W.sink*.6,q.y,p.y,p.y);
  }

  // The river sees the outside of the landing. The old arched slit was
  // bricked in with smaller reddish stones. Keep all of it flush: no sill.
  const footR=R.at+R.r;
  const window=(x:number,h:number,d=.042)=>at(-46*rad+x/footR,Y+h,footR+d);
  const spring=3.17;
  for(let j=0;j<11;j++) {
    const voussoir=(t:number,r:number,d=.055)=>window(Math.cos(t*Math.PI/11)*r,spring+Math.sin(t*Math.PI/11)*r,d);
    paint(ink,1,window(0,spring,.02),voussoir(j,.96,.02),voussoir(j+1,.96,.02));
    paint(rng.pick(ash),1.25,voussoir(j+.05,.65),voussoir(j+.05,.94),voussoir(j+.95,j===5?1.06:.94),voussoir(j+.95,.65));
  }
  for(let side=-1;side<=1;side+=2) {
    const from=faces.length;
    const jamb=(r:number,h:number,d:number)=>window(side*r,h,d);
    paint(ink,1,jamb(0,1.48,.02),jamb(.96,1.48,.02),jamb(.96,spring,.02),jamb(0,spring,.02));
    for(let j=0;j<4;j++) {
      const h=spring-.42*j;
      paint(rng.pick(ash),1.24,jamb(.65,h,.055),jamb(.92,h,.055),jamb(.94,h-.396,.055),jamb(.65,h-.396,.055));
    }
    if(side<0) reverse(from);
  }
  for(let j=0;j<10;j++) {
    const h=1.54+j*.218,w=Math.sqrt(.61**2-Math.max(0,h+.19-spring)**2);
    for(let x=-w,k=0;x<w-.025;k++) {
      const v=Math.min(w,x+(j%2&&!k?.21:.43));
      paint(rng.pick(['#735448','#795e4e','#574741','#624c40']),1,window(x,h),window(v-.021,h),window(v-.021,h+.19),window(x,h+.19));
      x=v;
    }
  }

  // Branching curtains of pointed, folded leaves. Keep the lintels and
  // the pale backing behind the sentries clear of this darker wash.
  function ivy(a:number,r:number,h:number,length:number,count:number) {
    const foliage=['#394530','#364134','#556037','#6b702f','#796d31','#47532d','#954426'];
    for(let j=0;j<count;j++) {
      let x=rng.range(-.56,.56), y=h;
      const fall=length*rng.range(.38,1), lean=rng.range(-.19,.19);
      const dir=r<B.at?-1:1;
      const p=(u:number,t:number,d:number)=>at(a*rad+u/r,Y+t,r+dir*d);
      for(let k=0;k<fall;k+=.16) {
        const u=x+rng.range(-.09,.09)+lean*.16, v=y-.16;
        const stem=faces.length;
        paint('#443829',1,p(x,y,.026),p(x+.029,y,.026),p(u+.024,v,.026),p(u,v,.026));
        if(dir>0) reverse(stem);
        const side=rng.chance(.5)?1:-1, w=rng.range(.09,.22)*side, d=rng.range(.06,.14);
        const c=rng.pick(foliage),tip=p(x+1.38*w,y-.25,d+.05), leaf=faces.length;
        paint(c,.74,p(x,y,.04),p(x+.17*w,y-.19,d),tip);
        paint(c,1.17,p(x,y,.04),tip,p(x+1.29*w,y-.012,d));
        if(side!==dir) reverse(leaf);
        x=u; y=v;
      }
    }
  }
  ivy(-72,footR,5.49,4.76,10); ivy(-56,footR,5.46,2.7,6);
  ivy(-32,footR,5.19,3.61,9); ivy(-18,footR,4.39,1.56,5);
  ivy(-111,footR,6.08,3.28,6); ivy(-102,B.at+B.r,B.top-.38,3.36,6);
  ivy(17,B.at+B.r,B.top-.34,3.7,7);
  ivy((W.stump.from+W.stump.to)/2,B.at-B.r,B.top+.67,2.13,4);

  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('patina',new T.Float32BufferAttribute(rgb,3));
  geometry.setIndex(faces);
  return {anchor,geometry,handled:new Set(own)};
}
