import type { Solid } from '../../core/contract';
import { type Point, type WatchBrush, edge, lacquer, oak, sumi, turn } from './watchBrush';

// The rail broke along the grain. One face is still lacquer, the torn
// ends expose much lighter fibres. The binding hangs on the outer side.
export function brokenRail(b:WatchBrush,s:Solid) {
  const {min:l,max:h}=s.box;
  const x=(l.x+h.x)/2,z=(l.z+h.z)/2;
  if(h.y-l.y>.35) {
    b.beam(sumi,[x,l.y,z],[x,h.y-.12,z],.15);
    b.beam(lacquer,[x,h.y-.12,z+.08],[x,h.y-.12,h.z+.1],.145);
    b.beam(lacquer,[x,h.y-.12,z],[x,h.y,z],.19);
    return;
  }
  const len=h.z-l.z,w=.135,top=h.y-w/2;
  const p=(u:number,y:number,v=0):Point=>[x+v,y,z-u];
  const a=-len/2,d=len/2;
  const split=(start:number,end:number,y:number,drop:number,c:string)=>{
    b.beam(c,p(start,y),p(end,y-drop),w);
    if(!b.near) return;
    for(let i=0;i<5;i++) {
      const r=(i/4-.5)*w*.72;
      b.beam(i%2?edge:'#d79a60',p(end-.032,y-drop+r),p(end+.048+.089*((i*3)%5)/4,y-drop+1.4*r,w*.32*Math.sin(i*5)),.028);
    }
  };
  split(a,d-.04,top,Math.min(.2,len*.16),lacquer);
  const knot=a+len*.55,y=top-Math.min(.2,len*.16)*.55;
  b.beam('#c62110',p(knot-.054,y),p(knot+.054,y),w+.036);
  if(!b.near) return;
  const tail=(i:number,f:number)=>p(knot+.18*f+.061*Math.sin(f*6)+i*.071,y-(.42+i*.085)*f,w/2+.028+.035*Math.sin(f*7+i));
  for(let i=0;i<2;i++) for(let j=0;j<4;j++) {
    const u=j/4,v=(j+1)/4;
    const a=tail(i-1,u),c=tail(i,u),d=tail(i,v),e=tail(i-1,v);
    const dye=i?'#e02f12':'#ad120d';
    b.face(dye,1,a,c,d,e);b.face(dye,.76,e,d,c,a);
  }
}

// One bank of angular scree, not a scatter of extra climbing holds.
// The large, darker fragments lie under the freshly exposed cut faces.
export function rubble(b:WatchBrush,bank:Solid[]) {
  const floor=bank[0].box.min.y;
  const rng=b.random,n=b.near?6:4;
  const rock=(x:number,z:number,r:number,y:number)=>{
    const turn0=rng.range(0,turn),shift=rng.range(-.3,.3),tilt=rng.range(.06,.19);
    const profile=(t:number):Point[]=>Array.from({length:n},(_,i)=>{
      const a=turn0+i*turn/n,reach=r*rng.range(.73,1)*(1-t*.32);
      return [x+reach*Math.sin(a)+t*shift*r,floor+t*y*(1+tilt*Math.cos(a)),z+reach*Math.cos(a)];
    });
    const low=profile(0),rim=profile(1),peak:Point=[x+shift*r,floor+y*1.17,z];
    const c=rng.pick(['#70635b','#685d58','#8d8173','#584d4b']);
    for(let i=0;i<n;i++) {
      const j=(i+1)%n;
      b.face(c,rng.range(.59,1.08),low[i],low[j],rim[j],rim[i]);
      b.face('#bcaa8b',rng.range(.7,1.13),rim[i],rim[j],peak);
    }
  };
  for(const s of bank) {
    const {min:l,max:h}=s.box,w=h.x-l.x,d=h.z-l.z;
    const height=h.y-floor;
    // All fragments reach the landing, including the back of the pile.
    rock(l.x+w*.48,l.z+d*.5,Math.min(w,d)*.79,height*.79);
    if(!b.near) continue;
    for(let i=0;i<9;i++) rock(rng.range(l.x+.12,h.x-.12),rng.range(l.z+.12,h.z-.12),rng.range(.14,.23),rng.range(.34,.62)*height);
    for(let i=0;i<15;i++) rock(rng.range(l.x,h.x+.27),rng.range(l.z-.32,h.z+.19),rng.range(.045,.155),rng.range(.051,.119));
  }
}

