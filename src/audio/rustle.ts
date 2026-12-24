// Where he brushes through plants: the bushes, ferns, tall grass and reeds the level lists, its grass zones and (told by the game) the dense
// growth. It counts the way he goes and not the time, so it follows his speed, and is silent where he stands.
import type { Level } from '../core/contract';
import type { Vec3 } from '../core/math';

/** m, half the width of a plant at scale 1, as it is drawn (render/world/grove.ts) */
const HALF: Record<string, number> = { bush: 1.8, shrub: 1.8, fern: 1.03 };
const OTHER = 0.75;
const LEAVES = 0.8; // of that half width: its outermost tips do not count
const TOP = 1.1; // m over its foot at scale 1: he is above it
const BELOW = 0.6; // m under its foot (a slope)
const EVERY = 1.3; // m from one rustle to the next, in the same thicket …
const AGAIN = 0.65; // … and at least as he comes into the next plant: a bed of ferns is one thicket, not one sound for each
const LEAP = 3; // m within one frame: he was set there, he did not walk
const CELL = 4; // m
const DEEP = 0.15; // m into dense growth

export class Rustle {
  /** x, foot, z, half width, top: five numbers for each plant, by squares; a plant lies in every square it touches */
  private readonly cells = new Map<number, number[]>();
  private readonly zones: Level['zones'];
  private x = NaN;
  private y = 0;
  private z = 0;
  private way = EVERY; // m since the last one
  private within = false;

  constructor(level: Pick<Level, 'decor' | 'zones'>, private readonly growth?: (pos: Vec3) => number) {
    this.zones = level.zones.filter((z) => z.kind === 'grass');
    for (const d of level.decor) {
      if (d.kind !== 'grass' && d.kind !== 'reeds') continue;
      const r = (HALF[d.tag ?? ''] ?? OTHER) * d.scale * LEAVES;
      const { x, y, z } = d.pos;
      for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
        for (let k = Math.floor((z - r) / CELL); k <= Math.floor((z + r) / CELL); k++) {
          const key = i * 65536 + k;
          let cell = this.cells.get(key);
          if (!cell) this.cells.set(key, (cell = []));
          cell.push(x, y, z, r, TOP * d.scale);
        }
    }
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
    this.within = this.inside(pos);
    if (!this.within || this.way < (was ? EVERY : AGAIN)) return false;
    this.way = 0;
    return true;
  }

  private inside(p: Vec3): boolean {
    const cell = this.cells.get(Math.floor(p.x / CELL) * 65536 + Math.floor(p.z / CELL));
    if (cell) for (let i = 0; i < cell.length; i += 5) {
      const dx = p.x - cell[i], dz = p.z - cell[i + 2], up = p.y - cell[i + 1];
      if (dx * dx + dz * dz < cell[i + 3] * cell[i + 3] && up < cell[i + 4] && up > -BELOW) return true;
    }
    for (const { box: { min, max } } of this.zones) if (p.x > min.x && p.x < max.x && p.z > min.z && p.z < max.z && p.y > min.y - BELOW && p.y < max.y) return true;
    return this.growth !== undefined && this.growth(p) > DEEP;
  }
}
