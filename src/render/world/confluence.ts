import * as T from 'three';
import type { Fall, River } from '../../core/contract';
import { feeds } from './falls';
import type { Heightfield } from '../../core/terrain';
import { riverSample } from '../../core/physics';
import { Rng } from '../../core/math';
import type { WalkingPaths } from './paths';
import { Strokes } from './trees';
import { BANDIT_MOAT_STRIPS } from '../../world/banditMoatWater';

/** THE MOAT'S SOUTHERN MOUTH, the one bay where still water opens like a fan into a river that bends past it: baked over its own box, R = how far the
 *  river's blue has reached up the arm (0 … 1 over 12 m), G = the way the water goes there, from the arm's into the bend's (-180° … 0°). */
const FAN={x0:2,x1:42,z0:-188,z1:-148};
const FAN_STEPS=6;
export function moatStrip(pond:River, side:keyof typeof BANDIT_MOAT_STRIPS) {
  const strip=BANDIT_MOAT_STRIPS[side];
  return pond.points.length===strip.length && strip.every(([x,z],i)=>pond.points[i].x===x && pond.points[i].y===z);
}
export function fanMap(river:River) {
  const n=160,data=new Uint8Array(n*n*2),way:number[][]=[];
  for(let k=1;k<river.points.length;k++) {
    const a=river.points[k-1],b=river.points[k],dx=b.x-a.x,dz=b.y-a.y,len=Math.hypot(dx,dz),steps=Math.ceil(len);
    for(let i=0;i<steps;i++) {
      const t=(i+.5)/steps,x=a.x+t*dx,z=a.y+t*dz;
      if(x<FAN.x0-25 || x>FAN.x1+25 || z<FAN.z0-25 || z>FAN.z1+25) continue; // (its share there is under 2e-7)
      way.push([x,z,dx/steps,dz/steps,.5*T.MathUtils.lerp(river.widths[k-1],river.widths[k],t)]);
    }
  }
  const away=new Float64Array(way.length);
  for(let j=0;j<n;j++) for(let i=0;i<n;i++) {
    const x=FAN.x0+(i+.5)/n*(FAN.x1-FAN.x0),z=FAN.z0+(j+.5)/n*(FAN.z1-FAN.z0);
    let into=-99,vx=0,vz=0;
    for(let k=0;k<way.length;k++) {
      const u=x-way[k][0],v=z-way[k][1],d=away[k]=Math.sqrt(u*u+v*v);
      into=Math.max(into,way[k][4]-d);
    }
    // Out here the arm's own heading has the whole say: no bend to weigh.
    const turn=T.MathUtils.smoothstep(into,-9,2.5);
    if(turn>0) for(let k=0;k<way.length;k++) {
      const d=away[k],near=Math.exp(-d*d/40);
      vx+=near*way[k][2]; vz+=near*way[k][3];
    }
    const bend=vx||vz ? Math.atan2(vz,vx)*Math.sign(river.flow||1) : 0;
    const angle=T.MathUtils.lerp(-.14,bend,turn),at=2*(j*n+i);
    data[at]=255*T.MathUtils.smoothstep(into,-12,-.4);
    data[at+1]=255*T.MathUtils.clamp(angle/Math.PI+1,0,1);
  }
  const map=new T.DataTexture(data,n,n,T.RGFormat); // (the shader reads .rg only)
  map.magFilter=map.minFilter=T.LinearFilter; map.needsUpdate=true;
  return {fanMap:{value:map},fanUV:{value:new T.Vector4(FAN.x0,FAN.z0,1/(FAN.x1-FAN.x0),1/(FAN.z1-FAN.z0))}};
}

