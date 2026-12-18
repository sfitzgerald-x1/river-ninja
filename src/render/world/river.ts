import * as T from 'three';
import type { River } from '../../core/contract';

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
export function riverGeometry(r: River) {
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
    function vertex(s:number,u:number,projected=s) {
      const f=projected/length;
      positions.push(a.x+s*t.x-u*t.y,T.MathUtils.lerp(r.surfaceY[i],r.surfaceY[i+1],f),a.y+s*t.y+u*t.x);
      uv.push(u/Math.max(1e-6,T.MathUtils.lerp(start,end,f)),along+projected);
      // Keep the physics UV clamped, but let the wash continue through
      // each semicircle rather than stretching one scanline over 5 m.
      run.push(along+s);
    }
    for(const side of [-1,1]) {
      let poly=[{s:0,u:0},{s:0,u:side*start},{s:length,u:side*end},{s:length,u:0}];
      poly=clip(poly,p=>p.s-Math.tan(before/2)*p.u);
      poly=clip(poly,p=>length-p.s-Math.tan(after/2)*p.u);
      const base=positions.length/3;
      for(const p of poly) vertex(p.s,p.u);
      for(let k=2;k<poly.length;k++) indices.push(base,base+k-1,base+k);
    }
    function fan(s:number,radius:number,angle:number,turn:number) {
      const base=positions.length/3;
      const steps=Math.max(2,Math.ceil(Math.abs(turn)*Math.sqrt(radius/.016)));
      vertex(s,0);
      for(let k=0;k<=steps;k++) {
        const theta=angle+turn*k/steps;
        vertex(s+radius*Math.cos(theta),radius*Math.sin(theta),s);
        if(k) indices.push(base,base+k,base+k+1);
      }
    }
    if(!i && !closed) fan(0,start,Math.PI/2,Math.PI);
    if(after) fan(length,end,-Math.sign(after)*Math.PI/2,after);
    if(i===tangents.length-1 && !closed) fan(length,end,-Math.PI/2,Math.PI);
    along+=length;
  }
  // Final check on the quantised GPU vertices. Even a nearly collinear
  // joint at a large world offset must not become a vertical wedge.
  const position=new T.Float32BufferAttribute(positions,3);
  const a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3();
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
  return geo;
}
