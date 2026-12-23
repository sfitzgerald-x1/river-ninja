import * as T from 'three';
import type { CharacterView, GameEvents } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { Heightfield } from '../../core/terrain';
import type { Vec3 } from '../../core/math';

/** Borrowed for this frame only; VFX reuses the records beyond count. */
export interface Pressed {
  count:number;
  list:readonly {a:Vec3;b:Vec3;radius:number;strength:number}[];
}

// Bolts reach 30 m plus an 8 m streak. Use a separate, lazily allocated
// field, not the actors' 32 m repeat. A sample is (load, load * floor Y).
const width=192, reach=width/2-2, stride=7;
const fireIndex=(x:number,z:number)=>(x%width+width)%width+width*((z%width+width)%width);
class FirePressure {
  readonly map=new T.DataTexture(new Uint16Array(width*width*2),width,width,T.RGFormat,T.HalfFloatType);
  readonly active=new Uint16Array(width*width);
  // Grid X, Z, floor, current/target load with and without the extra strip.
  // Keep both histories so a newly arrived ambusher gets the original cover
  // immediately, even while the extra strip is easing back up.
  private readonly cells=new Float32Array(width*width*stride);
  count=0;
  constructor() {
    this.map.magFilter=this.map.minFilter=T.LinearFilter;
    this.map.wrapS=this.map.wrapT=T.RepeatWrapping;
  }

