import * as T from 'three';
import type { CharacterView, GameEvents, Level } from '../../../core/contract';
import type { EventBus } from '../../../core/events';
import { Rng, type Vec3 } from '../../../core/math';
import type { Heightfield } from '../../../core/terrain';
import { windAt } from '../../vfx/wind';
import { WISP_DROP, WISP_OUT } from '../../vfx/wispTells';

// The last stair descends at z=478. The cemetery ends at 522; keep the
// pass behind the shrine, and survey views from above, completely clear.
export function shrineWeight({x,y,z}:Vec3) {
  const step=T.MathUtils.smoothstep;
  return step(z,454,481)*(1-step(z,521,544))*step(x,-35,-13)*(1-step(x,62,81))
    *step(y,41,50)*(1-step(y,58,72));
}

// Pools in the low ground between the memorials, at the stair foot and in
// the lee of the court walls. Leave breaks across the path and the dais.
function banks(terrain:Heightfield, court:Level['forts'][number]|undefined, snow?:Vec3) {
  const rng=new Rng(3943), anchors:number[]=[], shapes:number[]=[];
  function pool(x:number,z:number,width:number,height:number,density:number) {
    const y=terrain.height(x,z);
    if(y>55 || y<50) return;
    anchors.push(x,y,z);
    shapes.push(width,height,rng.range(0,6.28),density);
  }
  if(court) for(const [x,z] of [
    [-7,489],[2,488],[13,487],[21,484],[26,489],[20,496],[13,493],[4,495],
    [-5,499],[1,504],[10,502],[17,508],[26,504],[21,515],[6,513],[-5,516],
    [1,519],[13,519],[25,519],[32,486],[49,486],
  ]) {
    pool(x,z,rng.range(4.4,6.8),rng.range(1.3,1.63),.98);
    pool(x+rng.range(-3,3),z+2.1,rng.range(4,7.2),rng.range(.56,1.04),.78);
  }
  const firstCourt=anchors.length/3;
  if(court) {
    const {min,max}=court.bounds;
    for(const x of [min.x+3,max.x-3]) for(let z=min.z+4;z<max.z;z+=6.3)
      pool(x+rng.range(-1,1),z,5.1,rng.range(1.25,1.62),.96);
    for(const [x,z] of [[8,8],[15,11],[22,6],[10,16],[23,16],[17,22],[8,25],[13,29],[22,28]]) {
      pool(min.x+x,min.z+z,5.6,rng.range(1.25,1.62),.94);
      pool(min.x+x-1.7,min.z+z-1.3,4.7,rng.range(.58,.88),.76);
    }
  }
  if(snow) {
    // The low winter banks gather under the branches and between stones,
    // with open snow between them. Pair the gusts half a cycle apart so the
    // feet of the tree and well stay veiled through each wind wrap.
    const veil=(x:number,z:number,dense:boolean)=>{
      const y=terrain.height(x,z);if(Math.abs(y-snow.y)>.7)return;
      const phase=rng.range(0,6.28);
      const deep=dense && (x<106 || x>113.2);
      for(let i=0;i<2;i++) {
        // Taller lobes and low loose tails, never a horizontal sheet. The
        // two banks fade through one another instead of blinking on a wrap.
        anchors.push(x,y-.08,z);
        const tail=i===1 && !deep;
        shapes.push(dense?rng.range(2.9,4.2):rng.range(4.5,6.1),
          deep?rng.range(1.78,2.32):tail?rng.range(.83,1.15):rng.range(1.36,1.69),
          phase+i*Math.PI,deep?.88:tail?.68:dense?.73:.84);
      }
    };
    for(const [x,z] of [[-3.8,2.6],[-2,4.1],[0,1.8],[1.4,-1],[-1.4,-2.6],[-5,-1.2],[3.9,1.5],[2.6,4.8]])
      veil(snow.x+x,snow.z+z,true);
    for(let z=554;z<=572;z+=2.6) {
      const x=113-.031*(z-563)**2;
      veil(x-.6,z,true);veil(x+1.9,z+1.1,true);
      if(z>=556 && z<=568){veil(x+4.9,z,true);veil(x+6.6,z+1.1,true);}
    }
    // Follow the outer graves past the old oval, all the way round the
    // bamboo edge to the path. Keep the opening lower than the ring.
    for(const [x,z] of [[104,552],[99,549],[94,549],[90,552],[88,556],[88,561],
      [87,566],[87,571],[88,576],[92,579],[98,578]]) veil(x,z,true);
    for(const [x,z] of [[95,554],[100,553],[105,556],[108,561],[103,563],[92,562],
      [91,568],[96,567],[100,566],[105,568],[109,570],[91,573],[96,572],[101,571],
      [100,574],[105,573],[97,576],[102,576],[105,578]]) veil(x,z,false);
  }
  // Keep within 128 winter banks × 14 × 4 quads = 14,336 triangles.
  // Keep the original court grid; its close stair silhouettes need that pitch.
  const g=new T.PlaneGeometry(2,2,snow?14:16,snow?4:5), layers=new T.InstancedBufferGeometry();
  layers.setIndex(g.index);
  layers.setAttribute('position',g.attributes.position);
  layers.instanceCount=anchors.length/3;
  layers.setAttribute('anchor',new T.InstancedBufferAttribute(new Float32Array(anchors),3));
  layers.setAttribute('shape',new T.InstancedBufferAttribute(new Float32Array(shapes),4));
  return {layers,firstCourt};
}

