import * as T from 'three';
import { Rng, type Vec3 } from '../../core/math';

import type { Card } from './entranceWind';

/** The caller stamps each dormant card at its sandal's position. */
export function winterWind(card: Card): void {
  const rng = new Rng(245);
  for (let i = 0; i < 480; i++) {
    // Travel is along +X. Throw snow away from each foot, back down the track.
    const side = i % 2 ? 1 : -1;
    const powder = i % 5 === 0, glint = !powder && i % 7 === 0;
    const size = powder ? rng.range(.42, .82) : glint ? rng.range(.10, .17) : rng.range(.035, .095);
    const lift = powder ? rng.range(.8, 2.3) : glint ? rng.range(4, 5.5) : rng.range(1.6, 4.2);
    const life = powder ? rng.range(.24, .39) : Math.min(.54, .11 + lift * .085);
    card(powder ? 1 : 2, 0, 0, 0, 10, rng.range(-2.6, -.3), lift, side * rng.range(.6, 3.4), life,
      glint || i % 3 ? 0xffffff : 0xcceaff, powder ? .38 : 1,
      size * (glint ? .29 : 1), size * (powder ? .52 : 1), rng.range(-.85, .85));
  }
}

// Ink, bright cutting edge and a fine trailing line, revealed together.
export const winterStride = 3 * 6;

export function winterArc(point: Vec3, high: boolean): T.Mesh<T.BufferGeometry, T.MeshBasicMaterial> {
  const pos: number[] = [], rgb: number[] = [], indices: number[] = [];
  const sign = high ? 1 : -1;
  const colors = (high ? [0x152b43, 0xffffff, 0x92e4ff] : [0x391d18, 0xfff9e4, 0xffac58])
    .map(hex => new T.Color(hex));
  for (let i = 0; i <= 80; i++) {
    const u = i / 80, a = (u - .5) * Math.PI, pressure = Math.sin(Math.PI * u);
    const x = Math.sin(a), z = Math.cos(a);
    // The cue is already a metre above the sandals. Keep the face clear as the cut expands.
    const y = sign * (.24 + .16 * x);
    for (let j = 0; j < 3; j++) {
      const k = pos.length / 3;
      for (const edge of [-1, 1]) {
        const offset = pressure * (j === 0 ? edge * .13 : j === 1 ? .13 + edge * .042 : .28 + edge * .017);
        const radius = 1.47 + offset;
        pos.push(x * radius, y + offset * .56, z * radius - .62);
        const color = colors[j];
        rgb.push(color.r, color.g, color.b);
      }
      if (i) indices.push(k - 6, k - 5, k, k, k - 5, k + 1);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({
    vertexColors: true, side: T.DoubleSide, transparent: true, depthWrite: false,
  }));
  mesh.position.copy(point);
  return mesh;
}
