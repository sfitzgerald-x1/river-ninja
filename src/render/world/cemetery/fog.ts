import * as T from 'three';
import type { CharacterView, GameEvents, Level } from '../../../core/contract';
import type { EventBus } from '../../../core/events';
import { Rng, type Vec3 } from '../../../core/math';
import type { Heightfield } from '../../../core/terrain';

// The last stair descends at z=478. The cemetery ends at 522; keep the
// pass behind the shrine, and survey views from above, completely clear.
export function shrineWeight({x,y,z}:Vec3) {
  const step=T.MathUtils.smoothstep;
  return step(z,454,481)*(1-step(z,521,544))*step(x,-35,-13)*(1-step(x,62,81))
    *step(y,41,50)*(1-step(y,58,72));
}

// Pools in the low ground between the memorials, at the stair foot and in
// the lee of the court walls. Leave breaks across the path and the dais.
function banks(terrain:Heightfield, court:Level['forts'][number]) {
  const rng=new Rng(3943), anchors:number[]=[], shapes:number[]=[];
  function pool(x:number,z:number,width:number,height:number,density:number) {
    const y=terrain.height(x,z);
    if(y>55 || y<50) return;
    anchors.push(x,y,z);
    shapes.push(width,height,rng.range(0,6.28),density);
  }
  for(const [x,z] of [
    [-7,489],[2,488],[13,487],[21,484],[26,489],[20,496],[13,493],[4,495],
    [-5,499],[1,504],[10,502],[17,508],[26,504],[21,515],[6,513],[-5,516],
    [1,519],[13,519],[25,519],[32,486],[49,486],
  ]) {
    pool(x,z,rng.range(4.4,6.8),rng.range(1.3,1.63),.98);
    pool(x+rng.range(-3,3),z+2.1,rng.range(4,7.2),rng.range(.56,1.04),.78);
  }
  const firstCourt=anchors.length/3;
  const {min,max}=court.bounds;
  for(const x of [min.x+3,max.x-3]) for(let z=min.z+4;z<max.z;z+=6.3)
    pool(x+rng.range(-1,1),z,5.1,rng.range(1.25,1.62),.96);
  for(const [x,z] of [[8,8],[15,11],[22,6],[10,16],[23,16],[17,22],[8,25],[13,29],[22,28]]) {
    pool(min.x+x,min.z+z,5.6,rng.range(1.25,1.62),.94);
    pool(min.x+x-1.7,min.z+z-1.3,4.7,rng.range(.58,.88),.76);
  }
  const g=new T.PlaneGeometry(2,2,16,5), layers=new T.InstancedBufferGeometry();
  layers.setIndex(g.index);
  layers.setAttribute('position',g.attributes.position);
  layers.instanceCount=anchors.length/3;
  layers.setAttribute('anchor',new T.InstancedBufferAttribute(new Float32Array(anchors),3));
  layers.setAttribute('shape',new T.InstancedBufferAttribute(new Float32Array(shapes),4));
  return {layers,firstCourt};
}

