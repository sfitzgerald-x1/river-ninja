import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

/** Frost-split slate. Run one continuous skin around the four sides: the
 * bedding tilts across the face but the snow deck follows the actual box. */
export function winterSpur({ box: { min: a, max: b }, id, tag }: Solid) {
  const rng = new Rng(id), w = b.x - a.x, d = b.z - a.z, h = b.y - a.y;
  const wall = tag === 'winter-find-wall';
  const xyz: number[] = [], rgb: number[] = [], index: number[] = [];
  const color = new T.Color();
  function vertex(x: number, y: number, z: number, ink: number, load = 1) {
    color.setHex(ink).multiplyScalar(load);
    rgb.push(color.r, color.g, color.b);
    return xyz.push(x, y, z) / 3 - 1;
  }
  const rim = [];
  for (let side = 0; side < 4; side++) {
    const span = side % 2 ? d : w, n = Math.ceil(span / .44);
    for (let j = 0; j < n; j++) {
      const t = j ? (j + rng.range(-.32, .32)) / n : 0;
      const x = [a.x + t*w, b.x, b.x - t*w, a.x][side];
      const z = [a.z, a.z + t*d, b.z, b.z - t*d][side];
      const nx = x === a.x ? -1 : x === b.x ? 1 : 0;
      const nz = z === a.z ? -1 : z === b.z ? 1 : 0;
      const corner = nx && nz;
      // Broad, drifting fractures repeat in successive beds, but break at a
      // fault. Keep the running flank nearly flush and its cap unbroken.
      const dip = .19*(z-a.z-d*.5) - .13*(x-a.x-w*.5) + .135*Math.sin(4*x + z*2.8);
      const split = rng.chance(.16);
      const tone = (side === 1 ? 1.15 : .82) * (split ? .32 : rng.range(.62, 1.34));
      rim.push({ x, z, nx, nz, dip, tone, split, corner });
    }
  }
  const mid = vertex((a.x+b.x)/2, b.y+.025, (a.z+b.z)/2, 0xfffdfa);
  const layers = Math.max(2, Math.round((h - .3) / 1.13));
  const rows = rim.map(({ x, z, nx, nz, dip, tone, split, corner }) => {
    const row: number[] = [];
    function point(y: number, offset: number, ink: number, load = 1) {
      const relief = wall && nx === 1 ? offset * .45 : corner ? offset * .75 - .045 : offset;
      const drift = corner ? 0 : .108*Math.sin(1.9*y + x*.8 + z*.5);
      row.push(vertex(x + nx*relief + nz*drift, y, z + nz*relief - nx*drift, ink, load));
    }
    point(a.y, .02, 0x404754);
    for (let i = 1; i < layers; i++) {
      const t = (i+.135*Math.sin(i*3.51+id))/layers;
      const y = a.y + (h-.31)*t + dip*Math.sin(t*Math.PI) + rng.range(-.09,.09);
      const rock = split ? -.07 : rng.range(-.075,.091);
      const snow = !split && Math.sin(z*2.41 + i*4 + x) + rng.range(-.5, .5) > .27;
      const shelf = snow ? .094 : .012;
      point(y-.21, rock, 0x767c85, tone*rng.range(.66,1.18));
      point(y-shelf-.014, rock+.018, 0x52565d, tone);
      point(y-shelf, rock+.028, snow ? 0xb6cbe2 : 0x767883, snow ? 1 : tone);
      point(y, rock+.023, snow ? 0xfffcf9 : 0x8d9399, snow ? 1 : tone);
      point(y+.03, snow ? -.074 : rock, snow ? 0xf3f5fc : 0x333745);
      point(y+.059, snow ? -.036 : rock-.01, 0x393a42, tone);
    }
    const lip = b.y - rng.range(.115, split ? .39 : .235);
    point(lip-.17, rng.range(-.07,.06), 0x6c7481, tone);
    point(lip-.04, -.015, 0x242733);
    point(lip, .086, 0x8297b1);
    point(lip+.035, .112, 0xc0cfe1);
    point(b.y-.018, .094, 0xf6faff);
    point(b.y+rng.range(.026,.068), -.03, 0xfffffc);
    return row;
  });
  // Keep the mineral planes separate; interpolating across a fault would
  // round the slate into smooth rolls. Borrow the same points, not the wash.
  function chip(u: number, v: number, w: number, value: number) {
    // Split a few plates with a tapering ink stroke. Both sides of the
    // fracture lie in the same triangle plane, with no overlaid decal.
    const at = (t: number, load: number) => {
      const mix = (k: number) => xyz[3*u+k]*(1-t) + xyz[3*w+k]*t;
      return vertex(mix(0), mix(1), mix(2), 0x70747a, load);
    };
    const apex = (load: number) => vertex(xyz[3*v],xyz[3*v+1],xyz[3*v+2],0x70747a,load);
    if (rng.chance(.32)) {
      const split = rng.range(.14,.74);
      index.push(at(0,value), apex(value*.78), at(split,value*.64),
        at(split,.08), apex(.18), at(split+.078,.14),
        at(split+.078,value*1.52), apex(value), at(1,value));
    } else index.push(at(0,value), apex(value*1.15), at(1,value*.77));
  }
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i], q = rows[(i+1)%rows.length], n = p.length-1;
    for (let j = 0; j < n; j++) {
      if (j%6 === 0) {
        const value = rim[i].tone * rng.range(.49,1.56);
        chip(p[j],p[j+1],q[j], value);
        chip(q[j],p[j+1],q[j+1], value * rng.range(.54,1.67));
      } else index.push(p[j],p[j+1],q[j], q[j],p[j+1],q[j+1]);
    }
    index.push(mid,q[n],p[n]);
  }

  // A votive light set into the top lip, off the run and landing. Bed its
  // casing in the cliff. Only the snow-covered finial breaks the skyline.
  if (tag === 'winter-find-top') {
    const z = b.z-.67;
    function slab(y: number, top: number, half: number, crown: number, x: number, ink: number) {
      const v = xyz.length/3;
      for (const edge of [b.x+x,b.x-.18]) {
        vertex(edge, b.y+y, z+half, ink, .57);
        vertex(edge, b.y+y, z-half, ink, .72);
        vertex(edge, b.y+top, z-crown, ink);
        vertex(edge, b.y+top, z+crown, ink);
      }
      index.push(v,v+1,v+2, v,v+2,v+3, v+4,v+6,v+5, v+4,v+7,v+6);
      for (let i = 0; i < 4; i++) {
        const p = v+i, q = v+(i+1)%4;
        index.push(p,p+4,q+4, p,q+4,q);
      }
    }
    slab(-.88,-.75,.29,.33,.137,0x55545b);
    slab(-.75,-.36,.221,.221,.126,0x232634);
    for (let i = -1; i <= 1; i++) {
      const center = z+i*.125, v = xyz.length/3;
      for (const sign of [1,-1]) {
        vertex(b.x+.129, b.y-.696, center+.047*sign, 0xe17933);
        vertex(b.x+.129, b.y-.413, center+.047*sign, 0xffdd86);
      }
      index.push(v,v+2,v+3, v,v+3,v+1);
    }
    slab(-.4,-.32,.387,.316,.144,0x292936);
    slab(-.32,-.102,.357,.079,.134,0xf6faff);
    slab(-.102,.018,.068,.056,.128,0x393a46);
    slab(.016,.072,.105,.086,.096,0x474958);
    slab(.071,.127,.093,.058,.064,0xffffff);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  g.setIndex(index);
  return g;
}