// The discs carry the runner; only a broken string course survives on the
// wall. Sample the middle of each exposed arc and join those samples on a
// slope. A single shared section across each cut keeps daylight out.
export function wallWalk(b:WatchBrush,steps:Solid[],x:number,z:number) {
  if(!steps.length) return;
  const sections=steps.map(({box:{min:l,max:h}},i)=>{
    const dx=x-(h.x+l.x)/2,dz=(h.z+l.z)/2-z,r=Math.hypot(dx,dz);
    const a=Math.atan2(dx,dz),disc=(h.x-l.x)/2;
    const section=(offset:number,chip:number,fall:number)=>{
      const angle=a+offset/r;
      const p=(d:number,y:number):Point=>[x-d*Math.sin(angle),y,z+d*Math.cos(angle)];
      const lip=r+disc-chip,root=r-disc*.76,top=h.y+fall;
      return [p(root,top),p(lip-.044-chip*.34,top),p(lip,top-.038-chip*.46),
        p(lip-.012,l.y+fall+.06),p(lip-.118,l.y+fall),p(root,l.y+fall)];
    };
    return {section,edge:section(-.302,.03+.036*Math.sin(i*5),.011*Math.sin(i*3.6))};
  });
  const start=sections[0].section(-.54,.13,-.042),end=sections[sections.length-1].section(.47,.12,0);
  const stone=['#c8b599','#dfcca8','#bfac90','#d3c0a2','#c9b69a'];
  let q=start,slab=0;
  function span(v:Point[],seam=false) {
    const colors=[stone[slab%stone.length],'#ffe1a3','#887763','#59483f','#463d39'];
    for(let j=0;j<5;j++) b.face(seam?'#52463c':colors[j],1,q[j],v[j],v[j+1],q[j+1]);
    q=v;
  }
  for(const [i,{section,edge}] of sections.entries()) {
    if(i===2||i===6||i===9||i===11) {
      // Notch out a corner next to the dark joint; cut the joint into the
      // top, never paint a second surface over it.
      const chip=i===2||i===9?.117:.048;
      span(section(-.431,.034,-.034));
      span(section(-.322,chip,-.018));
      span(section(-.297,chip,.004),true);
      slab++;
      span(section(-.192,.04,.027));
    } else {
      span(edge);
      if(b.near&&(i===1||i===7||i===12)) {
        // A forked cut into the edge of the slab, away from the foot line.
        const crack=section(-.26,.051,.017);
        const mid:Point=[(q[0][0]+q[1][0])/2,q[1][1],(q[0][2]+q[1][2])/2];
        b.face(stone[slab],1,q[0],crack[0],crack[1],mid);
        b.face('#574b3c',1,mid,crack[1],q[1]);
        for(let j=1;j<5;j++) b.face('#635345',1,q[j],crack[j],crack[j+1],q[j+1]);
        q=crack;
      }
    }
    // Small roots of sheared treads below the rim. Keep the broken tips
    // inside the collision tolerance, not broad enough to suggest a perch.
    if(i===1||i===5||i===10) {
      const a=section(-.28,.035,-.02),d=section(.11,.012,.046);
      const stub=(p:Point,f:number):Point=>[p[0]+(p[0]-x)*f,p[1]-.024,p[2]+(p[2]-z)*f];
      const p=stub(a[3],.011),r=stub(d[3],.014);
      b.face('#a1896b',1,a[3],d[3],r,p);
      b.face('#75604b',1,p,r,d[4],a[4]);
      b.face('#4a3b32',1,a[3],p,a[4]);
      b.face('#4a3b32',1,d[3],d[4],r);
    }
  }
  span(end);
  for(let j=1;j<5;j++) {
    b.face('#a89579',1,start[0],start[j],start[j+1]);
    b.face('#61564b',1,end[0],end[j+1],end[j]);
  }
}

