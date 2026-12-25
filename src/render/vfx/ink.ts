import * as T from 'three';
import { Rng } from '../../core/math';
import { inkUniforms, inkWash } from '../ink';
import { crescent, glint, streak } from './brush';

// Stamp values also classify the ballistic particles; only soft washes, highlights and spills need masks.
// Volume-only particles leave atlas space for the phantom tear and the player's brush and seal.
// Stroke shares Spark's tile: Spark only ever draws as a drop (its tile in the stamp atlas was blank), Stroke only as a
// stamp — the body of a long brush stroke, untapered, so segments laid end to end read as one stroke.
export const enum Stamp { Bead, Brush, Mist, Star, Ghost, Spill, Shard, Spark, Rift = Ghost, Rise = Bead, Seal = Shard, Stroke = Spark, Orb = 8 }
const tau = Math.PI * 2;
/** A flat stamp's third number: the drop ends below in a round heel, not in the brush's blunt one (a small flame seen from near, on a phone). */
export const ROUND = 7;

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

/** A heavy downstroke, bent bristles and spatters pulled along its flanks. */
function rift(c: CanvasRenderingContext2D) {
  const rand = new Rng(1044);
  for (let i = 0; i < 68; i++) {
    const edge = i % 2 ? 1 : -1;
    const from = i ? rand.range(0, 0.48) : 0, end = i ? rand.range(0.63, 1) : 1;
    const rake = i ? rand.range(0.65, 1.53) * edge : 0;
    const width = i ? rand.range(0.003, 0.095) : 0.93;
    const bend = rand.range(-22, 22);
    c.globalAlpha = i ? rand.range(0.46, 1) : 1;
    c.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      for (let j = 0; j <= 48; j++) {
        const u = (side < 0 ? j : 48 - j) / 48, t = from + u * (end - from);
        const pressure = 4 * t * (1 - t);
        const x = 20 * Math.sin(6 * t) + pressure * (50 * rake + bend * (1 - t));
        c.lineTo(x + side * width * 54 * Math.sin(Math.PI * u) ** 1.17 + rand.range(-1.7, 1.7), 244 * t - 122);
      }
    }
    c.fill();
  }
  for (let i = 0; i < 130; i++) {
    c.beginPath(); c.arc(rand.range(-114, 114), rand.range(-105, 112), rand.range(0.5, 3.5), 0, tau); c.fill();
  }
}

/** Push a loaded brush up from the ground. Unlike the phantom's double-ended slit,
 * the stroke plants a broad heel and accelerates to a long hooked, split tip. */
function rise(c: CanvasRenderingContext2D) {
  const rand = new Rng(811);
  for (let i = 0; i < 96; i++) {
    const core = i === 0, dry = !core && i % 6 === 0;
    const x = core ? 0 : rand.range(-102, 102), w = core ? 65 : rand.range(0.4, 6);
    const start = core ? 0 : rand.range(0, 0.35), end = core ? 1 : rand.range(0.54, 1);
    c.globalCompositeOperation = dry ? 'destination-out' : 'source-over';
    c.globalAlpha = core ? 1 : rand.range(0.28, 1);
    c.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      for (let j = 0; j <= 36; j++) {
        const t = start + (end - start) * (side < 0 ? j : 36 - j) / 36;
        const bend = 55 * t ** 4 - 28 * Math.sin(Math.PI * t);
        const pressure = (0.73 + 2.7 * t) * (1 - t) ** 1.56;
        c.lineTo(bend + (x + side * w) * pressure + rand.range(-1.4, 1.4), 116 - 237 * t + rand.range(-2, 2));
      }
    }
    c.fill();
  }
}

/** The body of a loaded brush stroke, along x: a band filling 89 % of the tile's height or more (its gently ragged
 *  edges at ±110..118 of ±123), so a stamp of width w covers the middle 0.89·w whole; dry-brush streaks running its
 *  length (bristle gaps) and a few heavier bristle lines. Its two ends FADE over their last fifth (alpha 1 − s²), so
 *  segments overlapping by that much cross-fade into one continuous stroke, with no seam and no dark bar. */
