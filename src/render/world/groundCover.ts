import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import type { Heightfield } from '../../core/terrain';

// A world-locked pressure field. Only touched cells tick, even in a very dense
// patch. RG = horizontal lean, B = pressure, A = pressure-weighted floor Y so
// actors on a bridge don't flatten plants on the floor below it.
const size=64, mask=size-1, spacing=.5, radius=15;
export class GroundCover {
  readonly pressure=new T.DataTexture(new Uint16Array(size*size*4),size,size,T.RGBAFormat,T.HalfFloatType);
  readonly chest=new T.Vector4();
  private readonly active=new Uint16Array(size*size);
  private count=0;
  // Per active cell: current lean X/Z + pressure, floor Y, target lean X/Z
  // + pressure, and unwrapped grid X/Z for rejecting stale toroidal cells.
  private readonly cells=new Float32Array(size*size*9);
  constructor(private readonly ground:Pick<Heightfield,'height'>) {
    const map=this.pressure;
    map.magFilter=map.minFilter=T.LinearFilter;
    map.wrapS=map.wrapT=T.RepeatWrapping;
    map.needsUpdate=true;
  }

  update(eye:T.Vector3,dt:number,actors:readonly CharacterView[]) {
    this.chest.w=0;
    for(let i=0;i<actors.length;i++) if(actors[i].kind==='player') {
      const {pos,height}=actors[i];
      this.chest.set(pos.x,pos.y+.6*height,pos.z,1);
      break;
    }
    if(dt<=0) return;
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
      shader.vertexShader=`uniform sampler2D coverPressure; uniform vec4 coverChest;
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
        #include <project_vertex>`);
    };
  }
}