  update(cx:number,cz:number,eye:T.Vector3,actors:readonly CharacterView[],dt:number,ground:Pick<Heightfield,'height'>,bounds:T.Vector4,pressed?:Pressed) {
    const v=this.cells, ix=Math.round(cx/spacing), iz=Math.round(cz/spacing);
    if(pressed) for(let i=0;i<pressed.count;i++) {
      const {a,b,radius:r,strength}=pressed.list[i];
      if(strength<=0) continue;
      const dx=b.x-a.x, dz=b.z-a.z, inv=1/Math.max(1e-6,dx*dx+dz*dz);
      // A low camera sees the leaves in front of the fire. Overlap the mark
      // with a copy 1.25 m towards the eye, not a wider radius behind it.
      const ex=eye.x-(a.x+b.x)*.5, ez=eye.z-(a.z+b.z)*.5;
      const scale=1.25/Math.max(1.25,Math.sqrt(ex*ex+ez*ez));
      const sx=ex*scale, sz=ez*scale;
      // Keep the rim down through a bilinear footprint; feather beyond it.
      const edge=r+1.05;
      const x0=Math.max(ix-reach,Math.ceil((Math.min(a.x,b.x)+Math.min(0,sx)-edge)/spacing));
      const x1=Math.min(ix+reach,Math.floor((Math.max(a.x,b.x)+Math.max(0,sx)+edge)/spacing));
      const z0=Math.max(iz-reach,Math.ceil((Math.min(a.z,b.z)+Math.min(0,sz)-edge)/spacing));
      const z1=Math.min(iz+reach,Math.floor((Math.max(a.z,b.z)+Math.max(0,sz)+edge)/spacing));
      for(let z=z0;z<=z1;z++) for(let x=x0;x<=x1;x++) {
        const u=x*spacing-a.x, w=z*spacing-a.z;
        const t=T.MathUtils.clamp((u*dx+w*dz)*inv,0,1);
        const original=(u-t*dx)**2+(w-t*dz)**2;
        let d2=original;
        // One visit and floor sample per cell. Retain the original streak's
        // height at this point so a slope or a bridge cannot move the stamp.
        if(d2>(r+.4)**2) {
          const s=T.MathUtils.clamp(((u-sx)*dx+(w-sz)*dz)*inv,0,1);
          d2=Math.min(d2,(u-sx-s*dx)**2+(w-sz-s*dz)**2);
        }
        if(d2>=edge*edge) continue;
        const floor=ground.height(x*spacing,z*spacing);
        const contact=1-T.MathUtils.smoothstep(Math.abs(a.y+t*(b.y-a.y)-floor),.35,1.2);
        const load=strength*(1-T.MathUtils.smoothstep(Math.sqrt(d2),r+.4,edge))*contact;
        if(load<=0) continue;
        const id=fireIndex(x,z), k=id*stride;
        if(!v[k+3]&&!v[k+4]) this.active[this.count++]=id;
        if(v[k]!==x||v[k+1]!==z) v[k+3]=v[k+5]=0;
        v[k]=x;v[k+1]=z;v[k+2]=floor;
        // Another mark's original rim can overlap a stronger extension.
        const base=original===d2?load:strength*(1-T.MathUtils.smoothstep(Math.sqrt(original),r+.4,edge))*contact;
        v[k+4]=Math.max(v[k+4],load);v[k+6]=Math.max(v[k+6],base);
      }
    }
    if(!this.count) return;
    // Restore only the old pressure around visible, non-alert enemies. Include
    // the body, the foreground strip and the texture's bilinear neighbours.
    // Visit a small square per nearby enemy, never all actors per fire cell.
    for(let i=0;i<actors.length;i++) {
      const a=actors[i];
      if(a.kind==='player'||a.hp<=0||a.presence===0||a.awareness==='alert') continue;
      const x=a.pos.x/spacing, z=a.pos.z/spacing, pad=2.5/spacing;
      if(Math.abs(x-ix)>reach+pad||Math.abs(z-iz)>reach+pad) continue;
      for(let j=Math.ceil(z-pad);j<=z+pad;j++) for(let h=Math.ceil(x-pad);h<=x+pad;h++) {
        const k=fireIndex(h,j)*stride;
        if(v[k]!==h||v[k+1]!==j) continue;
        v[k+3]=v[k+5];v[k+4]=v[k+6];
      }
    }
    const data=this.map.image.data as Uint16Array, half=T.DataUtils.toHalfFloat;
    const down=1-Math.exp(-dt*25), up=1-Math.exp(-dt*5.4);
    let dirty=false;
    bounds.set(Infinity,Infinity,-Infinity,-Infinity);
    for(let i=this.count-1;i>=0;i--) {
      const id=this.active[i], k=id*stride, x=v[k], z=v[k+1];
      v[k+3]+=(v[k+4]-v[k+3])*(v[k+4]>v[k+3]?down:up);
      v[k+5]+=(v[k+6]-v[k+5])*(v[k+6]>v[k+5]?down:up);
      if(v[k+5]<.005) v[k+5]=0;
      v[k+4]=v[k+6]=0;
      if(v[k+3]<.005||Math.abs(x-ix)>reach||Math.abs(z-iz)>reach) {
        v[k+3]=v[k+5]=0;
        this.active[i]=this.active[--this.count];
      } else {
        // Restrict the shader to the live rectangle, including the filter rim.
        bounds.x=Math.min(bounds.x,(x-1)*spacing);bounds.y=Math.min(bounds.y,(z-1)*spacing);
        bounds.z=Math.max(bounds.z,(x+1)*spacing);bounds.w=Math.max(bounds.w,(z+1)*spacing);
      }
      const force=half(v[k+3]), floor=half(v[k+3]*v[k+2]);
      if(data[2*id]!==force||data[2*id+1]!==floor) {
        data[2*id]=force;data[2*id+1]=floor;dirty=true;
      }
    }
    if(!this.count) bounds.set(1,1,0,0);
    else if(dirty) this.map.needsUpdate=true;
  }
}

// A world-locked pressure field. Only touched cells tick, even in a very dense
// patch. RG = horizontal lean, B = pressure, A = pressure-weighted floor Y so
// actors on a bridge don't flatten plants on the floor below it.
const size=64, mask=size-1, spacing=.5, radius=15;
export class GroundCover {
  readonly pressure=new T.DataTexture(new Uint16Array(size*size*4),size,size,T.RGBAFormat,T.HalfFloatType);
  readonly chest=new T.Vector4();
  readonly fireBounds=new T.Vector4(1,1,0,0);
  readonly fireMap={value:null as T.DataTexture|null};
  private fire?:FirePressure;
  private readonly active=new Uint16Array(size*size);
  private count=0;
  // Per active cell: current lean X/Z + pressure, floor Y, target lean X/Z
  // + pressure, and unwrapped grid X/Z for rejecting stale toroidal cells.
  private readonly cells=new Float32Array(size*size*9);
  private readonly offRespawn?:()=>void;
  private readonly offEnd?:()=>void;
  constructor(private readonly ground:Pick<Heightfield,'height'>, events?:EventBus<GameEvents>) {
    // A paused frame holds the marks. A finished run also has dt=0, but
    // must release them before the very first frozen picture.
    const clear=()=>this.clearFire();
    this.offRespawn=events?.on('playerRespawn',clear);
    this.offEnd=events?.on('runEnd',clear);
    const map=this.pressure;
    map.magFilter=map.minFilter=T.LinearFilter;
    map.wrapS=map.wrapT=T.RepeatWrapping;
    map.needsUpdate=true;
  }

