import * as T from 'three';
import type { CharacterView, GameEvents, Solid } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { summerWind, summerArc, summerStride } from './summerWind';
import { winterWind, winterArc, winterStride } from './winterWind';
import { autumnWind } from './autumnWind';

export type Card = (kind: number, x: number, y: number, z: number, delay: number,
  vx: number, vy: number, vz: number, life: number, rgb: number, alpha: number,
  width: number, height: number, angle: number) => void;

// A single cinematic batch. No combat stamps, emitters or persistent decals.
// Each card carries its birth time; the three rims share the same clock.
const vertexShader = /* glsl */ `
  attribute vec4 origin, motion, pigment, shape;
  uniform float age, span;
  uniform vec2 blade;
  uniform bool tower;
  varying vec2 at;
  varying vec4 tint;
  flat varying int kind;
  void main() {
    float t = age - origin.w * span, u = t / (motion.w * span);
    if (u < 0. || u >= 1.) { gl_Position = vec4(2.,2.,2.,1.); return; }
    kind = int(shape.w); at = position.xy * 2.; tint = pigment;
    tint.a *= 1. - smoothstep(.52, 1., u);
    vec3 p = origin.xyz + motion.xyz * (t * (1. - .37*u));
    // The tower is fixed; only the blade position changes between takes.
    vec2 gap = origin.xz - blade;
    if (tower && kind < 2 && dot(gap,gap) < 1.8)
      p.y += (-1.6 - motion.y) * t * (1. - .37*u);
    p.y -= (kind == 0 ? 3.7 : kind == 1 ? 1.65 : kind == 3 ? 0. : 8.) * t*t;
    if (kind == 3) {
      float spin = 7.*t + shape.z;
      p.y += .6*sin(spin); p.z += .72*cos(spin);
    }
    float angle = shape.z;
    vec2 size = shape.xy;
    if (kind == 0 || kind == 3) {
      angle += t * (6. + 4.*cos(shape.z));
      size.x *= .22 + .78*abs(cos(13.*t + shape.z));
      p.xz += .17*sin(12.*t)*vec2(cos(angle),sin(angle));
    } else if (kind == 1) size *= .65 + 1.6*u;
    vec2 local = position.xy;
    vec2 offset = mat2(cos(angle),sin(angle),-sin(angle),cos(angle)) * (size * local);
    vec4 eye = modelViewMatrix * vec4(p,1.);
    eye.xy += offset;
    gl_Position = projectionMatrix * eye;
  }`;
const fragmentShader = /* glsl */ `
  varying vec2 at;
  varying vec4 tint;
  flat varying int kind;
  void main() {
    vec4 c = tint;
    if (kind == 0) {
      // Pointed, curled leaf with a dark fold and a fine vein.
      float x = at.x + .33*at.y*at.y;
      if (abs(x) > .78*(1.-pow(abs(at.y),1.55))) discard;
      c.rgb *= abs(x)<.07 ? 1.4 : x<0. ? .54 : 1.;
    } else if (kind == 1) {
      vec2 q = floor(at*24.);
      float grain = fract(sin(dot(q,vec2(19.,57.)))*43758.54);
      c.a *= (1.-smoothstep(.18,1.,length(at)+.15*grain))*(.52+.48*grain);
    } else if (kind == 3) {
      float a = atan(at.x,at.y);
      if (length(at) > .66+.29*cos(5.*a)+.05*cos(19.*a)) discard;
      c.rgb *= .83+.24*at.y;
    } else if (dot(at,at) > .86) discard;
    gl_FragColor = c;
    #include <colorspace_fragment>
  }`;

export type Slider = CharacterView & { winterEntranceS?: number };

type Cue = GameEvents['bossEntranceCue'] | { id: 'slide'; pos: Vec3; seconds?: never };

