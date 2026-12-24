import type { Vec3 } from '../../core/math';
import type { Stem } from '../world/stems';
import type { Sapling } from '../world/nature';

/** Borrow the renderer's actual planting, including non-colliding canes. No
 * character meshes, ground brush, particles, or depth textures enter this test. */
interface GroveView {
  stems: readonly Stem[];
  trees: readonly Sapling[];
  roots?: Float32Array;
}
const cell = (x: number) => Math.floor(x / 12);
const key = (x: number, z: number) => x * 65536 + z;
type Cover = Stem | Sapling | number;

export class BladeCover {
  private grove?: GroveView;
  private cells = new Map<number, Cover[]>();
  private insert(x: number, z: number, item: Cover) {
    const k = key(cell(x), cell(z));
    let row = this.cells.get(k);
    if (!row) this.cells.set(k, row = []);
    row.push(item);
  }
  bind(grove?: GroveView) {
    if (this.grove === grove) return;
    this.cells.clear(); this.grove = grove;
    if (!grove) return;
    for (const s of grove.stems) {
      const m = s.transform.elements;
      this.insert(m[12], m[14], s);
    }
    for (const t of grove.trees) {
      const m = t.matrix.elements;
      this.insert(m[12], m[14], t);
    }
    const r = grove.roots;
    if (r) for (let i = 0; i < r.length; i += 4) this.insert(r[i],r[i+2],i);
  }

  blocks(a: Vec3, b: Vec3) {
    if (!this.grove) return false;
    const dx = b.x-a.x, dy = b.y-a.y, dz = b.z-a.z;
    const length2 = dx*dx + dy*dy + dz*dz;
    // #802 feathers vegetation away within 2–3 m of the lens. Don't count
    // the near opening or a crown behind the actor as opaque cover.
    if (length2 <= 6.25) return false;
    const near = 2.5 / Math.sqrt(length2);
    const endX = cell(Math.max(a.x,b.x)+3), endZ = cell(Math.max(a.z,b.z)+3);
    for (let i=cell(Math.min(a.x,b.x)-3); i<=endX; i++) for (let j=cell(Math.min(a.z,b.z)-3); j<=endZ; j++) {
      const row = this.cells.get(key(i,j)); if (!row) continue;
      for (const item of row) {
        if (typeof item !== 'number' && 'stem' in item) {
          // Only the dense inner crown, never its full culling sphere.
          const s = item.stem; if (!s.active) continue;
          const r = Math.min(2.5, Math.abs(item.matrix.elements[5]) * (item.kind === 'pine' ? .8 : 1.25));
          const m = s.transform.elements;
          const x = m[12]+s.elbow.x-a.x, y = s.top+.85*r-a.y, z = m[14]+s.elbow.z-a.z;
          const t = (dx*x+dy*y+dz*z)/length2;
          if (t > near && t < 1 && (x-t*dx)**2+(y-t*dy)**2+(z-t*dz)**2 < r*r) return true;
          continue;
        }
        let x: number, y: number, z: number, h: number, r: number, leanX = 0, leanZ = 0;
        if (typeof item === 'number') {
          const roots = this.grove.roots!;
          x = roots[item]; y = roots[item+1]; z = roots[item+2];
          const seed = roots[item+3]; r = .054+.061*seed;
          h = 6.6+5.8*((seed*17.3)%1);
        } else {
          if (!item.active) continue;
          const m = item.silhouette.elements;
          x=m[12]; y=m[13]; z=m[14]; h=m[5];
          leanX=m[4]/h; leanZ=m[6]/h;
          r=.5*Math.min(item.box.max.x-item.box.min.x,item.box.max.z-item.box.min.z);
        }
        // Closest approach in the leaning stem's horizontal cross-section.
        const ox=a.x-x-leanX*(a.y-y), oz=a.z-z-leanZ*(a.y-y);
        const vx=dx-leanX*dy, vz=dz-leanZ*dy;
        const t=-(ox*vx+oz*vz)/(vx*vx+vz*vz);
        if (t>near && t<1 && a.y+dy*t>y && a.y+dy*t<y+h && (ox+t*vx)**2+(oz+t*vz)**2<r*r) return true;
      }
    }
    return false;
  }
}
