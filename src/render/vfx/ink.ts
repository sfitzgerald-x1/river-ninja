import * as T from 'three';
import { Rng } from '../../core/math';
import { glint, streak } from './brush';

// Stamp values also classify the ballistic particles; only soft washes, highlights and spills need masks.
export const enum Stamp { Bead, Brush, Mist, Star, Ghost, Spill, Shard, Spark }
const tau = Math.PI * 2;

function paper(w: number, h: number) {
  const sheet = document.createElement('canvas');
  sheet.width = w; sheet.height = h;
  return sheet.getContext('2d')!;
}

function spatter(c: CanvasRenderingContext2D, rand: Rng, radius: number, beads: number) {
  c.beginPath();
  for (let i = 0; i < 64; i++) {
    const a = i / 64 * tau, d = radius * rand.range(0.77, 1.14);
    c.lineTo(d * Math.cos(a), d * Math.sin(a));
  }
  c.fill();
  for (let i = 0; i < beads; i++) {
    const a = rand.next() * tau, d = rand.range(radius, 116);
    c.beginPath(); c.arc(d * Math.cos(a), d * Math.sin(a), rand.range(1, 4) * (1 - d / 125) * 4, 0, tau); c.fill();
  }
}

function atlas() {
  const c = paper(1024, 512), rand = new Rng(227);
  for (let tile = 0; tile < 8; tile++) {
    c.save(); c.translate((tile % 4) * 256 + 128, 128 + (tile >> 2) * 256);
    c.beginPath(); c.rect(-123, -123, 246, 246); c.clip(); c.fillStyle = 'white';
    switch (tile) {
      case Stamp.Brush: c.translate(-118, 24); streak(c, 235, 111, 'white'); break;
      case Stamp.Mist:
        for (let i = 0; i < 130; i++) {
          const r = rand.range(16, 54), a = rand.next() * tau, d = rand.next() * (119 - r);
          const x = d * Math.cos(a), y = d * Math.sin(a);
          const g = c.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, 'rgba(255,255,255,0.11)'); g.addColorStop(1, 'rgba(255,255,255,0)');
          c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
        }
        break;
      case Stamp.Star: glint(c, 0, 0, 107, 'white'); break;
      case Stamp.Spill:
        spatter(c, rand, 39, 82);
        for (let i = 0; i < 17; i++) {
          c.rotate(rand.next() * tau); streak(c, rand.range(44, 122), rand.range(2, 17), 'white', i * 31);
        }
        break;
    }
    c.restore();
  }
  return new T.CanvasTexture(c.canvas);
}

/** Longitudinal dry-brush mask. The two pressure lobes and the gaps between hairs survive minification. */
function pull() {
  const c = paper(1024, 256), rand = new Rng(6471);
  c.fillStyle = 'white';
  for (let i = 0; i < 146; i++) {
    const core = i < 2, scratch = i > 86 && i % 4 === 0;
    const a = core ? 0 : rand.next() * 0.86, b = core ? 1 : Math.min(1, a + rand.range(0.035, 0.59));
    const offset = core ? 0 : rand.range(-106, 108), bend = rand.range(-24, 24);
    const w = i === 0 ? 58 : i === 1 ? 71 : 0.7 + rand.next() ** 3 * 6;
    c.globalCompositeOperation = scratch ? 'destination-out' : 'source-over';
    c.globalAlpha = i === 0 ? 1 : i === 1 ? 0.38 : rand.range(0.32, 0.92);
    c.beginPath();
    for (let j = -1; j <= 1; j += 2) {
      for (let k = 0; k <= 90; k++) {
        const f = j < 0 ? k / 90 : 1 - k / 90, u = a + f * (b - a);
        const pressure = Math.pow(Math.sin(Math.PI * u), 0.72) * (0.72 + 0.58 * u);
        const tooth = rand.range(-1, 1) * (core ? 5 : 1);
        c.lineTo(u * 1024, 127 + pressure * (offset + j * (w + tooth) * (core ? 1 : 4 * f * (1 - f))) + bend * (1 - f));
      }
    }
    c.fill();
  }
  c.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 330; i++) {
    c.globalAlpha = rand.range(0.4, 1); c.beginPath();
    c.arc(rand.range(15, 974), rand.range(7, 248), 0.5 + rand.next() ** 5 * 4, 0, tau); c.fill();
  }
  return new T.CanvasTexture(c.canvas);
}