export class EntranceWind {
  private readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  private arc?: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private duration = 1;
  private followsSlide = false;
  private swordsman?: number;
  private previous?: Vec3;
  private next = 0;
  private last?: Vec3;
  private lastS = 0;
  private constructor(private readonly id: string, solids: readonly Solid[], private readonly high: boolean, private readonly rack?: T.Group) {
    const point = new T.Vector3();
    const g = new T.InstancedBufferGeometry();
    g.setIndex([0,1,2,0,2,3]);
    g.setAttribute('position',new T.Float32BufferAttribute([-.5,-.5,0,.5,-.5,0,.5,.5,0,-.5,.5,0],3));
    const origin: number[] = [], motion: number[] = [], pigment: number[] = [], shape: number[] = [];
    const color = new T.Color();
    function card(kind: number, x: number,y: number,z: number, delay: number, vx: number,vy: number,vz: number, life: number, rgb: number, alpha: number, w: number,h: number, angle: number) {
      origin.push(x,y,z,delay); motion.push(vx,vy,vz,life); shape.push(w,h,angle,kind);
      color.setHex(rgb); pigment.push(color.r,color.g,color.b,alpha);
    }
    if (id === 'garden-samurai') summerWind(solids, card);
    if (id === 'slide') {
      // One fixed pool per sliding ronin. Birth positions are filled along his
      // actual path, never extrapolated past the ending pose.
      this.duration = 1.52;
      winterWind(card);
    } else if (id === 'garden-sorceress') {
      autumnWind(point, 1, card);
    } else {
      const winter = id === 'garden-ronin';
      this.arc = winter ? winterArc(point, high) : summerArc(point);

      if (winter) {
        this.followsSlide = true;
        this.arc.rotation.y = Math.PI / 2;
      }
    }
    for (const [name,data] of Object.entries({origin,motion,pigment,shape})) g.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(data),4));
    g.instanceCount = origin.length/4;
    const mat = new T.ShaderMaterial({ vertexShader,fragmentShader,uniforms:{age:{value:0},span:{value:1},tower:{value:id === 'garden-samurai'},blade:{value:new T.Vector2()}},transparent:true,depthWrite:false });
    this.mesh = new T.Mesh(g,mat); this.mesh.name = id + ' entrance wind'; this.mesh.frustumCulled = false;
    if (rack) this.mount(rack);
  }
  private mount(parent: T.Object3D) {
    if (this.arc) parent.add(this.arc);
    if (this.mesh.geometry.instanceCount) parent.add(this.mesh);
  }
  // Draw the real batches, not stand-ins: retain the programs, VAOs and buffers across skips and retries.
  static prepare(solids: readonly Solid[]) {
    const group = new T.Group();
    const make = (id: string, high = false) => new EntranceWind(id, solids, high, group);
    const pool = [make('garden-samurai'), make('garden-sorceress'), make('slide'), make('slide'),
      make('garden-ronin'), make('garden-ronin', true)];
    return { group, pool, dispose() { group.removeFromParent(); for (const wind of pool) wind.dispose(); } };
  }
  static start(scene: T.Scene, cue: Cue, pool?: EntranceWind[], solids: readonly Solid[] = [], high = false) {
    const wind = pool?.find(w => w.id === cue.id && w.high === high && (w.arc ?? w.mesh).parent === w.rack)
      ?? new EntranceWind(cue.id, solids, high);
    const { mesh, arc } = wind, u = mesh.material.uniforms;
    u.age.value = 0;
    if (cue.id === 'garden-sorceress') {
      mesh.position.copy(cue.pos);
      u.span.value = wind.duration = cue.seconds ?? 1.6;
    } else if (cue.id === 'slide') {
      wind.next = wind.lastS = 0;
      wind.last = { ...cue.pos };
    } else if (arc) {
      wind.swordsman = wind.previous = undefined;
      if (wind.followsSlide) { wind.duration = cue.seconds ?? .35; arc.rotation.y = Math.PI / 2; }
      u.blade.value.set(cue.pos.x, cue.pos.z);
      arc.position.copy(cue.pos); arc.scale.setScalar(1); arc.visible = true; arc.material.opacity = 1;
      arc.geometry.setDrawRange(0, Infinity);
    }
    wind.mount(scene);
    return wind;
  }
  release() {
    if (!this.rack) return this.dispose();
    if (this.last) {
      const origin = this.mesh.geometry.getAttribute('origin');
      for (let i = 0; i < this.next; i++) origin.setW(i, 10);
      origin.needsUpdate = true;
    }
    this.mount(this.rack);
  }
  slide(v: Slider, s: number) {
    if (!this.last || s < 0) return;
    const g = this.mesh.geometry, origin = g.getAttribute('origin');
    const dx = Math.sin(v.yaw), dz = Math.cos(v.yaw);
    while (this.next < g.instanceCount && this.next*.95/g.instanceCount <= s) {
      const i = this.next++, birth = i*.95/g.instanceCount;
      const k = Math.max(0, (birth-this.lastS)/Math.max(.0001,s-this.lastS));
      const side = i%2 ? -.21 : .32, ahead = i%2 ? .64 : -.33;
      origin.setXYZW(i, this.last.x+(v.pos.x-this.last.x)*k+dx*ahead+dz*side, v.pos.y+.08,
        this.last.z+(v.pos.z-this.last.z)*k+dz*ahead-dx*side, birth);
    }
    origin.needsUpdate = true;
    Object.assign(this.last,v.pos); this.lastS = s;
    // A held pose can stop births, but must not rewind airborne flakes.
    const age = this.mesh.material.uniforms.age;
    age.value = Math.max(age.value, s);
  }
  advance(dt: number, views?: readonly Slider[], claimed?: Set<number>) {
    // The two cuts cross. Bind once by slide time, not nearest position; a
    // crossing must never transfer the blade to the other ronin.
    if (this.arc && this.followsSlide && views) {
      for (const v of views) {
        if (v.winterEntranceS === undefined) continue;
        if (this.swordsman === undefined) {
          if (claimed?.has(v.id) || Math.abs(v.winterEntranceS-.4) > .15) continue;
          this.swordsman = v.id;
          claimed?.add(v.id);
        } else if (v.id !== this.swordsman) continue;
        if (this.previous) this.arc.position.sub(this.previous).add(v.pos);
        else this.previous = { ...v.pos };
        Object.assign(this.previous,v.pos);
        this.arc.rotation.y = v.yaw;
        break;
      }
    }
    const age = this.mesh.material.uniforms.age.value += dt;
    if (this.arc) {
      const u = Math.min(1,age/(this.followsSlide ? this.duration : .45));
      this.arc.material.opacity = 1-u*u;
      this.arc.scale.setScalar(.85+.65*u);
      const stride = this.followsSlide ? winterStride : summerStride;
      this.arc.geometry.setDrawRange(0,Math.ceil(Math.min(1,.2+u*3)*80)*stride);
      this.arc.visible = u<1;
    }
    return age < this.duration;
  }
  dispose() {
    for (const mesh of [this.mesh,this.arc]) if (mesh) {
      mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose();
    }
  }
}
