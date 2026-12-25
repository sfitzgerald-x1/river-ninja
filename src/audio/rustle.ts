// Where he brushes through growth: where he would be hidden if he crouched, as the game itself answers it, and touches a plant one sees. A plant that hides
// nobody, a shrub beside the trail or a lone fern, is silent; so is bare ground in a zone that hides, and every path, for a few such zones reach over one.
// It counts the way he goes and not the time, so it follows his speed, and is silent where he stands.
import type { Decor, Level } from '../core/contract';
import type { Vec3 } from '../core/math';
import { StonePaths } from './ground';

const EVERY = 1.3; // m from one rustle to the next, in the same thicket …
const AGAIN = 0.65; // … and at least as he comes into the next one
const LEAP = 3; // m within one frame: he was set there, he did not walk
/** m, half the width of a plant at scale 1, as it is drawn (render/world/grove.ts; RED: the maple shrubs) */
const HALF: Record<string, number> = { bush: 1.8, shrub: 1.8, fern: 1.03 };
const OTHER = 0.75, CANE = 1.2, RED = 2.7;
const LEAVES = 0.8; // of that half width: its outermost tips do not count
const TOP = 1.1; // m over its foot at scale 1: he is above it
const BELOW = 0.6; // m under its foot (a slope)
const CELL = 4; // m
const CLEAR = 1.2; // m from a path to the first canes of a hunt's growth: it hides from the path's edge on
const BODY = 0.35; // m round his feet: the game asks for his body, not for a point

const halfOf = (d: Decor): number =>
  d.kind === 'grass' || d.kind === 'reeds' ? HALF[d.tag ?? ''] ?? OTHER : d.kind === 'bamboo' ? CANE : d.kind === 'maple' && d.tag === 'shrub' ? RED : 0;

export class Rustle {
  private readonly trails: StonePaths;
  /** x, foot, z, half width, top, its number: six for each plant, by squares; a plant lies in every square it touches */
  private readonly cells = new Map<number, number[]>();
  /** ax, az, dx, dz, half width: every piece of a path */
  private readonly ways: number[] = [];
  /** of each plant he has met: is it drawn? */
  private readonly shown = new Map<number, boolean>();
  private readonly zones: Level['zones'];
  private x = NaN;
  private y = 0;
  private z = 0;
  private way = EVERY; // m since the last one
  private within = false;

  /** `hides`: would he be hidden if he crouched with his feet here? */
  constructor(level: Pick<Level, 'decor' | 'zones' | 'paths'>, private readonly hides: (pos: Vec3) => boolean = () => false) {
    this.trails = new StonePaths(level.paths, () => true);
    this.zones = level.zones.filter((z) => z.kind === 'thicket' || z.kind === 'grass');
    for (const { points, width } of level.paths ?? []) for (let i = 1; i < points.length; i++) this.ways.push(points[i - 1].x, points[i - 1].z, points[i].x - points[i - 1].x, points[i].z - points[i - 1].z, width / 2);
    level.decor.forEach((d, n) => {
      const r = halfOf(d) * d.scale * LEAVES;
      if (r === 0) return;
      const { x, y, z } = d.pos;
      for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
        for (let k = Math.floor((z - r) / CELL); k <= Math.floor((z + r) / CELL); k++) {
          const key = i * 65536 + k;
          let cell = this.cells.get(key);
          if (!cell) this.cells.set(key, (cell = []));
          cell.push(x, y, z, r, TOP * Math.max(1, d.scale), d.kind === 'bamboo' ? -1 : n);
        }
    });
  }

  /** Every drawn frame with his feet: does a rustle begin now? */
  step(pos: Vec3): boolean {
    const gone = Math.hypot(pos.x - this.x, pos.z - this.z);
    const set = !(Math.hypot(gone, pos.y - this.y) <= LEAP); // (the first frame too)
    this.x = pos.x;
    this.y = pos.y;
    this.z = pos.z;
    if (set) {
      this.within = false;
      this.way = EVERY;
      return false;
    }
    if (gone === 0) return false;
    this.way += gone;
    const was = this.within;
    this.within = !this.trails.at(pos.x, pos.z) && this.hides(pos) && (this.touches(pos) || this.whole(pos));
    if (!this.within || this.way < (was ? EVERY : AGAIN)) return false;
    this.way = 0;
    return true;
  }

  /** Growth that is drawn as a whole, and not by plants of the level's list */
  private whole(p: Vec3): boolean {
    const zone = this.zone(p);
    return zone === 'grass' || (zone === null && this.toPath(p.x, p.z, CLEAR) >= CLEAR);
  }

  private touches(p: Vec3): boolean {
    const cell = this.cells.get(Math.floor(p.x / CELL) * 65536 + Math.floor(p.z / CELL));
    if (cell) for (let i = 0; i < cell.length; i += 6) {
      const dx = p.x - cell[i], dz = p.z - cell[i + 2], up = p.y - cell[i + 1];
      if (dx * dx + dz * dz < cell[i + 3] * cell[i + 3] && up < cell[i + 4] && up > -BELOW && this.drawn(cell[i + 5], cell[i], cell[i + 2], cell[i + 3] / LEAVES)) return true;
    }
    return false;
  }

  /** The renderer leaves out every low plant whose leaves would reach onto a path (render/world/grove.ts); canes (-1) it draws. */
  private drawn(n: number, x: number, z: number, half: number): boolean {
    if (n < 0) return true;
    let is = this.shown.get(n);
    if (is === undefined) this.shown.set(n, (is = this.toPath(x, z, half) >= half));
    return is;
  }

  /** Which zone hides him here: a thicket hides by the plants of the level's list, tall grass is drawn as a whole. None: the growth of a hunt. */
  private zone(p: Vec3): 'thicket' | 'grass' | null {
    let is: 'grass' | null = null;
    for (const { kind, box: { min, max } } of this.zones) if (p.x > min.x - BODY && p.x < max.x + BODY && p.z > min.z - BODY && p.z < max.z + BODY && p.y > min.y - BELOW && p.y < max.y) {
      if (kind === 'thicket') return kind;
      is = 'grass';
    }
    return is;
  }

  /** m to the edge of the nearest path; not worked out beyond `far` */
  private toPath(x: number, z: number, far: number): number {
    const w = this.ways;
    for (let i = 0; i < w.length; i += 5) {
      if (w[i + 4] === 0) continue;
      const px = x - w[i], pz = z - w[i + 1], l2 = w[i + 2] ** 2 + w[i + 3] ** 2, t = l2 > 0 ? Math.min(1, Math.max(0, (px * w[i + 2] + pz * w[i + 3]) / l2)) : 0;
      far = Math.min(far, Math.hypot(px - w[i + 2] * t, pz - w[i + 3] * t) - w[i + 4]);
    }
    return far;
  }
}
