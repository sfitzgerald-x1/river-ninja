import * as T from 'three';
import { Rng } from '../../core/math';
import { pigment } from '../ink/brush';

/** A single loaded fan-brush dab. Its dense centre hides the underlying branch;
 * pinholes, droplets and split ends stay registered to that branch, never the eye.
 * The left gutter is a white bypass for solid timber and individual blades. */
export function fanBrush(blossom = false) {
  const r = new Rng(721), wash = pigment(104), bytes = new Uint8Array(512 * 512 * 4);
  const bristles = Float32Array.from({ length: 1080 }, () => r.range(-.09, .09));
  if (!blossom) for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) {
    const x = (i - 304) / 208, y = (j - 256) / 256;
    const a = Math.atan2(y, x), index = Math.floor((a / Math.PI + 1) * 539);
    const wet = wash(i, j), grain = wash(3 * i, 3 * j);
    const blot = .645 - Math.hypot(x, y) + .22 * wet + .09 * grain + bristles[index]
      + .065 * Math.sin(11 * a) + .024 * Math.sin(37 * a);
    const holes = Math.max(0, grain + .6 * wet - .2);
    const opacity = T.MathUtils.smoothstep(blot - .27 * holes, -.11, .18);
    const value = T.MathUtils.clamp(1 - .96 * blot + .63 * wet + .32 * grain, .09, 1);
    const k = (i + j * 512) * 4;
    bytes[k] = bytes[k + 1] = bytes[k + 2] = 255 * value;
    bytes[k + 3] = 255 * opacity;
    if (i < 64) bytes.fill(255, k, k + 4);
    else bytes[k + 3] *= 1 - T.MathUtils.smoothstep(Math.max(Math.abs(x), Math.abs(y)), .85, .99);
  }
  if (blossom) {
    // Cloud of overlapping wet dabs, with isolated droplets at the outer edge.
    // Keep the same UV gutter as the fan brush so branches share the draw.
    for (let j = 0; j < 512; j++) bytes.fill(255, j * 2048, j * 2048 + 256);
    for (let i = 0; i < 167; i++) {
      const angle = r.range(0, 6.28), reach = r.range(.03, .91);
      const cx = 304 + Math.cos(angle) * reach * 184, cy = 256 + Math.sin(angle) * reach * 228;
      const size = r.range(6, 53) * (1.2 - reach * .81), red = r.range(.62, 1);
      for (let y = Math.floor(cy - size); y <= cy + size; y++) for (let x = Math.floor(cx - size); x <= cx + size; x++) {
        const d = ((x - cx) ** 2 + (y - cy) ** 2) / (size * size);
        const wet = wash(x * 3, y * 3), a = T.MathUtils.smoothstep(.86 - d + wet * .18, 0, .58);
        if (a <= 0) continue;
        const k = 4 * (x + y * 512), lighter = .93 - .41 * d + .22 * wet;
        bytes[k] = 255 * red; bytes[k + 1] = bytes[k + 2] = Math.min(255, 255 * red * lighter);
        bytes[k + 3] = Math.max(bytes[k + 3], a * 255);
      }
    }
  }
  const stamp = new T.DataTexture(bytes, 512, 512);
  stamp.generateMipmaps = true; stamp.magFilter = T.LinearFilter; stamp.minFilter = T.LinearMipmapLinearFilter;
  stamp.needsUpdate = true;
  return stamp;
}
