import * as T from 'three';
import type { Vec3 } from '../../core/math';
import type { BarredGate, CharacterView } from '../../core/contract';

const vertexShader = `
uniform float clock, release;
varying vec2 sheet;
varying vec3 point;
void main(){
  vec3 p=position;
  sheet=uv;
  float wave=sin(uv.x*0.73+uv.y*.37+clock*.75);
  p.xz += normal.xz * (.09*wave+.06*sin(uv.x*1.7-clock*.58+uv.y*.8)+release*release*(.7+wave*.6));
  p.y += release*(.6+wave*.4);
  point=p;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;

// Metres of paper along and up the curtain. The two ends meet after 96 units.
const fragmentShader = `
uniform float clock, release, visibility, top;
uniform vec4 impact;
uniform mat4 modelMatrix;
varying vec2 sheet;
varying vec3 point;
float hash(vec2 p){
  vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
float ink(vec2 p){
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
void main(){
  float x=sheet.x,y=sheet.y,t=clock;
  float drift=sin(x*.392699+t*.59-y*.38)+.55*sin(x*.785398-t*.47+y*.21);
  float u=x+drift*.39-y*.21;
  float wash=ink(vec2(u*.81,y*.27-t*.24));
  float brush=ink(vec2(u*3.4+wash,y*.36-t*.36));
  #ifdef SMALL
    float hairs=brush;
  #else
    float hairs=ink(vec2(u*22.+wash*5.,y*.82-t*.6));
  #endif
  float grain=wash*.59+brush*.29+hairs*.12;
  float foot=1.-smoothstep(.15,3.8,y-grain*1.5);
  float edge=1.-smoothstep(4.9,8.9,y-grain*5.-drift*.63);
  vec2 eye=cameraPosition.xz-modelMatrix[3].xz-point.xz;
  float facing=smoothstep(-.07,.30,dot(normalize(point.xz),normalize(eye))+.22*(.5-grain));
  float cut=smoothstep(.0,.15,grain*.63+.3+.14*drift+.15*sin(x*.72+y*.7)-release*1.21);
  float ridge=abs(y-.54-.39*drift-wash*.45);
  float silk=1.-smoothstep(.018,.13,ridge+(.5-hairs)*.08);
  float wisp=smoothstep(.59,.83,grain);
  float a=.062+.15*grain+foot*(.13+.28*grain)+wisp*.39+silk*.38;
  vec3 c=mix(vec3(.094,.018,.215),vec3(.59,.105,.65),smoothstep(.28,.69,grain));
  c=mix(c,vec3(1.,.34,.61),min(1.,silk+wisp*.72+foot*.17));
  float d=length(point-impact.xyz);
  float flare=(1.-smoothstep(0.,.66,impact.w))*(1.-smoothstep(.1,2.8,d))*(.48+.52*(1.-smoothstep(.03,.29,abs(d-impact.w*4.+.19*(grain-.5)))));
  c=mix(c,vec3(1.,.68,.84),flare);
  // A few fine threads above the wash, tapering into the actual collision ceiling.
  // Impacts are independent of the dry brush mask, including in gaps between threads.
  float thread=1.-smoothstep(.008,.065,abs(fract(u*.72+.25*wash)-.5));
  float trace=thread*(.07+.24*brush)*smoothstep(0.,1.6,top-y);
  float pigment=mix(trace,a,edge);
  c=mix(vec3(1.,.31,.72),c,max(edge,min(1.,flare*2.)));
  gl_FragColor=vec4(c,min(.93,pigment+flare)*facing*visibility*max(cut*(1.-release),release*foot*.47));
  #include <colorspace_fragment>
}`;

export class PeonyWard {
  readonly root = new T.Group();
  private readonly uniforms = {
    top: { value: 0 },
    clock: { value: 0 },
    release: { value: 0 },
    visibility: { value: 1 },
    impact: { value: new T.Vector4(0, 0, 0, 10) },
  };
  private broken = Infinity;
  private hit = -Infinity;
  private readonly petals: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private readonly silk: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private readonly paper: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  private constructor(
    readonly centre: Vec3,
    readonly radius: number,
    small: boolean,
    readonly gate: BarredGate,
    private readonly height: number,
  ) {
    this.root.position.copy(centre);
    this.uniforms.top.value = height;
    this.root.name = 'Peony ward';
    this.root.visible = false;
    const n = small ? 64 : 128,
      rows = small ? 8 : 16;
    const g = new T.PlaneGeometry(1, 1, n, rows),
      { position, normal, uv } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      const u = uv.getX(i),
        a = u * 2 * Math.PI,
        h = uv.getY(i) * (height + 1) - 1;
      const x = Math.sin(a),
        z = Math.cos(a),
        r = this.r(a);
      position.setXYZ(i, x * r, h, z * r);
      normal.setXYZ(i, x, 0, z);
      uv.setXY(i, u * 96, h);
    }
    this.paper = new T.Mesh(
      g,
      new T.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader,
        fragmentShader,
        defines: small ? { SMALL: 1 } : {},
        transparent: true,
        depthWrite: false,
      }),
    );
    this.paper.renderOrder = -3;
    this.petals = this.strips(small ? 54 : 172, 1);
    this.silk = this.strips(2, 36);
    this.root.add(this.paper, this.petals, this.silk);
  }
  // Round each corner back a little, keeping the scalloped wash close to the collision line.
  private r(a: number) {
    return this.radius + 0.36 - 0.36 * Math.cos(8 * a);
  }
  private strips(count: number, steps: number) {
    const g = new T.BufferGeometry(),
      index: number[] = [],
      colors: number[] = [];
    for (let k = 0; k < count; k++)
      for (let j = 0; j <= steps; j++) {
        const i = colors.length / 3;
        if (j < steps) index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
        colors.push(...(k % 3 === 0 ? [0.44, 0.044, 0.41] : [0.97, 0.23, 0.53]), 1, 0.65, 0.79);
      }
    g.setIndex(index);
    g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(colors.length), 3).setUsage(T.DynamicDrawUsage));
    const m = new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        vertexColors: true,
        forceSinglePass: true,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = -2;
    return m;
  }
  private open = false;
  static fromGate(scene: T.Scene, gate: BarredGate, small: boolean) {
    const bounds = new T.Box3();
    for (const b of gate.bar) {
      bounds.expandByPoint(new T.Vector3().copy(b.min));
      bounds.expandByPoint(new T.Vector3().copy(b.max));
    }
    const centre = bounds.getCenter(new T.Vector3());
    centre.y = bounds.min.y + 0.7; // bury the lower wash in the meadow
    const radius = Math.min(bounds.max.x - centre.x, bounds.max.z - centre.z);
    const ward = new PeonyWard(centre, radius, small, gate, bounds.max.y - centre.y);
    scene.add(ward.root);
    return ward;
  }
  lift() {
    this.open = true;
    this.root.visible = false;
  }
  rewind(shut: number[]) {
    // A death during the one-second tear can reset the fight before any lift was emitted.
    if (!this.open || shut.includes(this.gate.id)) this.reset();
  }
  step(time: number, eye: Vec3, player: Vec3 | undefined, views: readonly CharacterView[]) {
    if (this.open) return;
    if (Math.abs(eye.z - this.centre.z) >= 86 || Math.abs(eye.x - this.centre.x) >= 86) {
      this.root.visible = false;
      return;
    }
    const keeper = views.find((v) => v.id === this.gate.only?.[0]);
    if (keeper && keeper.hp <= 0) this.breakAt(time);
    if (player) this.contact(player, time);
    this.update(time, eye, keeper?.pos);
  }
  breakAt(time: number) {
    this.broken = Math.min(time, this.broken);
  }
  reset() {
    this.open = false;
    this.broken = Infinity;
    this.hit = -Infinity;
    this.touching = false;
  }
  private touching = false;
  /** Use the actual stepped diagonals for contacts, not the rounded painted edge. */
  private nearBar(p: Vec3, margin: number) {
    if (this.open || Math.abs(p.x - this.centre.x) > this.radius + margin || Math.abs(p.z - this.centre.z) > this.radius + margin)
      return false;
    for (const { min, max } of this.gate.bar) {
      const x = Math.max(0, min.x - p.x, p.x - max.x),
        z = Math.max(0, min.z - p.z, p.z - max.z);
      if (x * x + z * z <= margin * margin) return true;
    }
    return false;
  }
  contact(feet: Vec3, time: number) {
    const h = feet.y - this.centre.y;
    const now = h >= -1.5 && h <= this.height && this.nearBar(feet, this.touching ? 0.86 : 0.52);
    if (now && !this.touching) this.strike({ x: feet.x, y: Math.min(feet.y + 1, this.centre.y + this.height), z: feet.z }, time);
    this.touching = now;
  }
  projectile(p: Vec3, time: number) {
    const h = p.y - this.centre.y;
    if (h >= -0.7 && h <= this.height && this.nearBar(p, 0.24)) this.strike(p, time);
  }
  strike(p: Vec3, time: number) {
    this.hit = time;
    this.uniforms.impact.value.set(p.x - this.centre.x, p.y - this.centre.y, p.z - this.centre.z, 0);
  }
  update(t: number, eye: Vec3, keeper?: Vec3) {
    const c = this.centre,
      d = Math.hypot(eye.x - c.x, eye.z - c.z, eye.y - c.y),
      b = Math.min(0.92, Math.max(0, t - this.broken));
    this.root.visible = d < 86 && !this.open;
    if (!this.root.visible) return;
    const fade = Math.min(1, (86 - d) / 18);
    this.uniforms.clock.value = t;
    this.uniforms.release.value = b;
    this.uniforms.visibility.value = fade;
    this.uniforms.impact.value.w = Math.min(1, Math.max(0, t - this.hit));
    const p = this.petals.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 4) {
      const a = i * 2.39996 + t * 0.055 + 0.035 * Math.sin(i + t),
        x = Math.sin(a),
        z = Math.cos(a),
        s = Math.sin(i * 31.67),
        w = 0.073 + 0.042 * s;
      const h = (i * 0.737 + t * (0.55 + 0.28 * s)) % 11,
        r = this.r(a) + 0.26 + 0.29 * Math.sin(t + i) + b * (5 + 2 * s);
      const y = h + b * (2 + 2 * s) - 2 * b * b,
        l = w * Math.min(1, 11 - h, h) * Math.cos(t * 2 + i),
        k = w * 0.84;
      p.setXYZ(i, x * r - z * l * 1.23, y - k, z * r + x * l * 1.23);
      p.setXYZ(i + 1, x * r + z * l * 0.11, y + w * 0.73, z * r - x * l * 0.11);
      p.setXYZ(i + 2, x * r + z * l * 0.46, y - w * 0.15, z * r - x * l * 0.46);
      p.setXYZ(i + 3, x * r + z * l * 0.87, y + k, z * r - x * l * 0.87);
    }
    p.needsUpdate = true;
    this.petals.material.opacity = 0.87 * fade * (1 - b * b);
    this.silk.visible = !!keeper && b === 0;
    if (!this.silk.visible || !keeper) return;
    const dx = keeper.x - c.x,
      dz = keeper.z - c.z,
      dy = keeper.y - c.y + 1.23,
      a = Math.atan2(dx, dz),
      q = this.silk.geometry.attributes.position;
    for (let k = 0; k < 2; k++)
      for (let j = 0; j <= 36; j++) {
        const f = j / 36,
          arc = Math.sin(f * Math.PI),
          angle = a + (k ? -0.24 : 0.25),
          r = this.r(angle) - 0.01;
        const x = dx * f + Math.sin(angle) * r * (1 - f),
          z = dz * f + Math.cos(angle) * r * (1 - f);
        const y = dy * f + (k ? 2.5 : 4.4) * (1 - f) + arc * (0.47 * Math.sin(f * 7 - t * 1.3 + k) - 0.7),
          w = (k ? 0.019 : 0.034) * (0.89 + 0.33 * Math.cos(t * 4 - f * 19));
        const i = 2 * (k * 37 + j);
        q.setXYZ(i, x, y - w, z);
        q.setXYZ(i + 1, x, y + w, z);
      }
    q.needsUpdate = true;
    this.silk.material.opacity = 0.88 * fade;
  }
  dispose() {
    this.root.removeFromParent();
    for (const m of [this.paper, this.petals, this.silk]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