export const STROKE_BODY = 110 / 123;
function strokeBody(c: CanvasRenderingContext2D, rand: Rng) {
  c.strokeStyle = 'white';
  c.beginPath();
  for (let x = -128; x <= 128; x += 8) c.lineTo(x, -114 + 3 * Math.sin(x * 0.07) + rand.range(-1, 1));
  for (let x = 128; x >= -128; x -= 8) c.lineTo(x, 114 + 3 * Math.sin(x * 0.05 + 1.3) + rand.range(-1, 1));
  c.closePath(); c.globalAlpha = 0.94; c.fill();
  // Dry splits: thin gaps along the stroke, some running its whole length, some breaking off.
  c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26; i++) {
    const y = rand.range(-104, 104), x0 = rand.next() < 0.5 ? -128 : rand.range(-128, 40), x1 = rand.next() < 0.5 ? 128 : rand.range(x0 + 40, 128);
    c.globalAlpha = rand.range(0.3, 0.75); c.lineWidth = rand.range(0.8, 3);
    c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y + rand.range(-3, 3)); c.stroke();
  }
  // Heavier bristles where the brush was loaded.
  c.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 10; i++) {
    const y = rand.range(-96, 96);
    c.globalAlpha = rand.range(0.3, 0.6); c.lineWidth = rand.range(1.5, 4);
    c.beginPath(); c.moveTo(-128, y); c.lineTo(128, y + rand.range(-2, 2)); c.stroke();
  }
  // The feathered ends: erase s² of the alpha over the last fifth at each end (the tile spans x ±123).
  c.globalCompositeOperation = 'destination-out'; c.globalAlpha = 1;
  for (const side of [-1, 1]) {
    const g = c.createLinearGradient(side * 74, 0, side * 123, 0);
    if (!g) continue; // (headless canvas stubs)
    for (let k = 0; k <= 6; k++) { const u = k / 6; g.addColorStop(u, `rgba(0,0,0,${(u * u).toFixed(3)})`); }
    c.fillStyle = g; c.fillRect(side < 0 ? -128 : 74, -128, 54, 256);
  }
  c.globalCompositeOperation = 'source-over'; c.fillStyle = 'white';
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
      case Stamp.Rift: rift(c); break;
      case Stamp.Rise: rise(c); break;
      case Stamp.Stroke: strokeBody(c, rand); break;
      case Stamp.Seal: crescent(c, 103, -1.3, 6.02, 32, 'white', 74); break;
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
/** Added to a clip's start to mark it exact (no pixel margin at its rays); the stamp shader decodes it. */
export const EXACT_CLIP = 1000;

/** Only the actual pigment of a warning gets priority, not the rectangle
 * around it. Two texels per stamp describe its inverse screen transform;
 * the ink passes sample the very same atlas as the camera-facing stamp. */
