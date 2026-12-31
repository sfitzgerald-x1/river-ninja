import * as T from 'three';
import type { Solid } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { townBridge } from './townBridge';
import { brookBridge } from './brookBridge';
import { sendPictureOnce } from './oneCopy';

// The defensive ring uses the tall collision slabs themselves. Gate bars
// and ordinary bridges are drawn elsewhere.
const pieces = new Set(['town-wall','town-gate-head','town-tower','town-grate',
  'town-bridge-deck','town-bridge-rail','town-bridge-lamp','town-bridge-pier',
  'brook-arch-deck','brook-arch-rail','brook-arch-post']);
export function townPiece(s:Solid) { return s.leg===2 && pieces.has(s.tag??''); }

/** The three ordinary step boxes immediately inside the town do not
 * carry the group id. Walk from the last tread, never from a fixed x. */
export function townParts(solids:readonly Solid[]) {
  const ring=solids.filter(townPiece);
  const deck=ring.filter(s=>s.tag==='town-bridge-deck');
  if(deck.length) {
    const {min,max}=deck[0].box;
    let end=Math.max(...deck.map(s=>s.box.max.x));
    const steps=solids.filter(s=>s.tag==='bridge-step' && s.leg===2 &&
      Math.abs(s.box.min.z-min.z)<.01 && Math.abs(s.box.max.z-max.z)<.01);
    for(const s of steps.sort((a,b)=>a.box.min.x-b.box.min.x)) if(Math.abs(s.box.min.x-end)<.01) {
      ring.push(s);end=s.box.max.x;
    }
  }
  return ring;
}

function paintStone() {
  let seed=119;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296),pick=(a:string[])=>a[Math.floor(rand()*a.length)];
  const canvas=document.createElement('canvas'); canvas.width=canvas.height=2048;
  const ctx=canvas.getContext('2d')!;
  const shade=(v:number)=>`rgb(${v+5},${v+4},${v-3})`;
  ctx.fillStyle='#403c37';ctx.fillRect(0,0,2048,2048);
  // Staggered courses of differently sized river stones. Wet stones below the high-water line.
  const rows=37,dx=2048,dy=2048/rows;
  for(let j=0;j<rows;j++) {
    let x=-rand()*116,y=j*dy, dark=j%10==2?26:0;
    while(x<dx){
      const w=42+rand()*85, h=dy*(.86+rand()*.17), cy=y+dy/2+(rand()-.5)*7;
      const v=123+rand()*53-dark, points:number[][]=[];
      for(let i=0;i<16;i++){
        const a=(i+rand()*.3)*Math.PI/8,c=Math.cos(a),s=Math.sin(a),r=.90+rand()*.12;
        points.push([x+w/2+Math.sign(c)*Math.abs(c)**.67*r*(w-4)/2, cy+Math.sign(s)*Math.abs(s)**.74*r*(h-2)/2]);
      }
      ctx.beginPath(); points.forEach(([a,b],i)=>{const [n,m]=points[(i+1)%16];if(!i)ctx.moveTo(points[0][0],points[0][1]);ctx.quadraticCurveTo(a,b,(a+n)/2,(b+m)/2)});ctx.closePath();
      const g=ctx.createLinearGradient(x,cy-h/2,x+6,cy+h/2); g.addColorStop(0,shade(v+45));g.addColorStop(.15,shade(v+13));g.addColorStop(.8,shade(v-3));g.addColorStop(1,shade(v-54));
      ctx.fillStyle=g;ctx.fill();ctx.save();ctx.clip();
      for(let k=0;k<21;k++) {ctx.fillStyle=rand()<.5?'#3928201b':'#fff4dd1d';ctx.fillRect(x+rand()*w,cy+(rand()-.5)*h,rand()*35,rand()*8);}
      ctx.restore(); x+=w;
    }
  }
  for(let i=0;i<1800;i++) {
    const x=rand()*2048,y=2048-720*rand()**2;
    if(y<1740+105*Math.sin(x*.009)+95*Math.cos(x*.022)&&rand()>.09)continue;
    ctx.fillStyle=pick(['#45482a83','#55663199','#85863b82','#232816c2','#62733189']);
    for(let k=0;k<19;k++) {ctx.beginPath();ctx.ellipse(x+rand()*51,y+rand()*33,rand()*12,rand()*8,rand()-.5,0,Math.PI*2);ctx.fill()}
  }
  for(let i=0;i<45000;i++){ctx.fillStyle=rand()<.5?'#19180b36':'#fff7cb2b';ctx.fillRect(rand()*2048,rand()*2048,1+rand()*8,1+rand()*3)}
  // Dress the gate foundations from a strip above the river cobbles
  // (their V stops at .97). Mortar stays painted, never a climbable ledge.
  for(let k=0;k<16;k++) {
    const x=80+k*112,v=170+rand()*32;
    ctx.fillStyle='#4b493d';ctx.fillRect(x,0,112,56);
    const face=ctx.createLinearGradient(x,3,x+5,50);
    face.addColorStop(0,shade(v+32));face.addColorStop(.17,shade(v+4));
    face.addColorStop(.83,shade(v-11));face.addColorStop(1,shade(v-56));
    ctx.save();ctx.beginPath();ctx.roundRect(x+2,2,108,51,[3+rand()*7,4,6+rand()*5,4]);
    ctx.fillStyle=face;ctx.fill();ctx.clip();
    for(let i=0;i<65;i++) {
      ctx.fillStyle=rand()<.5?'#39372f25':'#fff8e11f';
      ctx.fillRect(x+rand()*110,rand()*52,rand()*24,1+rand()*4);
    }
    ctx.restore();
  }
  ctx.fillStyle='white';ctx.fillRect(0,0,40,40);
  const tex=new T.CanvasTexture(canvas); tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
  return sendPictureOnce(tex);
}

