import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

/** One weathered block. Each spoke follows the same fracture from the buried
 * foot to the crown, so the bedding can dip across several faces at once. */
export function gravelStone(s: Solid): T.BufferGeometry {
  const { min, max } = s.box, rng = new Rng(s.id);
  const ground = min.y + .6, h = max.y - ground;
  const rx = (max.x - min.x) / 2, rz = (max.z - min.z) / 2;
  const upright = T.MathUtils.smoothstep(h / (rx + rz), .36, .94);
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  function vertex(p: T.Vector3, tint: T.Color, light: number) {
    positions.push((min.x + rx) + p.x, ground + p.y, (min.z + rz) + p.z);
    colors.push(tint.r * light, tint.g * light, tint.b * light);
    return positions.length / 3 - 1;
  }
  // Viewed from above, spokes advance from +X toward +Z. Split along
  // fractures for crisp facets, sharing the diagonal within each face.
  function face(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, tint: T.Color, light: number) {
    const i = vertex(a, tint, light);
    vertex(b, tint, light);
    vertex(c, tint, light * .94);
    vertex(d, tint, light * .94);
    indices.push(i, i+1, i+2, i+2, i+1, i+3);
  }

  const n = 12, turn = 2 * Math.PI / n, lean = rng.range(0, 2*Math.PI);
  const dip = lean + rng.range(-1.2, 1.2), bed = rng.range(.32, .46);
  const slope = rng.range(.08, .16), cut = rng.range(.02, .09);
  const slate = new T.Color('#484b54').lerp(new T.Color('#615e59'), rng.next());
  const joint = new T.Color('#35343a'), quartz = new T.Color('#898579');
  const spokes = Array.from({ length: n }, (_, i) => {
    const axis = i % 3 === 0, a = turn * (axis ? i : i + rng.range(-.24,.24));
    const x = Math.cos(a), z = Math.sin(a);
    const radius = axis ? 1 : rng.range(.87, 1) / Math.hypot(x*x, z*z)**.5;
    const u = rx*x*radius, v = rz*z*radius, rise = Math.cos(a-lean);
    const at = (r: number, y: number) => new T.Vector3(u*r, y*h, v*r);
    const seam = bed + slope*Math.cos(a-dip) + rng.range(-.025,.025);
    const lip = rng.range(.85,.96) + .035*rise;
    const shoulder = Math.min(.83,Math.max(seam+.11, .68 + .19*rise + rng.range(-.055,.055)));
    const width = .61 - .29*upright + .20*rise + rng.range(-.11,.1);
    const crown = at(width, 1 + (.06 + .17*upright)*width*rise);
    const fault = Math.max(0,Math.cos(a-dip));
    const points = [
      new T.Vector3(u, -.14, v), at(1, .055), at(lip,seam),
      at(lip-cut*fault*.65,seam+.04), at(lip-.012,seam+rng.range(.05,.095)),
      at(.76 + .13*rise + rng.range(-.15,.09), shoulder), crown,
    ];
    return { points, crown, light: rng.range(.79,1.15), vein: Math.cos(a-dip) };
  });

  const peak = Math.max(...spokes.map(p => p.crown.y));
  const centre = new T.Vector3(0, h*2-peak, 0);
  for (const p of spokes) p.crown.y += h-peak;
  const bottom = vertex(new T.Vector3(0,-.14,0), joint, 1);
  const top = vertex(centre, slate, 1.32);
  for (let i=0; i<n; i++) {
    const p = spokes[i], q = spokes[(i+1)%n], a = p.points, b = q.points;
    const vein = p.vein > .65;
    const tints = [joint, slate, vein ? joint : slate, vein ? quartz : slate, slate, slate];
    const values = [.78,.84,.85,1,1,rng.range(1.08,1.35)];
    for (let j=0; j<tints.length; j++) {
      face(a[j], a[j+1], b[j], b[j+1], tints[j], values[j]*p.light);
    }
    indices.push(bottom, vertex(a[0],joint,1), vertex(b[0],joint,1));
    indices.push(vertex(p.crown,slate,1.24), top, vertex(q.crown,slate,1.24));
  }

  // Moss follows the actual broken perimeter. Let it swell in pockets,
  // taper to soil at exposed edges and disappear into the stone uphill.
  const earth = new T.Color('#50462d'), green = new T.Color('#859444');
  const mid = new T.Color('#566330'), count = n*3;
  const fringe = Array.from({ length: count }, (_, k) => {
    const i = Math.floor(k/3), a = spokes[i].points[0], b = spokes[(i+1)%n].points[0];
    const p = a.clone().lerp(b,(k%3)/3);
    const angle = k*turn/3 - dip;
    const growth = T.MathUtils.clamp(.48 + .32*Math.cos(angle) + .23*Math.sin(3*angle) + rng.range(-.17,.17),0,1);
    const spread = .028 + .14*growth, height = .006 + .164*growth**2;
    const tuft = (out: number, y: number) => new T.Vector3(p.x,0,p.z)
      .setLength(Math.hypot(p.x,p.z)+out).setY(y);
    return [tuft(spread,-.035), tuft(spread*.84,height*.25),
      tuft(spread*.61,height), tuft(-.09,height*.46)];
  });
  for (let k=0; k<count; k++) {
    const a = fringe[k], b = fringe[(k+1)%count];
    const tint = mid.clone().lerp(green,rng.range(.24,1));
    face(a[0],a[1],b[0],b[1],earth,.9);
    face(a[1],a[2],b[1],b[2],tint,1);
    face(a[2],a[3],b[2],b[3],tint,.87);
  }

  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
