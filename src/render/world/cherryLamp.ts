import * as T from 'three';
import type { Forms } from './forms';

/** Local +X points off the walk, +Z along the rail. */
export function cherryLamp(f: Forms, x: number, y: number, z: number, dx: number, dz: number): void {
  const reach = .266;
  function bake(g: T.BufferGeometry, tint?: string) {
    if (tint) {
      const c = new T.Color(tint), colors = [];
      for (let i = 0; i < g.attributes.position.count; i++) {
        const wear = g.attributes.position.getY(i) > 2.2 ? 1.45 : 1;
        colors.push(c.r * wear, c.g * wear, c.b * wear);
      }
      g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    }
    f.litter(g.scale(1,.77,1).rotateY(-Math.atan2(dz, dx)).translate(x, y + .7 - 2.25*.77, z), true);
  }

  // Hanger along the rail rather than out over the lane.
  bake(new T.BoxGeometry(.105, .12, .12).translate(0, 2.085, 0), '#392e30');
  bake(new T.BoxGeometry(.38, .105, .12).translate(.137, 2.19, 0), '#49352e');
  bake(new T.BoxGeometry(.018, .13, .018).translate(reach, 2.09, 0), '#241d24');
  bake(new T.TorusGeometry(.052, .01, 3, 6).rotateZ(Math.PI / 2).translate(reach, 1.988, 0), '#553b2c');

  // Duplicate band edges for crisp ink lines without overlapping shells.
  const points: number[] = [], colors: number[] = [], indices: number[] = [];
  const iron = '#39282a', rib = '#bd874d', paper = '#fff0bd', hem = '#ffd48e';
  let bottom = 1.38, radius = .104;
  function band(top: number, next: number, low: string, high = low) {
    const base = points.length / 3;
    for (let i = 0; i < 6; i++) {
      const angle = i * Math.PI / 3, u = Math.cos(angle), v = Math.sin(angle);
      points.push(reach + radius*u, bottom, radius*v, reach + next*u, top, next*v);
      const wash = [1, .92, .98, 1, .95, .89][i];
      for (const tint of [low, high]) colors.push(...new T.Color(tint).multiplyScalar(wash*(tint===paper?1.58:tint===hem?1.24:1)).toArray());
      const a = base + 2*i, b = base + 2*((i+1)%6);
      indices.push(a, a+1, b, b, a+1, b+1);
    }
    bottom = top;
    radius = next;
  }
  band(1.415, .117, iron);
  band(1.49, .16, hem, paper);
  band(1.499, .162, rib);
  band(1.654, .175, paper);
  band(1.664, .175, rib);
  band(1.82, .162, paper);
  band(1.829, .16, rib);
  band(1.87, .148, paper);
  band(1.905, .117, paper, hem);
  band(1.94, .104, iron);
  const last = points.length / 3 - 11;
  for (let i = 2; i < 10; i += 2) indices.push(0, i, i+2, last, last+i+2, last+i);
  const shade = new T.BufferGeometry();
  shade.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  shade.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  bake(shade.setIndex(indices));
}