// Distances in metres into each footprint, not distance to either centre.
// In particular the island has a shoreline, the line across the mouth does not.
// Bake once; both materials read the identical texel whatever wins depth.
export function confluence(pond:River,rivers:readonly River[],terrain:Heightfield,falls:readonly Fall[]=[]) {
  const y=pond.surfaceY[0];
  const streams=rivers.filter(r=>r.flow!==0 && r.points.some((p,i)=>{
    if(Math.abs(r.surfaceY[i]-y)>.5) return false;
    const s=riverSample(pond,p.x,p.y);
    return s && s.dist<s.halfWidth+r.widths[i]*.5;
  }));
  if(!streams.length) return;
  const bounds=new T.Box2().setFromPoints(pond.points).expandByScalar(Math.max(...pond.widths)*.5+9);
  const n=256, dx=(bounds.max.x-bounds.min.x)/n, dz=(bounds.max.y-bounds.min.y)/n;
  const data=new Uint8ClampedArray(n*n*4);
  function stamp(r:River,channel:number) {
    for(let k=1;k<r.points.length;k++) {
      const a=r.points[k-1],b=r.points[k],vx=b.x-a.x,vz=b.y-a.y, len=vx*vx+vz*vz;
      if(!len || Math.min(r.surfaceY[k],r.surfaceY[k-1])>y+1 || Math.max(r.surfaceY[k],r.surfaceY[k-1])<y-1) continue;
      const pad=Math.max(r.widths[k],r.widths[k-1])*.5+8;
      const left=Math.max(0,Math.floor((Math.min(a.x,b.x)-pad-bounds.min.x)/dx));
      const bottom=Math.max(0,Math.floor((Math.min(a.y,b.y)-pad-bounds.min.y)/dz));
      const right=Math.min(n,Math.ceil((Math.max(a.x,b.x)+pad-bounds.min.x)/dx));
      const top=Math.min(n,Math.ceil((Math.max(a.y,b.y)+pad-bounds.min.y)/dz));
      for(let j=bottom;j<top;j++) for(let i=left;i<right;i++) {
        const x=bounds.min.x+(i+.5)*dx-a.x,z=bounds.min.y+(j+.5)*dz-a.y;
        const t=T.MathUtils.clamp((x*vx+z*vz)/len,0,1);
        const wet=.5*T.MathUtils.lerp(r.widths[k-1],r.widths[k],t)-Math.sqrt((x-t*vx)**2+(z-t*vz)**2);
        const index=4*(j*n+i)+channel;
        data[index]=Math.max(data[index],128+16*wet);
      }
    }
  }
  stamp(pond,0);
  for(const r of streams) stamp(r,1);
  for(let j=0;j<n;j++) for(let i=0;i<n;i++) {
    const h=terrain.height(bounds.min.x+(i+.5)*dx,bounds.min.y+(j+.5)*dz);
    data[4*(j*n+i)+2]=128+(y-h)*48;
  }
  const map=new T.DataTexture(new Uint8Array(data.buffer),n,n);
  map.magFilter=map.minFilter=T.LinearFilter; map.needsUpdate=true;
  const a=streams[0].points;
  let k=1;
  for(let i=2;i<a.length;i++) if(Math.abs(streams[0].surfaceY[i]-y)<Math.abs(streams[0].surfaceY[k]-y)) k=i;
  const dir=new T.Vector2().subVectors(a[k],a[k-1]).normalize().multiplyScalar(Math.sign(streams[0].flow));
  const spill=falls.find(f=>Math.abs(f.lip.y-y)<.5 && streams.some(r=>feeds(r,f)));
  const outlet=spill ? new T.Vector4(spill.lip.x,spill.lip.z,spill.dir.x,spill.dir.z) : new T.Vector4(0,0,0,0);
  // The ends of the round cap sit a full radius upstream of the centre
  // jet. Cover the complete turn, not a disc around just the central lip.
  const approach=spill && streams.find(r=>feeds(r,spill));
  const end=approach?.points.at(-1);
  const roll=spill && end ? new T.Vector2(Math.hypot(end.x-spill.lip.x,end.y-spill.lip.z)+.3,spill.halfWidth+.3) : new T.Vector2();
  const wetUV=new T.Vector4(bounds.min.x,bounds.min.y,1/(dx*n),1/(dz*n));
  const fan=moatStrip(pond,'ring');
  return {streams,y,spill,fan,uniforms:{outlet:{value:outlet},roll:{value:roll},wetMap:{value:map},wetUV:{value:wetUV},drift:{value:dir},...(fan?fanMap(streams[0]):undefined)}};
}

/** Broken sprays on the actual waterline. Reject dry shelves, deep water,
 * paths, and the inside seam where the two wet footprints overlap. */
