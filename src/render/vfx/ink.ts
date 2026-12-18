import * as T from 'three';
import { Rng } from '../../core/math';
import { glint, streak } from './brush';

// Eight separate masks share a single draw call, including camera-facing sprites and ground stamps.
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
      case Stamp.Bead: spatter(c, rand, 87, 11); break;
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
      case Stamp.Ghost:
        // Crouched runner with ink streaming off the trailing foot, hood and scarf.
        c.fill(new Path2D('M7 -51 Q-33 -91 26 -112 Q94 -120 67 -64 L49 -47 87 -21 118 -42 97 -7 72 1 45 -8 24 27 86 35 64 94 85 102 43 109 49 62 0 58 -55 97 -117 115 -87 84 -67 78 -38 34 -57 42 -29 -14 -82 14 -65 -14 -12 -54 Z'));
        c.translate(-120, -99); c.rotate(0.32); streak(c, 170, 32, 'white');
        c.rotate(-0.29); c.translate(0, 96); streak(c, 168, 20, 'white'); break;
      case Stamp.Spill:
        spatter(c, rand, 39, 82);
        for (let i = 0; i < 17; i++) {
          c.rotate(rand.next() * tau); streak(c, rand.range(44, 122), rand.range(2, 17), 'white', i * 31);
        }
        break;
      case Stamp.Shard: c.fill(new Path2D('M-114 -21L-36 -95L112 7L-35 54L-92 98Z')); break;
      case Stamp.Spark: c.fill(new Path2D('M-121 0L71 -74L122 0L71 74Z')); break;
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

// Each instance either bends a subdivided strip about its local Z axis or selects a sprite tile.
// Instance transforms carry the event's world basis; no CPU vertex regeneration during a sweep.
export class Batch {
  readonly mesh: T.InstancedMesh<T.PlaneGeometry, T.ShaderMaterial>;
  private params: T.InstancedBufferAttribute;
  private texture?: T.Texture;
  // Decals borrow the air stamps' atlas. Only the batch that painted it owns its lifetime.
  constructor(scene: T.Scene, readonly capacity: number, ribbon: boolean, stamps?: Batch) {
    if (!stamps) this.texture = ribbon ? pull() : atlas();
    const geometry = new T.PlaneGeometry(1, 1, ribbon ? 80 : 1, 1);
    this.params = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('params', this.params);
    const material = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true, toneMapped: false,
      uniforms: { brush: { value: stamps?.texture ?? this.texture } },
      vertexShader: `
        attribute vec4 params;
        varying vec4 dye;
        varying vec2 st;
        void main() {
          dye = vec4(instanceColor, params.x);
          ${ribbon ? `
          st = uv;
          float angle = params.y + params.z * uv.x;
          float r = 1. - (1. - uv.y) * params.w;
          vec3 p = vec3(r*cos(angle), r*sin(angle), -position.y);` : `
          vec2 tile = vec2(mod(params.y,4.), 1.-floor(params.y/4.));
          st = (tile + mix(vec2(.01),vec2(.99),uv)) * vec2(.25,.5);
          vec3 p = position;`}
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.);
        }`,
      fragmentShader: `
        uniform sampler2D brush;
        varying vec4 dye;
        varying vec2 st;
        void main() {
          float a = texture2D(brush, st).a * dye.a;
          if (a < .006) discard;
          gl_FragColor = vec4(dye.rgb, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new T.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.setColorAt(0, new T.Color());
    this.mesh.instanceColor!.setUsage(T.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    this.mesh.renderOrder = stamps ? 5 : ribbon ? 6 : 7;
    this.mesh.name = stamps ? 'Ink decals' : ribbon ? 'Ink ribbons' : 'Ink stamps';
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