// Keep all the tiled ridges, lanterns, woodwork and masonry in a single
// indexed mesh. Untextured timbers sample a reserved white atlas corner.
export function townGeometry(solids:readonly Solid[], verandas:readonly Box3[] = []) {
  let seed=706;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const pick=(a:string[])=>a[Math.floor(rand()*a.length)];
  const pts:number[]=[],cols:number[]=[],uv:number[]=[],indices:number[]=[];
  function q(a:number[],b:number[],c:number[],d:number[],col:string,range?:number[],tint=[1,1,1,1]) {
    const i=pts.length/3, color=new T.Color(col);let n=0;
    for(const v of [a,b,c,d]) {const k=tint[n++];pts.push(...v);cols.push(color.r*k,color.g*k,color.b*k)}
    if(range){const [s,t,u,v]=range;uv.push(s,t,u,t,u,v,s,v)}else for(let j=0;j<4;j++)uv.push(.009,.991);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  function box(x:number,y:number,z:number,w:number,h:number,d:number,col:string,ang=0,roll=0) {
    const c=Math.cos(ang),s=Math.sin(ang),b=Math.cos(roll),t=Math.sin(roll);
    const p=(a:number,v:number,k:number)=>{let u=a*w*.5*b-v*h*.5*t;return [x+u*c+k*d*.5*s,y+v*h*.5*b+a*w*.5*t,z-u*s+k*d*.5*c]};
    const bot=[p(-1,-1,-1),p(1,-1,-1),p(1,-1,1),p(-1,-1,1)], top=[p(-1,1,-1),p(1,1,-1),p(1,1,1),p(-1,1,1)];
    for(let j=0;j<4;j++)q(bot[j],bot[(j+1)%4],top[(j+1)%4],top[j],col);
    q(top[0],top[1],top[2],top[3],col);q(bot[0],bot[1],bot[2],bot[3],col);
  }
  const tile='#3f4242',black='#292629',wood='#4d3124',bread='#816146',oak='#674032',ink='#241b1c',brass='#b79358';
  function roof(x:number,y:number,z:number,a:number,b:number,rise:number,peak:number,curve:number) {
    const point=(i:number,j:number,t:number)=>[x+i*(a+(peak-a)*t),y+rise*(.54*t+.46*t*t)+curve*(1-t)*(Math.abs(i*j)**4),z+j*b*(1-t)];
    for(let f=0;f<4;f++){
      const sx=f<2?1:-1,sz=f===0||f===3?1:-1;
      const row=(u:number,t:number)=>f%2?point(sx,u,t):point(u,sz,t);
      const n=Math.ceil(2*(f%2?b:a)/.24);
      for(let i=0;i<n;i++) {const u=i*2/n-1,v=u+2/n;
        for(let j=0;j<4;j++) {const t=j/4,h=t+.25;const A=row(u,t),B=row(v,t),C=row(v,h),D=row(u,h);
          q(A,B,C,D,pick(['#474846','#4d5151','#4e4b49','#393c40']),undefined,[.72,.72,1.12,1.12]);
          q(A,row(u+.012,t),row(u+.012,h),D,'#716b61');
          if(!j) q(A,B,[B[0],B[1]-.18,B[2]],[A[0],A[1]-.18,A[2]],ink);
        }
      }
    }
    box(x,y+rise,z,peak*2+.25,.18,.29,black);
  }
  function lantern(x:number,y:number,z:number,scale=1) {
    const ring=(r:number,h:number,n:number)=>[x+r*scale*Math.cos(n*Math.PI/5),y+h*scale,z+r*scale*Math.sin(n*Math.PI/5)];
    for(let i=0;i<10;i++){
      const bands=[[-.51,.14,black],[-.41,.17,'#ae431a'],[-.28,.28,'#fd872d'],[-.07,.32,'#ffc553'],[.19,.31,'#ffa43d'],[.35,.22,'#bd481a'],[.4,.16,black],[.53,.16,'']] as const;
      for(let j=0;j<7;j++){const [h,r,c]=bands[j],[k,s]=bands[j+1];q(ring(r,h,i),ring(r,h,i+1),ring(s,k,i+1),ring(s,k,i),c,undefined,[1,1,1.45,1.45])}
    }
    box(x,y+.66*scale,z,.047,.39*scale,.047,ink);box(x,y-.65*scale,z,.075,.36*scale,.075,'#ab381e');
  }
  // `from`: the world height each face begins at (+z, +x, -z, -x), where
  // another piece's stones already lie in the same plane below it.
  function masonry(x:number,y:number,z:number,w:number,h:number,d:number,trim=.16,from?:readonly number[]) {
    for(let f=0;f<4;f++) {
      const bare=from?Math.max(0,from[f]-y)/h:0;
      const length=f%2?d:w, sign=f<2?1:-1;
      const p=(u:number,v:number)=>f%2?[x+sign*w/2,y+v,z+u]:[x+u,y+v,z+sign*d/2];
      let u=-length/2;
      while(u<length/2-.0001) {
        const end=Math.min(u+16,length/2),start=.03+rand()*.09, base=Math.max(.005,Math.min(.55,(y-19.2)/17));
        for(const [b0,t,c0,k] of [[0,.23,.51,.84],[.23,.69,.84,1],[.69,.97,1,.89],[.97,1,.89,.58]]){
          if(t<=bare) continue;
          const b=Math.max(b0,bare),c=c0+(k-c0)*(b-b0)/(t-b0);
          q(p(u,h*b),p(end,h*b),p(end,h*t),p(u,h*t),'#eee8dc',[start,Math.min(.967,base+h*b/17),start+(end-u)/19,Math.min(.97,base+h*t/17)],[c,c,k,k]);
        } u=end;
      }
    }
    if(trim) box(x,y+h-.15,z,w+trim,.26,d+trim,'#545044');
  }
  // Under the arch the ordinary dark fieldstone reads like an opening.
  // Bond broad, light-faced foundation stones across the entire gate. Keep
  // the mortar and bevels in the face plane: no shelf at the waterline.
  function abutment({min:a,max:b}:Box3) {
    const rows=Math.max(1,Math.ceil((b.y-a.y)/.64)),rise=(b.y-a.y)/rows;
    for(let f=0;f<4;f++) {
      const len=f%2?b.z-a.z:b.x-a.x,start=Math.floor(16*rand());
      const p=(u:number,y:number)=>f%2?[f===1?a.x:b.x,y,a.z+u]:[a.x+u,y,f===0?a.z:b.z];
      for(let i=0;i<rows;i++) {
        const y=b.y-(i+1)*rise,top=y+rise;
        const shade=.68+.48*Math.min(1,(y-a.y)/2.2);
        const n=Math.ceil(len/1.32),step=len/n;
        for(let u=0;u<len-.0001;) {
          const end=Math.min(len,u+(i%2 && !u ? step*.5 : step));
          const tile=(start+i*5+Math.round(u*2/step)*3)%16,s=(80+112*tile)/2048;
          q(p(u,y),p(end,y),p(end,top),p(u,top),'#fff7ec',
            [s,1-56/2048,s+112/2048,1],[shade*.86,shade*.84,shade,shade*1.07]);
          u=end;
        }
      }
    }
  }
  function cap(x:number,y:number,z:number,w:number,d:number){
    const along=w>d,l=Math.max(w,d),n=Math.ceil(l/.27);
    const at=(u:number,h:number,t:number)=>[x+(along?u:t),y+h,z+(along?t:u)];
    for(const s of [-1,1]) for(let i=0;i<n;i++){
      const a=(i/n-.5)*l,b=a+l/n+.001,r=rand()*.06;
      q(at(a,.01,s*.79),at(b,.01,s*.79),at(b,.69,0),at(a,.69,0),pick(['#3f4144','#34373a','#4a4d4c']),undefined,[.73,.73,1.4,1.4]);
      q(at(a,.01,s*.79),at(b,.01,s*.79),at(b,-.13+r,s*.79),at(a,-.13+r,s*.79),black);
      q(at(a,.02,s*.79),at(a+.032,.02,s*.79),at(a+.032,.7,0),at(a,.7,0),'#837a6c');
    }
    box(x,y+.7,z,along?w:.19,.13,along?.19:d,tile);
  }
  /** Its stones end here; the timber watch stands on them. */
  const stonesTo=(top:number)=>top-34.52+30.3;
  function tower(x:number,z:number,bottom:number,top:number,side:number){
    const shift=top-34.52;
    masonry(x,bottom,z,side,stonesTo(top)-bottom,side);
    const first=pts.length;
    box(x,30.28,z,3.81,.36,3.81,wood);box(x,30.55,z,3.65,.22,3.65,bread);
    box(x,31.02,z,3.43,1,3.43,oak);box(x,32.8,z,3.69,.23,3.69,wood);
    for(const s of [-1,1]){
      box(x+s*1.74,31.46,z,.19,.15,3.71,ink);box(x,31.46,z+s*1.74,3.71,.15,.19,ink);
      for(const t of [-1,1]){
        box(x+s*1.64,31.58,z+t*1.64,.31,2.72,.31,wood);
        box(x+s*1.64,32.77,z+t*1.64,.43,.42,.43,bread);
        box(x+s*.79,32.04,z+t*1.65,.13,1.48,.13,oak);
        box(x+s*1.65,32.04,z+t*.79,.13,1.48,.13,oak);
      }
      for(let i=-5;i<=5;i++) {box(x+s*1.72,31,z+i*.29,.06,.78,.05,wood);box(x+i*.29,31,z+s*1.72,.05,.78,.06,wood)}
      for(let i=-3;i<=3;i++) {box(x+i*.56,32.97,z+s*2.1,.15,.15,.9,bread);box(x+s*2.1,32.97,z+i*.56,.9,.15,.15,bread)}
    }
    box(x,33.14,z,4.65,.24,4.65,black);roof(x,33.2,z,2.7,2.7,1.32,.63,.27);
    lantern(x-2.17,32.23,z-.95,.97); lantern(x-.97,32.23,z-2.17,.94);
    for(let i=first+1;i<pts.length;i+=3)pts[i]+=shift;
  }
  function gate(x:number,z0:number,head:number,top:number,width:number) {
    // The watch is flush with one jamb. Its deck projects 10.5 cm past
    // the stone. Recess BOTH ends above the beam, not just the tower end.
    const half=width/2, eave=half-.17, gable=eave-.13;
    // Put both lantern posts on the exterior face, clear of the watch's
    // stonework. At the exit the wall returns along the -X side; at the
    // bridge that side is clear, and the doors swing inward towards +X.
    const side=solids.some(s=>s.tag==='town-wall' && s.box.min.x<x-2 && s.box.max.x>=x &&
      s.box.min.z<z0-half && s.box.max.z>=z0-half-.3) ? 1 : -1;
    const post=x+side*2.05;
    for(const s of [-1,1]) {
      const z=z0+s*(half+.3);
      box(post,head-2.36,z,.42,5.56,.46,wood);
      box(post,head-4.68,z,.5,.92,.56,'#4a4744');
      for(const h of [.54,1.23,3.33,4.18])box(post,head-h,z,.48,.16,.52,ink);
      box(post,head+.28,z0+s*half,.48,.32,1.16,oak);
      box(x+side*2.44,head-.62,z,1.02,.18,.18,oak);
      lantern(x+side*2.78,head-1.42,z,.92);
    }
    // Full-width lintel at the collision head. Use the same plank and tile
    // counts as before: the bridge shares this batch's seeded colour picks.
    box(x,head+.24,z0,4.44,.48,width,ink);
    box(x,head+.56,z0,4.16,.22,width,oak);
    for(let k=-6;k<=6;k++)box(x,head+.75,z0+gable*k/6,4.55,.18,.15,bread);
    const spring=head+2.27;
    box(x,head+.75,z0,3.42,.2,2*gable,ink);
    box(x,head+1.65,z0,3.34,1.66,2*gable,wood);
    for(let k=-13;k<=13;k++) {
      const colour=pick([oak,bread,wood]);
      for(const face of [-1,1])box(x+face*1.69,head+1.63,z0+gable*k/13.5,.12,1.55,gable/15,colour);
    }
    for(const face of [-1,1]) {
      box(x+face*1.79,head+1.61,z0,.15,1.39,2.12,ink);
      box(x+face*1.88,head+1.61,z0,.09,1.17,1.92,oak);
      for(let j=-1;j<=1;j++) {
        const z=z0+j*.53;
        box(x+face*1.94,head+1.58,z,.06,.74,.044,brass);
        for(const s of [-1,1])for(let k=0;k<3;k++)box(x+face*1.97,head+1.5+.16*k,z+s*.105,.25,.083,.05,'#dfc287',Math.PI/2,-s*.61);
      }
    }
    // Hip the ridge down at both ends under the lower watch's hanging
    // lantern. Only the outer tips of the eaves curl up.
    const run=2.42,step=eave*2/33;
    for(let i=-16;i<=16;i++) {
      const z=z0+i*step, edge=spring+.2*(i/16)**4;
      const ridge=top-.17-.84*Math.max(0,(Math.abs(i)-9)/7);
      const rise=ridge-edge,pitch=Math.atan2(rise,run);
      for(const s of [-1,1])box(x+s*run/2,edge+rise/2,z,Math.hypot(run,rise),.21,step,pick([tile,'#494442','#333533']),0,-s*pitch);
      box(x,ridge,z,.32,.24,step,black);
    }
  }
  // Slide-off collision splits a tower along X. Join contiguous slices
  // before drawing, so there is one peaked watch roof per footprint.
  const slices=solids.filter(s=>s.tag==='town-tower').map(s=>s.box).sort((a,b)=>a.min.z-b.min.z||a.min.x-b.min.x);
  const towers:Box3[]=[];
  for(let i=0;i<slices.length;i++) {
    const {min,max}=slices[i];let end=max.x;
    while(i+1<slices.length && slices[i+1].min.z===min.z && Math.abs(slices[i+1].min.x-end)<.001)
      end=slices[++i].max.x;
    towers.push({min,max:{...max,x:end}});
  }
  // At both gateways the wall runs into its tower and ends in the plane of
  // the tower's face. Two courses of stones in one plane flicker: the tower
  // draws that face, and the wall only what stands over the tower's stones.
  function endsIn({min:a,max:b}:Box3) {
    return ([['z',1],['x',1],['z',-1],['x',-1]] as const).map(([k,sign])=>{
      const u=k==='z'?'x':'z';
      const t=towers.find(({min,max})=>Math.abs(sign>0?max[k]-b[k]:min[k]-a[k])<.01 &&
        min[u]<=a[u]+.001 && max[u]>=b[u]-.001 && min.y<b.y && max.y>a.y);
      return t?stonesTo(t.max.y):-Infinity;
    });
  }
  for(const s of solids) {
    const {min:a,max:b}=s.box,x=(a.x+b.x)/2,z=(a.z+b.z)/2,w=b.x-a.x,d=b.z-a.z,h=b.y-a.y;
    switch(s.tag) {
      case 'town-gate-head': gate(x,z,a.y,b.y,d);break;
      case 'town-wall': {
        // A sill under a bridge ends at the underside of the boards.
        const sill=solids.some(t=>t.tag==='town-gate-head' && t.box.max.x===b.x &&
          t.box.min.z===a.z && t.box.max.z===b.z);
        if(sill) abutment(s.box);
        else {masonry(x,a.y,z,w,h,d,.16,endsIn(s.box));cap(x,b.y,z,w,d);}
        break;
      }
      case 'town-grate': {
        // A single impenetrable slab in physics. Show water through
        // closely spaced bars down to the bed, with no walkable shelf.
        const head=b.y-6.5, clear=w-2, n=Math.ceil(clear/.75);
        masonry(x,head,z,w,b.y-head,d);cap(x,b.y,z,w,d);
        for(const sign of [-1,1])masonry(x+sign*(w-1)*.5,a.y,z,1,head-a.y,1.54);
        for(let i=0;i<n;i++) {
          const u=x+clear*((i+.5)/n-.5);
          box(u,(a.y+head)/2,z,.2,head-a.y,.25,ink);
          for(const y of [head-.3,head-1.7,head-3.5])box(u,y,z,.285,.24,.354,'#615442');
        }
        for(const y of [head-1.7,head-3.5])box(x,y,z,clear,.22,.31,ink);
        break;
      }
    }
  }
  for(const {min:a,max:b} of towers) tower((a.x+b.x)/2,(a.z+b.z)/2,a.y,b.y,b.x-a.x);
  townBridge(solids,{box,q,masonry,pick});
  brookBridge(solids,{box,q,pick});
  // The front of the long veranda over the brook sits high on the slope.
  // Hamlet supplies end joists at ±.39 of the span; carry the middle on
  // three stone piers, up to the underside of its boards (58% of height).
  for(const {min:a,max:b} of verandas) {
    const w=b.x-a.x, h=(b.y-a.y)*.58, z=a.z+.23;
    for(const u of [.3,.5,.7]) {
      const x=a.x+w*u;
      box(x,a.y+h*.39,z,.46,h*.78,.4,'#706c60');
      box(x,a.y+h*.89,z,.54,h*.22,.44,'#a8a091');
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pts,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('color',new T.Float32BufferAttribute(cols,3));
  g.setIndex(indices);g.computeVertexNormals();
  return g;
}

export function townWall(solids:readonly Solid[]) {
  const ring=townParts(solids);
  if(!ring.length)return;
  const map=paintStone();
  const material=new T.MeshLambertMaterial({map,side:T.DoubleSide,vertexColors:true});
  material.addEventListener('dispose',()=>map.dispose());
  // Borrow only the brook-facing porch bounds. The village still owns
  // the entire house, including its playable porch and roof.
  const verandas:Box3[]=[];
  const brook=ring.filter(s=>s.tag==='brook-arch-deck');
  if(brook.length) {
    const bank=Math.max(...brook.map(s=>s.box.max.z));
    const houses=new Set(solids.filter(s=>s.leg===2 && s.tag==='farm-tile' && s.group!==undefined).map(s=>s.group));
    for(const {leg,tag,box,group} of solids) if(leg===2 && tag==='porch' && houses.has(group) &&
      box.min.z>=bank && box.min.z<bank+4 && box.max.x-box.min.x>box.max.z-box.min.z) verandas.push(box);
  }
  const mesh=new T.Mesh(townGeometry(ring,verandas),material);
  mesh.name='village-river-wall';mesh.castShadow=true;mesh.receiveShadow=true;
  return {mesh,parts:new Set(ring)};
}
