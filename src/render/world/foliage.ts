import * as T from 'three';
import { Rng } from '../../core/math';
import { pigment } from '../ink/brush';

/** A single loaded fan-brush dab. Its dense centre hides the underlying branch;
 * pinholes, droplets and split ends stay registered to that branch, never the eye.
 * The left gutter is a white bypass for solid timber and individual blades. */
export function fanBrush() {
  const r = new Rng(721), wash = pigment(104), bytes = new Uint8Array(512 * 512 * 4);
  const bristles = Float32Array.from({ length: 1080 }, () => r.range(-.09, .09));
  for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) {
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
  const stamp = new T.DataTexture(bytes, 512, 512);
  stamp.generateMipmaps = true; stamp.magFilter = T.LinearFilter; stamp.minFilter = T.LinearMipmapLinearFilter;
  stamp.needsUpdate = true;
  return stamp;
}
