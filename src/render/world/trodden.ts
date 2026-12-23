import * as T from 'three';
import type { LevelPath } from '../../core/contract';
import { Rng } from '../../core/math';
import { trail } from './paths';
import { forestWay } from './furrow';

/** A signed pressure plate for the old footprints. One byte per texel,
 * shared by every ground tile. Mips average the lips back into the bed;
 * no decal faces, depth bias or stamps hovering over the slopes. */
export function trodden(paths: readonly LevelPath[], trails: readonly string[], bounds: T.Box2) {
  const size = bounds.getSize(new T.Vector2());
  // The valley plate now measures churn rather than individual boot soles.
  const density = Math.min(trails.some(forestWay) ? 9.5 : 28, 4096 / Math.max(1, size.x, size.y));
  const width = Math.max(1, Math.ceil(size.x * density)), height = Math.max(1, Math.ceil(size.y * density));
  const ink = new Uint8Array(width * height).fill(128);
  const r = new Rng(9021);
  function print(x: number, z: number, yaw: number, side: number, pressure: number) {
    const px = (x - bounds.min.x) * width / size.x, pz = (z - bounds.min.y) * height / size.y;
    const scale = density * r.range(.91, 1.15), reach = Math.ceil(.24 * scale);
    const c = Math.cos(yaw) / scale, s = Math.sin(yaw) / scale;
    for (let j = Math.max(0, Math.floor(pz) - reach); j <= Math.min(height - 1, pz + reach); j++) {
      for (let i = Math.max(0, Math.floor(px) - reach); i <= Math.min(width - 1, px + reach); i++) {
        const dx = i + .5 - px, dz = j + .5 - pz;
        const u = side * (dx * c - dz * s), v = dx * s + dz * c;
        // Worn toe, narrow arch and a separate, deeper heel. A ridge of
        // displaced snow catches the light along one side of the hollow.
        const toe = (u + .011) ** 2 * 143 + (v - .058) ** 2 * 80;
        const heel = u * u * 221 + (v + .105) ** 2 * 219;
        const arch = (u - .021) ** 2 * 392 + (v + .029) ** 2 * 108;
        const d = Math.min(toe, heel, arch);
        if (d > 2.4) continue;
        const hollow = 1 - T.MathUtils.smoothstep(d, .32, 1.4);
        const lip = (1 - Math.abs(d - 1.56) * 1.24) * (.55 + 3.5 * u * side);
        const pigment = (55 * Math.max(0, lip) - (heel < 1 ? 108 : 88) * hollow) * pressure * r.range(.77, 1.17);
        const k = j * width + i;
        ink[k] = T.MathUtils.clamp(Math.round(ink[k] + pigment), 6, 230);
      }
    }
  }
  const ids = new Set(trails);
  for (const path of paths) {
    if (!ids.has(path.id) || (path.surface !== 'earth' && path.surface !== 'boards')) continue;
    if (path.surface==='earth' && forestWay(path.id)) continue;
    const points = trail({ ...path, surface: 'earth' });
    // Independent passes meander, cross over and sometimes disappear
    // under fresh powder. Alternate travel direction, not just left/right.
    for (let lane = 0; lane < 5; lane++) {
      const phase = r.next() * 6.28, back = lane % 2;
      let along = r.next(), distance = 0, side = 1;
      for (let i = 1; i < points.length; i++) {
        const a = points[i-1], b = points[i], len = a.distanceTo(b);
        if (!len) continue;
        const dx = (b.x-a.x) / len, dz = (b.z-a.z) / len;
        for (; along < distance + len; along += r.range(.53, .82)) {
          side = -side;
          const wander = Math.sin(phase + along * .53) * .27 + Math.cos(phase + along * .16) * .21;
          const offset = ((lane-2) * .163 + wander * .28) * path.width + side * .122 + r.range(-.06, .06);
          const depth = (.62 + .31 * Math.sin(phase + along * .84)) * r.range(.54, 1.13);
          if (r.next() < .13 || depth < .24) continue;
          const x = a.x + dx * (along-distance) + dz * offset, z = a.z + dz * (along-distance) - dx * offset;
          print(x, z, Math.atan2(dx,dz) + Math.PI * back + side * .14 + r.range(-.17,.17), side, depth);
        }
        distance += len;
      }
    }
  }
  const map = new T.DataTexture(ink, width, height, T.RedFormat);
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