export function reedBeds({uniforms,y}:NonNullable<ReturnType<typeof confluence>>,terrain:Heightfield,paths:WalkingPaths) {
  const {image}=uniforms.wetMap.value, data=image.data!, n=image.width, box=uniforms.wetUV.value;
  const r=new Rng(893), beds=[];
  for(let i=0;i<n*n;i++) {
    const edge=Math.max(data[4*i],data[4*i+1]);
    if(edge<120 || edge>156 || Math.abs(data[4*i+2]-128)>13 || !r.chance(.047)) continue;
    const x=box.x+(i%n+.5)/(n*box.z), z=box.y+(Math.floor(i/n)+.5)/(n*box.w);
    if(paths.overlaps(x,z,1.5)||terrain.normal(x,z).y<.84) continue;
    const blades=new Strokes(false,r), chips=[];
    for(let j=0;j<6;j++) {
      const u=x+r.range(-.72,.72),v=z+r.range(-.6,.6),h=terrain.height(u,v);
      if(Math.abs(h-y)>.32 || terrain.normal(u,v).y<.81) continue;
      const root=new T.Vector3(u,h-.04,v),height=r.range(.27,.72);
      if(j%2) chips.push({x:u,z:v,size:r.range(.16,.54)});
      for(let k=0;k<8;k++) {
        const a=r.range(0,6.28), spread=r.range(.11,.49);
        const tip=new T.Vector3(u+spread*Math.cos(a),y+height*(1.3-spread),v+spread*Math.sin(a));
        blades.blade(root,tip,a,r.range(.022,.061),'#445538');
      }
    }
    if(chips.length) beds.push({x,y,z,chips,blades:blades.finish()});
  }
  return beds;
}

export type Mouth=NonNullable<ReturnType<typeof confluence>>;

export function riverMouths(r:River,ponds:readonly {mouth?:Mouth}[]) {
  // Tie-break equal sampled depths by footprint, never by record order.
  return ponds.flatMap(({mouth})=>mouth?.streams.includes(r)?[mouth]:[]).sort((a,b)=>{
    const u=a.uniforms.wetUV.value,v=b.uniforms.wetUV.value;
    return u.x-v.x || u.y-v.y || u.z-v.z || u.w-v.w || a.y-b.y;
  });
}

// Reuse each pond's texture and transform. The padded map rectangles can
// overlap, so pick the deepest pond footprint before applying the wash once.
// Constant sampler indices are required by WebGL. Keep the original single
// map shader for ponds and the common zero/one-mouth rivers.
export function riverWash(mouths:readonly Mouth[]) {
  const fan=mouths.findIndex(m=>m.fan);
  if(mouths.length<=1) return {uniforms:mouths[0]?.uniforms,shader:fan<0?mouthWash:fanWash};
  const uniforms:Record<string,T.IUniform>={};
  for(const key of ['wetMap','wetUV','outlet','drift','roll'] as const)
    uniforms[key.startsWith('wet')?key:key+'s']={value:mouths.map(m=>m.uniforms[key].value)};
  if(fan>=0) Object.assign(uniforms,{fanMap:mouths[fan].uniforms.fanMap,fanUV:mouths[fan].uniforms.fanUV});
  return {uniforms,shader:mouthShader(mouths.length,fan)};
}