// Thick cap over interlocking courses. The front of the boost is the face
// the player runs into, not a shelf that can strand him underneath it.
export function boost(b:WatchBrush,s:Solid) {
  const {min:l,max:h}=s.box;
  const box=(x:number,u:number,y:number,v:number,z:number,w:number,c:string)=>{
    const ring=(Y:number):Point[]=>[[x,Y,z],[x,Y,w],[u,Y,w],[u,Y,z]];
    b.prism(c,ring(y),ring(v));
  };
  const cap=h.y-.23;
  box(l.x,h.x,l.y,cap-.1,l.z,h.z,'#574c43');
  if(b.near) for(let i=0;i<5;i++) {
    const step=(cap-.1-l.y)/5,y=l.y+i*step;
    const seam=l.x+(h.x-l.x)*(i%2?.39:.64);
    for(const [a,d] of [[l.x,seam],[seam,h.x]]) {
      box(a+.012,d-.012,y+.016,y+step-.007,l.z+.016,h.z+b.random.range(.022,.058),b.random.pick(['#948473','#897d72','#827970']));
    }
  }
  box(l.x-.025,h.x,cap-.1,cap,l.z,h.z+.024,'#987b57');
  box(l.x-.057,h.x,cap,h.y,l.z,h.z+.07,'#e6cda0');
  // The lip hides a light hung under the lookout. Hang it on the outer
  // cheek of the sill instead, clear of the landing and the player's hands.
  const x=l.x+.29,y=cap-.68,z=h.z;
  box(x-.215,x+.215,y-.32,y+.32,z,z+.129,sumi);
  box(x-.183,x+.183,y-.27,y+.27,z+.127,z+.133,'#ffaf31');
  if(!b.near) return;
  box(x-.151,x+.151,y-.19,y+.19,z+.133,z+.136,'#fff09c');
  for(const dy of [-.18,.18]) box(x-.19,x+.19,y+dy-.015,y+dy+.015,z+.13,z+.142,'#ba531d');
  box(x-.045,x+.045,y+.32,cap,z,z+.101,sumi);
  box(x-.245,x+.245,y+.31,y+.39,z,z+.147,oak);
  box(x-.039,x+.039,y-.52,y-.32,z,z+.098,'#c62512');
}

// A broken joist reads as the remainder of a floor rather than a floating
// plank. The iron hoop and freshly torn grain stop short of the walking top.
export function joist(b:WatchBrush,s:Solid,x:number,z:number) {
  const {min:l,max:h}=s.box,w=h.x-l.x,d=h.z-l.z,alongX=w>d;
  const length=Math.max(w,d),depth=Math.min(w,d),height=h.y-l.y;
  const sign=alongX?Math.sign(l.x+h.x-2*x):Math.sign(l.z+h.z-2*z);
  const p=(u:number,v:number,y:number):Point=>[(l.x+h.x)/2+(alongX?u*sign:v),y,(l.z+h.z)/2+(alongX?v:u*sign)];
  const a=length/2,r=depth/2,mid=(l.y+h.y)/2;
  b.beam(oak,p(-a,0,mid),p(a,0,mid),depth,height);
  if(!b.near) return;
  for(const side of [-1,1]) {
    b.beam(edge,p(-a,side*r,h.y-.065),p(a,side*r,h.y-.065),.024,.064);
    b.beam(sumi,p(a-.27,side*r,mid),p(a-.15,side*r,mid),.048,height-.105);
  }
  for(let i=0;i<7;i++) {
    const v=(i-3)*depth/7,y=mid+Math.sin(5*i)*.062;
    b.beam(i%2?edge:'#91512d',p(a-.03,v,y),p(a+.03+.09*b.random.next(),v,y-.025),depth/7-.008,height*.54);
  }
}