  private clearFire() {
    this.fireMap.value=null;
    this.fireBounds.set(1,1,0,0);
    this.fire?.map.dispose();
    this.fire=undefined;
  }

  dispose() {
    this.offRespawn?.();this.offEnd?.();
    this.pressure.dispose();this.clearFire();
  }

  update(eye:T.Vector3,dt:number,actors:readonly CharacterView[],pressed?:Pressed) {
    this.chest.w=0;
    for(let i=0;i<actors.length;i++) if(actors[i].kind==='player') {
      const {pos,height}=actors[i];
      this.chest.set(pos.x,pos.y+.6*height,pos.z,1);
      break;
    }
    if(dt<=0) return;
    if(pressed?.count||this.fire?.count) {
      const centre=this.chest.w?this.chest:eye;
      const fire=this.fire??=new FirePressure();
      fire.update(centre.x,centre.z,eye,actors,dt,this.ground,this.fireBounds,pressed);
      this.fireMap.value=fire.count?fire.map:null;
    }
    const a=this.cells;
    for(let i=0;i<actors.length;i++) {
      const {hp,pos,vel}=actors[i];
      if(hp<=0||Math.abs(pos.x-eye.x)>radius||Math.abs(pos.z-eye.z)>radius) continue;
      // Reject a bridge/roof or airborne stamp before competing for cells.
      // Existing pressure on the floor must decay, not jump to another Y.
      const floor=this.ground.height(pos.x,pos.z);
      const load=1-T.MathUtils.smoothstep(Math.abs(pos.y-floor),.35,1.2);
      if(load===0) continue;
      const ix=Math.round(pos.x/spacing),iz=Math.round(pos.z/spacing);
      const speed=Math.min(1,Math.sqrt(vel.x*vel.x+vel.z*vel.z)*.12);
      for(let z=iz-2;z<=iz+2;z++) for(let x=ix-2;x<=ix+2;x++) {
        const dx=x*spacing-pos.x,dz=z*spacing-pos.z,d2=dx*dx+dz*dz;
        if(d2>=1) continue;
        const id=(x&mask)+(z&mask)*size,k=id*9;
        const w=(1-d2)**2*load;
        if(a[k+2]===0 && a[k+6]===0) this.active[this.count++]=id;
        if(a[k+6]>=w) continue;
        // Reset a recycled cell on a teleport rather than dragging the old trail along.
        if(a[k+7]!==x||a[k+8]!==z) a[k]=a[k+1]=a[k+2]=0;
        const lean=w*(.35+.13*speed)/Math.sqrt(.07+d2);
        a[k+3]=floor;a[k+4]=dx*lean;a[k+5]=dz*lean;a[k+6]=w;a[k+7]=x;a[k+8]=z;
      }
    }
    if(!this.count) return;
    const attack=1-Math.exp(-dt*30), release=1-Math.exp(-dt*6.7);
    const data=this.pressure.image.data as Uint16Array,half=T.DataUtils.toHalfFloat;
    for(let i=this.count-1;i>=0;i--) {
      const id=this.active[i],k=id*9;
      const f=a[k+6]>a[k+2]?attack:release;
      a[k]+=(a[k+4]-a[k])*f;a[k+1]+=(a[k+5]-a[k+1])*f;a[k+2]+=(a[k+6]-a[k+2])*f;
      a[k+4]=a[k+5]=a[k+6]=0;
      if(a[k+2]<.005||Math.abs(a[k+7]*spacing-eye.x)>15.8||Math.abs(a[k+8]*spacing-eye.z)>15.8) {
        a[k]=a[k+1]=a[k+2]=0;
        this.active[i]=this.active[--this.count];
      }
      data[id*4]=half(a[k]);data[id*4+1]=half(a[k+1]);
      data[id*4+2]=half(a[k+2]);data[id*4+3]=half(a[k+2]*a[k+3]);
    }
    this.pressure.needsUpdate=true;
  }

