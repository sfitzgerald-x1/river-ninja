import * as T from 'three';
import type { CharacterView, GameEvents, Solid } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';

// A single cinematic batch. No combat stamps, emitters or persistent decals.
// Each card carries its birth time; the three rims share the same clock.
const vertexShader = /* glsl */ `
  attribute vec4 origin, motion, pigment, shape;
  uniform float age;
  varying vec2 at;
  varying vec4 tint;
  flat varying int kind;
  void main() {
    float t = age - origin.w, u = t / motion.w;
    if (u < 0. || u >= 1.) { gl_Position = vec4(2.,2.,2.,1.); return; }
    kind = int(shape.w); at = position.xy * 2.; tint = pigment;
    tint.a *= 1. - smoothstep(.52, 1., u);
    vec3 p = origin.xyz + motion.xyz * (t * (1. - .37*u));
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
    vec4 eye = viewMatrix * vec4(p,1.);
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
  constructor(scene: T.Scene, cue: GameEvents['bossEntranceCue'] | {id: 'slide'; pos: Vec3; seconds?: never}, solids: readonly Solid[] = []) {
    const point = cue.pos;
    const g = new T.InstancedBufferGeometry();
    g.setIndex([0,1,2,0,2,3]);
    g.setAttribute('position',new T.Float32BufferAttribute([-.5,-.5,0,.5,-.5,0,.5,.5,0,-.5,.5,0],3));
    const origin: number[] = [], motion: number[] = [], pigment: number[] = [], shape: number[] = [];
    const random = new Rng(245), range = (a: number,b: number) => random.range(a,b);
    const color = new T.Color(), greens = [0x347338, 0x729f31, 0x476a19, 0x9cbb46];
    function card(kind: number, x: number,y: number,z: number, delay: number, vx: number,vy: number,vz: number, life: number, rgb: number, alpha: number, w: number,h: number, angle: number) {
      origin.push(x,y,z,delay); motion.push(vx,vy,vz,life); shape.push(w,h,angle,kind);
      color.setHex(rgb); pigment.push(color.r,color.g,color.b,alpha);
    }
    // The actual lifted cylinders have staggered centres and different radii.
    if (cue.id === 'garden-samurai') solids.filter(s => s.tag === 'summer-tower').sort((a,b) => b.box.max.y-a.box.max.y).forEach(({box:{min,max}}, tier) => {
      const cx = (min.x+max.x)/2, cz = (min.z+max.z)/2, radius = (max.x-min.x)/2;
      for (let i=0; i<180; i++) {
        const angle = (i + random.next()) * 2*Math.PI/180, dx = Math.cos(angle), dz = Math.sin(angle);
        const x = cx + dx*(radius+.06), z = cz + dz*(radius+.06);
        const leaf = i%3 !== 0, size = leaf ? range(.21,.43) : range(.75,1.6), speed = range(3,8);
        const nearBlade = (x-point.x)**2 + (z-point.z)**2 < 1.8;
        card(leaf ? 0 : 1, x,max.y+.04,z, .12*tier, dx*speed,nearBlade ? -.6 : range(-.6,1.55),dz*speed,
          range(leaf ? .65 : .43,1-.12*tier), leaf ? greens[i%4] : 0xdbc8a3, leaf ? 1 : .46,
          size*(leaf ? .58 : 1),size*(leaf ? 1 : .57),range(-3,3));
      }
    });
    if (cue.id === 'slide') {
      // One fixed pool per sliding ronin. Birth positions are filled along his
      // actual path, never extrapolated past the ending pose.
      this.duration = 1.52;
      this.last = { ...point };
      for (let i=0; i<480; i++) {
        const side = i%2 ? -1 : 1, mist = i%5 === 0, size = mist ? range(.55,1.1) : range(.025,.11);
        card(mist ? 1 : 2, 0,0,0,10,range(-2,.4),range(1,5),range(.6,3)*side,range(.25,.55),
          i%3 ? 0xffffff : 0xc2dff2,mist ? .55 : 1,size,size,0);
      }
    } else if (cue.id === 'garden-sorceress') {
      this.duration = cue.seconds ?? 1.6;
      const colors = [0x792b19,0xa3230e,0xdc3210,0xe7500d,0xff7810,0xffad1a,0xf4b442];
      // A rolling curtain, irregular and low. No combat crest, ground stripe or hit logic.
      for (let i=0; i<2600; i++) {
        const side = range(-1,1), stray = i%7 === 0, size = range(.16,.49), life = range(.75,1)*this.duration;
        // Break the crest into scallops, with a few loose leaves escaping its ends.
        const ridge = 2.05-.85*side**4+.24*Math.sin(8*side)+.13*Math.cos(13*side);
        const height = range(.12,ridge), speed = (stray ? range(5,13) : range(8,11)) - 2.1*side*side;
        card(3, point.x+side*range(2.5,3.1), point.y+height, point.z+range(-.55,.55),0,
          side*(stray ? range(3,7) : 3),stray ? range(-.3,2.1) : range(-.15,.5),speed,life,colors[i%colors.length],1,size,size,range(-3,3));
      }
    } else {
      const winter = cue.id === 'garden-ronin';
      this.arc = bladeArc(point,winter);
      scene.add(this.arc);
      if (winter) { this.duration = .45; this.followsSlide = true; }
    }
    for (const [name,data] of Object.entries({origin,motion,pigment,shape})) g.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(data),4));
    g.instanceCount = origin.length/4;
    const mat = new T.ShaderMaterial({ vertexShader,fragmentShader,uniforms:{age:{value:0}},transparent:true,depthWrite:false });
    this.mesh = new T.Mesh(g,mat); this.mesh.name = cue.id + ' entrance wind'; this.mesh.frustumCulled = false;
    if (g.instanceCount) scene.add(this.mesh);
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
    this.mesh.material.uniforms.age.value = s;
  }
  advance(dt: number, views?: readonly Slider[]) {
    // The two cuts cross. Bind once by slide time, not nearest position; a
    // crossing must never transfer the blade to the other ronin.
    if (this.arc && this.followsSlide && views) {
      for (const v of views) {
        if (v.winterEntranceS === undefined || (this.swordsman !== undefined ? v.id !== this.swordsman : Math.abs(v.winterEntranceS-.4) > .15)) continue;
        this.swordsman = v.id;
        if (this.previous) this.arc.position.sub(this.previous).add(v.pos);
        else this.previous = { ...v.pos };
        Object.assign(this.previous,v.pos);
        this.arc.rotation.y = v.yaw;
        break;
      }
    }
    const age = this.mesh.material.uniforms.age.value += dt;
    if (this.arc) {
      const u = Math.min(1,age/.45);
      this.arc.material.opacity = 1-u*u;
      this.arc.scale.setScalar(.85+.65*u);
      this.arc.geometry.setDrawRange(0,Math.ceil(Math.min(1,.2+u*3)*80)*18);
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

/** Three tapered brush tracks, sharing one sweep: ink body, paper edge and a loose wake. */
function bladeArc(point: Vec3, winter: boolean) {
  const pos: number[] = [], rgb: number[] = [], indices: number[] = [];
  for (let i=0; i<=80; i++) {
    const u = i/80, a = (u-.5)*3.15, pressure = Math.sin(Math.PI*u);
    for (let j=0; j<3; j++) {
      const k = pos.length/3, shade = j ? .96 : .009;
      for (const edge of [-1,1]) {
        const radius = (winter ? 1.45 : 2.15) + .15*j + edge*pressure*(j ? .026 : .13);
        pos.push(Math.sin(a)*radius, .38*Math.sin(a)+edge*pressure*(j ? .024 : .084), (Math.cos(a)-.45)*radius);
        rgb.push(shade,shade,shade);
      }
      if (i) indices.push(k-6,k-5,k,k,k-5,k+1);
    }
  }
  const g = new T.BufferGeometry(); g.setIndex(indices);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3)); g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  const m = new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,depthWrite:false}));
  m.position.copy(point); m.rotation.y = winter ? Math.PI/2 : Math.atan2(-57.4,18.1);
  return m;
}