function mouthShader(n:number,fan=-1) {
  const sample=n===1 ? `
      vec2 uv=(pos-wetUV.xy)*wetUV.zw;
      if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))) return color;
      vec3 wet=(texture2D(wetMap,uv).rgb*255.-128.)/16.;` : `
      vec3 wet=vec3(-9.);
      int best=0;
      ${Array.from({length:n},(_,i)=>`{
        vec2 uv=(pos-wetUV[${i}].xy)*wetUV[${i}].zw;
        if(all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.)))) {
          vec3 candidate=(texture2D(wetMap[${i}],uv).rgb*255.-128.)/16.;
          if(candidate.r>wet.r){ wet=candidate; best=${i}; }
        }
      }`).join('\n')}
      if(wet.r< -8.) return color;
      vec4 outlet=outlets[best];
      vec2 drift=drifts[best],roll=rolls[best];`;
  // Two brushes at fixed angles, never one that rotates: far from the origin a
  // turning frame shears the strokes. The even brush changes its angle only
  // where the odd one covers it, and the other way round.
  const strokes=fan<0 ? `
      vec2 q=vec2(dot(pos,drift)-time*1.28,dot(pos,vec2(-drift.y,drift.x)));
      q.y+=.29*sin(q.x*.5+q.y*.38)+.11*sin(q.y*1.1-q.x*.89);
      vec3 load=texture2D(field,q*vec2(.051,.18)).rgb;
      vec3 tip=texture2D(field,q*vec2(.082,.63)+.049*load.r).rgb;` : `
      vec2 bay=(pos-fanUV.xy)*fanUV.zw;
      bool fan=${n===1?'':`best==${fan} && `}all(greaterThan(bay,vec2(0.))) && all(lessThan(bay,vec2(1.)));
      vec2 way=texture2D(fanMap,bay).rg;
      float turn=way.g*${FAN_STEPS}.;
      float odd=2.*floor(turn*.5)+1.;
      vec3 load,tip,load1,tip1;
      brush(pos,fan ? heading(2.*floor((turn+1.)*.5)) : drift,load,tip);
      brush(pos,heading(odd),load1,tip1);
      float over=fan ? smoothstep(.2,.8,1.-abs(turn-odd)) : 0.;
      load=mix(load,load1,over); tip=mix(tip,tip1,over);`;
  return `
  #ifdef MOUTH
    ${n===1 ? `uniform sampler2D wetMap;
    uniform vec4 wetUV,outlet;
    uniform vec2 drift,roll;` : `uniform sampler2D wetMap[${n}];
    uniform vec4 wetUV[${n}],outlets[${n}];
    uniform vec2 drifts[${n}],rolls[${n}];`}
${fan<0?'':`
    uniform sampler2D fanMap;
    uniform vec4 fanUV;
    vec2 heading(float k){ float a=(k/${FAN_STEPS}.-1.)*3.14159265; return vec2(cos(a),sin(a)); }
    void brush(vec2 pos,vec2 along,out vec3 load,out vec3 tip){
      vec2 q=vec2(dot(pos,along)-time*1.28,dot(pos,vec2(-along.y,along.x)));
      q.y+=.29*sin(q.x*.5+q.y*.38)+.11*sin(q.y*1.1-q.x*.89);
      load=texture2D(field,q*vec2(.051,.18)).rgb;
      tip=texture2D(field,q*vec2(.082,.63)+.049*load.r).rgb;
    }`}
    vec3 confluence(vec3 color,vec2 pos,bool still,inout float nib){
      ${sample}
      ${strokes.trimStart()}
      float comb=load.r-.5+.52*(tip.g-.5);
      // Carry split blue bristles a few metres into the quiet reflection.
      float reach=still?wet.g:wet.r;
      float w=smoothstep(-5.8,-.22,reach+min(.0,reach+.22)*comb*1.15);${fan<0?'':`
      // The baked reach is already smooth. A second smoothstep used to
      // pinch the green/blue transition back into a short hard stripe.
      // Carry the world-space brush through the narrowing bend rather
      // than changing back to strip UVs halfway round its inside corner.
      if(fan) {
        vec2 fade=smoothstep(vec2(.04,.08),vec2(.2,.25),min(bay,1.-bay));
        w=still ? way.r+way.r*(1.-way.r)*comb*1.3 : max(w,fade.x*fade.y);
      }`}
      vec3 blue=mix(vec3(.123,.255,.335),vec3(.6,.74,.785),smoothstep(-.29,.31,comb+.024));
      blue+=vec3(.48,.5,.46)*smoothstep(.53,.94,tip.b+.38*load.b);
      float calm=smoothstep(-.57,4.4,wet.r+.84*comb);
      blue=mix(blue,vec3(.46,.59,.61)+.09*(load.g-.5),calm*.71);
      color=mix(color,blue,w);
      float bank=min(max(wet.r,wet.g),wet.b)+.58*comb;
      float dry=1.-smoothstep(.05,1.23,bank);
      vec3 original=color;
      color*=1.-.43*dry;
      color+=vec3(.55,.61,.56)*(1.-smoothstep(.015,.13,abs(bank-.37)))*smoothstep(.2,.68,tip.g);
      color=mix(original,color,smoothstep(-7.5,-4.,wet.r));
      vec2 d=pos-outlet.xy;
      float across=abs(dot(d,vec2(-outlet.w,outlet.z)));
      float border=min(dot(d,outlet.zw)+roll.x,roll.y-across);
      float head=smoothstep(-3.7,0.,border+min(border,0.)*.86*comb);
      head*=dot(outlet.zw,outlet.zw);
      // Only the falling sheet needs a feathered edge. Fractional pressure
      // on open water would classify the entire junction as land in post.
      nib=1.-.96*head;
      return mix(color,crestWash(pos,outlet,time,field),head);
    }
  #endif
`;
}
export const mouthWash=mouthShader(1);
export const fanWash=mouthShader(1,0);