  bind(material:T.MeshLambertMaterial) {
    const compile=material.onBeforeCompile;
    material.defines={...material.defines,INK_GROUND_COVER:1};
    material.onBeforeCompile=(shader,renderer)=>{
      compile.call(material,shader,renderer);
      shader.uniforms.coverPressure={value:this.pressure};shader.uniforms.coverChest={value:this.chest};
      shader.uniforms.fireMap=this.fireMap;shader.uniforms.fireBounds={value:this.fireBounds};
      shader.vertexShader=`uniform sampler2D coverPressure, fireMap; uniform vec4 coverChest, fireBounds;
        attribute float bladeHeight;\n`+shader.vertexShader.replace('#include <project_vertex>',`
        vec3 rest=(instanceMatrix*vec4(transformed,1.)).xyz;
        vec2 offset=abs(cameraPosition.xz-rest.xz);
        if(max(offset.x,offset.y)<${radius}.) {
          float height=bladeHeight*instanceMatrix[1].y;
          float spring=smoothstep(0.,.82,height);
          vec4 press=texture2D(coverPressure,(rest.xz/${spacing}+.5)/${size}.);
          float contact=(1.-smoothstep(.35,1.2,abs(rest.y-height-press.a/max(.001,press.b))))*spring;
          // The grove transforms are uniform Y rotations + scale. Apply the
          // bend in world metres, not in the random orientation of the clump.
          vec3 shift=vec3(press.r,-.16*press.b,press.g)*contact;
          // Keep even crouching actors readable without ghosting an entire
          // stealth zone. Only fold high tips crossing the chest sightline.
          vec3 ray=coverChest.xyz-cameraPosition;
          float t=clamp(dot(rest.xz-cameraPosition.xz,ray.xz)/max(.01,dot(ray.xz,ray.xz)),0.,1.);
          vec3 gap=rest-(cameraPosition+t*ray);
          // Part the two sides along the ray. Bias toward the clump's own
          // side so connected fronds lean together instead of stretching
          // across the opening. Roots stay anchored even on a raised bank.
          vec2 side=vec2(ray.z,-ray.x)*inversesqrt(max(.01,dot(ray.xz,ray.xz)));
          float across=dot(gap.xz,side);
          float origin=dot(instanceMatrix[3].xz-cameraPosition.xz,side);
          float lean=smoothstep(-.24,.24,origin+.32*across)*2.-1.;
          float lane=(1.-smoothstep(.68,1.31,length(gap.xz)))*coverChest.w;
          float part=lane*smoothstep(.0,.19,height)*smoothstep(-.54,-.15,gap.y);
          // Blend rather than add so both bends fit in the .82 m cull pad.
          shift.xz=mix(shift.xz,side*clamp(.52*lean-across,-.78,.78),part);
          shift.y-=lane*min(max(gap.y+.31,0.),.94*max(0.,height))*smoothstep(0.,.16,height);
          shift*=1.-smoothstep(13.,15.,max(offset.x,offset.y));
          transformed+=shift*mat3(instanceMatrix)/max(.001,instanceMatrix[1].y*instanceMatrix[1].y);
        }
        // Fire wins over a foot or chest bend. Keep the roots anchored,
        // including on draped slopes and for the broad-leaf base pass.
        if(all(greaterThanEqual(rest.xz,fireBounds.xy)) && all(lessThanEqual(rest.xz,fireBounds.zw))) {
          vec2 fire=texture2D(fireMap,(rest.xz/${spacing}+.5)/${width}.).rg;
          float root=rest.y-bladeHeight*instanceMatrix[1].y;
          float flatten=fire.x*(1.-smoothstep(.35,1.2,abs(root-fire.y/max(.001,fire.x))));
          transformed.y=mix(transformed.y,position.y-.97*max(bladeHeight,0.),flatten);
        }
        #include <project_vertex>`);
    };
  }
}
