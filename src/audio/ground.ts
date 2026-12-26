// What he walks on. Paved ways are painted on the terrain, not built, so the events call them 'terrain': the level's paths tell.
import type { Level, LevelPath, SurfaceKind } from '../core/contract';
import { snowAt } from '../core/snow';

export type Footing = 'earth' | 'wood' | 'stone' | 'snow' | 'water';

const CELL = 8; // m
const SNOW = 0.35; // from this much snow on, a step sounds of it
/** Bridges whose deck the level calls wood and the picture lays in stone slabs (render/world/forms.ts, gateBridge): he hears what he sees. */
export const DRAWN_AS_STONE: readonly string[] = ['stream-bridge', 'fork-footbridge'];
const DECK = 0.6; // m: so far over or under such a deck's line it is still the deck

/** The stone paths' segments in a coarse grid, built at the first question. Asking allocates nothing. */
export class StonePaths {
  private cells: Map<number, number[]> | null = null;
  /** Six numbers a segment: start x, z; direction x, z; 1 / length²; half width². */
  private readonly segs: number[] = [];
  private x0 = 0;
  private z0 = 0;
  private cols = 0;
  private rows = 0;

  constructor(
    private readonly paths: readonly LevelPath[] | undefined,
    private readonly takes: (p: LevelPath) => boolean = (p) => p.surface === 'stone',
  ) {}

  at(x: number, z: number): boolean {
    const cells = this.cells ?? this.build();
    const cx = Math.floor(x / CELL) - this.x0;
    const cz = Math.floor(z / CELL) - this.z0;
    if (!(cx >= 0 && cx < this.cols && cz >= 0 && cz < this.rows)) return false;
    const list = cells.get(cz * this.cols + cx);
    if (!list) return false;
    const s = this.segs;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      const px = x - s[i];
      const pz = z - s[i + 1];
      const t = Math.min(1, Math.max(0, (px * s[i + 2] + pz * s[i + 3]) * s[i + 4]));
      const ex = px - s[i + 2] * t;
      const ez = pz - s[i + 3] * t;
      if (ex * ex + ez * ez <= s[i + 5]) return true;
    }
    return false;
  }

  private build(): Map<number, number[]> {
    const cells = (this.cells = new Map<number, number[]>());
    const boxes: number[] = []; // four cell indices a segment
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (const p of this.paths ?? []) {
      if (!this.takes(p)) continue;
      const h = p.width / 2;
      for (let i = 1; i < p.points.length; i++) {
        const a = p.points[i - 1];
        const b = p.points[i];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const l2 = dx * dx + dz * dz;
        this.segs.push(a.x, a.z, dx, dz, l2 > 0 ? 1 / l2 : 0, h * h);
        const ax = Math.floor((Math.min(a.x, b.x) - h) / CELL);
        const az = Math.floor((Math.min(a.z, b.z) - h) / CELL);
        const bx = Math.floor((Math.max(a.x, b.x) + h) / CELL);
        const bz = Math.floor((Math.max(a.z, b.z) + h) / CELL);
        boxes.push(ax, az, bx, bz);
        x0 = Math.min(x0, ax);
        z0 = Math.min(z0, az);
        x1 = Math.max(x1, bx);
        z1 = Math.max(z1, bz);
      }
    }
    if (!boxes.length) return cells;
    this.x0 = x0;
    this.z0 = z0;
    this.cols = x1 - x0 + 1;
    this.rows = z1 - z0 + 1;
    for (let k = 0; k < boxes.length; k += 4)
      for (let cz = boxes[k + 1]; cz <= boxes[k + 3]; cz++)
        for (let cx = boxes[k]; cx <= boxes[k + 2]; cx++) {
          const key = (cz - z0) * this.cols + (cx - x0);
          const list = cells.get(key);
          const seg = (k / 4) * 6;
          if (list) list.push(seg);
          else cells.set(key, [seg]);
        }
    return cells;
  }
}

/** Does snow lie on this built floor, as it is drawn (WorldRenderer.snowOnSurface)? */
export type SnowOn = (x: number, y: number, z: number) => boolean;
/** How much of the snow that belongs to its height lies at a place: 1 everywhere, less only in the temple garden, where three of the four seasons have none (gardenSeasons.ts). */
export type Winter = (x: number, z: number) => number;

/** The footing at a place, from the surface an event names. Built floors carry snow only where `snowOn` says so. */
export function createFooting(level: Pick<Level, 'paths' | 'backdrop'>, snowOn: SnowOn = () => false, winter: Winter = () => 1): (surface: SurfaceKind, x: number, y: number, z: number) => Footing {
  const paved = new StonePaths(level.paths);
  const slabs = (level.paths ?? []).filter((p) => DRAWN_AS_STONE.includes(p.id)).map((p) => ({ y: p.points[0].y, on: new StonePaths([p], () => true) }));
  const slab = (x: number, y: number, z: number): boolean => {
    for (let i = 0; i < slabs.length; i++) if (Math.abs(y - slabs[i].y) < DECK && slabs[i].on.at(x, z)) return true;
    return false;
  };
  return (surface, x, y, z) => {
    switch (surface) {
      case 'water':
        return 'water';
      case 'wood':
        return snowOn(x, y, z) ? 'snow' : slab(x, y, z) ? 'stone' : 'wood';
      case 'bamboo':
      case 'vine':
        return 'wood';
      case 'stone':
      case 'rock':
      case 'roof':
      case 'plaster':
        return snowOn(x, y, z) ? 'snow' : 'stone';
      case 'terrain':
      case 'earth':
      case 'grass':
        return paved.at(x, z) ? 'stone' : snowAt(level, y) * winter(x, z) > SNOW ? 'snow' : 'earth';
    }
  };
}
