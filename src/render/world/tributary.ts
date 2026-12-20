import * as T from 'three';
import type { Level, River } from '../../core/contract';
import { riverSample } from '../../core/physics';
import { feeds } from './falls';
import { riverGeometry } from './river';

// In the last segment's frame: s downstream from its start, u across.
type BankPoint = { s:number; u:number; y:number };
export type Inlet = { cut:number; bank:BankPoint[] };
export type Junction = { jet:T.Vector4; inlet?:Inlet };

/** Follow the actual tessellated edge, including the outside arc of a bend.
 * The centreline's ideal offset can be several cm away from the triangles.
 * Only join a simple transverse crossing, never a fall or a parallel run. */
function meet(stream:River, main:River): Junction | undefined {
  const a=stream.points.at(-2)!, b=stream.points.at(-1)!;
  const axis=new T.Vector2().subVectors(b,a), length=axis.length();
  axis.normalize();
  const radius=stream.widths.at(-1)!/2, span=radius+2.25;
  const geometry=riverGeometry(main);
  const {position:p,uv}=geometry.attributes;
  const index=geometry.index!, points=new Map<number,BankPoint>();
  function project(i:number) {
    const x=p.getX(i)-a.x,z=p.getZ(i)-a.y;
    return {s:x*axis.x+z*axis.y,u:z*axis.x-x*axis.y,y:p.getY(i)};
  }
  for(let i=0;i<index.count;i+=3) for(let k=0;k<3;k++) {
    const l=index.getX(i+k), r=index.getX(i+(k+1)%3);
    if(uv.getX(l)*uv.getX(r)<.8) continue; // omit centreline and radial fan edges
    const from=project(l), to=project(r);
    if(Math.min(from.s,to.s)<0 || Math.max(from.s,to.s)>=length ||
       Math.min(from.u,to.u)>span || Math.max(from.u,to.u)<-span) continue;
    points.set(from.u,from); points.set(to.u,to);
  }
  geometry.dispose();
  const edge=[...points.values()].sort((l,r)=>l.u-r.u);
  if(!edge.length || edge[0].u> -span || edge.at(-1)!.u<span) return;
  function sample(u:number) {
    const j=edge.findIndex(e=>e.u>=u), right=edge[j];
    if(right.u===u) return right;
    const left=edge[j-1], f=(u-left.u)/(right.u-left.u);
    return {u,s:T.MathUtils.lerp(left.s,right.s,f),y:T.MathUtils.lerp(left.y,right.y,f)};
  }
  const centre=sample(0), cut=centre.s-2.75;
  if(cut<.25 || Math.abs(centre.y-stream.surfaceY.at(-1)!)>.08) return;
  // The new lip has one station at each bank vertex and extra samples for
  // the rounded shoulders. No fan or flat disk lies on the main current.
  const stations=new Set([0,...edge.filter(e=>Math.abs(e.u)<span).map(e=>e.u)]);
  for(const sign of [-1,1]) for(let i=0;i<=8;i++) stations.add(sign*(radius+2.25*(i/8)**2));
  const bank=[...stations].sort((l,r)=>l-r).map(sample);
  if(bank.some((p,i)=>p.s<=cut || (i && Math.abs(p.s-bank[i-1].s)>p.u-bank[i-1].u))) return;
  const jet=new T.Vector4(a.x+centre.s*axis.x,a.y+centre.s*axis.y,axis.x,axis.y);
  return {jet,inlet:{cut,bank}};
}

export function tributaries(level:Level) {
  const joins=new Map<River,Junction>();
  if(!level.solids.some(s=>s.leg===3)) return joins;
  for(const r of level.rivers) {
    if(!r.flow || r.points.length<2 || level.falls?.some(f=>feeds(r,f))) continue;
    const end=r.points.at(-1)!;
    for(const main of level.rivers) {
      if(!main.flow || main===r || joins.has(main)) continue;
      const h=riverSample(main,end.x,end.y);
      if(!h || h.dist>=h.halfWidth || h.halfWidth<=r.widths.at(-1)! || Math.abs(h.surfaceY-r.surfaceY.at(-1)!)>.01) continue;
      const join=meet(r,main);
      if(!join) continue;
      joins.set(r,join); joins.set(main,{jet:join.jet});
      break;
    }
  }
  return joins;
}

// Both reaches use this one world-space brush. Curl the tributary into the
// downstream current; broken white tips, not a stationary line across it.
export const tributaryWash=`
  #ifdef TRIBUTARY
    uniform vec4 jet;
    vec3 blendJet(vec3 col, vec2 d, inout float strength) {
      vec2 q=vec2(dot(d,jet.zw),dot(d,vec2(-jet.w,jet.z)));
      float w=1.-smoothstep(1.,1.65,length(q/vec2(2.4,4.3)));
      strength=w;
      if(w<=0.) return col;
      float s=q.x-time*1.16;
      float u=q.y+sign(jet.z)*(.12*max(q.x,0.)*max(q.x,0.))+.12*sin(1.8*s+.9*q.y);
      vec3 load=texture2D(field,vec2(s*.087,u*.26)).rgb;
      vec3 tip=texture2D(field,vec2(s*.19,u*.7)+.055*load.r).rgb;
      float tooth=load.r-.5+.26*(tip.g-.5);
      vec3 wash=mix(vec3(.32,.51,.61),vec3(.64,.78,.82),smoothstep(-.26,.15,tooth+.04));
      float arc=length(vec2(q.x*.73+.12,u))+.19*tooth;
      float curl=sin(arc*11.-time*2.4+1.7*u+load.r);
      float breaks=smoothstep(.46,.85,tip.g+.31*load.b);
      float foam=smoothstep(.73,.99,curl)*breaks*(1.-smoothstep(.65,2.3,arc));
      wash*=1.-.24*smoothstep(.74,1.,-curl)*smoothstep(.34,.87,load.g)*(1.-smoothstep(1.,2.55,arc));
      wash+=vec3(.5,.52,.48)*foam;
      return mix(col,wash,w);
    }
  #endif`;