export class FlashWindows {
  readonly count = { value: 0 };
  readonly transforms: T.DataTexture;
  private readonly data: Float32Array;
  private readonly m = new T.Matrix4();
  private readonly size = new T.Vector2();
  private readonly depth = new T.WebGLRenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1) });
  private readonly canvasDepth = new T.WebGLRenderTarget(1, 1, { stencilBuffer: true,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedInt248Type, undefined, undefined, undefined, undefined, undefined, undefined, T.DepthStencilFormat) });
  readonly cover = { value: this.depth.depthTexture };
  ribbons?: T.InstancedMesh;
  dispose() { this.transforms.dispose(); this.depth.dispose(); this.canvasDepth.dispose(); }

  // Snapshot opaque scenery before the first attack core. Both ink passes
  // must see the same depth, not the depth written by the first pass.
  snapshot(renderer: T.WebGLRenderer) {
    if (!this.count.value) return;
    const src = renderer.getRenderTarget();
    if (src?.depthTexture) {
      this.depth.setSize(src.width, src.height);
      renderer.initRenderTarget(this.depth);
      renderer.copyTextureToTexture(src.depthTexture, this.depth.depthTexture!);
      renderer.setRenderTarget(src);
      this.cover.value = this.depth.depthTexture;
    } else {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const { x, y } = renderer.getDrawingBufferSize(this.size);
      const dst = src ? this.depth : this.canvasDepth;
      dst.setSize(src?.width ?? x, src?.height ?? y);
      renderer.setRenderTarget(dst);
      const read = src ? (renderer.properties.get(src) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer : null;
      // setRenderTarget binds FRAMEBUFFER (both bindings); Three caches
      // READ_FRAMEBUFFER separately, so bind the temporary read side directly.
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
      gl.blitFramebuffer(0, 0, dst.width, dst.height, 0, 0, dst.width, dst.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      renderer.setRenderTarget(src);
      this.cover.value = dst.depthTexture;
    }
  }
  constructor(capacity: number) {
    this.data = new Float32Array(8 * capacity);
    this.transforms = new T.DataTexture(this.data, 2, capacity, T.RGBAFormat, T.FloatType);
  }
  include(camera: T.PerspectiveCamera, stamps: T.InstancedMesh, first: number) {
    const params = stamps.geometry.getAttribute('params'), a = this.data;
    for (let i = first; i < stamps.count; i++) {
      stamps.getMatrixAt(i, this.m);
      const m = this.m.premultiply(camera.matrixWorldInverse).premultiply(camera.projectionMatrix).elements;
      // A billboard has constant clip w. Invert its two projected axes to
      // recover centred UVs even for narrow, rotated brush hairs.
      const w = m[15], det = m[0] * m[5] - m[1] * m[4];
      if (w < camera.near || w > camera.far || !det ||
          Math.abs(m[12]) > w + (Math.abs(m[0]) + Math.abs(m[4])) / 2 ||
          Math.abs(m[13]) > w + (Math.abs(m[1]) + Math.abs(m[5])) / 2) continue;
      const j = this.count.value++ * 8, k = w / det;
      a[j] = m[12] / w; a[j+1] = m[13] / w; a[j+2] = w; a[j+3] = params.getY(i);
      a[j+4] = m[5] * k; a[j+5] = -m[1] * k; a[j+6] = -m[4] * k; a[j+7] = m[0] * k;
    }
    if (this.count.value) this.transforms.needsUpdate = true;
  }
}

/** One upload record: three empties an attribute's `updateRanges` once they are sent, but never changes the records in it. */
export interface UploadRange { start: number; count: number }
/** Mark the first `count` numbers of `a` for upload, with its own `range` put back in the list: nothing is made. */
export function sendFirst(a: T.BufferAttribute, range: UploadRange, count: number) {
  range.start = 0; range.count = count;
  a.updateRanges.length = 0; a.updateRanges.push(range); a.needsUpdate = true;
}

/** The core pass keeps only pigment of at least .93, and no pigment is stronger than its stroke's own alpha: below this
 *  (a margin under .93 for the GPU's rounding) a stroke has no core at all. */
export const CORE_ALPHA = 0.92;

export class Batch {
  readonly mesh: T.InstancedMesh<T.BufferGeometry, T.ShaderMaterial | T.ShaderMaterial[]>;
  private params: T.InstancedBufferAttribute;
  // Flat stamps only: an optional angular clip in XZ about (x, z) = (cx, cz), keeping
  // [start, start + span]; span 0 draws everything. Fire tells end exactly at a wall's ray.
  private clip?: T.InstancedBufferAttribute;
  private texture?: T.Texture;
  // Decals borrow the air stamps' atlas. Only the batch that painted it owns its lifetime.
  private attack?: T.InstancedBufferAttribute;
  playerAttack = false;
  /** Volumes only: the pass of solid pigment, and the strongest alpha given to it this frame. */
  private readonly core?: T.ShaderMaterial;
  private peak = 0;
  private readonly streams: T.InstancedBufferAttribute[] = [];
  private readonly ranges: UploadRange[] = [];
  constructor(scene: T.Scene, readonly capacity: number, kind: Kind, stamps?: Batch, private readonly windows?: FlashWindows) {
    const ribbon = kind === 'ribbons', drop = kind === 'drops';
    if (ribbon) this.texture = pull();
    else if (kind === 'stamps') this.texture = atlas();
    const geometry = ribbon ? sweepGeometry() : drop ? new T.SphereGeometry(0.5, 10, 8).rotateZ(-Math.PI / 2) : new T.PlaneGeometry();
    this.params = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('params', this.params);
    const volume = ribbon || drop;
    if (windows) {
      this.attack = new T.InstancedBufferAttribute(new Uint8Array(capacity), 1).setUsage(T.DynamicDrawUsage);
      geometry.setAttribute('playerAttack', this.attack);
    }
    if (!volume) {
      this.clip = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage);
      geometry.setAttribute('clip', this.clip);
    }
    const makePass = (core: boolean) => {
      const mat = new T.ShaderMaterial({
        transparent: !core, depthWrite: core, side: drop ? T.FrontSide : T.DoubleSide, forceSinglePass: true, toneMapped: false,
        uniforms: { brush: { value: this.texture ?? stamps?.texture } },
        vertexShader: `
        attribute vec4 params;
        ${windows ? 'attribute float playerAttack; varying vec4 attackClip;' : ''}
        varying vec4 dye;
        varying vec2 st;
        varying vec3 world, rest;
        ${ribbon ? 'varying float wetPull;' : ''}
        ${volume ? '' : 'attribute vec4 clip; varying vec4 vClip, vRays; varying vec3 heel;'}
        void main() {
          dye = vec4(instanceColor, params.x);
          ${volume ? '' : `heel = vec3(uv, params.z == ${ROUND}. ? 1. : 0.);`}
          ${volume ? '' : 'vClip = clip; float s0 = clip.z > 500. ? clip.z - 1000. : clip.z; vRays = vec4(cos(s0), sin(s0), cos(s0 + clip.w), sin(s0 + clip.w));'}
          ${drop ? `
          st = vec2(position.x+.5, uv.x);
          vec3 p = position;
          // A round leading pool, drawn back to a hair by its velocity. Keep the UV seam closed.
          if (params.y == ${Stamp.Shard}.) {
            p.yz *= .75 - .86*abs(p.x); p.z += p.x * .48 + .23 * abs(p.y);
          } else {
            float bend = sin(params.z) * (.25 - p.x*p.x);
            p.yz *= (.93 + p.x*1.05) * (1.+.085*sin(18.*p.x+params.z));
            p.y += bend * .49;
          }` : ribbon ? `
          st = uv;
          float angle = params.y + params.z * uv.x;
          // The sign bit selects the wet sword pull without a second instance buffer.
          wetPull = params.w < 0. ? 1. : 0.;
          float width = abs(params.w);
          float r = 1. - (.5 - position.y) * width;
          float load = sin(uv.x*3.14159265);
          float wave = sin(uv.x*22.+width) + .44*sin(uv.x*58.);
          r += load * width * wave * .038;
          // On the wet pull curl the belly away from the blade tips. This keeps
          // the crescent legible even when seen along the attack plane.
          float curl = wetPull * load * (load * .33 - .13);
          vec3 p = vec3(r*cos(angle), r*sin(angle), position.z + curl + load*wave*.029);` : `
          vec2 tile = vec2(mod(params.y,4.), 1.-floor(params.y/4.));
          st = (tile + mix(vec2(.01),vec2(.99),uv)) * vec2(.25,.5);
          vec3 p = position;`}
          rest = position + vec3(0.,0.,${drop ? 'params.z' : '0.'});
          world = (modelMatrix * instanceMatrix * vec4(p, 1.)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
          ${windows ? 'attackClip = vec4(gl_Position.xyw, playerAttack);' : ''}
        }`,
        fragmentShader: `
        uniform sampler2D brush;
        ${windows ? `varying vec4 attackClip;
        uniform int flashCount;
        uniform highp sampler2D flashTransforms, flashAtlas, opaqueDepth;
        uniform mat4 projectionMatrix;
        bool coversFlash() {
          if (attackClip.w < .5 || flashCount == 0) return false;
          vec2 p = attackClip.xy / attackClip.z;
          vec2 dx = dFdx(p), dy = dFdy(p);
          float cover = texelFetch(opaqueDepth, ivec2(gl_FragCoord.xy), 0).r;
          for (int i = 0; i < flashCount; ++i) {
            vec4 mark = texelFetch(flashTransforms, ivec2(0,i), 0);
            if (attackClip.z >= mark.z) continue;
            float depth = .5 + .5 * (projectionMatrix[3].z / mark.z - projectionMatrix[2].z);
            if (depth > cover) continue;
            mat2 toUV = mat2(texelFetch(flashTransforms, ivec2(1,i), 0));
            vec2 uv = toUV * (p - mark.xy);
            if (any(greaterThan(abs(uv),vec2(.5)))) continue;
            vec2 tile = vec2(mod(mark.w,4.), 1.-floor(mark.w/4.));
            vec2 scale = vec2(.25,.5);
            vec2 at = (tile + .5 + .98 * uv) * scale;
            if (textureGrad(flashAtlas, at, scale*.98*(toUV*dx), scale*.98*(toUV*dy)).a >= .012) return true;
          }
          return false;
        }` : ''}
        ${volume ? inkWash : ''}
        varying vec4 dye;
        varying vec2 st;
        varying vec3 world, rest;
        ${ribbon ? 'varying float wetPull;' : ''}
        ${volume ? '' : 'varying vec4 vClip, vRays; varying vec3 heel;'}
        void main() {
          ${volume ? '' : `
          // Keep only the wedge [start, start + span] about the clip centre, in XZ. Signed distances
          // to the two bounding rays (no atan), with a margin of about a pixel: a fragment that
          // touches a boundary ray counts as outside, so nothing paints past a wall. An EXACT clip
          // (start encoded + 1000: wedges that tile, each side's neighbour another of them) has no
          // margin: every pixel centre falls in exactly one wedge, so their joins leave no seam.
          vec2 rel = world.xz - vClip.xy;
          float margin = vClip.z > 500. ? 0. : max(fwidth(world.x), fwidth(world.z));
          float fromStart = vRays.x * rel.y - vRays.y * rel.x, toEnd = vRays.z * rel.y - vRays.w * rel.x;
          bool inside = vClip.w <= 3.14159265
            ? fromStart >= margin && toEnd <= -margin
            : !(toEnd > -margin && fromStart < margin);
          if (vClip.w > 0. && !inside) discard;`}
          vec3 col = dye.rgb;
          float a = dye.a;
          ${volume ? `
          vec3 n = normalize(cross(dFdx(world), dFdy(world)));
          float facing = abs(dot(n,normalize(cameraPosition-world)));
          // Hairs run along the pull, not the view. Turbulence opens gaps in the outer wash.
          vec4 grain = texture2D(inkMap,vec2(.7*st.x,rest.y*.82+rest.z*.37));
          float load = grain.r*.44 + grain.g*.56;
          float light = .62+.26*dot(n,vec3(-.58,.75,-.31));
          col = loadInk(rest.yxz*vec3(.73,.87,.41), col, col*vec3(.41,.32,.38),light,1.-facing);
          ${ribbon ? `
          vec2 coord = st + vec2(0.,(load-.5)*.23);
          float pressure = texture2D(brush,coord).a;
          float bleed = texture2D(brush,vec2(st.x,.5+(st.y-.5)*.62)).a;
          float pigment = max(pressure*smoothstep(.16,.44,load),.17*bleed);
          if (wetPull > .5) {
            // At grazing angles the camera sees mainly the rim of the swept lens.
            // Carry ink around its sides, leaving broken bristles at the tail and tips.
            float pool = smoothstep(.014,.36,st.x) * (1.-smoothstep(.77,.996,st.x));
            float edge = abs(st.y-.5) + .14*(.5-load);
            float wet = 1.-smoothstep(.36,.56,edge);
            pigment = max(pigment, pool * mix(.39,1.,wet) * (.90+.10*pressure));
            float hair = abs(st.y-.795+.04*(load-.5)+.013*sin(st.x*12.));
            col = mix(col*.46, vec3(.81,.78,.69), (1.-smoothstep(.003,.025,hair))*smoothstep(.34,.62,load)*pool);
          }
          a *= pigment;
          if(dye.g > .72) a *= .7*smoothstep(.42,.67,load);
          ` : `
          float belly = 1.-pow(abs(2.*st.x-1.),2.);
          float wet = .35*belly + .65*facing + (load-.5)*.84;
          a *= mix(.11,1.,smoothstep(.22,.76,wet));
          `}
          // Only the densest pigment writes depth. Translucent hairs, ghosts and bleed never do.
          // Inside a flash, move the player's solid pigment into its existing
          // wash pass at FULL opacity. It still tests world depth, but no longer
          // writes depth over the later warning. No hole even behind a wall.
          ${windows ? 'bool shift = coversFlash();' : ''}
          ${core ? `if(a<.93${windows ? ' || shift' : ''}) discard; a=1.;`
            : windows ? 'if(a>=.93) { if(!shift) discard; a=1.; }' : 'if(a>=.93) discard;'}
          ` : `// Orb is below the atlas. Tear its trailing half into tongues inside the hit radius.
          if (st.y < 0.) {
            vec2 p = rest.xy * 2.;
            float tilt = .12 * sin(6. * p.y) + .05 * sin(13. * p.y);
            float x = p.x + tilt * (.5 + .5*p.y);
            float tip = .5 + .3*sin(15.*x + 2.*p.y) + .2*cos(32.*x);
            float r = length(vec2(x, p.y * (1. + .95 * max(0., p.y) * tip)));
            a *= 1. - smoothstep(.86, 1., max(length(p), r + .07*sin(11.*x + 7.*p.y)));
          } else a *= texture2D(brush, st).a;
          if (heel.z > .5 && heel.y < .3) a *= 1. - smoothstep(.86, 1.06, length(vec2((heel.x - .455) / .35, (.3 - heel.y) / .27)));`}
          if (a < .012) discard;
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
      });
      if (volume) Object.assign(mat.uniforms, inkUniforms(mat, 0.88, 3));
      if (windows) {
        Object.assign(mat.uniforms, { flashCount: windows.count, flashTransforms: { value: windows.transforms },
          flashAtlas: { value: stamps!.texture }, opaqueDepth: windows.cover });
        if (core) mat.onBeforeRender = renderer => {
          if (ribbon || !windows.ribbons?.visible) windows.snapshot(renderer);
        };
      }
      return mat;
    };
    // Share instance streams between the core and wash, so each stroke is uploaded once.
    if (volume) {
      const count = geometry.index!.count;
      geometry.addGroup(0, count, 0); geometry.addGroup(0, count, 1);
    }
    if (volume) this.core = makePass(true);
    this.mesh = new T.InstancedMesh(geometry, this.core ? [this.core, makePass(false)] : makePass(false), capacity);
    if (ribbon && windows) windows.ribbons = this.mesh;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.setColorAt(0, new T.Color());
    this.mesh.instanceColor!.setUsage(T.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    // Ground decals (stains, burning ground, the Empress's charge mark) go down before every
    // ribbon, drop and stamp, so tells and spray always paint over them.
    this.mesh.renderOrder = kind === 'decals' ? 5 : ribbon ? 6 : drop ? 7 : 8;
    this.mesh.name = `Ink ${kind}`;
    scene.add(this.mesh);
    this.streams.push(this.mesh.instanceMatrix, this.mesh.instanceColor!, this.params);
    if (this.clip) this.streams.push(this.clip);
    if (this.attack) this.streams.push(this.attack);
    for (let i = 0; i < this.streams.length; i++) this.ranges.push({ start: 0, count: 0 });
  }

  /** Places kept free for something that is drawn later in the frame and must not be left out. */
  held = 0;
  reserved = 0;
  add(m: T.Matrix4, color: T.Color, alpha: number, a: number, b = 0, c = 0) {
    if (this.mesh.count >= this.capacity - this.held - this.reserved || alpha <= 0) return -1;
    const i = this.mesh.count++;
    this.peak = i ? Math.max(this.peak, alpha) : alpha;
    this.mesh.setMatrixAt(i, m); this.mesh.setColorAt(i, color);
    this.params.setXYZW(i, alpha, a, b, c);
    this.attack?.setX(i, +this.playerAttack);
    this.clip?.setXYZW(i, 0, 0, 0, 0);
    return i;
  }
  /** A flat stamp drawn only within [start, start + span] (radians, XZ, from +X towards +Z)
   * about (cx, cz). The clip is per fragment, so width and tilt never cross the bound. */
  /** `exact`: no pixel margin at the wedge's rays — for wedges that tile (each neighbour another such wedge), whose joins
   *  must leave no seam. Encoded in the clip's start (+ EXACT_CLIP); the shader decodes it. */
  addClipped(m: T.Matrix4, color: T.Color, alpha: number, tile: number, cx: number, cz: number, start: number, span: number, exact = false, heel = 0) {
    const i = this.add(m, color, alpha, tile, heel);
    if (i >= 0 && span > 0 && span < Math.PI * 2) {
      // (start normalised into [-2π, 2π] first, so the +1000 code never collides with a raw angle)
      const s = start - Math.floor(start / (Math.PI * 2)) * Math.PI * 2;
      this.clip?.setXYZW(i, cx, cz, exact ? s + EXACT_CLIP : start, span);
    }
    return i;
  }
  /** Drop every stroke at once (a wipe, outside a frame). Both passes are ready again, as a warm-up draw expects them. */
  empty() {
    this.mesh.count = 0;
    if (this.core) this.core.visible = true;
  }
  flush() {
    const n = this.mesh.count;
    // Every fragment of a faded batch's core would be discarded: don't draw it. Under a flash it must stay, for its
    // onBeforeRender takes the depth that both passes read. An empty batch keeps it, so that a warm-up compiles both.
    if (this.core) this.core.visible = !n || !(this.peak < CORE_ALPHA) || !!this.windows?.count.value;
    this.mesh.visible = n > 0;
    if (!n) return;
    // Only the strokes in use are sent to the GPU, so a roomy buffer costs nothing on an ordinary frame.
    for (let i = 0; i < this.streams.length; i++) sendFirst(this.streams[i], this.ranges[i], n * this.streams[i].itemSize);
  }
  dispose() {
    this.mesh.removeFromParent(); this.mesh.dispose();
    const material = this.mesh.material;
    if (Array.isArray(material)) for (const m of material) m.dispose();
    else material.dispose();
    this.mesh.geometry.dispose(); this.texture?.dispose();
  }
}
