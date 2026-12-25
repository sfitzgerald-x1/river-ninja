import * as T from 'three';
import type { Fall, River } from '../../core/contract';
import { shelf, shelfDepth } from './falls';
import type { Inlet } from './tributary';

// In the segment's frame, s is downstream distance and u is signed metres
// from the centreline. The inside banks meet at their angle bisector.
type Section = { s: number; u: number };
function clip(polygon: Section[], distance: (p: Section) => number) {
  const out: Section[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = distance(a), db = distance(b);
    if (da >= 0) out.push(a);
    if (da * db < 0) {
      const f = da / (da - db);
      out.push({ s: a.s + (b.s - a.s) * f, u: a.u + (b.u - a.u) * f });
    }
  }
  return out;
}

const grade = Math.tan(Math.PI / 18);

/** Only swim surfaces. Heights always come from this reach, never a global
 * nearest-point lookup (a nearby plunge can be a dozen metres lower). No
 * vertical stitching, inferred falls or cap fans across invalid segments. */
export function riverGeometry(r: River, plunge?:Fall, outlet?:Fall, inlet?:Inlet) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [], run:number[]=[];
  const tangents = r.points.slice(1).map((p, i) => new T.Vector2().subVectors(p, r.points[i]));
  const lengths = tangents.map(t=>t.length());
  const valid = lengths.map((l,i)=>l>0 && Math.abs(r.surfaceY[i+1]-r.surfaceY[i])<=grade*l+1e-7);
  for(const t of tangents) t.normalize();
  const closed=r.points.length>2 && tangents.length>0 && valid[0] && valid[valid.length-1] &&
    Math.hypot(r.points[0].x-r.points.at(-1)!.x,r.points[0].y-r.points.at(-1)!.y)<1e-6 && r.surfaceY[0]===r.surfaceY.at(-1);
  const turns = tangents.map((v,i)=>{
    const prev=i ? i-1 : tangents.length-1;
    if(!valid[i] || !valid[prev] || (!i && !closed)) return 0;
    return Math.atan2(tangents[prev].cross(v),tangents[prev].dot(v));
  });
  let along=0;
  for(let i=0;i<tangents.length;i++) {
    const length=lengths[i];
    if(!valid[i]) { along+=length; continue; }
    const a=r.points[i], t=tangents[i], start=r.widths[i]/2, end=r.widths[i+1]/2;
    const before=turns[i], after=turns[i+1] ?? (closed ? turns[0] : 0);
    function vertex(s:number,u:number,projected=s,elevation=projected) {
      const f=projected/length;
      positions.push(a.x+s*t.x-u*t.y,T.MathUtils.lerp(r.surfaceY[i],r.surfaceY[i+1],elevation/length),a.y+s*t.y+u*t.x);
      uv.push(u/Math.max(1e-6,T.MathUtils.lerp(start,end,f)),along+projected);
      // Keep the physics UV clamped, but let the wash continue through
      // each semicircle rather than stretching one scanline over 5 m.
      run.push(along+s);
    }
    // On a narrowing bend, each segment reaches the bisector at a
    // different width. Terminate both banks at the narrower crossing.
    const left=Math.tan(before/2), right=Math.tan(after/2);
    const slope=(end-start)/length;
    const previous=(i+tangents.length-1)%tangents.length, next=(i+1)%tangents.length;
    const widthSlope=(j:number)=>(r.widths[j+1]-r.widths[j])/(2*lengths[j]);
    const first=before ? start/(1+Math.abs(left)*Math.max(-slope,widthSlope(previous))) : start;
    const last=after ? end/(1+Math.abs(right)*Math.max(slope,-widthSlope(next))) : end;
    const join=i===tangents.length-1 ? inlet : undefined;
    for(const side of [-1,1]) {
      let poly=[{s:0,u:0},{s:0,u:side*start},{s:length,u:side*end},{s:length,u:0}];
      poly=clip(poly,p=>p.s-left*p.u);
      poly=clip(poly,p=>length-p.s-right*p.u);
      if(join) poly=clip(poly,p=>join.cut-p.s);
      const s0=left*side>0 ? Math.abs(left)*first : 0;
      const s1=right*side>0 ? length-Math.abs(right)*last : length;
      if(s1>s0 && (left*side>0 || right*side>0)) {
        const w0=left*side>0 ? first : start, w1=right*side>0 ? last : end;
        poly=clip(poly,p=>T.MathUtils.lerp(w0,w1,(p.s-s0)/(s1-s0))-side*p.u);
      }
      // Both banks of an inside miter share the junction elevation. Ease
      // back into the sampled plane in a wedge, leaving the outer bank,
      // centreline and longitudinal UVs untouched. Never bridge a drop.
      const slope=Math.abs(r.surfaceY[i+1]-r.surfaceY[i])/length;
      const feather=(k:number)=>k*grade/Math.max(.001,grade-slope*Math.hypot(1,k)-.001);
      const startCut=feather(left),endCut=feather(right);
      const emit=(part:Section[])=>{
        const base=positions.length/3;
        for(const {s,u} of part) {
          const y=Math.abs(s-left*u)<1e-7 ? 0 : Math.abs(length-s-right*u)<1e-7 ? length : s;
          vertex(s,u,s,y);
          // The clock follows the bend, not the projection on one of
          // its tangents. Both copies of the miter read the same phase.
          const begin=Math.max(0,left*u), finish=length-Math.max(0,right*u);
          if(finish>begin) run[run.length-1]=along+T.MathUtils.lerp(Math.max(0,-before*u/2),
            length-Math.max(0,-after*u/2),(s-begin)/(finish-begin));
          if(s1>s0) uv[uv.length-2]=u/T.MathUtils.lerp(left*side>0 ? first : start,
            right*side>0 ? last : end,(s-s0)/(s1-s0));
        }
        for(let k=2;k<part.length;k++) indices.push(base,base+k-1,base+k);
      };
      if(slope && (Math.max(0,startCut*side)+Math.max(0,endCut*side))*Math.max(start,end)<length) {
        for(const cut of [(p:Section)=>p.s-startCut*p.u,(p:Section)=>length-p.s-endCut*p.u]) {
          if(!poly.some(p=>cut(p)<-1e-7)) continue;
          emit(clip(poly,p=>-cut(p)));poly=clip(poly,cut);
        }
      }
      if(left*side>0 && right*side<=0 && poly.length) poly.unshift(poly.pop()!);
      emit(poly);
    }
    function fan(s:number,radius:number,angle:number,turn:number) {
      const base=positions.length/3;
      const steps=Math.max(2,Math.ceil(Math.abs(turn)*Math.sqrt(radius/.016)));
      vertex(s,0);
      for(let k=0;k<=steps;k++) {
        const theta=angle+turn*k/steps;
        vertex(s+radius*Math.cos(theta),radius*Math.sin(theta),s);
        if(s===length && after) {
          uv[uv.length-2]=-Math.sign(after);
          run[run.length-1]=along+length+radius*Math.abs(turn)*(k/steps-.5);
        }
        if(k) indices.push(base,base+k,base+k+1);
      }
    }
    // A squared waterfall replaces the fan, never covers it. Join the
    // reach's own diameter (possibly turning) to the full straight lip.
    // Keep the pool wide right back under the cliff, not up in the air at
    // the elevation of the feeding reach. Both surfaces remain horizontal.
    function cap(f:Fall|undefined,upper:boolean) {
      const s=upper?length:0, radius=upper?end:start;
      if(!f || !shelf(f)) return fan(s,radius,upper?-Math.PI/2:Math.PI/2,Math.PI);
      const {lip,dir,halfWidth}=f;
      // A pool that runs across the foot already covers the downstream
      // half of the curtain. Bridge only the upstream side of its diameter;
      // joining both banks back to the cliff would fold the cap over itself.
      if(!upper && Math.abs(t.x*dir.x+t.y*dir.z)<.25) {
        const side=(p:Section)=>(a.y-lip.z+p.s*t.y+p.u*t.x)*dir.x-(a.x-lip.x+p.s*t.x-p.u*t.y)*dir.z;
        const extent=halfWidth+Math.abs(side({s:0,u:0}))+radius;
        let cap=[{s:0,u:-radius},{s:0,u:radius},{s:-extent,u:radius},{s:-extent,u:-radius}];
        for(const sign of [-1,1]) cap=clip(cap,p=>halfWidth-sign*side(p));
        const base=positions.length/3;
        for(const p of cap) vertex(p.s,p.u,0);
        for(let k=2;k<cap.length;k++) indices.push(base,base+k-1,base+k);
        return;
      }
      const base=positions.length/3;
      const row=(distance:number)=>{
        for(const side of [-1,0,1]) {
          const u=side*halfWidth,x=lip.x+dir.x*distance-dir.z*u,z=lip.z+dir.z*distance+dir.x*u;
          positions.push(x,r.surfaceY[i+(upper?1:0)],z);
          uv.push(side,along+s);run.push(along+t.x*(x-a.x)+t.y*(z-a.y));
        }
      };
      for(const side of [-1,0,1]) vertex(s,side*radius);
      if(!upper) row(shelfDepth+.1); // pool extends slightly past the submerged toe
      row(0);
      // Use the interior diagonal even if the receiving reach turns away
      // sharply enough to make the bank quad concave.
      for(let k=base;k<positions.length/3-3;k+=3) for(const j of [k,k+1]) {
        const area=(a:number,b:number,c:number)=>
          (positions[3*b]-positions[3*a])*(positions[3*c+2]-positions[3*a+2])-
          (positions[3*c]-positions[3*a])*(positions[3*b+2]-positions[3*a+2]);
        if(area(j,j+1,j+3)*area(j+1,j+4,j+3)<0) indices.push(j,j+1,j+4,j,j+4,j+3);
        else indices.push(j,j+1,j+3,j+1,j+4,j+3);
      }
    }
    if(!i && !closed) cap(plunge,false);
    if(after) fan(length,end,-Math.sign(after)*Math.PI/2,after);
    if(join) {
      // The outer row copies the receiving water's height, not the height
      // at the centre of the stream. No step across a sloping main reach.
      const {bank,flare}=join;
      const point=({s,u,y}:Section & {y:number})=>{
        vertex(s,u);
        positions[positions.length-2]=y;
      };
      for(let k=0;k<bank.length;k++) {
        const base=positions.length/3;
        point(flare[k]);
        point(bank[k]);
        if(k>1) indices.push(base-2,base-1,base);
        if(k && k<bank.length-1) indices.push(base,base-1,base+1);
      }
      for(const strip of join.shoulders) {
        const base=positions.length/3;
        for(const p of strip) point(p);
        for(let k=base+2;k<positions.length/3;k+=2) indices.push(k-2,k-1,k,k,k-1,k+1);
      }
    } else if(i===tangents.length-1 && !closed) cap(outlet,true);
    along+=length;
  }
  // Final check on the quantised GPU vertices. Even a nearly collinear
  // joint at a large world offset must not become a vertical wedge.
  const position=new T.Float32BufferAttribute(positions,3);
  const a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3();
  // A very tight inner bank can be shorter than the run needed to
  // descend at 10°. Relax those triangles instead of punching holes. Weld
  // coincident seam copies in XYZ (separate UVs and separate falls stay so).
  const nodes=new Map<string,{y:number}>();
  const shared=Array.from({length:position.count},(_,i)=>{
    const key=`${position.getX(i)}:${position.getY(i)}:${position.getZ(i)}`;
    if(!nodes.has(key)) nodes.set(key,{y:position.getY(i)});
    return nodes.get(key)!;
  });
  for(let pass=0;pass<32;pass++) {
    let changed=false;
    for(let i=0;i<indices.length;i+=3) {
      const ia=indices[i],ib=indices[i+1],ic=indices[i+2];
      const A=shared[ia],B=shared[ib],C=shared[ic];
      a.fromBufferAttribute(position,ia).y=A.y;
      b.fromBufferAttribute(position,ib).y=B.y;
      c.fromBufferAttribute(position,ic).y=C.y;
      b.sub(a).cross(c.sub(a));
      const rise=Math.hypot(b.x,b.z),limit=Math.abs(b.y)*grade;
      if(!limit || rise<=limit) continue;
      const mean=(A.y+B.y+C.y)/3,scale=.995*limit/rise;
      for(const p of [A,B,C]) p.y=mean+(p.y-mean)*scale;
      changed=true;
    }
    if(!changed) break;
  }
  shared.forEach((p,i)=>position.setY(i,p.y));
  let count=0;
  for(let i=0;i<indices.length;i+=3) {
    a.fromBufferAttribute(position,indices[i]);
    b.fromBufferAttribute(position,indices[i+1]).sub(a);
    c.fromBufferAttribute(position,indices[i+2]).sub(a);
    b.cross(c);
    if(!(Math.abs(b.y)>0 && Math.hypot(b.x,b.z)<=Math.abs(b.y)*(grade+1e-6))) continue;
    indices[count++]=indices[i]; indices[count++]=indices[i+1]; indices[count++]=indices[i+2];
  }
  indices.length=count;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',position);
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setAttribute('run',new T.Float32BufferAttribute(run,1));
  geo.setIndex(indices);
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  // A vertical ray at an exact lip corner is tangent on a level reach.
  // Rounding radius² down must not cull that vertex before intersection.
  if(outlet && shelf(outlet)) geo.boundingSphere!.radius+=1e-6;
  return geo;
}