const slots=48;
export function shrineFog(level:Level, terrain:Heightfield, field:T.Texture, events?:EventBus<GameEvents>) {
  const boss=level.spawns.enemies.find(e=>e.boss==='hollowRonin');
  const court=boss && level.forts.find(f=>f.bossSpawnId===boss.id);
  if(!court || !level.solids.some(s=>s.tag==='haka' && s.leg===3)) return;
  // Keep a soft break in the wash around low cover and every stair tread.
  // Use the actual court footprints, including the plinth that extends past
  // the inset fighting area. These static edges never consume tell slots.
  const ledges:T.Vector4[]=[];
  for(const {box:{min,max}} of level.solids) {
    if(min.x<court.bounds.min.x || max.x>court.bounds.max.x ||
       min.z<court.bounds.min.z || max.z>court.bounds.max.z) continue;
    const rise=max.y-boss.pos.y;
    if(rise>.1 && rise<=1.8)
      ledges.push(new T.Vector4((min.x+max.x)/2,(min.z+max.z)/2,(max.x-min.x)/2,(max.z-min.z)/2));
  }
  const guards=Array.from({length:slots},()=>new T.Vector4());
  // Pale marks still draw at full strength after the fog, but their paper
  // can disappear against pale mist. Keep the original paving beneath them
  // through their fade-out. No allocations on the frame path.
  const marks=Array.from({length:slots},()=>({
    x:0,y:0,z:0,r:0,end:-Infinity,owner:0,portal:false,id:undefined as number|undefined,
    drop:'none' as 'none'|'pending'|'fading',naturalEnd:Infinity,
  }));
  let clock=0, overflow=-Infinity;
  const returnTime=.6, point=new T.Vector3();
  // WispTells drops cancelled marks over 250 ms, capped by their normal 140 ms tail.
  const wispDrop=.25, wispOut=.14;
  function reset() {
    for(const m of marks) {m.end=-Infinity; m.drop='none';}
    overflow=-Infinity;
  }
  function reserve(p:Vec3,r:number,end:number,owner:number,portal:boolean,id?:number,naturalEnd=Infinity) {
    end+=returnTime;
    for(const m of marks) if(m.end<=clock) {
      m.x=p.x; m.y=p.y; m.z=p.z; m.r=r; m.end=end;
      m.owner=owner; m.portal=portal; m.id=id; m.naturalEnd=naturalEnd;
      m.drop='none';
      return;
    }
    overflow=Math.max(overflow,end);
  }
  const off=events && [
    events.on('groundTell',e=>{
      if(e.kind!=='wispRise' && e.kind!=='wispStrike' && e.kind!=='cutWedge') return;
      const end=(e.startTime??clock)+e.duration+.3;
      if(e.kind==='cutWedge') {
        reserve(e.a,(e.radius??1.5)+.25,end,e.ownerId,true,e.portalId??0);
        return;
      }
      const naturalEnd=e.startTime===undefined ? Infinity : e.startTime+Math.max(.1,e.duration)+wispOut;
      reserve(e.b??e.a,(e.radius??1.5)+.25,end,e.ownerId,false,e.tellId,naturalEnd);
      if(e.kind==='wispStrike' && e.b) {
        const a=e.a,b=e.b, steps=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/1.5);
        const r=Math.hypot(.75,e.halfWidth??.35)+.2;
        for(let i=0;i<steps;i++) reserve(point.lerpVectors(a,b,i/steps),r,end,e.ownerId,false,e.tellId,naturalEnd);
      }
    }),
    events.on('groundTellCancel',e=>{
      for(const m of marks) if(!m.portal && m.owner===e.ownerId && m.id===e.tellId && m.drop==='none' && m.end>clock)
        m.drop='pending';
    }),
    events.on('teleport',e=>{
      if(shrineWeight(e.to)>0) reserve(e.to,1.45,clock+e.duration+.4,e.actorId,true,e.portalId??0);
    }),
    events.on('teleportCancelled',e=>{
      // CutMarks clears the destination and wedge immediately, including a feint's fake.
      for(const m of marks) if(m.portal && m.owner===e.actorId && m.id===(e.portalId??0)) m.end=-Infinity;
    }),
    events.on('playerRespawn',reset), events.on('runStart',reset), events.on('runEnd',reset),
  ];
  const {layers,firstCourt}=banks(terrain,court);
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    // Attenuate stored outline pressure along with the stone; don't ink
    // a hard contour on top of a translucent bank.
    blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,
    uniforms:{field:{value:field},time:{value:0},weight:{value:0},guards:{value:guards},count:{value:0},
      ledges:{value:ledges},edgeWeight:{value:0}},
    defines:{LEDGES:ledges.length,FIRST_COURT:firstCourt},
    vertexShader:`
      attribute vec3 anchor;
      attribute vec4 shape;
      uniform float time,weight;
      uniform vec4 guards[${slots}];
      #if LEDGES > 0
        uniform vec4 ledges[LEDGES];
        uniform float edgeWeight;
      #endif
      uniform int count;
      varying vec4 wash;
      void main(){
        vec2 p=position.xy;
        float phase=shape.z, motion=phase+.16*time;
        vec3 centre=anchor+vec3(1.35,0.,.53)*sin(motion);
        vec3 ray=centre-cameraPosition;
        float range=length(ray.xz);
        float fade=smoothstep(2.6,6.3,range)*(1.-smoothstep(39.,55.,range));
        if(fade<=0.) {gl_Position=vec4(2.,2.,2.,1.);return;}
        // Show more of the pool's footprint looking down the steps. The
        // trailing lip skims the paving instead of cutting a vertical seam.
        vec2 forward=ray.xz/range;
        ray.xz+=vec2(-forward.y,forward.x)*shape.x*p.x;
        ray.xz+=forward*p.y*shape.x*clamp(-ray.y/range,.14,.55);
        ray.y+=.5*shape.y*(1.+p.y)*(1.+.1*sin(1.3*motion+p.x*4.));
        // Reserve only lines to bodies and marks, not the banks behind
        // them. Expand by the projected grid pitch for close foreground fog.
        vec3 dir=normalize(ray);
        float clear=1., depth=length(ray);
        for(int i=0;i<count;i++) {
          vec4 g=guards[i];
          float along=dot(g.xyz,dir);
          if(along<=0.) continue;
          float miss=length(g.xyz-dir*along);
          float front=smoothstep(.3,2.,depth-along);
          float margin=g.w+.105*shape.x*along/max(.2,depth);
          clear=min(clear,max(front,smoothstep(margin,margin+1.2,miss)));
        }
        #if LEDGES > 0
          if(gl_InstanceID>=FIRST_COURT && edgeWeight>0.) {
            // Bias toward the surface behind the mist. Only feather the rim:
            // keep pigment across a broad deck and between platforms.
            vec2 foot=cameraPosition.xz+ray.xz+.9*forward;
            float gap=2.;
            for(int i=0;i<LEDGES;i++) {
              vec4 box=ledges[i];
              vec2 d=abs(foot-box.xy)-box.zw;
              gap=min(gap,abs(max(d.x,d.y)));
            }
            clear*=mix(1.,.17,edgeWeight*(1.-smoothstep(.48,1.65,gap)));
          }
        #endif
        wash=vec4(p,phase,weight*fade*shape.w*clear);
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*ray,1.);
      }`,
    fragmentShader:`
      varying vec4 wash;
      uniform sampler2D field;
      uniform float time;
      void main(){
        // As in the sky wash, warp the tide line with pooled pigment,
        // split bristles and fine fibres. Leave paper showing at the foot.
        vec2 p=wash.xy;
        vec2 n=p*vec2(.54,.23)+wash.z;
        float flow=.006*time;
        float bleed=texture2D(field,n+vec2(flow,0.)).r-.5;
        float fiber=texture2D(field,3.6*n-vec2(0.,flow)).r-.5;
        float split=texture2D(field,n*vec2(1.6,11.)+flow).r-.5;
        float grain=bleed+.59*fiber+.29*split;
        float crown=.16*sin(9.*p.x+wash.z+flow*9.)+.11*sin(18.*p.x+wash.z*3.);
        vec2 q=p+vec2(.17*grain,crown-.68*grain);
        float mass=.65-dot(q,q)+1.08*grain;
        float rim=1.-smoothstep(.02,.21,abs(mass));
        float ink=.89*smoothstep(-.36,.5,mass)+.17*rim;
        float paper=smoothstep(-.13,.76,mass-.78*p.y+1.42*split);
        float edge=1.-smoothstep(.55,1.,max(abs(p.x),abs(p.y)));
        vec3 colour=mix(vec3(.064,.115,.192),vec3(.77,.91,.94),.19+.76*paper-.18*rim);
        gl_FragColor=vec4(colour,ink*edge*wash.w);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(layers,material);
  mesh.name='Sunken shrine mist'; mesh.frustumCulled=false; mesh.visible=false;
  // Ahead of additive lantern halos (0), wards (2), ground marks, portal
  // washes and tells (5–8). HUD and screen cues follow the ink composite.
  mesh.renderOrder=-3;
  return {mesh,off(){off?.forEach(stop=>stop());},update(eye:Vec3,time:number,actors?:readonly Pick<CharacterView,'pos'|'hp'>[]) {
    const u=material.uniforms;
    if(time<clock) reset();
    clock=time;
    // The bus has no step timestamp. Start at the first render after cancellation
    // (even off camera), never the previous render: err late by at most one frame.
    for(const m of marks) if(m.drop==='pending') {
      m.drop='fading';
      m.end=Math.min(time+wispDrop,m.naturalEnd);
    }
    u.weight.value=shrineWeight(eye);
    u.time.value=time;
    mesh.visible=u.weight.value>0 && time>overflow;
    if(!mesh.visible) return;
    // Court banks can spill through the broken west wall into the cemetery.
    // Do not disturb the dense approach until the camera nears the court.
    const {min,max}=court.bounds;
    const outside=Math.max(min.x-eye.x,eye.x-max.x,min.z-eye.z,eye.z-max.z);
    u.edgeWeight.value=1-T.MathUtils.smoothstep(outside,2,8);
    let n=0;
    if(actors) for(const a of actors) {
      if(a.hp<=0) continue;
      const x=a.pos.x-eye.x, y=a.pos.y+1-eye.y, z=a.pos.z-eye.z;
      if(x*x+y*y+z*z>60*60) continue;
      // If a future wave exceeds capacity, lose fog rather than a tell.
      if(n===slots) {mesh.visible=false;return;}
      guards[n++].set(x,y,z,1.25);
    }
    for(const m of marks) if(m.end>time) {
      if(n===slots) {mesh.visible=false;return;}
      // Only completed casts get a soft return. A cancelled warning needs its
      // full footprint until the last visible frame, then no cutout at all.
      const r=m.drop==='fading' ? m.r : T.MathUtils.lerp(-10,m.r,T.MathUtils.smootherstep(m.end-time,0,returnTime));
      guards[n++].set(m.x-eye.x,m.y-eye.y,m.z-eye.z,r);
    }
    u.count.value=n;
  }};
}