const slots=48;
export function shrineFog(level:Level, terrain:Heightfield, field:T.Texture, events?:EventBus<GameEvents>, eventTime?:()=>number,tree?:Vec3|null) {
  if(tree===undefined)tree=level.decor.find(d=>d.tag==='mourners-tree')?.pos;
  const boss=level.spawns.enemies.find(e=>e.boss==='hollowRonin' && level.forts.some(f=>f.bossSpawnId===e.id));
  const court=boss && level.solids.some(s=>s.tag==='haka' && s.leg===3) ? level.forts.find(f=>f.bossSpawnId===boss.id) : undefined;
  if(!court && !tree) return;
  // Keep a soft break in the wash around low cover and every stair tread.
  // Use the actual court footprints, including the plinth that extends past
  // the inset fighting area. These static edges never consume tell slots.
  const ledges:T.Vector4[]=[];
  if(court && boss) for(const {box:{min,max}} of level.solids) {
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
    x:0,y:0,z:0,r:0,born:0,life:-Infinity,owner:0,portal:false,id:undefined as number|undefined,
  }));
  let clock=0, overflow=-Infinity;
  const returnTime=.6, point=new T.Vector3();
  function reset() {
    for(const m of marks) m.life=-Infinity;
    overflow=-Infinity;
  }
  // Match WispTells' inclusive, relative-age comparison even at a fractional
  // last tick. Reassociating as time < born + life can lose a live stamp.
  function reserve(p:Vec3,r:number,born:number,life:number,owner:number,portal:boolean,id?:number) {
    for(const m of marks) if(clock-m.born>m.life) {
      m.x=p.x; m.y=p.y; m.z=p.z; m.r=r; m.born=born; m.life=life;
      m.owner=owner; m.portal=portal; m.id=id;
      return;
    }
    overflow=Math.max(overflow,born+life);
  }
  const off=events && [
    events.on('groundTell',e=>{
      if(e.kind!=='wispRise' && e.kind!=='wispStrike' && e.kind!=='cutWedge') {
        if(!tree||Math.hypot(e.a.x-tree.x,e.a.z-tree.z)>43)return;
        const born=e.startTime??eventTime?.()??clock;
        const r=(e.radius??e.halfWidth??1.5)+.48;
        reserve(e.a,r,born,e.duration+.4,e.ownerId,false,e.tellId);
        if(e.b) {
          const steps=Math.ceil(Math.hypot(e.b.x-e.a.x,e.b.z-e.a.z)/1.5);
          for(let i=1;i<=steps;i++)reserve(point.lerpVectors(e.a,e.b,i/steps),Math.hypot(r,.75),born,e.duration+.4,e.ownerId,false,e.tellId);
        }
        return;
      }
      if(e.kind==='cutWedge') {
        reserve(e.a,(e.radius??1.5)+.25,e.startTime??clock,e.duration+.3+returnTime,e.ownerId,true,e.portalId??0);
        return;
      }
      const born=e.startTime??eventTime?.()??clock, life=Math.max(.1,e.duration)+WISP_OUT;
      reserve(e.b??e.a,(e.radius??1.5)+.25,born,life,e.ownerId,false,e.tellId);
      if(e.kind==='wispStrike' && e.b) {
        const a=e.a,b=e.b, steps=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/1.5);
        const r=Math.hypot(.75,e.halfWidth??.35)+.2;
        for(let i=0;i<steps;i++) reserve(point.lerpVectors(a,b,i/steps),r,born,life,e.ownerId,false,e.tellId);
      }
    }),
    events.on('groundTellCancel',e=>{
      // Stamp the cancelling step, not the next render (which can be many steps later).
      const now=eventTime?.()??clock;
      for(const m of marks) if(!m.portal && m.owner===e.ownerId && m.id===e.tellId)
        m.life=Math.min(m.life,Math.max(0,now-m.born)+WISP_DROP);
    }),
    events.on('teleport',e=>{
      if(shrineWeight(e.to)>0 || (tree&&Math.hypot(e.to.x-tree.x,e.to.z-tree.z)<35)) reserve(e.to,1.45,clock,e.duration+.4+returnTime,e.actorId,true,e.portalId??0);
    }),
    events.on('teleportCancelled',e=>{
      // CutMarks clears the destination and wedge immediately, including a feint's fake.
      for(const m of marks) if(m.portal && m.owner===e.actorId && m.id===(e.portalId??0)) m.life=-Infinity;
    }),
    events.on('playerRespawn',reset), events.on('runStart',reset), events.on('runEnd',reset),
  ];
  // Only submit the nearby banks. The original shrine should not pay
  // for the clearing’s geometry, or the clearing for the shrine’s.
  const shrine=court && banks(terrain,court);
  const winter=tree ? banks(terrain,undefined,tree) : undefined;
  const {layers,firstCourt}=shrine ?? winter!;
  const wind=winter?windAt(0):undefined, drift=winter?new T.Vector2():undefined;
  // Narrow sightlines to the lettering and seal. Give the well and roots
  // wider, feathered windows at grade; banks beyond them stay intact.
  const tops:T.Vector4[]=[];
  if(tree) {
    for(const {box:{min,max},tag} of level.solids) if(tag==='mourners-grave'||tag==='mourners-headstone') {
      tops.push(new T.Vector4((min.x+max.x)/2,max.y-.044,(min.z+max.z)/2,.24));
    }
    const well=level.decor.find(d=>d.tag==='heart-well' && Math.hypot(d.pos.x-tree.x,d.pos.z-tree.z)<6);
    if(well) {
      const {x,y,z}=well.pos;
      tops.push(new T.Vector4(x+1.185*Math.sin(well.yaw),y+1.1,z+1.185*Math.cos(well.yaw),.59));
      tops.push(new T.Vector4(x,y+.48,z,1.34));
    }
    // Last window doubles as the centre of the trunk for contact fading.
    tops.push(new T.Vector4(tree.x,tree.y+.16,tree.z,2.18));
  }
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    // Attenuate stored outline pressure along with the stone; don't ink
    // a hard contour on top of a translucent bank.
    blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,
    uniforms:{field:{value:field},snowBank:{value:0},drift:{value:drift},time:{value:0},weight:{value:0},guards:{value:guards},count:{value:0},
      tops:{value:tops},ledges:{value:ledges},edgeWeight:{value:0}},
    defines:{TOPS:tops.length,LEDGES:ledges.length,FIRST_COURT:firstCourt},
    vertexShader:`
      attribute vec3 anchor;
      attribute vec4 shape;
      uniform float time,weight; uniform vec2 drift;
      uniform vec4 guards[${slots}];
      #if TOPS > 0
        uniform vec4 tops[TOPS];
      #endif
      #if LEDGES > 0
        uniform vec4 ledges[LEDGES];
        uniform float edgeWeight;
      #endif
      uniform int count;
      varying vec4 wash;
      ${winter?'uniform float snowBank;':'const float snowBank=0.;'}
      void main(){
        vec2 p=position.xy;
        float phase=shape.z, motion=phase+.16*time;
        vec3 centre=anchor+vec3(1.35,0.,.53)*sin(motion);
        float density=shape.w;
        if(snowBank>0.) {
          vec2 move=mod(drift+phase*.63662,4.)-2.;
          centre=anchor+vec3(move.x,0.,move.y);
          density*=1.-smoothstep(1.44,2.,max(abs(move.x),abs(move.y)));
        }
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
          clear=min(clear,max(front,smoothstep(margin,margin+(snowBank>0.?.66:1.2),miss)));
        }
        #if TOPS > 0
          if(snowBank>0.) {
            // Feather a bank before the bark depth-clips it. Keep the
            // foreground wisps across the roots and the original crest.
            vec2 root=cameraPosition.xz+ray.xz-tops[TOPS-1].xz;
            density*=smoothstep(1.5,2.85,length(root));
          }
          if(snowBank>0.) for(int i=0;i<TOPS;i++) {
            vec4 top=tops[i]; vec3 rel=top.xyz-cameraPosition;
            float along=dot(rel,dir);
            if(along<0. || depth>along+.21) continue;
            vec3 delta=rel-along*dir;
            float grid=min(.72,.078*shape.x*along/max(.4,depth));
            float dist=length(delta*vec3(1.,1.18,1.));
            // Only nearby lettering needs a window. Carving out the whole
            // row at a distance would erase the drift between the stones.
            float spread=top.w>1.?.84:.23;
            float cut=smoothstep(top.w+.38*grid,top.w+grid+spread,dist);
            float veil=i==TOPS-1?.25:top.w>1.?.48:top.w<.3?mix(.055,.79,smoothstep(7.,17.,along)):.018;
            clear=min(clear,mix(veil,1.,cut));
          }
        #endif
        #if LEDGES > 0
          if(snowBank==0. && gl_InstanceID>=FIRST_COURT && edgeWeight>0.) {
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
        wash=vec4(p,phase,weight*fade*density*clear);
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*ray,1.);
      }`,
    fragmentShader:`
      varying vec4 wash;
      ${winter?'uniform float snowBank;':'const float snowBank=0.;'}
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
        if(snowBank>0.) {
          // Cool shadows beneath silver crests distinguish the moving banks
          // from the white ground without darkening the snow itself.
          float billow=smoothstep(-.44,.86,p.y+.78*grain+.19*paper+.12*sin(wash.z*3.));
          colour=mix(vec3(.21,.28,.36),vec3(.91,.95,.99),billow);
          ink=.98*smoothstep(-.42,.38,mass-.19*split);
        }
        gl_FragColor=vec4(colour,ink*edge*wash.w);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(layers,material);
  mesh.name='Sunken shrine mist'; mesh.frustumCulled=false; mesh.visible=false;
  // Ahead of additive lantern halos (0), wards (2), ground marks, portal
  // washes and tells (5–8). HUD and screen cues follow the ink composite.
  mesh.renderOrder=-3;
  return {mesh,off(){
    off?.forEach(stop=>stop());
    // The renderer disposes whichever geometry is attached.
    if(shrine && winter) (mesh.geometry===shrine.layers?winter:shrine).layers.dispose();
  },update(eye:Vec3,time:number,actors?:readonly Pick<CharacterView,'pos'|'hp'>[]) {
    const u=material.uniforms;
    if(time<clock) reset();
    const dt=Math.min(.1,Math.max(0,time-clock));
    clock=time;
    const snow=tree ? (1-T.MathUtils.smoothstep(Math.hypot(eye.x-101,eye.z-563),23,35))*(1-T.MathUtils.smoothstep(eye.y-tree.y,5,16)) : 0;
    u.weight.value=court?shrineWeight(eye):0;
    u.snowBank.value=0;
    if(winter && wind && drift && snow>u.weight.value) {
      mesh.geometry=winter.layers;u.weight.value=snow;u.snowBank.value=1;
      // (how far the air has come: this wind gives its speed alone)
      windAt(time,wind); drift.set(drift.x+wind.x*dt*.32,drift.y+wind.z*dt*.32);
    } else if(shrine) mesh.geometry=shrine.layers;
    u.time.value=time;
    mesh.visible=u.weight.value>0 && time>overflow;
    if(!mesh.visible) return;
    // Court banks can spill through the broken west wall into the cemetery.
    // Do not disturb the dense approach until the camera nears the court.
    if(court) {
      const {min,max}=court.bounds;
      const outside=Math.max(min.x-eye.x,eye.x-max.x,min.z-eye.z,eye.z-max.z);
      u.edgeWeight.value=1-T.MathUtils.smoothstep(outside,2,8);
    }
    let n=0;
    if(actors) for(const a of actors) {
      if(a.hp<=0) continue;
      const x=a.pos.x-eye.x, y=a.pos.y+1-eye.y, z=a.pos.z-eye.z;
      if(x*x+y*y+z*z>60*60) continue;
      // If a future wave exceeds capacity, lose fog rather than a tell.
      if(n===slots) {mesh.visible=false;return;}
      guards[n++].set(x,y,z,u.snowBank.value?.84:1.25);
    }
    for(const m of marks) {
      const age=time-m.born;
      if(age>m.life) continue;
      if(n===slots) {mesh.visible=false;return;}
      // Wisps keep the full footprint through their last stamp. Only portal
      // effects have a separate soft return after the warning.
      const r=m.portal ? T.MathUtils.lerp(-10,m.r,T.MathUtils.smootherstep(m.life-age,0,returnTime)) : m.r;
      guards[n++].set(m.x-eye.x,m.y-eye.y,m.z-eye.z,r);
    }
    u.count.value=n;
  }};
}