// A closed, lenticular cross section, sampled along the sweep. The UV length is
// mapped to angle in the vertex shader. Both ends taper to points, not cut planes.
function sweepGeometry() {
  const g = new T.PlaneGeometry(1, 1, 72, 10);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i), theta = uv.getY(i) * tau;
    const pressure = Math.pow(Math.sin(Math.PI * u), 0.61);
    const y = 0.5 * Math.cos(theta);
    p.setXYZ(i, u, pressure * y, pressure * (0.24 * Math.sin(theta) - 0.61 * y));
    uv.setY(i, 0.5 + y);
  }
  return g;
}

type Kind = 'ribbons' | 'stamps' | 'decals' | 'drops';
// Instance transforms carry the event's world basis; no CPU vertex regeneration during a sweep.
export class Batch {
  readonly mesh: T.InstancedMesh<T.BufferGeometry, T.ShaderMaterial>;
  private params: T.InstancedBufferAttribute;
  private texture?: T.Texture;
  // Decals borrow the air stamps' atlas. Only the batch that painted it owns its lifetime.
  constructor(scene: T.Scene, readonly capacity: number, kind: Kind, stamps?: Batch) {
    const ribbon = kind === 'ribbons', drop = kind === 'drops';
    if (ribbon) this.texture = pull();
    else if (kind === 'stamps') this.texture = atlas();
    const geometry = ribbon ? sweepGeometry() : drop ? new T.IcosahedronGeometry(0.5) : new T.PlaneGeometry();
    this.params = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('params', this.params);
    const material = new T.ShaderMaterial({
      transparent: true, depthWrite: ribbon || drop, side: T.DoubleSide, forceSinglePass: true, toneMapped: false,
      uniforms: { brush: { value: stamps?.texture ?? this.texture } },
      vertexShader: `
        attribute vec4 params;
        varying vec4 dye;
        varying vec2 st;
        varying vec3 world;
        void main() {
          dye = vec4(instanceColor, params.x);
          ${drop ? `
          st = vec2(0.);
          vec3 p = position;
          if (params.y == ${Stamp.Shard}.) p.z += p.x * .48 + .23 * abs(p.y);
          else if (params.y == ${Stamp.Bead}.) p.yz *= 1. + p.x;` : ribbon ? `
          st = uv;
          float angle = params.y + params.z * uv.x;
          float r = 1. - (.5 - position.y) * params.w;
          vec3 p = vec3(r*cos(angle), r*sin(angle), position.z);` : `
          vec2 tile = vec2(mod(params.y,4.), 1.-floor(params.y/4.));
          st = (tile + mix(vec2(.01),vec2(.99),uv)) * vec2(.25,.5);
          vec3 p = position;`}
          world = (modelMatrix * instanceMatrix * vec4(p, 1.)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
        }`,
      fragmentShader: `
        uniform sampler2D brush;
        varying vec4 dye;
        varying vec2 st;
        varying vec3 world;
        void main() {
          vec3 col = dye.rgb;
          ${drop || ribbon ? `
          // Derivatives follow the bent surface, including mirrored swings and nonuniform scales.
          vec3 n = normalize(cross(dFdx(world), dFdy(world)));
          vec3 v = normalize(cameraPosition - world);
          vec3 sun = normalize(vec3(-.7,1.,-.46));
          float wet = pow(max(0.,dot(n,normalize(v+sun))), 22.);
          float edge = pow(1. - clamp(dot(v,n),0.,1.), 3.);
          col *= .67 + .58 * max(0.,dot(n,sun));
          col += vec3(.62,.76,.98) * (.15*wet + .078*edge);` : ''}
          float a = ${drop ? '1.' : 'texture2D(brush, st).a'} * dye.a;
          if (a < ${ribbon ? '.11' : '.006'}) discard;
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new T.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.setColorAt(0, new T.Color());
    this.mesh.instanceColor!.setUsage(T.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.mesh.renderOrder = stamps ? 5 : ribbon ? 6 : drop ? 7 : 8;
    this.mesh.name = `Ink ${kind}`;
    scene.add(this.mesh);
  }

  add(m: T.Matrix4, color: T.Color, alpha: number, a: number, b = 0, c = 0) {
    if (this.mesh.count >= this.capacity || alpha <= 0) return;
    const i = this.mesh.count++;
    this.mesh.setMatrixAt(i, m); this.mesh.setColorAt(i, color);
    this.params.setXYZW(i, alpha, a, b, c);
  }
  flush() {
    this.mesh.visible = this.mesh.count > 0;
    if (!this.mesh.visible) return;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = this.params.needsUpdate = true;
  }
  dispose() {
    this.mesh.removeFromParent(); this.mesh.dispose(); this.mesh.material.dispose();
    this.mesh.geometry.dispose(); this.texture?.dispose();
  }
}
