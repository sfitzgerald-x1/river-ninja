import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { clamp, smoothstep } from '../../core/math';
import type { Rig } from './pose';
import { katanaPointY, katanaPointZ } from './dimensions';

// Character-local endpoints shared by the painted edge and VFX sockets.
export function wandererBlade(rig: Rig, guard: T.Vector3, tip: T.Vector3, settling: boolean) {
  const { arrow, bow, sword } = rig.parts;
  if (!settling && !rig.drawn) return false;
  guard.set(0, settling ? 0.055 : 0.032, 0.155).applyMatrix4(arrow.matrixWorld);
  if (settling) tip.set(0, katanaPointY + 0.021, 1.06).applyMatrix4(bow.matrixWorld);
  else tip.set(0, katanaPointY, katanaPointZ).applyMatrix4(sword.matrixWorld);
  return true;
}

// The exposed steel and the steel under the lacquer share one continuous
// glint. The raised, dark rim keeps its white core legible on snow.
export class WandererLight {
  private readonly start = new T.Vector3();
  private readonly tip = new T.Vector3();
  private readonly cue = new T.Vector4();
  private catchNumber?: number;
  private fixed = false;
  private age = 0;
  readonly mesh = new T.Mesh(new T.PlaneGeometry(1, 1, 16, 1), new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { start: { value: this.start }, tip: { value: this.tip }, cue: { value: this.cue } },
    vertexShader: `
      uniform vec3 start, tip;
      varying vec2 at;
      varying float span;
      void main(){
        vec3 a=(modelViewMatrix*vec4(start,1.)).xyz;
        vec3 b=(modelViewMatrix*vec4(tip,1.)).xyz;
        span=max(.001,length(b.xy-a.xy));
        vec2 dir=(b.xy-a.xy)/span;
        at=vec2(mix(-.68,span+.68,uv.x),uv.y-.5);
        vec3 p=a;
        p.xy+=dir*at.x+vec2(-dir.y,dir.x)*at.y;
        p.z=mix(a.z,b.z,clamp(at.x/span,0.,1.))+.15;
        gl_Position=projectionMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      uniform vec4 cue;
      varying vec2 at;
      varying float span;
      void main(){
        float f=cue.y;
        vec2 d=abs(at-vec2(cue.x*span,0.));
        float rays=min(d.x*.13+d.y,d.y*.21+d.x)/(.043+.043*f);
        float edge=max(max(-at.x,at.x-cue.x*span),d.y)/(.068+.012*f);
        float wash=exp(-48.*dot(d,d)/(1.+3.*f));
        float cut=min(rays,edge);
        float core=1.-smoothstep(.48,1.07,cut);
        float rim=1.-smoothstep(1.12,1.8,cut);
        vec3 col=mix(vec3(.005,.079,.128),vec3(.04,.89,.97),max(wash*.6,core));
        col=mix(col,vec3(1.),smoothstep(.58,.95,core));
        // Keep the same ray length and beat, but put a broad teal body
        // around the white filament so the lock still strikes on snow.
        float star=(1.-smoothstep(.81,1.46,rays))*f;
        col=mix(col,mix(vec3(.002,.24,.29),vec3(1.),1.-smoothstep(.12,.38,rays)),star);
        gl_FragColor=vec4(col,max(rim,.62*wash)*cue.z);
        if(cue.w!=0.) {
          // Short dry stroke behind the turn. The high catch lifts the
          // sword under the light instead of signalling a committed draw.
          float t=clamp(at.x/span,0.,1.);
          float e=abs(at.y);
          float line=(1.-smoothstep(.013,.026,e))*step(0.,at.x)*step(at.x,span);
          float brush=abs(at.y-sign(cue.w)*(.08+.17*t*t));
          float streak=(1.-smoothstep(.0,.057,brush))*smoothstep(.18,.7,t)*(1.-smoothstep(.94,1.,t));
          gl_FragColor=vec4(mix(vec3(.012,.018,.023),vec3(1.,.94,.74),line),
                           max(line,streak*abs(cue.w))*cue.z);
        }
        #include <colorspace_fragment>
      }`,
  }));

  constructor() {
    this.mesh.frustumCulled = this.mesh.visible = false;
    this.mesh.name = 'wanderer-edge';
  }

  reset() {
    this.catchNumber = undefined;
    this.fixed = this.mesh.visible = false;
    this.age = 0;
    this.start.setScalar(0);
    this.tip.setScalar(0);
    this.cue.setScalar(0);
  }
  update(v: CharacterView & { commitAt?: number }, rig: Rig, dt: number, fade: number) {
    if (!rig.wanderer) {
      // An owed parry can start at n=0. A new star during a catch
      // brightens the steel again without rewinding the skeleton.
      const n = rig.starCatch === undefined ? undefined : v.starEvade?.n;
      const repeat = this.catchNumber !== undefined && n !== this.catchNumber;
      this.age = this.catchNumber === undefined ? Infinity : repeat ? 0 : this.age + dt;
      this.catchNumber = n;
      const t = rig.starCatch === undefined ? 1 : Math.min(rig.starCatch, this.age / 0.35);
      this.mesh.visible = t < 0.5 && fade > 0 && !v.hidden;
      if (!this.mesh.visible) return;
      const sword = rig.parts.sword.matrixWorld;
      this.start.set(0, 0, 0.154).applyMatrix4(sword);
      this.tip.set(0, katanaPointY, katanaPointZ).applyMatrix4(sword);
      this.cue.set(1, 0, fade * (1 - smoothstep(0.24, 0.5, t)), -1);
      return;
    }
    const settle = v.anim === 'windup' && v.telegraph === 'rush';
    const fixed = settle && !!v.telegraphCommitted;
    this.age = fixed && this.fixed && !rig.wanderer?.discontinuous ? this.age + dt : 0;
    this.fixed = fixed;
    const turn = rig.wanderer?.parry;
    this.mesh.visible = (settle || !!turn?.z) && fade > 0 && wandererBlade(rig, this.start, this.tip, settle);
    if (!this.mesh.visible) return;
    if (!settle && turn) {
      this.cue.set(1, 0, fade * Math.min(1, 3 * turn.z), (turn.x > 0 ? 1 : -1) * turn.z ** 3);
      return;
    }
    const progress = fixed ? 1 : clamp(v.animProgress / Math.max(0.001, v.commitAt ?? 1), 0, 1);
    const flash = fixed ? 1 - smoothstep(0.025, 0.105, this.age) : 0;
    this.cue.set(progress, flash, fade * (fixed ? 0.76 + 0.24 * flash : smoothstep(0, 0.14, progress)), 0);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
