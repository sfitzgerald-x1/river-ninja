import * as T from 'three';
import type { Backdrop } from '../../core/contract';
import { clamp, lerp, Rng } from '../../core/math';
import { PALETTE } from '../../core/palette';
import { brush, pigment, sheet, type Ctx } from '../ink/brush';
import { foliage } from './trees';

// A quarter-turn of the mountain scroll; the ends are mirrored around the skydome.
const PAD = 180, W = 1600 + 2 * PAD, H = 900;
const unit = (n: number) => clamp(n, 0, 1);

/** Piecewise Hermite profile. Entries are [position, height, optional slope]. */
type Profile = [number, number, number?][];
function sample(p: Profile, x: number) {
  let i = 1;
  while (i < p.length - 1 && x > p[i][0]) i++;
  const [x0, y0, a] = p[i - 1], [x1, y1, b] = p[i];
  const w = x1 - x0, t = unit((x - x0) / w), s = (y1 - y0) / w;
  return lerp(y0, y1, t * t * (3 - 2 * t)) + w * t * (1 - t) * ((1 - t) * (a ?? s) - t * (b ?? s));
}

function rgb(color: string) {
  const c = sheet(1, 1);
  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  return c.getImageData(0, 0, 1, 1).data;
}

export function paintSky(b: Backdrop) {
  const r = new Rng(b.seed), pool = pigment(b.seed + 913);
  const paper = '#fffaf4', deep = PALETTE.washDeep;
  const tint = rgb(b.wash), bright = rgb(paper);
  const far = sheet(W, 470), middle = sheet(W, 610), gorge = sheet(W, H);
  for (const c of [far, middle, gorge]) c.translate(PAD, 0);

  /** Pigment settles under the lip, granulates in the face, then runs out into a mist bank.
   * Composite each ridge over the last in its own paper colour, not as stacked transparent blues. */
  function ridge(c: Ctx, profile: Profile, base: number, run: number, load: number, rough: number, charcoal = false) {
    const first = Math.max(-PAD, profile[0][0]), last = Math.min(W - PAD, profile.at(-1)![0]);
    const h = Math.min(base + 48, c.canvas.height), w = last - first;
    const image = c.createImageData(w, h), pixels = image.data;
    const seed = r.int(0, 511);
    const lip = (x: number) => sample(profile, x) + rough * (pool(x * 0.54 + seed, seed) + 0.24 * pool(x * 2, seed + 115));
    for (let x = first; x < last; x++) {
      const y0 = lip(x), span = Math.max(1, Math.min(run, base - y0));
      const k = unit((base - y0) / 28) * unit(Math.min(x - first, last - x) / 45);
      for (let y = Math.max(0, Math.floor(y0)); y < h; y++) {
        const i = ((y * w) + x - first) * 4, d = y - y0;
        const a = pool(x + seed, y), f = pool(2 * x, 2 * y + seed);
        const wet = pool(x + 3 * f + 5 * a, y + 5 * a + seed);
        const density = 0.23 * wet + 0.15 * a + 0.07 * f;
        const t = unit(d / span - 0.54 * density);
        const edge = unit(1 - d / 8);
        const mass = load * (Math.pow(1 - t, 1.22) * (0.98 + density) + edge * edge * 0.36);
        for (let j = 0; j < 3; j++) {
          const ink = charcoal ? [48, 56, 65][j] : tint[j];
          pixels[i + j] = lerp(bright[j], ink, mass);
        }
        pixels[i + 3] = 255 * k * unit(d + 0.7) * unit((base - y + density * 80) / 54);
      }
    }
    const tile = sheet(w, h);
    tile.putImageData(image, 0, 0);
    c.drawImage(tile.canvas, first, 0);
    if (load < 0.6) return lip;
    const ink = charcoal ? '#21212a' : '#1e3953';
    for (let x = first; x < last; x += r.range(3, 22)) {
      const y = lip(x);
      if (y > base - 14 || y < 0) continue;
      const u = Math.min(last, x + r.range(4, 39));
      brush(c, r, r.chance(0.23) ? paper : ink, x, y, u, lip(u), r.range(0.5, 3.2), 0, 0.4, r.range(0.3, 0.92));
      if (r.chance(charcoal ? 0.9 : 0.56)) foliage(c, r, x, y - 1, r.range(2, charcoal ? 16 : 10), ink, r.int(4, 12));
    }
    return lip;
  }

  // Split-bristle highlights follow the dip of the rock rather than the screen axes.
  function scar(c: Ctx, x: number, y: number, u: number, v: number, width: number) {
    const dx = u - x, dy = v - y, length = Math.hypot(dx, dy);
    for (let j = 0; j < 105; j++) {
      const off = r.range(-1, 1), start = r.range(0, 0.77), end = Math.min(r.range(0.85, 1), start + r.range(0.01, 0.34));
      const ox = -dy / length * off * width, oy = dx / length * off * width;
      const color = Math.abs(off + r.range(-0.3, 0.3)) < 0.42 || r.chance(0.23) ? paper : deep;
      brush(c, r, color, x + dx * start + ox, y + dy * start + oy, x + dx * end + 0.71 * ox,
        y + dy * end + 0.71 * oy, r.range(0.4, width * 0.39), 0, r.range(-4, 4), r.range(0.18, 0.83));
    }
  }

  ridge(far, [[-180, 320], [420, 309], [640, 232], [813, 311], [984, 219], [1189, 318], [1780, 285]], 380, 80, 0.34, 9);
  ridge(far, [[-180, 400], [513, 326], [682, 352], [815, 294], [976, 365], [1160, 289], [1780, 372]], 402, 64, 0.27, 7);
  ridge(far, [[-180, 447], [695, 391], [889, 352], [998, 397], [1200, 340], [1780, 376]], 445, 65, 0.28, 6);
  ridge(middle, [[-180, 31], [85, -45, 0], [339, 89, 0.4], [531, 213, 0.8], [690, 316, 0.44], [808, 359, 0.56], [899, 501, 2]], 487, 313, 1.03, 6);
  scar(middle, 205, 13, 402, 140, 18);
  scar(middle, 444, 144, 530, 221, 9);
  ridge(gorge, [[-180, 121], [47, 69, 0.03], [279, 198, 0.58], [565, 316, 0.19], [766, 352, 0.42], [891, 498, 2.1]], 500, 333, 1.22, 6);
  scar(gorge, 256, 188, 414, 264, 9);
  scar(gorge, 767, 358, 854, 461, 13);
  ridge(gorge, [[894, 543, -1.9], [987, 332, -2.4], [1140, 109, -1.12], [1366, -100, -0.4], [1780, -147]], 525, 564, 1.2, 8);
  scar(gorge, 1274, -2, 1043, 301, 36);
  scar(gorge, 1142, 213, 945, 469, 22);
  scar(gorge, 1076, 234, 982, 398, 11);
  const canvas = sheet(W, H);
  canvas.fillStyle = paper; canvas.fillRect(0, 0, W, H);
  for (const layer of [far, middle, gorge]) canvas.drawImage(layer.canvas, 0, 0);
  // Use an interior strip so mirrored folds never meet the paper feather at the ends.
  const map = new T.CanvasTexture(canvas.canvas);
  map.wrapS = T.MirroredRepeatWrapping;
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

// Sample the same azimuth on the dome and on the distant ground. A paper-white wall of
// exponential fog would otherwise silhouette the rectangular edge of the heightfield.
export const panorama = `
  uniform sampler2D scroll;
  uniform vec3 accent, paper;
  vec3 mountain(vec3 d){
    float lon=atan(d.z*sun.x-d.x*sun.z,d.x*sun.x+d.z*sun.z);
    float lat=asin(d.y);
    float fold=abs(mod(.5-lon*.63661977,2.)-1.);
    vec2 uv=vec2(.04+.92*fold,.451+lat*1.15);
    vec3 col=texture2D(scroll,uv).rgb;
    col=mix(col,paper,smoothstep(.74,1.,uv.y));
    col=mix(col,paper,.27*(1.-smoothstep(.0,.08,min(fold,1.-fold))));
    float g=texture2D(field,d.xy*.86+d.z*.34).r-.5;
    float disk=length(d-sun)-g*.006;
    float k=(1.-smoothstep(.043,.048,disk))*(.54+g*.4+6.*(d.y-sun.y));
    return mix(col,accent,clamp(k,0.,1.))+g*.06;
  }`;

export function skydome(b: Backdrop, field: T.Texture) {
  const sky = new T.Mesh(new T.SphereGeometry(2000, 48, 32), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: {
      scroll: { value: paintSky(b) }, field: { value: field },
      sun: { value: new T.Vector3().copy(b.sunDir).normalize() },
      accent: { value: new T.Color(b.accent) }, paper: { value: new T.Color('#fffaf4') },
    },
    vertexShader: `varying vec3 ray;
      void main(){ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec3 ray;
      uniform sampler2D field;
      uniform vec3 sun;
      ${panorama}
      void main(){
        gl_FragColor=vec4(mountain(normalize(ray)),1.);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -100;
  return sky;
}
